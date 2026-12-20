import { useEffect } from "react";
import { ZOOM_STEP } from "../domain/camera";
import type { Tool } from "../domain/types";

interface Shortcuts {
  undo: () => void;
  redo: () => void;
  deleteSelected: () => void;
  clearSelection: () => void;
  chooseTool: (t: Tool) => void;
  /** Tool picked by a bare key, if any. */
  toolForKey: (key: string) => Tool | undefined;
  fit: () => void;
  zoomBy: (factor: number) => void;
  /** Copy and paste of picked parts (only given while the select tool is on). */
  copy?: () => void;
  paste?: () => void;
}

/** Window-level keyboard shortcuts; they stay out of the way while typing. */
export function useKeyboardShortcuts(s: Shortcuts) {
  const { undo, redo, deleteSelected, clearSelection, chooseTool, toolForKey, fit, zoomBy, copy, paste } = s;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === "c" && copy) {
        e.preventDefault();
        copy();
      } else if (mod && e.key.toLowerCase() === "v" && paste) {
        e.preventDefault();
        paste();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        deleteSelected();
      } else if (e.key === "Escape") {
        clearSelection();
      } else if (!mod) {
        const tool = toolForKey(e.key.toLowerCase());
        if (tool) chooseTool(tool);
        if (e.key === "1") fit();
        if (e.key === "+" || e.key === "=") zoomBy(ZOOM_STEP);
        if (e.key === "-") zoomBy(1 / ZOOM_STEP);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, deleteSelected, clearSelection, chooseTool, toolForKey, fit, zoomBy, copy, paste]);
}
