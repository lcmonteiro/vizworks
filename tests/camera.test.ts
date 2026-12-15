import { describe, expect, it } from "vitest";
import { MAX_ZOOM, MIN_ZOOM, wheelZoomFactor, zoomAround, INITIAL_CAMERA } from "../src/domain/camera";

describe("wheel zoom", () => {
  it("zooms in on scroll up and out on scroll down", () => {
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100)).toBeLessThan(1);
  });
  it("takes a small step per mouse notch", () => {
    const f = wheelZoomFactor(-100);
    expect(f).toBeGreaterThan(1.03);
    expect(f).toBeLessThan(1.08);
  });
  it("scales with how far the wheel scrolled, so trackpads stay smooth", () => {
    expect(Math.log(wheelZoomFactor(-20))).toBeCloseTo(Math.log(wheelZoomFactor(-10)) * 2, 6);
  });
  it("caps one huge event so a flick cannot jump to the limit", () => {
    expect(wheelZoomFactor(-5000)).toBeCloseTo(wheelZoomFactor(-120), 10);
  });
  it("reads line and page deltas as pixels", () => {
    expect(wheelZoomFactor(-1, 1)).toBeCloseTo(wheelZoomFactor(-16, 0), 10);
  });
  it("takes many notches to cross the whole zoom range", () => {
    let zoom = 1;
    let notches = 0;
    while (zoom < MAX_ZOOM) {
      zoom = zoomAround({ ...INITIAL_CAMERA, zoom }, { x: 0, y: 0 }, zoom * wheelZoomFactor(-100)).zoom;
      notches++;
    }
    expect(notches).toBeGreaterThan(20);
    expect(MIN_ZOOM).toBeLessThan(1);
  });
  it("pinch (ctrl + wheel) is stronger per pixel than the plain wheel", () => {
    expect(wheelZoomFactor(-5, 0, true)).toBeGreaterThan(wheelZoomFactor(-5));
  });
});

describe("zoom anchoring and limits", () => {
  it("keeps the world point under the cursor in place", () => {
    const c = { x: 40, y: -20, zoom: 1.5 };
    const at = { x: 300, y: 120 };
    const world = (cam: typeof c) => [at.x / cam.zoom + cam.x, at.y / cam.zoom + cam.y];
    const next = zoomAround(c, at, c.zoom * wheelZoomFactor(-100));
    expect(world(next)[0]).toBeCloseTo(world(c)[0], 9);
    expect(world(next)[1]).toBeCloseTo(world(c)[1], 9);
  });
  it("clamps to the zoom limits and stays anchored there", () => {
    const at = { x: 10, y: 10 };
    expect(zoomAround(INITIAL_CAMERA, at, 1000).zoom).toBe(MAX_ZOOM);
    expect(zoomAround(INITIAL_CAMERA, at, 0.0001).zoom).toBe(MIN_ZOOM);
  });
  it("folding two events into one is the same as applying them in turn", () => {
    const at = { x: 50, y: 80 };
    const a = wheelZoomFactor(-30);
    const b = wheelZoomFactor(-45);
    const folded = zoomAround(INITIAL_CAMERA, at, INITIAL_CAMERA.zoom * a * b);
    const first = zoomAround(INITIAL_CAMERA, at, INITIAL_CAMERA.zoom * a);
    const second = zoomAround(first, at, first.zoom * b);
    expect(folded.zoom).toBeCloseTo(second.zoom, 9);
    expect(folded.x).toBeCloseTo(second.x, 9);
    expect(folded.y).toBeCloseTo(second.y, 9);
  });
});
