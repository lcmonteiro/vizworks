import { BUBBLE_LEFT, contentBounds, NOTE_WIDTH, noteHeight, TAIL, union } from "./geometry";
import type { Board, DesignRequest, Rect } from "./types";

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
  const rect = design ? union(content, design.rect) : content;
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
      ctx.fillStyle = "#222";
      ctx.font = "14px system-ui, sans-serif";
      wrap(ctx, note.text, NOTE_WIDTH - 16).forEach((line, li) =>
        ctx.fillText(line, note.x + 8, note.y + 20 + li * 18),
      );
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
    return {
      n,
      intent: note.intent,
      text: note.text,
      x: Math.round((note.x - rect.x) * scale),
      y: Math.round((note.y - rect.y) * scale),
    };
  });

  const image = canvas.toDataURL("image/png").split(",")[1];
  const previous = design && {
    svg: design.svg,
    x: Math.round((design.rect.x - rect.x) * scale),
    y: Math.round((design.rect.y - rect.y) * scale),
    w: Math.round(design.rect.w * scale),
    h: Math.round(design.rect.h * scale),
  };
  return { canvas, rect, request: { image, width, height, notes, previous } };
}

export function download(filename: string, href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.click();
}
