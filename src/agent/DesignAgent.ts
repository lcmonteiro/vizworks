import type { DesignRequest, DesignResponse } from "../domain/types";

/** Anything that can turn a sketch request into a design. */
export type Naming = { name: string; brief: string; style?: string };

export interface DesignAgent {
  design(req: DesignRequest, sketch: HTMLCanvasElement): Promise<DesignResponse>;
  /** Suggests a name, a brief and a transformation style for a board, from the text built by `describeForNaming` and, when there is one, a picture of the board as it stands. */
  describe(text: string, sketch?: HTMLCanvasElement | null): Promise<Naming>;
}
