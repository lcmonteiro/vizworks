import { useEffect, useMemo, useState } from "react";
import type { Board } from "../domain/types";
import { vault, type VaultEntry } from "../state/vault";
import { Icon } from "./icons";

interface Props {
  board: Board;
  /** Name, brief and the like, changed in place (not an undo step per keystroke). */
  onEdit: (patch: Partial<Board>) => void;
  /** Replace the whole board (open or new): one undo step. */
  onReplace: (board: Board) => void;
  /** After a save: remember which vault entry this board is. */
  onSaved: (patch: Partial<Board>) => void;
  emptyBoard: Board;
}

const when = (t: number) => new Date(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/** File: this sheet (name, brief, save), and the boards saved in the vault (search, open, new, delete). */
export function BoardPanel({ board, onEdit, onReplace, onSaved, emptyBoard }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [note, setNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const refresh = () => setEntries(vault.list());
  useEffect(() => {
    if (open) refresh();
  }, [open]);

  const saved = entries.find((e) => e.id === board.vaultId);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? entries.filter((e) => `${e.name} ${e.board.context}`.toLowerCase().includes(q)) : entries;
  }, [entries, query]);

  const save = () => {
    const r = vault.save(board);
    if ("error" in r) return setNote(r.error);
    onSaved({ vaultId: r.entry.id, name: r.entry.name });
    setNote(`Saved ${when(r.entry.savedAt)}`);
    refresh();
  };

  const label = board.name?.trim() || "Untitled board";

  return (
    <div className="context board-panel">
      <button
        className="file-btn"
        aria-expanded={open}
        title="File: this sheet, and the boards you saved"
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="file" size={16} />
        <span className="file-label">File</span>
        <span className="file-name">
          {label}
          {board.context.trim() ? " •" : ""}
        </span>
      </button>

      {open && (
        <div className="card">
          <section>
            <h3>This sheet</h3>
            <label className="field">
              Board name
              <input
                value={board.name ?? ""}
                placeholder="Untitled board"
                onChange={(e) => onEdit({ name: e.target.value })}
              />
            </label>
            <label className="field">
              Brief
              <textarea
                rows={4}
                value={board.context}
                placeholder="What is this board about? e.g. A landing page for a coffee shop, warm and minimal, for people in a hurry."
                onChange={(e) => onEdit({ context: e.target.value })}
              />
            </label>
            <div className="row-buttons">
              <button className="primary" onClick={save}>Save</button>
              {(note || saved) && <span className="muted">{note || `Last saved ${when(saved!.savedAt)}`}</span>}
            </div>
          </section>

          <section>
            <h3>Open</h3>
            <div className="row-buttons">
              <input
                type="search"
                value={query}
                placeholder="Search saved boards"
                onChange={(e) => setQuery(e.target.value)}
              />
              <button
                title="Start an empty board (Ctrl+Z brings the old one back)"
                onClick={() => {
                  onReplace(emptyBoard);
                  setNote("");
                }}
              >
                New
              </button>
            </div>
            <div className="vault-list">
              {shown.length === 0 ? (
                <p className="muted">{entries.length === 0 ? "Nothing saved yet." : "No board matches."}</p>
              ) : (
                <ul>
                  {shown.map((e) => (
                    <li key={e.id} className={e.id === board.vaultId ? "on" : ""}>
                      <button
                        className="entry"
                        title="Open this board (Ctrl+Z brings the current one back)"
                        onClick={() => {
                          onReplace({ ...e.board, vaultId: e.id, name: e.name });
                          setNote(`Opened ${e.name}`);
                        }}
                      >
                        <b>{e.name}</b>
                        <span className="muted">{when(e.savedAt)}</span>
                        {e.board.context.trim() && <span className="muted snippet">{e.board.context.trim()}</span>}
                      </button>
                      <button
                        className={`del${confirmDelete === e.id ? " sure" : ""}`}
                        title={confirmDelete === e.id ? "Click again to delete it for good" : "Delete from the vault"}
                        onClick={() => {
                          if (confirmDelete !== e.id) return setConfirmDelete(e.id);
                          vault.remove(e.id);
                          setConfirmDelete(null);
                          refresh();
                        }}
                      >
                        {confirmDelete === e.id ? "Delete?" : "×"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="muted vault-where">
              Vault: {vault.where}. {entries.length} board{entries.length === 1 ? "" : "s"} saved.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
