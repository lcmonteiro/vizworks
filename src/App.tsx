import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { defaultAgent } from "./agent";
import { ChangeLog } from "./components/ChangeLog";
import { AnswersCard } from "./components/AnswersCard";
import { Board } from "./components/Board";
import { BoardPanel } from "./components/BoardPanel";
import { CommitProgress } from "./components/CommitProgress";
import { EmptyHint } from "./components/EmptyHint";
import { Icon } from "./components/icons";
import { Toolbar } from "./components/Toolbar";
import { COLORS, ERASER_SIZES, TOOLS, WIDTHS } from "./components/toolbarConfig";
import { contentBounds, union } from "./domain/geometry";
import { designAt, removeCommit, timelineAt } from "./domain/designDelta";
import { DEFAULT_TEXT_STYLE } from "./domain/textStyle";
import type { EraserLayer, TextStyle, Tool } from "./domain/types";
import { useCamera } from "./hooks/useCamera";
import { useClipboard } from "./hooks/useClipboard";
import { useGenerate } from "./hooks/useGenerate";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { EMPTY_BOARD } from "./state/boardStorage";
import { useBoard } from "./state/useBoard";
import { useTheme } from "./theme/themes";

const toolForKey = (key: string) => TOOLS.find((t) => t.key === key)?.id;

