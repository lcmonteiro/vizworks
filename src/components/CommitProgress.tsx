import { useEffect, useState } from "react";
import type { ReplayProgress } from "../domain/replay";
import { expectedCommitSecs } from "../state/commitTimes";

/** Steps shown as time passes. The agent reports no real progress, so these are an honest estimate, not a measurement. */
const PHASES: [number, string][] = [
  [0, "Reading your sketch and notes"],
  [8, "Planning the changes"],
  [20, "Drawing the design"],
  [45, "Refining the details"],
  [75, "Taking a bit longer than usual"],
];

/** Whole seconds since mounted, or since `key` last changed; stands still once `stopped`. */
function useSeconds(stopped = false, key?: unknown): number {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (stopped) return;
    setSecs(0);
    const t0 = Date.now();
    const id = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(id);
  }, [stopped, key]);
  return secs;
}

/** How far through a wait of unknown length to draw a bar (0 to 0.92): about 0.85 by the typical commit time. */
const creep = (secs: number, typical: number) => 0.92 * (1 - Math.exp(-secs / (typical / 2.5)));

function ProgressToast({ phase, secs, pct }: { phase: string; secs: number; pct: number }) {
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

/**
 * The toast shown while a commit runs: a phase, a bar and the time spent. The bar is paced by how long
 * recent commits took, never claims to be done on its own, and jumps to 100% once the commit really finishes.
 */
export function CommitProgress({ done = false }: { done?: boolean }) {
  const secs = useSeconds(done);
  const [typical] = useState(expectedCommitSecs);
  const phase = done ? "Done" : [...PHASES].reverse().find(([s]) => secs >= s)![1];
  return <ProgressToast phase={phase} secs={secs} pct={done ? 100 : Math.round(100 * creep(secs, typical))} />;
}

/** The same toast while a commit is removed: here the steps are real, one for each commit applied again. */
export function RemoveProgress({ replay }: { replay: ReplayProgress }) {
  const { removed, total, done, working, adapting } = replay;
  const secs = useSeconds();
  // The bar creeps on while the agent works on one commit.
  const waited = useSeconds(!adapting, done.length);
  const [typical] = useState(expectedCommitSecs);
  const back = done.length - (removed - 1);
  const step = `${back + 1} of ${total}`;
  const phase = !working
    ? total > 0 ? "Done" : `Removing commit #${removed}`
    : adapting ? `Claude is adapting commit ${step}` : `Applying commit ${step} again`;
  const part = !working ? 1 : (back + (adapting ? creep(waited, typical) : 0)) / total;
  return <ProgressToast phase={phase} secs={secs} pct={Math.round(100 * part)} />;
}
