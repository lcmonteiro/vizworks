/** What the person wants Claude to know on every board. Kept in the vault. */
export interface Profile {
  preferences: string;
  instructions: string;
}

export const emptyProfile: Profile = { preferences: "", instructions: "" };

/** Markdown, so the file in a folder vault reads well and can be edited by hand. */
export const PROFILE_FILE = "profile.vizworks.md";

const HEADING = /^# (Preferences|Instructions)[ \t]*$/m;

export const serializeProfile = (p: Profile): string =>
  `# Preferences\n\n${p.preferences}\n\n# Instructions\n\n${p.instructions}\n`;

/** Text outside the two headings counts as instructions, so a hand-written file is not ignored. */
export function parseProfile(text: string): Profile {
  // [before, name, body, name, body, ...]
  const parts = text.replace(/\r\n/g, "\n").split(new RegExp(HEADING, "m"));
  const found = { preferences: [] as string[], instructions: [parts[0]] };
  for (let i = 1; i < parts.length; i += 2) found[parts[i].toLowerCase() as keyof Profile].push(parts[i + 1]);
  // Only the blank lines that serializeProfile adds are taken off, so typing a space or newline in the app survives a reload.
  const join = (s: string[]) => s.map((x) => x.replace(/^\n+|\n+$/g, "")).filter(Boolean).join("\n\n");
  return { preferences: join(found.preferences), instructions: join(found.instructions) };
}

/** The profile as the prompt reads it; empty when there is nothing in it. */
export const describeProfile = (p: Profile): string =>
  [p.preferences.trim() && `Preferences: ${p.preferences.trim()}`, p.instructions.trim() && `Instructions: ${p.instructions.trim()}`]
    .filter(Boolean)
    .join("\n");
