import { describe, expect, it } from "vitest";
import { apply, designToBoard, inDesign, inv, mul, quadOf, rotation, scaling, translation } from "../src/domain/transform";

const close = (a: number[], b: number[]) => a.forEach((n, i) => expect(n).toBeCloseTo(b[i], 6));

describe("transform", () => {
  it("moves, scales and turns around a point", () => {
    close(apply(translation(5, -2), [1, 1]), [6, -1]);
    close(apply(scaling(2, 10, 10), [12, 10]), [14, 10]);
    close(apply(scaling(2, 10, 10), [10, 10]), [10, 10]);
    close(apply(rotation(Math.PI / 2, 0, 0), [1, 0]), [0, 1]);
    close(apply(rotation(Math.PI / 2, 5, 5), [5, 5]), [5, 5]);
  });

  it("inverts", () => {
    const m = mul(translation(3, 4), mul(rotation(0.7, 1, 2), scaling(1.5, 0, 0)));
    close(mul(inv(m), m), [1, 0, 0, 1, 0, 0]);
  });

  it("says a board change in the design's own pixels", () => {
    // A 100x50 viewBox shown at 2x: moving 20 board pixels is moving 10 design pixels.
    const rect = { x: 300, y: 100, w: 200, h: 100 };
    close(inDesign(translation(20, 0), rect, 100, 50), [1, 0, 0, 1, 10, 0]);
    // The point (10, 10) of the design sits at (320, 120) on the board.
    close(apply(designToBoard(rect, 100, 50), [10, 10]), [320, 120]);
  });

  it("lists a rectangle's corners clockwise from the top left", () => {
    expect(quadOf({ x: 1, y: 2, w: 3, h: 4 })).toEqual([[1, 2], [4, 2], [4, 6], [1, 6]]);
  });
});
