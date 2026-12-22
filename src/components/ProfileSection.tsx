import { useEffect, useState } from "react";
import type { Profile } from "../domain/profile";
import { vault } from "../state/vault";

const FIELDS: { key: "preferences" | "instructions"; label: string; placeholder: string }[] = [
  { key: "preferences", label: "My preferences", placeholder: "Colors, fonts, tone, layout you like. Used on every board." },
  { key: "instructions", label: "My instructions", placeholder: "What Claude should always do or avoid." },
];

/** The person's profile file in the vault. One copy of it, so its editors don't overwrite each other. */
export function useProfile() {
  // null until read: nothing is typed over a file that was not loaded.
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    vault.loadProfile().then(setProfile, (e: Error) => setError(e.message));
  }, []);

  const edit = (patch: Partial<Profile>) => {
    const next = { ...profile!, ...patch };
    setProfile(next);
    vault.saveProfile(next).then(
      () => setError(""),
      () => setError("Couldn't save your profile to the vault."),
    );
  };

  return { profile, error, edit };
}

/** The profile's text boxes, edited in place. */
export function ProfileSection({ profile, error, edit }: ReturnType<typeof useProfile>) {
  return (
    <section>
      <h3>Profile</h3>
      {FIELDS.map((f) => (
        <div className="block" key={f.key}>
          <div className="block-head">
            <span>{f.label}</span>
          </div>
          <textarea
            aria-label={f.label}
            rows={2}
            disabled={!profile}
            value={profile?.[f.key] ?? ""}
            placeholder={f.placeholder}
            onChange={(e) => edit({ [f.key]: e.target.value })}
          />
        </div>
      ))}
      {error && <p className="muted">{error}</p>}
    </section>
  );
}
