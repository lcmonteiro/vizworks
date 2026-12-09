import type { DesignRequest, DesignResponse } from "../domain/types";

/** Anything that can turn a sketch request into a design. */
export interface DesignAgent {
  design(req: DesignRequest, sketch: HTMLCanvasElement): Promise<DesignResponse>;
}
