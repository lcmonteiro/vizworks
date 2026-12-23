import type { Refinement } from "../domain/refine";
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

/** Repairs the usual slips in a model's JSON: raw newlines/tabs inside strings, and a reply that stops before its closing quotes and brackets. */
function repairJson(text: string): string {
  const start = text.indexOf("{");
  if (start < 0) return "";
  const stack: string[] = [];
  let out = "", inStr = false, esc = false;
  const src = text.slice(start);
  /** A quote ends a string only when what follows is JSON structure; otherwise it is a stray quote the model forgot to escape. */
  const closesString = (i: number) => {
    const rest = src.slice(i + 1).match(/^\s*(.?)\s*(.?)/)!;
    if (rest[1] === "" || rest[1] === "}" || rest[1] === "]" || rest[1] === ":") return true;
    return rest[1] === "," && (rest[2] === "" || /["{[\]}\d\-tfn]/.test(rest[2]));
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (esc) { esc = false; out += /["\\/bfnrtu]/.test(c) ? c : out.slice(-1) === "\\" ? "" : ""; if (!/["\\/bfnrtu]/.test(c)) out = out.slice(0, -1) + c; }
      else if (c === "\\") { esc = true; out += c; }
      else if (c === '"') { if (closesString(i)) { inStr = false; out += c; } else out += '\\"'; }
      else if (c === "\n") out += "\\n";
      else if (c === "\r") out += "\\r";
      else if (c === "\t") out += "\\t";
      else out += c;
      continue;
    }
    out += c;
    if (c === '"') inStr = true;
    else if (c === "{") stack.push("}");
    else if (c === "[") stack.push("]");
    else if ((c === "}" || c === "]") && stack.pop() !== c) return out.slice(0, -1);
    if (!stack.length && c === "}") return out;
  }
  if (inStr) out += esc ? '\\"' : '"';
  return out.replace(/,\s*$/, "") + stack.reverse().join("");
}

/** Reads a JSON object out of a model's text, allowing reasoning blocks, code fences or sentences around it (models without structured output add them). */
export function readJson<T>(text: string, strict = false): T {
  const clean = text.replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1>/gi, "").replace(/^\uFEFF/, "").trim();
  const unfenced = clean.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/, "").trim();
  const fenced = [...clean.matchAll(/```[a-z]*\s*([\s\S]*?)```/gi)].map((m) => m[1].trim());
  const attempts = [unfenced, ...fenced, ...objectSpans(clean).sort((x, y) => y.length - x.length), repairJson(unfenced), unfenced.slice(unfenced.indexOf("{"), unfenced.lastIndexOf("}") + 1)];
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
  const svg = strict ? undefined : clean.match(/<svg[\s\S]*<\/svg>/i)?.[0];
  if (svg) {
    logError("parse failed, using the bare SVG from the reply", { why: reason, length: text.length, head: clip(text, 300), tail: text.slice(-300) });
    return { svg } as T;
  }
  logError("parse failed", { why: reason || "no JSON object found", length: text.length, head: clip(text, 1500), tail: text.slice(-500) });
  const snippet = clean.replace(/\s+/g, " ").slice(0, 120);
  const why = !clean ? "the reply was empty" : !clean.includes("{") ? "it held no JSON object" : `invalid JSON: ${reason}`;
  throw new AgentError(`Claude's answer couldn't be read (${why}${snippet ? `; it began: "${snippet}${clean.length > 120 ? "…" : ""}"` : ""}). Try again.`);
}

/** The design answer with every field present. */
export function toDesign(text: string, strict = false): DesignResponse {
  const out = readJson<Partial<DesignResponse>>(text, strict);
  return { svg: out.svg ?? "", patch: Array.isArray(out.patch) ? out.patch : [], summary: String(out.summary ?? ""), answers: Array.isArray(out.answers) ? out.answers : [] };
}

export function toNaming(text: string, strict = false): { name: string; brief: string } {
  const out = readJson<{ name?: string; brief?: string }>(text, strict);
  return { name: String(out.name ?? "").trim(), brief: String(out.brief ?? "").trim() };
}

/** One refining step with every field present; a reply with neither text nor question is unreadable. */
export function toRefinement(text: string, strict = false): Refinement {
  const out = readJson<Partial<Refinement>>(text, strict);
  const refined = String(out.text ?? "").trim();
  const question = String(out.question ?? "").trim();
  if (!refined && !question) throw new AgentError("Claude's answer couldn't be read (it held no question). Try again.");
  const options = Array.isArray(out.options) ? out.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 4) : [];
  return { text: refined, question, options: question ? options : [], label: String(out.label ?? "").trim() };
}

/** What a retry sends back: the model's unreadable reply and why it could not be read. */
export interface Feedback {
  reply: string;
  error: string;
}

/** The user turn that asks the model to correct a reply that could not be read. */
export const fixRequest = (error: string) => `Your previous reply could not be read: ${error}\nReply again with only the complete, corrected JSON object, nothing else.`;

/** Asks, and when the reply cannot be read asks again (up to `retries` times) with the bad reply and its error fed back. The last attempt may fall back to a bare SVG instead of failing. */
export async function askUntilValid<R>(ask: (feedback?: Feedback) => Promise<string>, parse: (text: string, strict: boolean) => R, retries = 2): Promise<R> {
  let feedback: Feedback | undefined;
  for (let attempt = 0; ; attempt++) {
    const reply = await ask(feedback);
    try {
      return parse(reply, attempt < retries);
    } catch (e) {
      if (!(e instanceof AgentError) || attempt >= retries) throw e;
      logError("unreadable reply, asking again", { attempt: attempt + 1, of: retries, error: e.message, length: reply.length, tail: reply.slice(-200) });
      feedback = { reply, error: e.message.replace(/\s*Try again\.$/, "") };
    }
  }
}
