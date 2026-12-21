import type { OpenAiSettings } from "../state/settings";
import type { OpenAiConfig } from "./openaiCalls";

/**
 * What Setup's OpenAI-compatible buttons stand for: the address (and headers) are
 * filled in for OpenRouter and Copilot, and typed in for "Other".
 *
 * Copilot is UNOFFICIAL: it needs a token from `npm run copilot-login` (the GitHub access
 * token, or the short-lived session key with `--session`; scripts/copilot-login.mjs keeps
 * its own copy of these headers) and sends the editor headers Copilot insists on.
 */
export const OPENROUTER_URL = "https://openrouter.ai/api/v1";
export const COPILOT_HEADERS = { "Editor-Version": "vscode/1.95.0", "Copilot-Language-Server-Version": "1.246.0", "Copilot-Integration-Id": "vscode-chat" };

/** A bare host from a host or URL. */
export const bareHost = (v: string) => v.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");

/** The Copilot API address for a GitHub Enterprise host (empty: github.com). Hosts that aren't `*.ghe.com` have no known default. */
export function copilotDefaultAddress(ghe: string): string | null {
  const h = bareHost(ghe);
  if (!h) return "https://api.githubcopilot.com";
  return h.endsWith(".ghe.com") ? `https://copilot-api.${h.slice(0, -".ghe.com".length)}.ghe.com` : null;
}

/** The login command for the host, to show next to the token field. */
export const copilotLoginCommand = (ghe: string) => `npm run copilot-login${bareHost(ghe) ? ` -- --ghe-host ${bareHost(ghe)}` : ""}`;

/** Lines of `Name: value` as headers. */
export const parseHeaders = (text: string): Record<string, string> =>
  Object.fromEntries(text.split("\n").map((l) => l.split(/:(.*)/s)).filter((p) => p[0].trim() && p[1]?.trim()).map((p) => [p[0].trim(), p[1].trim()]));

/** The request settings for the chosen service; throws a message fit to show when something is missing. */
export function resolveOpenAi(o: OpenAiSettings): OpenAiConfig {
  const key = o.key.trim();
  const model = o.model.trim();
  if (!key || !model) throw new Error("The model isn't set up yet. Open Setup.");
  if (o.preset === "openrouter") return { baseUrl: OPENROUTER_URL, key, model };
  if (o.preset === "copilot") {
    const baseUrl = o.copilotApi.trim() || copilotDefaultAddress(o.ghe);
    if (!baseUrl) throw new Error("Set the Copilot address in Setup (the login command prints it).");
    return { baseUrl, key, model, headers: COPILOT_HEADERS };
  }
  if (!o.baseUrl.trim()) throw new Error("The model isn't set up yet. Open Setup.");
  return { baseUrl: o.baseUrl.trim(), key, model, headers: parseHeaders(o.headers) };
}
