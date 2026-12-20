import { useState } from "react";
import { produceDesign } from "../agent/designFlow";
import type { DesignAgent } from "../agent";
import { commitDelta, emptyLike } from "../domain/designDelta";
import { snapshot } from "../domain/snapshot";
import { recordCommitTime } from "../state/commitTimes";
import type { Board } from "../domain/types";

export type Status = { state: "idle" } | { state: "busy" } | { state: "done" } | { state: "error"; message: string };

/** The generate flow: snapshot the board, ask the agent, and replace the sketch with the design. */
export function useGenerate(
  agent: DesignAgent,
  board: Board,
  update: (fn: (b: Board) => Board, record?: boolean) => void,
  onDone: (answerCount: number) => void,
) {
  const [status, setStatus] = useState<Status>({ state: "idle" });

  const generate = async () => {
    const snap = await snapshot(board);
    if (!snap) return;
    setStatus({ state: "busy" });
    const t0 = Date.now();
    try {
      const { svg, data } = await produceDesign(agent, board, snap);
      // The agent's replies, tied to the hint each one answers (by its number).
      const answers = (data.answers ?? []).flatMap((a) => {
        const hint = board.notes[a.n - 1];
        return hint ? [{ text: hint.text, answer: a.answer }] : [];
      });
      // The sketch and hints have done their job: leave just the design on the board.
      update((b) => ({
        ...b,
        history: [
          ...(b.history ?? []),
          {
            id: crypto.randomUUID(),
            createdAt: Date.now(),
            // With no design on the board the log restarts: the new design replaces whatever the earlier deltas built.
            ...(!b.design && (b.history?.length ?? 0) > 0 ? { delta: [], rewrite: svg, root: emptyLike(svg), fresh: true } : commitDelta(b.design?.svg ?? null, svg)),
            rect: snap.rect,
            summary: data.summary ?? "",
            answers,
          },
        ],
        design: { svg, summary: data.summary ?? "", rect: snap.rect, createdAt: Date.now(), answers },
        // The changes layer has been applied to the persistent layer: start the next round clean.
        strokes: [],
        notes: [],
        removals: [],
        moves: [],
        order: [],
        copies: [],
      }));
      onDone(answers.length);
      recordCommitTime((Date.now() - t0) / 1000);
      // Let the progress bar fill up before the pop-up goes away.
      setStatus({ state: "done" });
      setTimeout(() => setStatus((s) => (s.state === "done" ? { state: "idle" } : s)), 800);
    } catch (err) {
      setStatus({ state: "error", message: (err as Error).message });
    }
  };

  return { status, setStatus, generate };
}
