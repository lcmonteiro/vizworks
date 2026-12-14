import type { Board } from "../domain/types";

/** A board kept in the vault. */
export interface VaultEntry {
  id: string;
  name: string;
  savedAt: number;
  board: Board;
}

/** Where boards are kept. */
export interface VaultBackend {
  where: string;
  list(): Promise<VaultEntry[]>;
  save(board: Board): Promise<{ entry: VaultEntry } | { error: string }>;
  remove(id: string): Promise<void>;
}

const KEY = "vizworks.vault.v1";

const entryFor = (board: Board): VaultEntry => {
  const id = board.vaultId ?? crypto.randomUUID();
  const name = board.name?.trim() || "Untitled board";
  return { id, name, savedAt: Date.now(), board: { ...board, vaultId: id, name } };
};

/** This browser's storage, the one place a page can always write to. */
export const browserVault: VaultBackend = {
  where: "This browser's storage (kept on this device only)",

  async list() {
    try {
      const raw = localStorage.getItem(KEY);
      const entries = raw ? (JSON.parse(raw) as VaultEntry[]) : [];
      return entries.sort((a, b) => b.savedAt - a.savedAt);
    } catch {
      return [];
    }
  },

  async save(board) {
    const entry = entryFor(board);
    try {
      const rest = (await browserVault.list()).filter((e) => e.id !== entry.id);
      localStorage.setItem(KEY, JSON.stringify([entry, ...rest]));
      return { entry };
    } catch {
      return { error: "The browser would not store it (storage is full or blocked)." };
    }
  },

  async remove(id) {
    try {
      localStorage.setItem(KEY, JSON.stringify((await browserVault.list()).filter((e) => e.id !== id)));
    } catch {
      /* nothing to do: it stays */
    }
  },
};

const SUFFIX = ".vizworks.json";

/** A folder on this computer, one JSON file per board (File System Access API). */
export const folderVault = (dir: FileSystemDirectoryHandle): VaultBackend => ({
  where: `Folder “${dir.name}” on this computer`,

  async list() {
    const entries: VaultEntry[] = [];
    // `values()` is not in every TypeScript lib yet.
    for await (const h of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
      if (h.kind !== "file" || !h.name.endsWith(SUFFIX)) continue;
      try {
        const file = await (h as FileSystemFileHandle).getFile();
        const e = JSON.parse(await file.text()) as VaultEntry;
        if (e?.id && e.board) entries.push(e);
      } catch {
        /* not one of ours, or unreadable: skip it */
      }
    }
    return entries.sort((a, b) => b.savedAt - a.savedAt);
  },

  async save(board) {
    const entry = entryFor(board);
    try {
      const file = await dir.getFileHandle(`${entry.id}${SUFFIX}`, { create: true });
      const w = await (file as FileSystemFileHandle & { createWritable(): Promise<FileSystemWritableFileStream> }).createWritable();
      await w.write(JSON.stringify(entry, null, 2));
      await w.close();
      return { entry };
    } catch {
      return { error: "Couldn't write to the folder. Check the folder permission in Setup." };
    }
  },

  async remove(id) {
    try {
      await dir.removeEntry(`${id}${SUFFIX}`);
    } catch {
      /* already gone */
    }
  },
});

let current: VaultBackend = browserVault;

/** The vault the app uses: the browser's storage unless Setup chose a folder. */
export const vault = {
  get where() {
    return current.where;
  },
  use(backend: VaultBackend) {
    current = backend;
  },
  list: () => current.list(),
  save: (board: Board) => current.save(board),
  remove: (id: string) => current.remove(id),
};
