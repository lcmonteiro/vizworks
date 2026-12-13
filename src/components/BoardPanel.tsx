import { useEffect, useMemo, useState } from "react";
import type { DesignAgent } from "../agent";
import { describeForNaming } from "../domain/prompt";
import { snapshot } from "../domain/snapshot";
import type { Board } from "../domain/types";
import { Icon } from "./icons";
import { THEMES, THEME_LABELS, type ThemeName } from "../theme/themes";
import { vault, type VaultEntry } from "../state/vault";

interface Props {
  board: Board;
  /** Name, brief and the like, changed in place (not an undo step per keystroke). */
  onEdit: (patch: Partial<Board>) => void;
  /** Replace the whole board (open or new): one undo step. */
  onReplace: (board: Board) => void;
  /** After a save: remember which vault entry this board is. */
  onSaved: (patch: Partial<Board>) => void;
  emptyBoard: Board;
  agent: DesignAgent;
  /** A suggested name or brief: one undo step. */
  onApply: (patch: Partial<Board>) => void;
  theme: ThemeName;
  onTheme: (t: ThemeName) => void;
  onClose: () => void;
}

const when = (t: number) => new Date(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/** The board panel, docked on the left like the change log: this sheet (name, brief, save) and the vault (search, open, new, delete). */
export function BoardPanel({ board, onEdit, onReplace, onSaved, emptyBoard, agent, onApply, theme, onTheme, onClose }: Props) {
  const [browsing, setBrowsing] = useState(false);
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [note, setNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const [writing, setWriting] = useState<"name" | "brief" | null>(null);

  /** Asks Claude for a name or brief from what is on the board, and fills just that field. */
  const generate = async (field: "name" | "brief") => {
    const has = board.name?.trim() || board.context.trim() || board.design || board.notes.some((n) => n.text.trim()) || board.strokes.length > 0;
    if (!has) return setNote("Draw or write something first, so there is something to go on.");
    setWriting(field);
    setNote("");
    try {
      // What it goes on: the board as it stands (the design with the sketch over it), plus its text.
      const snap = await snapshot(board);
      const out = await agent.describe(describeForNaming(board), snap?.canvas ?? null);
      const value = field === "name" ? out.name : out.brief;
      if (!value) throw new Error("Claude had no suggestion. Try again.");
      onApply(field === "name" ? { name: value } : { context: value });
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setWriting(null);
    }
  };

  const genButton = (field: "name" | "brief") => (
    <button
      type="button"
      className="gen"
      disabled={writing !== null}
      title={`Let Claude suggest the ${field === "name" ? "name" : "brief"} from the board as it is now (Ctrl+Z undoes)`}
      onClick={() => generate(field)}
    >
      <Icon name="spark" size={13} />
      {writing === field ? "Writing…" : "Generate"}
    </button>
  );

  const refresh = () => setEntries(vault.list());
  useEffect(refresh, []);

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

  return (
    <aside className="panel board-panel">
      <div className="panel-head">
        <h2>Board</h2>
        <button title="Close panel" onClick={onClose}>×</button>
      </div>

      <section>
        <label className="field">
          <span className="field-head">Name{genButton("name")}</span>
          <input
            className="name-input"
            value={board.name ?? ""}
            placeholder="Untitled board"
            onChange={(e) => onEdit({ name: e.target.value })}
          />
        </label>
        <label className="field">
          <span className="field-head" title="Standing instructions: sent to Claude with every commit">Brief{genButton("brief")}</span>
          <textarea
            rows={5}
            value={board.context}
            placeholder="What is this board for, who is it for, what tone, and what should a good result do? Claude reads this with every commit."
            onChange={(e) => onEdit({ context: e.target.value })}
          />
        </label>
        <div className="field">
          <span>Theme</span>
          <div className="row-buttons">
            {THEMES.map((t) => (
              <button
                key={t}
                className={theme === t ? "on" : ""}
                aria-pressed={theme === t}
                title={t === "eink" ? "Flat colors and high contrast, for color e-ink screens" : "The default look"}
                onClick={() => onTheme(t)}
              >
                {THEME_LABELS[t]}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>Actions</span>
          <div className="row-buttons">
            <button className="primary" onClick={save}>Save</button>
            <button
              title="Start an empty board (Ctrl+Z brings the old one back)"
              onClick={() => {
                onReplace(emptyBoard);
                setNote("");
                setBrowsing(false);
              }}
            >
              New
            </button>
            <button
              className={browsing ? "on" : ""}
              title="Find a saved board and replace this one with it"
              onClick={() => setBrowsing((b) => !b)}
            >
              Open
            </button>
          </div>
        </div>
        {(note || saved) && <p className="muted">{note || `Last saved ${when(saved!.savedAt)}`}</p>}
      </section>

      {browsing && (
        <section>
          <h3>Saved boards</h3>
          <input
            autoFocus
            type="search"
            value={query}
            placeholder="Search saved boards"
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="vault-list">
            {shown.length === 0 ? (
              <p className="muted">{entries.length === 0 ? "Nothing saved yet." : "No board matches."}</p>
            ) : (
              <ul>
                {shown.map((e) => (
                  <li key={e.id} className={e.id === board.vaultId ? "on" : ""}>
                    <button
                      className="entry"
                      title="Replace this board with it (Ctrl+Z brings the current one back)"
                      onClick={() => {
                        onReplace({ ...e.board, vaultId: e.id, name: e.name });
                        setNote(`Opened ${e.name}`);
                        setBrowsing(false);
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
        </section>
      )}

      <p className="muted vault-where">
        Vault: {vault.where}. {entries.length} board{entries.length === 1 ? "" : "s"} saved.
      </p>
    </aside>
  );
}
