import { useEffect, useMemo, useRef, useState } from "react";
import type { DesignAgent } from "../agent";
import type { RefineField } from "../domain/refine";
import { describeForNaming } from "../domain/prompt";
import { snapshot } from "../domain/snapshot";
import type { Board } from "../domain/types";
import { Icon } from "./icons";
import type { ThemeName } from "../theme/themes";
import { vault, type VaultEntry } from "../state/vault";
import { ProfileSection, useProfile } from "./ProfileSection";
import { RefineCard } from "./RefineCard";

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
  /** Static site only: go back to the page with the API key and vault location. */
  onOpenSetup?: () => void;
}

/** How many saved boards are listed before the person searches. */
const RECENT = 5;

const when = (t: number) => new Date(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/** Ready-made answers for the transformation style box: how far Claude may go from the sketch. */
const STYLE_SUGGESTIONS = [
  { label: "Faithful", text: "Stay close to my sketch: keep the layout, shapes and wording as drawn, and only clean them up." },
  { label: "Polished", text: "Keep my layout, but polish it: align, balance spacing, and choose good type and colors." },
  { label: "Reimagine", text: "Treat my sketch as a rough idea: feel free to restructure and redesign it for the best result." },
];

/** The board panel, docked on the left like the change log: this sheet (name, brief, save) and the vault (search, open, new, delete). */
export function BoardPanel({ board, onEdit, onReplace, onSaved, emptyBoard, agent, onApply, theme, onTheme, onClose, onOpenSetup }: Props) {
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [note, setNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const [writing, setWriting] = useState(false);
  // The open refining conversation: a new number each time, so one never carries over to another board.
  const [refining, setRefining] = useState<{ field: RefineField; n: number } | null>(null);
  const refineCount = useRef(0);
  const profile = useProfile();
  const styles = profile.profile?.styles ?? [];
  const [confirmStyle, setConfirmStyle] = useState<string | null>(null);

  /** Keeps a transformation style in the profile; a saved one of the same name is replaced. */
  const saveStyle = (label: string, text: string) => {
    const same = (l: string) => l.toLowerCase() === label.toLowerCase();
    if (!profile.profile) return "Your profile isn't loaded, so it can't be saved.";
    if (!text) return "The box is empty.";
    if (STYLE_SUGGESTIONS.some((s) => same(s.label))) return `${label} is a ready-made style. Pick another name.`;
    profile.edit({ styles: [...styles.filter((s) => !same(s.label)), { label, text }] });
  };

  /** Asks Claude for a name from what is on the board. */
  const generateName = async () => {
    const has = board.name?.trim() || board.context.trim() || board.design || board.notes.some((n) => n.text.trim()) || board.strokes.length > 0;
    if (!has) return setNote("Draw or write something first, so there is something to go on.");
    setWriting(true);
    setNote("");
    try {
      // What it goes on: the board as it stands (the design with the sketch over it), plus its text.
      const snap = await snapshot(board);
      const out = await agent.describe(describeForNaming(board), snap?.canvas ?? null);
      if (!out.name) throw new Error("Claude had no suggestion. Try again.");
      onApply({ name: out.name });
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setWriting(false);
    }
  };

  const refineButton = (field: RefineField, what: string) => (
    <button
      type="button"
      className={`pill${refining?.field === field ? " on" : ""}`}
      aria-expanded={refining?.field === field}
      title={`Let Claude ask a few questions to sharpen ${what} (Ctrl+Z undoes)`}
      onClick={() => setRefining(refining?.field === field ? null : { field, n: ++refineCount.current })}
    >
      <Icon name="spark" size={13} />
      Refine
    </button>
  );

  const refineCard = (field: RefineField) =>
    refining?.field === field && <RefineCard key={refining.n} field={field} onSave={field === "style" ? saveStyle : undefined} board={board} agent={agent} onApply={onApply} onClose={() => setRefining(null)} />;

  const refresh = () => void vault.list().then(setEntries);
  useEffect(refresh, []);

  const saved = entries.find((e) => e.id === board.vaultId);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Entries come newest first: with no search, show the latest few; a search looks through all of them.
    return q ? entries.filter((e) => `${e.name} ${e.board.context}`.toLowerCase().includes(q)) : entries.slice(0, RECENT);
  }, [entries, query]);

  const save = async () => {
    const r = await vault.save(board);
    if ("error" in r) return setNote(r.error);
    onSaved({ vaultId: r.entry.id, name: r.entry.name });
    setNote(`Saved ${when(r.entry.savedAt)}`);
    refresh();
  };

  return (
    <aside className="panel board-panel">
      <div className="panel-head">
        <h2>Board</h2>
        <div className="head-actions">
          <button className="icon-head primary-head" title="Save this board" aria-label="Save" onClick={save}>
            <Icon name="save" size={15} />
          </button>
          <button
            className="icon-head"
            title="New board (Ctrl+Z brings the old one back)"
            aria-label="New board"
            onClick={() => {
              setRefining(null);
              onReplace(emptyBoard);
              setNote("");
            }}
          >
            <Icon name="newfile" size={15} />
          </button>
          <button title="Close panel" onClick={onClose}>×</button>
        </div>
      </div>

      <section>
        <div className="block">
          <div className="block-head">
            <span>Name</span>
            <button type="button" className="pill" disabled={writing} title="Let Claude suggest the name from the board as it is now (Ctrl+Z undoes)" onClick={generateName}>
              <Icon name="spark" size={13} />
              {writing ? "Writing…" : "Generate"}
            </button>
          </div>
          <input
            className="name-input"
            aria-label="Name"
            value={board.name ?? ""}
            placeholder="Untitled board"
            onChange={(e) => onEdit({ name: e.target.value })}
          />
        </div>
        <div className="block">
          <div className="block-head" title="Sent to Claude with every commit">
            <span>Instructions</span>
            {refineButton("context", "these instructions")}
          </div>
          <textarea
            aria-label="What the board is about"
            className="one-line"
            rows={1}
            value={board.context}
            placeholder="What is this board for, who is it for, what tone? Claude reads this with every commit."
            onChange={(e) => onEdit({ context: e.target.value })}
          />
          {refineCard("context")}
        </div>
        <div className="block">
          <div className="block-head">
            <span />
            {refineButton("style", "the transformation style")}
          </div>
          <textarea
            aria-label="Transformation style"
            rows={2}
            value={board.style ?? ""}
            placeholder="How far to go: keep my sketch close, or reinterpret it freely? Polish only, or redesign?"
            onChange={(e) => onEdit({ style: e.target.value })}
          />
          <div className="block-head chips" role="group" aria-label="Suggested transformation styles">
            {STYLE_SUGGESTIONS.map((s) => (
              <button
                key={s.label}
                type="button"
                className={`pill${(board.style ?? "").trim() === s.text ? " on" : ""}`}
                title={s.text}
                onClick={() => onEdit({ style: s.text })}
              >
                {s.label}
              </button>
            ))}
            {styles.map((s) => (
              <span className="saved-style" key={s.label}>
                <button
                  type="button"
                  className={`pill${(board.style ?? "").trim() === s.text ? " on" : ""}`}
                  title={`${s.label}: ${s.text}`}
                  onClick={() => onEdit({ style: s.text })}
                >
                  <span>{s.label}</span>
                </button>
                <button
                  type="button"
                  className={`forget${confirmStyle === s.label ? " sure" : ""}`}
                  aria-label={`Delete style ${s.label}`}
                  title={confirmStyle === s.label ? "Click again to delete it" : "Delete this saved style"}
                  onBlur={() => setConfirmStyle(null)}
                  onClick={() => {
                    if (confirmStyle !== s.label) return setConfirmStyle(s.label);
                    profile.edit({ styles: styles.filter((x) => x.label !== s.label) });
                    setConfirmStyle(null);
                  }}
                >
                  {confirmStyle === s.label ? "Delete?" : "×"}
                </button>
              </span>
            ))}
          </div>
          {refineCard("style")}
        </div>
        {(note || saved) && <p className="muted">{note || `Last saved ${when(saved!.savedAt)}`}</p>}
      </section>

      <section>
          <h3>{query.trim() ? "Saved boards" : "Recent boards"}</h3>
          <input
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
                        setRefining(null);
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
                      onClick={async () => {
                        if (confirmDelete !== e.id) return setConfirmDelete(e.id);
                        await vault.remove(e.id);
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

      <ProfileSection {...profile} />

      <section className="modes">
        <h3>Modes</h3>
        <div className="modes-row">
            <button
              className={`eink-toggle${theme === "eink" ? " on" : ""}`}
              aria-pressed={theme === "eink"}
              title="E-ink theme: flat colors and high contrast, for color e-ink screens"
              onClick={() => onTheme(theme === "eink" ? "light" : "eink")}
            >
              E-ink
            </button>
        </div>
      </section>

      <p className="muted vault-where">
        Vault: {vault.where}. {entries.length} board{entries.length === 1 ? "" : "s"} saved.
        {onOpenSetup && <> <button type="button" className="link" onClick={onOpenSetup}>Setup (API key, vault)</button></>}
      </p>
    </aside>
  );
}
