import { beforeEach, describe, expect, it } from "vitest";
import { AgentError, readJson, toDesign, toNaming } from "../src/agent/answer";
import { quiet } from "./helpers";

beforeEach(quiet);

describe("readJson repairs stray quotes", () => {
  const tail = ',"patch":[],"summary":"Centred the \'ola\' title","answers":[]}';
  it("escapes unescaped attribute quotes inside the svg string", () => {
    const out = readJson<{ svg: string; summary: string }>('{"svg":"<svg viewBox="0 0 10 10"><text id="ola-text" x="5">ola</text></svg>"' + tail);
    expect(out.svg).toBe('<svg viewBox="0 0 10 10"><text id="ola-text" x="5">ola</text></svg>');
    expect(out.summary).toBe("Centred the 'ola' title");
  });
  it("escapes quotes around text content", () => {
    expect(readJson<{ svg: string }>('{"svg":"<svg><text>"ola", the title</text></svg>"' + tail).svg).toBe('<svg><text>"ola", the title</text></svg>');
  });
  it("drops invalid escapes such as a backslash before an apostrophe", () => {
    expect(readJson<{ svg: string }>('{"svg":"<svg><text>it\\\'s</text></svg>"' + tail).svg).toBe("<svg><text>it's</text></svg>");
  });
});

describe("readJson repairs", () => {
  it("accepts raw newlines and tabs inside strings", () => {
    expect(readJson('{"svg":"<svg>\n\t<g/></svg>"}')).toEqual({ svg: "<svg>\n\t<g/></svg>" });
  });
  it("closes a reply that stops early", () => {
    expect(readJson('{"svg":"<svg/>","patch":[],"summary":"x"')).toEqual({ svg: "<svg/>", patch: [], summary: "x" });
  });
  it("falls back to the bare SVG when the JSON is beyond repair", () => {
    expect(readJson('{"svg": <svg><g/></svg>}')).toEqual({ svg: "<svg><g/></svg>" });
  });
});

describe("readJson", () => {
  it("reads plain JSON", () => {
    expect(readJson('{"a":1}')).toEqual({ a: 1 });
  });
  it("skips think / reasoning blocks, even ones that contain braces", () => {
    expect(readJson('<think>maybe {"a": 0} first</think>\n{"a":1}')).toEqual({ a: 1 });
    expect(readJson('<reasoning>hmm</reasoning>{"a":2}')).toEqual({ a: 2 });
  });
  it("strips code fences, with or without a language", () => {
    expect(readJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(readJson('```\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it("finds a fenced object inside prose", () => {
    expect(readJson('Here you go:\n```json\n{"a":1}\n```\nHope it helps!')).toEqual({ a: 1 });
  });
  it("finds a bare object inside prose", () => {
    expect(readJson('Sure! {"a":1} Done.')).toEqual({ a: 1 });
  });
  it("is not fooled by braces and quotes inside strings", () => {
    const o = { svg: '<text>}{ "x" \\ </text>', summary: "ok" };
    expect(readJson(`Result: ${JSON.stringify(o)} thanks`)).toEqual(o);
  });
  it("tolerates a BOM", () => {
    expect(readJson('﻿{"a":1}')).toEqual({ a: 1 });
  });
  it("never returns an array", () => {
    expect(() => readJson("[1,2]")).toThrow(AgentError);
  });
  it.each([
    ["", "the reply was empty"],
    ["I can't help with that.", "it held no JSON object"],
    ['{"a": ', "invalid JSON"],
  ])("explains why %j failed", (text, why) => {
    expect(() => readJson(text)).toThrow(why);
  });
  it("quotes the start of an unreadable reply, shortened", () => {
    expect(() => readJson("x".repeat(300))).toThrow(/began: "x{120}…"/);
  });
});

describe("toDesign", () => {
  it("fills every missing field", () => {
    expect(toDesign('{"svg":"<svg/>"}')).toEqual({ svg: "<svg/>", patch: [], summary: "", answers: [] });
  });
  it("ignores fields of the wrong type", () => {
    expect(toDesign('{"patch":"no","answers":{"n":1},"summary":5}')).toEqual({ svg: "", patch: [], summary: "5", answers: [] });
  });
  it("keeps a patch and answers", () => {
    const patch = [{ op: "remove", id: "a", svg: "" }];
    const answers = [{ n: 1, answer: "blue" }];
    expect(toDesign(JSON.stringify({ svg: "", patch, summary: "s", answers }))).toEqual({ svg: "", patch, summary: "s", answers });
  });
});

describe("toNaming", () => {
  it("trims and defaults", () => {
    expect(toNaming('{"name":"  Shop  "}')).toEqual({ name: "Shop", brief: "", style: "" });
  });
});
