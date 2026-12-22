import type Anthropic from "@anthropic-ai/sdk";
import { REFINE_INSTRUCTIONS, type Refinement } from "../domain/refine";
import { DESIGN_SCHEMA, NAMING_SCHEMA, REFINE_SCHEMA } from "../domain/schema";
import { describeBoard, DESIGN_INSTRUCTIONS, NAMING_INSTRUCTIONS } from "../domain/prompt";
import type { DesignRequest, DesignResponse } from "../domain/types";
import { logError } from "./log";
import { AgentError, askUntilValid, fixRequest, toDesign, toNaming, toRefinement, type Feedback } from "./answer";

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
  const first = { role: "user" as const, content: [...(req.image ? [imageBlock(req.image)] : []), { type: "text" as const, text: describeBoard(req) }] };
  return askUntilValid((fb) => designOnce(client, model, [first, ...followUp(fb)]), toDesign);
}

const followUp = (fb?: Feedback) => (fb ? [{ role: "assistant" as const, content: fb.reply }, { role: "user" as const, content: fixRequest(fb.error) }] : []);

async function designOnce(client: Anthropic, model: string, messages: Anthropic.Beta.BetaMessageParam[]): Promise<string> {
  const stream = client.beta.messages.stream({
    model,
    max_tokens: 64000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: DESIGN_INSTRUCTIONS,
    output_config: { effort: "high", format: { type: "json_schema", schema: DESIGN_SCHEMA } },
    messages,
  });
  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") throw new AgentError("Claude declined this request. Try changing the notes.", 422);
  if (message.stop_reason === "max_tokens") {
    logError("incomplete response", { reason: "max_tokens", maxTokens: 64000, usage: message.usage });
    throw new AgentError("Answer was cut off (max tokens, limit 64000). Try again with a smaller sketch.");
  }
  return message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}

/** A suggested name and brief; `image` is the board as base64 PNG, when there is one. */
export async function askNaming(client: Anthropic, model: string, text: string, image: string | null): Promise<{ name: string; brief: string }> {
  const first = { role: "user" as const, content: image ? [imageBlock(image), { type: "text" as const, text }] : text };
  return askUntilValid((fb) => namingOnce(client, model, [first, ...followUp(fb)]), toNaming);
}

async function namingOnce(client: Anthropic, model: string, messages: Anthropic.MessageParam[]): Promise<string> {
  const message = await client.messages.create({
    model,
    max_tokens: 1000,
    system: NAMING_INSTRUCTIONS,
    output_config: { format: { type: "json_schema", schema: NAMING_SCHEMA } },
    messages,
  });
  if (message.stop_reason === "max_tokens") {
    logError("incomplete response", { reason: "max_tokens", maxTokens: 1000, usage: message.usage });
    throw new AgentError("Answer was cut off (max tokens, limit 1000). Try again.");
  }
  const out = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return out;
}

/** The next question (and the instructions so far) while refining; `text` is built by `describeForRefine`. */
export async function askRefine(client: Anthropic, model: string, text: string, image: string | null): Promise<Refinement> {
  const first = { role: "user" as const, content: image ? [imageBlock(image), { type: "text" as const, text }] : text };
  return askUntilValid((fb) => refineOnce(client, model, [first, ...followUp(fb)]), toRefinement);
}

async function refineOnce(client: Anthropic, model: string, messages: Anthropic.MessageParam[]): Promise<string> {
  const message = await client.messages.create({
    model,
    max_tokens: 4000,
    system: REFINE_INSTRUCTIONS,
    // Low effort: the person is waiting on each question.
    output_config: { effort: "low", format: { type: "json_schema", schema: REFINE_SCHEMA } },
    messages,
  });
  if (message.stop_reason === "refusal") throw new AgentError("Claude declined this request. Try changing the instructions.", 422);
  if (message.stop_reason === "max_tokens") {
    logError("incomplete response", { reason: "max_tokens", maxTokens: 4000, usage: message.usage });
    throw new AgentError("Answer was cut off (max tokens, limit 4000). Try again.");
  }
  return message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}
