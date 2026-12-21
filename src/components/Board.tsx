import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { zoomAround, type Camera } from "../domain/camera";
import { eraseChanges, hitsChanges, removalAt } from "../domain/erase";
import { strokePath, uid } from "../domain/geometry";
import { addChange, composeIntent, openDesign, selectionQuad, selectionRects, type DesignIndex } from "../domain/svgTools";
import { centreOf, moveQuad, apply, rotation, translation, type Mat, type Quad } from "../domain/transform";
import type { Board as BoardData, EraserLayer, Move, Note, Point, Rect, Stroke, TextStyle, Tool } from "../domain/types";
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
  /** The design parts picked with the select tool, by element id. */
  designSel: string[];
  setDesignSel: (ids: string[]) => void;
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
  | { kind: "tap-text"; world: Point; screen: Point }
  | { kind: "marquee"; origin: Point; add: boolean }
  /** A press on a part that is not picked yet: it is picked when the finger lifts, not before. */
  | { kind: "pick"; id: string; add: boolean; screen: Point; origin: Point }
  | {
      kind: "xform";
      mode: "move" | "scale" | "rotate" | "edge";
      /** For "edge": the axis being stretched on its own. */
      axis?: "x" | "y";
      /** The design as the person sees it when the drag begins, and the moves then. */
      working: string;
      moves0: Move[];
      ids: string[];
      quad: Quad;
      start: Point;
      /** The corner opposite the one being dragged (scale). */
      anchor: Point;
      recorded: boolean;
      shift: boolean;
      /** The picked parts' boxes when the drag began. */
      rects: Rect[];
      /** The part pressed, when the press may turn out to be a plain tap (which then picks just that part). */
      tap?: string;
    };

/** How far (screen px) the turn handle stands off the top edge of the selection. */
/** A scale factor that may be negative (a mirror), but never closer to zero than 5%. */
const signedFactor = (k: number) => (Math.abs(k) < 0.05 ? (k < 0 ? -0.05 : 0.05) : k);

const TURN_OFFSET = 40;
/** Radius (screen px) of the invisible touch target around each handle. */
const HIT_RADIUS = 26;

/** A stroke's drawn width: its own, but never thinner than the theme's minimum. */
const lineWidth = (w: number) => `max(${w}px, var(--min-stroke, 0px))`;

