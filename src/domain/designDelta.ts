import { applyPatch, normalizeSvg, removeElements } from "./svgTools";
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

/**
 * Commit `k` in its place in time: `base` is the design then without what this
 * commit touched (to be shown faded), `top` is just what it added or changed.
 */
export function timelineAt(history: Edits[], k: number): { base: string | null; top: string } {
  const c = history[k];
  const state = designAt(history, k);
  if (c.rewrite !== undefined) return { base: null, top: state };
  const touched = c.delta.flatMap((o) => (o.op === "remove" ? [] : [o.op === "replace" ? o.id : idOf(o.svg)])).filter(Boolean) as string[];
  return { base: removeElements(state, touched), top: deltaPreview(c) };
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
