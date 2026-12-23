import { applyPatch, normalizeSvg } from "./svgTools";
import type { Commit, PatchOp } from "./types";

function parse(svg: string): Element {
  return new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
}

const markup = (el: Element) => new XMLSerializer().serializeToString(el);
/** An element's markup as edits carry it: the namespaces come from the design it lands in. */
const part = (el: Element) => markup(el).replace(/ xmlns(:\w+)?="[^"]*"/g, "");

/** The element without its children: its tag and attributes. */
function shallow(el: Element): string {
  const copy = el.cloneNode(false) as Element;
  return markup(copy);
}

const kids = (el: Element) => [...el.children];

/** Elements without an id cannot be named by an edit, so they have to be the same on both sides. */
const anonymous = (el: Element) => kids(el).filter((k) => !k.id).map(markup).join("\n");

/** Collects the edits that turn the children of `oldParent` into those of `newParent`; false when edits cannot say it. */
function diffChildren(oldParent: Element, newParent: Element, parentId: string, removes: PatchOp[], adds: PatchOp[]): boolean {
  if (anonymous(oldParent) !== anonymous(newParent)) return false;
  const oldKids = kids(oldParent);
  const newKids = kids(newParent);
  const oldById = new Map(oldKids.filter((k) => k.id).map((k) => [k.id, k]));
  const newIds = new Set(newKids.filter((k) => k.id).map((k) => k.id));

  for (const k of oldKids) if (k.id && !newIds.has(k.id)) removes.push({ op: "remove", id: k.id, svg: "" });

  newKids.forEach((k, i) => {
    if (!k.id) return;
    const before = oldById.get(k.id);
    if (before) {
      if (markup(before) === markup(k)) return;
      if (shallow(before) === shallow(k)) {
        const r = removes.length;
        const a = adds.length;
        if (diffChildren(before, k, k.id, removes, adds)) return;
        // Something inside cannot be named: say it as a change of the whole element.
        removes.length = r;
        adds.length = a;
      }
      adds.push({ op: "replace", id: k.id, svg: part(k) });
      return;
    }
    // New element: put it right after the previous sibling that has an id, else at the end of its parent.
    const prev = newKids.slice(0, i).reverse().find((s) => s.id);
    adds.push(
      prev ? { op: "insert_after", id: prev.id, svg: part(k) } : { op: "append_to", id: parentId, svg: part(k) },
    );
  });
  return true;
}

/** `svg` with the root element of `root` (its size, viewBox and so on). */
export function withRoot(svg: string, root: string): string {
  const doc = parse(svg).ownerDocument;
  const el = doc.documentElement;
  const want = parse(root);
  const keep = (n: string) => !n.startsWith("xmlns");
  for (const at of [...el.attributes]) if (keep(at.name)) el.removeAttribute(at.name);
  for (const at of [...want.attributes]) if (keep(at.name)) el.setAttribute(at.name, at.value);
  return markup(el);
}

/**
 * What changed between two designs, as edits by element id: applying them to
 * `before` (and giving it the root of `after`) gives `after`. When edits cannot
 * say it, `why` says so and the caller keeps the whole design instead.
 */
export function designDelta(before: string, after: string): { ops: PatchOp[] } | { why: string } {
  try {
    const A = normalizeSvg(before);
    const B = normalizeSvg(after);
    const removes: PatchOp[] = [];
    const adds: PatchOp[] = [];
    if (!diffChildren(parse(A), parse(B), "", removes, adds)) return { why: "elements without an id changed (such as defs)" };
    const ops = [...removes, ...adds];
    return withRoot(applyPatch(A, ops), emptyLike(B)) === B ? { ops } : { why: "the edits did not rebuild the design exactly" };
  } catch {
    return { why: "the design could not be compared" };
  }
}

/** An empty design with the same root as `svg`: what the first commit is a delta from. */
export function emptyLike(svg: string): string {
  return markup(parse(svg).cloneNode(false) as Element);
}

/** The delta from the design before a commit (or from nothing) to the design after it. */
export function commitDelta(before: string | null, after: string): Pick<Commit, "delta" | "rewrite" | "root" | "why"> {
  const clean = normalizeSvg(after);
  const root = emptyLike(clean);
  const r = designDelta(before ?? root, clean);
  return "ops" in r
    ? { delta: r.ops, rewrite: undefined, why: undefined, root }
    : { delta: [], rewrite: clean, why: r.why, root };
}

