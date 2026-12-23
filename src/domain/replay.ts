import { applyDelta, commitDelta, emptyLike, withRoot } from "./designDelta";
import { normalizeSvg } from "./svgTools";
import type { Commit, Replay } from "./types";

/**
 * Removing a commit from the middle of the log: the commits after it are applied
 * again, one at a time, on what is left. A commit that still fits goes in as it
 * was; one that does not is handed to `adapt` (the agent), to be worked in.
 */

function parse(svg: string): Element {
  return new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
}

const markup = (el: Element) => new XMLSerializer().serializeToString(el);
const part = (el: Element) => markup(el).replace(/ xmlns(:\w+)?="[^"]*"/g, "");

/** What an element is apart from its named children: its tag, attributes, text and unnamed content. */
function own(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  for (const k of [...copy.children]) if (k.id) k.remove();
  return markup(copy);
}

const elements = (root: Element) => new Map([...root.querySelectorAll("[id]")].map((e) => [e.id, e]));
/** The id of an element's parent; "" for the root. */
const parentId = (el: Element) => (el.parentElement === el.ownerDocument.documentElement ? "" : (el.parentElement?.id ?? ""));
const namedKids = (el: Element) => [...el.children].filter((k) => k.id);
const unnamed = (root: Element) => [...root.children].filter((k) => !k.id).map(markup).join("\n");
const references = (el: Element) => [...markup(el).matchAll(/(?:url\(\s*(?:&quot;|["'])?#|href=["']#)([^"'&)\s]+)/g)].map((m) => m[1]);

/**
 * Makes the change from `before` to `after` in `current`, element by element.
 * `misfits` says what could not be made as it was, because `current` no longer
 * has what the change was built on; `svg` is only good when there are none.
 */
export function replayStep(current: string, before: string, after: string): { svg: string; misfits: string[] } {
  const root = parse(current);
  const doc = root.ownerDocument;
  const b = parse(before);
  const a = parse(after);
  const was = elements(b);
  const now = elements(a);
  const misfits: string[] = [];
  const find = (id: string) => (id === "" ? root : root.querySelector(`[id="${CSS.escape(id)}"]`));

  if (unnamed(b) !== unnamed(a)) misfits.push("it changed content that has no id");

  // Taken out by this step.
  for (const id of was.keys()) if (!now.has(id)) find(id)?.remove();

  // Changed by this step: only when the element is still as the step found it.
  for (const [id, el] of now) {
    const old = was.get(id);
    if (!old) continue;
    if (parentId(old) !== parentId(el)) misfits.push(`${id} was moved into another group`);
    else if (own(old) !== own(el)) {
      const cur = find(id);
      if (!cur) misfits.push(`${id}, which it changed, is not there`);
      else if (own(cur) === own(el)) continue;
      else if (own(cur) !== own(old)) misfits.push(`${id}, which it changed, is different now`);
      else if (namedKids(el).length > 0 && namedKids(cur).length > 0) {
        for (const at of [...cur.attributes]) cur.removeAttribute(at.name);
        for (const at of [...el.attributes]) cur.setAttribute(at.name, at.value);
      } else cur.replaceWith(doc.importNode(el, true));
    }
  }

  // Added by this step (a new group brings its children with it): next to the same neighbour.
  for (const [id, el] of now) {
    const inside = parentId(el);
    if (was.has(id) || (inside !== "" && !was.has(inside))) continue;
    const there = find(id);
    if (there) {
      if (markup(there) !== markup(el)) misfits.push(`there is already another ${id}`);
      continue;
    }
    const parent = find(inside);
    if (!parent) {
      misfits.push(`${inside}, which it added ${id} to, is not there`);
      continue;
    }
    const siblings = namedKids(el.parentElement!);
    const i = siblings.indexOf(el);
    const here = (s: Element) => [...parent.children].find((k) => k.id === s.id);
    const prev = siblings.slice(0, i).reverse().map(here).find(Boolean);
    const next = siblings.slice(i + 1).map(here).find(Boolean);
    const copy = doc.importNode(el, true);
    if (prev) prev.after(copy);
    else if (next) next.before(copy);
    else parent.append(copy);
  }

  // Restacked by this step: the same elements, in their new order.
  for (const [id, el] of [["", a] as const, ...now]) {
    const old = id === "" ? b : was.get(id);
    const cur = find(id);
    if (!old || !cur) continue;
    const inOld = new Set(namedKids(old).map((k) => k.id));
    const order = namedKids(el).map((k) => k.id).filter((k) => inOld.has(k));
    const inNew = new Set(order);
    if (namedKids(old).map((k) => k.id).filter((k) => inNew.has(k)).join() === order.join()) continue;
    const slots = namedKids(cur).filter((k) => inNew.has(k.id));
    const wanted = order.flatMap((k) => slots.find((s) => s.id === k) ?? []);
    const marks = slots.map((s) => {
      const mark = doc.createComment("");
      s.replaceWith(mark);
      return mark;
    });
    marks.forEach((mark, i) => mark.replaceWith(wanted[i]));
  }

  // A reference the step's own result could follow must still lead somewhere.
  const have = elements(root);
  for (const id of new Set(references(root))) if (!have.has(id) && now.has(id)) misfits.push(`${id}, which is referred to, is not there`);

  return { svg: normalizeSvg(markup(root)), misfits };
}

/** What a commit did, for the agent that has to do it again. */
function describeStep(commit: Commit, before: string, after: string, misfits: string[]): Replay {
  const was = elements(parse(before));
  const now = elements(parse(after));
  const changes: Replay["changes"] = [];
  for (const [id, el] of now) {
    const old = was.get(id);
    const inside = parentId(el);
    if (!old) {
      if (inside === "" || was.has(inside)) changes.push({ id, parent: inside, after: part(el) });
    } else if (own(old) !== own(el) || parentId(old) !== inside) changes.push({ id, parent: inside, before: part(old), after: part(el) });
  }
  // Removed ones (a group takes its children with it).
  for (const [id, old] of was) {
    const inside = parentId(old);
    if (!now.has(id) && (inside === "" || now.has(inside))) changes.push({ id, parent: inside, before: part(old) });
  }
  return { summary: commit.summary, changes, misfits };
}

/** One commit that did not fit: `current` is what to build on, already in the frame (size, viewBox) the result must have. */
export interface Misfit {
  /** The commit's number in the log before the removal (from 1). */
  number: number;
  current: string;
  replay: Replay;
}

export type Adapt = (misfit: Misfit) => Promise<{ svg: string; summary: string }>;

/** Where a removal stands, for showing it as it happens. */
export interface ReplayProgress {
  /** The number (from 1) the removed commit had. */
  removed: number;
  /** The new log so far. */
  done: Commit[];
  /** How many commits come after the removed one, all to be applied again. */
  total: number;
  /** The commit being applied again; absent once all are back. */
  working?: Commit;
  /** The working commit no longer fits and is with the agent. */
  adapting: boolean;
}

/**
 * History without commit `k`, its later commits applied again in order. Each
 * commit is rewritten as the step between the designs that result, so the log
 * always adds up to the design on the board. `svg` is that design, null if no
 * commit is left. Throws, leaving `history` as it was, when `adapt` does.
 */
export async function removeCommit(history: Commit[], k: number, adapt: Adapt, onProgress?: (progress: ReplayProgress) => void | Promise<void>): Promise<{ history: Commit[]; svg: string | null }> {
  const out = history.slice(0, k);
  let before: string | null = null;
  for (let i = 0; i <= k; i++) before = applyDelta(before, history[i]);
  let state: string | null = null;
  for (const c of out) state = applyDelta(state, c);

  for (let i = k + 1; i < history.length; i++) {
    const later = history[i];
    const after = applyDelta(before, later);
    const progress = { removed: k + 1, total: history.length - k - 1, done: [...out], working: later };
    await onProgress?.({ ...progress, adapting: false });
    let next: Commit;
    if (later.fresh) {
      // A "new design" never built on what came before: it stays as it is.
      next = later;
      state = after;
    } else {
      const frame = emptyLike(after);
      const current: string = withRoot(state ?? frame, frame);
      const step = replayStep(current, before!, after);
      let svg = step.svg;
      let adapted: Partial<Commit> = {};
      if (step.misfits.length > 0) {
        await onProgress?.({ ...progress, adapting: true });
        const r = await adapt({ number: i + 1, current, replay: describeStep(later, before!, after, step.misfits) });
        svg = withRoot(r.svg, frame);
        adapted = { summary: r.summary || later.summary, adapted: true };
      }
      next = { ...later, ...adapted, ...commitDelta(state, svg) };
      state = svg;
    }
    out.push(next);
    before = after;
  }
  if (k + 1 < history.length) await onProgress?.({ removed: k + 1, total: history.length - k - 1, done: [...out], adapting: false });
  return { history: out, svg: state };
}
