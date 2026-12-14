import { useEffect, useLayoutEffect, useRef } from "react";
import { BUBBLE_LEFT, NOTE_WIDTH, TAIL, TEXT_MAX_WIDTH } from "../domain/geometry";
import { DEFAULT_TEXT_STYLE, textCss } from "../domain/textStyle";
import type { Note } from "../domain/types";

export interface NoteProps {
  note: Note;
  selected: boolean;
  autoFocus: boolean;
  onFocused: () => void;
  onDragStart: (e: React.PointerEvent) => void;
  onSelect: () => void;
  onEditStart: () => void;
  onChange: (patch: Partial<Note>, record: boolean) => void;
  onDelete: () => void;
  onEmptyBlur: () => void;
  /** A text box can only be selected and edited with the text tool. */
  locked?: boolean;
}

export function NoteCard({ note, selected, autoFocus, onFocused, onDragStart, onSelect, onEditStart, onChange, onDelete, onEmptyBlur, locked }: NoteProps) {
  const text = useRef<HTMLTextAreaElement>(null);
  const editing = useRef(false);
  const isText = note.intent === "text";

  useLayoutEffect(() => {
    if (isText) return; // a text box sizes itself to its text (see .autosize)
    const t = text.current!;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
  }, [note.text, isText]);

  useEffect(() => {
    if (locked) text.current?.blur();
  }, [locked]);

  useEffect(() => {
    if (autoFocus) {
      text.current!.focus();
      onFocused();
    }
  }, [autoFocus, onFocused]);

  const field = (
    <textarea
      ref={text}
      data-note-id={note.id}
      rows={1}
      readOnly={locked}
      tabIndex={locked ? -1 : 0}
      value={note.text}
      placeholder={
        isText ? "Type text…" : "Hint for the agent about this spot… e.g. make this a circle"
      }
      onBlur={() => {
        editing.current = false;
        onEmptyBlur();
      }}
      onChange={(e) => {
        // One undo step per editing session, taken on the first keystroke.
        if (!editing.current) {
          onEditStart();
          editing.current = true;
        }
        onChange({ text: e.target.value }, false);
      }}
    />
  );

  if (isText) {
    return (
      <div
        className={`note text-box${selected && !locked ? " selected" : ""}${note.centered ? " centered" : ""}${locked ? " locked" : ""}`}
        style={{ left: note.x, top: note.y, maxWidth: TEXT_MAX_WIDTH }}
        onPointerDown={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        // Double-clicking a note edits it; it must not toggle the board's mode.
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <div className="text-bar">
          <span className="grip" title="Drag to move" onPointerDown={onDragStart}>⠿</span>
        </div>
        {/* Grab the edge of the box to move it. */}
        <span className="drag-edge" onPointerDown={onDragStart} />
        <div
          className="autosize"
          data-v={note.text || "Type text…"}
          style={textCss(note.style ?? DEFAULT_TEXT_STYLE)}
        >
          {field}
        </div>
      </div>
    );
  }

  // A hint: a speech bubble above the spot it points at, tail down to the pin.
  return (
    <>
      {note.area && (
        <span
          className="hint-area"
          style={{ left: note.area.x, top: note.area.y, width: note.area.w, height: note.area.h }}
        />
      )}
      <span className="pin" style={{ left: note.x, top: note.y }} />
      <div
        className={`note hint-bubble${selected ? " selected" : ""}`}
        style={{ left: note.x - BUBBLE_LEFT, top: note.y - TAIL, width: NOTE_WIDTH }}
        onPointerDown={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        // Double-clicking a note edits it; it must not toggle the board's mode.
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <div className="text-bar">
          <span className="grip" title="Drag to move" onPointerDown={onDragStart}>⠿</span>
          <button title="Delete hint" onPointerDown={(e) => e.stopPropagation()} onClick={onDelete}>
            ×
          </button>
        </div>
        {field}
      </div>
    </>
  );
}
