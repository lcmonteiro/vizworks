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
  - HINT: a speech bubble whose tail points at a spot on the sketch (position = the spot it points at). A hint can instead be about an area: it is then drawn with a dashed rectangle and listed with that rectangle, and it is about everything inside it. Otherwise the hint is about that spot only. It can be an instruction ("make this a circle"), a question ("what colour fits?") or a suggestion. Apply it, and when it asks a question, answer it in "answers" too. When the board already holds a design, a hint comes with the element of that design under its spot (its id and markup): the hint is about that element.
- Hint bubbles are not part of the design: never draw them.
- The board has two layers. The previous design is the persistent layer: your own earlier work, which you keep. Everything else on the board is the changes layer: additions (strokes, text boxes, hints) and removals. Apply the changes to the design; the result becomes the new persistent layer.
- REMOVE: elements of the previous design the person erased (listed with their ids). They must not be in the new design. Remove them and leave everything else as it was, unless a hint asks for more.
- MOVED: parts of the previous design the person moved, scaled or turned with the select tool. This is an intent, not final geometry: the image shows each part faded where it was and solid where the person put it. Read the intent (for example "this goes to the right", "make it bigger", "tilt it"), then integrate it into the design: keep the part's look, but align it with the rest, snap it to sensible spacing, round off the angle and size, and adjust neighbours slightly when needed so the whole still works. Do not leave a faded copy behind: the part exists once, at its new place.
- ADDED: copies the person duplicated of parts of the previous design (they are marked in green dashes in the image). Each is a NEW element to add to the design, at the place it sits in the image, with the look of the part it was copied from. Give it its own meaningful id, keep the original where it is, and integrate the copy with the rest: align it, space it, and adjust it slightly so the pair reads as a deliberate repeat (and rewrite its text only if a hint asks).
- ORDER: the person changed the stacking order of parts of the previous design (brought them to the front or sent them to the back). The image already shows the new order. Keep it in the new design, and fix any overlap that looks accidental.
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
      const where = n.area
        ? `over the area x ${n.area.x}..${n.area.x + n.area.w}, y ${n.area.y}..${n.area.y + n.area.h}`
        : `at (${n.x}, ${n.y})`;
      const head = `#${n.n} [${n.intent.toUpperCase()}] ${where}${type}: ${n.text.trim() || "(empty)"}`;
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

function describeMoves(req: Omit<DesignRequest, "image">): string {
  if (!req.moves?.length) return "";
  return `Parts of the previous design the person moved, scaled or turned (MOVED; positions in image pixels):\n${req.moves
    .map((m) => {
      const how = [
        Math.abs(m.dx) + Math.abs(m.dy) >= 1 ? `moved by (${m.dx}, ${m.dy})` : "",
        m.scaleY !== undefined
          ? `stretched to ${Math.round(m.scale * 100)}% wide and ${Math.round(m.scaleY * 100)}% tall`
          : Math.abs(m.scale - 1) >= 0.01 ? `scaled to ${Math.round(m.scale * 100)}%` : "",
        m.flip ? (m.flip === "horizontal" ? "mirrored left-right" : "mirrored up-down") : "",
        m.turn ? `turned ${m.turn}° clockwise` : "",
      ].filter(Boolean).join(", ");
      const box = (r: { x: number; y: number; w: number; h: number }) => `x ${r.x}..${r.x + r.w}, y ${r.y}..${r.y + r.h}`;
      return `- id="${m.id}" (<${m.tag}>): ${how || "nudged"}; it sat at ${box(m.from)} and now covers ${box(m.to)}. Original: ${m.snippet}`;
    })
    .join("\n")}`;
}

function describeAdditions(req: Omit<DesignRequest, "image">): string {
  if (!req.additions?.length) return "";
  const box = (r: { x: number; y: number; w: number; h: number }) => `x ${r.x}..${r.x + r.w}, y ${r.y}..${r.y + r.h}`;
  return `Copies the person duplicated (ADDED: new elements, positions in image pixels):\n${req.additions
    .map((a) => `- a copy of id="${a.copyOf}" (<${a.tag}>) now covers ${box(a.at)}. Its markup: ${a.snippet}`)
    .join("\n")}`;
}

function describeOrder(req: Omit<DesignRequest, "image">): string {
  if (!req.order?.length) return "";
  const words = { front: "brought to the front", back: "sent to the back", forward: "brought one step forward", backward: "sent one step backward" };
  return `Stacking order changes the person made (ORDER), oldest first:\n${req.order.map((o) => `- ${o.ids.map((i) => `id="${i}"`).join(", ")}: ${words[o.op]}`).join("\n")}`;
}

