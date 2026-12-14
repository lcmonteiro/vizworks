import Anthropic from "@anthropic-ai/sdk";
import { getApiKey, getCopilot, getOpenAi, getProvider, setCopilot } from "../state/settings";
import { askDesign, askNaming, DEFAULT_MODEL } from "./anthropicCalls";
import { copilotConfig } from "./copilot";
import type { DesignAgent } from "./DesignAgent";
import { askDesignOpenAi, askNamingOpenAi, type OpenAiConfig } from "./openaiCalls";

/** The key is the person's own, kept in this browser; calls go straight to api.anthropic.com. */
const anthropic = () => {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error("No API key yet. Open Setup and add one.");
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
};

/** The OpenAI-compatible settings of the chosen provider (OpenRouter and the like, or Copilot). */
const openAi = (): OpenAiConfig => {
  if (getProvider() === "copilot") {
    const c = getCopilot();
    if (!c.githubToken) throw new Error("Not signed in with GitHub. Open Setup.");
    return copilotConfig({ net: { proxy: c.proxy, ghe: c.ghe, apiBase: c.apiBase }, githubToken: c.githubToken, model: c.model, cached: c.session, onSession: (session) => setCopilot({ ...getCopilot(), session }) });
  }
  const o = getOpenAi();
  if (!o.baseUrl.trim() || !o.key.trim() || !o.model.trim()) throw new Error("The provider isn't set up yet. Open Setup.");
  return { baseUrl: o.baseUrl.trim(), key: o.key.trim(), model: o.model.trim() };
};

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
};
