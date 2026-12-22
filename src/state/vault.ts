import type { Board } from "../domain/types";
import { emptyProfile, parseProfile, PROFILE_FILE, serializeProfile, type Profile } from "../domain/profile";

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
  /** The person's profile; empty when there is none. Throws when it is there but cannot be read. */
  loadProfile(): Promise<Profile>;
  saveProfile(profile: Profile): Promise<void>;
}

const PROFILE_KEY = "vizworks.profile.v1";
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

  async loadProfile() {
    const raw = localStorage.getItem(PROFILE_KEY);
    return raw ? parseProfile(raw) : emptyProfile;
  },

  async saveProfile(profile) {
    localStorage.setItem(PROFILE_KEY, serializeProfile(profile));
  },
};

const SUFFIX = ".vizworks.json";

/** "My Board: v2" -> "my_board_v2". Falls back to "untitled_board" when nothing usable is left. */
export const snakeCase = (name: string): string =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "untitled_board";

/** The vault file name for a board: its name in snake case. */
export const fileNameFor = (name: string): string => `${snakeCase(name)}${SUFFIX}`;

type DirWithValues = { values(): AsyncIterable<FileSystemHandle> };

/** A folder on this computer, one JSON file per board, named after the board (File System Access API). */
export const folderVault = (dir: FileSystemDirectoryHandle): VaultBackend => {
  // `values()` is not in every TypeScript lib yet.
  const files = async () => {
    const out: { name: string; entry: VaultEntry }[] = [];
    for await (const h of (dir as unknown as DirWithValues).values()) {
      if (h.kind !== "file" || !h.name.endsWith(SUFFIX)) continue;
      try {
        const file = await (h as FileSystemFileHandle).getFile();
        const e = JSON.parse(await file.text()) as VaultEntry;
        if (e?.id && e.board) out.push({ name: h.name, entry: e });
      } catch {
        /* not one of ours, or unreadable: skip it */
      }
    }
    return out;
  };

  const writeText = async (fileName: string, text: string) => {
    const file = await dir.getFileHandle(fileName, { create: true });
    const w = await (file as FileSystemFileHandle & { createWritable(): Promise<FileSystemWritableFileStream> }).createWritable();
    await w.write(text);
    await w.close();
  };

  return {
    where: `Folder “${dir.name}” on this computer`,

    async list() {
      return (await files()).map((f) => f.entry).sort((a, b) => b.savedAt - a.savedAt);
    },

    async save(board) {
      const entry = entryFor(board);
      try {
        const existing = await files();
        // Two boards with the same name must not share a file: the later one gets a short id on the end.
        let fileName = fileNameFor(entry.name);
        const clash = existing.find((f) => f.name === fileName && f.entry.id !== entry.id);
        if (clash) fileName = `${snakeCase(entry.name)}_${entry.id.slice(0, 8)}${SUFFIX}`;
        await writeText(fileName, JSON.stringify(entry, null, 2));
        // The board was renamed (or saved by an older version under its id): drop its previous file.
        for (const f of existing) {
          if (f.entry.id === entry.id && f.name !== fileName) await dir.removeEntry(f.name).catch(() => {});
        }
        return { entry };
      } catch {
        return { error: "Couldn't write to the folder. Check the folder permission in Setup." };
      }
    },

    async remove(id) {
      try {
        for (const f of await files()) if (f.entry.id === id) await dir.removeEntry(f.name);
      } catch {
        /* already gone */
      }
    },

    async loadProfile() {
      try {
        const file = await (await dir.getFileHandle(PROFILE_FILE)).getFile();
        return parseProfile(await file.text());
      } catch (e) {
        if ((e as Error).name !== "NotFoundError") throw new Error(`Couldn't read ${PROFILE_FILE} in the folder.`);
        // First time: put an empty file there, so it can also be edited by hand.
        await writeText(PROFILE_FILE, serializeProfile(emptyProfile)).catch(() => {});
        return emptyProfile;
      }
    },

    saveProfile: (profile) => writeText(PROFILE_FILE, serializeProfile(profile)),
  };
};

let current: VaultBackend = browserVault;
/** Profile writes run one after another, and a read waits for them. */
let profileWrites: Promise<void> = Promise.resolve();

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
  loadProfile: () => profileWrites.then(() => current.loadProfile()),
  saveProfile(profile: Profile) {
    const backend = current;
    const write = profileWrites.then(() => backend.saveProfile(profile));
    profileWrites = write.catch(() => {});
    return write;
  },
};
