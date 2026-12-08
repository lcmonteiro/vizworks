import { useCallback, useEffect, useRef, useState } from "react";
import { inArtifact, requestDesign } from "./agentClient";
import { Icon, type IconName } from "./icons";
import { Board, MAX_ZOOM, MIN_ZOOM, type Camera } from "./Board";
import { contentBounds, union } from "./geometry";
import { download, snapshot } from "./snapshot";
import { applyPatch, normalizeSvg, removeElements } from "./svgTools";
import type { DesignResponse, EraserLayer, TextStyle } from "./types";
import { DEFAULT_TEXT_STYLE, FONTS, FONT_IDS, TEXT_SIZES } from "./textStyle";
import type { Tool } from "./types";
import { useBoard } from "./useBoard";

const COLORS = ["#1f1f1f", "#e5484d", "#2f7df6", "#30a46c", "#f5a524"];
const WIDTHS = [2, 4, 8];
const ERASER_SIZES = [8, 16, 32];
const TOOLS: { id: Tool; label: string; key: string; icon: IconName }[] = [
  { id: "pen", label: "Pencil", key: "p", icon: "pencil" },
  { id: "text", label: "Text box: click where it goes", key: "t", icon: "text" },
  { id: "eraser", label: "Eraser", key: "e", icon: "eraser" },
  { id: "pan", label: "Eye: look around and zoom (or hold Space)", key: "v", icon: "eye" },
];

type Status = { state: "idle" } | { state: "busy" } | { state: "error"; message: string };

