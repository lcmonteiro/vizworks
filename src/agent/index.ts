import { artifactAgent } from "./artifactAgent";
import type { DesignAgent } from "./DesignAgent";
import { inArtifact } from "./runtime";
import { serverAgent } from "./serverAgent";

export type { DesignAgent } from "./DesignAgent";
export { inArtifact } from "./runtime";

/** Claude from the page inside an artifact, else the local server. */
export const defaultAgent: DesignAgent = inArtifact ? artifactAgent : serverAgent;
