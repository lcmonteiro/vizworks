import { hitStroke } from "./geometry";
import type { DesignIndex } from "./svgTools";
import type { Board, Point, Removal } from "./types";

const inBox = (r: Removal, p: Point) =>
  p[0] >= r.box.x && p[0] <= r.box.x + r.box.w && p[1] >= r.box.y && p[1] <= r.box.y + r.box.h;

/** Whether the changes-layer eraser at `p` would take anything away. */
export function hitsChanges(board: Board, p: Point, tol: number): boolean {
  return board.strokes.some((s) => hitStroke(s, p, tol)) || board.removals.some((r) => inBox(r, p));
}

/** Changes layer: strokes you drew, and removals you marked (erasing a mark takes it back). */
export function eraseChanges(b: Board, p: Point, tol: number): Board {
  return {
    ...b,
    strokes: b.strokes.filter((s) => !hitStroke(s, p, tol)),
    removals: b.removals.filter((r) => !inBox(r, p)),
  };
}

/** Persistent layer: the removal to mark for the design element under `p`, if any. */
export function removalAt(board: Board, index: DesignIndex, p: Point): Removal | null {
  const design = board.design;
  if (!design) return null;
  const hit = index.hit((p[0] - design.rect.x) / design.rect.w, (p[1] - design.rect.y) / design.rect.h);
  // Never the whole page behind everything by accident.
  if (!hit || hit.box.fw * hit.box.fh > 0.85 || board.removals.some((r) => r.id === hit.id)) return null;
  return {
    id: hit.id,
    tag: hit.tag,
    snippet: hit.snippet,
    box: {
      x: design.rect.x + hit.box.fx * design.rect.w,
      y: design.rect.y + hit.box.fy * design.rect.h,
      w: hit.box.fw * design.rect.w,
      h: hit.box.fh * design.rect.h,
    },
  };
}
