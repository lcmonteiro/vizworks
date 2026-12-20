import type { Tool } from "../domain/types";
import { PEN_COLORS } from "../theme/palette";
import type { IconName } from "./icons";

export const COLORS: string[] = PEN_COLORS.map((p) => p.id);
export const WIDTHS = [2, 4, 8];
export const ERASER_SIZES = [8, 16, 32];
export const TOOLS: { id: Tool; label: string; key: string; icon: IconName }[] = [
  { id: "eraser", label: "Eraser", key: "e", icon: "eraser" },
  { id: "pen", label: "Pencil", key: "p", icon: "pencil" },
  { id: "text", label: "Text: tap where it goes", key: "t", icon: "text" },
  { id: "select", label: "Select: pick parts of the design, then move, scale, turn or delete them", key: "s", icon: "pointer" },
  { id: "pan", label: "Eye: look around and zoom, hold a spot to leave a hint, or keep dragging to box an area (or hold Space)", key: "v", icon: "eye" },
];
