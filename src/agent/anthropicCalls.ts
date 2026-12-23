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

/** The reply's text; throws, with a message fit to show, when it was refused or cut off. */
function readReply(message: Anthropic.Message | Anthropic.Beta.BetaMessage, maxTokens: number, { refusal, advice = "" }: { refusal?: string; advice?: string } = {}): string {
  if (refusal && message.stop_reason === "refusal") throw new AgentError(refusal, 422);
  if (message.stop_reason === "max_tokens") {
    logError("incomplete response", { reason: "max_tokens", maxTokens, usage: message.usage });
    throw new AgentError(`Answer was cut off (max tokens, limit ${maxTokens}). Try again${advice}.`);
  }
  return (message.content as { type: string; text?: string }[]).map((b) => (b.type === "text" ? b.text : "")).join("");
}

const followUp = (fb?: Feedback) => (fb ? [{ role: "assistant" as const, content: fb.reply }, { role: "user" as const, content: fixRequest(fb.error) }] : []);

async function designOnce(client: Anthropic, model: string, messages: Anthropic.Beta.BetaMessageParam[]): Promise<string> {
  const maxTokens = 64000;
  const stream = client.beta.messages.stream({
    model,
    max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: DESIGN_INSTRUCTIONS,
    output_config: { effort: "high", format: { type: "json_schema", schema: DESIGN_SCHEMA } },
    messages,
  });
  return readReply(await stream.finalMessage(), maxTokens, { refusal: "Claude declined this request. Try changing the notes.", advice: " with a smaller sketch" });
}

/** A suggested name and brief; `image` is the board as base64 PNG, when there is one. */
export async function askNaming(client: Anthropic, model: string, text: string, image: string | null): Promise<{ name: string; brief: string }> {
  const first = { role: "user" as const, content: image ? [imageBlock(image), { type: "text" as const, text }] : text };
  return askUntilValid((fb) => namingOnce(client, model, [first, ...followUp(fb)]), toNaming);
}

async function namingOnce(client: Anthropic, model: string, messages: Anthropic.MessageParam[]): Promise<string> {
  const maxTokens = 1000;
  const message = await client.messages.create({
    model,
    max_tokens: maxTokens,
    system: NAMING_INSTRUCTIONS,
    output_config: { format: { type: "json_schema", schema: NAMING_SCHEMA } },
    messages,
  });
  return readReply(message, maxTokens);
}

/** The next question (and the text so far) while refining; `text` is built by `describeForRefine`. */
export async function askRefine(client: Anthropic, model: string, text: string): Promise<Refinement> {
  const first = { role: "user" as const, content: text };
  return askUntilValid((fb) => refineOnce(client, model, [first, ...followUp(fb)]), toRefinement);
}

async function refineOnce(client: Anthropic, model: string, messages: Anthropic.MessageParam[]): Promise<string> {
  const maxTokens = 4000;
  const message = await client.messages.create({
    model,
    max_tokens: maxTokens,
    system: REFINE_INSTRUCTIONS,
    // Low effort: the person is waiting on each question.
    output_config: { effort: "low", format: { type: "json_schema", schema: REFINE_SCHEMA } },
    messages,
  });
  return readReply(message, maxTokens, { refusal: "Claude declined this request. Try changing the text." });
}
