import { useCallback, useEffect, useRef, useState } from "react";
import type { Board } from "./types";

const STORAGE_KEY = "vizworks.board.v1";
const EMPTY: Board = { context: "", strokes: [], notes: [], removals: [], design: null };
const LIMIT = 200;

function load(): Board {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Board;
      // Older boards had Idea / Change / Ask notes: they are all hints now.
      const notes = (saved.notes ?? []).map((n) => ({ ...n, intent: n.intent === "text" ? "text" : "hint" }) as Board["notes"][number]);
      return { ...EMPTY, ...saved, notes, removals: saved.removals ?? [] };
    }
  } catch {
    /* corrupted storage: start fresh */
  }
  return EMPTY;
}

/**
 * Board state with undo/redo. `update(fn)` records a history step;
 * `update(fn, false)` changes the board without one (mid-gesture or
 * typing), so call `checkpoint()` before such a run of changes.
 */
export function useBoard() {
  const [board, setBoard] = useState<Board>(load);
  const past = useRef<Board[]>([]);
  const future = useRef<Board[]>([]);
  const current = useRef(board);
  current.current = board;
  const [, force] = useState(0);

  // Save shortly after changes, and right away when the page goes away.
  useEffect(() => {
    const save = () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(current.current));
      } catch {
        /* storage unavailable (private mode, sandboxed frame): keep working in memory */
      }
    };
    const t = setTimeout(save, 250);
    window.addEventListener("pagehide", save);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pagehide", save);
    };
  }, [board]);

  const checkpoint = useCallback(() => {
    past.current.push(current.current);
    if (past.current.length > LIMIT) past.current.shift();
    future.current = [];
    force((n) => n + 1);
  }, []);

  const update = useCallback(
    (fn: (b: Board) => Board, record = true) => {
      if (record) checkpoint();
      setBoard((b) => fn(b));
    },
    [checkpoint],
  );

  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(current.current);
    setBoard(prev);
  }, []);

  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(current.current);
    setBoard(next);
  }, []);

  return {
    board,
    update,
    checkpoint,
    undo,
    redo,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
  };
}
