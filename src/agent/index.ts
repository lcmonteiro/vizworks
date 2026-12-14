import { artifactAgent } from "./artifactAgent";
import { browserAgent } from "./browserAgent";
import type { DesignAgent } from "./DesignAgent";
import { inArtifact } from "./runtime";
import { serverAgent } from "./serverAgent";
import { isStaticSite } from "../state/settings";

export type { DesignAgent } from "./DesignAgent";
export { inArtifact } from "./runtime";

/** Claude from the page inside an artifact; from the page with the person's own key on the static site; else the local server. */
export const defaultAgent: DesignAgent = inArtifact ? artifactAgent : isStaticSite ? browserAgent : serverAgent;
