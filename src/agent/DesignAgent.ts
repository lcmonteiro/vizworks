import type { Refinement } from "../domain/refine";
import type { DesignRequest, DesignResponse } from "../domain/types";

/** Anything that can turn a sketch request into a design. */
export interface DesignAgent {
  design(req: DesignRequest, sketch: HTMLCanvasElement): Promise<DesignResponse>;
  /** Suggests a name and a brief for a board, from the text built by `describeForNaming` and, when there is one, a picture of the board as it stands. */
  describe(text: string, sketch?: HTMLCanvasElement | null): Promise<{ name: string; brief: string }>;
  /** One step of refining a text of the board, from the text built by `describeForRefine` and, when there is one, a picture of the board. */
  refine(text: string, sketch?: HTMLCanvasElement | null): Promise<Refinement>;
}
