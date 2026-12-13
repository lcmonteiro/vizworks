import type { CSSProperties } from "react";
import type { TextStyle } from "./types";

/** The few typefaces on offer: system stacks, so they look right everywhere without loading fonts. */
export const FONTS: Record<TextStyle["font"], { label: string; css: string }> = {
  sans: { label: "Sans", css: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
  serif: { label: "Serif", css: "Georgia, 'Times New Roman', serif" },
  hand: { label: "Handwriting", css: "'Segoe Print', 'Bradley Hand', 'Chalkboard SE', 'Comic Sans MS', cursive" },
};

/** Boards saved with a font that is no longer offered fall back to sans. */
const fontOf = (style: TextStyle) => FONTS[style.font] ?? FONTS.sans;

export const FONT_IDS = Object.keys(FONTS) as TextStyle["font"][];
export const TEXT_SIZES: { size: number; label: string }[] = [
  { size: 14, label: "Small" },
  { size: 18, label: "Medium" },
  { size: 28, label: "Large" },
  { size: 44, label: "Huge" },
];
export const DEFAULT_TEXT_STYLE: TextStyle = { font: "sans", bold: false, italic: false, size: 18 };
export const TEXT_LINE_HEIGHT = 1.3;

export function textCss(style: TextStyle): CSSProperties {
  return {
    fontFamily: fontOf(style).css,
    fontWeight: style.bold ? 700 : 400,
    fontStyle: style.italic ? "italic" : "normal",
    fontSize: style.size,
    lineHeight: TEXT_LINE_HEIGHT,
  };
}

/** The same style as a canvas font string, at a scale. */
export function canvasFont(style: TextStyle, scale = 1): string {
  return `${style.italic ? "italic " : ""}${style.bold ? "bold " : ""}${style.size * scale}px ${fontOf(style).css}`;
}

/** A short plain-words description of a style, for the agent. */
export function describeStyle(style: TextStyle, scale = 1): string {
  const looks = [fontOf(style).label.toLowerCase(), style.bold && "bold", style.italic && "italic"].filter(Boolean);
  return `${looks.join(" ")}, about ${Math.round(style.size * scale)}px tall`;
}

/** Text boxes grow with their text, from a small minimum up to this width, then wrap. */
export const TEXT_PLACEHOLDER = "Text";
export const TEXT_MIN_WIDTH = 56;
export const TEXT_MAX_WIDTH = 420;
/** Horizontal padding of the text inside a box, plus its frame and a little room for the caret. */
const TEXT_SIDE = 8 * 2 + 3 + 4;

let measuring: CanvasRenderingContext2D | null = null;
const measurer = () => (measuring ??= document.createElement("canvas").getContext("2d")!);

/** How a text box lays its words out: the wrapped lines and the box width that fits them. */
export function layoutText(text: string, style: TextStyle): { lines: string[]; width: number } {
  const ctx = measurer();
  ctx.font = canvasFont(style);
  const inner = TEXT_MAX_WIDTH - TEXT_SIDE;
  const lines: string[] = [];
  let widest = 0;
  const push = (line: string) => {
    lines.push(line);
    widest = Math.max(widest, ctx.measureText(line).width);
  };
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/ +/)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= inner || !line) {
        line = next;
        // A single word wider than the box breaks where it no longer fits.
        while (ctx.measureText(line).width > inner && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > inner) cut--;
          push(line.slice(0, cut));
          line = line.slice(cut);
        }
      } else {
        push(line);
        line = word;
      }
    }
    push(line);
  }
  // An empty box is as wide as its placeholder.
  if (!text) widest = ctx.measureText(TEXT_PLACEHOLDER).width;
  return { lines, width: Math.min(TEXT_MAX_WIDTH, Math.max(TEXT_MIN_WIDTH, Math.ceil(widest) + TEXT_SIDE)) };
}
