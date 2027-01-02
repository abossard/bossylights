// How much work the window does while the desk plays: for each screen the layouts, the style calculations and the changed elements of each second.
// node harness/layouts.mjs DIST [SCREEN...]   DIST: a build of the window (npx vite build ui --outDir ...). With no SCREEN: all.
// It starts its own engine of `cargo build -p engine-server` on free ports, in virtual time, and the music of .music is the audio input. No sound plays.
// SECONDS=10: how long each measurement takes. TRACE=1: also what made each layout necessary. PICTURES=folder: a picture of each screen.
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { chromium } from "playwright";
import { preview } from "vite";

const [dist, ...chosen] = process.argv.slice(2);
const seconds = Number(process.env.SECONDS ?? 10);
const SONG = "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3";
const SHOW = "crates/engine-server/src/garage.bossylights";
const PHASES = [["intro", 0], ["buildup", 16], ["drop", 24], ["breakdown", 56], ["drop", 72], ["outro", 104]];
const STEP = 25; // ms of engine time for each request
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

mkdirSync("harness/out", { recursive: true });
const run = mkdtempSync(resolve("harness/out/layouts-"));
copyFileSync(SHOW, `${run}/show.bossylights`);
const engine = spawn("target/debug/bossylights-engine", ["--listen", "127.0.0.1:0", "--clock", "virtual", "--universes", "16", "--fixtures", "fixtures", "--fx-scripts", "fx-scripts", "--show", `${run}/show.bossylights`, "--copies", `${run}/copies`, "--session-logs", `${run}/logs`, "--song-data", `${run}/data`], { stdio: ["ignore", "pipe", "inherit"] });
const window_ = await preview({ root: "ui", build: { outDir: resolve(dist) }, preview: { host: "127.0.0.1", port: 5174, strictPort: true }, logLevel: "error" });
let browser;
let plays = true;
try {
  const address = await new Promise((found) => createInterface({ input: engine.stdout }).on("line", (line) => { const at = line.match(/127\.0\.0\.1:\d+/); if (at) found(at[0]); }));
  const post = async (path, body) => { const reply = await fetch(`http://${address}/test/${path}`, { method: "POST", body }); const text = await reply.text(); if (!reply.ok) throw new Error(`${path}: ${text}`); return text; };
  const socket = new WebSocket(`ws://${address}/api`);
  await new Promise((open) => { socket.onopen = open; });
  const ask = (request) => new Promise((done) => { socket.onmessage = ({ data }) => { const reply = JSON.parse(data); if (reply.Refused || reply.Failed) console.error(JSON.stringify(request).slice(0, 120), data.slice(0, 200)); done(reply); }; socket.send(JSON.stringify(request)); });
  const send = (command) => ask({ Send: { command } });

  const isReady = async () => JSON.stringify(await ask("Types")).includes("Silent Slim Spot");
  while (!(await isReady())) await sleep(200);
  const washes = [];
  for (let at = 0; at < 8; at++) washes.push((await send({ Patch: { name: `Wash ${at + 1}`, maker: "Eurolite", model: "LED 4C-12 Silent Slim Spot", mode: "9 Channel", at: { universe: 6, address: 1 + 9 * at } } })).Patched.fixture);
  await send({ PatchPanel: { name: "Matrix", panel: { columns: 32, rows: 16, color: "Rgb", wiring: { corner: "TopLeft", wire: "Zigzag", along: "Rows", split: "Fill" } }, at: { universe: 7, address: 1 }, quantity: 1 } });
  await send({ AddToGroup: { group: "Washes", fixtures: washes } });

  // The song with the phases of an analysis.
  const writeNew = (path, value) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(`${path}.new`, JSON.stringify(value)); renameSync(`${path}.new`, path); };
  mkdirSync(`${run}/songs`);
  copyFileSync(`.music/${SONG}`, `${run}/songs/${SONG}`);
  await post("add-folder", `${run}/songs`);
  let song;
  while (!song) { await post("advance", "100"); await sleep(100); [song] = (await ask("Query")).Picture.songs; }
  const analysis = `${run}/data/Musicky/edm-analysis`;
  const bars = Math.floor((song.length / 1000 - 1) / 2);
  writeNew(`${analysis}/final/0000000000000001.json`, { schema: "qlcplus-edm-final/3", grid: { bpm: 120, period: 0.5, beats_per_bar: 4, first_downbeat: 1.012, confidence: 93 }, sections: PHASES.map(([label, start], at) => { const end = PHASES[at + 1]?.[1] ?? bars; return { label, start_bar: start, end_bar: end, start: 1.012 + 2 * start, end: 1.012 + 2 * end, confidence: 90 }; }), events: [], bars: { energy: Array.from({ length: bars }, () => 0.5) } });
  writeNew(`${analysis}/0000000000000001.json`, { schema: "qlcplus-edm-analysis/1", title: song.title, bars: { start: Array.from({ length: bars }, (_, bar) => 1.012 + 2 * bar), levels: Object.fromEntries(["kick", "bass", "instruments", "vocal", "hihat", "loud"].map((stem) => [stem, Array.from({ length: bars }, () => 1)])) }, peaks: { rate: 20, values: Array.from({ length: Math.floor(song.length / 50) }, (_, at) => 0.5 + 0.3 * Math.abs(Math.sin(at))) } });
  writeNew(`${analysis}/index.json`, { "0000000000000001": { path: resolve(".music", SONG), title: song.title, duration: song.length / 1000 } });

  // The engine time runs as fast as the clock, with the music at the audio input.
  await post("inputs", `["Mixer"]`);
  await send({ SetAudioInput: { input: "Mixer" } });
  const music = execFileSync("ffmpeg", ["-v", "error", "-ss", "60", "-t", "120", "-i", `.music/${SONG}`, "-ac", "1", "-ar", "30000", "-f", "f32le", "-"], { maxBuffer: 1e9 });
  let now = JSON.parse(await post("advance", String(STEP))).now;
  let heard = now;
  const time = (async () => {
    let [from, due] = [performance.now(), now];
    while (plays) {
      if (heard - now < 10_000) { await post(`samples?time=${heard + 50}&input=1`, music); heard += 120_000; }
      due += STEP;
      now = JSON.parse(await post("advance", String(STEP))).now;
      const wait = due - now + STEP - (performance.now() - from);
      from = performance.now() + Math.max(0, wait);
      if (wait > 0) await sleep(wait);
      due = now;
    }
  })();

  browser = await chromium.launch({ args: ["--mute-audio"] });
  const page = await browser.newPage({ viewport: { width: 1728, height: 1000 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`http://127.0.0.1:5174/desk.html?engine=ws://${address}/api`);
  await page.locator('[data-testid="status"][data-status="connected"]').waitFor({ state: "attached" });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const widget = (name) => page.getByRole("region", { name, exact: true });
  const press = (of, name) => widget(of).getByRole("button", { name, exact: true }).click();
  const stacks = JSON.parse(readFileSync(SHOW, "utf8")).things.filter(({ is }) => is.Stack);
  const play = async (...names) => { for (const name of names) await send({ Go: { stack: stacks.find(({ is }) => is.Stack.name === name).id } }); };
  const COLUMNS = ["LayoutCount", "RecalcStyleCount", "LayoutDuration", "RecalcStyleDuration", "TaskDuration"];
  const metrics = async () => { const { metrics } = await cdp.send("Performance.getMetrics"); return Object.fromEntries(metrics.map(({ name, value }) => [name, value])); };

  const rows = [];
  const measure = async (what) => {
    await page.mouse.move(2, 2);
    await sleep(3000);
    const [before, engineBefore] = [await metrics(), now];
    await sleep(seconds * 1000);
    const after = await metrics();
    const span = after.Timestamp - before.Timestamp;
    const each = Object.fromEntries(COLUMNS.map((name) => [name, (after[name] - before[name]) / span]));
    const changed = await page.evaluate((seconds) => new Promise((done) => {
      const counts = new Map();
      const observer = new MutationObserver((records) => records.forEach(({ target, type, attributeName }) => {
        const element = target instanceof Element ? target : target.parentElement;
        const of = `${element?.closest(".f-widget")?.getAttribute("aria-label") ?? "line at the top"}: ${element?.tagName.toLowerCase()}.${element?.getAttribute("class")?.split(" ")[0] ?? ""} in ${element?.parentElement?.getAttribute("class")?.split(" ")[0] ?? "?"}, ${attributeName ?? type}`;
        counts.set(of, (counts.get(of) ?? 0) + 1);
      }));
      observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      setTimeout(() => { observer.disconnect(); done([...counts].map(([of, count]) => [of, count / seconds]).sort(([, a], [, b]) => b - a)); }, seconds * 1000);
    }), seconds);
    rows.push({ what, layouts: each.LayoutCount, styles: each.RecalcStyleCount, changes: changed.reduce((sum, [, count]) => sum + count, 0), layoutMs: each.LayoutDuration * 1000, styleMs: each.RecalcStyleDuration * 1000, busy: each.TaskDuration * 100 });
    console.log(`\n${what}: engine at ${Math.round((now - engineBefore) / (span * 10 + seconds * 10))} % of real time`, JSON.stringify(rows.at(-1), (_, value) => (typeof value === "number" ? Math.round(value * 10) / 10 : value)));
    for (const [of, count] of changed.slice(0, 25)) console.log(`  ${count.toFixed(1)}  ${of}`);
    if (process.env.PICTURES) { mkdirSync(process.env.PICTURES, { recursive: true }); await page.screenshot({ path: `${process.env.PICTURES}/${what.replaceAll(/[^A-Za-z]+/g, "-")}.png` }); }
    if (process.env.TRACE) await trace();
  };
  /** What made the layouts of 2 s necessary, from the trace of the browser. */
  const trace = async () => {
    const events = [];
    const hear = ({ value }) => events.push(...value);
    cdp.on("Tracing.dataCollected", hear);
    await cdp.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.invalidationTracking"] } });
    await sleep(2000);
    const ended = new Promise((done) => cdp.once("Tracing.tracingComplete", done));
    await cdp.send("Tracing.end");
    await ended;
    cdp.off("Tracing.dataCollected", hear);
    const counts = new Map();
    for (const { name, args } of events) if (name === "LayoutInvalidationTracking" || name === "Layout" || name === "ScheduleStyleInvalidationTracking" || name === "StyleRecalcInvalidationTracking") {
      const of = name === "Layout" ? `Layout ${args.beginData?.totalObjects} boxes, dirty ${args.beginData?.dirtyObjects}, root ${args.endData?.layoutRoots?.map(({ nodeId }) => nodeId).join()}` : `${name} ${args.data?.nodeName} ${args.data?.reason} ${args.data?.extraData ?? ""}`;
      counts.set(of, (counts.get(of) ?? 0) + 1);
    }
    for (const [of, count] of [...counts].sort(([, a], [, b]) => b - a).slice(0, 25)) console.log(`  trace ${count / 2}  ${of}`);
  };

  const show = (name) => press("Screens", name);
  const SCREENS = {
    "FX, nothing plays": async () => { await show("FX"); },
    FX: async () => {
      await show("FX");
      await widget("FX preview").getByRole("combobox", { name: "For" }).click();
      await widget("FX preview").getByRole("option", { name: "Washes", exact: true }).click();
      await press("FX library", "Game of life");
      await press("Actions", "Play live");
    },
    Show: async () => { await show("Show"); await play("Colour chase", "Circle", "Sparkle"); },
    Programmer: async () => { await show("Programmer"); await play("Colour chase", "Circle", "Sparkle"); await send({ SetIntensity: { target: { Fixture: { fixture: washes[0] } }, intensity: 65535 } }); await widget("Rig").getByRole("option", { name: "Wash 1", exact: true }).click(); },
    Stage: async () => { await show("Stage"); await play("Colour chase", "Circle", "Sparkle"); },
    "I/O": async () => { await show("I/O"); await play("Colour chase", "Circle", "Sparkle"); await widget("Inputs").getByRole("option", { name: "Audio input", exact: true }).click(); },
    Engine: async () => { await show("Engine"); await play("Colour chase", "Circle", "Sparkle"); },
    Patch: async () => { await show("Patch"); await play("Colour chase", "Circle", "Sparkle"); },
    Song: async () => {
      await show("Song");
      await widget("Song list").getByRole("group", { name: "Songs" }).getByRole("button").first().click();
      await widget("Timeline").getByRole("button", { name: "Intro", exact: true }).waitFor();
      await ask("PlaySong");
    },
    "Auto-DJ": async () => { await show("Auto-DJ"); await ask({ Do: { function: "AutoDj" } }); await ask("PlaySong"); },
  };
  for (const [name, prepare] of Object.entries(SCREENS)) if (chosen.length === 0 || chosen.includes(name)) { await prepare(); await measure(name); }
  console.log(`\n| Screen | Layouts/s | Style calculations/s | Changes of the DOM/s | Layout ms/s | Style ms/s | Page busy % |\n|---|---|---|---|---|---|---|`);
  for (const { what, ...values } of rows) console.log(`| ${[what, ...Object.values(values).map((value) => value.toFixed(1))].join(" | ")} |`);
  if (errors.length > 0) console.log("errors of the page", errors.slice(0, 5));
  plays = false;
  await time;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  plays = false;
  await browser?.close();
  await window_.close();
  engine.kill();
  await new Promise((done) => engine.once("exit", done));
  rmSync(run, { recursive: true, force: true });
}
process.exit();
