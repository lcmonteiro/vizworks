// A small proxy you run on your own machine so the Vizworks web page can sign in with
// GitHub Copilot. Browsers can't call github.com, api.github.com or api.githubcopilot.com
// directly (no CORS headers), so the page calls this instead and it forwards the request.
//
//   npm run copilot-proxy            # listens on http://localhost:8788
//
// It forwards only a fixed set of paths, accepts only listed web origins, listens on
// 127.0.0.1 only, and stores and logs nothing: tokens just pass through.
//
//   /github/login/device/code, /github/login/oauth/access_token   -> github.com
//   /api/copilot_internal/v2/token                                -> api.github.com
//   /copilot/chat/completions, /copilot/models                    -> api.githubcopilot.com
//
// Settings (environment variables):
//   PORT             default 8788
//   ALLOWED_ORIGINS  comma-separated web origins; default https://lcmonteiro.github.io and the local dev server
//   GHE_HOSTS        GitHub Enterprise hosts the page may ask for, comma-separated (default none)
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

const ALLOW = {
  github: ["/login/device/code", "/login/oauth/access_token"],
  api: ["/copilot_internal/v2/token"],
  copilot: ["/chat/completions", "/models"],
};
const DEFAULT_ORIGINS = "https://lcmonteiro.github.io,http://localhost:5173,http://127.0.0.1:5173";
const STRIP = ["origin", "referer", "host", "connection", "content-length", "x-github-host", "x-copilot-host", "access-control-request-private-network", "accept-encoding", "accept-language"];

const list = (v) => (v ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const isCopilotHost = (h) => h === "githubcopilot.com" || h.endsWith(".githubcopilot.com");

/** The host a request goes to, or null when it isn't allowed. The page names an enterprise host or a Copilot address in headers. */
function targetHost(prefix, headers, env) {
  const ghe = String(headers["x-github-host"] ?? "").trim().toLowerCase();
  if (prefix === "copilot") {
    const h = String(headers["x-copilot-host"] ?? "api.githubcopilot.com").trim().toLowerCase();
    return isCopilotHost(h) ? h : null;
  }
  if (!ghe) return prefix === "github" ? "github.com" : "api.github.com";
  if (!list(env.GHE_HOSTS).includes(ghe)) return null;
  return prefix === "github" ? ghe : `api.${ghe}`;
}

export function createProxy({ env = process.env, fetchImpl = fetch } = {}) {
  const origins = list(env.ALLOWED_ORIGINS ?? DEFAULT_ORIGINS);
  return createServer(async (req, res) => {
    const origin = String(req.headers.origin ?? "").toLowerCase();
    const send = (status, body, extra = {}) => {
      res.writeHead(status, { "content-type": "text/plain", ...extra });
      res.end(body);
    };
    if (!origins.includes(origin)) return send(403, "Origin not allowed. Set ALLOWED_ORIGINS to include it.");
    const cors = {
      "access-control-allow-origin": req.headers.origin,
      "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-max-age": "600",
      vary: "origin",
    };
    // Chrome asks permission to reach a local address from a public page (Private Network Access).
    if (req.headers["access-control-request-private-network"]) cors["access-control-allow-private-network"] = "true";
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      return res.end();
    }

    const [, prefix, ...rest] = new URL(req.url ?? "/", "http://localhost").pathname.split("/");
    const path = "/" + rest.join("/");
    if (!ALLOW[prefix]?.includes(path)) return send(404, "Not found", cors);
    const host = targetHost(prefix, req.headers, env);
    if (!host) return send(403, "Host not allowed. For GitHub Enterprise set GHE_HOSTS.", cors);

    const headers = { ...req.headers };
    for (const h of STRIP) delete headers[h];
    for (const h of Object.keys(headers)) if (h.startsWith("sec-")) delete headers[h];
    const chunks = [];
    for await (const c of req) chunks.push(c);
    try {
      const up = await fetchImpl(`https://${host}${path}`, { method: req.method, headers, body: req.method === "GET" ? undefined : Buffer.concat(chunks) });
      const out = {};
      up.headers.forEach((v, k) => {
        if (!["content-encoding", "content-length", "transfer-encoding", "connection"].includes(k)) out[k] = v;
      });
      res.writeHead(up.status, { ...out, ...cors });
      if (up.body) Readable.fromWeb(up.body).pipe(res);
      else res.end();
    } catch {
      send(502, `Couldn't reach ${host}.`, cors);
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8788);
  createProxy().listen(port, "127.0.0.1", () => console.log(`Copilot proxy on http://localhost:${port}. Put that address in Vizworks Setup, under GitHub Copilot.`));
}
