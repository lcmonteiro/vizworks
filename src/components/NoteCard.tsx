import { useEffect, useLayoutEffect, useRef } from "react";
import { BUBBLE_LEFT, noteWidth, NOTE_WIDTH, TAIL } from "../domain/geometry";
import { DEFAULT_TEXT_STYLE, TEXT_PLACEHOLDER, textCss } from "../domain/textStyle";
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
}

export function NoteCard({ note, selected, autoFocus, onFocused, onDragStart, onSelect, onEditStart, onChange, onDelete, onEmptyBlur }: NoteProps) {
  const text = useRef<HTMLTextAreaElement>(null);
  const editing = useRef(false);
  const isText = note.intent === "text";

  useLayoutEffect(() => {
    const t = text.current!;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
  }, [note.text]);

  useEffect(() => {
    if (autoFocus) {
      text.current!.focus();
      onFocused();
    }
  }, [autoFocus, onFocused]);

  const field = (
    <textarea
      ref={text}
      rows={1}
      value={note.text}
      style={isText ? textCss(note.style ?? DEFAULT_TEXT_STYLE) : undefined}
      placeholder={
        isText ? TEXT_PLACEHOLDER : "Hint for the agent about this spot… e.g. make this a circle"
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
        className={`note text-box${selected ? " selected" : ""}`}
        style={{ left: note.x, top: note.y, width: noteWidth(note) }}
        onPointerDown={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        // Double-clicking a note edits it; it must not toggle the board's mode.
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {/* A ring just outside the frame: grab it anywhere to move the box. */}
        <div className="drag-edge" onPointerDown={onDragStart} />
        <div className="text-bar">
          <span className="grip" title="Drag to move" onPointerDown={onDragStart}>⠿</span>
          <button
            title="Delete text"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onDelete}
          >
            ×
          </button>
        </div>
        {field}
      </div>
    );
  }

  // A hint: a speech bubble above the spot it points at, tail down to the pin.
  return (
    <>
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
