import { describeForNaming } from "./prompt";

/** The boxes of the board panel that can be refined. */
export type RefineField = "context" | "style";

/** How many questions one refining conversation asks at most. */
export const MAX_QUESTIONS = 4;

/** One question Claude asked and what the person said to it. */
export interface Turn {
  question: string;
  answer: string;
}

/** Claude's next step: the text with the answers worked in, and the next question (empty when there is nothing left to ask). */
export interface Refinement {
  text: string;
  question: string;
  options: string[];
  /** A short name to save a transformation style under; empty for the instructions. */
  label: string;
}

export const SKIPPED = "(skipped: leave this open and ask about something else)";

export const REFINE_INSTRUCTIONS = `You help a person write one of the two texts a designing agent reads on every commit, like a system prompt, when it turns their whiteboard sketch into a polished design. You improve that text through a short conversation: one question at a time. The request says which text it is:
- the instructions: what the board is for, who it is for, the tone, what must be kept or avoided.
- the transformation style: how far the agent may go from the sketch (only clean it up, polish the layout, or reinterpret it freely), and what must stay as drawn (layout, shapes, wording, colors).

Reply with:
- "text": that text rewritten with everything the person has answered so far worked in. Keep their intent, wording and language; add only what they wrote or chose, and never invent requirements. Plain text, one to five sentences. Before any answer, return their current text unchanged.
- "question": the single question about that text whose answer would most change the design. Short, concrete, about this board, and not already answered by the texts or an earlier answer. Use "" when the text is good enough to design from, or when no questions are left.
- "options": 3 short suggested answers to that question, clearly different from each other, a few words each, fitting this board. Empty when "question" is "".
- "label": for the transformation style, a name for it as it now stands, one or two words and at most 12 characters, to put on a button. "" for the instructions.

Write "text", "question", "options" and "label" in the language of the person's text, or of the board's own text when there is none.`;

export const REFINE_FORMAT = `Reply with only one JSON object, no other text: {"text": string, "question": string, "options": [string], "label": string}`;

const TARGETS: Record<RefineField, string> = {
  context: 'The text to refine is the instructions: the "Current brief" above.',
  style: 'The text to refine is the transformation style: the "Current transformation style" above.',
};

/** The board as `describeForNaming` tells it, then the conversation so far and which text it is about. */
export function describeForRefine(board: Parameters<typeof describeForNaming>[0], turns: Turn[], field: RefineField): string {
  const left = MAX_QUESTIONS - turns.length;
  return [
    describeForNaming(board),
    turns.length ? `Questions asked so far and the answers:\n${turns.map((t, i) => `${i + 1}. ${t.question}\n   Answer: ${t.answer}`).join("\n")}` : "No questions asked yet.",
    left > 0 ? `Questions left: ${left}.` : 'No questions left: return the final "text" with an empty "question".',
    TARGETS[field],
  ].join("\n\n");
}
