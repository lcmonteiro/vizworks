import { useEffect, useRef, useState } from "react";
import type { DesignAgent } from "../agent";
import { describeForRefine, MAX_QUESTIONS, SKIPPED, type Refinement, type Turn } from "../domain/refine";
import { snapshot } from "../domain/snapshot";
import type { Board } from "../domain/types";

interface Props {
  board: Board;
  agent: DesignAgent;
  /** Puts the improved instructions in the box: one undo step each time. */
  onApply: (patch: Partial<Board>) => void;
  onClose: () => void;
}

/** A short conversation under the instructions box: one question at a time, with suggested answers. Each answer is worked into the text. */
export function RefineCard({ board, agent, onApply, onClose }: Props) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [step, setStep] = useState<Refinement | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [own, setOwn] = useState("");
  // The board as it is now, for replies that arrive after it changed.
  const latest = useRef(board);
  latest.current = board;
  // Only the newest request counts; closing the card drops it.
  const request = useRef(0);

  const ask = async (asked: Turn[]) => {
    const id = ++request.current;
    setTurns(asked);
    setBusy(true);
    setError("");
    try {
      const now = latest.current;
      const snap = await snapshot(now);
      const out = await agent.refine(describeForRefine(now, asked), snap?.canvas ?? null);
      if (id !== request.current) return;
      const answered = asked.length > 0 && asked[asked.length - 1].answer !== SKIPPED;
      // Text typed while Claude was thinking is the person's: it stays, and goes along with the next answer.
      if (answered && out.instructions && latest.current.context === now.context && out.instructions !== now.context) onApply({ context: out.instructions });
      setStep(asked.length >= MAX_QUESTIONS ? { ...out, question: "", options: [] } : out);
      setOwn("");
    } catch (e) {
      if (id === request.current) setError((e as Error).message);
    } finally {
      if (id === request.current) setBusy(false);
    }
  };

  useEffect(() => {
    // Deferred so a mount that is undone at once (React strict mode) asks nothing.
    const t = setTimeout(() => void ask([]));
    return () => {
      clearTimeout(t);
      request.current++;
    };
  }, []);

  const answer = (text: string) => void ask([...turns, { question: step!.question, answer: text }]);

  return (
    <div className="refine" aria-live="polite">
      {busy ? (
        <p className="refine-question muted">{turns.length ? "Updating your instructions…" : "Reading your board…"}</p>
      ) : error ? (
        <>
          <p className="refine-question">{error}</p>
          <button type="button" className="refine-option" onClick={() => void ask(turns)}>Try again</button>
        </>
      ) : step?.question ? (
        <>
          <p className="refine-question">{step.question}</p>
          {step.options.map((o) => (
            <button type="button" className="refine-option" key={o} onClick={() => answer(o)}>{o}</button>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (own.trim()) answer(own.trim());
            }}
          >
            <input aria-label="Your own answer" value={own} placeholder="Or type your own, then Enter" onChange={(e) => setOwn(e.target.value)} />
          </form>
        </>
      ) : (
        <p className="refine-question">{turns.length ? "Your instructions are ready. Ctrl+Z steps back." : "Your instructions already look clear."}</p>
      )}
      <div className="refine-foot">
        <span>{!busy && !error && step?.question ? `Question ${turns.length + 1} of up to ${MAX_QUESTIONS}` : ""}</span>
        {!busy && !error && step?.question && <button type="button" onClick={() => answer(SKIPPED)}>Skip</button>}
        <button type="button" onClick={onClose}>{busy ? "Cancel" : "Done"}</button>
      </div>
    </div>
  );
}
