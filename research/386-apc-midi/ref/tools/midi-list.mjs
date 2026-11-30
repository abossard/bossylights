import { chromium } from "playwright";
const browser = await chromium.launch({ headless: true, args: ["--enable-features=WebMIDI"] });
const ctx = await browser.newContext();
await ctx.grantPermissions(["midi", "midi-sysex"], { origin: "http://localhost" });
const page = await ctx.newPage();
await page.route("http://localhost/", (r) => r.fulfill({ body: "<html></html>", contentType: "text/html" }));
await page.goto("http://localhost/");
const ports = await page.evaluate(async () => {
  const m = await navigator.requestMIDIAccess({ sysex: true });
  return { inputs: [...m.inputs.values()].map((p) => p.name), outputs: [...m.outputs.values()].map((p) => p.name) };
});
console.log(JSON.stringify(ports));
await browser.close();
