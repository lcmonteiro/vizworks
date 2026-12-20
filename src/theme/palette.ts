/**
 * Colors that cannot come from CSS: the snapshot is drawn on a canvas and sent to the model,
 * so it always uses this fixed light look, whatever theme the board is showing.
 */
export const SNAPSHOT = {
  paper: "#ffffff",
  erase: "#e5484d",
  eraseFill: "rgba(229, 72, 77, 0.18)",
  add: "#2f9e5b",
  addFill: "rgba(47, 158, 91, 0.18)",
  label: "#8a8a85",
  text: "#222",
  hint: "#e0569b",
  hintBg: "#fff8fb",
} as const;

/** Pen palette: CSS custom properties (defined per theme) and the snapshot's fixed value for each. */
export const PEN_COLORS = [
  { id: "var(--pen-1)", name: "Black", snapshot: "#1f1f1f" },
  { id: "var(--pen-2)", name: "Red", snapshot: "#e5484d" },
  { id: "var(--pen-3)", name: "Blue", snapshot: "#2f7df6" },
  { id: "var(--pen-4)", name: "Green", snapshot: "#30a46c" },
  { id: "var(--pen-5)", name: "Orange", snapshot: "#f5a524" },
] as const;

/** A stroke's color for the canvas: a pen token becomes its fixed value, a legacy hex passes through. */
export function snapshotColor(color: string): string {
  return PEN_COLORS.find((p) => p.id === color)?.snapshot ?? color;
}
