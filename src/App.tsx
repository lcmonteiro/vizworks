import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { defaultAgent } from "./agent";
import { adaptCommit } from "./agent/designFlow";
import { ChangeLog } from "./components/ChangeLog";
import { AnswersCard } from "./components/AnswersCard";
import { Board } from "./components/Board";
import { BoardPanel } from "./components/BoardPanel";
import { CommitProgress, RemoveProgress } from "./components/CommitProgress";
import { EmptyHint } from "./components/EmptyHint";
import { Icon } from "./components/icons";
import { Toolbar } from "./components/Toolbar";
import { COLORS, ERASER_SIZES, TOOLS, WIDTHS } from "./components/toolbarConfig";
import { contentBounds, union } from "./domain/geometry";
import { designAt, emptyLike, timelineAt } from "./domain/designDelta";
import { removeCommit, type ReplayProgress } from "./domain/replay";
import { addChange, boxOnBoard, composeIntent, insertCopies, openDesign, selectionQuad } from "./domain/svgTools";
import { centreOf, IDENTITY, mul, rotation, scaling, translation, type Mat } from "./domain/transform";
import { DEFAULT_TEXT_STYLE } from "./domain/textStyle";
import type { Board as BoardData, Commit, Copy, EraserLayer, Restack, TextStyle, Tool } from "./domain/types";
import { useCamera } from "./hooks/useCamera";
import { useClipboard } from "./hooks/useClipboard";
import { useGenerate } from "./hooks/useGenerate";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { EMPTY_BOARD, NO_CHANGES, NO_DESIGN_EDITS } from "./state/boardStorage";
import { useBoard } from "./state/useBoard";
import { useTheme } from "./theme/themes";

