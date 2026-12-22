import { useEffect, useState } from "react";
import type { Profile } from "../domain/profile";
import { vault } from "../state/vault";

/** The person's profile file in the vault, read once and written on each edit. */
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
