# Vizworks

A sketch-and-prompt whiteboard. Draw rough shapes, drop notes next to them, and let an agent (Claude) turn it into a polished design. Everything you put on the board is a suggestion; the agent decides the final look.

## Two layers

- **Persistent layer:** the design. The agent keeps it; each round starts from it.
- **Changes layer:** what you have done since the last design. **Additions** are pencil strokes, text boxes and hints. **Removals** are parts of the design you erased: they show in red until you commit.

The **eraser** has two options. **Changes** erases your own marks (strokes, and removals you marked: erasing a red mark takes the removal back); nothing reaches the agent. **Design** erases a part of the persistent layer: the element under the eraser is marked for removal. Press **Update design** and the agent applies the additions and removals and the result becomes the new persistent layer. What you erased stays erased even if the agent forgets to remove it.

## What goes on a board

- **Board:** the round button at the top of the stack at the bottom right (hover it for the board's name), opens the board as a document in a panel on the left, shaped like the Change log; the button hides while the panel is open and comes back when you close it. On a desktop screen both panels dock on the left at one third of the screen width (on a phone they sit under the board). Only one panel (Board or Change log) is open at a time: opening one closes the other, and the Change log button behaves the same way. Next to Name and What the board is about a small **Generate** button asks Claude to suggest that field from what is on the board (a picture of the drawing as it stands, plus its text, hints and commit log); Ctrl+Z undoes it. It is laid out as **Name**, **What the board is about** (what it is for, audience, tone) and **Transformation style** (how far to go, how loosely to read the sketch), both sent to the agent with every request and buttons **Save** and **New**. Below them a search box is always open over the saved boards: with nothing typed it lists the 5 most recent, and typing searches all of them (click one to replace this board with it, × to delete it). The vault is this browser's own storage, noted in small text at the bottom: a page, and an artifact in particular, cannot reach a folder or download files, so it is per browser and per device. Ctrl+Z brings back the board you replaced by opening or starting a new one. An **E-ink** toggle in the panel header turns the e-ink theme on or off; the choice is remembered per browser. The E-ink theme is for color e-ink tablets: black on white, four flat inks, outlines instead of shadows or tints, and a 3px floor on line width. Themes are variable blocks in `src/themes/*.css` (`[data-theme="name"]`), registered in `src/theme/themes.ts`; the picture sent to Claude is always drawn in the light colors.
- **Toolbar:** the top row holds the tools (pencil, text, eraser, eye) plus undo, redo and clear. The board opens in the eye (navigation) mode, and the how-to hint on an empty board only shows there. Pressing **Commit**, or opening the **Change log**, switches to the eye (navigation) mode. **Board**, **Change log** and **Commit** are round icon buttons stacked in the bottom-right corner of the board, in that order from the top (Commit, the main action, is a little larger). Each tool's options appear in a second row only while that tool is selected: pencil colour and thickness, text font, bold, italic and size (they change the selected text box, or the next one you place), eraser size, and for the eye zoom and fit to drawing.
- **Pencil and eraser:** draw rough shapes; erase strokes by touching them.
- **Eye:** drag to look around the board; wheel, Ctrl + wheel, pinch, or the + / − buttons to zoom; **Fit to drawing** frames everything.
- **Text box:** pick the **T** tool and tap where it goes. This is wording that belongs in the design. The frame only shows while you edit or select the text; otherwise the board shows just the text. The box is centred on the spot you pressed, grows to fit the text (it wraps at about 320px), and can be moved by dragging its edge or the grip above it. Outside the text tool the text is just text: it can't be selected or edited.
- **Hints for the agent:** in the eye (navigation) mode, hold a spot (long press) and a speech bubble appears with its tail pointing at that spot. Write anything about it: an instruction ("make this a circle"), a question ("what colour fits?"), a suggestion. No categories.
- **Double-click** the board to switch between the pencil and the eye.

The agent's answers to hints appear in the bubble and in the change log.

## The loop

1. Sketch with the pen and add notes. Optionally say what you are designing and how far Claude may go in the two Instructions boxes (what the board is about, transformation style).
2. Press **Commit**. The board is rendered to an image with numbered notes and sent to Claude, which returns an SVG design, a short summary and answers to your questions.
3. Each commit is recorded in the **Change log** (side panel) as a delta: only what it added, changed or removed (with a picture of just that), plus the summary and answers. All the deltas added up make the current design. The design appears on the board where your sketch was, and your sketch and hints are cleared, leaving just the design. The agent's replies to your hints show in a card over the board (and in the change log). Draw on top of the design and add hints, then press **Commit** again: the agent sees the current design plus your new marks and edits it.

The Change log holds just the commits and a **Copy SVG** button (the chosen commit's design, or the latest). Tap a commit to see the board as of then, its own changes at full strength and earlier work faded. A chosen commit also offers **Reset** (drop every later commit) and **Remove** (drop just that commit's changes and apply the later ones again where they still fit; an addition whose neighbour is gone goes on top); Ctrl+Z undoes both.

## Run it

```bash
npm install
ant auth login        # or: export ANTHROPIC_API_KEY=...
npm run dev           # web on http://localhost:5173, agent server on :8787
```

Production: `npm run build && npm start` serves the app and API on port 8787 (`PORT` to change).

The model defaults to `claude-opus-5-5`; set `VIZWORKS_MODEL` to use another. Credentials stay on the server; the browser never sees them.

## Tests

`npm test` runs the unit tests in `tests/` (Vitest): reading model replies, building the prompt, saved settings and boards, and `scripts/copilot-login.mjs`. CI (`.github/workflows/ci.yml`) runs the type check, the tests and the Pages build on every push to `main` and every pull request.

## Why updates are cheaper and more precise

- Every element of a design gets an id. A hint is tied to the element under its pointed spot, and the agent receives that element's id and markup, not only x/y coordinates.
- On updates the agent can answer with edits (replace, remove, insert, append by element id) instead of rewriting the whole SVG. Output tokens, which cost most and set the wait, drop from the whole design to the changed parts. If an edit does not apply, the app asks once more for the whole SVG.
- When the new marks are only hints tied to elements, the sketch image is not sent at all; the SVG and the targets are enough. A first sketch, new strokes, text boxes, or a hint not on any element still send the image.
- Patching is only offered when every new mark lies inside the current design; otherwise the agent returns a whole SVG with a larger frame.

## Static site (GitHub Pages)

`npm run build:pages` builds the app for GitHub Pages (`dist/`, served from `/vizworks/`). There is no server: before the whiteboard opens, a **Setup** page asks for

- **Your Anthropic API key.** Kept in this browser's storage and sent only to `api.anthropic.com` (the page calls the API directly). Use a key with a spending limit.
- **Where boards are saved:** this browser's storage, or a folder on your computer (one `.vizworks.json` file per board). The folder option uses the File System Access API: Chrome, Edge and Opera on desktop only. After a restart the browser may ask you to allow the folder again.

Setup can be reopened from the Board panel.

**Which model.** Setup offers two sources: **Anthropic** (a key) and **OpenAI-compatible**, with buttons for **OpenRouter** (address filled in), **Copilot** (address and headers filled in; an optional GitHub Enterprise host and address) and **Other** (a base URL, optional extra headers). The model must accept images and the service must allow browser requests (CORS). A small **E-ink** toggle in the corner of the Setup box switches the theme. The Node server can use any OpenAI-compatible service too: set `VIZWORKS_OPENAI_BASE_URL`, `VIZWORKS_OPENAI_API_KEY` and `VIZWORKS_MODEL`. The Anthropic calls are in `src/agent/anthropicCalls.ts` and the OpenAI-compatible ones in `src/agent/openaiCalls.ts`.

**GitHub Copilot (unofficial, terminal).** `npm run copilot-login` (or, without cloning, `curl -fsSL https://raw.githubusercontent.com/lcmonteiro/vizworks/main/scripts/copilot-login.mjs | node --input-type=module - --models`; add `--key` to print only the key, e.g. `KEY=$(npm run -s copilot-login -- --key)`) signs in with GitHub's device flow, keeps the GitHub token in `~/.config/vizworks/copilot.json` (owner-only), and prints a Copilot **base URL**, **API key** and the **extra headers** Copilot requires, to paste into the OpenAI-compatible fields (add `--models` to list models, `--ghe-host example.ghe.com` for GitHub Enterprise, `--json` for scripts). It uses the GitHub CLI's public client id and Copilot's internal token endpoint, which GitHub doesn't document and may change or block. The printed key is a session token that **expires after about 25 to 30 minutes**; run the command again for a new one (no new approval is needed). A browser page probably can't call `api.githubcopilot.com` itself (CORS), so on the static site this may not work; with the Node server (`VIZWORKS_OPENAI_BASE_URL` set to the printed base URL) it doesn't depend on the browser.

`.github/workflows/pages.yml` deploys on every push to `main`; enable it once under Settings, Pages, Source: GitHub Actions. The Claude artifact build and the Node server are unchanged.

## Claude artifact preview

`npm run build:artifact` writes `dist-artifact/vizworks.html`, the whole app in one file. Published as a Claude artifact (declaring the `sample` capability with images), **Commit** asks Claude straight from the page on the viewer's own account, with no server or key. Downloads are blocked there, so the SVG and the brief are copied instead.

## Controls

| Input | Action |
|---|---|
| P / T / E / V | Pencil / text box / eraser / eye (look around and zoom) |
| Double-click | Toggle pencil and eye |
| Long press (eye mode) | Hint bubble for the agent, pointing at that spot |
| Tap (text tool) | New text at that spot |
| Wheel, Ctrl + wheel, pinch | Scroll, zoom |
| + / − / 1 | Zoom in / zoom out / fit to drawing |
| Space (held) | Move |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |

The board is saved in your browser's local storage.

## Layout

- `src/App.tsx`: wires state, hooks and components together
- `src/domain/`: pure logic and types (geometry, camera math, erasing, SVG tools, prompt, snapshot)
- `src/agent/`: the `DesignAgent` interface with two implementations (Claude artifact runtime, local server)
- `src/state/`: board state with undo/redo, and the `BoardStorage` interface (localStorage by default)
- `src/hooks/`: camera, keyboard shortcuts, long press, generate flow and other behavior
- `src/components/`: the canvas (`Board`), `NoteCard`, `Toolbar`, `AgentPanel` and other UI
- `server/agent.ts`: the Claude call (Anthropic TypeScript SDK, structured JSON output)
- `server/index.ts`: small HTTP server for `/api/design` and the built app
