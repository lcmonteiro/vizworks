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

/** What the browser sends to the agent server. */
export interface DesignRequest {
  /** PNG of the sketch (strokes + numbered note markers), base64 without the data: prefix. */
  image: string;
  width: number;
  height: number;
  notes: { n: number; intent: NoteIntent; text: string; x: number; y: number }[];
  /** The board's general context text. */
  brief: string;
  /** The design being iterated on, and where it sits in the sketch image (image pixels). */
  previous: { svg: string; x: number; y: number; w: number; h: number } | null;
}

export interface DesignResponse {
  svg: string;
  summary: string;
  answers: { n: number; answer: string }[];
}
