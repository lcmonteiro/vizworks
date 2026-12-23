import { deltaThumb, describeDelta } from "../domain/designDelta";
import type { ReplayProgress } from "../domain/replay";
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
  /** A removal under way: the log shows the commits as they come back. */
  replay: ReplayProgress | null;
  /** A commit or a removal is under way: the log cannot be changed. */
  busy: boolean;
  /** Nothing on the board: clearing does nothing. */
  empty: boolean;
  /** Wipe the board (sketch, notes, design and commits); Ctrl+Z brings it back. */
  onClear: () => void;
}

/** Side panel: the commits, each with only what it changed. */
export function ChangeLog({ board, svg, copied, copy, onClose, viewing, onView, onResetHead, onRemove, replay, busy, empty, onClear }: Props) {
  const history = replay ? replay.done : board.history ?? [];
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
        {replay && <p className="muted" role="status">Removing commit #{replay.removed}…</p>}
        {history.length === 0 && !replay ? (
          <p className="muted">Nothing committed yet. Sketch, add hints, then press Commit.</p>
        ) : (
          <ol className="commits">
            {replay?.working && (
              <li key={replay.working.id} className="working" aria-busy>
                <div className="head">
                  <span className="spinner" aria-hidden /> <b>#{history.length + 1}</b>{" "}
                  <span className="muted">{replay.adapting ? "Claude is adapting it…" : "Applying again…"}</span>
                </div>
                <div className="shimmer" aria-hidden />
                {replay.working.summary && <p>{replay.working.summary}</p>}
              </li>
            )}
            {history.map((_, k) => k).reverse().map((k) => {
              const c = history[k];
              const on = !replay && viewing === k;
              return (
                <li
                  key={c.id}
                  className={on ? "on" : ""}
                  role="button"
                  tabIndex={0}
                  aria-pressed={on}
                  title={on ? "Back to the latest design" : "Show the board as of this commit"}
                  onClick={() => !replay && onView(on ? null : k)}
                  onKeyDown={(e) => !replay && e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onView(on ? null : k))}
                >
                  <div className="head"><b>#{k + 1}</b> <span className="muted">{new Date(c.createdAt).toLocaleString()}{c.adapted ? " · adapted" : ""}</span></div>
                  <img
                    className="preview"
                    alt={`Changes in commit ${k + 1}`}
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(deltaThumb(history, k))}`}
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
