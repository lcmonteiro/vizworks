import { useEffect, useRef, useState } from "react";
import { exchangeToken, listModels, startDeviceFlow, waitForApproval, type DeviceCode } from "../agent/copilot";
import {
  folderAccess, folderSupported, getApiKey, getCopilot, getOpenAi, getProvider, getVaultMode, loadFolderHandle, pickFolder,
  providerReady, requestFolderAccess, saveFolderHandle, setApiKey, setCopilot, setOpenAi, setProvider, setVaultMode,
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
  const [cop, setCop] = useState(getCopilot());
  const [device, setDevice] = useState<DeviceCode | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const abort = useRef<AbortController | null>(null);
  const [mode, setMode] = useState<VaultMode>(getVaultMode());
  const [folder, setFolder] = useState<FileSystemDirectoryHandle | null>(null);
  const [granted, setGranted] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    loadFolderHandle().then(async (h) => {
      setFolder(h);
      setGranted(h ? await folderAccess(h) : false);
    });
    return () => abort.current?.abort();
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

  const net = { proxy: cop.proxy, ghe: cop.ghe, apiBase: cop.apiBase };

  /** Copilot: ask GitHub for a code, wait for approval, then check the account has Copilot and list its models. */
  const signIn = async () => {
    setError("");
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    try {
      const code = await startDeviceFlow(net);
      setDevice(code);
      window.open(code.verificationUri, "_blank", "noopener");
      const githubToken = await waitForApproval(net, code, ctl.signal);
      const session = await exchangeToken(net, githubToken);
      setCop((c) => ({ ...c, githubToken, session }));
      setDevice(null);
      listModels(net, githubToken).then(setModels, () => undefined);
    } catch (e) {
      setDevice(null);
      if (!ctl.signal.aborted) setError((e as Error).message);
    }
  };
  const cancelSignIn = () => {
    abort.current?.abort();
    setDevice(null);
  };

  const keyOk = key.trim().startsWith("sk-ant-");
  const oaiOk = !!(oai.baseUrl.trim() && oai.key.trim() && oai.model.trim());
  const copOk = !!(cop.githubToken && cop.model.trim());
  const sourceOk = provider === "anthropic" ? keyOk : provider === "openai" ? oaiOk : copOk;
  const folderOk = mode === "browser" || (!!folder && granted);
  const ready = sourceOk && folderOk;

  const open = async () => {
    setApiKey(key.trim());
    setOpenAi({ baseUrl: oai.baseUrl.trim(), key: oai.key.trim(), model: oai.model.trim() });
    setCopilot({ ...cop, proxy: cop.proxy.trim(), ghe: cop.ghe.trim(), apiBase: cop.apiBase.trim(), model: cop.model.trim() });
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
            {tab("copilot", "GitHub Copilot")}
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
              <p className="help">Works with OpenRouter, OpenAI and other services that speak the OpenAI chat API. The model must accept images. The service has to allow requests from a web page; OpenRouter does, some others don't.</p>
            </>
          )}

          {provider === "copilot" && (
            <>
              {cop.githubToken ? (
                <div className="ok">
                  <span>✓ Signed in with GitHub</span>
                  <button type="button" className="ghost" onClick={() => setCop({ ...cop, githubToken: "", session: undefined })}>Sign out</button>
                </div>
              ) : device ? (
                <div className="code">
                  <span className="help">Enter this code at <a href={device.verificationUri} target="_blank" rel="noreferrer">{device.verificationUri.replace("https://", "")}</a></span>
                  <b>{device.userCode}</b>
                  <span className="help">Waiting for you to approve… <a href="#" onClick={(e) => { e.preventDefault(); cancelSignIn(); }}>Cancel</a></span>
                </div>
              ) : (
                <button type="button" className="btn wide" onClick={signIn}>Sign in with GitHub</button>
              )}
              <div className="input"><input value={cop.proxy} spellCheck={false} placeholder="Local proxy address, e.g. http://localhost:8788" aria-label="Copilot proxy address" onChange={(e) => setCop({ ...cop, proxy: e.target.value })} /></div>
              <div className="input"><input value={cop.apiBase} spellCheck={false} placeholder="Copilot API address (default: what GitHub reports)" aria-label="Copilot API address" onChange={(e) => setCop({ ...cop, apiBase: e.target.value, session: undefined })} /></div>
              <div className="input"><input value={cop.ghe} spellCheck={false} placeholder="GitHub Enterprise host (leave empty for github.com)" aria-label="GitHub Enterprise host" onChange={(e) => setCop({ ...cop, ghe: e.target.value })} /></div>
              <div className="input">
                <input list="copilot-models" value={cop.model} spellCheck={false} placeholder="Model (sign in to list yours)" aria-label="Model" onChange={(e) => setCop({ ...cop, model: e.target.value })} />
                <datalist id="copilot-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
              </div>
              <p className="help"><b>Experimental.</b> This uses GitHub's public CLI sign-in and Copilot's unofficial token endpoint, which GitHub doesn't document and may change or block. Browsers are blocked from those hosts, so run the small local proxy on your computer first: <code>npm run copilot-proxy</code> (see the README). Business and Enterprise plans may need their own API address, for example https://api.business.githubcopilot.com.</p>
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
