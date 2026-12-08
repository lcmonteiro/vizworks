export type Point = [number, number];

export interface Stroke {
  id: string;
  points: Point[];
  color: string;
  width: number;
}

/**
 * "text" is a text box on the drawing (wording that belongs in the design).
 * "hint" is a speech bubble addressed to the agent; its tail points at the
 * spot (x, y) the hint is about. No categories: a hint can be an
 * instruction, a question or a suggestion.
 */
export type NoteIntent = "text" | "hint";

export interface Note {
  id: string;
  /** A text box: its top-left corner. A hint: the spot its tail points at. */
  x: number;
  y: number;
  text: string;
  intent: NoteIntent;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A design the agent produced, placed on the board where the sketch was. */
export interface Design {
  svg: string;
  summary: string;
  rect: Rect;
  createdAt: number;
  /** The agent's replies to the hints that were on the board, kept after the hints are cleared. */
  answers: { text: string; answer: string }[];
}

export interface Board {
  /** General context for the whole board, written by the person. */
  context: string;
  strokes: Stroke[];
  notes: Note[];
  design: Design | null;
}

export type Tool = "pen" | "eraser" | "pan" | "text";

/** The element of the current design a hint points at. */
export interface HintTarget {
  id: string;
  tag: string;
  /** The nearest enclosing group that has an id. */
  parent?: string;
  /** The element's markup, shortened. */
  snippet: string;
}

/** One edit to the previous design, addressed by element id. */
export interface PatchOp {
  op: "replace" | "remove" | "insert_before" | "insert_after" | "append_to";
  /** The element to act on; "" with append_to means the root. */
  id: string;
  /** The new element markup (empty for remove). */
  svg: string;
}

/** What the browser sends to the agent server. */
export interface DesignRequest {
  /**
   * PNG of the sketch (strokes, text boxes, hint bubbles), base64 without the
   * data: prefix. Null when the hints are all tied to elements of the current
   * design and nothing was drawn: the SVG and the targets say it all.
   */
  image: string | null;
  width: number;
  height: number;
  notes: {
    n: number;
    intent: NoteIntent;
    text: string;
    x: number;
    y: number;
    /** For a hint on a design: the element under its pointed spot. */
    target?: HintTarget | null;
  }[];
  /** The board's general context text. */
  brief: string;
  /** The design being iterated on, and where it sits in the sketch image (image pixels). */
  previous: { svg: string; x: number; y: number; w: number; h: number } | null;
  /**
   * True when the new marks all lie inside the previous design, so the agent
   * may answer with edits to it (patch) instead of the whole SVG.
   */
  patchable: boolean;
}

export interface DesignResponse {
  /** The whole new design; empty when the answer is a patch. */
  svg: string;
  /** Edits to the previous design; empty when the answer is a whole SVG. */
  patch: PatchOp[];
  summary: string;
  answers: { n: number; answer: string }[];
}
