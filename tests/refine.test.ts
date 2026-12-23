import { describe, expect, it } from "vitest";
import { toRefinement } from "../src/agent/answer";
import { describeForRefine, MAX_QUESTIONS } from "../src/domain/refine";

describe("describeForRefine", () => {
  it("sends the box's text and the answers so far, nothing from the board", () => {
    expect(describeForRefine("context", "A menu for a cafe", [{ question: "Who reads it?", answer: "Walk-ins" }])).toBe(
      `The text to refine is the instructions.\n\nCurrent text: A menu for a cafe\n\nQuestions asked so far and the answers:\n1. Who reads it?\n   Answer: Walk-ins\n\nQuestions left: ${MAX_QUESTIONS - 1}.`,
    );
  });
  it("says when the style is the text to refine, and when its box is empty", () => {
    const text = describeForRefine("style", " ", []);
    expect(text).toContain("The text to refine is the transformation style.");
    expect(text).toContain("Current text: (empty)");
  });
  it("asks for the final text after the last question", () => {
    const turns = Array.from({ length: MAX_QUESTIONS }, () => ({ question: "q", answer: "a" }));
    expect(describeForRefine("context", "x", turns)).toContain("No questions left");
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
