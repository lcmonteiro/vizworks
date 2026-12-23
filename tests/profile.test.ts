import { describe, expect, it, vi } from "vitest";
import { describeProfile, emptyProfile, parseProfile, serializeProfile } from "../src/domain/profile";
import { describeBoard } from "../src/domain/prompt";
import { vault } from "../src/state/vault";
import { stubLocalStorage } from "./helpers";

describe("profile", () => {
  it("survives a round trip through its file, spaces included", () => {
    const p = { preferences: "warm colors ", instructions: "Always label axes.\n\n## Detail\nBe brief.", styles: [] };
    expect(parseProfile(serializeProfile(p))).toEqual(p);
    expect(parseProfile(serializeProfile(emptyProfile))).toEqual(emptyProfile);
  });

  it("reads a hand-written file without headings as instructions", () => {
    expect(parseProfile("Use blue.\r\n")).toEqual({ preferences: "", instructions: "Use blue.", styles: [] });
  });

  it("keeps saved styles under their own heading", () => {
    const p = { preferences: "", instructions: "Be brief.", styles: [{ label: "Calm", text: "Keep my layout." }, { label: "Bold", text: "Redesign it.\nKeep the wording." }] };
    expect(parseProfile(serializeProfile(p))).toEqual(p);
    expect(serializeProfile(emptyProfile)).not.toContain("Styles");
  });

  it("is kept in the vault", async () => {
    vi.unstubAllGlobals();
    stubLocalStorage();
    const p = { preferences: "flat", instructions: "no gradients", styles: [{ label: "Calm", text: "Keep my layout." }] };
    void vault.saveProfile(p);
    expect(await vault.loadProfile()).toEqual(p);
  });

  it("reaches the prompt only when filled in", () => {
    const req = { image: null, width: 1, height: 1, notes: [], removals: [], brief: "", previous: null, patchable: false };
    expect(describeBoard({ ...req, profile: describeProfile(emptyProfile) })).not.toContain("profile");
    expect(describeBoard({ ...req, profile: describeProfile({ preferences: "flat", instructions: "", styles: [] }) })).toContain("Preferences: flat");
  });
});
