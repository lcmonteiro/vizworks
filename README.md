# Vizworks

A sketch-and-prompt whiteboard. Draw rough shapes, drop notes next to them, and let an agent (Claude) turn it into a polished design. Everything you put on the board is a suggestion; the agent decides the final look.

## Notes talk to the agent

Each note has an intent, shown by its colour and set from its header:

| Intent | Meaning | Example |
|---|---|---|
| **Idea** (yellow) | A suggestion or label | "hero image here" |
| **Change** (blue) | An instruction to apply | "make this a circle" |
| **Ask** (pink) | A question for the agent | "what colour fits?" |

The agent's answers appear under each note and in the side panel.

## The loop

1. Sketch with the pen and add notes. Optionally say what you are designing in the side panel.
2. Press **Generate design**. The board is rendered to an image with numbered notes and sent to Claude, which returns an SVG design, a short summary and answers to your questions.
3. The design appears on the board where your sketch was. Draw on top of it and add new notes, then press **Update design**: the agent sees the current design plus your new marks and edits it. **Clear sketch, keep design** wipes your marks for the next round.

You can also **Download SVG**, or **Export sketch + brief** (a PNG plus a JSON of every note) to hand the board to any other agent.

## Run it

```bash
npm install
ant auth login        # or: export ANTHROPIC_API_KEY=...
npm run dev           # web on http://localhost:5173, agent server on :8787
```

Production: `npm run build && npm start` serves the app and API on port 8787 (`PORT` to change).

The model defaults to `claude-opus-5-5`; set `VIZWORKS_MODEL` to use another. Credentials stay on the server; the browser never sees them.

## Claude artifact preview

`npm run build:artifact` writes `dist-artifact/vizworks.html`, the whole app in one file. Published as a Claude artifact (declaring the `sample` capability with images), **Generate design** asks Claude straight from the page on the viewer's own account, with no server or key. Downloads are blocked there, so the SVG and the brief are copied instead.

## Controls

| Key | Tool |
|---|---|
| V | Select / move (drag strokes; drag notes by their header) |
| P | Pen |
| E | Eraser |
| N | Note (pick Idea / Change / Ask in the toolbar, then click) |
| H or hold Space | Pan |
| Wheel / Ctrl + wheel | Scroll / zoom |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |
| Delete | Delete selection |
| 1 | Fit to content |

The board is saved in your browser's local storage.

## Layout

- `src/Board.tsx`: the canvas (drawing, erasing, notes, pan and zoom, design overlay)
- `src/App.tsx`: toolbar and agent panel
- `src/snapshot.ts`: renders the board to the PNG the agent sees, with numbered notes
- `server/agent.ts`: the Claude call (Anthropic TypeScript SDK, structured JSON output)
- `server/index.ts`: small HTTP server for `/api/design` and the built app
