// Records every MIDI message from the APC mini mk2 for <seconds> into <out.jsonl>: {t, port, data}.
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
const [seconds = "120", out = "apc-recording.jsonl"] = process.argv.slice(2);
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext();
await ctx.grantPermissions(["midi", "midi-sysex"], { origin: "http://localhost" });
const page = await ctx.newPage();
await page.route("http://localhost/", (r) => r.fulfill({ body: "<html></html>", contentType: "text/html" }));
await page.goto("http://localhost/");
const lines = [];
await page.exposeFunction("rec", (port, data, t) => {
  lines.push(JSON.stringify({ t: Math.round(t), port, data }));
  process.stdout.write(`${port} ${data.join(" ")}\n`);
});
await page.evaluate(async () => {
  const m = await navigator.requestMIDIAccess({ sysex: true });
  for (const p of m.inputs.values()) if (p.name.startsWith("APC")) p.onmidimessage = (e) => window.rec(p.name, [...e.data], e.timeStamp);
  // Introduction message (protocol v1.0): the device answers with its fader positions
  for (const o of m.outputs.values()) if (o.name === "APC mini mk2 Control") o.send([0xf0, 0x47, 0x7f, 0x4f, 0x60, 0x00, 0x04, 0x00, 0x00, 0x00, 0x00, 0xf7]);
});
console.error(`recording ${seconds}s: press every pad, move every fader, press every button, hold Shift with each button`);
await page.waitForTimeout(Number(seconds) * 1000);
writeFileSync(out, lines.join("\n") + "\n");
console.error(`${lines.length} messages -> ${out}`);
await browser.close();