/** How long each commit shows as being worked on, at least: one that still fits is applied at once. */
const REPLAY_STEP_MS = 700;
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, REPLAY_STEP_MS));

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
  // Parts of the design picked with the select tool (SVG element ids).
  const [designSel, setDesignSel] = useState<string[]>([]);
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
    if (t === "pen" || t === "eraser" || t === "text" || t === "select") drawTool.current = t;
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

  useEffect(() => {
    if (tool !== "select") setDesignSel([]);
  }, [tool]);

  /** Select tool: change the picked design parts (a change in board pixels, about their centre). It is an intent: the commit works it in. */
  const changeParts = (make: (centre: [number, number]) => Mat) => {
    const d = board.design;
    if (!d) return;
    const intent = composeIntent(d, board.moves, board.order, board.copies);
    const quad = selectionQuad({ ...d, svg: intent.working }, designSel);
    if (!quad) return;
    const moves = addChange({ ...d, svg: intent.basis }, board.moves ?? [], designSel, make(centreOf(quad)), intent.working);
    update((b) => ({ ...b, moves }));
  };
  const orderParts = (op: Restack["op"]) => {
    if (designSel.length > 0) update((b) => ({ ...b, order: [...(b.order ?? []), { ids: designSel, op }] }));
  };
  const turnParts = (deg: number) => changeParts((c) => rotation((deg * Math.PI) / 180, c[0], c[1]));
  const scaleParts = (k: number) => changeParts((c) => scaling(k, c[0], c[1]));

  /**
   * Duplicates the picked parts: each copy is a new part, a little way off its source and selected, and is
   * added to the design when you commit. (A copy of a copy is a copy of the same part.)
   */
  const duplicateParts = useCallback(() => {
    const d = board.design;
    if (!d || designSel.length === 0) return;
    const made: Copy[] = [];
    const tag = Date.now().toString(36);
    const copies = [...(board.copies ?? [])];
    let moves = [...(board.moves ?? [])];
    designSel.forEach((id, i) => {
      const copyOf = copies.find((c) => c.id === id);
      const copy: Copy = { id: `${copyOf?.srcId ?? id}-copy-${tag}-${i}`, srcId: copyOf?.srcId ?? id };
      copies.push(copy);
      made.push(copy);
      // It starts where its source is now (moved or not), nudged down and right.
      const here = moves.find((m) => m.id === id)?.m ?? IDENTITY;
      const basis = insertCopies(d.svg, copies);
      moves = addChange({ ...d, svg: basis }, moves, [copy.id], mul(translation(24, 24), here), basis);
    });
    update((b) => ({ ...b, copies, moves }));
    setDesignSel(made.map((c) => c.id));
  }, [board.design, board.copies, board.moves, designSel, update]);

  const deleteSelected = useCallback(() => {
    const d = board.design;
    const copyIds = new Set((board.copies ?? []).map((c) => c.id));
    const picked = designSel.filter((id) => copyIds.has(id));
    if (picked.length > 0 && d) {
      // A duplicate that is deleted is simply gone: it never reached the design.
      update((b) => ({
        ...b,
        copies: (b.copies ?? []).filter((c) => !picked.includes(c.id)),
        moves: (b.moves ?? []).filter((m) => !picked.includes(m.id)),
        order: (b.order ?? []).map((r) => ({ ...r, ids: r.ids.filter((i) => !picked.includes(i)) })).filter((r) => r.ids.length),
      }));
      setDesignSel(designSel.filter((id) => !copyIds.has(id)));
      if (picked.length === designSel.length) return;
    }
    if (designSel.length > picked.length && d) {
      // Deleting a part of the design is an intent too: it is marked for removal until the commit.
      const index = openDesign(d.svg);
      const marks = designSel.filter((id) => !copyIds.has(id)).flatMap((id) => {
        const h = index?.describe(id);
        if (!h || d.rect.w === 0) return [];
        return [{ id, tag: h.tag, snippet: h.snippet, box: boxOnBoard(h.box, d.rect) }];
      });
      index?.close();
      update((b) => ({
        ...b,
        removals: [...b.removals, ...marks.filter((m) => !b.removals.some((r) => r.id === m.id))],
        moves: (b.moves ?? []).filter((m) => !designSel.includes(m.id)),
      }));
      setDesignSel([]);
      return;
    }
    if (!selectedId) return;
    update((b) => ({
      ...b,
      strokes: b.strokes.filter((s) => s.id !== selectedId),
      notes: b.notes.filter((n) => n.id !== selectedId),
    }));
    setSelectedId(null);
  }, [selectedId, designSel, board.design, board.copies, update]);

  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setDesignSel([]);
  }, []);

  const fit = useCallback(() => {
    const content = contentBounds(board.strokes, board.notes, 48);
    fitTo(board.design ? union(content, board.design.rect) : content);
  }, [board, fitTo]);

  // Zoom and fit shortcuts only work in navigation mode.
  const navigating = tool === "pan";
  const navFit = useCallback(() => navigating && fit(), [navigating, fit]);
  const navZoomBy = useCallback((f: number) => navigating && zoomBy(f), [navigating, zoomBy]);
  useKeyboardShortcuts({ undo, redo, deleteSelected, clearSelection, chooseTool, toolForKey, fit: navFit, zoomBy: navZoomBy, duplicate: tool === "select" ? duplicateParts : undefined });

  const empty = board.strokes.length === 0 && board.notes.length === 0 && !board.design;
  const hasContent = board.strokes.length > 0 || board.notes.length > 0 || board.removals.length > 0 || (board.moves?.length ?? 0) > 0 || (board.order?.length ?? 0) > 0 || (board.copies?.length ?? 0) > 0;

  /** How far a removal has got, while one runs. */
  const [replay, setReplay] = useState<ReplayProgress | null>(null);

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

  // While a commit is removed, the board follows the log: the design as far as it has come back.
  const replayView = useMemo(() => {
    if (!replay) return null;
    const { done } = replay;
    try {
      // Nothing back yet (the first commit is the one going): an empty design.
      const svg = done.length > 0 ? designAt(done, done.length - 1) : emptyLike(designAt(board.history ?? [], 0));
      return { svg, rect: (done[done.length - 1] ?? board.history?.[0])?.rect ?? board.design?.rect ?? null };
    } catch {
      return null;
    }
  }, [replay, board.history, board.design?.rect]);

  // What Copy SVG gives: the design as of the chosen commit, else the latest one.
  const copySvg = useMemo(() => {
    if (viewing === null || viewing >= history.length) return board.design?.svg ?? null;
    try {
      return designAt(history, viewing);
    } catch {
      return null;
    }
  }, [viewing, history, board.design?.svg]);

  /** Rewrite the change log: the design becomes `svg`, described by `last`, the newest commit left. */
  const restore = (b: BoardData, history: Commit[], svg: string | null): BoardData => {
    const last = history[history.length - 1];
    return {
      ...b,
      history,
      design: svg
        ? { svg, summary: last?.summary ?? "", answers: last?.answers ?? [], createdAt: last?.createdAt ?? Date.now(), rect: last?.rect ?? b.design?.rect ?? { x: 0, y: 0, w: 1, h: 1 } }
        : null,
      ...NO_DESIGN_EDITS,
    };
  };

  /** Back to commit k: later commits are dropped and the design is what it was then. */
  const resetHead = (k: number) => {
    update((b) => {
      const history = (b.history ?? []).slice(0, k + 1);
      return restore(b, history, designAt(history, k));
    });
    setViewing(null);
  };

  const boardNow = useRef(board);
  boardNow.current = board;

  /** Drop commit k alone and apply the later ones again, one by one; the agent adapts any that no longer fit. */
  const removeOne = async (k: number) => {
    const start = board.history ?? [];
    setViewing(null);
    setReplay({ removed: k + 1, total: start.length - k - 1, done: start.slice(0, k), working: start[k + 1], adapting: false });
    try {
      const r = await removeCommit(start, k, (misfit) => adaptCommit(defaultAgent, boardNow.current, misfit), (progress) => {
        setReplay(progress);
        if (!progress.adapting) return pause(); // the agent takes its own time
      });
      // Undo, reset or another board while it ran: that log is not this one, so leave it be.
      if (boardNow.current.history !== board.history) throw new Error("The change log changed meanwhile.");
      update((b) => restore(b, r.history, r.svg));
    } catch (err) {
      setStatus({ state: "error", message: `Nothing was removed. ${(err as Error).message}` });
    } finally {
      setReplay(null);
    }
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
          svg={copySvg}
          copied={copied}
          copy={copy}
          onClose={() => setPanelOpen(false)}
          viewing={viewing}
          onView={setViewing}
          onResetHead={resetHead}
          onRemove={removeOne}
          replay={replay}
          busy={replay !== null || status.state === "busy"}
          empty={empty}
          onClear={() => update((b) => ({ ...b, ...NO_CHANGES, design: null, history: [] }))}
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
          designSel={designSel}
          setDesignSel={setDesignSel}
          showDesign
          designOpacity={1}
          timeline={replayView ?? timeline}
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
          selectedParts={designSel.length}
          turnParts={turnParts}
          scaleParts={scaleParts}
          orderParts={orderParts}
          duplicateParts={duplicateParts}
          deleteParts={deleteSelected}
        />

        {status.state === "error" && (
          <div className="toast error" onClick={() => setStatus({ state: "idle" })}>
            {status.message}
          </div>
        )}
        {(status.state === "busy" || status.state === "done") && <CommitProgress done={status.state === "done"} />}
        {replay && <RemoveProgress replay={replay} />}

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
            title="Commit: the agent turns your sketch, notes and edits into the design, and logs it"
            aria-label="Commit"
            disabled={status.state === "busy" || replay !== null || !hasContent}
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
