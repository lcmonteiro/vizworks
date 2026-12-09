import { useState } from "react";

/** Copy text and flag what was copied for a moment; `onBlocked` runs if the browser refuses. */
export function useClipboard(onBlocked: () => void) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      onBlocked();
    }
  };
  return { copied, copy };
}
