import { describeForNaming } from "./prompt";

/** How many questions one refining conversation asks at most. */
export const MAX_QUESTIONS = 4;

/** One question Claude asked and what the person said to it. */
export interface Turn {
  question: string;
  answer: string;
}

/** Claude's next step: the instructions with the answers worked in, and the next question (empty when there is nothing left to ask). */
export interface Refinement {
  instructions: string;
  question: string;
  options: string[];
}

export const SKIPPED = "(skipped: leave this open and ask about something else)";

export const REFINE_INSTRUCTIONS = `You help a person write the instructions for a whiteboard. A designing agent reads those instructions on every commit, like a system prompt, when it turns the person's sketch into a polished design. You improve them through a short conversation: one question at a time.

Reply with:
- "instructions": the instructions rewritten with everything the person has answered so far worked in. Keep their intent, wording and language; add only what they wrote or chose, and never invent requirements. Plain text, two to five sentences. Before any answer, return their current text unchanged.
- "question": the single question whose answer would most change the design (for example purpose, audience, tone, what must be kept or avoided). Short, concrete, about this board, and not already answered by the text or an earlier answer. Use "" when the instructions are good enough to design from, or when no questions are left.
- "options": 3 short suggested answers to that question, clearly different from each other, a few words each, fitting this board. Empty when "question" is "".

Write "instructions", "question" and "options" in the language of the person's instructions, or of the board's own text when there are none.`;

export const REFINE_FORMAT = `Reply with only one JSON object, no other text: {"instructions": string, "question": string, "options": [string]}`;

/** The board as `describeForNaming` tells it (the current brief is the text being refined), then the conversation so far. */
export function describeForRefine(board: Parameters<typeof describeForNaming>[0], turns: Turn[]): string {
  const left = MAX_QUESTIONS - turns.length;
  return [
    describeForNaming(board),
    turns.length ? `Questions asked so far and the answers:\n${turns.map((t, i) => `${i + 1}. ${t.question}\n   Answer: ${t.answer}`).join("\n")}` : "No questions asked yet.",
    left > 0 ? `Questions left: ${left}.` : 'No questions left: return the final "instructions" with an empty "question".',
    'The "Current brief" above is the instructions to refine.',
  ].join("\n\n");
}
