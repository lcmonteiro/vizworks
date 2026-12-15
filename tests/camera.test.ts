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
