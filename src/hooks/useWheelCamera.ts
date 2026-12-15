import { useEffect, type RefObject } from "react";
import { wheelZoomFactor, zoomAround, type Camera } from "../domain/camera";

/**
 * In navigation mode the plain wheel zooms around the cursor (small steps, scaled by how far it
 * scrolled and by deltaMode); trackpad pinch (a ctrl/cmd + wheel event) zooms with its own, stronger
 * factor, and Shift + wheel pans. Events are folded into one camera update per animation frame, so a
 * fast trackpad stream stays smooth and the point under the cursor stays put.
 */
export function useWheelCamera(
  viewport: RefObject<HTMLElement | null>,
  setCamera: (fn: (c: Camera) => Camera) => void,
  /** Only in navigation mode; elsewhere the wheel does nothing to the camera. */
  enabled: boolean,
) {
  useEffect(() => {
    const el = viewport.current!;
    let frame = 0;
    let factor = 1; // zoom asked for since the last frame
    let panX = 0; // screen px asked for since the last frame
    let anchor = { x: 0, y: 0 }; // cursor position of the latest event

    const flush = () => {
      frame = 0;
      const f = factor;
      const dx = panX;
      const at = anchor;
      factor = 1;
      panX = 0;
      setCamera((c) => {
        const panned = dx ? { ...c, x: c.x + dx / c.zoom } : c;
        return f !== 1 ? zoomAround(panned, at, panned.zoom * f) : panned;
      });
    };

    const onWheel = (e: WheelEvent) => {
      // Must be non-passive: stops the page from scrolling or the browser from zooming on pinch.
      e.preventDefault();
      if (!enabled) return;
      const pinch = e.ctrlKey || e.metaKey;
      if (e.shiftKey && !pinch) {
        // Shift turns a vertical wheel into a sideways one in most browsers; use whichever axis moved.
        panX += e.deltaX || e.deltaY;
      } else {
        const r = el.getBoundingClientRect();
        anchor = { x: e.clientX - r.left, y: e.clientY - r.top };
        factor *= wheelZoomFactor(e.deltaY, e.deltaMode, pinch);
      }
      if (!frame) frame = requestAnimationFrame(flush);
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [viewport, setCamera, enabled]);
}
