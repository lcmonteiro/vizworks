import { DEFAULT_TEXT_STYLE, TEXT_LINE_HEIGHT, layoutText } from "./textStyle";
import type { Note, Point, Rect, Stroke } from "./types";

export const NOTE_WIDTH = 220;
const LINE_HEIGHT = 18;
const TEXT_PADDING = 22;
/** Space the tail of a hint bubble takes between the bubble and its pointed spot. */
export const TAIL = 12;
/** How far the bubble sticks out to the left of the spot it points at. */
export const BUBBLE_LEFT = 20;

let counter = 0;
export const uid = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** A text box is as wide as its text, up to a limit; hints keep one fixed width. */
export function noteWidth(note: Note): number {
  return note.intent === "text" ? layoutText(note.text, note.style ?? DEFAULT_TEXT_STYLE).width : NOTE_WIDTH;
}

/**
 * Apply a change to a text box (its words or its typography) while keeping its
 * centre where it was, so it grows and shrinks around the spot it was put at.
 */
export function keepCentred(note: Note, patch: Partial<Note>): Partial<Note> {
  if (note.intent !== "text" || (patch.text === undefined && patch.style === undefined)) return patch;
  const grown = noteWidth({ ...note, ...patch }) - noteWidth(note);
  return grown ? { ...patch, x: note.x - grown / 2 } : patch;
}

/** The top-left corner that puts the middle of an empty text box on a spot. */
export function textBoxOrigin(spot: Point, style: Note["style"]): Point {
  const empty: Note = { id: "", x: 0, y: 0, text: "", intent: "text", style };
  return [spot[0] - noteWidth(empty) / 2, spot[1] - noteHeight(empty) / 2];
}

/** Rough note height, good enough for bounds and export (the DOM measures the real one). */
export function noteHeight(note: Note): number {
  if (note.intent === "text") {
    const st = note.style ?? DEFAULT_TEXT_STYLE;
    return 15 + layoutText(note.text, st).lines.length * st.size * TEXT_LINE_HEIGHT;
  }
  const charsPerLine = 26;
  const lines = note.text
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
  return TEXT_PADDING + Math.max(1, lines) * LINE_HEIGHT;
}

export function strokeBounds(s: Stroke): Rect {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of s.points) {
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  const pad = s.width / 2;
  return { x: minX - pad, y: minY - pad, w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad };
}

export function union(a: Rect | null, b: Rect): Rect {
  if (!a) return b;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** The box a note covers on the board, tail included. */
export function noteRect(note: Note): Rect {
  const h = noteHeight(note);
  if (note.intent === "hint") {
    return { x: note.x - BUBBLE_LEFT, y: note.y - h - TAIL, w: NOTE_WIDTH, h: h + TAIL };
  }
  return { x: note.x, y: note.y, w: noteWidth(note), h };
}

export function contentBounds(strokes: Stroke[], notes: Note[], margin = 24): Rect | null {
  let r: Rect | null = null;
  for (const s of strokes) r = union(r, strokeBounds(s));
  for (const n of notes) r = union(r, noteRect(n));
  if (!r) return null;
  return { x: r.x - margin, y: r.y - margin, w: r.w + 2 * margin, h: r.h + 2 * margin };
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function hitStroke(s: Stroke, p: Point, tolerance: number): boolean {
  const pts = s.points;
  if (pts.length === 1) return Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) <= tolerance + s.width / 2;
  for (let i = 1; i < pts.length; i++) {
    if (distToSegment(p, pts[i - 1], pts[i]) <= tolerance + s.width / 2) return true;
  }
  return false;
}

/** Smooth SVG path through the points (quadratic curves through midpoints). */
export function strokePath(points: Point[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M ${x} ${y} L ${x + 0.01} ${y}`;
  }
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    d += ` Q ${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}
