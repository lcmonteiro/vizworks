import type { OpenAiConfig } from "./openaiCalls";
import { AgentError } from "./answer";

/**
 * Sign in with GitHub to use a Copilot subscription (OAuth device flow), then
 * trade the long-lived GitHub token for short-lived Copilot session tokens.
 *
 * UNOFFICIAL: this uses the GitHub CLI's public client id and Copilot's
 * internal token endpoint. GitHub doesn't document either, and may change or
 * block them. Browsers can't call these hosts directly (no CORS), so on the
 * static site every request goes through the local proxy (`npm run copilot-proxy`, `proxy` below);
 * with no proxy the requests go straight to GitHub (works from a server).
 */
export const GITHUB_CLIENT_ID = "Iv1.b507a08c87ecfe98";
const EDITOR_HEADERS = { "Editor-Version": "vscode/1.95.0", "Copilot-Language-Server-Version": "1.246.0", "Copilot-Integration-Id": "vscode-chat" };
const MARGIN_MS = 60_000;

/** Where to reach GitHub: through the proxy or directly, which GitHub (github.com or an enterprise host), and an optional Copilot API address. */
export interface CopilotNet {
  /** Proxy address (`npm run copilot-proxy`); empty talks to GitHub directly. */
  proxy: string;
  /** GitHub Enterprise host such as example.ghe.com; empty is github.com. */
  ghe: string;
  /** Copilot API address override (Business and Enterprise plans have their own); empty uses the one the token exchange reports. */
  apiBase: string;
}

export const DEFAULT_API = "https://api.githubcopilot.com";

/** A bare host from a host or URL. */
const bare = (v: string) => v.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
const trimUrl = (v: string) => v.trim().replace(/\/+$/, "");

/** `<proxy>/github/...` or `/api/...`, or the real host. */
const url = (n: CopilotNet, host: "github" | "api", path: string) => {
  if (n.proxy.trim()) return `${trimUrl(n.proxy)}/${host}${path}`;
  const g = bare(n.ghe);
  return `https://${host === "github" ? g || "github.com" : g ? `api.${g}` : "api.github.com"}${path}`;
};

/** The proxy learns the enterprise host and the Copilot address from headers (it only forwards to hosts it allows). */
const proxyHeaders = (n: CopilotNet, apiBase?: string): Record<string, string> => {
  if (!n.proxy.trim()) return {};
  const h: Record<string, string> = {};
  if (bare(n.ghe)) h["x-github-host"] = bare(n.ghe);
  const api = apiBase ?? n.apiBase;
  if (api && bare(api) !== bare(DEFAULT_API)) h["x-copilot-host"] = bare(api);
  return h;
};

const unreachable = (n: CopilotNet) => new AgentError(n.proxy.trim() ? "Couldn't reach the Copilot proxy. Check its address in Setup." : "The browser can't reach GitHub directly. Add a proxy address in Setup.");

async function post<T>(n: CopilotNet, path: string, body: Record<string, string>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url(n, "github", path), { method: "POST", headers: { accept: "application/json", "content-type": "application/json", ...proxyHeaders(n) }, body: JSON.stringify(body) });
  } catch {
    throw unreachable(n);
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

export async function startDeviceFlow(n: CopilotNet): Promise<DeviceCode> {
  const d = await post<{ device_code: string; user_code: string; verification_uri: string; expires_in: number; interval?: number }>(n, "/login/device/code", { client_id: GITHUB_CLIENT_ID, scope: "read:user" });
  return { deviceCode: d.device_code, userCode: d.user_code, verificationUri: d.verification_uri, expiresAt: Date.now() + d.expires_in * 1000, interval: d.interval ?? 5 };
}

/** Waits for the person to approve on github.com. Returns the long-lived GitHub token; `signal` cancels. */
export async function waitForApproval(n: CopilotNet, code: DeviceCode, signal: AbortSignal): Promise<string> {
  let interval = code.interval;
  while (Date.now() < code.expiresAt) {
    await new Promise((r) => setTimeout(r, interval * 1000));
    if (signal.aborted) throw new AgentError("Cancelled.");
    const p = await post<{ access_token?: string; error?: string; error_description?: string }>(n, "/login/oauth/access_token", {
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
export async function exchangeToken(n: CopilotNet, githubToken: string): Promise<CopilotSession> {
  let res: Response;
  try {
    res = await fetch(url(n, "api", "/copilot_internal/v2/token"), { headers: { authorization: `token ${githubToken}`, accept: "application/json", ...EDITOR_HEADERS, ...proxyHeaders(n) } });
  } catch {
    throw unreachable(n);
  }
  if (res.status === 401 || res.status === 404) throw new AgentError("GitHub says this account has no Copilot access, or the sign-in expired. Sign in again.", 401);
  if (!res.ok) throw new AgentError(`GitHub returned ${res.status}.`);
  const d = (await res.json()) as { token: string; expires_at: number; endpoints?: { api?: string } };
  return { token: d.token, expiresAt: d.expires_at * 1000, apiBase: trimUrl(n.apiBase) || d.endpoints?.api || DEFAULT_API };
}

/** Where chat requests go: the proxy's /copilot path (it learns the real address from a header) or the API itself. */
export const copilotBase = (n: CopilotNet, apiBase: string) => (n.proxy.trim() ? `${trimUrl(n.proxy)}/copilot` : apiBase);

/** Keeps a session token fresh: a new one is fetched when it is within a minute of expiring. */
export function copilotConfig(opts: { net: CopilotNet; githubToken: string; model: string; cached?: CopilotSession | null; onSession?: (s: CopilotSession) => void }): OpenAiConfig {
  // A changed address in Setup beats a cached session's.
  let session = opts.cached && (!trimUrl(opts.net.apiBase) || opts.cached.apiBase === trimUrl(opts.net.apiBase)) ? opts.cached : null;
  const fresh = async () => {
    if (!session || session.expiresAt - Date.now() < MARGIN_MS) {
      session = await exchangeToken(opts.net, opts.githubToken);
      opts.onSession?.(session);
    }
    return session;
  };
  return {
    get baseUrl() {
      return copilotBase(opts.net, session?.apiBase ?? DEFAULT_API);
    },
    key: async () => (await fresh()).token,
    model: opts.model,
    get headers() {
      return { ...EDITOR_HEADERS, ...proxyHeaders(opts.net, session?.apiBase) };
    },
  };
}

/** The models this account can use, for the model picker. */
export async function listModels(n: CopilotNet, githubToken: string): Promise<string[]> {
  const s = await exchangeToken(n, githubToken);
  const res = await fetch(`${copilotBase(n, s.apiBase)}/models`, { headers: { authorization: `Bearer ${s.token}`, ...EDITOR_HEADERS, ...proxyHeaders(n, s.apiBase) } });
  if (!res.ok) throw new AgentError(`Couldn't list models (${res.status}).`);
  const d = (await res.json()) as { data?: { id: string }[] };
  return (d.data ?? []).map((m) => m.id);
}
