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
