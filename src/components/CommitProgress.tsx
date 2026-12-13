import { useEffect, useState } from "react";

/** Steps shown as time passes. The agent reports no real progress, so these are an honest estimate, not a measurement. */
const PHASES: [number, string][] = [
  [0, "Reading your sketch and notes"],
  [6, "Planning the changes"],
  [14, "Drawing the design"],
  [30, "Refining the details"],
  [60, "Taking a bit longer than usual"],
];

/** How long the finished bar stays full before the toast goes away. */
const FINISH_MS = 700;

/**
 * The toast shown while a commit runs: a phase, a bar that slows as it fills, and the time spent.
 * A commit usually takes 20 to 40 seconds, so the bar is tuned to reach about 80% by then; when the
 * commit ends it fills up for a moment, so it always finishes at the end.
 */
export function CommitProgress({ busy }: { busy: boolean }) {
  const [secs, setSecs] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const [shown, setShown] = useState(busy);

  useEffect(() => {
    if (!busy) return;
    setShown(true);
    setFinishing(false);
    const t0 = Date.now();
    setSecs(0);
    const id = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(id);
  }, [busy]);

  // When the work ends, fill the bar, hold it briefly, then hide.
  useEffect(() => {
    if (busy || !shown) return;
    setFinishing(true);
    const id = setTimeout(() => setShown(false), FINISH_MS);
    return () => clearTimeout(id);
  }, [busy, shown]);

  if (!shown) return null;
  const phase = finishing ? "Done" : [...PHASES].reverse().find(([s]) => secs >= s)![1];
  const pct = finishing ? 100 : Math.round(90 * (1 - Math.exp(-secs / 22)));
  const mm = Math.floor(secs / 60);
  const ss = String(secs % 60).padStart(2, "0");
  return (
    <div className="toast commit-progress" role="status" aria-live="polite">
      <div className="cp-row">
        <span className={`cp-dot${finishing ? " done" : ""}`} aria-hidden />
        <span className="cp-phase">{phase}</span>
        <span className="cp-time">{mm}:{ss}</span>
      </div>
      <div className="cp-bar" aria-hidden><i style={{ width: `${Math.max(pct, 4)}%` }} /></div>
    </div>
  );
}
