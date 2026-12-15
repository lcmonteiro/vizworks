import { useEffect, useRef, useState, type RefObject } from "react";
import { zoomAround, type Camera } from "../domain/camera";
import { eraseChanges, hitsChanges, removalAt } from "../domain/erase";
import { strokePath, uid } from "../domain/geometry";
import { openDesign, type DesignIndex } from "../domain/svgTools";
import type { Board as BoardData, EraserLayer, Note, Point, Rect, Stroke, TextStyle, Tool } from "../domain/types";
import { useLongPress } from "../hooks/useLongPress";
import { useSpaceHeld } from "../hooks/useSpaceHeld";
import { useWheelCamera } from "../hooks/useWheelCamera";
import { NoteCard } from "./NoteCard";

interface Props {
  /** The element the board draws into; the parent owns it to measure it. */
  viewportRef: RefObject<HTMLDivElement | null>;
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
  /** Eraser radius in screen pixels. */
  eraserSize: number;
  /** Erase from the changes layer (your marks) or the persistent one (the design). */
  eraserLayer: EraserLayer;
  /** Typography given to a new text box. */
  textStyle: TextStyle;
  camera: Camera;
  setCamera: (fn: (c: Camera) => Camera) => void;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  showDesign: boolean;
  /** A past commit to show instead of the latest design: the design as of then, earlier work faded. */
  timeline: { svg: string; rect: Rect | null } | null;
  designOpacity: number;
}

const DOT_DELAY_MS = 250;
const TAP_SLOP = 8; // screen px a tap may wander and still count as a tap

type Gesture =
  | { kind: "draw"; stroke: Stroke }
  | { kind: "erase"; recorded: boolean; layer: EraserLayer; index: DesignIndex | null }
  | { kind: "pan"; last: Point }
  | { kind: "pinch"; cx: number; cy: number; dist: number }
  | { kind: "move-note"; id: string; last: Point; recorded: boolean }
  | { kind: "area"; id: string; origin: Point }
  | { kind: "tap-text"; world: Point; screen: Point };

/** A stroke's drawn width: its own, but never thinner than the theme's minimum. */
const lineWidth = (w: number) => `max(${w}px, var(--min-stroke, 0px))`;

