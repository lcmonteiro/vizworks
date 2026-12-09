import { inArtifact } from "../agent";
import { download } from "../domain/snapshot";
import type { Board } from "../domain/types";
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

/** Side panel: the design, the agent's answers and ways to take the work elsewhere. */
export function AgentPanel({
  board, showDesign, setShowDesign, designOpacity, setDesignOpacity, copied, copy, onExportBrief, onDiscardDesign, onClose,
}: Props) {
  const design = board.design;
  const answers = design?.answers ?? [];
  return (
    <aside className="panel">
      <div className="panel-head">
        <h2>Agent</h2>
        <button title="Close panel" onClick={onClose}>×</button>
      </div>

      {design && (
        <section>
          <h3>Design</h3>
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

      {answers.length > 0 && (
        <section>
          <h3>Answers</h3>
          <AnswersList answers={answers} />
        </section>
      )}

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
