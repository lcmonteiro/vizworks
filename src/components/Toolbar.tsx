import { ZOOM_STEP, type Camera } from "../domain/camera";
import type { EraserLayer, TextStyle, Tool } from "../domain/types";
import { FONT_IDS, FONTS, TEXT_SIZES } from "../domain/textStyle";
import { Icon } from "./icons";
import { PEN_COLORS } from "../theme/palette";
import { ERASER_SIZES, TOOLS, WIDTHS } from "./toolbarConfig";

interface Props {
  tool: Tool;
  chooseTool: (t: Tool) => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  hasDesign: boolean;
  color: string;
  setColor: (c: string) => void;
  width: number;
  setWidth: (w: number) => void;
  eraserSize: number;
  setEraserSize: (s: number) => void;
  eraserLayer: EraserLayer;
  setEraserLayer: (l: EraserLayer) => void;
  /** Typography shown (and edited) by the text options. */
  shownStyle: TextStyle;
  changeStyle: (patch: Partial<TextStyle>) => void;
  camera: Camera;
  zoomBy: (factor: number) => void;
  fit: () => void;
  /** Select tool: how many design parts are picked, and what to do to them. */
  selectedParts: number;
  turnParts: (deg: number) => void;
  scaleParts: (factor: number) => void;
  orderParts: (op: "front" | "back" | "forward" | "backward") => void;
  deleteParts: () => void;
  copyParts: () => void;
  pasteParts: () => void;
  canPaste: boolean;
}

export function Toolbar({
  tool, chooseTool, canUndo, canRedo, undo, redo, hasDesign, color, setColor, width, setWidth, eraserSize, setEraserSize, eraserLayer,
  setEraserLayer, shownStyle, changeStyle, camera, zoomBy, fit, selectedParts, turnParts, scaleParts, orderParts, deleteParts, copyParts, pasteParts, canPaste,
}: Props) {
  return (
    <div className="toolbar">
      <div className="bar-row">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={tool === t.id ? "on" : ""}
            title={`${t.label} (${t.key.toUpperCase()})`}
            onClick={() => chooseTool(t.id)}
          >
            <Icon name={t.icon} />
          </button>
        ))}
      <span className="sep" />
      <button title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}><Icon name="undo" /></button>
      <button title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}><Icon name="redo" /></button>
      </div>
      {/* Options belong to the selected tool and only show while it is selected. */}
      {tool === "pen" && (
        <div className="bar-row options">
          {PEN_COLORS.map(({ id: c, name }) => (
            <button
              key={c}
              className={`swatch${color === c ? " on" : ""}`}
              style={{ background: c }}
              title={name}
              onClick={() => setColor(c)}
            />
          ))}
          <span className="sep" />
          {WIDTHS.map((w) => (
            <button
              key={w}
              className={`width${width === w ? " on" : ""}`}
              title={`Line ${w}px`}
              onClick={() => setWidth(w)}
            >
              <span style={{ width: w + 2, height: w + 2 }} />
            </button>
          ))}
        </div>
      )}
      {tool === "text" && (
        <div className="bar-row options">
          {FONT_IDS.map((f) => (
            <button
              key={f}
              className={`font-btn${shownStyle.font === f ? " on" : ""}`}
              style={{ fontFamily: FONTS[f].css }}
              title={FONTS[f].label}
              onClick={() => changeStyle({ font: f })}
            >
              Aa
            </button>
          ))}
          <span className="sep" />
          <button
            className={`fmt${shownStyle.bold ? " on" : ""}`}
            style={{ fontWeight: 700 }}
            title="Bold"
            onClick={() => changeStyle({ bold: !shownStyle.bold })}
          >
            B
          </button>
          <button
            className={`fmt${shownStyle.italic ? " on" : ""}`}
            style={{ fontStyle: "italic", fontFamily: "Georgia, serif" }}
            title="Italic"
            onClick={() => changeStyle({ italic: !shownStyle.italic })}
          >
            I
          </button>
          <span className="sep" />
          {TEXT_SIZES.map((z) => (
            <button
              key={z.size}
              className={`fmt${shownStyle.size === z.size ? " on" : ""}`}
              title={`${z.label} (${z.size}px)`}
              onClick={() => changeStyle({ size: z.size })}
            >
              {z.label[0]}
            </button>
          ))}
        </div>
      )}
      {tool === "eraser" && (
        <div className="bar-row options">
          <button
            className={`seg${eraserLayer === "changes" ? " on" : ""}`}
            title="Erase your own marks (strokes, and removals you marked). Nothing reaches the agent."
            onClick={() => setEraserLayer("changes")}
          >
            Changes
          </button>
          <button
            className={`seg${eraserLayer === "design" ? " on" : ""}`}
            disabled={!hasDesign}
            title={hasDesign ? "Erase parts of the design: they are marked, and removed when you commit" : "No design yet"}
            onClick={() => setEraserLayer("design")}
          >
            Design
          </button>
          <span className="sep" />
          {ERASER_SIZES.map((e) => (
            <button
              key={e}
              className={`width${eraserSize === e ? " on" : ""}`}
              title={`Eraser ${e}px`}
              onClick={() => setEraserSize(e)}
            >
              <span style={{ width: e * 0.6 + 2, height: e * 0.6 + 2 }} />
            </button>
          ))}
        </div>
      )}
      {tool === "select" && (
        <div className="bar-row options">
          {(!hasDesign || selectedParts > 0) && (
            <>
              <span className="zoom" title="Parts of the design picked">
                {!hasDesign ? "No design yet" : `${selectedParts} picked`}
              </span>
              <span className="sep" />
            </>
          )}
          <button title="Smaller (10%)" disabled={!selectedParts} onClick={() => scaleParts(1 / 1.1)}><Icon name="minus" /></button>
          <button title="Larger (10%)" disabled={!selectedParts} onClick={() => scaleParts(1.1)}><Icon name="plus" /></button>
          <button title="Turn left (15°)" disabled={!selectedParts} onClick={() => turnParts(-15)}>
            <span style={{ display: "inline-flex", transform: "scaleX(-1)" }}><Icon name="rotate" /></span>
          </button>
          <button title="Turn right (15°)" disabled={!selectedParts} onClick={() => turnParts(15)}><Icon name="rotate" /></button>
          <span className="sep" />
          <button title="Bring to front" disabled={!selectedParts} onClick={() => orderParts("front")}><Icon name="front" /></button>
          <button title="Send to back" disabled={!selectedParts} onClick={() => orderParts("back")}><Icon name="back" /></button>
          <span className="sep" />
          <button title="Copy the picked parts (Ctrl+C)" disabled={!selectedParts} onClick={copyParts}><Icon name="copy" /></button>
          <button title="Paste: a copy is added to the design when you commit (Ctrl+V)" disabled={!canPaste} onClick={pasteParts}><Icon name="paste" /></button>
          <span className="sep" />
          <button title="Delete the picked parts (Delete)" disabled={!selectedParts} onClick={deleteParts}><Icon name="trash" /></button>
        </div>
      )}
      {tool === "pan" && (
        <div className="bar-row options">
          <button title="Zoom out (-)" onClick={() => zoomBy(1 / ZOOM_STEP)}><Icon name="minus" /></button>
          <span className="zoom" title="Zoom">{Math.round(camera.zoom * 100)}%</span>
          <button title="Zoom in (+)" onClick={() => zoomBy(ZOOM_STEP)}><Icon name="plus" /></button>
          <span className="sep" />
          <button className="text-btn" title="Fit to drawing (1)" onClick={fit}><Icon name="fit" size={18} />Fit to drawing</button>
        </div>
      )}
    </div>
  );
}
