// Trial of the edited cockpit page: a stand-in for claude.use, a local server, Chromium.
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { createRequire } from "node:module";
const require = createRequire("/Users/abossard/Desktop/projects/wip-499/package.json");
const { chromium } = require("@playwright/test");
const site = process.argv[2];
const TYPES = { ".html": "text/html", ".json": "application/json" };
const server = createServer((req, res) => {
  const path = join(site, req.url === "/" ? "index.html" : req.url.split("?")[0]);
  if (!existsSync(path)) { res.writeHead(404); res.end("no"); return; }
  // The policy as the guide of the artifact server describes it: own files, inline script and style, pictures as data.
  const policy = "default-src 'none'; script-src 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data: blob:; connect-src 'self'";
  res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "text/plain", "content-security-policy": policy });
  res.end(readFileSync(path));
}).listen(0, "127.0.0.1");
await new Promise((ok) => server.once("listening", ok));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const out = [];
const say = (name, value) => out.push(`${name}: ${JSON.stringify(value)}`);
for (const mode of ["L1", "L2 no file", "L2 status 500", "L2 no JSON", "L4 no database"]) {
  const withFile = mode === "L1";
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  if (mode === "L2 no file") await page.route("**/proof-tab.json", (r) => r.fulfill({ status: 404, body: "no" }));
  if (mode === "L2 status 500") await page.route("**/proof-tab.json", (r) => r.fulfill({ status: 500, body: "no" }));
  if (mode === "L2 no JSON") await page.route("**/proof-tab.json", (r) => r.fulfill({ status: 200, body: "<html>" }));
  const silent = mode === "L4 no database";
  await page.addInitScript((silent) => {
    const docs = [{ id: "meta", data: () => ({ headline: "A headline", updated: "2026-12-03", by: "lead" }) }, { id: "road", data: () => ({ items: [{ id: "engine", order: 1, title: "The engine", status: "done", pct: 100, parts: [] }] }) }];
    window.claude = { use: async (name) => name === "user" ? { can: async () => true } : name === "db" ? { collection: (c) => ({ onSnapshot: (cb) => silent || setTimeout(() => cb({ docs: c === "content" ? docs : [], metadata: { fromCache: false } }), 0) }), doc: () => ({ set: async () => {} }) } : null };
  }, silent);
  await page.goto(base + "#proof");
  await page.waitForSelector("#v-proof:not([hidden])");
  await page.waitForFunction(() => !document.querySelector("#proof").textContent.includes("loads the proof"));
  const tag = mode;
  say(`${tag} tabs`, await page.$$eval(".tabs a", (as) => as.map((a) => `${a.textContent}${a.getAttribute("aria-current") === "page" ? "*" : ""}`)));
  if (mode === "L4 no database") { say("L4 rows", await page.$$eval("#proof tbody tr", (rs) => rs.length)); say("L4 status", await page.textContent("#status")); await page.close(); continue; }
  if (!withFile) { say(`${mode} text`, await page.textContent("#proof")); say(`${mode} errors`, errors.filter((e) => !/404|500/.test(e))); await page.close(); continue; }
  say("first line", await page.textContent("#proof .proof > p"));
  say("numbers", await page.$$eval("#proof .num", (ns) => ns.map((n) => n.textContent)));
  // The rows that show in each of the three tables: the proof table, the rules, the tests with no picture.
  const visible = () => page.$$eval("#proof .scroll", (boxes) => boxes.map((box) => [...box.querySelectorAll("tbody tr")].filter((r) => r.offsetParent !== null).length));
  say("rows all", await visible());
  for (const id of ["e2e", "control", "none", "all"]) { await page.click(`label[for=pf-${id}]`); say(`rows ${id}`, await visible()); say(`head ${id}`, await page.$$eval("#proof thead tr", (rs) => rs.filter((r) => r.offsetParent !== null).length)); }
  await page.focus("#pf-all"); await page.keyboard.press("ArrowRight"); say("keyboard: one step right", await visible());
  await page.goto(base + "#decisions"); await page.waitForSelector("#v-decisions:not([hidden])"); await page.goto(base + "#proof"); await page.waitForSelector("#v-proof:not([hidden])");
  say("the filter stays after a visit of another tab", await visible());
  await page.click("label[for=pf-all]");
  say("pictures", await page.$$eval("#proof img[data-pic]", (is) => ({ n: is.length, drawn: is.filter((i) => i.complete && i.naturalWidth > 0).length, noAlt: is.filter((i) => !i.alt).length })));
  const shot = page.locator("#proof .shot").first();
  await shot.scrollIntoViewIfNeeded();
  const w0 = (await shot.boundingBox()).width; await shot.click(); const w1 = (await shot.boundingBox()).width; await shot.click(); const w2 = (await shot.boundingBox()).width;
  say("L3 widths", [w0, w1, w2]);
  await page.keyboard.press("Tab");
  say("rules rows", await page.$$eval("#proof .scroll:nth-of-type(2) tbody tr", (rs) => rs.length));
  say("lamps", await page.evaluate(() => ({ amber: document.querySelectorAll("#proof .p-partial").length, hollow: document.querySelectorAll("#proof .p-missing").length, green: document.querySelectorAll("#proof .p-done").length })));
  say("body background", await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
  await page.screenshot({ path: "proof-top.png" });
  await page.locator("#proof .shot").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: "proof-shots.png" });
  await page.locator("#proof h2").nth(1).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "proof-rules.png" });
  for (const view of ["now", "map", "decisions", "review"]) { await page.goto(base + "#" + view); await page.waitForSelector(`#v-${view}:not([hidden])`); }
  say("old tabs", "each of the four shows");
  say("horizontal overflow of the page", await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
  await page.setViewportSize({ width: 390, height: 800 }); await page.goto(base + "#proof"); await page.waitForSelector("#proof .proof");
  say("phone: overflow of the page", await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
  await page.screenshot({ path: "proof-phone.png" });
  say("errors", errors);
  await page.close();
}
await browser.close(); server.close();
console.log(out.join("\n"));
