// Builds the app as one self-contained HTML file for publishing as a Claude
// artifact, where Generate design asks Claude from the page (no server).
import { build } from "vite";
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import path from "node:path";

const out = "dist-artifact";
await build({ build: { outDir: out, emptyOutDir: true, assetsInlineLimit: 100_000_000 }, logLevel: "warn" });

let html = readFileSync(path.join(out, "index.html"), "utf8");
const assets = path.join(out, "assets");
for (const file of readdirSync(assets)) {
  const code = readFileSync(path.join(assets, file), "utf8");
  if (file.endsWith(".js")) {
    const tag = new RegExp(`<script type="module" crossorigin src="/assets/${file}"></script>`);
    // Run after the body exists, as the module script would.
    html = html.replace(tag, "").replace("</body>", () => `<script type="module">${code.replace(/<\/script/g, "<\\/script")}</script>\n</body>`);
  } else if (file.endsWith(".css")) {
    html = html.replace(new RegExp(`<link rel="stylesheet" crossorigin href="/assets/${file}">`), () => `<style>${code}</style>`);
  }
}
// The icon and manifest links point at files a single page doesn't have.
html = html.replace(/\s*<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*>/g, "");
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "vizworks.html"), html);
console.log(`Wrote ${out}/vizworks.html (${(html.length / 1024).toFixed(0)} KB)`);
