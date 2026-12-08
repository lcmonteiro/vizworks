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
  - TEXT: a plain text box placed on the drawing (position = its top-left corner). Its words belong in the design at that spot: keep the wording and honour the typography given for it (typeface family, bold, italic, relative size) unless a hint says otherwise.
  - HINT: a speech bubble whose tail points at a spot on the sketch (position = the spot it points at). The hint is about that spot only. It can be an instruction ("make this a circle"), a question ("what colour fits?") or a suggestion. Apply it, and when it asks a question, answer it in "answers" too. When the board already holds a design, a hint comes with the element of that design under its spot (its id and markup): the hint is about that element.
- Hint bubbles are not part of the design: never draw them.
- The board has two layers. The previous design is the persistent layer: your own earlier work, which you keep. Everything else on the board is the changes layer: additions (strokes, text boxes, hints) and removals. Apply the changes to the design; the result becomes the new persistent layer.
- REMOVE: elements of the previous design the person erased (listed with their ids). They must not be in the new design. Remove them and leave everything else as it was, unless a hint asks for more.
- When a previous design is given, it is already drawn into the image underneath the sketch, at the region stated. The person is iterating: keep what they did not ask to change, and apply the new sketch marks and notes on top of it. Your new SVG still covers the whole image (viewBox 0 0 W H).

Output (always one JSON object):
- Give every distinct visual element of the design an id (short, meaningful, kebab-case such as "hero-title" or "logo-circle"), and group related shapes in a <g id="...">. Later rounds refer to elements by these ids.
- "svg": a complete, self-contained SVG document with viewBox="0 0 {W} {H}" (the size of the sketch image), so it lines up with the sketch when overlaid. Use only plain SVG elements (no <script>, no event handlers, no external images or fonts; use font-family="system-ui, sans-serif").
- "patch": edits to the previous design, used instead of "svg". Each edit is {"op", "id", "svg"}: "replace" swaps the element with that id for the new markup in "svg"; "remove" deletes it; "insert_before" and "insert_after" add the markup next to it; "append_to" adds the markup inside it (id "" means the root). "svg" in an edit is one or more complete elements with ids, never a whole document, and is empty for "remove".
- The board has two layers. The previous design is the persistent layer: your own earlier work, which you keep. Everything else on the board is the changes layer: additions (strokes, text boxes, hints) and removals. Apply the changes to the design; the result becomes the new persistent layer.
- REMOVE: elements of the previous design the person erased (listed with their ids). They must not be in the new design. Remove them and leave everything else as it was, unless a hint asks for more.
- When a previous design is given and the request says patching is allowed, prefer a patch whenever the changes are local (hints about specific elements, a few new strokes or text boxes): put the edits in "patch" and leave "svg" empty (""). Answer with the whole "svg" and an empty "patch" ([]) when the layout changes broadly, when there is no previous design, or when patching is not allowed. Never fill both.
- "summary": one or two sentences on what you made or changed and the main choices you took.
- "answers": one entry for every HINT that asks a question, and for any HINT instruction you could not apply (say why). Reference them by their number n.`;

function describeNotes(req: Omit<DesignRequest, "image">): string {
  if (req.notes.length === 0) return "There are no text items on the board.";
  return req.notes
    .map((n) => {
      const type = n.typography ? ` (typography: ${n.typography})` : "";
      const head = `#${n.n} [${n.intent.toUpperCase()}] at (${n.x}, ${n.y})${type}: ${n.text.trim() || "(empty)"}`;
      if (!n.target) return head;
      const group = n.target.parent ? `, inside group "${n.target.parent}"` : "";
      return `${head}\n    points at element id="${n.target.id}" (<${n.target.tag}>${group}): ${n.target.snippet}`;
    })
    .join("\n");
}

/** The text that goes with the sketch image. */
function describeRemovals(req: Omit<DesignRequest, "image">): string {
  if (!req.removals?.length) return "";
  return `Elements the person erased from the previous design (REMOVE them):\n${req.removals
    .map((r) => `- id="${r.id}" (<${r.tag}>): ${r.snippet}`)
    .join("\n")}`;
}

export function describeBoard(req: Omit<DesignRequest, "image"> & { image: unknown }): string {
  return [
    `Sketch image size: W=${req.width}, H=${req.height}.`,
    req.brief.trim() ? `General context of this board: ${req.brief.trim()}` : "",
    describeRemovals(req),
    `Items on the board (positions in image pixels: top-left of a TEXT box, the pointed spot of a HINT):\n${describeNotes(req)}`,
    req.image ? "" : "No image is attached: the previous design's SVG below and the elements the hints point at are the whole picture.",
    req.previous
      ? `Previous design${req.image ? `, drawn in the image at x=${req.previous.x}, y=${req.previous.y}, w=${req.previous.w}, h=${req.previous.h}` : ""}. Its SVG:\n${req.previous.svg}`
      : "",
    req.previous
      ? req.patchable
        ? 'Patching is allowed: all the new marks lie inside the previous design, which keeps its viewBox. Prefer "patch" for local changes.'
        : 'Patching is NOT allowed this time: the new marks reach outside the previous design. Answer with the whole "svg" (with the new viewBox), leave "patch" empty.'
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Spelled-out output format, for callers that cannot pass a JSON schema. */
export const JSON_FORMAT = `Reply with only one JSON object, no other text: {"svg": string, "patch": [{"op": "replace"|"remove"|"insert_before"|"insert_after"|"append_to", "id": string, "svg": string}], "summary": string, "answers": [{"n": number, "answer": string}]}`;
