import type { Design } from "../domain/types";
import { AnswersList } from "./AnswersList";

/** The agent's replies over the board after a design, until dismissed. */
export function AnswersCard({ design, onClose }: { design: Design; onClose: () => void }) {
  return (
    <div className="answers-card">
      <button className="close" title="Close" onClick={onClose}>×</button>
      {design.summary && <p className="summary">{design.summary}</p>}
      <AnswersList answers={design.answers ?? []} />
    </div>
  );
}
