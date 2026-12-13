import type { DesignRequest, DesignResponse } from "../domain/types";

/** Anything that can turn a sketch request into a design. */
export interface DesignAgent {
  design(req: DesignRequest, sketch: HTMLCanvasElement): Promise<DesignResponse>;
  /** Suggests a name and a brief for a board, from the text built by `describeForNaming`. */
  describe(text: string): Promise<{ name: string; brief: string }>;
}
