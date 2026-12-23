import Anthropic from "@anthropic-ai/sdk";
import { pngBase64 } from "../domain/snapshot";
import { getApiKey, getOpenAi, getProvider } from "../state/settings";
import { askDesign, askNaming, askRefine, DEFAULT_MODEL } from "./anthropicCalls";
import type { DesignAgent } from "./DesignAgent";
import { askDesignOpenAi, askNamingOpenAi, askRefineOpenAi, type OpenAiConfig } from "./openaiCalls";
import { resolveOpenAi } from "./providers";

/** The key is the person's own, kept in this browser; calls go straight to api.anthropic.com. */
const anthropic = () => {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error("No API key yet. Open Setup and add one.");
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
};

/** The OpenAI-compatible service chosen in Setup. */
const openAi = (): OpenAiConfig => resolveOpenAi(getOpenAi());

const explain = (e: unknown): Error => {
  if (e instanceof Anthropic.APIError) {
    if (e.status === 401) return new Error("Anthropic rejected the API key. Check it in Setup.");
    if (e.status === 429) return new Error("Too many requests right now. Try again in a little while.");
    if (e.status === 529) return new Error("Anthropic is busy. Try again in a moment.");
    return new Error(e.message || `Anthropic returned ${e.status}.`);
  }
  if (e instanceof TypeError) return new Error("Couldn't reach the provider. Check your connection.");
  return e instanceof Error ? e : new Error("Claude couldn't finish. Try again.");
};

/** Runs the call with the provider chosen in Setup, and words any failure for the person. */
async function ask<T>(claude: (client: Anthropic) => Promise<T>, other: (config: OpenAiConfig) => Promise<T>): Promise<T> {
  try {
    return getProvider() === "anthropic" ? await claude(anthropic()) : await other(openAi());
  } catch (e) {
    throw explain(e);
  }
}

/** Asks Claude (or another model) straight from the page with the person's own key (the static site). */
export const browserAgent: DesignAgent = {
  design: (req) => ask((c) => askDesign(c, DEFAULT_MODEL, req), (o) => askDesignOpenAi(o, req)),
  async describe(text, sketch) {
    const img = sketch ? pngBase64(sketch) : null;
    return ask((c) => askNaming(c, DEFAULT_MODEL, text, img), (o) => askNamingOpenAi(o, text, img));
  },
  refine: (text) => ask((c) => askRefine(c, DEFAULT_MODEL, text), (o) => askRefineOpenAi(o, text)),
};
