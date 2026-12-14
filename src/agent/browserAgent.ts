import Anthropic from "@anthropic-ai/sdk";
import { DESIGN_SCHEMA } from "../domain/schema";
import { describeBoard, DESIGN_INSTRUCTIONS, NAMING_INSTRUCTIONS } from "../domain/prompt";
import type { DesignResponse } from "../domain/types";
import { getApiKey } from "../state/settings";
import type { DesignAgent } from "./DesignAgent";

const MODEL = "claude-opus-5-5";

/** The key is the person's own, kept in this browser; calls go straight to api.anthropic.com. */
const client = () => {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error("No API key yet. Open Setup and add one.");
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
};

const explain = (e: unknown): Error => {
  if (e instanceof Anthropic.APIError) {
    if (e.status === 401) return new Error("Anthropic rejected the API key. Check it in Setup.");
    if (e.status === 429) return new Error("Too many requests right now. Try again in a little while.");
    if (e.status === 529) return new Error("Anthropic is busy. Try again in a moment.");
    return new Error(e.message || `Anthropic returned ${e.status}.`);
  }
  if (e instanceof TypeError) return new Error("Couldn't reach api.anthropic.com. Check your connection.");
  return e instanceof Error ? e : new Error("Claude couldn't finish. Try again.");
};

const png = (sketch: HTMLCanvasElement) => sketch.toDataURL("image/png").split(",")[1];
const imageBlock = (data: string) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data } });

/** Asks Claude straight from the page with the person's own API key (the static site). */
export const browserAgent: DesignAgent = {
  async design(req): Promise<DesignResponse> {
    try {
      const stream = client().beta.messages.stream({
        model: MODEL,
        max_tokens: 64000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: DESIGN_INSTRUCTIONS,
        output_config: { effort: "high", format: { type: "json_schema", schema: DESIGN_SCHEMA } },
        messages: [{ role: "user", content: [...(req.image ? [imageBlock(req.image)] : []), { type: "text", text: describeBoard(req) }] }],
      });
      const message = await stream.finalMessage();
      if (message.stop_reason === "refusal") throw new Error("Claude declined this sketch. Try changing the notes.");
      if (message.stop_reason === "max_tokens") throw new Error("The design was too large to finish. Try a smaller sketch.");
      const text = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      let out: DesignResponse;
      try {
        out = JSON.parse(text) as DesignResponse;
      } catch {
        throw new Error("Claude's answer couldn't be read. Try again.");
      }
      return { svg: out.svg ?? "", patch: Array.isArray(out.patch) ? out.patch : [], summary: String(out.summary ?? ""), answers: Array.isArray(out.answers) ? out.answers : [] };
    } catch (e) {
      throw explain(e);
    }
  },
  async describe(text, sketch) {
    try {
      const message = await client().messages.create({
        model: MODEL,
        max_tokens: 1000,
        system: NAMING_INSTRUCTIONS,
        output_config: {
          format: {
            type: "json_schema",
            schema: { type: "object", properties: { name: { type: "string" }, brief: { type: "string" } }, required: ["name", "brief"], additionalProperties: false },
          },
        },
        messages: [{ role: "user", content: sketch ? [imageBlock(png(sketch)), { type: "text" as const, text }] : text }],
      });
      const out = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      try {
        const parsed = JSON.parse(out) as { name?: string; brief?: string };
        return { name: String(parsed.name ?? "").trim(), brief: String(parsed.brief ?? "").trim() };
      } catch {
        throw new Error("Claude's answer couldn't be read. Try again.");
      }
    } catch (e) {
      throw explain(e);
    }
  },
};
