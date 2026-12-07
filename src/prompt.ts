import type { DesignRequest } from "./types";

/**
 * The instructions and board description the design agent gets. Shared by
 * the Node server (Anthropic SDK) and the Claude-hosted preview (sample).
 */
export const DESIGN_INSTRUCTIONS = `You are the design agent behind Vizworks, a whiteboard where a person sketches rough ideas and leaves notes, and you produce the polished design.

How to read the board:
- The image is a rough freehand sketch. Treat every shape, line and scribble as a suggestion of layout, structure and intent, not as exact geometry. Clean it up: straighten lines, align things, choose sensible proportions, spacing, typography and colour.
- The person may give a general context for the whole board (what it is for, audience, tone). Treat it as the brief for everything.
- Numbered items (#1, #2, ...) sit on the board. There are two kinds:
  - TEXT: a plain text box placed on the drawing (position = its top-left corner). Its words belong in the design at that spot: keep the wording, choose the typography.
  - HINT: a speech bubble whose tail points at a spot on the sketch (position = the spot it points at). The hint is about that spot only. It can be an instruction ("make this a circle"), a question ("what colour fits?") or a suggestion. Apply it, and when it asks a question, answer it in "answers" too.
- Hint bubbles are not part of the design: never draw them.
- When a previous design is given, it is already drawn into the image underneath the sketch, at the region stated. The person is iterating: keep what they did not ask to change, and apply the new sketch marks and notes on top of it. Your new SVG still covers the whole image (viewBox 0 0 W H).

Output:
- "svg": one complete, self-contained SVG document with viewBox="0 0 {W} {H}" (the size of the sketch image), so it lines up with the sketch when overlaid. Use only plain SVG elements (no <script>, no event handlers, no external images or fonts; use font-family="system-ui, sans-serif").
- "summary": two or three sentences on what you made and the main choices you took.
- "answers": one entry for every HINT that asks a question, and for any HINT instruction you could not apply (say why). Reference them by their number n.`;

function describeNotes(req: Omit<DesignRequest, "image">): string {
  if (req.notes.length === 0) return "There are no text items on the board.";
  return req.notes
    .map((n) => `#${n.n} [${n.intent.toUpperCase()}] at (${n.x}, ${n.y}): ${n.text.trim() || "(empty)"}`)
    .join("\n");
}

/** The text that goes with the sketch image. */
export function describeBoard(req: Omit<DesignRequest, "image">): string {
  return [
    `Sketch image size: W=${req.width}, H=${req.height}.`,
    req.brief.trim() ? `General context of this board: ${req.brief.trim()}` : "",
    `Items on the board (positions in image pixels: top-left of a TEXT box, the pointed spot of a HINT):\n${describeNotes(req)}`,
    req.previous
      ? `Previous design, drawn in the image at x=${req.previous.x}, y=${req.previous.y}, w=${req.previous.w}, h=${req.previous.h}. Its SVG:\n${req.previous.svg}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Spelled-out output format, for callers that cannot pass a JSON schema. */
export const JSON_FORMAT = `Reply with only one JSON object, no other text: {"svg": string, "summary": string, "answers": [{"n": number, "answer": string}]}`;
