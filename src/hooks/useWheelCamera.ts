import { useEffect, type RefObject } from "react";
import { wheelZoomFactor, zoomAround, type Camera } from "../domain/camera";

/**
 * In navigation mode the plain wheel zooms around the cursor (small steps, scaled by how far it
 * scrolled); trackpad pinch (ctrl/cmd + wheel) zooms too, and Shift + wheel pans.
 */
export function useWheelCamera(
  viewport: RefObject<HTMLElement | null>,
  setCamera: (fn: (c: Camera) => Camera) => void,
  /** Only in navigation mode; elsewhere the wheel does nothing to the camera. */
  enabled: boolean,
) {
  useEffect(() => {
    const el = viewport.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!enabled) return;
      if (e.shiftKey && !(e.ctrlKey || e.metaKey)) {
        // Shift turns a vertical wheel into a sideways one in most browsers; use whichever axis moved.
        const dx = e.deltaX || e.deltaY;
        setCamera((c) => ({ ...c, x: c.x + dx / c.zoom }));
        return;
      }
      const r = el.getBoundingClientRect();
      const anchor = { x: e.clientX - r.left, y: e.clientY - r.top };
      const factor = wheelZoomFactor(e.deltaY, e.deltaMode, e.ctrlKey || e.metaKey);
      setCamera((c) => zoomAround(c, anchor, c.zoom * factor));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewport, setCamera, enabled]);
}
