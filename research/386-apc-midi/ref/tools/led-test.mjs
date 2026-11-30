// Lights the APC mini mk2 pads for photos. Usage: led-test.mjs <page 0|1> [channel 0-15] [seconds]
// Pad n (note n, 0 = bottom left) shows colour index page*64 + n. Channel 6 = 100% brightness per the protocol;
// 0-5 dimmer, 7-10 pulse, 11-15 blink.
import { chromium } from "playwright";
const [pageNo = "0", channel = "6", seconds = "60"] = process.argv.slice(2);
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext();
await ctx.grantPermissions(["midi", "midi-sysex"], { origin: "http://localhost" });
const page = await ctx.newPage();
await page.route("http://localhost/", (r) => r.fulfill({ body: "<html></html>", contentType: "text/html" }));
await page.goto("http://localhost/");
await page.evaluate(async ([p, ch]) => {
  const m = await navigator.requestMIDIAccess({ sysex: true });
  const o = [...m.outputs.values()].find((x) => x.name === "APC mini mk2 Control");
  for (let n = 0; n < 64; n++) o.send([0x90 | ch, n, p * 64 + n]);
}, [Number(pageNo), Number(channel)]);
console.error(`page ${pageNo}, channel ${channel}: pad n shows colour ${Number(pageNo) * 64}+n. Photograph it now (${seconds}s).`);
await page.waitForTimeout(Number(seconds) * 1000);
await page.evaluate(async () => {
  const m = await navigator.requestMIDIAccess({ sysex: true });
  const o = [...m.outputs.values()].find((x) => x.name === "APC mini mk2 Control");
  for (let n = 0; n < 64; n++) o.send([0x90, n, 0]);
});
await browser.close();
