import type { DesignResponse } from "../domain/types";
import { clip, logError } from "./log";

/** A failure with a message fit to show, and an HTTP status for the server to answer with. */
export class AgentError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

/** Every top-level {...} span in the text, found by balancing braces outside strings. */
function objectSpans(text: string): string[] {
  const spans: string[] = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = depth > 0;
    else if (c === "{") {
      if (depth++ === 0) start = i;
    } else if (c === "}" && depth > 0 && --depth === 0) spans.push(text.slice(start, i + 1));
  }
  return spans;
}

/** Reads a JSON object out of a model's text, allowing reasoning blocks, code fences or sentences around it (models without structured output add them). */
export function readJson<T>(text: string): T {
  const clean = text.replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1>/gi, "").replace(/^\uFEFF/, "").trim();
  const unfenced = clean.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/, "").trim();
  const fenced = [...clean.matchAll(/```[a-z]*\s*([\s\S]*?)```/gi)].map((m) => m[1].trim());
  const attempts = [unfenced, ...fenced, ...objectSpans(clean).sort((x, y) => y.length - x.length), unfenced.slice(unfenced.indexOf("{"), unfenced.lastIndexOf("}") + 1)];
  let reason = "";
  for (const a of attempts) {
    if (!a) continue;
    try {
      const v = JSON.parse(a);
      if (v && typeof v === "object" && !Array.isArray(v)) return v as T;
    } catch (e) {
      reason ||= (e as Error).message;
    }
  }
  logError("parse failed", { why: reason || "no JSON object found", length: text.length, raw: clip(text) });
  const snippet = clean.replace(/\s+/g, " ").slice(0, 120);
  const why = !clean ? "the reply was empty" : !clean.includes("{") ? "it held no JSON object" : `invalid JSON: ${reason}`;
  throw new AgentError(`Claude's answer couldn't be read (${why}${snippet ? `; it began: "${snippet}${clean.length > 120 ? "…" : ""}"` : ""}). Try again.`);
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
