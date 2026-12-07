import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { hitStroke, NOTE_WIDTH, strokePath, uid } from "./geometry";
import { INTENT_COLOR, INTENT_LABEL } from "./snapshot";
import type { Board as BoardData, Note, NoteIntent, Point, Stroke, Tool } from "./types";

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 5;
const LONG_PRESS_MS = 550;
const LONG_PRESS_SLOP = 8; // screen px the pointer may wander during a long press

interface Props {
  board: BoardData;
  update: (fn: (b: BoardData) => BoardData, record?: boolean) => void;
  checkpoint: () => void;
  tool: Tool;
  /** Switch to a tool and remember it (used after placing a text box). */
  setTool: (t: Tool) => void;
  /** Double-click: toggle between the drawing tool and move/zoom. */
  onToggleMode: () => void;
  color: string;
  width: number;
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
  | { kind: "pinch"; cx: number; cy: number; dist: number }
  | { kind: "move-note"; id: string; last: Point; recorded: boolean };

const AGENT_INTENTS: NoteIntent[] = ["idea", "change", "question"];

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export function Board(props: Props) {
  const { board, update, checkpoint, tool, camera, setCamera, selectedId, setSelectedId } = props;
  const viewport = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<Stroke | null>(null);
  const [ring, setRing] = useState<{ x: number; y: number } | null>(null);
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
          const zoom = clampZoom(c.zoom * Math.exp(-e.deltaY * 0.01));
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

  useEffect(() => () => clearPress(), []);

  const panning = tool === "pan" || spaceHeld;

  function clearPress() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
    setRing(null);
  }

  /** Hold still for a moment and a note for the agent appears there. */
  const startPress = (e: React.PointerEvent, world: Point) => {
    clearPress();
    const r = viewport.current!.getBoundingClientRect();
    const timer = window.setTimeout(() => {
      press.current = null;
      setRing(null);
      gesture.current = null; // drop the stroke or erase that began with this press
      setDraft(null);
      const note: Note = { id: uid(), x: world[0] - 12, y: world[1] - 12, text: "", intent: "idea" };
      update((b) => ({ ...b, notes: [...b.notes, note] }));
      setSelectedId(note.id);
      setFocusNoteId(note.id);
    }, LONG_PRESS_MS);
    press.current = { timer, x: e.clientX, y: e.clientY };
    setRing({ x: e.clientX - r.left, y: e.clientY - r.top });
  };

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

  const beginPinch = () => {
    const [a, b] = [...pointers.current.values()];
    clearPress();
    setDraft(null);
    gesture.current = {
      kind: "pinch",
      cx: (a[0] + b[0]) / 2,
      cy: (a[1] + b[1]) / 2,
      dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1,
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 2) return;
    // Keep focus where it is (a new text box must keep it) and avoid text selection.
    e.preventDefault();
    viewport.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.current.size === 2) return beginPinch();
    if (pointers.current.size > 2) return;

    (document.activeElement as HTMLElement | null)?.blur();
    setSelectedId(null);
    const p = toWorld(e.clientX, e.clientY);

