import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { artifactAgent } from "../src/agent/artifactAgent";
import { serverAgent } from "../src/agent/serverAgent";
import type { DesignRequest } from "../src/domain/types";
import { quiet } from "./helpers";

beforeEach(quiet);
afterEach(() => vi.unstubAllGlobals());

const req = { width: 1, height: 1, brief: "", notes: [], removals: [], image: null, previous: null } as unknown as DesignRequest;
const sketch = { toDataURL: () => "data:image/png;base64,AAA" } as unknown as HTMLCanvasElement;
const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe("server agent", () => {
  it("posts to each endpoint and fills in missing fields", async () => {
    const fetch = reply(200, { svg: "<svg/>" });
    vi.stubGlobal("fetch", fetch);
    expect(await serverAgent.design(req, sketch)).toEqual({ svg: "<svg/>", patch: [], summary: "", answers: [] });
    expect(await serverAgent.describe("t", sketch)).toEqual({ name: "", brief: "" });
    expect(await serverAgent.refine("t")).toEqual({ text: "", question: "", options: [], label: "" });
    expect(fetch.mock.calls.map((c: unknown[]) => [c[0], (c[1] as RequestInit).body])).toEqual([
      ["/api/design", JSON.stringify(req)],
      ["/api/describe", '{"text":"t","image":"AAA"}'],
      ["/api/refine", '{"text":"t"}'],
    ]);
  });
  it("shows the server's error, or its status", async () => {
    vi.stubGlobal("fetch", reply(500, { error: "boom" }));
    await expect(serverAgent.refine("t")).rejects.toThrow("boom");
    vi.stubGlobal("fetch", reply(200, {}));
    await expect(serverAgent.design(req, sketch)).rejects.toThrow("Server returned 200.");
    vi.stubGlobal("fetch", reply(502, {}));
    await expect(serverAgent.describe("t", null)).rejects.toThrow("Server returned 502.");
  });
  it("says when the server can't be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("down"); }));
    for (const call of [serverAgent.design(req, sketch), serverAgent.describe("t", null), serverAgent.refine("t")]) {
      await expect(call).rejects.toThrow("Can't reach the agent server. Is `npm run dev` running?");
    }
  });
});

describe("artifact agent", () => {
  const claude = (json: () => unknown) => vi.stubGlobal("window", { claude: { use: async () => ({ json: async () => json() }) } });
  const calls = () => [artifactAgent.design(req, sketch), artifactAgent.describe("t", null), artifactAgent.refine("t")];
  const failing = (code?: string) => claude(() => { throw { code }; });

  it("maps a known error code to its message", async () => {
    failing("rate_limited");
    for (const call of calls()) await expect(call).rejects.toThrow("Too many requests right now.");
    failing("cancelled");
    for (const call of calls()) await expect(call).rejects.toThrow("Cancelled.");
  });
  it("has its own fallback message for each call", async () => {
    failing();
    const [design, describe, refine] = calls();
    await expect(design).rejects.toThrow("Claude couldn't finish the design. Try again.");
    await expect(describe).rejects.toThrow("Claude couldn't write that. Try again.");
    await expect(refine).rejects.toThrow("Claude couldn't ask a question. Try again.");
  });
  it("says when Claude isn't there", async () => {
    vi.stubGlobal("window", { claude: { use: async () => null } });
    for (const call of calls()) await expect(call).rejects.toThrow("Claude isn't available in this view.");
  });
});
