import Anthropic from "@anthropic-ai/sdk";
import type { DesignRequest, DesignResponse } from "../src/types";

export const MODEL = process.env.VIZWORKS_MODEL ?? "claude-opus-5-5";

const client = new Anthropic();

const SYSTEM = `You are the design agent behind Vizworks, a whiteboard where a person sketches rough ideas and leaves notes, and you produce the polished design.

How to read the board:
- The image is a rough freehand sketch. Treat every shape, line and scribble as a suggestion of layout, structure and intent, not as exact geometry. Clean it up: straighten lines, align things, choose sensible proportions, spacing, typography and colour.
- Numbered note cards (#1, #2, ...) sit on the board next to the part of the sketch they refer to. Each one has an intent:
  - IDEA: a suggestion or label. Use it as guidance.
  - CHANGE: an instruction. Apply it.
  - ASK: a question to you. Answer it in "answers", and apply your answer in the design where that makes sense.
- The note cards themselves are not part of the design: never draw them.
- When a previous design is given, it is already drawn into the image underneath the sketch, at the region stated. The person is iterating: keep what they did not ask to change, and apply the new sketch marks and notes on top of it. Your new SVG still covers the whole image (viewBox 0 0 W H).

Output:
- "svg": one complete, self-contained SVG document with viewBox="0 0 {W} {H}" (the size of the sketch image), so it lines up with the sketch when overlaid. Use only plain SVG elements (no <script>, no event handlers, no external images or fonts; use font-family="system-ui, sans-serif").
- "summary": two or three sentences on what you made and the main choices you took.
- "answers": one entry for every ASK note, and for any CHANGE note you could not apply (say why). Reference notes by their number n.`;

const SCHEMA = {
  type: "object",
  properties: {
    svg: { type: "string" },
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
  required: ["svg", "summary", "answers"],
  additionalProperties: false,
} as const;

export class AgentError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

function describeNotes(req: DesignRequest): string {
  if (req.notes.length === 0) return "There are no notes on the board.";
  return req.notes
    .map((n) => `#${n.n} [${n.intent.toUpperCase()}] at (${n.x}, ${n.y}): ${n.text.trim() || "(empty)"}`)
    .join("\n");
}

export async function generateDesign(req: DesignRequest): Promise<DesignResponse> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    { type: "image", source: { type: "base64", media_type: "image/png", data: req.image } },
    {
      type: "text",
      text: [
        `Sketch image size: W=${req.width}, H=${req.height}.`,
        req.brief.trim() ? `What the person is designing: ${req.brief.trim()}` : "",
        `Notes on the board (positions are the top-left of each card, in image pixels):\n${describeNotes(req)}`,
        req.previous
          ? `Previous design, drawn in the image at x=${req.previous.x}, y=${req.previous.y}, w=${req.previous.w}, h=${req.previous.h}. Its SVG:\n${req.previous.svg}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ];

  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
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
  return parsed;
}
