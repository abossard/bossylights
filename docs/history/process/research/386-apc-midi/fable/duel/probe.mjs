// #386 duel: my own reproduction of the findings I cite against the rival. Read-only on gemini/. MIDI is refused.
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";
const dir = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(dir, "../../gemini/prototype.html");
const browser = await chromium.launch();
let ctx, page;
async function fresh() {
  if (ctx) await ctx.close();
  ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  await ctx.addInitScript(() => { navigator.requestMIDIAccess = () => Promise.reject(new Error("MIDI blocked in duel")); });
  page = await ctx.newPage();
  await page.clock.install({ time: 0 }); await page.goto("file://" + file); await page.clock.pauseAt(1000); await page.clock.runFor(200);
}
const run = ms => page.clock.runFor(ms);
const input = d => page.evaluate(d => window.apc.input(d), d);
const down = n => input([0x90, n, 127]), up = n => input([0x80, n, 0]);
const press = async (n, ms = 60) => { await down(n); await run(ms); await up(n); await run(30); };
const cc = (f, v) => input([0xB0, 48 + f, v]);
const state = () => page.evaluate(() => window.apc.state());
const leds = async () => Object.fromEntries((await page.evaluate(() => window.apc.leds())).map(l => [l.note, l]));
const u1 = (s, ch) => s.dmx.universe1[ch - 1];
const mode = process.argv[2] || "shape";
await fresh();
let s = await state();
if (mode === "shape") {
  console.log("keys:", Object.keys(s).join(", "));
  for (const k of Object.keys(s)) { const v = JSON.stringify(s[k]); console.log(`  ${k}: ${v.length > 260 ? v.slice(0, 260) + " ..." : v}`); }
}
const emit = s => ({ spot: u1(s, 6), wash: u1(s, 14), haze: u1(s, 25), fan: u1(s, 26), uv: u1(s, 27), ballDim: u1(s, 36), strobeR: u1(s, 81) });
if (mode === "facts") {
  console.log("P1 boot, before any press:", JSON.stringify(emit(s)), "| cue running:", s.playing.activeLookName, "| song:", s.show.song.title, s.show.song.bpm);
  console.log("   faders the desk believes at boot:", JSON.stringify(s.faders.map(f => [f.label, f.phys, f.caught])));
  // P2: the very first message of a fader
  await cc(1, 20); let a = await state();
  console.log("P2 first message ever from fader 2 (value 20): haze", u1(s, 25), "->", u1(a, 25), "| caught:", a.faders[1].caught);
  await fresh(); s = await state(); await cc(8, 1); a = await state();
  console.log("   first message ever from fader 9 (value 1): master", s.playing.master, "->", a.playing.master, "| spot", u1(s, 6), "->", u1(a, 6));
  await fresh(); s = await state(); await press(100); let b = await state(); await cc(0, 127); a = await state();
  console.log("   Mover locked, first message from fader 1 (127): spot dimmer", u1(b, 6), "->", u1(a, 6), "| lens fader 1:", JSON.stringify(b.faders[0]));
  // P3: Clear + a step that looks still use
  await fresh(); s = await state();
  const uses = id => s.looks.filter(l => l && l.uses && l.uses.some(u => u.refId === id)).map(l => l.name);
  console.log("P3 before: step st_mover_0 =", s.steps.mover[0] && s.steps.mover[0].name, "| used by looks:", JSON.stringify(uses("st_mover_0")));
  await press(100); await down(115); await run(30); await press(8); await up(115); await run(60); a = await state();
  const still = a.looks.filter(l => l && l.uses && l.uses.some(u => u.refId === "st_mover_0")).map(l => l.name);
  console.log("   after T1, hold CLEAR + pad 8: step now =", JSON.stringify(a.steps.mover[0] && a.steps.mover[0].name), "| looks still naming it:", JSON.stringify(still), "| refusal:", JSON.stringify(a.lastRefusal));
  await press(112); await run(100); a = await state();
  console.log("   Intro on stage after that: spot", u1(s, 6), "->", u1(a, 6), "wash", u1(s, 14), "->", u1(a, 14));
  // P4: BACK on the first cue
  await fresh(); let l = await leds(); s = await state(); await press(118); a = await state();
  console.log("P4 BACK lamp at cue 1:", JSON.stringify(l[118]), "| press BACK: cue", s.timeline.activeCue, "->", a.timeline.activeCue, a.playing.activeLookName);
  // P5: two lens taps, no Save
  await fresh(); s = await state(); const pat = JSON.stringify(s.patterns); const lk = JSON.stringify(s.looks);
  await press(105); await press(2); await press(8); await run(60); a = await state();
  console.log("P5 T6, pad 2, pad 8 (no Save): saved patterns changed:", JSON.stringify(a.patterns) !== pat, "| saved looks changed:", JSON.stringify(a.looks) !== lk);
  const diff = a.patterns.map((p, i) => p && s.patterns[i] && p.colorStepId !== s.patterns[i].colorStepId ? `${p.name}: ${s.patterns[i].colorStepId} -> ${p.colorStepId}` : null).filter(Boolean);
  console.log("   ", JSON.stringify(diff));
  // P6: LIVE on, CLEAR twice
  await fresh(); await down(122); await press(119); await up(122); await run(60); s = await state();
  await press(115); await run(60); await press(115); await run(60); a = await state();
  console.log("P6 LIVE:", s.playing.live, "| CLEAR twice: emitters", JSON.stringify(emit(s)), "->", JSON.stringify(emit(a)), "| cue:", a.playing.activeLookName);
  // P7: Shift held, GO
  await fresh(); s = await state(); await down(122); await press(117); await up(122); a = await state();
  console.log("P7 Shift + GO through the hook (a real device would not send note 117 here, it sends the mode SysEx): cue", s.timeline.activeCue, "->", a.timeline.activeCue);
  await input([0xF0, 0x47, 0x7F, 0x4F, 0x62, 0x00, 0x01, 0x02, 0xF7]).catch(e => console.log("   mode SysEx threw:", e.message.split("\n")[0])); a = await state();
  console.log("   after the device's own mode message (62 00 01 02): state keys mention a mode:", JSON.stringify(Object.entries(a).filter(([k]) => /mode|drum|device/i.test(k))), "| lastRefusal:", JSON.stringify(a.lastRefusal));
}
await browser.close();
