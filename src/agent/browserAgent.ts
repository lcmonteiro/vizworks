import Anthropic from "@anthropic-ai/sdk";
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

const b64 = (sketch: HTMLCanvasElement) => sketch.toDataURL("image/png").split(",")[1];

/** Asks Claude (or another model) straight from the page with the person's own key (the static site). */
export const browserAgent: DesignAgent = {
  async design(req) {
    try {
      return getProvider() === "anthropic" ? await askDesign(anthropic(), DEFAULT_MODEL, req) : await askDesignOpenAi(openAi(), req);
    } catch (e) {
      throw explain(e);
    }
  },
  async describe(text, sketch) {
    try {
      const img = sketch ? b64(sketch) : null;
      return getProvider() === "anthropic" ? await askNaming(anthropic(), DEFAULT_MODEL, text, img) : await askNamingOpenAi(openAi(), text, img);
    } catch (e) {
      throw explain(e);
    }
  },
  async refine(text, sketch) {
    try {
      const img = sketch ? b64(sketch) : null;
      return getProvider() === "anthropic" ? await askRefine(anthropic(), DEFAULT_MODEL, text, img) : await askRefineOpenAi(openAi(), text, img);
    } catch (e) {
      throw explain(e);
    }
  },
};
