import { DEFAULT_TEXT_STYLE, TEXT_LINE_HEIGHT, canvasFont, describeStyle } from "./textStyle";
import { BUBBLE_LEFT, contentBounds, NOTE_WIDTH, noteHeight, noteRect, strokeBounds, TAIL, union } from "./geometry";
import { hitTarget } from "./svgTools";
import type { Board, DesignRequest, Rect } from "./types";

const contains = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

export const HINT_COLOR = "#e0569b";

/** Largest side we send to the model; bigger images are downscaled by the API anyway. */
const MAX_SIDE = 1568;

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > maxWidth && line) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

export interface Snapshot {
  canvas: HTMLCanvasElement;
  rect: Rect;
  /** The PNG as base64, even when the request leaves it out. */
  fullImage: string;
  request: Omit<DesignRequest, "brief">;
}

function loadSvg(svg: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

/**
 * Renders the sketch (strokes plus numbered note cards) to a PNG, and lists
 * the notes with their numbers and positions in that image, so the agent can
 * tie each note to the part of the drawing it sits next to. When there is a
 * design already, it is drawn underneath, so new marks read as edits to it.
 */
export async function snapshot(board: Board): Promise<Snapshot | null> {
  const content = contentBounds(board.strokes, board.notes);
  const design = board.design;
  // What belongs to the design itself: strokes, text boxes and the spot each hint
  // points at (the hint bubbles are only chrome and may stick out).
  let marks: Rect | null = null;
  for (const s of board.strokes) marks = union(marks, strokeBounds(s));
  for (const n of board.notes) marks = union(marks, n.intent === "hint" ? { x: n.x, y: n.y, w: 0, h: 0 } : noteRect(n));
  // When every mark is inside the design, keep its frame, so the agent can edit it in place.
  const patchable = !!design && (!marks || contains(design.rect, marks));
  const rect = design ? (patchable ? design.rect : union(content, design.rect)) : content;
  if (!rect) return null;
  const scale = Math.min(1, MAX_SIDE / Math.max(rect.w, rect.h));
  const width = Math.round(rect.w * scale);
  const height = Math.round(rect.h * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);

  if (design) {
    const img = await loadSvg(design.svg);
    if (img) ctx.drawImage(img, design.rect.x, design.rect.y, design.rect.w, design.rect.h);
    // Erased elements, marked in red, so the picture shows what is to go.
    for (const r of board.removals) {
      ctx.save();
      ctx.fillStyle = "rgba(229, 72, 77, 0.18)";
      ctx.strokeStyle = "#e5484d";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.fillRect(r.box.x, r.box.y, r.box.w, r.box.h);
      ctx.strokeRect(r.box.x, r.box.y, r.box.w, r.box.h);
      ctx.restore();
    }
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const s of board.strokes) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.beginPath();
    s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (s.points.length === 1) ctx.lineTo(s.points[0][0] + 0.01, s.points[0][1]);
    ctx.stroke();
  }

  const notes = board.notes.map((note, i) => {
    const n = i + 1;
    const h = noteHeight(note);
    if (note.intent === "text") {
      // A plain text box: dashed outline, dark text, tiny number for reference.
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "#b5b3ac";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(note.x, note.y, NOTE_WIDTH, h, 6);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "#8a8a85";
      ctx.font = "bold 11px system-ui, sans-serif";
      ctx.fillText(`#${n}`, note.x, note.y - 4);
      const st = note.style ?? DEFAULT_TEXT_STYLE;
      const lh = st.size * TEXT_LINE_HEIGHT;
      ctx.fillStyle = "#222";
      ctx.font = canvasFont(st);
      ctx.textBaseline = "top";
      wrap(ctx, note.text, NOTE_WIDTH - 16).forEach((line, li) =>
        ctx.fillText(line, note.x + 8, note.y + 6 + li * lh + (lh - st.size) / 2),
      );
      ctx.textBaseline = "alphabetic";
    } else {
      // A speech bubble whose tail tip is the spot the hint is about.
      const bx = note.x - BUBBLE_LEFT;
      const by = note.y - TAIL - h;
      ctx.fillStyle = "#fff8fb";
      ctx.strokeStyle = HINT_COLOR;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(bx, by, NOTE_WIDTH, h, 10);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(bx + 8, by + h);
      ctx.lineTo(note.x, note.y);
      ctx.lineTo(bx + 32, by + h);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fff8fb";
      ctx.fillRect(bx + 10, by + h - 2, 20, 4); // hide the bubble outline under the tail
      ctx.fillStyle = HINT_COLOR;
      ctx.beginPath();
      ctx.arc(note.x, note.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "bold 11px system-ui, sans-serif";
      ctx.fillText(`#${n}`, bx + 10, by + 15);
      ctx.fillStyle = "#222";
      ctx.font = "14px system-ui, sans-serif";
      wrap(ctx, note.text, NOTE_WIDTH - 20).forEach((line, li) =>
        ctx.fillText(line, bx + 10, by + 32 + li * 18),
      );
    }
    // For a hint on a design, name the element under the spot it points at.
    const target =
      design && note.intent === "hint"
        ? hitTarget(design.svg, (note.x - design.rect.x) / design.rect.w, (note.y - design.rect.y) / design.rect.h)
        : undefined;
    return {
      n,
      intent: note.intent,
      text: note.text,
      x: Math.round((note.x - rect.x) * scale),
      y: Math.round((note.y - rect.y) * scale),
      ...(target !== undefined ? { target } : {}),
      ...(note.intent === "text" ? { typography: describeStyle(note.style ?? DEFAULT_TEXT_STYLE, scale) } : {}),
    };
  });

  // The picture is only needed when there is something to see that the text
  // does not already say: a first sketch, new strokes, text boxes, or a hint
  // that is not tied to an element of the design.
  const needsImage =
    !design ||
    !patchable ||
    board.strokes.length > 0 ||
    board.notes.some((n) => n.intent === "text") ||
    notes.some((n) => n.intent === "hint" && !n.target);

  const image = canvas.toDataURL("image/png").split(",")[1];
  const previous = design && {
    svg: design.svg,
    x: Math.round((design.rect.x - rect.x) * scale),
    y: Math.round((design.rect.y - rect.y) * scale),
    w: Math.round(design.rect.w * scale),
    h: Math.round(design.rect.h * scale),
  };
  const removals = board.removals.map(({ id, tag, snippet }) => ({ id, tag, snippet }));
  return { canvas, rect, fullImage: image, request: { image: needsImage ? image : null, width, height, notes, removals, previous, patchable } };
}

export function download(filename: string, href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.click();
}
