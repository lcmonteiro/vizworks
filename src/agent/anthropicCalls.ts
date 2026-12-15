import type Anthropic from "@anthropic-ai/sdk";
import { DESIGN_SCHEMA, NAMING_SCHEMA } from "../domain/schema";
import { describeBoard, DESIGN_INSTRUCTIONS, NAMING_INSTRUCTIONS } from "../domain/prompt";
import type { DesignRequest, DesignResponse } from "../domain/types";
import { logError } from "./log";
import { AgentError, toDesign, toNaming } from "./answer";

export { AgentError } from "./answer";

/**
 * The two Claude calls, written once. The Node server and the static site's
 * browser agent both run them, each with its own client (server env key, or the
 * person's key in the browser). The Claude artifact uses its own runtime instead.
 */
export const DEFAULT_MODEL = "claude-opus-5-5";

const imageBlock = (data: string) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data } });

/** `req.image` is the sketch as base64 PNG, when one is sent. */
export async function askDesign(client: Anthropic, model: string, req: DesignRequest): Promise<DesignResponse> {
  const stream = client.beta.messages.stream({
    model,
    max_tokens: 64000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: DESIGN_INSTRUCTIONS,
    output_config: { effort: "high", format: { type: "json_schema", schema: DESIGN_SCHEMA } },
    messages: [{ role: "user", content: [...(req.image ? [imageBlock(req.image)] : []), { type: "text" as const, text: describeBoard(req) }] }],
  });
  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") throw new AgentError("Claude declined this request. Try changing the notes.", 422);
  if (message.stop_reason === "max_tokens") {
    logError("incomplete response", { reason: "max_tokens", maxTokens: 64000, usage: message.usage });
    throw new AgentError("Answer was cut off (max tokens, limit 64000). Try again with a smaller sketch.");
  }
  const text = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return toDesign(text);
}

/** A suggested name and brief; `image` is the board as base64 PNG, when there is one. */
export async function askNaming(client: Anthropic, model: string, text: string, image: string | null): Promise<{ name: string; brief: string }> {
  const message = await client.messages.create({
    model,
    max_tokens: 1000,
    system: NAMING_INSTRUCTIONS,
    output_config: { format: { type: "json_schema", schema: NAMING_SCHEMA } },
    messages: [{ role: "user", content: image ? [imageBlock(image), { type: "text" as const, text }] : text }],
  });
  if (message.stop_reason === "max_tokens") {
    logError("incomplete response", { reason: "max_tokens", maxTokens: 1000, usage: message.usage });
    throw new AgentError("Answer was cut off (max tokens, limit 1000). Try again.");
  }
  const out = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return toNaming(out);
}
