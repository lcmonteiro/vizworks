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

function diffChildren(oldParent: Element, newParent: Element, parentId: string, removes: PatchOp[], adds: PatchOp[]) {
  const oldKids = kids(oldParent);
  const newKids = kids(newParent);
  const oldById = new Map(oldKids.filter((k) => k.id).map((k) => [k.id, k]));
  const newIds = new Set(newKids.filter((k) => k.id).map((k) => k.id));

  for (const k of oldKids) if (k.id && !newIds.has(k.id)) removes.push({ op: "remove", id: k.id, svg: "" });

  newKids.forEach((k, i) => {
    const before = k.id ? oldById.get(k.id) : undefined;
    if (before) {
      if (markup(before) === markup(k)) return;
      if (shallow(before) === shallow(k)) return diffChildren(before, k, k.id, removes, adds);
      adds.push({ op: "replace", id: k.id, svg: part(k) });
      return;
    }
    // New element: put it right after the previous sibling that has an id, else at the end of its parent.
    const prev = newKids.slice(0, i).reverse().find((s) => s.id);
    adds.push(
      prev ? { op: "insert_after", id: prev.id, svg: part(k) } : { op: "append_to", id: parentId, svg: part(k) },
    );
  });
}

/**
 * What changed between two designs, as edits by element id: applying them to
 * `before` gives `after`. Null when edits cannot say it (the root changed, or
 * elements without an id differ), so the caller keeps the whole design instead.
 */
export function designDelta(before: string, after: string): PatchOp[] | null {
  try {
    const removes: PatchOp[] = [];
    const adds: PatchOp[] = [];
    const a = parse(before);
    const b = parse(after);
    if (shallow(a) !== shallow(b)) return null;
    diffChildren(a, b, "", removes, adds);
    const ops = [...removes, ...adds];
    return applyPatch(before, ops) === normalizeSvg(after) ? ops : null;
  } catch {
    return null;
  }
}

/** An empty design with the same root as `svg`: what the first commit is a delta from. */
export function emptyLike(svg: string): string {
  return markup(parse(svg).cloneNode(false) as Element);
}

/** The delta from the design before a commit (or from nothing) to the design after it. */
export function commitDelta(before: string | null, after: string): Pick<Commit, "delta" | "rewrite" | "root"> {
  const root = emptyLike(after);
  const delta = designDelta(before ?? root, after);
  return delta ? { delta, root } : { delta: [], rewrite: after, root };
}

type Edits = Pick<Commit, "delta" | "rewrite" | "root">;

/** The design after applying a commit's delta to the one before it. */
export function applyDelta(before: string | null, c: Edits): string {
  return c.rewrite ?? applyPatch(before ?? c.root, c.delta);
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

/** One line per edit, in words: "added circle el-3", "changed path el-1", "removed el-2". */
export function describeDelta(c: Pick<Commit, "delta" | "rewrite">): string[] {
  if (c.rewrite !== undefined) return ["Started a new design"];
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

/**
 * History without commit `k`: its delta is dropped and every later delta is
 * applied again on top of what is left, edit by edit. An edit that no longer
 * fits (it pointed at something the removed commit made) is skipped and counted.
 * `svg` is the design that results, null when nothing is left.
 */
export function removeCommit(history: Commit[], k: number): { history: Commit[]; svg: string | null; skipped: number } {
  const out = history.slice(0, k);
  let state: string | null = k > 0 ? designAt(out, k - 1) : null;
  let skipped = 0;
  for (const c of history.slice(k + 1)) {
    if (c.rewrite !== undefined) {
      out.push(c);
      state = c.rewrite;
      continue;
    }
    let next: string = state ?? c.root;
    for (const op of c.delta) {
      try {
        next = applyPatch(next, [op]);
      } catch {
        // An insertion whose neighbour is gone still lands, at the end of the drawing.
        try {
          if (op.op !== "insert_after" && op.op !== "insert_before") throw new Error("skip");
          next = applyPatch(next, [{ ...op, op: "append_to", id: "" }]);
        } catch {
          skipped++;
        }
      }
    }
    out.push({ ...c, ...commitDelta(state, next) });
    state = next;
  }
  return { history: out, svg: state, skipped };
}
