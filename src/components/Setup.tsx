import { useEffect, useState } from "react";
import {
  folderAccess, folderSupported, getApiKey, getVaultMode, loadFolderHandle, pickFolder, requestFolderAccess,
  saveFolderHandle, setApiKey, setVaultMode, type VaultMode,
} from "../state/settings";
import { browserVault, folderVault, vault } from "../state/vault";

/** Points the vault at what Setup chose. Returns false when the folder isn't usable yet (needs a click to grant access). */
export async function applyVaultSettings(): Promise<boolean> {
  if (getVaultMode() === "folder") {
    const h = await loadFolderHandle();
    if (!h || !(await folderAccess(h))) return false;
    vault.use(folderVault(h));
  } else vault.use(browserVault);
  return true;
}

/** True when the static site has what it needs to open the board. */
export async function isReady(): Promise<boolean> {
  return !!getApiKey() && (await applyVaultSettings());
}

/** The page shown before the whiteboard on the static site: the API key and the vault location. */
export function Setup({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [key, setKey] = useState(getApiKey());
  const [show, setShow] = useState(false);
  const [mode, setMode] = useState<VaultMode>(getVaultMode());
  const [folder, setFolder] = useState<FileSystemDirectoryHandle | null>(null);
  const [granted, setGranted] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    loadFolderHandle().then(async (h) => {
      setFolder(h);
      setGranted(h ? await folderAccess(h) : false);
    });
  }, []);

  const choose = async () => {
    setError("");
    try {
      const h = await pickFolder();
      await saveFolderHandle(h);
      setFolder(h);
      setGranted(true);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError("Couldn't open that folder.");
    }
  };

  const allow = async () => {
    if (folder) setGranted(await requestFolderAccess(folder));
  };

  const trimmed = key.trim();
  const folderOk = mode === "browser" || (!!folder && granted);
  const ready = trimmed.startsWith("sk-ant-") && folderOk;

  const open = async () => {
    setApiKey(trimmed);
    setVaultMode(mode);
    if (!(await applyVaultSettings())) return setError("The folder isn't available. Choose it again.");
    onDone();
  };

  return (
    <main className="setup">
      <h1>Vizworks</h1>
      <p className="muted">Two things before the board opens. Both stay in this browser; there is no server behind this page.</p>

      <section>
        <h2>Anthropic API key</h2>
        <div className="setup-row">
          <input
            type={show ? "text" : "password"}
            value={key}
            autoComplete="off"
            spellCheck={false}
            placeholder="sk-ant-…"
            onChange={(e) => setKey(e.target.value)}
          />
          <button type="button" onClick={() => setShow((s) => !s)}>{show ? "Hide" : "Show"}</button>
        </div>
        <p className="muted">
          Kept in this browser's storage and sent only to api.anthropic.com when you Commit or Generate. Use a key with a spending
          limit, and don't enter it on a shared computer. Get one in the <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">Anthropic Console</a>.
        </p>
        {trimmed && !trimmed.startsWith("sk-ant-") && <p className="setup-error">That doesn't look like an Anthropic key (it starts with sk-ant-).</p>}
      </section>

      <section>
        <h2>Where boards are saved</h2>
        <label className="setup-choice">
          <input type="radio" name="vault" checked={mode === "browser"} onChange={() => setMode("browser")} />
          <span><b>This browser</b><span className="muted"> Simple. Kept on this device; clearing site data deletes it.</span></span>
        </label>
        <label className={`setup-choice${folderSupported ? "" : " off"}`}>
          <input type="radio" name="vault" disabled={!folderSupported} checked={mode === "folder"} onChange={() => setMode("folder")} />
          <span>
            <b>A folder on this computer</b>
            <span className="muted"> One file per board, so you can back it up or sync it. Works in Chrome, Edge and Opera on desktop; Firefox and Safari don't support it.</span>
          </span>
        </label>
        {mode === "folder" && folderSupported && (
          <div className="setup-row folder">
            <span className="muted">{folder ? `Folder: ${folder.name}${granted ? "" : " (needs your permission)"}` : "No folder chosen yet."}</span>
            {folder && !granted && <button type="button" onClick={allow}>Allow access</button>}
            <button type="button" onClick={choose}>{folder ? "Change folder" : "Choose folder"}</button>
          </div>
        )}
      </section>

      {error && <p className="setup-error">{error}</p>}
      <div className="setup-actions">
        <button type="button" className="primary" disabled={!ready} onClick={open}>Open the whiteboard</button>
        {onCancel && <button type="button" onClick={onCancel}>Back to the board</button>}
      </div>
    </main>
  );
}
