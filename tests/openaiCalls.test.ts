import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askDesignOpenAi, askNamingOpenAi, type OpenAiConfig } from "../src/agent/openaiCalls";
import { AgentError } from "../src/agent/answer";
import type { DesignRequest } from "../src/domain/types";
import { quiet } from "./helpers";

const cfg: OpenAiConfig = { baseUrl: "https://example.test/v1/", key: "sk-test", model: "m", headers: { "X-Extra": "1" } };
const req = { width: 100, height: 50, brief: "", notes: [], removals: [], image: "AAAA", previous: null } as unknown as DesignRequest;

const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
const msg = (message: object, finish_reason = "stop") => ({ choices: [{ message, finish_reason }] });
const design = '{"svg":"<svg/>","patch":[],"summary":"done","answers":[]}';

beforeEach(quiet);
afterEach(() => vi.unstubAllGlobals());

describe("incomplete replies", () => {
  it("names the reason and the limit, and logs usage", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", reply({ ...msg({ content: '{"svg":' }, "length"), usage: { completion_tokens: 16000 } }));
    await expect(askDesignOpenAi(cfg, req)).rejects.toThrow("Answer was cut off (max tokens, limit 16000)");
    expect(String(err.mock.calls.at(-1)?.[0])).toContain("incomplete response");
    expect(String(err.mock.calls.at(-1)?.[0])).toContain("completion_tokens");
    err.mockRestore();
  });
  it("treats an incomplete finish reason as cut off, even on a later choice", async () => {
    vi.stubGlobal("fetch", reply({ choices: [{ message: { content: "{" }, finish_reason: null }, { message: { content: '"svg"' }, finish_reason: "incomplete" }] }));
    await expect(askDesignOpenAi(cfg, req)).rejects.toThrow("incomplete");
  });
});

describe("OpenAI-compatible provider", () => {
  it("posts to /chat/completions with the key and extra headers, image first", async () => {
    const f = reply(msg({ content: design }));
    vi.stubGlobal("fetch", f);
    await askDesignOpenAi(cfg, req);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://example.test/v1/chat/completions");
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer sk-test");
    expect(headers["X-Extra"]).toBe("1");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("m");
    expect(body.messages[1].content[0].type).toBe("image_url");
    expect(body.messages[1].content[0].image_url.url).toBe("data:image/png;base64,AAAA");
  });
  it("accepts a key function and omits auth for an empty key", async () => {
    const f = reply(msg({ content: design }));
    vi.stubGlobal("fetch", f);
    await askDesignOpenAi({ ...cfg, key: async () => "" }, req);
    expect(((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>).authorization).toBeUndefined();
  });
  it("reads a reply wrapped in think block and code fence", async () => {
    vi.stubGlobal("fetch", reply(msg({ content: `<think>plan</think>\n\`\`\`json\n${design}\n\`\`\`` })));
    expect((await askDesignOpenAi(cfg, req)).summary).toBe("done");
  });
  it("joins the text of every choice when a provider splits one reply across several", async () => {
    const half = Math.floor(design.length / 2);
    vi.stubGlobal("fetch", reply({ choices: [{ message: { content: design.slice(0, half) }, finish_reason: null }, { message: { content: design.slice(half) }, finish_reason: "stop" }] }));
    expect((await askDesignOpenAi(cfg, req)).summary).toBe("done");
  });
  it("joins array content (strings and text parts)", async () => {
    vi.stubGlobal("fetch", reply(msg({ content: [{ type: "text", text: design.slice(0, 10) }, design.slice(10), { type: "image" }] })));
    expect((await askDesignOpenAi(cfg, req)).svg).toBe("<svg/>");
  });
  it("falls back to legacy choices[].text", async () => {
    vi.stubGlobal("fetch", reply({ choices: [{ text: '{"name":"A","brief":"B"}' }] }));
    expect(await askNamingOpenAi(cfg, "board", null)).toEqual({ name: "A", brief: "B" });
  });
  it("reports a refusal", async () => {
    vi.stubGlobal("fetch", reply(msg({ content: "", refusal: "not allowed" })));
    await expect(askDesignOpenAi(cfg, req)).rejects.toThrow("The model declined: not allowed");
  });
  it("reports an empty reply with the finish reason", async () => {
    vi.stubGlobal("fetch", reply(msg({ content: null }, "content_filter")));
    await expect(askDesignOpenAi(cfg, req)).rejects.toThrow("content_filter");
  });
  it("reports a cut-off answer", async () => {
    vi.stubGlobal("fetch", reply(msg({ content: '{"svg":' }, "length")));
    await expect(askDesignOpenAi(cfg, req)).rejects.toThrow("cut off");
  });
  it.each([
    [401, 401],
    [403, 401],
    [429, 429],
  ])("maps HTTP %i to status %i", async (http, status) => {
    vi.stubGlobal("fetch", reply({}, http));
    await expect(askDesignOpenAi(cfg, req)).rejects.toMatchObject({ status });
  });
  it("surfaces the provider's error message, string or object", async () => {
    vi.stubGlobal("fetch", reply({ error: { message: "bad model" } }, 400));
    await expect(askDesignOpenAi(cfg, req)).rejects.toThrow("bad model");
    vi.stubGlobal("fetch", reply({ error: "plain" }, 400));
    await expect(askDesignOpenAi(cfg, req)).rejects.toThrow("plain");
    vi.stubGlobal("fetch", reply("<html>", 500));
    await expect(askDesignOpenAi(cfg, req)).rejects.toThrow("returned 500");
  });
  it("turns a network failure into an AgentError naming the host", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("failed"); }));
    const e = await askDesignOpenAi(cfg, req).catch((x) => x);
    expect(e).toBeInstanceOf(AgentError);
    expect(e.message).toContain("example.test");
  });
});
