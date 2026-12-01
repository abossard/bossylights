// A guided LED tour of the APC mini mk2 for photos. The blinking scene button (top right) goes to the next page.
// Shift + that button ends it. Each page waits as long as you want. Logs each page to <out.jsonl>.
import { chromium } from "playwright";
import { appendFileSync } from "node:fs";
const [out = "led-tour.jsonl"] = process.argv.slice(2);
const SAMPLE = [3, 5, 9, 13, 21, 37, 45, 53]; // white, red, orange, yellow, green, cyan, blue, magenta (palette index)
// a page: what the pads show, as [channel, colour] per note 0..63 (0 = bottom left)
const pages = [
  { name: "colours 0-63 at full brightness", pad: (n) => [6, n] },
  { name: "colours 64-127 at full brightness", pad: (n) => [6, 64 + n] },
  { name: "brightness: row 1 = channel 0 (dimmest) ... row 7 = channel 6 (full); 8 sample colours", pad: (n) => (n < 56 ? [Math.floor(n / 8), SAMPLE[n % 8]] : [0, 0]) },
  { name: "pulse: rows 1-4 = channels 7-10; 8 sample colours", pad: (n) => (n < 32 ? [7 + Math.floor(n / 8), SAMPLE[n % 8]] : [0, 0]) },
  { name: "blink: rows 1-5 = channels 11-15; 8 sample colours", pad: (n) => (n < 40 ? [11 + Math.floor(n / 8), SAMPLE[n % 8]] : [0, 0]) },
];
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext();
await ctx.grantPermissions(["midi", "midi-sysex"], { origin: "http://localhost" });
const page = await ctx.newPage();
await page.route("http://localhost/", (r) => r.fulfill({ body: "<html></html>", contentType: "text/html" }));
await page.goto("http://localhost/");
let resolveNext;
await page.exposeFunction("pressed", (kind) => resolveNext?.(kind));
await page.evaluate(() => {
  return navigator.requestMIDIAccess({ sysex: true }).then((m) => {
    window.out = [...m.outputs.values()].find((x) => x.name === "APC mini mk2 Control");
    const inp = [...m.inputs.values()].find((x) => x.name === "APC mini mk2 Control");
    let shift = false;
    inp.onmidimessage = ({ data: [s, note, v] }) => {
      const on = (s & 0xf0) === 0x90 && v > 0;
      if (note === 122) shift = on;
      if (on && note === 112) window.pressed(shift ? "end" : "next");
      else if (on && note < 64) window.pressed(`pad:${note}`);
    };
  });
});
const show = (cells, last) => page.evaluate(([cells, last]) => {
  cells.forEach(([ch, colour], n) => window.out.send([0x90 | ch, n, colour]));
  for (let b = 112; b < 120; b++) window.out.send([0x90, b, 0]);
  window.out.send([0x90, 112, last ? 1 : 2]); // scene 1: blink = next, steady on = last page
}, [cells, last]);
for (let i = 0; i < pages.length; i++) {
  const p = pages[i];
  const cells = Array.from({ length: 64 }, (_, n) => p.pad(n));
  await show(cells, i === pages.length - 1);
  console.log(`page ${i + 1}/${pages.length}: ${p.name}. Look, press the pad that answers the question, then the blinking top-right button.`);
  appendFileSync(out, JSON.stringify({ page: i + 1, name: p.name, at: new Date().toISOString() }) + "\n");
  let kind;
  for (;;) {
    kind = await new Promise((r) => (resolveNext = r));
    if (!kind.startsWith("pad:")) break;
    const note = Number(kind.slice(4)); // the owner's answer: the pad they point at on this page
    appendFileSync(out, JSON.stringify({ page: i + 1, answer: note, row: Math.floor(note / 8) + 1, column: (note % 8) + 1, at: new Date().toISOString() }) + "\n");
    await page.evaluate(([n, ch, colour]) => { window.out.send([0x90 | 15, n, 3]); setTimeout(() => window.out.send([0x90 | ch, n, colour]), 700); }, [note, ...cells[note]]); // a short white blink: answer taken
  }
  if (kind === "end") break;
}
await page.evaluate(() => { for (let n = 0; n < 64; n++) window.out.send([0x90, n, 0]); window.out.send([0x90, 112, 0]); });
console.log("tour done");
await browser.close();
