/** What the person wants Claude to know on every board. Kept in the vault. */
export interface Profile {
  preferences: string;
  instructions: string;
  /** Transformation styles the person saved, offered next to the ready-made ones. */
  styles: SavedStyle[];
}

export interface SavedStyle {
  label: string;
  text: string;
}

export const emptyProfile: Profile = { preferences: "", instructions: "", styles: [] };

/** Markdown, so the file in a folder vault reads well and can be edited by hand. */
export const PROFILE_FILE = "profile.vizworks.md";

const HEADING = /^# (Preferences|Instructions|Styles)[ \t]*$/m;

export const serializeProfile = (p: Profile): string =>
  `# Preferences\n\n${p.preferences}\n\n# Instructions\n\n${p.instructions}\n` +
  (p.styles.length ? `\n# Styles\n${p.styles.map((s) => `\n## ${s.label}\n\n${s.text}\n`).join("")}` : "");

/** Text outside the two headings counts as instructions, so a hand-written file is not ignored. */
export function parseProfile(text: string): Profile {
  // [before, name, body, name, body, ...]
  const parts = text.replace(/\r\n/g, "\n").split(new RegExp(HEADING, "m"));
  const found = { preferences: [] as string[], instructions: [parts[0]], styles: [] as string[] };
  for (let i = 1; i < parts.length; i += 2) found[parts[i].toLowerCase() as keyof Profile].push(parts[i + 1]);
  // Only the blank lines that serializeProfile adds are taken off, so typing a space or newline in the app survives a reload.
  const join = (s: string[]) => s.map((x) => x.replace(/^\n+|\n+$/g, "")).filter(Boolean).join("\n\n");
  return { preferences: join(found.preferences), instructions: join(found.instructions), styles: parseStyles(join(found.styles)) };
}

/** One `## Name` heading per style, its text below. */
function parseStyles(text: string): SavedStyle[] {
  const parts = text.split(/^## (.*)$/m);
  const styles: SavedStyle[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const style = { label: parts[i].trim(), text: parts[i + 1].trim() };
    if (style.label && style.text) styles.push(style);
  }
  return styles;
}

/** The profile as the prompt reads it; empty when there is nothing in it. */
export const describeProfile = (p: Profile): string =>
  [p.preferences.trim() && `Preferences: ${p.preferences.trim()}`, p.instructions.trim() && `Instructions: ${p.instructions.trim()}`]
    .filter(Boolean)
    .join("\n");
