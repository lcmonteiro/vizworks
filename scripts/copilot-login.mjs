// Signs in to GitHub Copilot from the terminal and prints a Copilot API key to paste into
// Vizworks Setup (OpenAI-compatible: Base URL, API key, Extra headers, Model).
//
//   npm run copilot-login                      # github.com
//   npm run copilot-login -- --ghe-host example.ghe.com
//   npm run copilot-login -- --models          # also list the models your account can use
//   npm run copilot-login -- --key             # print only the key (prompts go to stderr)
//   npm run copilot-login -- --json            # print JSON only (for scripts)
//   npm run copilot-login -- --session         # use the short-lived session key instead (fallback)
//   curl -fsSL https://raw.githubusercontent.com/lcmonteiro/vizworks/main/scripts/copilot-login.mjs | node --input-type=module - --models   # no clone needed
//   npm run copilot-login -- --new             # ignore the saved sign-in and log in again
//
// UNOFFICIAL: it uses the GitHub CLI's public client id and Copilot's internal token endpoint,
// which GitHub doesn't document and may change or block. The key it prints is the long-lived
// GitHub access token, kept in ~/.config/vizworks/copilot.json (owner-only); treat it as a secret.
// It still asks Copilot for a session to check access and find the API address. If your Copilot
// API rejects the access token, use --session: that key expires after about 25-30 minutes.
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CLIENT_ID = "Iv1.b507a08c87ecfe98"; // GitHub CLI's public client id (no secret needed)
const EDITOR_HEADERS = { "Editor-Version": "vscode/1.95.0", "Copilot-Language-Server-Version": "1.246.0", "Copilot-Integration-Id": "vscode-chat" };
const DEFAULT_API = "https://api.githubcopilot.com";
const CACHE = path.join(homedir(), ".config", "vizworks", "copilot.json");

const bare = (v) => v.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
const hosts = (ghe) => {
  const g = bare(ghe ?? "");
  return { web: `https://${g || "github.com"}`, api: `https://${g ? `api.${g}` : "api.github.com"}`, key: g || "github.com" };
};

function parseArgs(argv) {
  const o = { ghe: "", json: false, key: false, models: false, fresh: false, session: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ghe-host") o.ghe = argv[++i] ?? "";
    else if (a.startsWith("--ghe-host=")) o.ghe = a.slice(11);
    else if (a === "--json") o.json = true;
    else if (a === "--key" || a === "-k") o.key = true;
    else if (a === "--models") o.models = true;
    else if (a === "--new") o.fresh = true;
    else if (a === "--session") o.session = true;
    else if (a === "-h" || a === "--help") o.help = true;
    else throw new Error(`Unknown option ${a}. Try --help.`);
  }
  return o;
}

const HELP = `Usage: npm run copilot-login -- [--key] [--ghe-host HOST] [--models] [--json] [--new] [--session]
Prints a Copilot base URL and API key for Vizworks Setup (OpenAI-compatible).
--key, -k   print only the key (sign-in prompts go to stderr, so $(...) and pipes get just the key)
--session   use the short-lived session key (about 30 minutes) instead of the long-lived GitHub
            access token, if your Copilot API rejects the access token. Keep the access token secret.`;

export async function main(argv, io = {}) {
  const fetchImpl = io.fetch ?? fetch;
  const cache = io.cache ?? CACHE;
  const say = io.say ?? ((m) => console.error(m)); // prompts go to stderr so --json stays clean
  const out = io.out ?? ((m) => console.log(m));
  const sleep = io.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const o = parseArgs(argv);
  if (o.help) return out(HELP);
  const h = hosts(o.ghe);

  const entries = await readFile(cache, "utf8").then((t) => JSON.parse(t), () => ({}));
  const save = async (token) => {
    await mkdir(path.dirname(cache), { recursive: true, mode: 0o700 });
    await writeFile(cache, JSON.stringify({ ...entries, [h.key]: { access_token: token } }, null, 2), { mode: 0o600 });
    await chmod(cache, 0o600);
  };

  const exchange = async (token) => {
    const res = await fetchImpl(`${h.api}/copilot_internal/v2/token`, { headers: { authorization: `token ${token}`, accept: "application/json", ...EDITOR_HEADERS } });
    if (res.status === 401 || res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub returned ${res.status} for the Copilot token.`);
    return res.json();
  };

  const deviceLogin = async () => {
    const post = async (p, body) => {
      const res = await fetchImpl(`${h.web}${p}`, { method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`GitHub returned ${res.status}.`);
      return res.json();
    };
    const d = await post("/login/device/code", { client_id: CLIENT_ID, scope: "read:user" });
    say(`\nOpen ${d.verification_uri} and enter the code:  ${d.user_code}\nWaiting for you to approve (expires in ${Math.round(d.expires_in / 60)} min)…`);
    let interval = d.interval ?? 5;
    const deadline = Date.now() + d.expires_in * 1000;
    while (Date.now() < deadline) {
      await sleep(interval * 1000);
      const p = await post("/login/oauth/access_token", { client_id: CLIENT_ID, device_code: d.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
      if (p.access_token) return p.access_token;
      if (p.error === "authorization_pending") continue;
      if (p.error === "slow_down") {
        interval += 5;
        continue;
      }
      throw new Error(p.error_description || p.error || "GitHub sign-in failed.");
    }
    throw new Error("The code expired. Run it again.");
  };

  let token = o.fresh ? null : entries[h.key]?.access_token ?? null;
  let session = token ? await exchange(token) : null;
  if (!session) {
    if (token) say("The saved sign-in no longer works; signing in again.");
    token = await deviceLogin();
    await save(token);
    session = await exchange(token);
    if (!session) throw new Error("Signed in, but GitHub says this account has no Copilot access.");
  }

  const base = session.endpoints?.api ?? DEFAULT_API;
  const expires = new Date(session.expires_at * 1000);
  let models;
  if (o.models) {
    const res = await fetchImpl(`${base}/models`, { headers: { authorization: `Bearer ${session.token}`, ...EDITOR_HEADERS } });
    models = res.ok ? ((await res.json()).data ?? []).map((m) => m.id) : [];
    if (!res.ok) say(`Couldn't list models (${res.status}).`);
  }

  const apiKey = o.session ? session.token : token;
  if (o.key) return out(apiKey);
  if (o.json) return out(JSON.stringify({ baseUrl: base, apiKey, ...(o.session ? { expiresAt: expires.toISOString() } : {}), headers: EDITOR_HEADERS, ...(models ? { models } : {}) }, null, 2));
  const mins = Math.max(0, Math.round((expires.getTime() - Date.now()) / 60000));
  const life = o.session
    ? `Expires:   ${expires.toLocaleString()} (in about ${mins} min). Run this again for a fresh key.`
    : "This is your GitHub access token: it doesn't expire on its own, so keep it secret. If Copilot rejects it, run again with --session.";
  out(`Base URL:  ${base}\nAPI key:   ${apiKey}\n${life}\n\nExtra headers (paste into Setup):\n${Object.entries(EDITOR_HEADERS).map(([k, v]) => `${k}: ${v}`).join("\n")}\n${models ? `\nModels: ${models.join(", ") || "(none listed)"}\n` : "\nModel: pick one with --models (for example gpt-4o).\n"}`);
}

// Run when started as a script, or piped to node (`curl ... | node --input-type=module -`, where
// argv[1] is "-" or missing); stay quiet when imported (tests).
const entry = process.argv[1];
if (!entry || entry === "-" || entry === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`Error: ${e.message}`);
    process.exit(1);
  });
}