export function Board(props: Props) {
  const { board, update, checkpoint, tool, camera, setCamera, selectedId, setSelectedId } = props;
  const viewport = props.viewportRef;
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const [draft, setDraft] = useState<Stroke | null>(null);
  const spaceHeld = useSpaceHeld();
  const longPress = useLongPress(viewport);
  // A tap with the pencil becomes a dot once the double-click window passes without a second tap.
  /** A box made by a long press takes the keyboard when the finger lifts, so touch keyboards open. */
  const focusOnRelease = useRef<string | null>(null);
  const pendingDot = useRef<{ timer: number; x: number; y: number } | null>(null);
  const secondTap = useRef(false); // the press now in progress is the second tap of a double-click
  const cancelDot = () => {
    if (pendingDot.current) window.clearTimeout(pendingDot.current.timer);
    pendingDot.current = null;
  };
  useEffect(() => cancelDot, []);
  const [focusNoteId, setFocusNoteId] = useState<string | null>(null);

  const toWorld = (clientX: number, clientY: number): Point => {
    const r = viewport.current!.getBoundingClientRect();
    return [(clientX - r.left) / camera.zoom + camera.x, (clientY - r.top) / camera.zoom + camera.y];
  };

  // Zoom and pan belong to navigation mode (the eye tool, or Space held).
  const panning = tool === "pan" || spaceHeld;
  useWheelCamera(viewport, setCamera, panning);

  // Text is only selected and edited with the text tool.
  useEffect(() => {
    if (tool !== "text" && board.notes.find((n) => n.id === selectedId)?.intent === "text") setSelectedId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  /** Eye mode: hold still for a moment and a hint bubble for the agent appears, pointing there. */
  const startPress = (e: React.PointerEvent, world: Point) => {
    longPress.start(e, () => {
      if (gesture.current?.kind === "erase") gesture.current.index?.close();
      gesture.current = null; // drop the stroke or erase that began with this press
      setDraft(null);
      const note: Note = { id: uid(), x: world[0], y: world[1], text: "", intent: "hint" };
      update((b) => ({ ...b, notes: [...b.notes, note] }));
      setSelectedId(note.id);
      focusOnRelease.current = note.id;
      // Keep the finger down and drag: the hint becomes about the rectangle to where it lifts.
      gesture.current = { kind: "area", id: note.id, origin: world };
    });
  };

  const eraseAt = (p: Point) => {
    const g = gesture.current;
    if (g?.kind !== "erase") return;
    const record = () => {
      if (!g.recorded) {
        checkpoint();
        g.recorded = true;
      }
    };
    if (g.layer === "design") {
      // Persistent layer: mark the design element under the eraser for removal.
      if (!g.index) return;
      const removal = removalAt(board, g.index, p);
      if (!removal) return;
      record();
      update(
        (b) => (b.removals.some((r) => r.id === removal.id) ? b : { ...b, removals: [...b.removals, removal] }),
        false,
      );
      return;
    }
    const tol = props.eraserSize / camera.zoom;
    if (!hitsChanges(board, p, tol)) return;
    record();
    update((b) => eraseChanges(b, p, tol), false);
  };

  const beginPinch = () => {
    const [a, b] = [...pointers.current.values()];
    longPress.clear();
    setDraft(null);
    if (gesture.current?.kind === "erase") gesture.current.index?.close();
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
    if (pointers.current.size === 2) return panning ? beginPinch() : undefined; // pinch-zoom only in navigation mode
    if (pointers.current.size > 2) return;

    // A second tap near a waiting dot is a double-click: no dot.
    if (pendingDot.current && Math.hypot(e.clientX - pendingDot.current.x, e.clientY - pendingDot.current.y) <= 12) {
      cancelDot();
      secondTap.current = true;
    }
    (document.activeElement as HTMLElement | null)?.blur();
    setSelectedId(null);
    const p = toWorld(e.clientX, e.clientY);

    if (panning) {
      gesture.current = { kind: "pan", last: [e.clientX, e.clientY] };
      if (e.button !== 1) startPress(e, p);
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
        gesture.current = {
          kind: "erase",
          recorded: false,
          layer: props.eraserLayer,
          index: props.eraserLayer === "design" && board.design ? openDesign(board.design.svg) : null,
        };
        eraseAt(p);
        break;
      case "text":
        // A tap places a text box; dragging away from the spot cancels it, so no stray boxes.
        gesture.current = { kind: "tap-text", world: p, screen: [e.clientX, e.clientY] };
        break;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    longPress.move(e);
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
      // The world point that was under the old centre ends up under the new one.
      const from = { x: prev.cx - r.left, y: prev.cy - r.top };
      const to = { x: cx - r.left, y: cy - r.top };
      setCamera((c) => zoomAround(c, from, c.zoom * (dist / prev.dist), to));
      return;
    }
    if (g.kind === "pan") {
      const dx = e.clientX - g.last[0];
      const dy = e.clientY - g.last[1];
      g.last = [e.clientX, e.clientY];
      setCamera((c) => ({ ...c, x: c.x - dx / c.zoom, y: c.y - dy / c.zoom }));
      return;
    }
    if (g.kind === "tap-text") {
      if (Math.hypot(e.clientX - g.screen[0], e.clientY - g.screen[1]) > TAP_SLOP) gesture.current = null;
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
    } else if (g.kind === "area") {
      const [ox, oy] = g.origin;
      const big = Math.hypot(p[0] - ox, p[1] - oy) > 8 / camera.zoom;
      const area = big ? { x: Math.min(ox, p[0]), y: Math.min(oy, p[1]), w: Math.abs(p[0] - ox), h: Math.abs(p[1] - oy) } : undefined;
      update(
        (b) => ({
          ...b,
          notes: b.notes.map((n) => {
            if (n.id !== g.id) return n;
            const { area: _old, ...rest } = n;
            return area ? { ...rest, area, x: area.x + area.w / 2, y: area.y } : { ...rest, x: ox, y: oy };
          }),
        }),
        false,
      );
    } else {
      const dx = p[0] - g.last[0];
      const dy = p[1] - g.last[1];
      g.last = p;
      if (!g.recorded) {
        checkpoint();
        g.recorded = true;
      }
      update(
        (b) => ({ ...b, notes: b.notes.map((n) => (n.id === g.id ? { ...n, x: n.x + dx, y: n.y + dy, ...(n.area ? { area: { ...n.area, x: n.area.x + dx, y: n.area.y + dy } } : {}) } : n)) }),
        false,
      );
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    longPress.clear();
    if (focusOnRelease.current) {
      const id = focusOnRelease.current;
      focusOnRelease.current = null;
      viewport.current?.querySelector<HTMLTextAreaElement>(`textarea[data-note-id="${id}"]`)?.focus();
    }
    const wasSecondTap = secondTap.current;
    secondTap.current = false;
    const g = gesture.current;
    if (g?.kind === "pinch") {
      if (pointers.current.size < 2) gesture.current = null;
      return;
    }
    gesture.current = null;
    if (g?.kind === "tap-text" && e.type === "pointerup") {
      const note: Note = { id: uid(), x: g.world[0], y: g.world[1], text: "", intent: "text", centered: true, style: props.textStyle };
      update((b) => ({ ...b, notes: [...b.notes, note] }));
      setSelectedId(note.id);
      setFocusNoteId(note.id);
    }
    // Tapping the edge of a box, without moving it, edits its text.
    if (g?.kind === "move-note" && !g.recorded) setFocusNoteId(g.id);
    if (g?.kind === "erase") g.index?.close();
    if (g?.kind === "draw") {
      setDraft(null);
      if (g.stroke.points.length >= 2) update((b) => ({ ...b, strokes: [...b.strokes, g.stroke] }));
      else if (e.type === "pointerup" && !wasSecondTap) {
        // A tap without movement may be half of a double-click: draw the dot only if no second tap follows.
        cancelDot();
        const dot = g.stroke;
        pendingDot.current = {
          x: e.clientX,
          y: e.clientY,
          timer: window.setTimeout(() => {
            pendingDot.current = null;
            update((b) => ({ ...b, strokes: [...b.strokes, dot] }));
          }, DOT_DELAY_MS),
        };
      }
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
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
        {props.timeline && props.timeline.rect && props.showDesign ? (
          <img
            className="design-layer"
            alt="The design as of the chosen commit"
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(props.timeline.svg)}`}
            style={{
              left: props.timeline.rect.x,
              top: props.timeline.rect.y,
              width: props.timeline.rect.w,
              height: props.timeline.rect.h,
              opacity: props.designOpacity,
            }}
            draggable={false}
          />
        ) : (
          design && props.showDesign && (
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
          )
        )}
        {board.removals.map((r) => (
          <span
            key={r.id}
            className="removal-mark"
            title="Marked for removal. Erase it with the Changes eraser to keep it."
            style={{ left: r.box.x, top: r.box.y, width: r.box.w, height: r.box.h }}
          />
        ))}
        <svg className="ink" width="1" height="1">
          {board.strokes.map((s) => (
            <path key={s.id} d={strokePath(s.points)} style={{ stroke: s.color, strokeWidth: lineWidth(s.width) }} />
          ))}
          {draft && <path d={strokePath(draft.points)} style={{ stroke: draft.color, strokeWidth: lineWidth(draft.width) }} />}
        </svg>
        {board.notes.map((note) => (
          <NoteCard
            key={note.id}
            note={note}
            selected={note.id === selectedId}
            autoFocus={note.id === focusNoteId}
            locked={note.intent === "text" && tool !== "text"}
            onFocused={() => setFocusNoteId(null)}
            onDragStart={(e) => startNoteDrag(e, note)}
            onSelect={() => setSelectedId(note.id)}
            onEditStart={checkpoint}
            onChange={(patch, record) =>
              update((b) => ({ ...b, notes: b.notes.map((n) => (n.id === note.id ? { ...n, ...patch } : n)) }), record)
            }
            onDelete={() => update((b) => ({ ...b, notes: b.notes.filter((n) => n.id !== note.id) }))}
            onEmptyBlur={() =>
              update((b) => ({ ...b, notes: b.notes.filter((n) => n.id !== note.id || n.text.trim()) }), false)
            }
          />
        ))}
      </div>
      {longPress.ring && <span className="press-ring" style={{ left: longPress.ring.x, top: longPress.ring.y }} />}
    </div>
  );
}
