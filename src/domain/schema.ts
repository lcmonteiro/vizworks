/** The JSON shape the agent answers with when it designs (shared by the server and the browser agent). */
export const DESIGN_SCHEMA = {
  type: "object",
  properties: {
    svg: { type: "string" },
    patch: {
      type: "array",
      items: {
        type: "object",
        properties: {
          op: { type: "string", enum: ["replace", "remove", "insert_before", "insert_after", "append_to"] },
          id: { type: "string" },
          svg: { type: "string" },
        },
        required: ["op", "id", "svg"],
        additionalProperties: false,
      },
    },
    summary: { type: "string" },
    answers: {
      type: "array",
      items: {
        type: "object",
        properties: { n: { type: "integer" }, answer: { type: "string" } },
        required: ["n", "answer"],
        additionalProperties: false,
      },
    },
  },
  required: ["svg", "patch", "summary", "answers"],
  additionalProperties: false,
} as const;

/** The JSON shape of one step of refining a text of the board. */
export const REFINE_SCHEMA = {
  type: "object",
  properties: { text: { type: "string" }, question: { type: "string" }, options: { type: "array", items: { type: "string" } }, label: { type: "string" } },
  required: ["text", "question", "options", "label"],
  additionalProperties: false,
} as const;

/** The JSON shape of a suggested name and brief. */
export const NAMING_SCHEMA = {
  type: "object",
  properties: { name: { type: "string" }, brief: { type: "string" } },
  required: ["name", "brief"],
  additionalProperties: false,
} as const;
