import type { Board } from "../domain/types";

/** A board kept in the vault. */
export interface VaultEntry {
  id: string;
  name: string;
  savedAt: number;
  board: Board;
}

const KEY = "vizworks.vault.v1";

/**
 * The vault: boards saved by name. It lives in this browser's storage, the one
 * place a page can always write to (an artifact cannot reach folders or downloads).
 */
export const vault = {
  where: "This browser's storage (kept on this device only)",

  list(): VaultEntry[] {
    try {
      const raw = localStorage.getItem(KEY);
      const entries = raw ? (JSON.parse(raw) as VaultEntry[]) : [];
      return entries.sort((a, b) => b.savedAt - a.savedAt);
    } catch {
      return [];
    }
  },

  /** Saves a board (a new entry the first time, the same one after). Returns the entry, or an error message. */
  save(board: Board): { entry: VaultEntry } | { error: string } {
    const id = board.vaultId ?? crypto.randomUUID();
    const name = board.name?.trim() || "Untitled board";
    const entry: VaultEntry = { id, name, savedAt: Date.now(), board: { ...board, vaultId: id, name } };
    try {
      const rest = vault.list().filter((e) => e.id !== id);
      localStorage.setItem(KEY, JSON.stringify([entry, ...rest]));
      return { entry };
    } catch {
      return { error: "The browser would not store it (storage is full or blocked)." };
    }
  },

  remove(id: string) {
    try {
      localStorage.setItem(KEY, JSON.stringify(vault.list().filter((e) => e.id !== id)));
    } catch {
      /* nothing to do: it stays */
    }
  },
};
