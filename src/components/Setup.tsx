import { useEffect, useState } from "react";
import {
  folderAccess, folderSupported, getApiKey, getOpenAi, getProvider, getVaultMode, loadFolderHandle, pickFolder,
  providerReady, requestFolderAccess, saveFolderHandle, setApiKey, setOpenAi, setProvider, setVaultMode,
  type Provider, type VaultMode,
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
  return providerReady() && (await applyVaultSettings());
}

/** The page shown before the whiteboard on the static site: which model to use (and its key), and the vault location. */
export function Setup({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [provider, setProv] = useState<Provider>(getProvider());
  const [key, setKey] = useState(getApiKey());
  const [show, setShow] = useState(false);
  const [oai, setOai] = useState(getOpenAi());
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

  const keyOk = key.trim().startsWith("sk-ant-");
  const oaiOk = !!(oai.baseUrl.trim() && oai.key.trim() && oai.model.trim());
  const sourceOk = provider === "anthropic" ? keyOk : oaiOk;
  const folderOk = mode === "browser" || (!!folder && granted);
  const ready = sourceOk && folderOk;

  const open = async () => {
    setApiKey(key.trim());
    setOpenAi({ baseUrl: oai.baseUrl.trim(), key: oai.key.trim(), model: oai.model.trim(), headers: oai.headers });
    setProvider(provider);
    setVaultMode(mode);
    if (!providerReady()) return setError("Something is missing above.");
    if (!(await applyVaultSettings())) return setError("The folder isn't available. Choose it again.");
    onDone();
  };

  const tab = (id: Provider, label: string) => (
    <button type="button" role="tab" aria-selected={provider === id} className={`tab${provider === id ? " on" : ""}`} onClick={() => setProv(id)}>{label}</button>
  );

  return (
    <main className="setup">
      <div className="card">
        <div className="head">
          <h1>Set up Vizworks</h1>
          <p>Two quick choices, then you're drawing. Everything stays in this browser.</p>
        </div>

        <div className="field">
          <span className="label">Connect a model</span>
          <div className="tabs" role="tablist">
            {tab("anthropic", "Anthropic")}
            {tab("openai", "OpenAI-compatible")}
          </div>

          {provider === "anthropic" && (
            <>
              <div className="input">
                <input type={show ? "text" : "password"} value={key} autoComplete="off" spellCheck={false} placeholder="sk-ant-…" aria-label="Anthropic API key" onChange={(e) => setKey(e.target.value)} />
                <button type="button" className="ghost" onClick={() => setShow((s) => !s)}>{show ? "Hide" : "Show"}</button>
              </div>
              {key.trim() && !keyOk ? (
                <p className="err">That doesn't look like an Anthropic key. It should start with sk-ant-.</p>
              ) : (
                <p className="help">Sent only to Anthropic. Use a key with a spending limit. <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">Get a key</a></p>
              )}
            </>
          )}

          {provider === "openai" && (
            <>
              <div className="input"><input value={oai.baseUrl} spellCheck={false} placeholder="Base URL, e.g. https://openrouter.ai/api/v1" aria-label="Base URL" onChange={(e) => setOai({ ...oai, baseUrl: e.target.value })} /></div>
              <div className="input">
                <input type={show ? "text" : "password"} value={oai.key} autoComplete="off" spellCheck={false} placeholder="API key" aria-label="API key" onChange={(e) => setOai({ ...oai, key: e.target.value })} />
                <button type="button" className="ghost" onClick={() => setShow((s) => !s)}>{show ? "Hide" : "Show"}</button>
              </div>
              <div className="input"><input value={oai.model} spellCheck={false} placeholder="Model, e.g. anthropic/claude-sonnet-4.5" aria-label="Model" onChange={(e) => setOai({ ...oai, model: e.target.value })} /></div>
              <div className="input"><textarea value={oai.headers} rows={2} spellCheck={false} placeholder={"Extra headers, optional: one Name: value per line"} aria-label="Extra headers" onChange={(e) => setOai({ ...oai, headers: e.target.value })} /></div>
              <p className="help">Works with OpenRouter, OpenAI and other services that speak the OpenAI chat API. The model must accept images. The service has to allow requests from a web page; OpenRouter does, some others don't.</p>
            </>
          )}
        </div>

        <div className="field">
          <span className="label">Save boards in</span>
          <div className="choices">
            <button type="button" className={`choice${mode === "browser" ? " on" : ""}`} onClick={() => setMode("browser")}>
              <b>This browser</b><span>Simple. Gone if you clear site data.</span>
            </button>
            <button type="button" className={`choice${mode === "folder" ? " on" : ""}${folderSupported ? "" : " off"}`} disabled={!folderSupported} onClick={() => setMode("folder")}>
              <b>A folder</b><span>{folderSupported ? "One file per board, easy to back up." : "Needs Chrome, Edge or Opera on desktop."}</span>
            </button>
          </div>
          {mode === "folder" && folderSupported && (
            <div className="folder">
              <span className="path">{folder ? `${folder.name}${granted ? "" : " (needs permission)"}` : "No folder chosen yet"}</span>
              {folder && !granted && <button type="button" className="btn" onClick={allow}>Allow access</button>}
              <button type="button" className="btn" onClick={choose}>{folder ? "Change" : "Choose folder"}</button>
            </div>
          )}
        </div>

        {error && <p className="err">{error}</p>}
        <button type="button" className="primary" disabled={!ready} onClick={open}>Open the whiteboard</button>
        {onCancel && <button type="button" className="ghost" onClick={onCancel}>Back to the board</button>}
      </div>
    </main>
  );
}
