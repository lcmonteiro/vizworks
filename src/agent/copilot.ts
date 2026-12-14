import type { OpenAiConfig } from "./openaiCalls";
import { AgentError } from "./answer";

/**
 * Sign in with GitHub to use a Copilot subscription (OAuth device flow), then
 * trade the long-lived GitHub token for short-lived Copilot session tokens.
 *
 * UNOFFICIAL: this uses the GitHub CLI's public client id and Copilot's
 * internal token endpoint. GitHub doesn't document either, and may change or
 * block them. Browsers can't call these hosts directly (no CORS), so on the
 * static site every request goes through the proxy in `worker/` (`proxy` below);
 * with no proxy the requests go straight to GitHub (works from a server).
 */
export const GITHUB_CLIENT_ID = "Iv1.b507a08c87ecfe98";
const EDITOR_HEADERS = { "Editor-Version": "vscode/1.95.0", "Copilot-Language-Server-Version": "1.246.0", "Copilot-Integration-Id": "vscode-chat" };
const MARGIN_MS = 60_000;

/** Where each GitHub host lives, directly or behind the proxy (`<proxy>/github/...`, `/api/...`). */
const url = (proxy: string, host: "github" | "api", path: string) => {
  const p = proxy.trim().replace(/\/+$/, "");
  if (p) return `${p}/${host}${path}`;
  return `https://${host === "github" ? "github.com" : "api.github.com"}${path}`;
};

async function post<T>(proxy: string, path: string, body: Record<string, string>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url(proxy, "github", path), { method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new AgentError(proxy ? "Couldn't reach the Copilot proxy. Check its address in Setup." : "The browser can't reach GitHub directly. Add a proxy address in Setup.");
  }
  if (!res.ok) throw new AgentError(`GitHub returned ${res.status}.`);
  return (await res.json()) as T;
}

export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresAt: number;
  interval: number;
}

export async function startDeviceFlow(proxy: string): Promise<DeviceCode> {
  const d = await post<{ device_code: string; user_code: string; verification_uri: string; expires_in: number; interval?: number }>(proxy, "/login/device/code", { client_id: GITHUB_CLIENT_ID, scope: "read:user" });
  return { deviceCode: d.device_code, userCode: d.user_code, verificationUri: d.verification_uri, expiresAt: Date.now() + d.expires_in * 1000, interval: d.interval ?? 5 };
}

/** Waits for the person to approve on github.com. Returns the long-lived GitHub token; `signal` cancels. */
export async function waitForApproval(proxy: string, code: DeviceCode, signal: AbortSignal): Promise<string> {
  let interval = code.interval;
  while (Date.now() < code.expiresAt) {
    await new Promise((r) => setTimeout(r, interval * 1000));
    if (signal.aborted) throw new AgentError("Cancelled.");
    const p = await post<{ access_token?: string; error?: string; error_description?: string }>(proxy, "/login/oauth/access_token", {
      client_id: GITHUB_CLIENT_ID,
      device_code: code.deviceCode,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    });
    if (p.access_token) return p.access_token;
    if (p.error === "authorization_pending") continue;
    if (p.error === "slow_down") {
      interval += 5;
      continue;
    }
    throw new AgentError(p.error_description || p.error || "GitHub sign-in failed.");
  }
  throw new AgentError("The code expired. Start again.");
}

export interface CopilotSession {
  token: string;
  /** ms since epoch */
  expiresAt: number;
  apiBase: string;
}

/** Trades the GitHub token for a Copilot session token. */
export async function exchangeToken(proxy: string, githubToken: string): Promise<CopilotSession> {
  let res: Response;
  try {
    res = await fetch(url(proxy, "api", "/copilot_internal/v2/token"), { headers: { authorization: `token ${githubToken}`, accept: "application/json", ...EDITOR_HEADERS } });
  } catch {
    throw new AgentError(proxy ? "Couldn't reach the Copilot proxy. Check its address in Setup." : "The browser can't reach GitHub directly. Add a proxy address in Setup.");
  }
  if (res.status === 401 || res.status === 404) throw new AgentError("GitHub says this account has no Copilot access, or the sign-in expired. Sign in again.", 401);
  if (!res.ok) throw new AgentError(`GitHub returned ${res.status}.`);
  const d = (await res.json()) as { token: string; expires_at: number; endpoints?: { api?: string } };
  return { token: d.token, expiresAt: d.expires_at * 1000, apiBase: d.endpoints?.api ?? "https://api.githubcopilot.com" };
}

/** Where the Copilot API is reached: directly, or behind the proxy (`<proxy>/copilot/...`). */
export const copilotBase = (proxy: string, apiBase: string) => (proxy.trim() ? `${proxy.trim().replace(/\/+$/, "")}/copilot` : apiBase);

/** Keeps a session token fresh: a new one is fetched when it is within a minute of expiring. */
export function copilotConfig(opts: { proxy: string; githubToken: string; model: string; cached?: CopilotSession | null; onSession?: (s: CopilotSession) => void }): OpenAiConfig {
  let session = opts.cached ?? null;
  const fresh = async () => {
    if (!session || session.expiresAt - Date.now() < MARGIN_MS) {
      session = await exchangeToken(opts.proxy, opts.githubToken);
      opts.onSession?.(session);
    }
    return session;
  };
  return {
    get baseUrl() {
      return copilotBase(opts.proxy, session?.apiBase ?? "https://api.githubcopilot.com");
    },
    key: async () => (await fresh()).token,
    model: opts.model,
    headers: EDITOR_HEADERS,
  };
}

/** The models this account can use, for the model picker. */
export async function listModels(proxy: string, githubToken: string): Promise<string[]> {
  const s = await exchangeToken(proxy, githubToken);
  const res = await fetch(`${copilotBase(proxy, s.apiBase)}/models`, { headers: { authorization: `Bearer ${s.token}`, ...EDITOR_HEADERS } });
  if (!res.ok) throw new AgentError(`Couldn't list models (${res.status}).`);
  const d = (await res.json()) as { data?: { id: string }[] };
  return (d.data ?? []).map((m) => m.id);
}
