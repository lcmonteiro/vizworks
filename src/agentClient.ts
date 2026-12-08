import { describeBoard, DESIGN_INSTRUCTIONS, JSON_FORMAT } from "./prompt";
import type { DesignRequest, DesignResponse } from "./types";

/** The bits of the Claude artifact runtime this app uses. */
interface Sample {
  json<T>(input: string, opts?: { images?: Blob[]; modelTier?: "quick" | "default" | "complex"; cache?: boolean }): Promise<T>;
}
declare global {
  interface Window {
    claude?: { use(name: "sample"): Promise<Sample | null> };
  }
}

/** True when the app runs as a Claude artifact, where Claude is reached from the page. */
export const inArtifact = typeof window !== "undefined" && typeof window.claude?.use === "function";

const SAMPLE_ERRORS: Record<string, string> = {
  not_granted: "Claude wasn't allowed for this page. Reload and allow it to generate designs.",
  sampling_disabled: "Claude isn't available for this account.",
  rate_limited: "Too many requests right now. Try again in a little while.",
  refused: "Claude declined this sketch. Try changing the notes.",
  invalid_json: "Claude's answer couldn't be read. Try again.",
  images_unavailable: "This view can't send the sketch image to Claude.",
  session_expired: "Your Claude session expired. Sign in again.",
};

async function viaArtifact(req: DesignRequest, png: Blob | null): Promise<DesignResponse> {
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
    if (code === "cancelled") throw new Error("Cancelled.");
    throw new Error(SAMPLE_ERRORS[code] ?? "Claude couldn't finish the design. Try again.");
  }
}

async function viaServer(req: DesignRequest): Promise<DesignResponse> {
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
}

/** Ask the design agent: Claude from the page inside an artifact, else the local server. */
export function requestDesign(req: DesignRequest, sketch: HTMLCanvasElement): Promise<DesignResponse> {
  if (!inArtifact) return viaServer(req);
  if (!req.image) return viaArtifact(req, null);
  return new Promise<Blob>((resolve, reject) =>
    sketch.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't capture the sketch."))), "image/png"),
  ).then((png) => viaArtifact(req, png));
}
