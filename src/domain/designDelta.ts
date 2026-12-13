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
function withRoot(svg: string, root: string): string {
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

/**
 * Commit `k` in its place in time, as one picture: the design as it stood right
 * after it, with everything this commit did not add or change drawn faded.
 * Fading happens in place, so the stacking order stays what the design says.
 */
export function timelineAt(history: Edits[], k: number): string {
  const c = history[k];
  const state = designAt(history, k);
  if (c.rewrite !== undefined) return state;
  const touched = new Set(
    c.delta.flatMap((o) => (o.op === "remove" ? [] : [o.op === "replace" ? o.id : idOf(o.svg)])).filter(Boolean) as string[],
  );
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

/** A picture of only what a commit added or changed, drawn in the design's own frame. */
export function deltaPreview(c: Edits): string {
  if (c.rewrite !== undefined) return c.rewrite;
  const root = c.root.replace(/\/>$/, ">").replace(/<\/svg>$/, "");
  return `${root}${c.delta.filter((o) => o.op !== "remove").map((o) => o.svg).join("")}</svg>`;
}

/** Where a commit's own marks sit, as a viewBox "x y w h" with some air around it; null if it cannot be measured. */
export function deltaViewBox(c: Edits): string | null {
  if (c.rewrite !== undefined || typeof document === "undefined") return null;
  const root = parse(c.root);
  const vb = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (!vb || vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[2] <= 0 || vb[3] <= 0) return null;
  const [vx, vy, vw, vh] = vb;
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none";
  host.innerHTML = deltaPreview(c).replace(/^<svg/, `<svg width="${vw}" height="${vh}"`);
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
export function deltaThumb(c: Edits): string {
  const svg = deltaPreview(c);
  const box = deltaViewBox(c);
  if (!box) return svg;
  return svg.replace(/^<svg([^>]*)>/, (_m, attrs: string) =>
    `<svg${attrs.replace(/\s(viewBox|width|height)="[^"]*"/g, "")} viewBox="${box}">`);
}

const byId = (root: Element, id: string) => root.querySelector(`[id="${CSS.escape(id)}"]`);

/** What an element is, for telling whether it changed: its own markup, children aside when it has some. */
const identity = (el: Element) => (el.children.length > 0 ? shallow(el) : markup(el));

/**
 * Takes the work of one commit back out of a design. The commit is the step
 * from `before` to `after`; this finds what it added, changed and removed (by
 * element id) and undoes just that in `design`, wherever those elements sit
 * now. Returns the new design and how many changes could not be undone
 * because something later changed the same element.
 */
function undoStep(design: string, before: string, after: string): { svg: string; conflicts: number } {
  const doc = parse(design).ownerDocument;
  const root = doc.documentElement;
  const b = parse(before);
  const a = parse(after);
  const ids = (r: Element) => new Map([...r.querySelectorAll("[id]")].map((e) => [e.id, e]));
  const was = ids(b);
  const now = ids(a);
  let conflicts = 0;

  // Added by the commit: take it out.
  for (const id of now.keys()) if (!was.has(id)) byId(root, id)?.remove();

  // Changed by the commit: put the earlier version back, unless something later changed it again.
  for (const [id, el] of now) {
    const old = was.get(id);
    if (!old || identity(old) === identity(el)) continue;
    const cur = byId(root, id);
    if (!cur) continue;
    if (identity(cur) !== identity(el)) {
      conflicts++;
      continue;
    }
    if (old.children.length > 0 && cur.children.length > 0) {
      for (const at of [...cur.attributes]) cur.removeAttribute(at.name);
      for (const at of [...old.attributes]) cur.setAttribute(at.name, at.value);
    } else {
      cur.replaceWith(doc.importNode(old, true));
    }
  }

  // Removed by the commit: bring it back next to where it was.
  for (const [id, old] of was) {
    if (now.has(id) || byId(root, id)) continue;
    const parentId = old.parentElement?.id ?? "";
    const parent = old.parentElement === b || parentId === "" ? root : byId(root, parentId);
    if (!parent) continue;
    const copy = doc.importNode(old, true);
    const prev = [...(old.parentElement?.children ?? [])].slice(0, [...(old.parentElement?.children ?? [])].indexOf(old)).reverse().find((e) => e.id && byId(root, e.id));
    if (prev) byId(root, prev.id)!.after(copy);
    else parent.append(copy);
  }
  return { svg: normalizeSvg(markup(root)), conflicts };
}

/**
 * History without commit `k`. Every later design has that commit's changes
 * taken out of it, and each later commit is rewritten as the step between the
 * designs that result, so the commits always add up to the design on the board.
 * `skipped` counts changes that could not be undone because a later commit
 * changed the same element. `svg` is the resulting design, null if none is left.
 */
export function removeCommit(history: Commit[], k: number): { history: Commit[]; svg: string | null; skipped: number } {
  const rootOfAfter = (svg: string) => emptyLike(svg);
  const afterK = designAt(history, k);
  const beforeK = k > 0 ? designAt(history, k - 1) : rootOfAfter(afterK);
  const out = history.slice(0, k);
  let prev: string | null = k > 0 ? beforeK : null;
  let skipped = 0;
  for (let i = k + 1; i < history.length; i++) {
    const later = history[i];
    const { svg, conflicts } = undoStep(designAt(history, i), beforeK, afterK);
    skipped += conflicts;
    // A later "new design" stays one: it never built on what came before.
    out.push(later.rewrite !== undefined ? { ...later, rewrite: svg, root: emptyLike(svg) } : { ...later, ...commitDelta(prev, svg) });
    prev = svg;
  }
  return { history: out, svg: out.length > 0 ? designAt(out, out.length - 1) : null, skipped };
}
