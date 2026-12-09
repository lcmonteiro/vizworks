import type { Camera } from "../domain/camera";
import type { EraserLayer, TextStyle, Tool } from "../domain/types";
import { FONT_IDS, FONTS, TEXT_SIZES } from "../domain/textStyle";
import { Icon } from "./icons";
import { COLORS, ERASER_SIZES, TOOLS, WIDTHS } from "./toolbarConfig";

interface Props {
  tool: Tool;
  chooseTool: (t: Tool) => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  /** Nothing on the board: clearing does nothing. */
  empty: boolean;
  onClear: () => void;
  hasContent: boolean;
  hasDesign: boolean;
  busy: boolean;
  onGenerate: () => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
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
}

export function Toolbar({
  tool, chooseTool, canUndo, canRedo, undo, redo, empty, onClear, hasContent, hasDesign, busy, onGenerate,
  panelOpen, onTogglePanel, color, setColor, width, setWidth, eraserSize, setEraserSize, eraserLayer,
  setEraserLayer, shownStyle, changeStyle, camera, zoomBy, fit,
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
      <button
        title="Clear board"
        disabled={empty}
        onClick={onClear}
      >
        <Icon name="trash" />
      </button>
      <span className="sep" />
      <button
        className="generate"
        title="Ask the agent to design from your sketch and notes"
        disabled={busy || !hasContent}
        onClick={onGenerate}
      >
        <Icon name="spark" size={16} />
        {busy ? "Designing…" : hasDesign ? "Update design" : "Generate design"}
      </button>
      <button className={panelOpen ? "on" : ""} title="Design, answers and export" onClick={onTogglePanel}>
        <Icon name="panel" />
      </button>
      </div>
      {/* Options belong to the selected tool and only show while it is selected. */}
      {tool === "pen" && (
        <div className="bar-row options">
          {COLORS.map((c) => (
            <button
              key={c}
              className={`swatch${color === c ? " on" : ""}`}
              style={{ background: c }}
              title={c}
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
            title={hasDesign ? "Erase parts of the design: they are marked, and removed when you generate" : "No design yet"}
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
      {tool === "pan" && (
        <div className="bar-row options">
          <button title="Zoom out (-)" onClick={() => zoomBy(0.8)}><Icon name="minus" /></button>
          <span className="zoom" title="Zoom">{Math.round(camera.zoom * 100)}%</span>
          <button title="Zoom in (+)" onClick={() => zoomBy(1.25)}><Icon name="plus" /></button>
          <span className="sep" />
          <button className="text-btn" title="Fit to drawing (1)" onClick={fit}><Icon name="fit" size={18} />Fit to drawing</button>
        </div>
      )}
    </div>
  );
}
