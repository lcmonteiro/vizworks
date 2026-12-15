import { beforeEach, describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { askDesign, askNaming } from "../src/agent/anthropicCalls";
import type { DesignRequest } from "../src/domain/types";
import { quiet } from "./helpers";

beforeEach(quiet);

const req = { width: 100, height: 50, brief: "", notes: [], removals: [], image: null, previous: null } as unknown as DesignRequest;
const message = (stop_reason: string, text: string) => ({ stop_reason, content: [{ type: "text", text }], usage: { output_tokens: 1 } });

describe("Anthropic cut-off replies", () => {
  it("rejects a design that stopped at max_tokens", async () => {
    const client = { beta: { messages: { stream: () => ({ finalMessage: async () => message("max_tokens", '{"svg":') }) } } } as unknown as Anthropic;
    await expect(askDesign(client, "m", req)).rejects.toThrow("Answer was cut off (max tokens");
  });
  it("rejects a naming reply that stopped at max_tokens", async () => {
    const client = { messages: { create: vi.fn(async () => message("max_tokens", '{"name":')) } } as unknown as Anthropic;
    await expect(askNaming(client, "m", "t", null)).rejects.toThrow("Answer was cut off");
  });
  it("reads a complete reply", async () => {
    const client = { messages: { create: async () => message("end_turn", '{"name":"A","brief":"B"}') } } as unknown as Anthropic;
    expect(await askNaming(client, "m", "t", null)).toEqual({ name: "A", brief: "B" });
  });
});
