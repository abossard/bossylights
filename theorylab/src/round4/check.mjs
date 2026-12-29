// node theorylab/src/round4/check.mjs: no size in pixels, no widget that imports another widget, no name of a layout in the code.
import { readdirSync, readFileSync } from "node:fs";
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8"), files = readdirSync(new URL(".", import.meta.url)).filter((f) => /\.(jsx?|css)$/.test(f)), bad = [];
const table = [...read("widgets.jsx").matchAll(/from "\.\/([\w.]+\.jsx)"/g)].map((m) => m[1]).filter((f) => f !== "parts.jsx"), names = [...read("layouts.js").matchAll(/layout\("([^"]+)", \d+, \d+/g)].map((m) => m[1]);
for (const f of files) read(f).split("\n").forEach((line, i) => {
  const say = (why) => bad.push(`${f}:${i + 1} ${why}`), px = f.endsWith(".css") ? [...line.matchAll(/(\d+(?:\.\d+)?)px/g)].some((m) => Number(m[1]) > 3) : /(width|height|size)[^;,]{0,40}[\d}]px|<col width/.test(line);
  if (px || /inner(Width|Height)/.test(line)) say("a size in pixels: use cells, fr, %, ch, rem or container units");
  if (table.includes(f) && table.some((x) => line.includes(`from "./${x}"`))) say("a widget imports another widget");
  if (!["layouts.js", "Design.jsx"].includes(f) && names.some((n) => new RegExp(`(goTo|layout)\\b[^;]{0,12}"${n}"`).test(line))) say("the name of a layout");
});
console.log(bad.join("\n") || "ok"); process.exitCode = bad.length ? 1 : 0;
