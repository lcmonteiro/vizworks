import Anthropic from "@anthropic-ai/sdk";
import { getApiKey } from "../state/settings";
import { askDesign, askNaming, DEFAULT_MODEL } from "./anthropicCalls";
import type { DesignAgent } from "./DesignAgent";

/** The key is the person's own, kept in this browser; calls go straight to api.anthropic.com. */
const client = () => {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error("No API key yet. Open Setup and add one.");
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
};

const explain = (e: unknown): Error => {
  if (e instanceof Anthropic.APIError) {
    if (e.status === 401) return new Error("Anthropic rejected the API key. Check it in Setup.");
    if (e.status === 429) return new Error("Too many requests right now. Try again in a little while.");
    if (e.status === 529) return new Error("Anthropic is busy. Try again in a moment.");
    return new Error(e.message || `Anthropic returned ${e.status}.`);
  }
  if (e instanceof TypeError) return new Error("Couldn't reach api.anthropic.com. Check your connection.");
  return e instanceof Error ? e : new Error("Claude couldn't finish. Try again.");
};

/** Asks Claude straight from the page with the person's own API key (the static site). */
export const browserAgent: DesignAgent = {
  async design(req) {
    try {
      return await askDesign(client(), DEFAULT_MODEL, req);
    } catch (e) {
      throw explain(e);
    }
  },
  async describe(text, sketch) {
    try {
      return await askNaming(client(), DEFAULT_MODEL, text, sketch ? sketch.toDataURL("image/png").split(",")[1] : null);
    } catch (e) {
      throw explain(e);
    }
  },
};
