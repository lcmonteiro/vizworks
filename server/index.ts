import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { AgentError, describeBoardText, generateDesign, MODEL, refineText } from "./agent";
import type { DesignRequest } from "../src/domain/types";

const PORT = Number(process.env.PORT ?? 8787);
const MAX_BODY = 20 * 1024 * 1024;
const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(here, "../dist");

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new AgentError("Request too large.", 413);
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function isDesignRequest(v: unknown): v is DesignRequest {
  const r = v as DesignRequest;
  return (
    !!r &&
    (typeof r.image === "string" || r.image === null) &&
    typeof r.width === "number" &&
    typeof r.height === "number" &&
    Array.isArray(r.notes) &&
    typeof r.brief === "string"
  );
}

const MIME: Record<string, string> = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

async function serveStatic(url: string, res: ServerResponse) {
  const rel = decodeURIComponent(url.split("?")[0]);
  let file = path.join(DIST, rel);
  if (!file.startsWith(DIST) || !existsSync(file) || rel === "/") file = path.join(DIST, "index.html");
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  res.end(await readFile(file));
}

createServer(async (req, res) => {
  try {
    if (req.url === "/api/health") {
      return send(res, 200, { ok: true, model: MODEL });
    }
    if (req.url === "/api/design" && req.method === "POST") {
      const body = await readJson(req);
      if (!isDesignRequest(body)) return send(res, 400, { error: "Malformed request." });
      const result = await generateDesign(body);
      return send(res, 200, result);
    }
    if ((req.url === "/api/describe" || req.url === "/api/refine") && req.method === "POST") {
      const body = (await readJson(req)) as { text?: unknown; image?: unknown };
      if (typeof body?.text !== "string") return send(res, 400, { error: "Malformed request." });
      if (req.url === "/api/refine") return send(res, 200, await refineText(body.text));
      return send(res, 200, await describeBoardText(body.text, typeof body.image === "string" ? body.image : null));
    }
    if (req.url?.startsWith("/api/")) return send(res, 404, { error: "Not found." });
    if (existsSync(DIST)) return await serveStatic(req.url ?? "/", res);
    send(res, 404, { error: "Run `npm run dev` and open the Vite URL, or `npm run build` first." });
  } catch (err) {
    if (err instanceof AgentError) return send(res, err.status, { error: err.message });
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.CredentialsError) {
      return send(res, 401, { error: "No valid Anthropic credentials on the server. Set ANTHROPIC_API_KEY or run `ant auth login`." });
    }
    if (err instanceof Anthropic.RateLimitError) return send(res, 429, { error: "Rate limited. Try again in a moment." });
    if (err instanceof Anthropic.APIError) return send(res, 502, { error: `Agent error ${err.status}: ${err.message}` });
    if (err instanceof SyntaxError) return send(res, 400, { error: "Invalid JSON." });
    console.error(err);
    send(res, 500, { error: "Unexpected server error." });
  }
}).listen(PORT, () => console.log(`Vizworks agent server on http://localhost:${PORT} (model ${MODEL})`));
