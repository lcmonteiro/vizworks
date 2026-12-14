/**
 * Settings for the static site (GitHub Pages): the Anthropic API key and where
 * the vault lives. Both stay in this browser; nothing here is ever sent to a
 * server of ours (there is none). The key is only sent to api.anthropic.com.
 */
const KEY_API = "vizworks.apikey.v1";
const KEY_VAULT = "vizworks.vaultmode.v1";
const DB = "vizworks.settings";
const STORE = "handles";

export type Provider = "anthropic" | "openai";

/** Which OpenAI-compatible service: the base URL (and for Copilot, the headers) are filled in for the first two. */
export type OpenAiPreset = "openrouter" | "copilot" | "other";

export interface OpenAiSettings {
  preset: OpenAiPreset;
  /** Only used by "other". */
  baseUrl: string;
  key: string;
  model: string;
  /** Only used by "other": extra request headers, one `Name: value` per line. */
  headers: string;
  /** Copilot only: a GitHub Enterprise host such as acme.ghe.com; empty is github.com. */
  ghe: string;
  /** Copilot only: the API address, when it isn't the default for the host above. */
  copilotApi: string;
}
const KEY_PROVIDER = "vizworks.provider.v1";
interface ProviderStore { provider: Provider; openai: OpenAiSettings }
const DEFAULTS: ProviderStore = {
  provider: "anthropic",
  openai: { preset: "openrouter", baseUrl: "", key: "", model: "", headers: "", ghe: "", copilotApi: "" },
};

const readProviders = (): ProviderStore => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY_PROVIDER) ?? "{}") as Partial<ProviderStore>;
    return { provider: raw.provider ?? DEFAULTS.provider, openai: { ...DEFAULTS.openai, ...raw.openai } };
  } catch {
    return DEFAULTS;
  }
};
const writeProviders = (patch: Partial<ProviderStore>) => localStorage.setItem(KEY_PROVIDER, JSON.stringify({ ...readProviders(), ...patch }));

export const getProvider = () => readProviders().provider;
export const setProvider = (p: Provider) => writeProviders({ provider: p });
export const getOpenAi = () => readProviders().openai;
export const setOpenAi = (o: OpenAiSettings) => writeProviders({ openai: o });

/** True when the chosen provider has everything it needs. */
export const providerReady = (): boolean => {
  const r = readProviders();
  if (r.provider === "openai") return !!((r.openai.preset !== "other" || r.openai.baseUrl.trim()) && r.openai.key.trim() && r.openai.model.trim());
  return !!getApiKey();
};

export type VaultMode = "browser" | "folder";

/** True in a build made for the static site (`npm run build:pages`). */
export const isStaticSite = import.meta.env.VITE_STATIC === "1";

/** The folder option needs the File System Access API: Chrome, Edge and Opera on desktop. Not Firefox or Safari. */
export const folderSupported = typeof window !== "undefined" && "showDirectoryPicker" in window;

export const getApiKey = () => {
  try {
    return localStorage.getItem(KEY_API) ?? "";
  } catch {
    return "";
  }
};
export const setApiKey = (key: string) => {
  if (key) localStorage.setItem(KEY_API, key);
  else localStorage.removeItem(KEY_API);
};

export const getVaultMode = (): VaultMode => {
  try {
    return localStorage.getItem(KEY_VAULT) === "folder" ? "folder" : "browser";
  } catch {
    return "browser";
  }
};
export const setVaultMode = (mode: VaultMode) => localStorage.setItem(KEY_VAULT, mode);

const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/** The chosen folder is a handle; browsers can keep one in IndexedDB between visits. */
export async function saveFolderHandle(handle: FileSystemDirectoryHandle | null) {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    if (handle) tx.objectStore(STORE).put(handle, "vault");
    else tx.objectStore(STORE).delete("vault");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadFolderHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await open();
    const handle = await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get("vault");
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return handle;
  } catch {
    return null;
  }
}

type Permissioned = FileSystemDirectoryHandle & {
  queryPermission(d: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(d: { mode: "readwrite" }): Promise<PermissionState>;
};

export const folderAccess = async (h: FileSystemDirectoryHandle) => (await (h as Permissioned).queryPermission({ mode: "readwrite" })) === "granted";
/** Must run from a click. */
export const requestFolderAccess = async (h: FileSystemDirectoryHandle) => (await (h as Permissioned).requestPermission({ mode: "readwrite" })) === "granted";
export const pickFolder = () => (window as unknown as { showDirectoryPicker(o: { mode: "readwrite" }): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ mode: "readwrite" });
