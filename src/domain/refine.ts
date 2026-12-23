/** The boxes of the board panel that can be refined. */
export type RefineField = "context" | "style";

/** How many questions one refining conversation asks at most. */
export const MAX_QUESTIONS = 4;

/** One question Claude asked and what the person said to it. */
export interface Turn {
  question: string;
  answer: string;
}

/** Claude's next step: the prompt as it would be written from the answers so far, and the next question (empty when there is nothing left to ask). */
export interface Refinement {
  text: string;
  question: string;
  options: string[];
  /** A short name to save a transformation style under; empty for the instructions. */
  label: string;
}

export const SKIPPED = "(skipped: leave this open and ask about something else)";

export const REFINE_INSTRUCTIONS = `You help a person write one of the two texts a designing agent reads on every commit, like a system prompt, when it turns their whiteboard sketch into a polished design. You first ask a few questions, one at a time, then rewrite the text as a better prompt. The person keeps their prompts short. You work from the text and their answers alone: you do not see the board. The request says which text it is:
- the instructions: what the board is for, who it is for, the tone, what must be kept or avoided.
- the transformation style: how far the agent may go from the sketch (only clean it up, polish the layout, or reinterpret it freely), and what must stay as drawn (layout, shapes, wording, colors).

Reply with:
- "text": a new prompt written from their current text and all their answers so far, for a model to understand it well. It replaces their text once the questions are over. Keep it short: clear, direct sentences with no filler or repetition, usually one to three, about 50 words at most unless their own text is longer. Keep every point they made and their language; add only what they wrote or chose, and never invent requirements. Before any answer, return their current text unchanged.
- "question": the single question about that text whose answer would most change the design. Short, concrete, about what the text says, and not already answered by it or an earlier answer. Use "" when you know enough to write a good prompt, or when no questions are left.
- "options": 3 short suggested answers to that question, clearly different from each other, a few words each, fitting the text. Empty when "question" is "".
- "label": for the transformation style, a name for the prompt in "text", one or two words and at most 12 characters, to put on a button. "" for the instructions.

Write "text", "question", "options" and "label" in the language of the person's text, or in English when there is none yet.`;

export const REFINE_FORMAT = `Reply with only one JSON object, no other text: {"text": string, "question": string, "options": [string], "label": string}`;

const TARGETS: Record<RefineField, string> = {
  context: "instructions",
  style: "transformation style",
};

/** All Claude is given: which text it is, what is in its box, and the conversation so far. */
export function describeForRefine(field: RefineField, current: string, turns: Turn[]): string {
  const left = MAX_QUESTIONS - turns.length;
  return [
    `The text to refine is the ${TARGETS[field]}.`,
    `Current text: ${current.trim() || "(empty)"}`,
    turns.length ? `Questions asked so far and the answers:\n${turns.map((t, i) => `${i + 1}. ${t.question}\n   Answer: ${t.answer}`).join("\n")}` : "No questions asked yet.",
    left > 0 ? `Questions left: ${left}.` : 'No questions left: return the final "text" with an empty "question".',
  ].join("\n\n");
}
