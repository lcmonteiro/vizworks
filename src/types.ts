export type Point = [number, number];

export interface Stroke {
  id: string;
  points: Point[];
  color: string;
  width: number;
}

/** What a note means to the agent. */
export type NoteIntent = "idea" | "change" | "question";

export interface Note {
  id: string;
  x: number;
  y: number;
  text: string;
  intent: NoteIntent;
  /** The agent's reply to this note, from the last generation. */
  answer?: string;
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
}

export interface Board {
  strokes: Stroke[];
  notes: Note[];
  design: Design | null;
}

export type Tool = "select" | "pen" | "eraser" | "note" | "pan";

/** What the browser sends to the agent server. */
export interface DesignRequest {
  /** PNG of the sketch (strokes + numbered note markers), base64 without the data: prefix. */
  image: string;
  width: number;
  height: number;
  notes: { n: number; intent: NoteIntent; text: string; x: number; y: number }[];
  brief: string;
  /** The design being iterated on, and where it sits in the sketch image (image pixels). */
  previous: { svg: string; x: number; y: number; w: number; h: number } | null;
}

export interface DesignResponse {
  svg: string;
  summary: string;
  answers: { n: number; answer: string }[];
}
