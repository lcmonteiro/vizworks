import { inArtifact } from "../agent";
import { download } from "../domain/snapshot";
import type { Board } from "../domain/types";
import { deltaThumb, describeDelta } from "../domain/designDelta";
import { AnswersList } from "./AnswersList";

interface Props {
  board: Board;
  showDesign: boolean;
  setShowDesign: (v: boolean) => void;
  designOpacity: number;
  setDesignOpacity: (v: number) => void;
  copied: string | null;
  copy: (what: string, text: string) => void;
  onExportBrief: () => void;
  onDiscardDesign: () => void;
  onClose: () => void;
  /** The commit the board is showing at its point in time, if any. */
  viewing: number | null;
  onView: (k: number | null) => void;
}

/** Side panel: every commit, the current design and ways to take the work elsewhere. */
export function ChangeLog({
  board, showDesign, setShowDesign, designOpacity, setDesignOpacity, copied, copy, onExportBrief, onDiscardDesign, onClose, viewing, onView,
}: Props) {
  const design = board.design;
  const history = board.history ?? [];
  return (
    <aside className="panel">
      <div className="panel-head">
        <h2>Change log</h2>
        <button title="Close panel" onClick={onClose}>×</button>
      </div>

      {design && (
        <section>
          <h3>Current design</h3>
          <img
            className="preview"
            alt="Design preview"
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(design.svg)}`}
          />
          {design.summary && <p>{design.summary}</p>}
          <label className="row">
            <input type="checkbox" checked={showDesign} onChange={(e) => setShowDesign(e.target.checked)} />
            Show on board
          </label>
          <label className="row">
            Opacity
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={designOpacity}
              onChange={(e) => setDesignOpacity(Number(e.target.value))}
            />
          </label>
          <div className="buttons">
            {inArtifact ? (
              <button onClick={() => copy("svg", design.svg)}>{copied === "svg" ? "Copied" : "Copy SVG"}</button>
            ) : (
              <button
                onClick={() =>
                  download("vizworks-design.svg", URL.createObjectURL(new Blob([design.svg], { type: "image/svg+xml" })))
                }
              >
                Download SVG
              </button>
            )}
            <button onClick={onDiscardDesign}>Discard design</button>
          </div>
        </section>
      )}

      <section>
        <h3>Commits</h3>
        {history.length > 0 && <p className="muted">Each commit shows only what it changed. All of them added up make the current design.</p>}
        {history.length === 0 ? (
          <p className="muted">Nothing committed yet. Sketch, add hints, then press Commit.</p>
        ) : (
          <ol className="commits">
            {[...history].map((c, k) => k).reverse().map((k) => {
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
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onView(on ? null : k))}
                >
                  <div className="head"><b>#{k + 1}</b> <span className="muted">{new Date(c.createdAt).toLocaleString()}</span></div>
                  {c.summary && <p>{c.summary}</p>}
                  <img
                    className="preview"
                    alt={`Changes in commit ${k + 1}`}
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(deltaThumb(c))}`}
                  />
                  <ul className="delta">
                    {describeDelta(c).map((line, j) => <li key={j}>{line}</li>)}
                  </ul>
                  {c.answers.length > 0 && <AnswersList answers={c.answers} />}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section>
        <h3>Hand off elsewhere</h3>
        <p className="muted">
          {inArtifact
            ? "Copy a JSON brief with every note and its position, for any other agent."
            : "Download the sketch as a PNG plus a JSON brief with every note, for any other agent."}
        </p>
        <button disabled={board.strokes.length === 0 && board.notes.length === 0} onClick={onExportBrief}>
          {inArtifact ? (copied === "brief" ? "Copied" : "Copy brief") : "Export sketch + brief"}
        </button>
      </section>
    </aside>
  );
}
