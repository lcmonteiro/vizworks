import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error plain .mjs script, no types
import { main } from "../scripts/copilot-login.mjs";

const SCRIPT = path.resolve(__dirname, "../scripts/copilot-login.mjs");
const session = { token: "tid=abc", expires_at: Math.floor(Date.now() / 1000) + 1500, endpoints: { api: "https://api.example.test" } };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

let dir: string, cache: string;
let out: string[], say: string[];
const run = (args: string[], fetchImpl: typeof fetch) =>
  main(args, { fetch: fetchImpl, cache, out: (m: string) => out.push(m), say: (m: string) => say.push(m), sleep: async () => {} });

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "vw-"));
  cache = path.join(dir, "sub", "copilot.json");
  out = [];
  say = [];
});

describe("copilot-login arguments", () => {
  const f = vi.fn();
  it("--help prints usage and does no network calls", async () => {
    await run(["--help"], f as never);
    expect(out[0]).toContain("Usage:");
    expect(f).not.toHaveBeenCalled();
  });
  it("rejects unknown options", async () => {
    await expect(run(["--bogus"], f as never)).rejects.toThrow("Unknown option --bogus");
  });
});

describe("copilot-login flow", () => {
  /** A fake GitHub: valid cached token => straight exchange. */
  const github = (calls: string[] = []) =>
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(url);
      if (url.endsWith("/copilot_internal/v2/token")) return json(session);
      if (url.endsWith("/login/device/code")) return json({ device_code: "d", user_code: "ABCD-1234", verification_uri: "https://github.test/device", expires_in: 900, interval: 5 });
      if (url.endsWith("/login/oauth/access_token")) return json({ access_token: "gho_new" });
      if (url.endsWith("/models")) return json({ data: [{ id: "gpt-4o" }, { id: "claude" }] });
      throw new Error(`unexpected ${url} ${init?.method}`);
    });

  it("--key prints only the saved GitHub token, and prompts go to stderr", async () => {
    await run(["--key", "--ghe-host", "acme.ghe.com"], github() as never);
    expect(out).toEqual(["gho_new"]);
    expect(JSON.parse(readFileSync(cache, "utf8"))["acme.ghe.com"].access_token).toBe(out[0]);
    expect(say.join("\n")).toContain("ABCD-1234");
  });
  it("-k is the short form", async () => {
    await run(["-k"], github() as never);
    expect(out).toEqual(["gho_new"]);
  });
  it("saves the GitHub token owner-only and reuses it next time", async () => {
    await run(["--key"], github() as never);
    expect(JSON.parse(readFileSync(cache, "utf8"))).toEqual({ "github.com": { access_token: "gho_new" } });
    expect(statSync(cache).mode & 0o777).toBe(0o600);
    const calls: string[] = [];
    await run(["--key"], github(calls) as never);
    expect(calls.some((u) => u.includes("/login/device/code"))).toBe(false);
    expect(out.at(-1)).toBe("gho_new");
  });
  it("--new ignores the saved sign-in", async () => {
    await run(["--key"], github() as never);
    const calls: string[] = [];
    await run(["--key", "--new"], github(calls) as never);
    expect(calls.some((u) => u.includes("/login/device/code"))).toBe(true);
  });
  it("--ghe-host accepts both spellings and keeps its own cache entry", async () => {
    for (const args of [["--ghe-host", "https://acme.ghe.com/"], ["--ghe-host=acme.ghe.com"]]) {
      const calls: string[] = [];
      await run([...args, "--key"], github(calls) as never);
      expect(calls.every((u) => u.startsWith("https://acme.ghe.com/") || u.startsWith("https://api.acme.ghe.com/"))).toBe(true);
    }
    expect(Object.keys(JSON.parse(readFileSync(cache, "utf8")))).toEqual(["acme.ghe.com"]);
  });
  it("device login talks to the enterprise web host", async () => {
    const calls: string[] = [];
    await run(["--key", "--ghe-host", "acme.ghe.com"], github(calls) as never);
    expect(calls).toContain("https://acme.ghe.com/login/device/code");
    expect(calls).toContain("https://api.acme.ghe.com/copilot_internal/v2/token");
  });
  it("--json prints parseable JSON only, with the access token and models when asked", async () => {
    await run(["--json", "--models"], github() as never);
    expect(out).toHaveLength(1);
    const j = JSON.parse(out[0]);
    expect(j).toMatchObject({ baseUrl: "https://api.example.test", apiKey: "gho_new", models: ["gpt-4o", "claude"] });
    expect(j.expiresAt).toBeUndefined();
    expect(j.headers["Copilot-Integration-Id"]).toBe("vscode-chat");
  });
  it("the default output shows base URL, access token and headers", async () => {
    await run([], github() as never);
    expect(out[0]).toContain("Base URL:  https://api.example.test");
    expect(out[0]).toContain("API key:   gho_new");
    expect(out[0]).toContain("Editor-Version: ");
  });
  it("--session uses the short-lived session key in every output", async () => {
    await run(["--session", "--key"], github() as never);
    expect(out).toEqual(["tid=abc"]);
    out = [];
    await run(["--session", "--json"], github() as never);
    expect(JSON.parse(out[0])).toMatchObject({ apiKey: "tid=abc", expiresAt: expect.any(String) });
    out = [];
    await run(["--session"], github() as never);
    expect(out[0]).toContain("API key:   tid=abc");
    expect(out[0]).toContain("Expires:");
  });
  it("re-signs in when the saved token is rejected", async () => {
    mkdirSync(path.dirname(cache), { recursive: true });
    writeFileSync(cache, JSON.stringify({ "github.com": { access_token: "gho_old" } }));
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.authorization;
      if (url.endsWith("/copilot_internal/v2/token") && auth === "token gho_old") return json({}, 401);
      return github()(url, init);
    });
    await run(["--key"], f as never);
    expect(out).toEqual(["gho_new"]);
    expect(say.join("\n")).toContain("saved sign-in no longer works");
    expect(JSON.parse(readFileSync(cache, "utf8"))["github.com"].access_token).toBe("gho_new");
  });
  it("explains an account without Copilot", async () => {
    const f = vi.fn(async (url: string) => (url.endsWith("/token") ? json({}, 404) : github()(url)));
    await expect(run(["--key"], f as never)).rejects.toThrow("no Copilot access");
  });
});

describe("copilot-login as a process", () => {
  it("--help works when run directly", () => {
    expect(execFileSync("node", [SCRIPT, "--help"], { encoding: "utf8" })).toContain("Usage:");
  });
  it("--help works when piped to node (argv[1] missing or '-')", () => {
    const r = spawnSync("node", ["--input-type=module", "-", "--help"], { input: readFileSync(SCRIPT), encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Usage:");
  });
  it("exits 1 with a readable error on a bad option", () => {
    const r = spawnSync("node", [SCRIPT, "--nope"], { encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("Unknown option --nope");
  });
});
