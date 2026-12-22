import { useEffect, useRef, useState } from "react";
import type { DesignAgent } from "../agent";
import { describeForRefine, MAX_QUESTIONS, SKIPPED, type RefineField, type Refinement, type Turn } from "../domain/refine";
import { snapshot } from "../domain/snapshot";
import type { Board } from "../domain/types";

interface Props {
  board: Board;
  /** The box this conversation is about. */
  field: RefineField;
  agent: DesignAgent;
  /** Puts the improved text in the box: one undo step each time. */
  onApply: (patch: Partial<Board>) => void;
  onClose: () => void;
  /** Keeps the finished text under a name; returns why it couldn't. Without it, nothing is offered. */
  onSave?: (label: string, text: string) => string | void;
}

/** A short conversation under a box of the board panel: one question at a time, with suggested answers. Each answer is worked into the text. */
export function RefineCard({ board, field, agent, onApply, onClose, onSave }: Props) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [step, setStep] = useState<Refinement | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [own, setOwn] = useState("");
  // The name to save under (Claude's suggestion, editable), and how saving went.
  const [label, setLabel] = useState("");
  const [saved, setSaved] = useState("");
  const [saveError, setSaveError] = useState("");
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
      const out = await agent.refine(describeForRefine(now, asked, field), snap?.canvas ?? null);
      if (id !== request.current) return;
      const answered = asked.length > 0 && asked[asked.length - 1].answer !== SKIPPED;
      // Text typed while Claude was thinking is the person's: it stays, and goes along with the next answer.
      const sent = now[field] ?? "";
      if (answered && out.text && (latest.current[field] ?? "") === sent && out.text !== sent) onApply({ [field]: out.text });
      setStep(asked.length >= MAX_QUESTIONS ? { ...out, question: "", options: [] } : out);
      setOwn("");
      if (out.label) setLabel(out.label);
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

  const finished = !busy && !error && !!step && !step.question;

  return (
    <div className="refine" aria-live="polite">
      {busy ? (
        <p className="refine-question muted">{turns.length ? "Updating your text…" : "Reading your board…"}</p>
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
        <p className="refine-question">{turns.length ? "Your text is ready. Ctrl+Z steps back." : "Your text already looks clear."}</p>
      )}
      {finished && onSave && (saved ? (
        <p className="refine-question muted">Saved as “{saved}” in your profile.</p>
      ) : (
        <form
          className="refine-save"
          onSubmit={(e) => {
            e.preventDefault();
            const name = label.trim();
            if (!name) return setSaveError("Give it a name first.");
            const why = onSave(name, (board[field] ?? "").trim());
            if (why) return setSaveError(why);
            setSaved(name);
          }}
        >
          <input aria-label="Name for this style" value={label} maxLength={24} placeholder="Name this style" onChange={(e) => { setLabel(e.target.value); setSaveError(""); }} />
          <button type="submit" className="refine-option">Save as button</button>
          {saveError && <p className="muted">{saveError}</p>}
        </form>
      ))}
      <div className="refine-foot">
        <span>{!busy && !error && step?.question ? `Question ${turns.length + 1} of up to ${MAX_QUESTIONS}` : ""}</span>
        {!busy && !error && step?.question && <button type="button" onClick={() => answer(SKIPPED)}>Skip</button>}
        {/* Stopping early still ends at the save offer. */}
        <button type="button" onClick={() => (onSave && turns.length && !busy && !error && step?.question ? setStep({ ...step, question: "", options: [] }) : onClose())}>
          {busy ? "Cancel" : finished ? "Close" : "Done"}
        </button>
      </div>
    </div>
  );
}
