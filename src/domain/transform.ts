import type { Point, Rect } from "./types";

/** A 2D affine matrix [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f (the SVG convention). */
export type Mat = [number, number, number, number, number, number];

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

/** m·n: n is applied first, then m. */
export function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function inv(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) throw new Error("The transform cannot be undone.");
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

export const apply = (m: Mat, p: Point): Point => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

export const translation = (dx: number, dy: number): Mat => [1, 0, 0, 1, dx, dy];

/** Scales by k around (cx, cy). */
export const scaling = (k: number, cx: number, cy: number): Mat => [k, 0, 0, k, cx * (1 - k), cy * (1 - k)];

/** Turns by `rad` (clockwise on screen) around (cx, cy). */
export function rotation(rad: number, cx: number, cy: number): Mat {
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy];
}

/** The matrix that takes design (viewBox) pixels to board pixels, for a design shown in `rect`. */
export const designToBoard = (rect: Rect, vw: number, vh: number): Mat => [rect.w / vw, 0, 0, rect.h / vh, rect.x, rect.y];

/** A change made in board pixels, said in the design's own (viewBox) pixels. */
export function inDesign(boardChange: Mat, rect: Rect, vw: number, vh: number): Mat {
  const a = designToBoard(rect, vw, vh);
  return mul(inv(a), mul(boardChange, a));
}

/** The matrix as an SVG transform attribute value. */
export const toAttr = (m: Mat) => `matrix(${m.map((n) => +n.toFixed(6)).join(" ")})`;

export type Quad = [Point, Point, Point, Point];

/** A rectangle's corners: top-left, top-right, bottom-right, bottom-left. */
export const quadOf = (r: Rect): Quad => [
  [r.x, r.y],
  [r.x + r.w, r.y],
  [r.x + r.w, r.y + r.h],
  [r.x, r.y + r.h],
];

export const moveQuad = (q: Quad, m: Mat): Quad => q.map((p) => apply(m, p)) as Quad;

/** The upright box around a rectangle after a change. */
export function transformedBox(r: Rect, m: Mat): Rect {
  const corners = moveQuad(quadOf(r), m);
  const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export const centreOf = (q: Quad): Point => [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2];
