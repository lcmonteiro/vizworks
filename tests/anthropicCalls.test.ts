import { beforeEach, describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { askDesign, askNaming, askRefine } from "../src/agent/anthropicCalls";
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

describe("Anthropic asks again on an unreadable reply", () => {
  it("sends the bad reply and the error as extra turns", async () => {
    const replies = [message("end_turn", "not json"), message("end_turn", '{"name":"A","brief":"B"}')];
    const create = vi.fn(async () => replies.shift());
    const client = { messages: { create } } as unknown as Anthropic;
    expect(await askNaming(client, "m", "t", null)).toEqual({ name: "A", brief: "B" });
    expect(create).toHaveBeenCalledTimes(2);
    const sent = (create.mock.calls[1] as unknown as [{ messages: { role: string; content: string }[] }])[0].messages;
    expect(sent.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(sent[1].content).toBe("not json");
    expect(sent[2].content).toContain("could not be read");
  });
  it("retries a design the same way", async () => {
    const replies = [message("end_turn", "oops"), message("end_turn", '{"svg":"<svg/>","patch":[],"summary":"ok","answers":[]}')];
    const stream = vi.fn(() => ({ finalMessage: async () => replies.shift() }));
    const client = { beta: { messages: { stream } } } as unknown as Anthropic;
    expect((await askDesign(client, "m", req)).summary).toBe("ok");
    expect(stream).toHaveBeenCalledTimes(2);
  });
});

describe("Anthropic refusals and cut-off wording", () => {
  const create = (stop: string) => ({ messages: { create: async () => message(stop, "") } }) as unknown as Anthropic;
  const stream = (stop: string) => ({ beta: { messages: { stream: () => ({ finalMessage: async () => message(stop, "") }) } } }) as unknown as Anthropic;
  it("keeps each call's own message", async () => {
    await expect(askDesign(stream("refusal"), "m", req)).rejects.toThrow("Claude declined this request. Try changing the notes.");
    await expect(askRefine(create("refusal"), "m", "t")).rejects.toThrow("Claude declined this request. Try changing the text.");
    await expect(askDesign(stream("max_tokens"), "m", req)).rejects.toThrow("limit 64000). Try again with a smaller sketch.");
    await expect(askNaming(create("max_tokens"), "m", "t", null)).rejects.toThrow("limit 1000). Try again.");
    await expect(askRefine(create("max_tokens"), "m", "t")).rejects.toThrow("limit 4000). Try again.");
  });
});
