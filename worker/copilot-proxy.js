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
// Then paste the worker's URL into Setup, under GitHub Copilot.

const TARGETS = {
  github: { host: "github.com", allow: ["/login/device/code", "/login/oauth/access_token"] },
  api: { host: "api.github.com", allow: ["/copilot_internal/v2/token"] },
  copilot: { host: "api.githubcopilot.com", allow: ["/chat/completions", "/models"] },
};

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
    const target = TARGETS[prefix];
    const path = "/" + rest.join("/");
    if (!target || !target.allow.includes(path)) return new Response("Not found", { status: 404, headers: cors });

    const headers = new Headers(request.headers);
    for (const h of ["origin", "referer", "host", "cf-connecting-ip", "x-forwarded-for"]) headers.delete(h);
    const upstream = await fetch(`https://${target.host}${path}`, { method: request.method, headers, body: request.method === "GET" ? undefined : request.body });
    const out = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(cors)) out.set(k, v);
    return new Response(upstream.body, { status: upstream.status, headers: out });
  },
};
