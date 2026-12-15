import { beforeEach, describe, expect, it, vi } from "vitest";
import { stubLocalStorage } from "./helpers";

// settings.ts reads localStorage lazily, so a fresh stub per test is enough.
let s: typeof import("../src/state/settings");
beforeEach(async () => {
  vi.unstubAllGlobals();
  s = await import("../src/state/settings");
});

const KEY = "vizworks.provider.v1";

describe("provider settings", () => {
  it("defaults to Anthropic with an empty OpenRouter setup", () => {
    stubLocalStorage();
    expect(s.getProvider()).toBe("anthropic");
    expect(s.getOpenAi()).toEqual({ preset: "openrouter", baseUrl: "", key: "", model: "", headers: "", ghe: "", copilotApi: "" });
  });
  it("keeps settings saved before newer fields existed (migration)", () => {
    stubLocalStorage({ [KEY]: JSON.stringify({ provider: "openai", openai: { preset: "other", baseUrl: "http://x", key: "k", model: "m", headers: "A: b" } }) });
    expect(s.getProvider()).toBe("openai");
    expect(s.getOpenAi()).toMatchObject({ preset: "other", baseUrl: "http://x", key: "k", model: "m", headers: "A: b", ghe: "", copilotApi: "" });
  });
  it("fills in a missing provider", () => {
    stubLocalStorage({ [KEY]: JSON.stringify({ openai: { key: "k" } }) });
    expect(s.getProvider()).toBe("anthropic");
    expect(s.getOpenAi().key).toBe("k");
  });
  it("falls back to defaults on corrupted storage", () => {
    stubLocalStorage({ [KEY]: "{nope" });
    expect(s.getProvider()).toBe("anthropic");
    expect(s.getOpenAi().preset).toBe("openrouter");
  });
  it("saving one part keeps the other", () => {
    stubLocalStorage();
    const o = { ...s.getOpenAi(), key: "k", model: "m" };
    s.setOpenAi(o);
    s.setProvider("openai");
    expect(s.getProvider()).toBe("openai");
    expect(s.getOpenAi()).toEqual(o);
  });
});

describe("providerReady", () => {
  it("needs the Anthropic key for Anthropic", () => {
    stubLocalStorage();
    expect(s.providerReady()).toBe(false);
    s.setApiKey("sk-ant");
    expect(s.providerReady()).toBe(true);
    s.setApiKey("");
    expect(s.providerReady()).toBe(false);
  });
  it("needs key and model for presets, and a base URL for 'other'", () => {
    stubLocalStorage();
    s.setProvider("openai");
    s.setOpenAi({ ...s.getOpenAi(), preset: "copilot", key: "k", model: " " });
    expect(s.providerReady()).toBe(false);
    s.setOpenAi({ ...s.getOpenAi(), model: "gpt-4o" });
    expect(s.providerReady()).toBe(true);
    s.setOpenAi({ ...s.getOpenAi(), preset: "other" });
    expect(s.providerReady()).toBe(false);
    s.setOpenAi({ ...s.getOpenAi(), baseUrl: "http://localhost:1234/v1" });
    expect(s.providerReady()).toBe(true);
  });
});

describe("vault mode", () => {
  it("defaults to browser and only accepts 'folder'", () => {
    const d = stubLocalStorage();
    expect(s.getVaultMode()).toBe("browser");
    s.setVaultMode("folder");
    expect(s.getVaultMode()).toBe("folder");
    d.set("vizworks.vaultmode.v1", "weird");
    expect(s.getVaultMode()).toBe("browser");
  });
});