type Edits = Pick<Commit, "delta" | "rewrite" | "root"> & { why?: string; fresh?: boolean };

/** The design after applying a commit's delta to the one before it. */
export function applyDelta(before: string | null, c: Edits): string {
  return c.rewrite ?? withRoot(applyPatch(before ?? c.root, c.delta), c.root);
}

/** The design as it stood after commit `k`, built by adding up the deltas. */
export function designAt(history: Edits[], k: number): string {
  let svg: string | null = null;
  for (let i = 0; i <= k; i++) svg = applyDelta(svg, history[i]);
  return svg!;
}

const idOf = (svg: string) => svg.match(/\sid="([^"]*)"/)?.[1];

const NOT_DRAWN = "defs, clipPath, mask, pattern, symbol, marker, linearGradient, radialGradient, filter, style, title, desc, metadata";
const FADE = 0.35;

/** The ids of the elements a commit added or changed. */
const touchedBy = (c: Edits) =>
  new Set(c.delta.flatMap((o) => (o.op === "remove" ? [] : [o.op === "replace" ? o.id : idOf(o.svg)])).filter(Boolean) as string[]);

/**
 * Commit `k` in its place in time, as one picture: the design as it stood right
 * after it, with everything this commit did not add or change drawn faded.
 * Fading happens in place, so the stacking order stays what the design says.
 */
export function timelineAt(history: Edits[], k: number): string {
  const c = history[k];
  const state = designAt(history, k);
  if (c.rewrite !== undefined) return state;
  const touched = touchedBy(c);
  const doc = parse(state).ownerDocument;
  const faded = new Set<Element>();
  for (const el of doc.documentElement.querySelectorAll("*")) {
    if (el.localName === "g" || el.closest(NOT_DRAWN)) continue;
    let skip = false;
    for (let a: Element | null = el; a && !skip; a = a.parentElement) skip = (a.id !== "" && touched.has(a.id)) || faded.has(a);
    if (skip) continue;
    const own = Number(el.getAttribute("opacity") ?? 1);
    el.setAttribute("opacity", String((Number.isFinite(own) ? own : 1) * FADE));
    faded.add(el);
  }
  return markup(doc.documentElement);
}

/**
 * Whole-design commits saved by earlier versions (or that edits can now say):
 * turn them into deltas where possible, so the log reads as what changed.
 */
export function tidyHistory(history: Commit[]): Commit[] {
  const out: Commit[] = [];
  let state: string | null = null;
  for (const c of history) {
    let next = c;
    if (c.rewrite !== undefined && !c.fresh) {
      const r = commitDelta(state, c.rewrite);
      if (r.rewrite === undefined) next = { ...c, ...r };
    }
    out.push(next);
    try {
      state = applyDelta(state, next);
    } catch {
      return history;
    }
  }
  return out;
}

/** One line per edit, in words: "added circle el-3", "changed path el-1", "removed el-2". */
export function describeDelta(c: Pick<Commit, "delta" | "rewrite" | "why" | "fresh">): string[] {
  if (c.rewrite !== undefined) return [c.fresh ? "Started a new design" : `Saved the whole design${c.why ? `: ${c.why}` : ""}`];
  const tag = (svg: string) => svg.match(/^<\s*([\w:-]+)/)?.[1] ?? "element";
  const id = (svg: string) => svg.match(/\sid="([^"]*)"/)?.[1] ?? "";
  return c.delta.map((o) =>
    o.op === "remove"
      ? `removed ${o.id}`
      : o.op === "replace"
        ? `changed ${tag(o.svg)} ${o.id}`
        : `added ${tag(o.svg)} ${id(o.svg)}`.trim(),
  );
}

const REMOVED = "#e5484d";

