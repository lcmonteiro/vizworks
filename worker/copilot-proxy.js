// A tiny proxy so the static site can sign in with GitHub Copilot.
// Browsers can't call github.com, api.github.com or api.githubcopilot.com
// directly (no CORS), so this Worker forwards a fixed set of paths and adds the
// CORS headers. It stores nothing and logs nothing; tokens only pass through.
//
//   <worker>/github/login/device/code, /github/login/oauth/access_token  -> github.com
//   <worker>/api/copilot_internal/v2/token                                -> api.github.com
//   <worker>/copilot/chat/completions, /copilot/models                   -> api.githubcopilot.com
//
// Deploy (Cloudflare Workers, free plan is enough):
//   npx wrangler deploy worker/copilot-proxy.js --name vizworks-copilot-proxy --compatibility-date 2025-01-01
//   npx wrangler secret put ALLOWED_ORIGIN    # e.g. https://lcmonteiro.github.io (comma-separate several) (comma-separate several)
// GitHub Enterprise (optional): npx wrangler secret put GHE_HOSTS   # e.g. example.ghe.com
// Then paste the worker's URL into Setup, under GitHub Copilot.

const ALLOW = {
  github: ["/login/device/code", "/login/oauth/access_token"],
  api: ["/copilot_internal/v2/token"],
  copilot: ["/chat/completions", "/models"],
};

// GitHub Enterprise: the client sends `x-github-host: example.ghe.com`; it is only used when listed in GHE_HOSTS
// (comma-separated secret/var). The Copilot address comes in `x-copilot-host`; it must be a githubcopilot.com host.
const isCopilotHost = (h) => h === "githubcopilot.com" || h.endsWith(".githubcopilot.com");

function targetHost(prefix, request, env) {
  const ghe = (request.headers.get("x-github-host") ?? "").trim().toLowerCase();
  if (prefix === "copilot") {
    const h = (request.headers.get("x-copilot-host") ?? "api.githubcopilot.com").trim().toLowerCase();
    return isCopilotHost(h) ? h : null;
  }
  if (!ghe) return prefix === "github" ? "github.com" : "api.github.com";
  const listed = (env.GHE_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (!listed.includes(ghe)) return null;
  return prefix === "github" ? ghe : `api.${ghe}`;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("origin") ?? "";
    const allowed = (env.ALLOWED_ORIGIN ?? "").split(",").map((o) => o.trim()).filter(Boolean);
    if (!allowed.includes(origin)) return new Response("Origin not allowed", { status: 403 });
    const cors = {
      "access-control-allow-origin": origin,
      "access-control-allow-headers": request.headers.get("access-control-request-headers") ?? "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-max-age": "86400",
      vary: "origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const { pathname } = new URL(request.url);
    const [, prefix, ...rest] = pathname.split("/");
    const path = "/" + rest.join("/");
    if (!ALLOW[prefix] || !ALLOW[prefix].includes(path)) return new Response("Not found", { status: 404, headers: cors });
    const host = targetHost(prefix, request, env);
    if (!host) return new Response("Host not allowed", { status: 403, headers: cors });

    const headers = new Headers(request.headers);
    for (const h of ["origin", "referer", "host", "cf-connecting-ip", "x-forwarded-for", "x-github-host", "x-copilot-host"]) headers.delete(h);
    const upstream = await fetch(`https://${host}${path}`, { method: request.method, headers, body: request.method === "GET" ? undefined : request.body });
    const out = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(cors)) out.set(k, v);
    return new Response(upstream.body, { status: upstream.status, headers: out });
  },
};
