// Plays the example show for a few seconds with the DMX sender on (?dmx) and reads back what the rig relay of #387 received.
// Run from the repo root while `node research/rig-viz/server.mjs` is up:  node research/386-apc-midi/fable/dmx-check.mjs
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";
const dir = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
await page.goto("file://" + path.join(dir, "prototype.html") + "?dmx&example");
await page.waitForTimeout(600);
await page.evaluate(() => { window.apc.input([0x90, 116, 127]); window.apc.input([0x80, 116, 0]); window.apc.input([0x90, 47, 127]); window.apc.input([0x80, 47, 0]); });   // AUTO, then the Drop
await page.waitForTimeout(3500);
const want = await page.evaluate(() => { const s = window.apc.state(); return { spotDimmer: s.dmx["1.6"], haze: s.dmx["1.25"], strobeRed: s.dmx["1.81"], look: s.playing.look }; });
const state = await (await fetch("http://127.0.0.1:7477/state")).json();
console.log("prototype:", JSON.stringify(want));
console.log("relay /state keys:", JSON.stringify(Object.keys(state)).slice(0, 300));
console.log(JSON.stringify(state).slice(0, 700));
// A hidden tab: animation frames stop there. The engine must go on (found by viz-codex: the owner's rig view froze).
await page.evaluate(() => { Object.defineProperty(document, "hidden", { get: () => true }); window.requestAnimationFrame = () => 0; });
await page.waitForTimeout(700);
const rows = async () => JSON.stringify((await (await fetch("http://127.0.0.1:7477/state")).json()).sources.fable["2"].data.slice(0, 64));
const a = await rows(); await page.waitForTimeout(700); const b = await rows();
console.log("hidden tab, no animation frames: the pixel rows still move at the relay:", a !== b ? "yes" : "NO, FROZEN");
console.log("page errors:", errors.length ? errors : "none");
await browser.close();