export function Board(props: Props) {
  const { board, update, checkpoint, tool, camera, setCamera, selectedId, setSelectedId } = props;
  const viewport = props.viewportRef;
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const [draft, setDraft] = useState<Stroke | null>(null);
  const { designSel, setDesignSel } = props;
  // While a transform is being dragged the frame follows the pointer; at rest it hugs the selected parts.
  const [liveQuad, setLiveQuad] = useState<Quad | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  // The person's select edits are intents: the design underneath is untouched. The moved parts show
  // twice: faded where they were (the shadow), and solid where the person put them (the ghost).
  const moves = board.moves ?? [];
  const view = useMemo(() => {
    const d = board.design;
    if (!d || (moves.length === 0 && !board.order?.length && !board.copies?.length)) return null;
    try {
      return composeIntent(d, moves, board.order, board.copies);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.design?.svg, board.design?.rect, board.moves, board.order, board.copies]);
  const workSvg = view?.working ?? board.design?.svg ?? "";
  // Pasted copies are new parts of the design: each is marked as an addition until the commit.
  const newMarks = useMemo(
    () => (board.design && board.copies?.length ? selectionRects({ ...board.design, svg: workSvg }, board.copies.map((c) => c.id)) : []),
    [board.design, board.copies, workSvg],
  );
  const restQuad = useMemo(
    () => (!liveQuad && props.tool === "select" && board.design ? selectionQuad({ ...board.design, svg: workSvg }, designSel) : null),
    [liveQuad, props.tool, board.design, workSvg, designSel],
  );
  const frame = liveQuad ?? restQuad;
  // Each picked part is outlined on its own, so a crowded box still shows which parts are in it.
  const [liveRects, setLiveRects] = useState<Rect[] | null>(null);
  const restRects = useMemo(
    () => (!liveRects && props.tool === "select" && board.design && designSel.length > 1 ? selectionRects({ ...board.design, svg: workSvg }, designSel) : []),
    [liveRects, props.tool, board.design, workSvg, designSel],
  );
  const partRects = liveRects ?? restRects;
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

  /** Starts dragging the selected design parts: `mode` says whether it moves, scales or turns them. */
  const beginTransform = (mode: "move" | "scale" | "rotate" | "edge", start: Point, ids: string[], shift = false, anchor: Point = start, axis?: "x" | "y") => {
    const design = board.design;
    const quad = design && selectionQuad({ ...design, svg: workSvg }, ids);
    if (!design || !quad) return;
    gesture.current = { kind: "xform", mode, working: workSvg, moves0: moves, ids, quad, rects: ids.length > 1 ? selectionRects({ ...design, svg: workSvg }, ids) : [], start, anchor, axis, recorded: false, shift };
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
      case "select": {
        const design = board.design;
        if (!design) break;
        const index = openDesign(workSvg);
        let hit: string | null = null;
        try {
          const h = index?.hit((p[0] - design.rect.x) / design.rect.w, (p[1] - design.rect.y) / design.rect.h, true);
          if (h && h.box.fw * h.box.fh <= 0.85) hit = h.id;
        } finally {
          index?.close();
        }
        // Anywhere inside the frame of the picked parts drags them all, not just on a part itself.
        if (!hit && !e.shiftKey && restQuad && designSel.length > 0 && insideQuad(p, restQuad)) {
          beginTransform("move", p, designSel);
          break;
        }
        if (!hit) {
          // Press on empty ground and drag: a box picks everything inside it.
          gesture.current = { kind: "marquee", origin: p, add: e.shiftKey };
          if (!e.shiftKey) setDesignSel([]);
          break;
        }
        // A part that is already picked can be dragged at once; any other is picked by a whole click (down and up).
        if (!e.shiftKey && !designSel.includes(hit) && restQuad && designSel.length > 0 && insideQuad(p, restQuad)) {
          // A part that is not picked, but lies inside the frame: the frame wins on a drag, a tap picks the part.
          beginTransform("move", p, designSel);
          if (gesture.current?.kind === "xform") gesture.current.tap = hit;
        }
        else if (designSel.includes(hit) && !e.shiftKey) {
          beginTransform("move", p, designSel);
          if (gesture.current?.kind === "xform") gesture.current.tap = hit;
        }
        else gesture.current = { kind: "pick", id: hit, add: e.shiftKey, screen: [e.clientX, e.clientY], origin: p };
        // A long press adds the part to the picked ones (or takes it out), so they move as a group.
        const sel = designSel;
        longPress.start(e, () => {
          gesture.current = null;
          setDesignSel(sel.includes(hit) ? sel.filter((i) => i !== hit) : [...sel, hit]);
        });
        break;
      }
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
    if (g.kind === "xform" || g.kind === "marquee") {
      const p = toWorld(e.clientX, e.clientY);
      if (g.kind === "marquee") {
        setMarquee({ x: Math.min(g.origin[0], p[0]), y: Math.min(g.origin[1], p[1]), w: Math.abs(p[0] - g.origin[0]), h: Math.abs(p[1] - g.origin[1]) });
        return;
      }
      const design = board.design;
      if (!design) return;
      const centre = centreOf(g.quad);
      let w: Mat;
      if (g.mode === "move") {
        if (!g.recorded && Math.hypot(p[0] - g.start[0], p[1] - g.start[1]) < 3 / camera.zoom) return;
        w = translation(p[0] - g.start[0], p[1] - g.start[1]);
      } else if (g.mode === "edge") {
        // One side only: the opposite side stays put and just the width (or the height) changes.
        const i = g.axis === "x" ? 0 : 1;
        // Past the opposite side the factor turns negative: the selection is mirrored.
        const k = signedFactor((p[i] - g.anchor[i]) / (g.start[i] - g.anchor[i] || 1));
        w = i === 0 ? [k, 0, 0, 1, g.anchor[0] * (1 - k), 0] : [1, 0, 0, k, 0, g.anchor[1] * (1 - k)];
      } else if (g.mode === "scale") {
        // The size follows the distance to the opposite corner; crossing it on either axis mirrors that axis.
        const m = Math.max(0.05, Math.hypot(p[0] - g.anchor[0], p[1] - g.anchor[1]) / (Math.hypot(g.start[0] - g.anchor[0], g.start[1] - g.anchor[1]) || 1));
        const sign = (v: number, s: number) => (v === 0 || Math.sign(v) === Math.sign(s) ? 1 : -1);
        const kx = m * sign(p[0] - g.anchor[0], g.start[0] - g.anchor[0]);
        const ky = m * sign(p[1] - g.anchor[1], g.start[1] - g.anchor[1]);
        w = [kx, 0, 0, ky, g.anchor[0] * (1 - kx), g.anchor[1] * (1 - ky)];
      } else {
        let a = Math.atan2(p[1] - centre[1], p[0] - centre[0]) - Math.atan2(g.start[1] - centre[1], g.start[0] - centre[0]);
        if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12); // Shift: steps of 15 degrees
        w = rotation(a, centre[0], centre[1]);
      }
      if (!g.recorded) {
        checkpoint();
        g.recorded = true;
      }
      const next = addChange({ ...design, svg: view?.basis ?? design.svg }, g.moves0, g.ids, w, g.working);
      update((b) => ({ ...b, moves: next }), false);
      setLiveQuad(moveQuad(g.quad, w));
      if (g.rects.length) {
        setLiveRects(
          g.rects.map((r) => {
            const c = [apply(w, [r.x, r.y]), apply(w, [r.x + r.w, r.y]), apply(w, [r.x + r.w, r.y + r.h]), apply(w, [r.x, r.y + r.h])];
            const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
            return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
          }),
        );
      }
      return;
    }
    if (g.kind === "pick") {
      // Dragging from a part that is not picked yet boxes an area instead of moving it.
      if (Math.hypot(e.clientX - g.screen[0], e.clientY - g.screen[1]) > TAP_SLOP) gesture.current = { kind: "marquee", origin: g.origin, add: g.add };
      else return;
      onPointerMove(e);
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
    if (g?.kind === "xform") {
      setLiveQuad(null);
      setLiveRects(null);
      // A tap (no drag) on one of several picked parts picks just that one.
      if (g.tap && !g.recorded && e.type === "pointerup" && (designSel.length > 1 || !designSel.includes(g.tap))) setDesignSel([g.tap]);
    }
    if (g?.kind === "pick" && e.type === "pointerup") {
      setDesignSel(g.add ? (designSel.includes(g.id) ? designSel.filter((i) => i !== g.id) : [...designSel, g.id]) : [g.id]);
    }
    if (g?.kind === "marquee") {
      const m = marquee;
      setMarquee(null);
      const design = board.design;
      if (m && design && m.w + m.h > 4 / camera.zoom) {
        const index = openDesign(workSvg);
        try {
          const found = index?.within((m.x - design.rect.x) / design.rect.w, (m.y - design.rect.y) / design.rect.h, m.w / design.rect.w, m.h / design.rect.h) ?? [];
          const ids = found.map((h) => h.id);
          setDesignSel(g.add ? [...new Set([...designSel, ...ids])] : ids);
        } finally {
          index?.close();
        }
      }
    }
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
    : tool === "select" ? "default"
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
            <>
              {view && view.frame !== design.rect && (
                <span className="design-grown" style={{ left: view.frame.x, top: view.frame.y, width: view.frame.w, height: view.frame.h }} />
              )}
              <img
                className="design-layer"
                alt="Agent design"
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(view?.base ?? design.svg)}`}
                style={{
                  left: (view?.frame ?? design.rect).x,
                  top: (view?.frame ?? design.rect).y,
                  width: (view?.frame ?? design.rect).w,
                  height: (view?.frame ?? design.rect).h,
                  opacity: props.designOpacity,
                }}
                draggable={false}
              />
              {view?.shadow && (
                <img
                  className="design-ghost"
                  alt="Where the moved parts were"
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(view.shadow)}`}
                  style={{ left: design.rect.x, top: design.rect.y, width: design.rect.w, height: design.rect.h }}
                  draggable={false}
                />
              )}
            </>
          )
        )}
        {newMarks.map((r, i) => (
          <span
            key={board.copies![i].id}
            className="new-mark"
            title="New: a copy that will be added to the design when you commit."
            style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
          />
        ))}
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
        {tool === "select" && marquee && (
          <span className="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />
        )}
        {tool === "select" && partRects.length > 0 && (
          <svg className="sel-frame" width="1" height="1">
            {partRects.map((r, i) => (
              <rect key={i} className="part" x={r.x} y={r.y} width={r.w} height={r.h} style={{ strokeWidth: 2 / camera.zoom }} />
            ))}
          </svg>
        )}
        {tool === "select" && frame && <SelectionFrame quad={frame} zoom={camera.zoom} begin={(mode, e, anchor, axis) => {
          e.stopPropagation();
          e.preventDefault();
          viewport.current!.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
          beginTransform(mode, toWorld(e.clientX, e.clientY), designSel, false, anchor, axis);
        }} />}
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

