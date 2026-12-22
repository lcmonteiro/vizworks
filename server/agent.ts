import Anthropic from "@anthropic-ai/sdk";
import { askDesign, askNaming, askRefine, DEFAULT_MODEL } from "../src/agent/anthropicCalls";
import { askDesignOpenAi, askNamingOpenAi, askRefineOpenAi, type OpenAiConfig } from "../src/agent/openaiCalls";
import type { DesignRequest, DesignResponse } from "../src/domain/types";

export { AgentError } from "../src/agent/anthropicCalls";

/**
 * Anthropic by default. Set VIZWORKS_OPENAI_BASE_URL (with VIZWORKS_OPENAI_API_KEY and
 * VIZWORKS_MODEL) to use any OpenAI-compatible service instead, such as OpenRouter.
 */
const base = process.env.VIZWORKS_OPENAI_BASE_URL;
const openai: OpenAiConfig | null = base ? { baseUrl: base, key: process.env.VIZWORKS_OPENAI_API_KEY ?? "", model: process.env.VIZWORKS_MODEL ?? "" } : null;
if (openai && !openai.model) throw new Error("Set VIZWORKS_MODEL to the model to use with VIZWORKS_OPENAI_BASE_URL.");

export const MODEL = openai ? openai.model : (process.env.VIZWORKS_MODEL ?? DEFAULT_MODEL);

const client = openai ? null : new Anthropic();

export const generateDesign = (req: DesignRequest): Promise<DesignResponse> => (openai ? askDesignOpenAi(openai, req) : askDesign(client!, MODEL, req));

export const describeBoardText = (text: string, image: string | null = null) => (openai ? askNamingOpenAi(openai, text, image) : askNaming(client!, MODEL, text, image));

export const refineText = (text: string, image: string | null = null) => (openai ? askRefineOpenAi(openai, text, image) : askRefine(client!, MODEL, text, image));
