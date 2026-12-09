import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

const LONG_PRESS_MS = 550;
const LONG_PRESS_SLOP = 8; // screen px the pointer may wander during a long press

/** Hold still for a moment and `onTrigger` fires; `ring` is where to draw the progress ring. */
export function useLongPress(viewport: RefObject<HTMLElement | null>) {
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const [ring, setRing] = useState<{ x: number; y: number } | null>(null);

  const clear = useCallback(() => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
    setRing(null);
  }, []);

  const start = useCallback(
    (e: React.PointerEvent, onTrigger: () => void) => {
      clear();
      const r = viewport.current!.getBoundingClientRect();
      const timer = window.setTimeout(() => {
        press.current = null;
        setRing(null);
        onTrigger();
      }, LONG_PRESS_MS);
      press.current = { timer, x: e.clientX, y: e.clientY };
      setRing({ x: e.clientX - r.left, y: e.clientY - r.top });
    },
    [viewport, clear],
  );

  /** Call on every pointer move: wandering too far cancels the press. */
  const move = useCallback(
    (e: React.PointerEvent) => {
      if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > LONG_PRESS_SLOP) {
        clear();
      }
    },
    [clear],
  );

  useEffect(() => clear, [clear]);

  return { ring, start, move, clear };
}
