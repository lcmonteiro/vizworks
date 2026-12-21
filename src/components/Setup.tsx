import { useEffect, useState } from "react";
import {
  folderAccess, folderSupported, getApiKey, getOpenAi, getProvider, getVaultMode, loadFolderHandle, pickFolder,
  providerReady, requestFolderAccess, saveFolderHandle, setApiKey, setOpenAi, setProvider, setVaultMode,
  type OpenAiPreset, type Provider, type VaultMode,
} from "../state/settings";
import { copilotDefaultAddress, copilotLoginCommand } from "../agent/providers";
import { useTheme } from "../theme/themes";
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
  const [theme, setTheme] = useTheme();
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
  const oaiOk = !!((oai.preset !== "other" || oai.baseUrl.trim()) && oai.key.trim() && oai.model.trim());
  const copAddress = copilotDefaultAddress(oai.ghe);
  const sourceOk = provider === "anthropic" ? keyOk : oaiOk;
  const folderOk = mode === "browser" || (!!folder && granted);
  const ready = sourceOk && folderOk;

  const open = async () => {
    setApiKey(key.trim());
    setOpenAi({ ...oai, baseUrl: oai.baseUrl.trim(), key: oai.key.trim(), model: oai.model.trim(), ghe: oai.ghe.trim(), copilotApi: oai.copilotApi.trim() });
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
        <button type="button" className={`eink${theme === "eink" ? " on" : ""}`} aria-pressed={theme === "eink"} title="E-ink theme: flat colors and high contrast, for color e-ink screens" onClick={() => setTheme(theme === "eink" ? "light" : "eink")}>E-ink</button>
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
              <div className="chips">
                {(["openrouter", "copilot", "other"] as OpenAiPreset[]).map((p) => (
                  <button key={p} type="button" className={`chip${oai.preset === p ? " on" : ""}`} onClick={() => setOai({ ...oai, preset: p })}>
                    {p === "openrouter" ? "OpenRouter" : p === "copilot" ? "Copilot" : "Other"}
                  </button>
                ))}
              </div>
              {oai.preset === "other" && (
                <div className="input"><input value={oai.baseUrl} spellCheck={false} placeholder="Base URL, e.g. https://api.openai.com/v1" aria-label="Base URL" onChange={(e) => setOai({ ...oai, baseUrl: e.target.value })} /></div>
              )}
              <div className="input">
                <input type={show ? "text" : "password"} value={oai.key} autoComplete="off" spellCheck={false} placeholder={oai.preset === "copilot" ? "Copilot token" : "API key"} aria-label={oai.preset === "copilot" ? "Copilot token" : "API key"} onChange={(e) => setOai({ ...oai, key: e.target.value })} />
                <button type="button" className="ghost" onClick={() => setShow((v) => !v)}>{show ? "Hide" : "Show"}</button>
              </div>
              {oai.preset === "copilot" && (
                <>
                  <div className="input"><input value={oai.ghe} spellCheck={false} placeholder="GitHub Enterprise host, optional (e.g. acme.ghe.com)" aria-label="GitHub Enterprise host" onChange={(e) => setOai({ ...oai, ghe: e.target.value })} /></div>
                  <div className="input"><input value={oai.copilotApi} spellCheck={false} placeholder={`Copilot address: ${copAddress ?? "printed by the login command"}`} aria-label="Copilot address" onChange={(e) => setOai({ ...oai, copilotApi: e.target.value })} /></div>
                  <p className="help">Get the token and the exact address by running <code>{copilotLoginCommand(oai.ghe)}</code> in the repo.</p>
                </>
              )}
              <div className="input"><input value={oai.model} spellCheck={false} placeholder={oai.preset === "copilot" ? "Model, e.g. gpt-4o" : "Model, e.g. anthropic/claude-sonnet-4.5"} aria-label="Model" onChange={(e) => setOai({ ...oai, model: e.target.value })} /></div>
              {oai.preset === "other" && (
                <div className="input"><textarea value={oai.headers} rows={2} spellCheck={false} placeholder="Extra headers, optional: one Name: value per line" aria-label="Extra headers" onChange={(e) => setOai({ ...oai, headers: e.target.value })} /></div>
              )}
              <p className="help">
                {oai.preset === "openrouter" && <>Get a key at <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">openrouter.ai/keys</a>. The model must accept images.</>}
                {oai.preset === "copilot" && <><b>Experimental.</b> The key lasts about 30 minutes, then run the command again (<code>--token</code> prints your long-lived GitHub token instead; keep it secret). The key you paste is kept in this browser's local storage. A web page is probably blocked from calling Copilot, so this likely needs the Node server.</>}
                {oai.preset === "other" && <>Any service that speaks the OpenAI chat API. The model must accept images, and the service must allow requests from a web page.</>}
              </p>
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
              <b>Local folder</b><span>{folderSupported ? "One file per board, easy to back up." : "Needs Chrome, Edge or Opera on desktop."}</span>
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
