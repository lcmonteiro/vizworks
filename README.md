# Vizworks

A sketch-and-prompt whiteboard. Draw rough shapes, drop notes beside them, press **Commit**, and Claude turns the board into a polished design. Everything you draw is a suggestion; Claude decides the final look.

**Try it: https://lcmonteiro.github.io/vizworks/**

## How it works

1. Sketch with the pencil, add text boxes, and long-press any spot to leave a hint ("make this a circle").
2. Press **Commit**. Claude returns an SVG design, a short summary and answers to your hints.
3. The design replaces your sketch on the board. Draw on top and commit again; Claude edits the current design.

Every commit is kept in the **Change log**, where you can view, reset to, or remove any step. Boards are saved in your browser.

| Key | Action |
|---|---|
| E / P / T / S / V | Eraser / pencil / text / select / eye (pan and zoom) |
| S, then tap a part (hold on more to group them), or drag a box, | Move, scale (corner handles or ±), stretch one side (side handles; drag past the other side to mirror), turn (round handle, Shift snaps 15°) and delete (Del) parts of the design. These are intents: the original stays as a faded shadow, and Commit sends them to the agent to align and work into the design |
| Long press (eye) | Hint for Claude |
| Scroll wheel (eye) | Zoom in and out around the cursor, in small steps (trackpad pinch also zooms; Shift + wheel pans) |
| + / - (eye) | Zoom in and out in small steps |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |

## Quick start

```bash
npm install
export ANTHROPIC_API_KEY=...   # or: ant auth login
npm run dev                    # app on :5173, agent server on :8787
```

For production, `npm run build && npm start` serves the app and API on port 8787 (`PORT` to change). The model defaults to `claude-opus-5-5`; set `VIZWORKS_MODEL` to change it. Credentials stay on the server.

## Providers

The hosted site has no server. Its **Setup** page asks for a provider and stores everything in your browser:

- **Anthropic:** paste an API key (use one with a spending limit).
- **OpenAI-compatible:** pick **OpenRouter**, **Copilot** or **Other** (any base URL). The model must accept images, and the service must allow browser requests (CORS).

The Node server can use any OpenAI-compatible service as well: set `VIZWORKS_OPENAI_BASE_URL`, `VIZWORKS_OPENAI_API_KEY` and `VIZWORKS_MODEL`.

### GitHub Copilot (unofficial)

Get a Copilot key from the terminal, then paste it into Setup:

```bash
curl -fsSL https://raw.githubusercontent.com/lcmonteiro/vizworks/main/scripts/copilot-login.mjs \
  | node --input-type=module -
```

It prints the base URL, your GitHub access token (the API key) and extra headers Copilot needs. The first run asks you to approve a device code in the browser. From a clone, use `npm run copilot-login -- <options>` instead of `curl`.

The login involves two tokens:

| Token | Lifetime | Use |
|---|---|---|
| GitHub access token (default) | Long-lived | Paste into Setup as the Copilot token. Saved in `~/.config/vizworks/copilot.json` (owner-only). Keep it secret. |
| Copilot session key (`tid=...;exp=...`, `--session`) | About 30 minutes | Fallback if your Copilot API rejects the access token. Run the command again when it expires. |

Options (combine them; append to the `curl` or `npm run` command):

| Option | Effect |
|---|---|
| *(none)* | Print base URL, access token and extra headers |
| `--ghe-host <company>.ghe.com` | Use GitHub Enterprise instead of github.com (each host keeps its own saved token) |
| `--models` | Also list the models your account can use |
| `--json` | Print base URL, key and headers as JSON |
| `--key`, `-k` | Print only the key (sign-in prompts go to stderr) |
| `--session` | Use the session key instead of the access token in any of the outputs above |
| `--new` | Ignore the saved token and sign in again, getting a new access token |
| `--help`, `-h` | Show usage |

No browser approval is needed again while the saved access token works. To print only the access token, use `--key`; to force a new one, add `--new`.

In the GitHub Enterprise commands, replace `<company>` with your company's host name (for example `acme` for `acme.ghe.com`). Leaving the `<` `>` in place makes the shell fail.

github.com, print the saved access token:

```bash
curl -fsSL https://raw.githubusercontent.com/lcmonteiro/vizworks/main/scripts/copilot-login.mjs \
  | node --input-type=module - --key
```

github.com, sign in again and print the new access token:

```bash
curl -fsSL https://raw.githubusercontent.com/lcmonteiro/vizworks/main/scripts/copilot-login.mjs \
  | node --input-type=module - --new --key
```

GitHub Enterprise, print the saved access token:

```bash
curl -fsSL https://raw.githubusercontent.com/lcmonteiro/vizworks/main/scripts/copilot-login.mjs \
  | node --input-type=module - --key --ghe-host <company>.ghe.com
```

GitHub Enterprise, sign in again and print the new access token:

```bash
curl -fsSL https://raw.githubusercontent.com/lcmonteiro/vizworks/main/scripts/copilot-login.mjs \
  | node --input-type=module - --new --key --ghe-host <company>.ghe.com
```

Fallback, print only a short-lived session key:

```bash
curl -fsSL https://raw.githubusercontent.com/lcmonteiro/vizworks/main/scripts/copilot-login.mjs \
  | node --input-type=module - --session --key --ghe-host <company>.ghe.com
```

The access token is saved in `~/.config/vizworks/copilot.json`, under the host name (`github.com` or your Enterprise host).

This relies on undocumented Copilot endpoints, and browsers may block them (CORS), so it works most reliably through the Node server.

## Develop

```bash
npm test               # unit tests (Vitest)
npm run typecheck
npm run build:pages    # static site for GitHub Pages
npm run build:artifact # single-file Claude artifact
```

CI runs the type check, tests and Pages build on every push and pull request; pushes to `main` deploy the site.

Code layout: `src/domain/` (pure logic), `src/agent/` (provider calls), `src/state/`, `src/hooks/`, `src/components/`, and `server/` (the Node agent server).
