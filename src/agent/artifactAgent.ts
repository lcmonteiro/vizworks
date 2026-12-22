import { describeBoard, DESIGN_INSTRUCTIONS, JSON_FORMAT, NAMING_FORMAT, NAMING_INSTRUCTIONS } from "../domain/prompt";
import { REFINE_FORMAT, REFINE_INSTRUCTIONS } from "../domain/refine";
import type { DesignRequest, DesignResponse } from "../domain/types";
import { toRefinement } from "./answer";
import { logError } from "./log";
import type { DesignAgent } from "./DesignAgent";

const SAMPLE_ERRORS: Record<string, string> = {
  not_granted: "Claude wasn't allowed for this page. Reload and allow it to commit designs.",
  sampling_disabled: "Claude isn't available for this account.",
  rate_limited: "Too many requests right now. Try again in a little while.",
  refused: "Claude declined this sketch. Try changing the notes.",
  invalid_json: "Claude's answer couldn't be read. Try again.",
  images_unavailable: "This view can't send the sketch image to Claude.",
  session_expired: "Your Claude session expired. Sign in again.",
};

const toPng = (sketch: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    sketch.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't capture the sketch."))), "image/png"),
  );

/** Asks Claude from the page itself, inside a Claude artifact. */
export const artifactAgent: DesignAgent = {
  async design(req: DesignRequest, sketch: HTMLCanvasElement): Promise<DesignResponse> {
    const png = req.image ? await toPng(sketch) : null;
    const sample = await window.claude!.use("sample");
    if (!sample) throw new Error("Claude isn't available in this view.");
    const { image: _image, ...rest } = req;
    const prompt = `${DESIGN_INSTRUCTIONS}\n\n${png ? "The attached image is the sketch.\n\n" : ""}${describeBoard({ ...rest, image: png ? "attached" : null })}\n\n${JSON_FORMAT}`;
    try {
      const out = await sample.json<DesignResponse>(prompt, { ...(png ? { images: [png] } : {}), modelTier: "complex", cache: false });
      if (!out || typeof out.svg !== "string") throw { code: "invalid_json" };
      return { svg: out.svg, patch: Array.isArray(out.patch) ? out.patch : [], summary: String(out.summary ?? ""), answers: Array.isArray(out.answers) ? out.answers : [] };
    } catch (e) {
      const code = (e as { code?: string }).code ?? "";
      logError("artifact sample failed", { code, error: e });
      if (code === "cancelled") throw new Error("Cancelled.");
      throw new Error(SAMPLE_ERRORS[code] ?? "Claude couldn't finish the design. Try again.");
    }
  },
  async describe(text, sketch) {
    const png = sketch ? await toPng(sketch) : null;
    const sample = await window.claude!.use("sample");
    if (!sample) throw new Error("Claude isn't available in this view.");
    try {
      const out = await sample.json<{ name?: string; brief?: string }>(`${NAMING_INSTRUCTIONS}\n\n${png ? "The attached image is the board as it stands now (the drawing, with the current design under it).\n\n" : ""}${text}\n\n${NAMING_FORMAT}`, { ...(png ? { images: [png] } : {}), cache: false });
      if (!out || (typeof out.name !== "string" && typeof out.brief !== "string")) throw { code: "invalid_json" };
      return { name: String(out.name ?? "").trim(), brief: String(out.brief ?? "").trim() };
    } catch (e) {
      const code = (e as { code?: string }).code ?? "";
      logError("artifact sample failed", { code, error: e });
      if (code === "cancelled") throw new Error("Cancelled.");
      throw new Error(SAMPLE_ERRORS[code] ?? "Claude couldn't write that. Try again.");
    }
  },
  async refine(text, sketch) {
    const png = sketch ? await toPng(sketch) : null;
    const sample = await window.claude!.use("sample");
    if (!sample) throw new Error("Claude isn't available in this view.");
    try {
      const out = await sample.json(`${REFINE_INSTRUCTIONS}\n\n${png ? "The attached image is the board as it stands now.\n\n" : ""}${text}\n\n${REFINE_FORMAT}`, { ...(png ? { images: [png] } : {}), cache: false });
      return toRefinement(JSON.stringify(out ?? {}), true);
    } catch (e) {
      const code = (e as { code?: string }).code ?? "";
      logError("artifact sample failed", { code, error: e });
      if (code === "cancelled") throw new Error("Cancelled.");
      throw new Error(SAMPLE_ERRORS[code] ?? "Claude couldn't ask a question. Try again.");
    }
  },
};
