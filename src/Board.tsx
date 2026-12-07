import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { hitStroke, NOTE_WIDTH, strokePath, uid } from "./geometry";
import { INTENT_COLOR, INTENT_LABEL } from "./snapshot";
import type { Board as BoardData, Note, NoteIntent, Point, Stroke, Tool } from "./types";

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

interface Props {
  board: BoardData;
  update: (fn: (b: BoardData) => BoardData, record?: boolean) => void;
  checkpoint: () => void;
  tool: Tool;
  setTool: (t: Tool) => void;
  color: string;
  width: number;
  noteIntent: NoteIntent;
  camera: Camera;
  setCamera: (fn: (c: Camera) => Camera) => void;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  showDesign: boolean;
  designOpacity: number;
}

type Gesture =
  | { kind: "draw"; stroke: Stroke }
  | { kind: "erase"; recorded: boolean }
  | { kind: "pan"; last: Point }
  | { kind: "move-stroke"; id: string; last: Point; recorded: boolean }
  | { kind: "move-note"; id: string; last: Point; recorded: boolean };

const INTENTS: NoteIntent[] = ["idea", "change", "question"];

export function Board(props: Props) {
  const { board, update, checkpoint, tool, camera, setCamera, selectedId, setSelectedId } = props;
  const viewport = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [draft, setDraft] = useState<Stroke | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [focusNoteId, setFocusNoteId] = useState<string | null>(null);

  const toWorld = (clientX: number, clientY: number): Point => {
    const r = viewport.current!.getBoundingClientRect();
    return [(clientX - r.left) / camera.zoom + camera.x, (clientY - r.top) / camera.zoom + camera.y];
  };

  // Space-to-pan, like most canvas tools.
  useEffect(() => {
    const typing = (e: KeyboardEvent) =>
      e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement;
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space" && !typing(e)) {
        setSpaceHeld(true);
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => e.code === "Space" && setSpaceHeld(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // Wheel pans; ctrl/cmd + wheel (and trackpad pinch) zooms around the cursor.
  useEffect(() => {
    const el = viewport.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const sx = e.clientX - r.left;
        const sy = e.clientY - r.top;
        setCamera((c) => {
          const zoom = Math.min(4, Math.max(0.2, c.zoom * Math.exp(-e.deltaY * 0.01)));
          const wx = sx / c.zoom + c.x;
          const wy = sy / c.zoom + c.y;
          return { zoom, x: wx - sx / zoom, y: wy - sy / zoom };
        });
      } else {
        setCamera((c) => ({ ...c, x: c.x + e.deltaX / c.zoom, y: c.y + e.deltaY / c.zoom }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setCamera]);

  const panning = tool === "pan" || spaceHeld;

  const eraseAt = (p: Point) => {
    const g = gesture.current;
    if (g?.kind !== "erase") return;
    const tol = 8 / camera.zoom;
    const hit = board.strokes.some((s) => hitStroke(s, p, tol));
    if (!hit) return;
    if (!g.recorded) {
      checkpoint();
      g.recorded = true;
    }
    update((b) => ({ ...b, strokes: b.strokes.filter((s) => !hitStroke(s, p, tol)) }), false);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 2) return;
    // Keep focus where it is (a new note's textarea must keep it) and avoid text selection.
    e.preventDefault();
    viewport.current!.setPointerCapture(e.pointerId);
    const p = toWorld(e.clientX, e.clientY);

    if (panning || e.button === 1) {
      gesture.current = { kind: "pan", last: [e.clientX, e.clientY] };
      return;
    }
    switch (tool) {
      case "pen": {
        const stroke: Stroke = { id: uid(), points: [p], color: props.color, width: props.width };
        gesture.current = { kind: "draw", stroke };
        setDraft(stroke);
        break;
      }
      case "eraser":
        gesture.current = { kind: "erase", recorded: false };
        eraseAt(p);
        break;
      case "note":
        // Notes are created by double-click (see onDoubleClick), not a single click.
        setSelectedId(null);
        (document.activeElement as HTMLElement | null)?.blur();
        break;
      case "select": {
        const tol = 6 / camera.zoom;
        const hit = [...board.strokes].reverse().find((s) => hitStroke(s, p, tol));
        setSelectedId(hit?.id ?? null);
        if (hit) gesture.current = { kind: "move-stroke", id: hit.id, last: p, recorded: false };
        (document.activeElement as HTMLElement | null)?.blur();
        break;
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pan") {
      const dx = e.clientX - g.last[0];
      const dy = e.clientY - g.last[1];
      g.last = [e.clientX, e.clientY];
      setCamera((c) => ({ ...c, x: c.x - dx / c.zoom, y: c.y - dy / c.zoom }));
      return;
    }
    const p = toWorld(e.clientX, e.clientY);
    if (g.kind === "draw") {
      const last = g.stroke.points[g.stroke.points.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 1.5 / camera.zoom) return;
      g.stroke = { ...g.stroke, points: [...g.stroke.points, p] };
      setDraft(g.stroke);
    } else if (g.kind === "erase") {
      eraseAt(p);
    } else {
      const dx = p[0] - g.last[0];
      const dy = p[1] - g.last[1];
      g.last = p;
      if (!g.recorded) {
        checkpoint();
        g.recorded = true;
      }
      if (g.kind === "move-stroke") {
        update(
          (b) => ({
            ...b,
            strokes: b.strokes.map((s) =>
              s.id === g.id ? { ...s, points: s.points.map(([x, y]) => [x + dx, y + dy] as Point) } : s,
            ),
          }),
          false,
        );
      } else {
        update(
          (b) => ({ ...b, notes: b.notes.map((n) => (n.id === g.id ? { ...n, x: n.x + dx, y: n.y + dy } : n)) }),
          false,
        );
      }
    }
  };

  // The text box only appears on a double-click on empty canvas.
  const onDoubleClick = (e: React.MouseEvent) => {
    if (tool !== "select" && tool !== "note") return;
    if ((e.target as HTMLElement).closest(".note")) return;
    const p = toWorld(e.clientX, e.clientY);
    const note: Note = { id: uid(), x: p[0] - NOTE_WIDTH / 2, y: p[1] - 16, text: "", intent: props.noteIntent };
    update((b) => ({ ...b, notes: [...b.notes, note] }));
    setSelectedId(note.id);
    setFocusNoteId(note.id);
  };

  const onPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.kind === "draw") {
      setDraft(null);
      update((b) => ({ ...b, strokes: [...b.strokes, g.stroke] }));
    }
  };

  const startNoteDrag = (e: React.PointerEvent, note: Note) => {
    if (panning || e.button !== 0) return;
    e.stopPropagation();
    viewport.current!.setPointerCapture(e.pointerId);
    setSelectedId(note.id);
    gesture.current = { kind: "move-note", id: note.id, last: toWorld(e.clientX, e.clientY), recorded: false };
  };

  const cursor = panning
    ? gesture.current?.kind === "pan" ? "grabbing" : "grab"
    : tool === "pen" ? "crosshair"
    : tool === "eraser" ? "cell"
    : tool === "note" ? "text"
    : "default";

  const design = board.design;

  return (
    <div
      ref={viewport}
      className="viewport"
      style={{
        cursor,
        backgroundPosition: `${-camera.x * camera.zoom}px ${-camera.y * camera.zoom}px`,
        backgroundSize: `${24 * camera.zoom}px ${24 * camera.zoom}px`,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="world"
        style={{ transform: `scale(${camera.zoom}) translate(${-camera.x}px, ${-camera.y}px)` }}
      >
        {design && props.showDesign && (
          <img
            className="design-layer"
            alt="Agent design"
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(design.svg)}`}
            style={{
              left: design.rect.x,
              top: design.rect.y,
              width: design.rect.w,
              height: design.rect.h,
              opacity: props.designOpacity,
            }}
            draggable={false}
          />
        )}
        <svg className="ink" width="1" height="1">
          {board.strokes.map((s) => (
            <g key={s.id}>
              {s.id === selectedId && (
                <path d={strokePath(s.points)} stroke="#4f8cf7" strokeOpacity={0.35} strokeWidth={s.width + 10} />
              )}
              <path d={strokePath(s.points)} stroke={s.color} strokeWidth={s.width} />
            </g>
          ))}
          {draft && <path d={strokePath(draft.points)} stroke={draft.color} strokeWidth={draft.width} />}
        </svg>
        {board.notes.map((note, i) => (
          <NoteCard
            key={note.id}
            note={note}
            index={i + 1}
            selected={note.id === selectedId}
            autoFocus={note.id === focusNoteId}
            onFocused={() => setFocusNoteId(null)}
            onDragStart={(e) => startNoteDrag(e, note)}
            onSelect={() => setSelectedId(note.id)}
            onEditStart={checkpoint}
            onChange={(patch, record) =>
              update((b) => ({ ...b, notes: b.notes.map((n) => (n.id === note.id ? { ...n, ...patch } : n)) }), record)
            }
            onDelete={() => update((b) => ({ ...b, notes: b.notes.filter((n) => n.id !== note.id) }))}
          />
        ))}
      </div>
    </div>
  );
}

interface NoteProps {
  note: Note;
  index: number;
  selected: boolean;
  autoFocus: boolean;
  onFocused: () => void;
  onDragStart: (e: React.PointerEvent) => void;
  onSelect: () => void;
  onEditStart: () => void;
  onChange: (patch: Partial<Note>, record: boolean) => void;
  onDelete: () => void;
}

function NoteCard({ note, index, selected, autoFocus, onFocused, onDragStart, onSelect, onEditStart, onChange, onDelete }: NoteProps) {
  const text = useRef<HTMLTextAreaElement>(null);
  const editing = useRef(false);

  useLayoutEffect(() => {
    const t = text.current!;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
  }, [note.text]);

  useEffect(() => {
    if (autoFocus) {
      text.current!.focus();
      onFocused();
    }
  }, [autoFocus, onFocused]);

  const color = INTENT_COLOR[note.intent];
  const placeholder =
    note.intent === "question" ? "Ask the agent… e.g. what colour fits here?"
    : note.intent === "change" ? "Tell the agent what to change… e.g. make this a circle"
    : "Describe the idea…";

  return (
    <div
      className={`note${selected ? " selected" : ""}`}
      style={{ left: note.x, top: note.y, width: NOTE_WIDTH, borderColor: color }}
      onPointerDown={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      <div className="note-head" style={{ background: color }} onPointerDown={onDragStart}>
        <span className="note-num">#{index}</span>
        <div className="note-intents">
          {INTENTS.map((it) => (
            <button
              key={it}
              className={it === note.intent ? "on" : ""}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onChange({ intent: it }, true)}
              title={`Mark as ${INTENT_LABEL[it]}`}
            >
              {INTENT_LABEL[it]}
            </button>
          ))}
        </div>
        <button
          className="note-del"
          title="Delete note"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onDelete}
        >
          ×
        </button>
      </div>
      <textarea
        ref={text}
        rows={1}
        value={note.text}
        placeholder={placeholder}
        onBlur={() => (editing.current = false)}
        onChange={(e) => {
          // One undo step per editing session, taken on the first keystroke.
          if (!editing.current) {
            onEditStart();
            editing.current = true;
          }
          onChange({ text: e.target.value }, false);
        }}
      />
      {note.answer && (
        <div className="note-answer">
          <strong>Agent:</strong> {note.answer}
        </div>
      )}
    </div>
  );
}
