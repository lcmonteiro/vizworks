import { useCallback, useEffect, useState } from "react";
import { inArtifact, requestDesign } from "./agentClient";
import { Board, type Camera } from "./Board";
import { contentBounds, union } from "./geometry";
import { download, INTENT_COLOR, INTENT_LABEL, snapshot } from "./snapshot";
import type { NoteIntent, Tool } from "./types";
import { useBoard } from "./useBoard";

const COLORS = ["#1f1f1f", "#e5484d", "#2f7df6", "#30a46c", "#f5a524"];
const WIDTHS = [2, 4, 8];
const TOOLS: { id: Tool; label: string; key: string; icon: string }[] = [
  { id: "select", label: "Select / move", key: "v", icon: "↖" },
  { id: "pen", label: "Draw", key: "p", icon: "✎" },
  { id: "eraser", label: "Erase", key: "e", icon: "⌫" },
  { id: "note", label: "Note type (then double-click the board)", key: "n", icon: "▤" },
  { id: "pan", label: "Pan (or hold Space)", key: "h", icon: "✋" },
];

type Status = { state: "idle" } | { state: "busy" } | { state: "error"; message: string };

export function App() {
  const { board, update, checkpoint, undo, redo, canUndo, canRedo } = useBoard();
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[1]);
  const [noteIntent, setNoteIntent] = useState<NoteIntent>("idea");
  const [camera, setCameraState] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDesign, setShowDesign] = useState(true);
  const [designOpacity, setDesignOpacity] = useState(1);
  const [brief, setBrief] = useState(() => {
    try {
      return localStorage.getItem("vizworks.brief") ?? "";
    } catch {
      return "";
    }
  });
  const [status, setStatus] = useState<Status>({ state: "idle" });
  // Just the whiteboard by default; the agent panel opens on demand.
  const [panelOpen, setPanelOpen] = useState(false);
  const setCamera = useCallback((fn: (c: Camera) => Camera) => setCameraState(fn), []);

  useEffect(() => {
    try {
      localStorage.setItem("vizworks.brief", brief);
    } catch {
      /* storage unavailable */
    }
  }, [brief]);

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
    const zoom = Math.min(2, Math.max(0.2, Math.min(vw / r.w, vh / r.h)));
    setCameraState({ zoom, x: r.x + r.w / 2 - vw / zoom / 2, y: r.y + r.h / 2 - vh / zoom / 2 });
  }, [board]);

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
        if (match) setTool(match.id);
        if (e.key === "1") fit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, deleteSelected, fit]);

  const empty = board.strokes.length === 0 && board.notes.length === 0 && !board.design;

  const generate = async () => {
    const snap = await snapshot(board);
    if (!snap) return;
    setStatus({ state: "busy" });
    try {
      const data = await requestDesign({ ...snap.request, brief }, snap.canvas);
      const answers = new Map((data.answers ?? []).map((a) => [a.n, a.answer]));
      update((b) => ({
        ...b,
        design: { svg: data.svg, summary: data.summary ?? "", rect: snap.rect, createdAt: Date.now() },
        notes: b.notes.map((n, i) => ({ ...n, answer: answers.get(i + 1) })),
      }));
      setShowDesign(true);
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
      return copy("brief", JSON.stringify({ brief, ...rest }, null, 2));
    }
    download("vizworks-sketch.png", snap.canvas.toDataURL("image/png"));
    const json = JSON.stringify({ brief, ...rest, image: "vizworks-sketch.png" }, null, 2);
    download("vizworks-brief.json", URL.createObjectURL(new Blob([json], { type: "application/json" })));
  };

  const answered = board.notes
    .map((n, i) => ({ n: i + 1, note: n }))
    .filter((x) => x.note.answer);

  return (
    <div className="app">
      <Board
        board={board}
        update={update}
        checkpoint={checkpoint}
        tool={tool}
        setTool={setTool}
        color={color}
        width={width}
        noteIntent={noteIntent}
        camera={camera}
        setCamera={setCamera}
        selectedId={selectedId}
        setSelectedId={setSelectedId}
        showDesign={showDesign}
        designOpacity={designOpacity}
      />

      <div className="toolbar">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={tool === t.id ? "on" : ""}
            title={`${t.label} (${t.key.toUpperCase()})`}
            onClick={() => setTool(t.id)}
          >
            {t.icon}
          </button>
        ))}
        <span className="sep" />
        {tool === "note" ? (
          (["idea", "change", "question"] as NoteIntent[]).map((it) => (
            <button
              key={it}
              className={`chip${noteIntent === it ? " on" : ""}`}
              style={{ ["--chip" as string]: INTENT_COLOR[it] }}
              onClick={() => setNoteIntent(it)}
            >
              {INTENT_LABEL[it]}
            </button>
          ))
        ) : (
          <>
            {COLORS.map((c) => (
              <button
                key={c}
                className={`swatch${color === c ? " on" : ""}`}
                style={{ background: c }}
                title={c}
                onClick={() => {
                  setColor(c);
                  if (tool !== "pen") setTool("pen");
                }}
              />
            ))}
            <span className="sep" />
            {WIDTHS.map((w) => (
              <button
                key={w}
                className={`width${width === w ? " on" : ""}`}
                title={`Line ${w}px`}
                onClick={() => {
                  setWidth(w);
                  if (tool !== "pen") setTool("pen");
                }}
              >
                <span style={{ width: w + 2, height: w + 2 }} />
              </button>
            ))}
          </>
        )}
        <span className="sep" />
        <button title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}>↶</button>
        <button title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}>↷</button>
        <button title="Fit to content (1)" onClick={fit}>⤢</button>
        <button
          title="Clear board"
          disabled={empty}
          onClick={() => update(() => ({ strokes: [], notes: [], design: null }))}
        >
          🗑
        </button>
        <span className="sep" />
        <button
          className="generate"
          title="Ask the agent to design from your sketch and notes"
          disabled={status.state === "busy" || (board.strokes.length === 0 && board.notes.length === 0)}
          onClick={generate}
        >
          {status.state === "busy" ? "Designing…" : board.design ? "Update design" : "Generate design"}
        </button>
        <button className={panelOpen ? "on" : ""} title="Agent panel: brief, design, export" onClick={() => setPanelOpen((o) => !o)}>
          ☰
        </button>
      </div>

      {status.state === "error" && (
        <div className="toast error" onClick={() => setStatus({ state: "idle" })}>
          {status.message}
        </div>
      )}
      {status.state === "busy" && <div className="toast">Claude is thinking. This can take a minute or two.</div>}

      {empty && (
        <div className="hint">
          <h1>Sketch it, then ask for it</h1>
          <p>
            Draw rough shapes with the pen. <b>Double-click</b> the board to add a note next to them. Mark a note as an <b>Idea</b>, a{" "}
            <b>Change</b> (“make this a circle”) or an <b>Ask</b> (“what colour fits?”). Then press{" "}
            <b>Generate design</b> and the agent turns it into a polished version.
          </p>
        </div>
      )}

      {panelOpen && (
      <aside className="panel">
        <div className="panel-head">
          <h2>Agent</h2>
          <button title="Close panel" onClick={() => setPanelOpen(false)}>×</button>
        </div>
        <label className="field">
          <span>What are you designing?</span>
          <textarea
            rows={3}
            value={brief}
            placeholder="e.g. A landing page for a coffee shop, warm and minimal"
            onChange={(e) => setBrief(e.target.value)}
          />
        </label>
        <button
          className="primary"
          disabled={status.state === "busy" || (board.strokes.length === 0 && board.notes.length === 0)}
          onClick={generate}
        >
          {status.state === "busy" ? "Designing…" : board.design ? "Update design" : "Generate design"}
        </button>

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
              <button
                title="Remove your sketch marks and notes, keep the design, and sketch the next round on top of it"
                onClick={() => update((b) => ({ ...b, strokes: [], notes: [] }))}
              >
                Clear sketch, keep design
              </button>
              <button onClick={() => update((b) => ({ ...b, design: null }))}>Discard design</button>
            </div>
          </section>
        )}

        {answered.length > 0 && (
          <section>
            <h3>Answers</h3>
            <ul className="answers">
              {answered.map(({ n, note }) => (
                <li key={note.id}>
                  <b>#{n}</b> <i>{note.text}</i>
                  <div>{note.answer}</div>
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
