import { inArtifact } from "../agent";
import { download } from "../domain/snapshot";
import type { Board } from "../domain/types";
import { deltaPreview, describeDelta } from "../domain/designDelta";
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
}

/** Side panel: every commit, the current design and ways to take the work elsewhere. */
export function ChangeLog({
  board, showDesign, setShowDesign, designOpacity, setDesignOpacity, copied, copy, onExportBrief, onDiscardDesign, onClose,
}: Props) {
  const design = board.design;
  const history = board.history ?? [];
  // The drawing frame (size, viewBox) the previews are drawn in.
  const frame = design?.svg ?? history.find((c) => c.rewrite !== undefined)?.rewrite;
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
            {[...history].reverse().map((c, i) => (
              <li key={c.id}>
                <b>#{history.length - i}</b> <span className="muted">{new Date(c.createdAt).toLocaleString()}</span>
                {c.summary && <p>{c.summary}</p>}
                {frame && (
                  <img
                    className="preview"
                    alt={`Changes in commit ${history.length - i}`}
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(deltaPreview(frame, c))}`}
                  />
                )}
                <ul className="delta">
                  {describeDelta(c).map((line, j) => <li key={j}>{line}</li>)}
                </ul>
                {c.answers.length > 0 && <AnswersList answers={c.answers} />}
              </li>
            ))}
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
