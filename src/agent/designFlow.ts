import { applyPatch, normalizeSvg, removeElements } from "../domain/svgTools";
import type { Snapshot } from "../domain/snapshot";
import type { Board, DesignResponse } from "../domain/types";
import type { DesignAgent } from "./DesignAgent";
import { describeProfile } from "../domain/profile";
import { vault } from "../state/vault";

/** The board's two instruction boxes as the one standing brief the prompt reads. */
export function joinInstructions(about: string, style?: string): string {
  return [
    about.trim() && `What the board is about: ${about.trim()}`,
    style?.trim() && `Transformation style (how far to go when changing it, and how loosely to read the sketch): ${style.trim()}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Run one round with the agent: ask, apply the answer to the board's design,
 * and fall back to asking for the whole SVG once if the edits do not fit.
 */
export async function produceDesign(
  agent: DesignAgent,
  board: Board,
  snap: Snapshot,
): Promise<{ svg: string; data: DesignResponse }> {
  const profile = describeProfile(await vault.loadProfile());
  const request = { ...snap.request, brief: joinInstructions(board.context, board.style), profile };
  // Edits apply to the previous design; a whole SVG just gets cleaned up.
  const resolve = (r: DesignResponse) =>
    r.patch.length > 0 && !r.svg && board.design ? applyPatch(board.design.svg, r.patch) : normalizeSvg(r.svg);
  // Whatever the agent returns, what the person erased stays erased.
  const erased = board.removals.map((r) => r.id);
  const finish = (r: DesignResponse) => normalizeSvg(removeElements(resolve(r), erased));
  let data = await agent.design(request, snap.canvas);
  try {
    return { svg: finish(data), data };
  } catch {
    // The edits did not fit the design (or the answer was unusable): ask once for the whole thing.
    data = await agent.design({ ...request, image: snap.fullImage, patchable: false }, snap.canvas);
    return { svg: finish(data), data };
  }
}