    if (panning || e.button === 1) {
      gesture.current = { kind: "pan", last: [e.clientX, e.clientY] };
      if (e.button !== 1) startPress(e, p);
      return;
    }
    switch (tool) {
      case "pen": {
        const stroke: Stroke = { id: uid(), points: [p], color: props.color, width: props.width };
        gesture.current = { kind: "draw", stroke };
        setDraft(stroke);
        startPress(e, p);
        break;
      }
      case "eraser":
        gesture.current = { kind: "erase", recorded: false };
        eraseAt(p);
        startPress(e, p);
        break;
      case "text": {
        const note: Note = { id: uid(), x: p[0], y: p[1], text: "", intent: "text" };
        update((b) => ({ ...b, notes: [...b.notes, note] }));
        setSelectedId(note.id);
        setFocusNoteId(note.id);
        props.setTool("pen");
        break;
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > LONG_PRESS_SLOP) {
      clearPress();
    }
    const g = gesture.current;
    if (!g) return;

    if (g.kind === "pinch") {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const cx = (a[0] + b[0]) / 2;
      const cy = (a[1] + b[1]) / 2;
      const dist = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      const r = viewport.current!.getBoundingClientRect();
      const prev = { cx: g.cx, cy: g.cy, dist: g.dist };
      g.cx = cx;
      g.cy = cy;
      g.dist = dist;
      setCamera((c) => {
        const zoom = clampZoom(c.zoom * (dist / prev.dist));
        // The world point that was under the old centre ends up under the new one.
        const wx = (prev.cx - r.left) / c.zoom + c.x;
        const wy = (prev.cy - r.top) / c.zoom + c.y;
        return { zoom, x: wx - (cx - r.left) / zoom, y: wy - (cy - r.top) / zoom };
      });
      return;
    }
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
      update(
        (b) => ({ ...b, notes: b.notes.map((n) => (n.id === g.id ? { ...n, x: n.x + dx, y: n.y + dy } : n)) }),
        false,
      );
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    clearPress();
    const g = gesture.current;
    if (g?.kind === "pinch") {
      if (pointers.current.size < 2) gesture.current = null;
      return;
    }
    gesture.current = null;
    if (g?.kind === "draw") {
      setDraft(null);
      // A press without movement is not a drawing (it is half of a double-click).
      if (g.stroke.points.length >= 2) update((b) => ({ ...b, strokes: [...b.strokes, g.stroke] }));
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".note")) return;
    props.onToggleMode();
  };

  const startNoteDrag = (e: React.PointerEvent, note: Note) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    viewport.current!.setPointerCapture(e.pointerId);
    setSelectedId(note.id);
    gesture.current = { kind: "move-note", id: note.id, last: toWorld(e.clientX, e.clientY), recorded: false };
  };

  const cursor = panning
    ? gesture.current?.kind === "pan" ? "grabbing" : "grab"
    : tool === "pen" ? "crosshair"
    : tool === "eraser" ? "cell"
    : "text";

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
            <path key={s.id} d={strokePath(s.points)} stroke={s.color} strokeWidth={s.width} />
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
            onEmptyBlur={() =>
              update((b) => ({ ...b, notes: b.notes.filter((n) => n.id !== note.id || n.text.trim() || n.answer) }), false)
            }
          />
        ))}
      </div>
      {ring && <span className="press-ring" style={{ left: ring.x, top: ring.y }} />}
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
  onEmptyBlur: () => void;
}

function NoteCard({ note, index, selected, autoFocus, onFocused, onDragStart, onSelect, onEditStart, onChange, onDelete, onEmptyBlur }: NoteProps) {
  const text = useRef<HTMLTextAreaElement>(null);
  const editing = useRef(false);
  const isText = note.intent === "text";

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

  const field = (
    <textarea
      ref={text}
      rows={1}
      value={note.text}
      placeholder={
        isText ? "Type text…"
        : note.intent === "question" ? "Ask the agent… e.g. what colour fits here?"
        : note.intent === "change" ? "Tell the agent what to change… e.g. make this a circle"
        : "Hint for the agent…"
      }
      onBlur={() => {
        editing.current = false;
        onEmptyBlur();
      }}
      onChange={(e) => {
        // One undo step per editing session, taken on the first keystroke.
        if (!editing.current) {
          onEditStart();
          editing.current = true;
        }
        onChange({ text: e.target.value }, false);
      }}
    />
  );

  if (isText) {
    return (
      <div
        className={`note text-box${selected ? " selected" : ""}`}
        style={{ left: note.x, top: note.y, width: NOTE_WIDTH }}
        onPointerDown={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <div className="text-bar">
          <span className="grip" title="Drag to move" onPointerDown={onDragStart}>⠿</span>
          <button
            title="Delete text"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onDelete}
          >
            ×
          </button>
        </div>
        {field}
      </div>
    );
  }

  const color = INTENT_COLOR[note.intent];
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
          {AGENT_INTENTS.map((it) => (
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
      {field}
      {note.answer && (
        <div className="note-answer">
          <strong>Agent:</strong> {note.answer}
        </div>
      )}
    </div>
  );
}
