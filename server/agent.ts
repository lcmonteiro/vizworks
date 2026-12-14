import Anthropic from "@anthropic-ai/sdk";
import { askDesign, askNaming, DEFAULT_MODEL } from "../src/agent/anthropicCalls";
import type { DesignRequest, DesignResponse } from "../src/domain/types";

export { AgentError } from "../src/agent/anthropicCalls";

export const MODEL = process.env.VIZWORKS_MODEL ?? DEFAULT_MODEL;

const client = new Anthropic();

export const generateDesign = (req: DesignRequest): Promise<DesignResponse> => askDesign(client, MODEL, req);

export const describeBoardText = (text: string, image: string | null = null) => askNaming(client, MODEL, text, image);
