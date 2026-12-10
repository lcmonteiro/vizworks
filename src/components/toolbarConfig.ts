import type { Tool } from "../domain/types";
import type { IconName } from "./icons";

export const COLORS = ["#1f1f1f", "#e5484d", "#2f7df6", "#30a46c", "#f5a524"];
export const WIDTHS = [2, 4, 8];
export const ERASER_SIZES = [8, 16, 32];
export const TOOLS: { id: Tool; label: string; key: string; icon: IconName }[] = [
  { id: "pen", label: "Pencil", key: "p", icon: "pencil" },
  { id: "text", label: "Text: long-press where it goes", key: "t", icon: "text" },
  { id: "eraser", label: "Eraser", key: "e", icon: "eraser" },
  { id: "pan", label: "Eye: look around and zoom, hold a spot to leave a hint (or hold Space)", key: "v", icon: "eye" },
];
