import { useCallback, useState, type RefObject } from "react";
import { fitRect, INITIAL_CAMERA, zoomAroundCenter, type Camera } from "../domain/camera";
import type { Rect } from "../domain/types";

/** Camera state plus the viewport-aware commands that move it. */
export function useCamera(viewport: RefObject<HTMLElement | null>) {
  const [camera, setCamera] = useState<Camera>(INITIAL_CAMERA);

  /** Show the whole rectangle, or go back to the start when there is nothing to show. */
  const fit = useCallback(
    (rect: Rect | null) => {
      const el = viewport.current;
      if (!rect || !el) return setCamera(INITIAL_CAMERA);
      setCamera(fitRect(rect, el.getBoundingClientRect()));
    },
    [viewport],
  );

  const zoomBy = useCallback(
    (factor: number) => {
      const el = viewport.current;
      if (!el) return;
      const view = el.getBoundingClientRect();
      setCamera((c) => zoomAroundCenter(c, view, factor));
    },
    [viewport],
  );

  return { camera, setCamera, fit, zoomBy };
}
