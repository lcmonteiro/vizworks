import type { Design } from "../domain/types";

/** The agent's replies, each under the hint it answers. */
export function AnswersList({ answers }: { answers: Design["answers"] }) {
  return (
    <ul className="answers">
      {answers.map((a, i) => (
        <li key={i}>
          <i>{a.text}</i>
          <div>{a.answer}</div>
        </li>
      ))}
    </ul>
  );
}
