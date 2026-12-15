import { describeBoard, DESIGN_INSTRUCTIONS, JSON_FORMAT, NAMING_FORMAT, NAMING_INSTRUCTIONS } from "../domain/prompt";
import type { DesignRequest, DesignResponse } from "../domain/types";
import { AgentError, toDesign, toNaming } from "./answer";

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

async function chat(cfg: OpenAiConfig, system: string, parts: Part[], maxTokens: number): Promise<string> {
  const key = typeof cfg.key === "function" ? await cfg.key() : cfg.key;
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}), ...cfg.headers },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: parts },
        ],
      }),
    });
  } catch {
    throw new AgentError(`Couldn't reach ${new URL(cfg.baseUrl).host}. Check the address and your connection (a browser also needs the service to allow it, CORS).`);
  }
  if (res.status === 401 || res.status === 403) throw new AgentError("The key was rejected. Check it in Setup.", 401);
  if (res.status === 429) throw new AgentError("Too many requests right now. Try again in a little while.", 429);
  const data = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: unknown; refusal?: string | null }; text?: string; finish_reason?: string }[]; error?: { message?: string } | string };
  if (!res.ok) {
    const msg = typeof data.error === "string" ? data.error : data.error?.message;
    throw new AgentError(msg || `The provider returned ${res.status}.`);
  }
  const choice = data.choices?.[0];
  if (choice?.finish_reason === "length") throw new AgentError("The answer was cut off. Try a smaller sketch or a model with a larger output limit.");
  const raw = choice?.message?.content ?? choice?.text;
  const text = typeof raw === "string" ? raw : Array.isArray(raw) ? raw.map((p) => (typeof p === "string" ? p : typeof (p as { text?: unknown })?.text === "string" ? (p as { text: string }).text : "")).join("") : "";
  if (!text.trim()) throw new AgentError(choice?.message?.refusal ? `The model declined: ${choice.message.refusal}` : `The model returned nothing${choice?.finish_reason ? ` (finish reason: ${choice.finish_reason})` : ""}. Try again.`);
  return text;
}

const image = (b64: string): Part => ({ type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } });

/** `req.image` is the sketch as base64 PNG, when one is sent. */
export async function askDesignOpenAi(cfg: OpenAiConfig, req: DesignRequest): Promise<DesignResponse> {
  const text = await chat(cfg, DESIGN_INSTRUCTIONS, [...(req.image ? [image(req.image)] : []), { type: "text", text: `${describeBoard(req)}\n\n${JSON_FORMAT}` }], 16000);
  return toDesign(text);
}

export async function askNamingOpenAi(cfg: OpenAiConfig, text: string, img: string | null): Promise<{ name: string; brief: string }> {
  const out = await chat(cfg, NAMING_INSTRUCTIONS, [...(img ? [image(img)] : []), { type: "text", text: `${text}\n\n${NAMING_FORMAT}` }], 1000);
  return toNaming(out);
}
