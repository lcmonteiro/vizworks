import { useEffect, useState } from "react";

/** Names of the themes in src/themes/*.css. Add a new theme's name here. */
export const THEMES = ["light", "eink"] as const;
export type ThemeName = (typeof THEMES)[number];
/** Shown in the Board panel. */
export const THEME_LABELS: Record<ThemeName, string> = { light: "Light", eink: "E-ink" };
export const DEFAULT_THEME: ThemeName = "light";

const KEY = "vizworks.theme";

function stored(): ThemeName {
  try {
    const t = localStorage.getItem(KEY);
    if (t && (THEMES as readonly string[]).includes(t)) return t as ThemeName;
  } catch {
    /* storage unavailable */
  }
  return DEFAULT_THEME;
}

/** Applies the theme as <html data-theme="...">, remembers the choice, and returns it with a setter. */
export function useTheme(): [ThemeName, (t: ThemeName) => void] {
  const [theme, setTheme] = useState<ThemeName>(stored);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* storage unavailable */
    }
  }, [theme]);
  return [theme, setTheme];
}
