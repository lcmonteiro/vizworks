import type { DesignResponse } from "../domain/types";

/** A failure with a message fit to show, and an HTTP status for the server to answer with. */
export class AgentError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

/** Reads a JSON object out of a model's text, allowing a code fence or a sentence around it (models without structured output add them). */
export function readJson<T>(text: string): T {
  const body = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const attempts = [body, body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)];
  for (const a of attempts) {
    try {
      return JSON.parse(a) as T;
    } catch {
      /* try the next shape */
    }
  }
  throw new AgentError("Claude's answer couldn't be read. Try again.");
}

/** The design answer with every field present. */
export function toDesign(text: string): DesignResponse {
  const out = readJson<Partial<DesignResponse>>(text);
  return { svg: out.svg ?? "", patch: Array.isArray(out.patch) ? out.patch : [], summary: String(out.summary ?? ""), answers: Array.isArray(out.answers) ? out.answers : [] };
}

export function toNaming(text: string): { name: string; brief: string } {
  const out = readJson<{ name?: string; brief?: string }>(text);
  return { name: String(out.name ?? "").trim(), brief: String(out.brief ?? "").trim() };
}
