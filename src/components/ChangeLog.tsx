import { deltaThumb, describeDelta } from "../domain/designDelta";
import type { Board } from "../domain/types";
import { AnswersList } from "./AnswersList";
import { Icon } from "./icons";

interface Props {
  board: Board;
  /** The design to copy: the chosen commit's, or the latest. */
  svg: string | null;
  copied: string | null;
  copy: (what: string, text: string) => void;
  onClose: () => void;
  /** The commit the board is showing at its point in time, if any. */
  viewing: number | null;
  onView: (k: number | null) => void;
  /** Drop every commit after this one: the design goes back to it. */
  onResetHead: (k: number) => void;
  /** Drop just this commit's changes and apply the later ones again. */
  onRemove: (k: number) => void;
  /** A commit or a removal is under way: the log cannot be changed. */
  busy: boolean;
  /** Nothing on the board: clearing does nothing. */
  empty: boolean;
  /** Wipe the board (sketch, notes, design and commits); Ctrl+Z brings it back. */
  onClear: () => void;
}

/** Side panel: the commits, each with only what it changed. */
export function ChangeLog({ board, svg, copied, copy, onClose, viewing, onView, onResetHead, onRemove, busy, empty, onClear }: Props) {
  const history = board.history ?? [];
  return (
    <aside className="panel change-panel">
      <div className="panel-head">
        <h2>Change log</h2>
        <div className="head-actions">
          <button className="icon-head" title="Clear board (Ctrl+Z brings it back)" aria-label="Clear board" disabled={empty || busy} onClick={onClear}>
            <Icon name="trash" size={15} />
          </button>
          <button title="Close panel" onClick={onClose}>×</button>
        </div>
      </div>

      {svg && (
        <div className="row-buttons">
          <button onClick={() => copy("svg", svg)}>{copied === "svg" ? "Copied" : "Copy SVG"}</button>
        </div>
      )}

      <section>
        <h3>Commits</h3>
        {history.length === 0 ? (
          <p className="muted">Nothing committed yet. Sketch, add hints, then press Commit.</p>
        ) : (
          <ol className="commits">
            {history.map((_, k) => k).reverse().map((k) => {
              const c = history[k];
              const on = viewing === k;
              return (
                <li
                  key={c.id}
                  className={on ? "on" : ""}
                  role="button"
                  tabIndex={0}
                  aria-pressed={on}
                  title={on ? "Back to the latest design" : "Show the board as of this commit"}
                  onClick={() => onView(on ? null : k)}
                  onKeyDown={(e) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onView(on ? null : k))}
                >
                  <div className="head"><b>#{k + 1}</b> <span className="muted">{new Date(c.createdAt).toLocaleString()}{c.adapted ? " · adapted" : ""}</span></div>
                  <img
                    className="preview"
                    alt={`Changes in commit ${k + 1}`}
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(deltaThumb(c))}`}
                  />
                  {c.summary && <p>{c.summary}</p>}
                  <ul className="delta">
                    {describeDelta(c).map((line, j) => <li key={j}>{line}</li>)}
                  </ul>
                  {c.answers.length > 0 && <AnswersList answers={c.answers} />}
                  {on && (
                    <div className="commit-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        disabled={busy || k === history.length - 1}
                        title="Drop every commit after this one and go back to it (Ctrl+Z undoes)"
                        onClick={() => onResetHead(k)}
                      >
                        Reset
                      </button>
                      <button disabled={busy} title="Drop this commit and apply the later ones again, adapted by the agent where needed (Ctrl+Z undoes)" onClick={() => onRemove(k)}>
                        Remove
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </aside>
  );
}
