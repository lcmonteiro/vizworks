import { apply, inDesign, inv, mul, toAttr, type Mat, type Quad, quadOf } from "./transform";
import type { Copy, Design, HintTarget, Move, PatchOp, Rect, Restack } from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/** Elements that get an id, so a hint or an edit can name them. */
const NAMEABLE = new Set(["g", "rect", "circle", "ellipse", "line", "path", "polygon", "polyline", "text", "image", "use"]);
/** Never drawn, but they hold things a design change can touch. */
const STRUCTURAL = new Set(["defs", "style", "title", "desc", "metadata"]);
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

/** Elements whose spaces are part of the picture. */
const TEXTUAL = new Set(["text", "tspan", "textPath", "style", "title", "desc"]);

/** Indentation between elements and comments say nothing: drop them so the same design always reads the same. */
function stripBlank(el: Element) {
  for (const n of [...el.childNodes]) {
    if (n.nodeType === 8 || (n.nodeType === 3 && !n.nodeValue?.trim() && !TEXTUAL.has(el.localName))) n.remove();
    else if (n.nodeType === 1) stripBlank(n as Element);
  }
}

function ensureIds(root: Element) {
  const used = new Set<string>();
  root.querySelectorAll("[id]").forEach((n) => used.add(n.id));
  let counter = 1;
  for (const el of root.querySelectorAll("*")) {
    if (el.id) continue;
    // Definitions and the like get an id too, so that a change inside them can be named.
    if (!STRUCTURAL.has(el.localName) && (!NAMEABLE.has(el.localName) || el.closest(NOT_RENDERED))) continue;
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
  stripBlank(root);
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

/** Where a hit element sits, as fractions (0 to 1) of the whole design. */
export interface DesignHit extends HintTarget {
  box: { fx: number; fy: number; fw: number; fh: number };
}

export interface DesignIndex {
  /** The drawn element under a spot given as fractions of the design, or null. */
  hit(fx: number, fy: number, outside?: boolean): DesignHit | null;
  /** The drawn elements whose boxes lie wholly inside a rectangle given as fractions of the design. */
  within(fx: number, fy: number, fw: number, fh: number): DesignHit[];
  /** One drawn element by id, with its box, or null. */
  describe(id: string): DesignHit | null;
  /** The box of each named element that is drawn, as fractions of the design. */
  boxesOf(ids: string[]): { id: string; fx: number; fy: number; fw: number; fh: number }[];
  /** The box around the named elements, as fractions of the design; null when none of them is drawn. */
  boxOf(ids: string[]): { fx: number; fy: number; fw: number; fh: number } | null;
  /** Removes the off-screen copy of the design. Call it when done. */
  close(): void;
}

const GEOMETRY = new Set(["path", "rect", "circle", "ellipse", "line", "polygon", "polyline"]);
const NEAR = [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, 3], [3, -3], [-3, -3]];

/** Is the point on this element? Shapes are tested on their real outline, not just their box. */
function onElement(node: Element, px: number, py: number): boolean {
  const r = node.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  if (px < r.left - 4 || px > r.right + 4 || py < r.top - 4 || py > r.bottom + 4) return false;
  if (!GEOMETRY.has(node.localName)) return true; // text, images: their box
  const shape = node as unknown as SVGGeometryElement;
  const m = shape.getScreenCTM();
  if (!m) return true;
  const inv = m.inverse();
  // A little slack, so a thin line can be hit by a finger or a brush.
  return NEAR.some(([dx, dy]) => {
    const p = new DOMPoint(px + dx, py + dy).matrixTransform(inv);
    return shape.isPointInFill(p) || shape.isPointInStroke(p);
  });
}

/**
 * Lays the design out off screen once, so many spots can be looked up cheaply
 * (an eraser stroke checks dozens). A hit is the smallest drawn element under
 * the spot, so a dot on a circle names the circle, not the page behind it.
 * Groups are never hit themselves, only what is inside them.
 */
export function openDesign(svg: string): DesignIndex | null {
  let doc: Document;
  try {
    doc = parse(svg);
  } catch {
    return null;
  }
  const vb = doc.documentElement.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (!vb || vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[2] <= 0 || vb[3] <= 0) return null;
  const [, , vw, vh] = vb;

  // Lay the design out at 1:1, so element boxes are in viewBox pixels.
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:0;top:0;width:${vw}px;height:${vh}px;visibility:hidden;pointer-events:none;z-index:-1`;
  const el = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
  el.setAttribute("width", String(vw));
  el.setAttribute("height", String(vh));
  host.appendChild(el);
  document.body.appendChild(host);

  const leaves = () =>
    [...el.querySelectorAll("*")].filter((n) => n.localName !== "g" && NAMEABLE.has(n.localName) && n.id && !n.closest(NOT_RENDERED));
  const hitOf = (node: Element): DesignHit => {
    const r = node.getBoundingClientRect();
    const parent = node.parentElement?.closest("g[id]");
    return {
      id: node.id,
      tag: node.localName,
      parent: parent && parent !== el ? parent.id : undefined,
      snippet: snippet(node),
      box: { fx: r.left / vw, fy: r.top / vh, fw: r.width / vw, fh: r.height / vh },
    };
  };

  return {
    describe(id) {
      const node = el.querySelector(`[id="${CSS.escape(id)}"]`);
      return node && node.localName !== "svg" ? hitOf(node) : null;
    },
    within(fx, fy, fw, fh) {
      return leaves()
        .map(hitOf)
        .filter(
          (h) =>
            h.box.fw * h.box.fh > 0 &&
            h.box.fw * h.box.fh <= 0.85 &&
            h.box.fx >= fx && h.box.fy >= fy && h.box.fx + h.box.fw <= fx + fw && h.box.fy + h.box.fh <= fy + fh,
        );
    },
    boxesOf(ids) {
      return ids.flatMap((id) => {
        const h = el.querySelector(`[id="${CSS.escape(id)}"]`);
        if (!h) return [];
        const r = h.getBoundingClientRect();
        return r.width === 0 && r.height === 0 ? [] : [{ id, fx: r.left / vw, fy: r.top / vh, fw: r.width / vw, fh: r.height / vh }];
      });
    },
    boxOf(ids) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const id of ids) {
        const node = el.querySelector(`[id="${CSS.escape(id)}"]`);
        if (!node) continue;
        const r = node.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top);
        x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
      }
      return x0 === Infinity ? null : { fx: x0 / vw, fy: y0 / vh, fw: (x1 - x0) / vw, fh: (y1 - y0) / vh };
    },
    hit(fx, fy, outside = false) {
      if (!outside && (fx < 0 || fx > 1 || fy < 0 || fy > 1)) return null;
      const px = fx * vw;
      const py = fy * vh;
      let best: { node: Element; area: number } | null = null;
      for (const node of el.querySelectorAll("*")) {
        if (node.localName === "g" || !NAMEABLE.has(node.localName) || !node.id || node.closest(NOT_RENDERED)) continue;
        if (!onElement(node, px, py)) continue;
        const r = node.getBoundingClientRect();
        const area = Math.max(r.width, 1) * Math.max(r.height, 1);
        if (!best || area <= best.area) best = { node, area };
      }
      if (!best) return null;
      const r = best.node.getBoundingClientRect();
      const parent = best.node.parentElement?.closest("g[id]");
      return {
        id: best.node.id,
        tag: best.node.localName,
        parent: parent && parent !== el ? parent.id : undefined,
        snippet: snippet(best.node),
        box: { fx: r.left / vw, fy: r.top / vh, fw: r.width / vw, fh: r.height / vh },
      };
    },
    close: () => host.remove(),
  };
}

/** One-off lookup: the element a hint points at. */
export function hitTarget(svg: string, fx: number, fy: number): HintTarget | null {
  const index = openDesign(svg);
  try {
    const hit = index?.hit(fx, fy);
    return hit ? { id: hit.id, tag: hit.tag, parent: hit.parent, snippet: hit.snippet } : null;
  } finally {
    index?.close();
  }
}

/** Takes the named elements out of a design (the person erased them). */
export function removeElements(svg: string, ids: string[]): string {
  if (ids.length === 0) return svg;
  const doc = parse(svg);
  for (const id of ids) byId(doc.documentElement, id)?.remove();
  return serialize(doc);
}

/** The viewBox size of a design, or null when it has none. */
export function viewBoxSize(svg: string): { vw: number; vh: number } | null {
  try {
    const vb = parse(svg).documentElement.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
    if (!vb || vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[2] <= 0 || vb[3] <= 0) return null;
    return { vw: vb[2], vh: vb[3] };
  } catch {
    return null;
  }
}

/** The box around the named elements, on the board (it follows the design's own placement). */
export function selectionRect(design: Design, ids: string[]): Rect | null {
  const index = ids.length ? openDesign(design.svg) : null;
  try {
    const b = index?.boxOf(ids);
    if (!b) return null;
    const { x, y, w, h } = design.rect;
    return { x: x + b.fx * w, y: y + b.fy * h, w: b.fw * w, h: b.fh * h };
  } finally {
    index?.close();
  }
}

/** The corners of the box around the named elements, on the board. */
export const selectionQuad = (design: Design, ids: string[]): Quad | null => {
  const r = selectionRect(design, ids);
  return r && quadOf(r);
};

/** Of the named elements, those not inside another named element (a transform on the outer one carries them). */
function outermost(root: Element, ids: string[]): Element[] {
  const els = ids.map((id) => byId(root, id)).filter((e): e is Element => !!e);
  return els.filter((e) => !els.some((o) => o !== e && o.contains(e)));
}

/**
 * Moves, scales or turns the named elements: `change` is said in board pixels
 * (the design sits in `rect` on the board). Each element gets a transform of
 * its own, worked out in the space its parent lays it out in.
 */
export function transformElements(svg: string, ids: string[], change: Mat, rect: Rect): string {
  const size = viewBoxSize(svg);
  if (!size || ids.length === 0) return svg;
  const doc = parse(svg);
  const root = doc.documentElement;
  const targets = outermost(root, ids);
  if (targets.length === 0) return svg;

  // Lay the design out at 1:1 to learn the space each parent puts its children in.
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:0;top:0;width:${size.vw}px;height:${size.vh}px;visibility:hidden;pointer-events:none;z-index:-1`;
  const copy = document.importNode(root, true) as unknown as SVGSVGElement;
  copy.setAttribute("width", String(size.vw));
  copy.setAttribute("height", String(size.vh));
  host.appendChild(copy);
  document.body.appendChild(host);
  try {
    const m = inDesign(change, rect, size.vw, size.vh);
    for (const t of targets) {
      const laid = byId(copy, t.id) as unknown as SVGGraphicsElement | null;
      const ctm = laid?.parentElement instanceof SVGGraphicsElement ? laid.parentElement.getScreenCTM() : copy.getScreenCTM();
      if (!ctm) continue;
      const p: Mat = [ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f];
      const local = mul(inv(p), mul(m, p));
      const own = t.getAttribute("transform");
      t.setAttribute("transform", own ? `${toAttr(local)} ${own}` : toAttr(local));
    }
  } finally {
    host.remove();
  }
  return serialize(doc);
}

/** Of the named elements, the ids of those not inside another named element. */
export function outermostIds(svg: string, ids: string[]): string[] {
  try {
    return outermost(parse(svg).documentElement, ids).map((e) => e.id);
  } catch {
    return ids;
  }
}

/** The design as it looks with the person's moves applied (the original stays untouched). */
export function workingSvg(svg: string, moves: Move[] | undefined, rect: Rect): string {
  let out = svg;
  for (const mv of moves ?? []) out = transformElements(out, [mv.id], mv.m, rect);
  return out;
}

const drawn = (el: Element) => el.localName !== "g" && NAMEABLE.has(el.localName) && !el.closest(NOT_RENDERED);

/** The design with the named elements faded: the shadow they leave where they were. */
export function fadeElements(svg: string, ids: string[], opacity = 0.25): string {
  if (ids.length === 0) return svg;
  const doc = parse(svg);
  for (const id of ids) byId(doc.documentElement, id)?.setAttribute("opacity", String(opacity));
  return serialize(doc);
}

/** Only the named elements (and what is inside them) stay; every other drawn part is taken out. */
export function keepElements(svg: string, ids: string[]): string {
  const doc = parse(svg);
  const root = doc.documentElement;
  const keep = ids.map((id) => byId(root, id)).filter((e): e is Element => !!e);
  for (const el of [...root.querySelectorAll("*")]) {
    if (drawn(el) && !keep.some((k) => k === el || k.contains(el))) el.remove();
  }
  return serialize(doc);
}

/**
 * Adds a change (in board pixels) to the moves of the named parts. A part
 * that is inside another named part rides along with it.
 */
export function addChange(design: Design, moves: Move[], ids: string[], change: Mat, working: string): Move[] {
  const top = outermostIds(working, ids);
  const index = openDesign(design.svg);
  try {
    const out = [...moves];
    for (const id of top) {
      const at = out.findIndex((m) => m.id === id);
      if (at >= 0) {
        out[at] = { ...out[at], m: mul(change, out[at].m) };
        continue;
      }
      const h = index?.describe(id);
      if (!h) continue;
      const { x, y, w, h: ht } = design.rect;
      out.push({
        id,
        tag: h.tag,
        snippet: h.snippet,
        box: { x: x + h.box.fx * w, y: y + h.box.fy * ht, w: h.box.fw * w, h: h.box.fh * ht },
        m: change,
      });
    }
    return out;
  } finally {
    index?.close();
  }
}

/** Where a moved part now sits on the board (the box around its old box after the change). */
export function movedBox(mv: Move): Rect {
  const c = quadOf(mv.box).map((p) => apply(mv.m, p));
  const xs = c.map((p) => p[0]);
  const ys = c.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

const FRAME_MARGIN = 16;

/**
 * The canvas the design needs: its own rectangle, grown to hold every moved
 * part (with a little margin) when a transform pushes one past the edge.
 */
export function frameFor(rect: Rect, moves: Move[] | undefined): Rect {
  let out = rect;
  for (const mv of moves ?? []) {
    const b = movedBox(mv);
    if (b.x < out.x || b.y < out.y || b.x + b.w > out.x + out.w || b.y + b.h > out.y + out.h) {
      const x0 = Math.min(out.x, b.x - FRAME_MARGIN), y0 = Math.min(out.y, b.y - FRAME_MARGIN);
      const x1 = Math.max(out.x + out.w, b.x + b.w + FRAME_MARGIN), y1 = Math.max(out.y + out.h, b.y + b.h + FRAME_MARGIN);
      out = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
  }
  return out;
}

/** The same drawing, laid out in a larger frame: the viewBox grows to the frame, nothing else moves. */
export function reframe(svg: string, rect: Rect, frame: Rect): string {
  if (frame === rect) return svg;
  const size = viewBoxSize(svg);
  if (!size) return svg;
  const doc = parse(svg);
  const root = doc.documentElement;
  const [minx, miny] = root.getAttribute("viewBox")!.trim().split(/[\s,]+/).map(Number);
  const kx = size.vw / rect.w, ky = size.vh / rect.h;
  const x = minx + (frame.x - rect.x) * kx, y = miny + (frame.y - rect.y) * ky;
  root.setAttribute("viewBox", `${x} ${y} ${frame.w * kx} ${frame.h * ky}`);
  root.setAttribute("width", String(frame.w * kx));
  root.setAttribute("height", String(frame.h * ky));
  return serialize(doc);
}

/** The box of every named element on its own, on the board. */
export function selectionRects(design: Design, ids: string[]): Rect[] {
  const index = ids.length ? openDesign(design.svg) : null;
  try {
    const { x, y, w, h } = design.rect;
    return (index?.boxesOf(ids) ?? []).map((b) => ({ x: x + b.fx * w, y: y + b.fy * h, w: b.fw * w, h: b.fh * h }));
  } finally {
    index?.close();
  }
}

/** A shape that covers (nearly) the whole canvas: the page behind everything, which "back" must stay in front of. */
function isBackdrop(el: Element, vw: number, vh: number): boolean {
  if (el.localName !== "rect") return false;
  const dim = (name: string, total: number) => {
    const v = el.getAttribute(name)?.trim();
    if (!v) return 0;
    return v.endsWith("%") ? (parseFloat(v) / 100) * total : parseFloat(v);
  };
  return dim("width", vw) >= vw * 0.9 && dim("height", vh) >= vh * 0.9;
}

/**
 * Moves the named elements to the front or the back. It works at every level
 * from the element up to the design's top: the part goes to the end (or the
 * start) of its group, and that group to the end (or the start) of its own
 * parent, and so on, so the change shows even when the part sits alone in a
 * group. At the back, a page-sized background stays behind everything.
 * One step forward or backward moves just within the parent.
 */
export function reorder(svg: string, ids: string[], op: Restack["op"]): string {
  const doc = parse(svg);
  const root = doc.documentElement;
  const size = viewBoxSize(svg) ?? { vw: 1e9, vh: 1e9 };
  let els = ids.map((id) => byId(root, id)).filter((e): e is Element => !!e && e !== root && !!e.parentElement);
  // Work in page order (or the reverse), so the picked parts keep their order among themselves.
  els.sort((x, y) => (x.compareDocumentPosition(y) & 4 ? -1 : 1));
  if (op === "back" || op === "forward") els.reverse();
  const place = (el: Element) => {
    const parent = el.parentElement!;
    if (op === "front") parent.appendChild(el);
    else if (op === "back") {
      // Behind the siblings, but in front of a page-sized background and of what is never drawn (defs, styles).
      let first = parent.firstElementChild;
      while (first && first !== el && (isBackdrop(first, size.vw, size.vh) || !NAMEABLE.has(first.localName))) first = first.nextElementSibling;
      if (first && first !== el) parent.insertBefore(el, first);
    } else if (op === "forward") el.nextElementSibling?.after(el);
    else el.previousElementSibling?.before(el);
  };
  for (const el of els) {
    place(el);
    if (op === "front" || op === "back") for (let up = el.parentElement; up && up !== root; up = up.parentElement) place(up);
  }
  return serialize(doc);
}

/** The design with the pasted copies in it: each is a clone of its source, put right after it (so it stacks just above). */
export function insertCopies(svg: string, copies: Copy[] | undefined): string {
  if (!copies?.length) return svg;
  const doc = parse(svg);
  const root = doc.documentElement;
  for (const c of copies) {
    const src = byId(root, c.srcId);
    if (!src || src === root) continue;
    const clone = src.cloneNode(true) as Element;
    // Inner ids are renamed too, and what points at them (url(#x), href="#x") follows.
    const renames = new Map<string, string>();
    for (const el of [clone, ...clone.querySelectorAll("[id]")]) {
      const old = el.id;
      if (!old) continue;
      const next = el === clone ? c.id : `${c.id}__${old}`;
      renames.set(old, next);
      el.setAttribute("id", next);
    }
    for (const el of [clone, ...clone.querySelectorAll("*")]) {
      for (const at of [...el.attributes]) {
        let v = at.value;
        for (const [old, next] of renames) v = v.replace(new RegExp(`#${old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "g"), `#${next}`);
        if (v !== at.value) el.setAttribute(at.name, v);
      }
    }
    src.after(clone);
  }
  return serialize(doc);
}

/**
 * The design with the person's select edits laid over it, in the layers the
 * board shows and the snapshot draws: `basis` is the design with the pasted
 * copies in it; `base` is the whole design as it would be (parts moved,
 * stacking changed, canvas grown to hold them); `shadow` is the moved parts
 * faded where they were, drawn over it.
 */
export function composeIntent(design: Design, moves: Move[] | undefined, order: Restack[] | undefined, copies?: Copy[]) {
  const copyIds = new Set((copies ?? []).map((c) => c.id));
  // A pasted copy was never anywhere else, so it leaves no shadow.
  const ids = (moves ?? []).map((m) => m.id).filter((id) => !copyIds.has(id));
  const basis = insertCopies(design.svg, copies);
  const ordered = (order ?? []).reduce((s, r) => reorder(s, r.ids, r.op), basis);
  const working = workingSvg(ordered, moves, design.rect);
  const frame = frameFor(design.rect, moves);
  return {
    basis,
    working,
    frame,
    base: reframe(working, design.rect, frame),
    shadow: ids.length ? fadeElements(keepElements(ordered, ids), ids) : null,
  };
}
