import { commitDelta, emptyLike, tidyHistory } from "../domain/designDelta";
import type { Board, Commit } from "../domain/types";

/** Earlier versions kept the whole design in each commit: turn those into deltas. */
function migrateHistory(history: unknown, fallbackSvg?: string): Commit[] {
  const out: Commit[] = [];
  const fallbackRoot = fallbackSvg ? emptyLike(fallbackSvg) : undefined;
  let before: string | null = null;
  for (const c of (history ?? []) as (Commit & { svg?: string })[]) {
    const { svg, ...rest } = c;
    if (svg === undefined) {
      // Commits saved before roots were kept: assume the design's current frame; without one the log cannot be replayed.
      const root = rest.root ?? fallbackRoot;
      if (root === undefined) return [];
      out.push({ ...rest, root });
      continue;
    }
    out.push({ ...rest, ...commitDelta(before, svg) });
    before = svg;
  }
  return out;
}

/** The changes layer's pending edits to the design. They name its elements, so a different design drops them. */
export const NO_DESIGN_EDITS = { removals: [], moves: [], order: [], copies: [] } satisfies Partial<Board>;

/** The whole changes layer, emptied. */
export const NO_CHANGES = { strokes: [], notes: [], ...NO_DESIGN_EDITS } satisfies Partial<Board>;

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
        return { ...EMPTY_BOARD, ...saved, notes, removals: saved.removals ?? [], history: tidyHistory(migrateHistory(saved.history, saved.design?.svg)) };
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
