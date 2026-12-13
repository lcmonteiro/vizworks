import Anthropic from "@anthropic-ai/sdk";
import { DESIGN_INSTRUCTIONS, describeBoard, NAMING_INSTRUCTIONS } from "../src/domain/prompt";
import type { DesignRequest, DesignResponse } from "../src/domain/types";

export const MODEL = process.env.VIZWORKS_MODEL ?? "claude-opus-5-5";

const client = new Anthropic();



const SCHEMA = {
  type: "object",
  properties: {
    svg: { type: "string" },
    patch: {
      type: "array",
      items: {
        type: "object",
        properties: {
          op: { type: "string", enum: ["replace", "remove", "insert_before", "insert_after", "append_to"] },
          id: { type: "string" },
          svg: { type: "string" },
        },
        required: ["op", "id", "svg"],
        additionalProperties: false,
      },
    },
    summary: { type: "string" },
    answers: {
      type: "array",
      items: {
        type: "object",
        properties: { n: { type: "integer" }, answer: { type: "string" } },
        required: ["n", "answer"],
        additionalProperties: false,
      },
    },
  },
  required: ["svg", "patch", "summary", "answers"],
  additionalProperties: false,
} as const;

export class AgentError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

export async function generateDesign(req: DesignRequest): Promise<DesignResponse> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    ...(req.image
      ? [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: req.image } }]
      : []),
    { type: "text", text: describeBoard(req) },
  ];

  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: DESIGN_INSTRUCTIONS,
    output_config: { effort: "high", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content }],
  });
  const message = await stream.finalMessage();

  if (message.stop_reason === "refusal") {
    throw new AgentError("The agent declined this request.", 422);
  }
  if (message.stop_reason === "max_tokens") {
    throw new AgentError("The design was too large to finish. Try a smaller sketch.");
  }
  const text = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  let parsed: DesignResponse;
  try {
    parsed = JSON.parse(text) as DesignResponse;
  } catch {
    throw new AgentError("The agent returned an unreadable answer.");
  }
  return { ...parsed, patch: Array.isArray(parsed.patch) ? parsed.patch : [] };
}

export async function describeBoardText(text: string, image: string | null = null): Promise<{ name: string; brief: string }> {
  const message = await client.messages.create({
    model: MODEL,
    max_tokens: 1000,
    system: NAMING_INSTRUCTIONS,
    output_config: {
      format: {
        type: "json_schema",
        schema: { type: "object", properties: { name: { type: "string" }, brief: { type: "string" } }, required: ["name", "brief"], additionalProperties: false },
      },
    },
    messages: [
      {
        role: "user",
        content: image
          ? [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: image } }, { type: "text" as const, text }]
          : text,
      },
    ],
  });
  const out = message.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("");
  try {
    const parsed = JSON.parse(out) as { name?: string; brief?: string };
    return { name: String(parsed.name ?? "").trim(), brief: String(parsed.brief ?? "").trim() };
  } catch {
    throw new AgentError("The agent returned an unreadable answer.");
  }
}
