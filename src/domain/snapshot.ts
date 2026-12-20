import { DEFAULT_TEXT_STYLE, canvasFont, describeStyle } from "./textStyle";
import { BUBBLE_LEFT, contentBounds, NOTE_WIDTH, noteHeight, noteRect, strokeBounds, TAIL, textLayout, union } from "./geometry";
import { composeIntent, frameFor, hitTarget, movedBox } from "./svgTools";
import { apply, quadOf } from "./transform";
import { SNAPSHOT, snapshotColor } from "../theme/palette";
import type { Board, DesignRequest, Rect } from "./types";

const contains = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

const HINT_COLOR = SNAPSHOT.hint;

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
  const design = board.design;
  let content = contentBounds(board.strokes, board.notes);
  // A part moved past the design's edge grows the canvas.
  if (design && board.moves?.length) content = union(content, frameFor(design.rect, board.moves));
  // What belongs to the design itself: strokes, text boxes and the spot each hint
  // points at (the hint bubbles are only chrome and may stick out).
  let marks: Rect | null = null;
  for (const s of board.strokes) marks = union(marks, strokeBounds(s));
  for (const n of board.notes) marks = union(marks, n.intent === "hint" ? n.area ?? { x: n.x, y: n.y, w: 0, h: 0 } : noteRect(n));
  // When every mark is inside the design, keep its frame, so the agent can edit it in place.
  for (const mv of board.moves ?? []) marks = union(marks, movedBox(mv));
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
  ctx.fillStyle = SNAPSHOT.paper;
  ctx.fillRect(0, 0, width, height);
  ctx.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);

  if (design) {
    // The design as the person left it (moved, restacked), with the moved parts faded where they were drawn over it.
    const intent = composeIntent(design, board.moves, board.order, board.copies);
    const img = await loadSvg(intent.base);
    if (img) ctx.drawImage(img, intent.frame.x, intent.frame.y, intent.frame.w, intent.frame.h);
    if (intent.shadow) {
      const shadow = await loadSvg(intent.shadow);
      if (shadow) ctx.drawImage(shadow, design.rect.x, design.rect.y, design.rect.w, design.rect.h);
    }
    // Erased elements, marked in red, so the picture shows what is to go.
    for (const r of board.removals) {
      ctx.save();
      ctx.fillStyle = SNAPSHOT.eraseFill;
      ctx.strokeStyle = SNAPSHOT.erase;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.fillRect(r.box.x, r.box.y, r.box.w, r.box.h);
      ctx.strokeRect(r.box.x, r.box.y, r.box.w, r.box.h);
      ctx.restore();
    }
    // Pasted copies, marked in green: new parts to add to the design.
    for (const c of board.copies ?? []) {
      const mv = (board.moves ?? []).find((m) => m.id === c.id);
      if (!mv) continue;
      const r = movedBox(mv);
      ctx.save();
      ctx.fillStyle = SNAPSHOT.addFill;
      ctx.strokeStyle = SNAPSHOT.add;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.restore();
    }
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const s of board.strokes) {
    ctx.strokeStyle = snapshotColor(s.color);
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
      // Plain text: dark text and a tiny number for reference, no outline.
      const box = noteRect(note);
      ctx.fillStyle = SNAPSHOT.label;
      ctx.font = "bold 11px system-ui, sans-serif";
      ctx.fillText(`#${n}`, box.x, box.y - 4);
      const st = note.style ?? DEFAULT_TEXT_STYLE;
      const { lines, lh } = textLayout(note);
      ctx.fillStyle = SNAPSHOT.text;
      ctx.font = canvasFont(st);
      ctx.textBaseline = "top";
      ctx.textAlign = "center";
      lines.forEach((line, li) => ctx.fillText(line, box.x + box.w / 2, box.y + 6 + li * lh + (lh - st.size) / 2));
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    } else {
      // A speech bubble whose tail tip is the spot the hint is about (or the top of its area).
      if (note.area) {
        ctx.save();
        ctx.strokeStyle = HINT_COLOR;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(note.area.x, note.area.y, note.area.w, note.area.h);
        ctx.restore();
      }
      const bx = note.x - BUBBLE_LEFT;
      const by = note.y - TAIL - h;
      ctx.fillStyle = SNAPSHOT.hintBg;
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
      ctx.fillStyle = SNAPSHOT.hintBg;
      ctx.fillRect(bx + 10, by + h - 2, 20, 4); // hide the bubble outline under the tail
      ctx.fillStyle = HINT_COLOR;
      ctx.beginPath();
      ctx.arc(note.x, note.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "bold 11px system-ui, sans-serif";
      ctx.fillText(`#${n}`, bx + 10, by + 15);
      ctx.fillStyle = SNAPSHOT.text;
      ctx.font = "14px system-ui, sans-serif";
      wrap(ctx, note.text, NOTE_WIDTH - 20).forEach((line, li) =>
        ctx.fillText(line, bx + 10, by + 32 + li * 18),
      );
    }
    // For a hint on a design, name the element under the spot it points at.
    const target =
      design && note.intent === "hint"
        ? hitTarget(
            design.svg,
            ((note.area ? note.area.x + note.area.w / 2 : note.x) - design.rect.x) / design.rect.w,
            ((note.area ? note.area.y + note.area.h / 2 : note.y) - design.rect.y) / design.rect.h,
          )
        : undefined;
    return {
      n,
      intent: note.intent,
      text: note.text,
      x: Math.round((note.x - rect.x) * scale),
      y: Math.round((note.y - rect.y) * scale),
      ...(note.area
        ? {
            area: {
              x: Math.round((note.area.x - rect.x) * scale),
              y: Math.round((note.area.y - rect.y) * scale),
              w: Math.round(note.area.w * scale),
              h: Math.round(note.area.h * scale),
            },
          }
        : {}),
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
    (board.moves?.length ?? 0) > 0 ||
    (board.order?.length ?? 0) > 0 ||
    (board.copies?.length ?? 0) > 0 ||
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
  const copyIds = new Set((board.copies ?? []).map((c) => c.id));
  const px = (r: Rect): Rect => ({ x: Math.round((r.x - rect.x) * scale), y: Math.round((r.y - rect.y) * scale), w: Math.round(r.w * scale), h: Math.round(r.h * scale) });
  const additions = (board.copies ?? []).flatMap((c) => {
    const mv = (board.moves ?? []).find((m) => m.id === c.id);
    return mv ? [{ id: c.id, copyOf: c.srcId, tag: mv.tag, snippet: mv.snippet, at: px(movedBox(mv)) }] : [];
  });
  const moves = (board.moves ?? []).filter((mv) => !copyIds.has(mv.id)).map((mv) => {
    const [a, b, c, d] = mv.m;
    const mirrored = a * d - b * c < 0;
    const corners = quadOf(mv.box).map((p) => apply(mv.m, p));
    const xs = corners.map((p) => p[0]);
    const ys = corners.map((p) => p[1]);
    const to = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    const [cx, cy] = apply(mv.m, [mv.box.x + mv.box.w / 2, mv.box.y + mv.box.h / 2]);
    return {
      id: mv.id,
      tag: mv.tag,
      snippet: mv.snippet,
      from: px(mv.box),
      to: px(to),
      dx: Math.round((cx - (mv.box.x + mv.box.w / 2)) * scale),
      dy: Math.round((cy - (mv.box.y + mv.box.h / 2)) * scale),
      scale: Math.round(Math.hypot(a, b) * 100) / 100,
      ...(Math.abs(Math.hypot(c, d) - Math.hypot(a, b)) > 0.01 ? { scaleY: Math.round(Math.hypot(c, d) * 100) / 100 } : {}),
      // A mirror is said as a flip plus the turn that is left once the flip is taken out.
      ...(mirrored ? { flip: a < 0 ? ("horizontal" as const) : ("vertical" as const) } : {}),
      turn: Math.round((Math.atan2(mirrored && a < 0 ? -b : b, mirrored && a < 0 ? -a : a) * 180) / Math.PI),
    };
  });
  const removals = board.removals.map(({ id, tag, snippet }) => ({ id, tag, snippet }));
  return { canvas, rect, fullImage: image, request: { image: needsImage ? image : null, width, height, notes, removals, moves, additions, order: board.order, previous, patchable } };
}

export function download(filename: string, href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.click();
}
