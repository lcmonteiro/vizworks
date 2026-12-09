import { useState } from "react";

/** The board's brief: what it is about, in the person's words. */
export function BriefBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="context">
      <button className={value.trim() ? "filled" : ""} onClick={() => setOpen((o) => !o)}>
        Brief{value.trim() ? " •" : ""}
      </button>
      {open && (
        <textarea
          autoFocus
          rows={4}
          value={value}
          placeholder="What is this board about? e.g. A landing page for a coffee shop, warm and minimal, for people in a hurry."
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
