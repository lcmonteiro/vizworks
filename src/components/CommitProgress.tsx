import { useEffect, useState } from "react";

/** Steps shown as time passes. The agent reports no real progress, so these are an honest estimate, not a measurement. */
const PHASES: [number, string][] = [
  [0, "Reading your sketch and notes"],
  [8, "Planning the changes"],
  [20, "Drawing the design"],
  [45, "Refining the details"],
  [75, "Taking a bit longer than usual"],
];

/** The toast shown while a commit runs: a phase, a bar that slows as it fills (it never claims to be done), and the time spent. */
export function CommitProgress() {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const id = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(id);
  }, []);
  const phase = [...PHASES].reverse().find(([s]) => secs >= s)![1];
  const pct = Math.round(92 * (1 - Math.exp(-secs / 40)));
  const mm = Math.floor(secs / 60);
  const ss = String(secs % 60).padStart(2, "0");
  return (
    <div className="toast commit-progress" role="status" aria-live="polite">
      <div className="cp-row">
        <span className="cp-dot" aria-hidden />
        <span className="cp-phase">{phase}</span>
        <span className="cp-time">{mm}:{ss}</span>
      </div>
      <div className="cp-bar" aria-hidden><i style={{ width: `${Math.max(pct, 4)}%` }} /></div>
    </div>
  );
}
