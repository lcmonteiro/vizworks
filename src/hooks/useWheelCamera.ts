import { useEffect, type RefObject } from "react";
import { zoomAround, type Camera } from "../domain/camera";

/** In navigation mode, wheel pans; ctrl/cmd + wheel (and trackpad pinch) zooms around the cursor. */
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
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const anchor = { x: e.clientX - r.left, y: e.clientY - r.top };
        setCamera((c) => zoomAround(c, anchor, c.zoom * Math.exp(-e.deltaY * 0.01)));
      } else {
        setCamera((c) => ({ ...c, x: c.x + e.deltaX / c.zoom, y: c.y + e.deltaY / c.zoom }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewport, setCamera, enabled]);
}
