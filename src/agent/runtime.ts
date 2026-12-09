/** The bits of the Claude artifact runtime this app uses. */
export interface Sample {
  json<T>(input: string, opts?: { images?: Blob[]; modelTier?: "quick" | "default" | "complex"; cache?: boolean }): Promise<T>;
}
declare global {
  interface Window {
    claude?: { use(name: "sample"): Promise<Sample | null> };
  }
}

/** True when the app runs as a Claude artifact, where Claude is reached from the page. */
export const inArtifact = typeof window !== "undefined" && typeof window.claude?.use === "function";