/** Draws an element as something taken away: a red dashed outline, red struck-through text. */
function markRemoved(el: Element) {
  for (const n of [el, ...el.querySelectorAll("*")]) {
    const paint = n.closest("text")
      ? `fill:${REMOVED}!important;stroke:none!important;text-decoration:line-through`
      : `fill:${REMOVED}!important;fill-opacity:0.12!important;stroke:${REMOVED}!important;stroke-width:2px!important;stroke-dasharray:6 4!important;vector-effect:non-scaling-stroke`;
    n.setAttribute("style", `${n.getAttribute("style") ?? ""};${paint}`);
  }
}

/** Puts what commit `k` removed back into `root`, marked, about where it used to be; returns their ids. */
function addRemoved(root: Element, history: Edits[], k: number): string[] {
  const ids = history[k].delta.filter((o) => o.op === "remove").map((o) => o.id);
  if (ids.length === 0 || k === 0) return [];
  const before = parse(designAt(history, k - 1));
  const find = (from: Element, id: string) => from.querySelector(`[id="${CSS.escape(id)}"]`);
  return ids.filter((id) => {
    const old = find(before, id);
    if (!old || find(root, id) || old.matches(NOT_DRAWN)) return false;
    const parent = (old.parentElement?.id && find(root, old.parentElement.id)) || root;
    const ghost = root.ownerDocument.importNode(old, true);
    markRemoved(ghost);
    const next = old.nextElementSibling?.id ? find(root, old.nextElementSibling.id) : null;
    parent.insertBefore(ghost, next?.parentElement === parent ? next : null);
    return true;
  });
}

/**
 * A picture of only what commit `k` added, changed or removed (removed parts in
 * red dashes). It is cut out of the design as it then stood, so it keeps what those marks are drawn with:
 * arrowheads and gradients, styles, and the attributes of the groups around them.
 */
export function deltaPreview(history: Edits[], k: number): string {
  const c = history[k];
  if (c.rewrite !== undefined) return c.rewrite;
  const touched = touchedBy(c);
  const root = parse(designAt(history, k));
  for (const id of addRemoved(root, history, k)) touched.add(id);
  const prune = (el: Element): boolean => {
    if (el.id !== "" && touched.has(el.id)) return true;
    if (el.matches(NOT_DRAWN)) return true;
    // Every child is visited, so no `some` that would stop at the first one kept.
    const kept = kids(el).filter((child) => prune(child) || (child.remove(), false));
    return kept.some((child) => !child.matches(NOT_DRAWN));
  };
  for (const child of kids(root)) if (!prune(child)) child.remove();
  return markup(root);
}

/** Where a commit's own marks sit, as a viewBox "x y w h" with some air around it; null if it cannot be measured. */
function deltaViewBox(c: Edits, preview: string): string | null {
  if (c.rewrite !== undefined || typeof document === "undefined") return null;
  const root = parse(c.root);
  const vb = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (!vb || vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[2] <= 0 || vb[3] <= 0) return null;
  const [vx, vy, vw, vh] = vb;
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none";
  host.innerHTML = preview.replace(/^<svg/, `<svg width="${vw}" height="${vh}"`);
  document.body.appendChild(host);
  try {
    const svg = host.firstElementChild as SVGSVGElement;
    const frame = svg.getBoundingClientRect();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const el of svg.children) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      x0 = Math.min(x0, r.left - frame.left); y0 = Math.min(y0, r.top - frame.top);
      x1 = Math.max(x1, r.right - frame.left); y1 = Math.max(y1, r.bottom - frame.top);
    }
    if (!Number.isFinite(x0)) return null;
    const pad = Math.max(8, 0.08 * Math.max(x1 - x0, y1 - y0));
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
    x1 = Math.min(vw, x1 + pad); y1 = Math.min(vh, y1 + pad);
    return `${vx + x0} ${vy + y0} ${Math.max(1, x1 - x0)} ${Math.max(1, y1 - y0)}`;
  } finally {
    host.remove();
  }
}

/** The commit's own marks, zoomed in on where they are. */
export function deltaThumb(history: Edits[], k: number): string {
  const svg = deltaPreview(history, k);
  const box = deltaViewBox(history[k], svg);
  if (!box) return svg;
  return svg.replace(/^<svg([^>]*)>/, (_m, attrs: string) =>
    `<svg${attrs.replace(/\s(viewBox|width|height)="[^"]*"/g, "")} viewBox="${box}">`);
}