function describeReplay(req: Omit<DesignRequest, "image">): string {
  const r = req.replay;
  if (!r) return "";
  const changes = r.changes.map((c) => {
    const where = c.parent ? ` inside "${c.parent}"` : "";
    if (c.before === undefined) return `- added id="${c.id}"${where}: ${c.after}`;
    if (c.after === undefined) return `- removed id="${c.id}"${where}: ${c.before}`;
    return `- changed id="${c.id}"${where}\n    from: ${c.before}\n    to: ${c.after}`;
  });
  return [
    "APPLY AN EARLIER COMMIT AGAIN. The person removed an older commit from the log, so the previous design below is without that commit's work. A later commit does not fit it as it was. Do what this commit did, adapted to the design as it is now: keep its intent and look, adjust positions, sizes and ids where needed, and do not bring back anything that only the removed commit had added, unless this commit cannot make sense without it (then add just what it needs). Change nothing else. If nothing of it applies any more, leave the design as it is (empty \"svg\", empty \"patch\") and say so in \"summary\".",
    `What the commit did: ${r.summary || "(no summary)"}`,
    `Its edits, made on the design as it was then:\n${changes.join("\n")}`,
    `Why it does not fit: ${r.misfits.join("; ")}.`,
  ].join("\n\n");
}

export function describeBoard(req: Omit<DesignRequest, "image"> & { image: unknown }): string {
  return [
    `Sketch image size: W=${req.width}, H=${req.height}.`,
    req.profile?.trim() ? `The person's profile (applies to every board; where this board's own instructions differ, the board wins):\n${req.profile.trim()}` : "",
    req.brief.trim() ? `Instructions for this board (standing context and expectations; apply them to every change): ${req.brief.trim()}` : "",
    describeReplay(req),
    describeRemovals(req),
    describeMoves(req),
    describeAdditions(req),
    describeOrder(req),
    req.replay ? "" : `Items on the board (positions in image pixels: top-left of a TEXT box, the pointed spot of a HINT):\n${describeNotes(req)}`,
    req.image || req.replay ? "" : "No image is attached: the previous design's SVG below and the elements the hints point at are the whole picture.",
    req.previous
      ? `Previous design${req.image ? `, drawn in the image at x=${req.previous.x}, y=${req.previous.y}, w=${req.previous.w}, h=${req.previous.h}` : ""}. Its SVG:\n${req.previous.svg}`
      : "",
    req.previous
      ? req.replay
        ? 'Patching is allowed: prefer "patch". The viewBox stays as it is.'
        : req.patchable
        ? 'Patching is allowed: all the new marks lie inside the previous design, which keeps its viewBox. Prefer "patch" for local changes.'
        : 'Patching is NOT allowed this time: the new marks reach outside the previous design. Answer with the whole "svg" (with the new viewBox), leave "patch" empty.'
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Spelled-out output format, for callers that cannot pass a JSON schema. */
export const JSON_FORMAT = `Reply with only one JSON object, no other text. Inside the JSON strings, write SVG attributes with single quotes (<rect x='1'/>) and escape every other double quote and newline, so the JSON stays valid: {"svg": string, "patch": [{"op": "replace"|"remove"|"insert_before"|"insert_after"|"append_to", "id": string, "svg": string}], "summary": string, "answers": [{"n": number, "answer": string}]}`;


/** Asking for a name and a brief for the board, from what is on it. */
export const NAMING_INSTRUCTIONS = `You name and describe whiteboard projects. Given a picture of a board and what is on it (its text, hints, the design's own summary and the log of commits), suggest:
- "name": a short name, 2 to 5 words, plain, no quotes, no trailing period.
- "brief": the standing brief for the board. It is read by the designing agent on every commit, like a system prompt, so write it as a high-level description plus expectations: what the board is for and who it is for, the tone and style to keep, and what a good result must do or avoid. Two to five sentences. Do not list shapes or describe the current drawing element by element, and do not mention commits; say what should stay true as the design evolves.
Use the same language as the board's own text. Keep what the person already wrote when it still fits; improve it rather than replacing it for no reason.`;

export const NAMING_FORMAT = `Reply with only one JSON object, no other text: {"name": string, "brief": string}`;

export function describeForNaming(board: {
  name?: string;
  context: string;
  notes: { text: string; intent: string }[];
  design: { summary: string; svg: string } | null;
  history?: { summary: string }[];
}): string {
  const texts = board.notes.filter((n) => n.text.trim());
  const commits = (board.history ?? []).map((c) => c.summary).filter(Boolean).slice(-8);
  return [
    `Current name: ${board.name?.trim() || "(none)"}`,
    `Current brief: ${board.context.trim() || "(none)"}`,
    texts.length ? `Text and hints on the board:\n${texts.map((n) => `- [${n.intent}] ${n.text.trim()}`).join("\n")}` : "",
    commits.length ? `What the commits did, oldest first:\n${commits.map((c) => `- ${c}`).join("\n")}` : "",
    board.design ? `Latest design summary: ${board.design.summary || "(none)"}\nDesign SVG (may be cut):\n${board.design.svg.slice(0, 6000)}` : "The board has no design yet.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
