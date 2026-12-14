/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" in the static-site build (GitHub Pages). */
  readonly VITE_STATIC?: string;
}
