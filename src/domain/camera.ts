import type { Rect } from "./types";

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Size {
  width: number;
  height: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 5;
export const INITIAL_CAMERA: Camera = { x: 0, y: 0, zoom: 1 };

export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/**
 * Zoom to `zoom`, keeping the world point under screen position `anchor`
 * under `target` afterwards (the same spot unless the gesture moved, as in a pinch).
 */
export function zoomAround(
  c: Camera,
  anchor: { x: number; y: number },
  zoom: number,
  target: { x: number; y: number } = anchor,
): Camera {
  const z = clampZoom(zoom);
  const wx = anchor.x / c.zoom + c.x;
  const wy = anchor.y / c.zoom + c.y;
  return { zoom: z, x: wx - target.x / z, y: wy - target.y / z };
}

/** Zoom by a factor around the centre of the viewport. */
export function zoomAroundCenter(c: Camera, view: Size, factor: number): Camera {
  return zoomAround(c, { x: view.width / 2, y: view.height / 2 }, c.zoom * factor);
}

/** A camera that shows the whole rectangle, centred. */
export function fitRect(r: Rect, view: Size): Camera {
  const zoom = Math.min(2, Math.max(MIN_ZOOM, Math.min(view.width / r.w, view.height / r.h)));
  return { zoom, x: r.x + r.w / 2 - view.width / zoom / 2, y: r.y + r.h / 2 - view.height / zoom / 2 };
}

/** Zoom per wheel notch is small so a few notches do not reach the limits (about 5% for a typical mouse notch). */
export const WHEEL_ZOOM_SPEED = 0.0005;
/** Pinch gestures (ctrl + wheel) report tiny deltas, so they get a stronger factor. */
export const PINCH_ZOOM_SPEED = 0.01;
/** One wheel event never zooms by more than this much of a notch, so a fast flick stays controllable. */
const MAX_WHEEL_DELTA = 120;
/** Keyboard and button zoom step. */
export const ZOOM_STEP = 1.1;

/** Zoom factor for a wheel event: scaled by how far it scrolled, so smooth trackpads and notched mice both feel even. */
export function wheelZoomFactor(deltaY: number, deltaMode = 0, pinch = false): number {
  // deltaMode 1 is lines and 2 is pages; bring them to pixels.
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const d = Math.max(-MAX_WHEEL_DELTA, Math.min(MAX_WHEEL_DELTA, px));
  return Math.exp(-d * (pinch ? PINCH_ZOOM_SPEED : WHEEL_ZOOM_SPEED));
}
