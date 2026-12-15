import { DEFAULT_TEXT_STYLE, TEXT_LINE_HEIGHT, canvasFont } from "./textStyle";
import type { Note, Point, Rect, Stroke } from "./types";

export const NOTE_WIDTH = 220;
/** A text box grows with its text up to this width, then wraps. */
export const TEXT_MAX_WIDTH = 320;
export const TEXT_PAD_X = 8;
export const TEXT_PAD_Y = 6;
const TEXT_MIN_WIDTH = 80;
const LINE_HEIGHT = 18;
const TEXT_PADDING = 22;
/** Space the tail of a hint bubble takes between the bubble and its pointed spot. */
export const TAIL = 12;
/** How far the bubble sticks out to the left of the spot it points at. */
export const BUBBLE_LEFT = 20;

let counter = 0;
export const uid = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** Splits text into lines no wider than maxWidth, as measured by `measure`. */
export function wrapText(measure: (s: string) => number, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next) > maxWidth && line) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

/** The size and lines of a text box, as the board lays it out (the page measures the real one). */
export function textLayout(note: Note): { w: number; h: number; lines: string[]; lh: number } {
  const st = note.style ?? DEFAULT_TEXT_STYLE;
  const lh = st.size * TEXT_LINE_HEIGHT;
  if (measureCtx === undefined) measureCtx = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  let measure = (t: string) => t.length * st.size * 0.56;
  if (measureCtx) {
    const ctx = measureCtx;
    ctx.font = canvasFont(st);
    measure = (t: string) => ctx.measureText(t).width;
  }
  const lines = wrapText(measure, note.text || " ", TEXT_MAX_WIDTH - 2 * TEXT_PAD_X);
  const widest = Math.max(...lines.map(measure));
  return { w: Math.max(TEXT_MIN_WIDTH, Math.ceil(widest) + 2 * TEXT_PAD_X), h: lines.length * lh + 2 * TEXT_PAD_Y, lines, lh };
}

/** Rough note height, good enough for bounds and export (the DOM measures the real one). */
export function noteHeight(note: Note): number {
  if (note.intent === "text") return textLayout(note).h;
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
    const bubble = { x: note.x - BUBBLE_LEFT, y: note.y - h - TAIL, w: NOTE_WIDTH, h: h + TAIL };
    return note.area ? union(bubble, note.area) : bubble;
  }
  if (note.centered) {
    const { w, h: th } = textLayout(note);
    return { x: note.x - w / 2, y: note.y - th / 2, w, h: th };
  }
  return { x: note.x, y: note.y, w: TEXT_MAX_WIDTH, h };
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
