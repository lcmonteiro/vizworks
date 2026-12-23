import type { Refinement } from "../domain/refine";
import { pngBase64 } from "../domain/snapshot";
import type { DesignResponse } from "../domain/types";
import type { DesignAgent } from "./DesignAgent";

/** POSTs JSON to the agent server and reads its JSON answer (empty when it is not JSON). */
async function post<T>(path: string, body: unknown) {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Can't reach the agent server. Is `npm run dev` running?");
  }
  const data = (await res.json().catch(() => ({}))) as Partial<T> & { error?: string };
  return { res, data };
}

const failure = (res: Response, data: { error?: string }) => new Error(data.error ?? `Server returned ${res.status}.`);

/** Asks the local agent server (`npm run dev`). */
export const serverAgent: DesignAgent = {
  async design(req): Promise<DesignResponse> {
    const { res, data } = await post<DesignResponse>("/api/design", req);
    // A commit applied again may need no change at all.
    if (!res.ok || (!data.svg && !data.patch?.length && !req.replay)) throw failure(res, data);
    return { svg: data.svg ?? "", patch: data.patch ?? [], summary: data.summary ?? "", answers: data.answers ?? [] };
  },
  async describe(text, sketch) {
    const { res, data } = await post<{ name: string; brief: string }>("/api/describe", { text, image: sketch ? pngBase64(sketch) : null });
    if (!res.ok) throw failure(res, data);
    return { name: data.name ?? "", brief: data.brief ?? "" };
  },
  async refine(text) {
    const { res, data } = await post<Refinement>("/api/refine", { text });
    if (!res.ok) throw failure(res, data);
    return { text: data.text ?? "", question: data.question ?? "", options: data.options ?? [], label: data.label ?? "" };
  },
};
