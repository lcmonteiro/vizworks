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

/** How a text box is set. */
export interface TextStyle {
  font: "sans" | "serif" | "hand";
  bold: boolean;
  italic: boolean;
  /** Font size in board pixels. */
  size: number;
}

export interface Note {
  id: string;
  /** A text box: its centre (or, in boards from before, its top-left corner: see `centered`). A hint: the spot its tail points at. */
  x: number;
  y: number;
  text: string;
  intent: NoteIntent;
  /** True for a text box whose x, y is its centre; older boards stored the top-left corner. */
  centered?: boolean;
  /** For a text box: its typography. */
  style?: TextStyle;
  /** For a hint about an area (long press, then drag): the rectangle it is about; x, y is then its top-centre. */
  area?: Rect;
}

/**
 * A change the person made with the select tool: an element of the design
 * moved, scaled or turned. It is an intent, not an edit: the design itself is
 * untouched until a commit, when the agent reads it, tidies it and works it in.
 */
export interface Move {
  /** The element's id in the design. */
  id: string;
  tag: string;
  /** The element's markup before the change, shortened. */
  snippet: string;
  /** Where the element sat on the board before the change. */
  box: Rect;
  /** The whole change so far, in board pixels: [a, b, c, d, e, f] (an SVG matrix). */
  m: [number, number, number, number, number, number];
}

/**
 * A copy of a part of the design, made with the select tool's duplicate: a new element,
 * added to the design on the next commit. Where it sits is its entry in
 * `moves` (under the copy's own id).
 */
export interface Copy {
  /** The new element's id (unique in the design). */
  id: string;
  /** The part of the design it was copied from. */
  srcId: string;
}

/** A change of stacking order made with the select tool: parts brought forward or sent back among their neighbours. */
export interface Restack {
  ids: string[];
  op: "front" | "back" | "forward" | "backward";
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

/**
 * One entry of the change log: a commit. It holds only what changed since the
 * previous commit, as edits by element id; applying every commit's delta in
 * order, from nothing, gives the current design. `rewrite` is the whole
 * design, kept only when the change cannot be said as edits.
 */
export interface Commit {
  id: string;
  createdAt: number;
  delta: PatchOp[];
  rewrite?: string;
  /** Why the whole design is kept instead of edits (absent for a deliberate fresh start). */
  why?: string;
  /** A deliberate fresh start (the board had no design), not a fallback. */
  fresh?: boolean;
  /** The design's root element (size, viewBox) at this commit: the frame the delta applies in. */
  root: string;
  /** Where the design sat on the board at this commit. */
  rect?: Rect;
  summary: string;
  answers: { text: string; answer: string }[];
  /** Applied again after an earlier commit was removed, and reworked by the agent to fit. */
  adapted?: boolean;
}

/** A commit that no longer fits as it was, to be done again on the design that is left. */
export interface Replay {
  /** What the commit said it did. */
  summary: string;
  /** Its edits: an element added (no `before`), removed (no `after`) or changed. */
  changes: { id: string; parent: string; before?: string; after?: string }[];
  /** Why it could not simply be applied again. */
  misfits: string[];
}

/** An element of the design the person erased: a pending removal, until the agent applies it. */
export interface Removal {
  id: string;
  tag: string;
  snippet: string;
  /** Where the element sits on the board. */
  box: Rect;
}

/**
 * The board has two layers. The persistent layer is the design, kept by the
 * agent. The changes layer is everything the person has done since the last
 * design: additions (strokes, text boxes, hints) and removals (erased design
 * elements). Generating applies the changes to the design, which persists them.
 */
export interface Board {
  /** General context for the whole board, written by the person. */
  context: string;
  /** How far Claude should go when it transforms the board (level of interpretation), written by the person. */
  style?: string;
  /** Persistent layer. */
  design: Design | null;
  /** What the person calls this board. */
  name?: string;
  /** The vault entry this board was last saved as, if any. */
  vaultId?: string;
  /** Every commit, oldest first. */
  history?: Commit[];
  /** Changes layer: additions. */
  strokes: Stroke[];
  notes: Note[];
  /** Changes layer: removals from the design. */
  removals: Removal[];
  /** Changes layer: parts of the design moved, scaled or turned with the select tool. */
  moves?: Move[];
  /** Changes layer: stacking-order changes made with the select tool, in the order they were made. */
  order?: Restack[];
  /** Changes layer: parts duplicated with the select tool, to be added to the design. */
  copies?: Copy[];
}

export type Tool = "pen" | "eraser" | "pan" | "text" | "select";

/** Which layer the eraser works on. */
export type EraserLayer = "changes" | "design";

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
    /** For a text box: the typography the person chose, sizes in image pixels. */
    typography?: string;
    /** For a hint about an area: the rectangle, in image pixels. */
    area?: Rect;
    /** For a hint on a design: the element under its pointed spot. */
    target?: HintTarget | null;
  }[];
  /** Parts of the previous design the person moved, scaled or turned (positions in image pixels). */
  moves?: {
    id: string;
    tag: string;
    snippet: string;
    from: Rect;
    to: Rect;
    /** How far the centre travelled, the size factor and the turn in degrees (clockwise). */
    dx: number;
    dy: number;
    scale: number;
    /** Set when the part was stretched in one dimension more than the other: the factor along its own height (scale is along its width). */
    scaleY?: number;
    /** Set when the part was mirrored: across the vertical axis (left-right) or the horizontal one (up-down). */
    flip?: "horizontal" | "vertical";
    turn: number;
  }[];
  /** Copies of parts the person duplicated: new elements to add to the design (positions in image pixels). */
  additions?: { id: string; copyOf: string; tag: string; snippet: string; at: Rect }[];
  /** Parts of the previous design whose stacking order the person changed, in the order they did it. */
  order?: { op: Restack["op"]; ids: string[] }[];
  /** Elements of the previous design the person erased: they must be gone from the new design. */
  removals: { id: string; tag: string; snippet: string }[];
  /** The board's general context text. */
  brief: string;
  /** The person's profile (preferences and instructions), for every board. */
  profile?: string;
  /** The design being iterated on, and where it sits in the sketch image (image pixels). */
  previous: { svg: string; x: number; y: number; w: number; h: number } | null;
  /**
   * True when the new marks all lie inside the previous design, so the agent
   * may answer with edits to it (patch) instead of the whole SVG.
   */
  patchable: boolean;
  /** Set when there is nothing new on the board: an earlier commit is being applied again. */
  replay?: Replay;
}

export interface DesignResponse {
  /** The whole new design; empty when the answer is a patch. */
  svg: string;
  /** Edits to the previous design; empty when the answer is a whole SVG. */
  patch: PatchOp[];
  summary: string;
  answers: { n: number; answer: string }[];
}