export function App({ onOpenSetup }: { onOpenSetup?: () => void } = {}) {
  const [theme, setTheme] = useTheme();
  const { board, update, checkpoint, undo, redo, canUndo, canRedo } = useBoard();
  const viewport = useRef<HTMLDivElement>(null);
  const { camera, setCamera, fit: fitTo, zoomBy } = useCamera(viewport);
  const [tool, setTool] = useState<Tool>("pan");
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[1]);
  const [eraserSize, setEraserSize] = useState(ERASER_SIZES[0]);
  const [textStyle, setTextStyle] = useState<TextStyle>(DEFAULT_TEXT_STYLE);
  const [eraserLayer, setEraserLayer] = useState<EraserLayer>("changes");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Just the whiteboard by default; the change log opens on demand.
  const [panelOpen, setPanelOpen] = useState(false);
  // The board panel (name, brief, save, open) opens on the left; its button hides meanwhile.
  const [boardOpen, setBoardOpen] = useState(false);
  // The agent's replies show over the board after each commit, until dismissed.
  const [answersOpen, setAnswersOpen] = useState(false);

  const { status, setStatus, generate } = useGenerate(defaultAgent, board, update, (answerCount) => {
    setAnswersOpen(answerCount > 0);
  });
  const { copied, copy } = useClipboard(() =>
    setStatus({ state: "error", message: "Copying was blocked by the browser." }),
  );

  // No design, no persistent layer to erase from.
  useEffect(() => {
    if (!board.design) setEraserLayer("changes");
  }, [board.design]);

  // The drawing tool to return to when double-click leaves the eye.
  const drawTool = useRef<Tool>("pen");
  const chooseTool = useCallback((t: Tool) => {
    if (t === "pen" || t === "eraser" || t === "text") drawTool.current = t;
    setTool(t);
  }, []);
  const toggleMode = useCallback(() => setTool((t) => (t === "pan" ? drawTool.current : "pan")), []);

  // Options edit the selected text box; with none selected they set the next one.
  const selectedText = board.notes.find((n) => n.id === selectedId && n.intent === "text");
  const shownStyle = selectedText ? selectedText.style ?? DEFAULT_TEXT_STYLE : textStyle;
  const changeStyle = (patch: Partial<TextStyle>) => {
    const next = { ...shownStyle, ...patch };
    setTextStyle(next);
    if (selectedText) {
      update((b) => ({ ...b, notes: b.notes.map((n) => (n.id === selectedText.id ? { ...n, style: next } : n)) }));
    }
  };

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    update((b) => ({
      ...b,
      strokes: b.strokes.filter((s) => s.id !== selectedId),
      notes: b.notes.filter((n) => n.id !== selectedId),
    }));
    setSelectedId(null);
  }, [selectedId, update]);

  const clearSelection = useCallback(() => setSelectedId(null), []);

  const fit = useCallback(() => {
    const content = contentBounds(board.strokes, board.notes, 48);
    fitTo(board.design ? union(content, board.design.rect) : content);
  }, [board, fitTo]);

  // Zoom and fit shortcuts only work in navigation mode.
  const navigating = tool === "pan";
  const navFit = useCallback(() => navigating && fit(), [navigating, fit]);
  const navZoomBy = useCallback((f: number) => navigating && zoomBy(f), [navigating, zoomBy]);
  useKeyboardShortcuts({ undo, redo, deleteSelected, clearSelection, chooseTool, toolForKey, fit: navFit, zoomBy: navZoomBy });

  const empty = board.strokes.length === 0 && board.notes.length === 0 && !board.design;
  const hasContent = board.strokes.length > 0 || board.notes.length > 0 || board.removals.length > 0;

  // A commit picked in the change log: the board shows its design as of then, that commit's changes
  // at full strength over everything before it, faded.
  const [viewing, setViewing] = useState<number | null>(null);
  const history = board.history ?? [];
  const timeline = useMemo(() => {
    if (viewing === null || viewing >= history.length) return null;
    try {
      return { svg: timelineAt(history, viewing), rect: history[viewing].rect ?? board.design?.rect ?? null };
    } catch {
      return null;
    }
  }, [viewing, history, board.design?.rect]);
  useEffect(() => {
    if (viewing !== null && viewing >= history.length) setViewing(null);
  }, [viewing, history.length]);

  // What Copy SVG gives: the design as of the chosen commit, else the latest one.
  const copySvg = useMemo(() => {
    if (viewing === null || viewing >= history.length) return board.design?.svg ?? null;
    try {
      return designAt(history, viewing);
    } catch {
      return null;
    }
  }, [viewing, history, board.design?.svg]);

  /** Back to commit k: later commits are dropped and the design is what it was then. */
  const resetHead = (k: number) => {
    update((b) => {
      const h = (b.history ?? []).slice(0, k + 1);
      const c = h[k];
      return {
        ...b,
        history: h,
        design: { svg: designAt(h, k), summary: c.summary, answers: c.answers, createdAt: c.createdAt, rect: c.rect ?? b.design?.rect ?? { x: 0, y: 0, w: 1, h: 1 } },
        removals: [],
      };
    });
    setViewing(null);
  };

  /** Drop commit k alone; the later ones are applied again where they still fit. */
  const removeOne = (k: number) => {
    update((b) => {
      const r = removeCommit(b.history ?? [], k);
      const last = r.history[r.history.length - 1];
      return {
        ...b,
        history: r.history,
        design: r.svg
          ? { svg: r.svg, summary: last?.summary ?? "", answers: last?.answers ?? [], createdAt: last?.createdAt ?? Date.now(), rect: last?.rect ?? b.design?.rect ?? { x: 0, y: 0, w: 1, h: 1 } }
          : null,
        removals: [],
      };
    });
    setViewing(null);
  };

  const answers = board.design?.answers ?? [];

  return (
    <div className="app">
      {boardOpen && (
        <BoardPanel
          onOpenSetup={onOpenSetup}
          board={board}
          onEdit={(patch) => update((b) => ({ ...b, ...patch }), false)}
          onReplace={(next) => {
            update(() => next);
            setViewing(null);
            setSelectedId(null);
          }}
          onSaved={(patch) => update((b) => ({ ...b, ...patch }), false)}
          emptyBoard={EMPTY_BOARD}
          agent={defaultAgent}
          theme={theme}
          onTheme={setTheme}
          onApply={(patch) => update((b) => ({ ...b, ...patch }))}
          onClose={() => setBoardOpen(false)}
        />
      )}
      {panelOpen && (
        <ChangeLog
          board={board}
          empty={empty}
          onClear={() => update((b) => ({ ...b, strokes: [], notes: [], removals: [], design: null, history: [] }))}
          svg={copySvg}
          copied={copied}
          copy={copy}
          onClose={() => setPanelOpen(false)}
          viewing={viewing}
          onView={setViewing}
          onResetHead={resetHead}
          onRemove={removeOne}
        />
      )}
      <div className="stage">
        <Board
          viewportRef={viewport}
          board={board}
          update={update}
          checkpoint={checkpoint}
          tool={tool}
          setTool={chooseTool}
          onToggleMode={toggleMode}
          color={color}
          width={width}
          eraserSize={eraserSize}
          eraserLayer={eraserLayer}
          textStyle={textStyle}
          camera={camera}
          setCamera={setCamera}
          selectedId={selectedId}
          setSelectedId={setSelectedId}
          showDesign
          designOpacity={1}
          timeline={timeline}
        />

        <Toolbar
          tool={tool}
          chooseTool={chooseTool}
          canUndo={canUndo}
          canRedo={canRedo}
          undo={undo}
          redo={redo}
          hasDesign={!!board.design}
          color={color}
          setColor={setColor}
          width={width}
          setWidth={setWidth}
          eraserSize={eraserSize}
          setEraserSize={setEraserSize}
          eraserLayer={eraserLayer}
          setEraserLayer={setEraserLayer}
          shownStyle={shownStyle}
          changeStyle={changeStyle}
          camera={camera}
          zoomBy={zoomBy}
          fit={fit}
        />

        {status.state === "error" && (
          <div className="toast error" onClick={() => setStatus({ state: "idle" })}>
            {status.message}
          </div>
        )}
        {(status.state === "busy" || status.state === "done") && <CommitProgress done={status.state === "done"} />}

        {answersOpen && answers.length > 0 && board.design && (
          <AnswersCard design={board.design} onClose={() => setAnswersOpen(false)} />
        )}

        {timeline && viewing !== null && (
          <div className="toast time-travel" onClick={() => setViewing(null)}>
            Commit #{viewing + 1} · tap to exit
          </div>
        )}

        <div className="float-actions">
          {!boardOpen && (
            <button
              className="board-btn"
              aria-label={`Board: ${board.name?.trim() || "Untitled board"}`}
              title={`Board: ${board.name?.trim() || "Untitled board"}. Name, brief, save and open`}
              onClick={() => {
                setPanelOpen(false); // one panel at a time
                setBoardOpen(true);
              }}
            >
              <Icon name="file" size={20} />
            </button>
          )}
          {!panelOpen && (
            <button
              title={`Change log: every commit, the current design and export${(board.history?.length ?? 0) > 0 ? ` (${board.history!.length})` : ""}`}
              aria-label="Change log"
              onClick={() => {
                setTool("pan"); // opening the log is for looking, not drawing
                setBoardOpen(false); // one panel at a time
                setPanelOpen(true);
              }}
            >
              <Icon name="history" size={20} />
            </button>
          )}
          <button
            className="commit"
            title="Commit: the agent turns your sketch and notes into the design, and logs it"
            aria-label="Commit"
            disabled={status.state === "busy" || !hasContent}
            onClick={() => {
              setTool("pan"); // after a commit the next move is looking at the result
              generate();
            }}
          >
            <Icon name="spark" size={22} />
          </button>
        </div>

        {empty && tool === "pan" && !panelOpen && !boardOpen && <EmptyHint />}
      </div>
    </div>
  );
}
