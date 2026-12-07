// Deep targeted live probes + visual contact sheets for Bossylights UX catalog audit.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import net from "node:net";
import { chromium } from "@playwright/test";

const root = process.cwd();
const outDir = path.join(root, "research/ux-catalog");
const shotDir = path.join(outDir, "shots");

async function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

const port = await freePort();
const url = `http://127.0.0.1:${port}/`;
const viteBin = path.join(root, "node_modules/.bin/vite");
const server = spawn(viteBin, ["ui/src/catalog", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
  stdio: ["ignore", "pipe", "pipe"],
});

await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("vite startup timeout")), 15000);
  const onData = (d) => {
    if (d.toString().includes(String(port))) {
      clearTimeout(timer);
      resolve();
    }
  };
  server.stdout.on("data", onData);
  server.stderr.on("data", onData);
});

const browser = await chromium.launch();
const out = {};

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();

  // 1. Measure every Top bar control width (alone, on, off) -> compute real Top Bar row 1 sum
  const TOP_IDS = [
    "top.show",
    "top.live",
    "top.indicator.dj",
    "top.indicator.recording",
    "top.indicator.autopilot",
    "top.indicator.lock",
    "top.trouble",
    "top.tap",
    "top.tempo.source",
    "top.blackout",
    "top.undo",
    "top.redo",
    "top.learn",
    "top.workspaces",
  ];
  out.topBarWidths = {};
  for (const id of TOP_IDS) {
    await page.goto(`${url}#/${id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(`[data-page="${id}"]`);
    out.topBarWidths[id] = await page.evaluate(() => {
      const frames = [...document.querySelectorAll(".c-frame")];
      const map = {};
      for (const f of frames) {
        const key = f.getAttribute("data-frame");
        const ctrl = f.querySelector(".c-stage > *");
        if (!ctrl || ctrl.classList.contains("c-gone")) continue;
        const r = ctrl.getBoundingClientRect();
        map[key] = { w: Math.round(r.width), h: Math.round(r.height), text: (ctrl.textContent ?? "").trim().replace(/\s+/g, " ") };
      }
      return map;
    });
  }

  // 2. Check ReviewBox rating label ("4 of 5" / "Not rated") wrapping at 1280x800 and 1024x768
  await page.goto(`${url}#/top.blackout`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-page="top.blackout"]');
  out.reviewBoxWrap = await page.evaluate(() => {
    const says = document.querySelector(".c-rating-says");
    const rating = document.querySelector(".c-rating");
    const reviewCol = document.querySelector(".c-review");
    return {
      reviewColW: reviewCol ? Math.round(reviewCol.getBoundingClientRect().width) : 0,
      ratingW: rating ? Math.round(rating.getBoundingClientRect().width) : 0,
      saysW: says ? Math.round(says.getBoundingClientRect().width) : 0,
      saysH: says ? Math.round(says.getBoundingClientRect().height) : 0,
      saysText: says?.textContent?.trim(),
    };
  });

  // 3. Check top.indicator.dj states (does it expose warn/danger like the owner asked?)
  await page.goto(`${url}#/top.indicator.dj`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-page="top.indicator.dj"]');
  out.djIndicator = await page.evaluate(() => {
    const stateFrames = [...document.querySelectorAll('.c-frame[data-kind="state"]')].map((f) => ({
      title: f.querySelector("h3")?.textContent,
      lampColour: f.querySelector(".k-lamp")?.getAttribute("data-colour"),
      lampFill: f.querySelector(".k-lamp")?.getAttribute("data-fill"),
    }));
    const comment = document.querySelector(".c-comment textarea")?.value?.trim();
    return { stateFrames, ownerComment: comment };
  });

  // 4. Check top.trouble rendered DOM (does it have a red lamp as feedback.screen claims?)
  await page.goto(`${url}#/top.trouble`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-page="top.trouble"]');
  out.troubleDom = await page.evaluate(() => {
    const stage = document.querySelector('[data-frame="alone"] .c-stage');
    return {
      hasLamp: Boolean(stage?.querySelector(".k-lamp")),
      html: stage?.innerHTML,
    };
  });

  // 5. Check menubar.item open state screenshot & geometry (un-styled .c-menubar / .c-menu)
  await page.goto(`${url}#/menubar.item`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-frame="state:menu open"]');
  await page.locator('[data-frame="state:menu open"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(shotDir, "probe-menubar-open.png") });
  out.menubarMenu = await page.evaluate(() => {
    const menu = document.querySelector('[data-frame="state:menu open"] .c-menu');
    if (!menu) return null;
    const cs = getComputedStyle(menu);
    return { bg: cs.backgroundColor, border: cs.border, padding: cs.padding, text: menu.textContent?.trim() };
  });

  // 6. Trigger real refusal in looks.library.look no-engine frame & screenshot it
  await page.goto(`${url}#/looks.library.look`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-frame="no-engine"] .k-item');
  const frameEl = page.locator('[data-frame="no-engine"]');
  await frameEl.scrollIntoViewIfNeeded();
  const itemBox = await frameEl.locator(".k-item").boundingBox();
  if (itemBox) {
    await page.mouse.move(itemBox.x + 20, itemBox.y + 20);
    await page.mouse.down();
    await page.mouse.move(itemBox.x + 60, itemBox.y + 20, { steps: 5 });
    await page.mouse.up();
  }
  await page.waitForTimeout(100);
  out.refusedComputed = await page.evaluate(() => {
    const el = document.querySelector('[data-frame="no-engine"] .c-refused');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { text: el.textContent, color: cs.color, bg: cs.backgroundColor, fontWeight: cs.fontWeight, fontSize: cs.fontSize };
  });
  await frameEl.screenshot({ path: path.join(shotDir, "probe-refusal-frame.png") });

  // 7. Check top.blackout width shift across Alone, held, latched, no-engine + screenshot states
  await page.goto(`${url}#/top.blackout`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-frame="no-engine"]');
  await page.locator('[data-frame="no-engine"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(shotDir, "probe-blackout-situations.png") });
  out.blackoutWidths = await page.evaluate(() => {
    return ["alone", "no-engine", "state:off", "state:held", "state:latched"].map((k) => {
      const btn = document.querySelector(`[data-frame="${k}"] .k-btn`);
      const r = btn?.getBoundingClientRect();
      return { frame: k, w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0, text: btn?.textContent?.trim() };
    });
  });

  // 8. Check console.running.release-all width shift & screenshot
  await page.goto(`${url}#/console.running.release-all`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-frame="holding"]');
  out.releaseAllWidths = await page.evaluate(() => {
    return ["alone", "holding", "no-engine"].map((k) => {
      const btn = document.querySelector(`[data-frame="${k}"] .k-btn`);
      const r = btn?.getBoundingClientRect();
      return { frame: k, w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0, text: btn?.textContent?.trim() };
    });
  });

  // 9. Check top.now-strip situation frames (scroll down to see truncated frames)
  await page.goto(`${url}#/top.now-strip`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-frame="song"]');
  await page.locator('[data-frame="song"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(shotDir, "probe-now-strip-song.png") });

  // 10. Check looks.step.* pages (e.g. looks.step.colour.slot, looks.step.gobo, looks.step.dimmer.part)
  for (const id of ["looks.step.colour.slot", "looks.step.gobo", "looks.step.dimmer.part", "patch.details.address", "top.learn.cancel", "console.surprise", "inout.out.test"]) {
    await page.goto(`${url}#/${id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(`[data-page="${id}"]`);
  }
  await page.goto(`${url}#/patch.details.address`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-frame="no-engine"]');
  await page.locator('[data-frame="no-engine"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(shotDir, "probe-steps-off.png") });

  // 11. Check keyboard focusability of disabled controls across all 11 primitives
  out.disabledFocusAudit = {};
  for (const [id, sel] of [
    ["top.blackout", '[data-frame="no-engine"] .k-btn'],
    ["console.pad", '[data-frame="no-engine"] .k-pad'],
    ["console.fader", '[data-frame="no-engine"] [role="slider"]'],
    ["console.xy", '[data-frame="no-engine"] [role="application"]'],
    ["console.speed", '[data-frame="no-engine"] [role="radio"]'],
    ["console.autopilot.style", '[data-frame="no-engine"] .k-list-button'],
    ["top.show.name", '[data-frame="no-engine"] input'],
    ["songs.section.edge", '[data-frame="no-engine"] .k-handle'],
    ["patch.grid.light", '[data-frame="no-engine"] .k-block'],
    ["console.widget.frame", '[data-frame="no-engine"] .k-block'],
  ]) {
    await page.goto(`${url}#/${id}`, { waitUntil: "domcontentloaded" });
    const loc = page.locator(sel).first();
    const count = await loc.count();
    if (!count) {
      out.disabledFocusAudit[id] = { found: false };
      continue;
    }
    const info = await loc.evaluate((el) => ({
      tag: el.tagName,
      disabled: el.hasAttribute("disabled"),
      ariaDisabled: el.getAttribute("aria-disabled"),
      tabindex: el.getAttribute("tabindex"),
      focusable: el.tabIndex >= 0 && !el.hasAttribute("disabled"),
    }));
    out.disabledFocusAudit[id] = info;
  }

  // 12. Check sidebar usability: how many scrolls/clicks to reach `dmx.who-wins.brightness` or `patch.add-lights`
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".c-list");
  out.sidebarMetrics = await page.evaluate(() => {
    const list = document.querySelector(".c-list");
    const groups = [...document.querySelectorAll(".c-list section")].map((s) => ({
      heading: s.querySelector("h2")?.textContent?.trim(),
      count: s.querySelectorAll("a").length,
    }));
    return {
      listScrollHeight: list?.scrollHeight ?? 0,
      listClientHeight: list?.clientHeight ?? 0,
      scrollPages: list && list.clientHeight ? Number((list.scrollHeight / list.clientHeight).toFixed(1)) : 0,
      groupSizes: groups.sort((a, b) => b.count - a.count).slice(0, 8),
    };
  });

  // 13. Check top.workspaces in 1024x768 (does it scroll or fit?)
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(`${url}#/top.workspaces`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-frame="alone"] .k-pick');
  out.workspaces1024 = await page.evaluate(() => {
    const strip = document.querySelector('[data-frame="alone"] .k-pick');
    return {
      scrollW: strip?.scrollWidth ?? 0,
      clientW: strip?.clientWidth ?? 0,
      scrolls: strip ? strip.scrollWidth > strip.clientWidth + 1 : false,
    };
  });

  // 14. Check kit/Button contrast of `own` colour swatches (#ff3b30, #ffb300) and kit/Status `dashed` ring
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${url}#/kit/Button`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-shelf="A toggle with a mark"]');
  await page.locator('[data-shelf="A toggle with a mark"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(shotDir, "probe-kit-button-marks.png") });
  await page.locator('[data-shelf="Off, mapped, a width that holds"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(shotDir, "probe-kit-button-off.png") });

  await ctx.close();
} finally {
  await browser.close();
  server.kill("SIGTERM");
}

fs.writeFileSync(path.join(outDir, "deep-audit.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
