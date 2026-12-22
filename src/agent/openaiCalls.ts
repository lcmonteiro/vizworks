import { describeBoard, DESIGN_INSTRUCTIONS, JSON_FORMAT, NAMING_FORMAT, NAMING_INSTRUCTIONS } from "../domain/prompt";
import { REFINE_FORMAT, REFINE_INSTRUCTIONS, type Refinement } from "../domain/refine";
import type { DesignRequest, DesignResponse } from "../domain/types";
import { clip, log, logError } from "./log";
import { AgentError, askUntilValid, fixRequest, toDesign, toNaming, toRefinement, type Feedback } from "./answer";

/**
 * The same two calls as `anthropicCalls`, for any OpenAI-compatible chat API
 * (OpenRouter, OpenAI, a local server). Many of those have no
 * structured output, so the JSON shape is asked for in the prompt and read
 * back leniently. Used by the Node server and the static site.
 */
export interface OpenAiConfig {
  /** Up to and including the version, e.g. https://openrouter.ai/api/v1 */
  baseUrl: string;
  /** The key to send now; a function lets a caller refresh it first. */
  key: string | (() => Promise<string>);
  model: string;
  /** Extra headers some providers need. */
  headers?: Record<string, string>;
}

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

type Data = { choices?: { message?: { content?: unknown; refusal?: string | null }; text?: string; finish_reason?: string }[]; error?: { message?: string } | string; usage?: unknown };

async function chat(cfg: OpenAiConfig, system: string, parts: Part[], maxTokens: number, feedback?: Feedback): Promise<string> {
  const key = typeof cfg.key === "function" ? await cfg.key() : cfg.key;
  const url = `${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const t0 = Date.now();
  log("request", { url, model: cfg.model, maxTokens, extraHeaders: Object.keys(cfg.headers ?? {}), hasKey: !!key, parts: parts.map((p) => p.type) });
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}), ...cfg.headers },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: parts },
          ...(feedback ? [{ role: "assistant", content: feedback.reply }, { role: "user", content: fixRequest(feedback.error) }] : []),
        ],
      }),
    });
  } catch (e) {
    logError("network error", { url, error: String(e) });
    throw new AgentError(`Couldn't reach ${new URL(cfg.baseUrl).host}. Check the address and your connection (a browser also needs the service to allow it, CORS).`);
  }
  const bodyText = await res.text().catch(() => "");
  let data: Data = {};
  try { data = JSON.parse(bodyText) as Data; } catch { /* not JSON */ }
  log("response", { url, model: cfg.model, status: res.status, ms: Date.now() - t0, contentType: res.headers.get("content-type"), topLevelKeys: Object.keys(data ?? {}), finishReason: data?.choices?.[0]?.finish_reason, contentKind: Array.isArray(data?.choices?.[0]?.message?.content) ? "array" : typeof data?.choices?.[0]?.message?.content, messageKeys: Object.keys(data?.choices?.[0]?.message ?? {}), choiceCount: data?.choices?.length, usage: data?.usage, head: clip(bodyText, 600), tail: bodyText.slice(-300) });
  if (res.status === 401 || res.status === 403) throw new AgentError("The key was rejected. Check it in Setup.", 401);
  if (res.status === 429) throw new AgentError("Too many requests right now. Try again in a little while.", 429);
  if (!res.ok) {
    const msg = typeof data.error === "string" ? data.error : data.error?.message;
    throw new AgentError(msg || `The provider returned ${res.status}.`);
  }
  const choices = data.choices ?? [];
  const choice = choices[0];
  const cut = choices.find((c) => c.finish_reason === "length" || c.finish_reason === "max_tokens" || c.finish_reason === "incomplete");
  if (cut) {
    logError("incomplete response", { reason: cut.finish_reason, maxTokens, usage: data.usage });
    throw new AgentError(`Answer was cut off (${cut.finish_reason === "length" ? "max tokens" : cut.finish_reason}, limit ${maxTokens}). Try again with a smaller sketch, or use a model with a larger output limit.`);
  }
  // Some providers (Copilot with Claude models) split one reply across several choices; join them in order.
  const partText = (raw: unknown) => (typeof raw === "string" ? raw : Array.isArray(raw) ? raw.map((p) => (typeof p === "string" ? p : typeof (p as { text?: unknown })?.text === "string" ? (p as { text: string }).text : "")).join("") : "");
  const text = choices.map((c) => partText(c.message?.content ?? c.text)).join("");
  if (choices.length > 1) log("joined choices", { count: choices.length, lengths: choices.map((c) => partText(c.message?.content ?? c.text).length), finishReasons: choices.map((c) => c.finish_reason) });
  log("reply text", { head: clip(text, 600), tail: text.slice(-300) });
  if (!text.trim()) throw new AgentError(choice?.message?.refusal ? `The model declined: ${choice.message.refusal}` : `The model returned nothing${choice?.finish_reason ? ` (finish reason: ${choice.finish_reason})` : ""}. Try again.`);
  return text;
}

const image = (b64: string): Part => ({ type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } });

/** `req.image` is the sketch as base64 PNG, when one is sent. */
export async function askDesignOpenAi(cfg: OpenAiConfig, req: DesignRequest): Promise<DesignResponse> {
  const parts: Part[] = [...(req.image ? [image(req.image)] : []), { type: "text", text: `${describeBoard(req)}\n\n${JSON_FORMAT}` }];
  return askUntilValid((fb) => chat(cfg, DESIGN_INSTRUCTIONS, parts, 16000, fb), toDesign);
}

export async function askNamingOpenAi(cfg: OpenAiConfig, text: string, img: string | null): Promise<{ name: string; brief: string }> {
  const parts: Part[] = [...(img ? [image(img)] : []), { type: "text", text: `${text}\n\n${NAMING_FORMAT}` }];
  return askUntilValid((fb) => chat(cfg, NAMING_INSTRUCTIONS, parts, 1000, fb), toNaming);
}

export async function askRefineOpenAi(cfg: OpenAiConfig, text: string, img: string | null): Promise<Refinement> {
  const parts: Part[] = [...(img ? [image(img)] : []), { type: "text", text: `${text}\n\n${REFINE_FORMAT}` }];
  return askUntilValid((fb) => chat(cfg, REFINE_INSTRUCTIONS, parts, 4000, fb), toRefinement);
}
