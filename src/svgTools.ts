import type { HintTarget, PatchOp } from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/** Elements that get an id, so a hint or an edit can name them. */
const NAMEABLE = new Set(["g", "rect", "circle", "ellipse", "line", "path", "polygon", "polyline", "text", "image", "use"]);
/** Elements that are never drawn directly (definitions, masks, gradients). */
const NOT_RENDERED = "defs, clipPath, mask, pattern, symbol, marker, linearGradient, radialGradient, filter";
const UNSAFE = "script, foreignObject, iframe, object, embed";

function parse(svg: string): Document {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (doc.querySelector("parsererror") || doc.documentElement.localName !== "svg") {
    throw new Error("The design is not valid SVG.");
  }
  return doc;
}

/** The agent's SVG is shown and inspected in the page: drop anything that could run code. */
function sanitize(root: Element) {
  root.querySelectorAll(UNSAFE).forEach((n) => n.remove());
  for (const el of [root, ...root.querySelectorAll("*")]) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      if (name.startsWith("on")) el.removeAttribute(attr.name);
      else if ((name === "href" || name === "xlink:href") && !(value.startsWith("#") || value.startsWith("data:image/"))) {
        el.removeAttribute(attr.name);
      }
    }
  }
}

function ensureIds(root: Element) {
  const used = new Set<string>();
  root.querySelectorAll("[id]").forEach((n) => used.add(n.id));
  let counter = 1;
  for (const el of root.querySelectorAll("*")) {
    if (!NAMEABLE.has(el.localName) || el.id || el.closest(NOT_RENDERED)) continue;
    while (used.has(`el-${counter}`)) counter++;
    el.setAttribute("id", `el-${counter}`);
    used.add(`el-${counter}`);
  }
}

function serialize(doc: Document): string {
  return new XMLSerializer().serializeToString(doc.documentElement);
}

/** Makes the agent's SVG safe and gives every drawable element an id. */
export function normalizeSvg(svg: string): string {
  const doc = parse(svg);
  const root = doc.documentElement;
  sanitize(root);
  if (!root.getAttribute("xmlns")) root.setAttribute("xmlns", SVG_NS);
  ensureIds(root);
  return serialize(doc);
}

function byId(root: Element, id: string): Element | null {
  return root.querySelector(`[id="${CSS.escape(id)}"]`);
}

function fragment(doc: Document, markup: string): Node[] {
  const wrapped = new DOMParser().parseFromString(
    `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}">${markup}</svg>`,
    "image/svg+xml",
  );
  if (wrapped.querySelector("parsererror")) throw new Error("An edit contained invalid SVG.");
  const nodes = [...wrapped.documentElement.children].map((c) => doc.importNode(c, true));
  if (nodes.length === 0) throw new Error("An edit contained no SVG element.");
  return nodes;
}

/** Applies the agent's edits to the previous design. Throws if one cannot be applied. */
export function applyPatch(svg: string, ops: PatchOp[]): string {
  const doc = parse(svg);
  const root = doc.documentElement;
  for (const op of ops) {
    const target = op.id === "" && op.op === "append_to" ? root : byId(root, op.id);
    if (!target) throw new Error(`An edit pointed at an element that is not there (${op.id || "no id"}).`);
    if (op.op === "remove") {
      if (target === root) throw new Error("An edit tried to remove the whole design.");
      target.remove();
      continue;
    }
    const nodes = fragment(doc, op.svg);
    if (op.op === "replace") {
      if (target === root) throw new Error("An edit tried to replace the whole design.");
      target.replaceWith(...nodes);
    } else if (op.op === "insert_before") target.before(...nodes);
    else if (op.op === "insert_after") target.after(...nodes);
    else target.append(...nodes);
  }
  return normalizeSvg(serialize(doc));
}

const SNIPPET_MAX = 600;

function snippet(node: Element): string {
  const text = new XMLSerializer().serializeToString(node).replace(/ xmlns(:\w+)?="[^"]*"/g, "");
  return text.length > SNIPPET_MAX ? `${text.slice(0, SNIPPET_MAX)}…` : text;
}

/**
 * Finds the drawn element under a spot of the design, given as fractions
 * (0 to 1) of the design's width and height: the smallest element whose box
 * holds the point, so a dot on a circle names the circle, not the page behind
 * it. Returns null when the spot is outside the design.
 */
export function hitTarget(svg: string, fx: number, fy: number): HintTarget | null {
  if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
  let doc: Document;
  try {
    doc = parse(svg);
  } catch {
    return null;
  }
  const vb = doc.documentElement.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (!vb || vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[2] <= 0 || vb[3] <= 0) return null;
  const [, , vw, vh] = vb;

  // Lay the design out off screen at 1:1 so element boxes are in viewBox pixels.
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:0;top:0;width:${vw}px;height:${vh}px;visibility:hidden;pointer-events:none;z-index:-1`;
  const el = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
  el.setAttribute("width", String(vw));
  el.setAttribute("height", String(vh));
  host.appendChild(el);
  document.body.appendChild(host);
  try {
    const px = fx * vw;
    const py = fy * vh;
    const slop = 3;
    let best: { node: Element; area: number } | null = null;
    for (const node of el.querySelectorAll("*")) {
      if (!NAMEABLE.has(node.localName) || !node.id || node.closest(NOT_RENDERED)) continue;
      const r = node.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (px < r.left - slop || px > r.right + slop || py < r.top - slop || py > r.bottom + slop) continue;
      const area = Math.max(r.width, 1) * Math.max(r.height, 1);
      if (!best || area <= best.area) best = { node, area };
    }
    if (!best) return null;
    const parent = best.node.parentElement?.closest("g[id]");
    return {
      id: best.node.id,
      tag: best.node.localName,
      parent: parent && parent !== el ? parent.id : undefined,
      snippet: snippet(best.node),
    };
  } finally {
    host.remove();
  }
}
