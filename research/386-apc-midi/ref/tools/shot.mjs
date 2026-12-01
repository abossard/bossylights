// shot.mjs <prototype.html> <out.png> [width]: loads the page, prints console errors and whether window.apc exists
import { chromium } from "playwright";
const [file, out, width = "1400"] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: Number(width), height: 900 } });
const errors = [];
p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
p.on("pageerror", (e) => errors.push(String(e)));
await p.goto("file://" + file);
await p.waitForTimeout(1500);
await p.screenshot({ path: out, fullPage: true });
console.log(JSON.stringify({ errors, hook: await p.evaluate(() => typeof window.apc) }));
await b.close();