/** Whether a point lies inside a (possibly turned) quad whose corners run around it. */
function insideQuad(p: Point, quad: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4];
    const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (cross === 0) continue;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}

/** The frame around the selected design parts: corner handles scale, the round one turns. */
function SelectionFrame({ quad, zoom, begin }: { quad: Quad; zoom: number; begin: (mode: "scale" | "rotate" | "edge", e: React.PointerEvent, anchor: Point, axis?: "x" | "y") => void }) {
  const [tl, tr] = quad;
  const mid: Point = [(tl[0] + tr[0]) / 2, (tl[1] + tr[1]) / 2];
  const len = Math.hypot(tr[0] - tl[0], tr[1] - tl[1]) || 1;
  // Out of the top edge, whatever way the frame is turned.
  const nx = (tr[1] - tl[1]) / len;
  const ny = (tl[0] - tr[0]) / len;
  const off = TURN_OFFSET / zoom;
  const knob: Point = [mid[0] + nx * off, mid[1] + ny * off];
  const u = 1 / zoom;
  const size = 18 * u;
  // The frame's own axes, so the handles can stand outside it however it is turned.
  const hl = Math.hypot(quad[3][0] - tl[0], quad[3][1] - tl[1]) || 1;
  const ex: Point = [(tr[0] - tl[0]) / len, (tr[1] - tl[1]) / len];
  const ey: Point = [(quad[3][0] - tl[0]) / hl, (quad[3][1] - tl[1]) / hl];
  const angle = (Math.atan2(ex[1], ex[0]) * 180) / Math.PI;
  const corner = (i: number): Point => {
    const sx = i === 0 || i === 3 ? -1 : 1, sy = i < 2 ? -1 : 1;
    const d = size / 2;
    return [quad[i][0] + (sx * ex[0] + sy * ey[0]) * d, quad[i][1] + (sx * ex[1] + sy * ey[1]) * d];
  };
  // On a small part the targets shrink, so the middle of it can still be dragged.
  const side = Math.min(len, Math.hypot(quad[3][0] - tl[0], quad[3][1] - tl[1])) * zoom;
  const hit = Math.max(14, Math.min(HIT_RADIUS, side * 0.35)) * u;
  return (
    <svg className="sel-frame" width="1" height="1">
      <polygon points={quad.map((q) => q.join(",")).join(" ")} style={{ strokeWidth: 1.5 * u, strokeDasharray: `${5 * u} ${4 * u}` }} />
      <line x1={mid[0]} y1={mid[1]} x2={knob[0]} y2={knob[1]} style={{ strokeWidth: 1.5 * u }} />
      {/* Side handles sit outside the frame, flush against the edge: they stretch one dimension only. */}
      {quad.map((q, i) => {
        const n = quad[(i + 1) % 4];
        const o = quad[(i + 2) % 4], o2 = quad[(i + 3) % 4];
        const opposite: Point = [(o[0] + o2[0]) / 2, (o[1] + o2[1]) / 2];
        const horizontal = i % 2 === 0; // top and bottom sides: they stretch the height
        const w = (horizontal ? 28 : 14) * u, h = (horizontal ? 14 : 28) * u;
        const out = [[-ey[0], -ey[1]], [ex[0], ex[1]], [ey[0], ey[1]], [-ex[0], -ex[1]]][i];
        const d = 7 * u;
        const c: Point = [(q[0] + n[0]) / 2 + out[0] * d, (q[1] + n[1]) / 2 + out[1] * d];
        return (
          <g key={`e${i}`}>
            <rect className="handle edge" x={-w / 2} y={-h / 2} width={w} height={h} rx={2 * u} transform={`translate(${c[0]} ${c[1]}) rotate(${angle})`} style={{ pointerEvents: "none" }} />
            <circle
              className={`hit ${horizontal ? "edge-y" : "edge-x"}`}
              data-handle={`edge-${i}`}
              cx={c[0]}
              cy={c[1]}
              r={hit}
              onPointerDown={(e) => begin("edge", e, opposite, horizontal ? "y" : "x")}
            />
          </g>
        );
      })}
      {/* Finger-sized, invisible touch targets (about 52 screen px) with the visible handles drawn small inside. */}
      <circle className="handle turn" cx={knob[0]} cy={knob[1]} r={size * 0.7} style={{ pointerEvents: "none" }} />
      <circle
        className="hit turn"
        data-handle="rotate"
        cx={knob[0]}
        cy={knob[1]}
        r={hit}
        onPointerDown={(e) => begin("rotate", e, mid)}
      />
      {quad.map((_, i) => {
        const c = corner(i);
        return (
          <rect
            key={`v${i}`}
            className="handle"
            x={-size / 2}
            y={-size / 2}
            width={size}
            height={size}
            rx={2 * u}
            transform={`translate(${c[0]} ${c[1]}) rotate(${angle})`}
            style={{ pointerEvents: "none" }}
          />
        );
      })}
      {quad.map((_, i) => {
        const c = corner(i);
        return (
          <circle
            key={`h${i}`}
            className={`hit corner-${i % 2}`}
            data-handle={`scale-${i}`}
            cx={c[0]}
            cy={c[1]}
            r={hit}
            onPointerDown={(e) => begin("scale", e, quad[(i + 2) % 4])}
          />
        );
      })}
    </svg>
  );
}
