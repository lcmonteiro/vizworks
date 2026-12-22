import { describe, expect, it } from "vitest";
import { toRefinement } from "../src/agent/answer";
import { describeForRefine, MAX_QUESTIONS } from "../src/domain/refine";

const board = { context: "A menu for a cafe", notes: [], design: null };

describe("describeForRefine", () => {
  it("sends the text to refine and the answers so far", () => {
    const text = describeForRefine(board, [{ question: "Who reads it?", answer: "Walk-ins" }], "context");
    expect(text).toContain("Current brief: A menu for a cafe");
    expect(text).toContain("1. Who reads it?\n   Answer: Walk-ins");
    expect(text).toContain(`Questions left: ${MAX_QUESTIONS - 1}.`);
  });
  it("says when the style is the text to refine", () => {
    const text = describeForRefine({ ...board, style: "Stay close" }, [], "style");
    expect(text).toContain("Current transformation style: Stay close");
    expect(text).toContain("The text to refine is the transformation style");
  });
  it("asks for the final text after the last question", () => {
    const turns = Array.from({ length: MAX_QUESTIONS }, () => ({ question: "q", answer: "a" }));
    expect(describeForRefine(board, turns, "context")).toContain("No questions left");
  });
});

describe("toRefinement", () => {
  it("trims and drops empty options", () => {
    expect(toRefinement('{"text":" x ","question":" Tone? ","options":["Warm",""]}')).toEqual({ text: "x", question: "Tone?", options: ["Warm"], label: "" });
  });
  it("has no options without a question", () => {
    expect(toRefinement('{"text":"x","options":["a"]}')).toEqual({ text: "x", question: "", options: [], label: "" });
  });
  it("rejects a reply with neither text nor question", () => {
    expect(() => toRefinement("{}")).toThrow();
  });
});