export function App() {
  const { board, update, checkpoint, undo, redo, canUndo, canRedo } = useBoard();
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[1]);
  const [eraserSize, setEraserSize] = useState(ERASER_SIZES[0]);
  const [textStyle, setTextStyle] = useState<TextStyle>(DEFAULT_TEXT_STYLE);
  const [eraserLayer, setEraserLayer] = useState<EraserLayer>("changes");
  const [camera, setCameraState] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDesign, setShowDesign] = useState(true);
  const [designOpacity, setDesignOpacity] = useState(1);
  const [status, setStatus] = useState<Status>({ state: "idle" });
  // Just the whiteboard by default; the agent panel opens on demand.
  const [panelOpen, setPanelOpen] = useState(false);
  const setCamera = useCallback((fn: (c: Camera) => Camera) => setCameraState(fn), []);

  // No design, no persistent layer to erase from.
  useEffect(() => {
    if (!board.design) setEraserLayer("changes");
  }, [board.design]);

  const [contextOpen, setContextOpen] = useState(false);
  // The agent's replies show over the board after each design, until dismissed.
  const [answersOpen, setAnswersOpen] = useState(false);
  const setContext = (context: string) => update((b) => ({ ...b, context }), false);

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

  const fit = useCallback(() => {
    const content = contentBounds(board.strokes, board.notes, 48);
    const r = board.design ? union(content, board.design.rect) : content;
    const el = document.querySelector(".viewport");
    if (!r || !el) return setCameraState({ x: 0, y: 0, zoom: 1 });
    const { width: vw, height: vh } = el.getBoundingClientRect();
    const zoom = Math.min(2, Math.max(MIN_ZOOM, Math.min(vw / r.w, vh / r.h)));
    setCameraState({ zoom, x: r.x + r.w / 2 - vw / zoom / 2, y: r.y + r.h / 2 - vh / zoom / 2 });
  }, [board]);

  const zoomBy = useCallback((factor: number) => {
    const el = document.querySelector(".viewport");
    if (!el) return;
    const { width: vw, height: vh } = el.getBoundingClientRect();
    setCameraState((c) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.zoom * factor));
      const wx = vw / 2 / c.zoom + c.x;
      const wy = vh / 2 / c.zoom + c.y;
      return { zoom, x: wx - vw / 2 / zoom, y: wy - vh / 2 / zoom };
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        deleteSelected();
      } else if (e.key === "Escape") {
        setSelectedId(null);
      } else if (!mod) {
        const match = TOOLS.find((x) => x.key === e.key.toLowerCase());
        if (match) chooseTool(match.id);
        if (e.key === "1") fit();
        if (e.key === "+" || e.key === "=") zoomBy(1.25);
        if (e.key === "-") zoomBy(0.8);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, deleteSelected, fit, chooseTool, zoomBy]);

  const empty = board.strokes.length === 0 && board.notes.length === 0 && !board.design;
  const hasContent = board.strokes.length > 0 || board.notes.length > 0 || board.removals.length > 0;

  const generate = async () => {
    const snap = await snapshot(board);
    if (!snap) return;
    setStatus({ state: "busy" });
    try {
      const request = { ...snap.request, brief: board.context };
      // Edits apply to the previous design; a whole SVG just gets cleaned up.
      const resolve = (r: DesignResponse) =>
        r.patch.length > 0 && !r.svg && board.design ? applyPatch(board.design.svg, r.patch) : normalizeSvg(r.svg);
      // Whatever the agent returns, what the person erased stays erased.
      const erased = board.removals.map((r) => r.id);
      const finish = (r: DesignResponse) => normalizeSvg(removeElements(resolve(r), erased));
      let data = await requestDesign(request, snap.canvas);
      let svg: string;
      try {
        svg = finish(data);
      } catch {
        // The edits did not fit the design (or the answer was unusable): ask once for the whole thing.
        data = await requestDesign({ ...request, image: snap.fullImage, patchable: false }, snap.canvas);
        svg = finish(data);
      }
      // The agent's replies, tied to the hint each one answers (by its number).
      const answers = (data.answers ?? []).flatMap((a) => {
        const hint = board.notes[a.n - 1];
        return hint ? [{ text: hint.text, answer: a.answer }] : [];
      });
      // The sketch and hints have done their job: leave just the design on the board.
      update((b) => ({
        ...b,
        design: { svg, summary: data.summary ?? "", rect: snap.rect, createdAt: Date.now(), answers },
        // The changes layer has been applied to the persistent layer: start the next round clean.
        strokes: [],
        notes: [],
        removals: [],
      }));
      setShowDesign(true);
      setAnswersOpen(answers.length > 0);
      setStatus({ state: "idle" });
    } catch (err) {
      setStatus({ state: "error", message: (err as Error).message });
    }
  };

  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setStatus({ state: "error", message: "Copying was blocked by the browser." });
    }
  };

  const exportBrief = async () => {
    const snap = await snapshot(board);
    if (!snap) return;
    const { image: _image, ...rest } = snap.request;
    if (inArtifact) {
      // Downloads are blocked inside an artifact: copy the brief instead.
      return copy("brief", JSON.stringify({ brief: board.context, ...rest }, null, 2));
    }
    download("vizworks-sketch.png", snap.canvas.toDataURL("image/png"));
    const json = JSON.stringify({ brief: board.context, ...rest, image: "vizworks-sketch.png" }, null, 2);
    download("vizworks-brief.json", URL.createObjectURL(new Blob([json], { type: "application/json" })));
  };

  const answers = board.design?.answers ?? [];

  return (
    <div className="app">
      <div className="stage">
      <Board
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
        showDesign={showDesign}
        designOpacity={designOpacity}
      />

      <div className="toolbar">
        <div className="bar-row">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              className={tool === t.id ? "on" : ""}
              title={`${t.label} (${t.key.toUpperCase()})`}
              onClick={() => chooseTool(t.id)}
            >
              <Icon name={t.icon} />
            </button>
          ))}
        <span className="sep" />
        <button title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}><Icon name="undo" /></button>
        <button title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}><Icon name="redo" /></button>
        <button
          title="Clear board"
          disabled={empty}
          onClick={() => update((b) => ({ context: b.context, strokes: [], notes: [], removals: [], design: null }))}
        >
          <Icon name="trash" />
        </button>
        <span className="sep" />
        <button
          className="generate"
          title="Ask the agent to design from your sketch and notes"
          disabled={status.state === "busy" || !hasContent}
          onClick={generate}
        >
          <Icon name="spark" size={16} />
          {status.state === "busy" ? "Designing…" : board.design ? "Update design" : "Generate design"}
        </button>
        <button className={panelOpen ? "on" : ""} title="Design, answers and export" onClick={() => setPanelOpen((o) => !o)}>
          <Icon name="panel" />
        </button>
        </div>
        {/* Options belong to the selected tool and only show while it is selected. */}
        {tool === "pen" && (
          <div className="bar-row options">
            {COLORS.map((c) => (
              <button
                key={c}
                className={`swatch${color === c ? " on" : ""}`}
                style={{ background: c }}
                title={c}
                onClick={() => setColor(c)}
              />
            ))}
            <span className="sep" />
            {WIDTHS.map((w) => (
              <button
                key={w}
                className={`width${width === w ? " on" : ""}`}
                title={`Line ${w}px`}
                onClick={() => setWidth(w)}
              >
                <span style={{ width: w + 2, height: w + 2 }} />
              </button>
            ))}
          </div>
        )}
        {tool === "text" && (
          <div className="bar-row options">
            {FONT_IDS.map((f) => (
              <button
                key={f}
                className={`font-btn${shownStyle.font === f ? " on" : ""}`}
                style={{ fontFamily: FONTS[f].css }}
                title={FONTS[f].label}
                onClick={() => changeStyle({ font: f })}
              >
                Aa
              </button>
            ))}
            <span className="sep" />
            <button
              className={`fmt${shownStyle.bold ? " on" : ""}`}
              style={{ fontWeight: 700 }}
              title="Bold"
              onClick={() => changeStyle({ bold: !shownStyle.bold })}
            >
              B
            </button>
            <button
              className={`fmt${shownStyle.italic ? " on" : ""}`}
              style={{ fontStyle: "italic", fontFamily: "Georgia, serif" }}
              title="Italic"
              onClick={() => changeStyle({ italic: !shownStyle.italic })}
            >
              I
            </button>
            <span className="sep" />
            {TEXT_SIZES.map((z) => (
              <button
                key={z.size}
                className={`fmt${shownStyle.size === z.size ? " on" : ""}`}
                title={`${z.label} (${z.size}px)`}
                onClick={() => changeStyle({ size: z.size })}
              >
                {z.label[0]}
              </button>
            ))}
          </div>
        )}
        {tool === "eraser" && (
          <div className="bar-row options">
            <button
              className={`seg${eraserLayer === "changes" ? " on" : ""}`}
              title="Erase your own marks (strokes, and removals you marked). Nothing reaches the agent."
              onClick={() => setEraserLayer("changes")}
            >
              Changes
            </button>
            <button
              className={`seg${eraserLayer === "design" ? " on" : ""}`}
              disabled={!board.design}
              title={board.design ? "Erase parts of the design: they are marked, and removed when you generate" : "No design yet"}
              onClick={() => setEraserLayer("design")}
            >
              Design
            </button>
            <span className="sep" />
            {ERASER_SIZES.map((e) => (
              <button
                key={e}
                className={`width${eraserSize === e ? " on" : ""}`}
                title={`Eraser ${e}px`}
                onClick={() => setEraserSize(e)}
              >
                <span style={{ width: e * 0.6 + 2, height: e * 0.6 + 2 }} />
              </button>
            ))}
          </div>
        )}
        {tool === "pan" && (
          <div className="bar-row options">
            <button title="Zoom out (-)" onClick={() => zoomBy(0.8)}><Icon name="minus" /></button>
            <span className="zoom" title="Zoom">{Math.round(camera.zoom * 100)}%</span>
            <button title="Zoom in (+)" onClick={() => zoomBy(1.25)}><Icon name="plus" /></button>
            <span className="sep" />
            <button className="text-btn" title="Fit to drawing (1)" onClick={fit}><Icon name="fit" size={18} />Fit to drawing</button>
          </div>
        )}
      </div>

      {status.state === "error" && (
        <div className="toast error" onClick={() => setStatus({ state: "idle" })}>
          {status.message}
        </div>
      )}
      {status.state === "busy" && <div className="toast">Claude is thinking. This can take a minute or two.</div>}

      {answersOpen && answers.length > 0 && (
        <div className="answers-card">
          <button className="close" title="Close" onClick={() => setAnswersOpen(false)}>×</button>
          {board.design?.summary && <p className="summary">{board.design.summary}</p>}
          <ul className="answers">
            {answers.map((a, i) => (
              <li key={i}>
                <i>{a.text}</i>
                <div>{a.answer}</div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="context">
        <button className={board.context.trim() ? "filled" : ""} onClick={() => setContextOpen((o) => !o)}>
          Board context{board.context.trim() ? " •" : ""}
        </button>
        {contextOpen && (
          <textarea
            autoFocus
            rows={4}
            value={board.context}
            placeholder="What is this board about? e.g. A landing page for a coffee shop, warm and minimal, for people in a hurry."
            onChange={(e) => setContext(e.target.value)}
          />
        )}
      </div>

      {empty && (
        <div className="hint">
          <h1>Sketch it, then ask for it</h1>
          <p>
            Draw with the pencil. <b>Double-click</b> switches between the pencil and the eye (look around, zoom). Pick <b>T</b> and click to place text. The eraser can clean your marks or mark parts of the design for removal.{" "}
            <b>Hold</b> a spot to leave a hint bubble for the agent there (an instruction, a question, anything). Then press <b>Generate design</b>.
          </p>
        </div>
      )}

      </div>

      {panelOpen && (
      <aside className="panel">
        <div className="panel-head">
          <h2>Agent</h2>
          <button title="Close panel" onClick={() => setPanelOpen(false)}>×</button>
        </div>

        {board.design && (
          <section>
            <h3>Design</h3>
            <img
              className="preview"
              alt="Design preview"
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(board.design.svg)}`}
            />
            {board.design.summary && <p>{board.design.summary}</p>}
            <label className="row">
              <input type="checkbox" checked={showDesign} onChange={(e) => setShowDesign(e.target.checked)} />
              Show on board
            </label>
            <label className="row">
              Opacity
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={designOpacity}
                onChange={(e) => setDesignOpacity(Number(e.target.value))}
              />
            </label>
            <div className="buttons">
              {inArtifact ? (
                <button onClick={() => copy("svg", board.design!.svg)}>{copied === "svg" ? "Copied" : "Copy SVG"}</button>
              ) : (
                <button
                  onClick={() =>
                    download(
                      "vizworks-design.svg",
                      URL.createObjectURL(new Blob([board.design!.svg], { type: "image/svg+xml" })),
                    )
                  }
                >
                  Download SVG
                </button>
              )}
              <button onClick={() => update((b) => ({ ...b, design: null, removals: [] }))}>Discard design</button>
            </div>
          </section>
        )}

        {answers.length > 0 && (
          <section>
            <h3>Answers</h3>
            <ul className="answers">
              {answers.map((a, i) => (
                <li key={i}>
                  <i>{a.text}</i>
                  <div>{a.answer}</div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h3>Hand off elsewhere</h3>
          <p className="muted">
            {inArtifact
              ? "Copy a JSON brief with every note and its position, for any other agent."
              : "Download the sketch as a PNG plus a JSON brief with every note, for any other agent."}
          </p>
          <button disabled={board.strokes.length === 0 && board.notes.length === 0} onClick={exportBrief}>
            {inArtifact ? (copied === "brief" ? "Copied" : "Copy brief") : "Export sketch + brief"}
          </button>
        </section>
      </aside>
      )}
    </div>
  );
}
