import type Anthropic from "@anthropic-ai/sdk";
import { DESIGN_SCHEMA, NAMING_SCHEMA } from "../domain/schema";
import { describeBoard, DESIGN_INSTRUCTIONS, NAMING_INSTRUCTIONS } from "../domain/prompt";
import type { DesignRequest, DesignResponse } from "../domain/types";

/**
 * The two Claude calls, written once. The Node server and the static site's
 * browser agent both run them, each with its own client (server env key, or the
 * person's key in the browser). The Claude artifact uses its own runtime instead.
 */
export const DEFAULT_MODEL = "claude-opus-5-5";

/** A failure with a message fit to show, and an HTTP status for the server to answer with. */
export class AgentError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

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
  if (message.stop_reason === "max_tokens") throw new AgentError("The design was too large to finish. Try a smaller sketch.");
  const text = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  let out: Partial<DesignResponse>;
  try {
    out = JSON.parse(text) as Partial<DesignResponse>;
  } catch {
    throw new AgentError("Claude's answer couldn't be read. Try again.");
  }
  return { svg: out.svg ?? "", patch: Array.isArray(out.patch) ? out.patch : [], summary: String(out.summary ?? ""), answers: Array.isArray(out.answers) ? out.answers : [] };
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
  const out = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  try {
    const parsed = JSON.parse(out) as { name?: string; brief?: string };
    return { name: String(parsed.name ?? "").trim(), brief: String(parsed.brief ?? "").trim() };
  } catch {
    throw new AgentError("Claude's answer couldn't be read. Try again.");
  }
}
