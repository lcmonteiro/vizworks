import { commitDelta } from "../domain/designDelta";
import type { Board, Commit } from "../domain/types";

/** Earlier versions kept the whole design in each commit: turn those into deltas. */
function migrateHistory(history: unknown): Commit[] {
  const out: Commit[] = [];
  let before: string | null = null;
  for (const c of (history ?? []) as (Commit & { svg?: string })[]) {
    const { svg, ...rest } = c;
    if (svg === undefined) {
      out.push(rest);
      continue;
    }
    out.push({ ...rest, ...commitDelta(before, svg) });
    before = svg;
  }
  return out;
}

export const EMPTY_BOARD: Board = { context: "", strokes: [], notes: [], removals: [], design: null };

/** Where the board is kept between visits. */
export interface BoardStorage {
  load(): Board;
  save(board: Board): void;
}

const STORAGE_KEY = "vizworks.board.v1";

export const localBoardStorage: BoardStorage = {
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Board;
        // Older boards had Idea / Change / Ask notes: they are all hints now.
        const notes = (saved.notes ?? []).map((n) => ({ ...n, intent: n.intent === "text" ? "text" : "hint" }) as Board["notes"][number]);
        return { ...EMPTY_BOARD, ...saved, notes, removals: saved.removals ?? [], history: migrateHistory(saved.history) };
      }
    } catch {
      /* corrupted storage: start fresh */
    }
    return EMPTY_BOARD;
  },
  save(board) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(board));
    } catch {
      /* storage unavailable (private mode, sandboxed frame): keep working in memory */
    }
  },
};
