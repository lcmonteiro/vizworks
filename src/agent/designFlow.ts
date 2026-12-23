import type { Misfit } from "../domain/replay";
import { applyPatch, normalizeSvg, removeElements, viewBoxSize } from "../domain/svgTools";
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

/**
 * Ask the agent to do an earlier commit again on a design it no longer fits.
 * No answer to apply means the design stays; edits that do not fit are asked
 * for once more, as a whole SVG.
 */
export async function adaptCommit(agent: DesignAgent, board: Board, { current, replay }: Misfit): Promise<{ svg: string; summary: string }> {
  const size = viewBoxSize(current);
  const width = Math.round(size?.vw ?? board.design?.rect.w ?? 1);
  const height = Math.round(size?.vh ?? board.design?.rect.h ?? 1);
  const request = {
    image: null,
    width,
    height,
    notes: [],
    removals: [],
    brief: joinInstructions(board.context, board.style),
    profile: describeProfile(await vault.loadProfile()),
    previous: { svg: current, x: 0, y: 0, w: width, h: height },
    patchable: true,
    replay,
  };
  // The calls that take a canvas only send it along with an image, and there is none here.
  const canvas = document.createElement("canvas");
  const finish = (r: DesignResponse) => {
    if (!r.svg && r.patch.length === 0) return current;
    return r.svg ? normalizeSvg(r.svg) : applyPatch(current, r.patch);
  };
  let data = await agent.design(request, canvas);
  try {
    return { svg: finish(data), summary: data.summary };
  } catch {
    data = await agent.design({ ...request, patchable: false }, canvas);
    return { svg: finish(data), summary: data.summary };
  }
}
