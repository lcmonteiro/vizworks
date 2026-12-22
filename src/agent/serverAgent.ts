import type { Refinement } from "../domain/refine";
import type { DesignResponse } from "../domain/types";
import type { DesignAgent } from "./DesignAgent";

/** Asks the local agent server (`npm run dev`). */
export const serverAgent: DesignAgent = {
  async design(req): Promise<DesignResponse> {
    let res: Response;
    try {
      res = await fetch("/api/design", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(req),
      });
    } catch {
      throw new Error("Can't reach the agent server. Is `npm run dev` running?");
    }
    const data = (await res.json().catch(() => ({}))) as Partial<DesignResponse> & { error?: string };
    if (!res.ok || (!data.svg && !data.patch?.length)) throw new Error(data.error ?? `Server returned ${res.status}.`);
    return { svg: data.svg ?? "", patch: data.patch ?? [], summary: data.summary ?? "", answers: data.answers ?? [] };
  },
  async describe(text, sketch) {
    let res: Response;
    try {
      res = await fetch("/api/describe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, image: sketch ? sketch.toDataURL("image/png").split(",")[1] : null }) });
    } catch {
      throw new Error("Can't reach the agent server. Is `npm run dev` running?");
    }
    const data = (await res.json().catch(() => ({}))) as { name?: string; brief?: string; error?: string };
    if (!res.ok) throw new Error(data.error ?? `Server returned ${res.status}.`);
    return { name: data.name ?? "", brief: data.brief ?? "" };
  },
  async refine(text, sketch) {
    let res: Response;
    try {
      res = await fetch("/api/refine", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, image: sketch ? sketch.toDataURL("image/png").split(",")[1] : null }) });
    } catch {
      throw new Error("Can't reach the agent server. Is `npm run dev` running?");
    }
    const data = (await res.json().catch(() => ({}))) as Partial<Refinement> & { error?: string };
    if (!res.ok) throw new Error(data.error ?? `Server returned ${res.status}.`);
    return { text: data.text ?? "", question: data.question ?? "", options: data.options ?? [], label: data.label ?? "" };
  },
};
