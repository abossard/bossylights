import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const shotsDir = resolve(root, "research/ux-review/shots");
const evidenceDir = resolve(root, "research/ux-review/evidence");
mkdirSync(shotsDir, { recursive: true });
mkdirSync(evidenceDir, { recursive: true });

function startVite(args, cwd, readyUrl) {
  const proc = spawn("npx", ["vite", ...args], {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((resolveReady, rejectReady) => {
    let logs = "";
    const timer = setTimeout(() => {
      proc.kill("SIGTERM");
      rejectReady(new Error(`Timeout waiting for ${readyUrl}\n${logs}`));
    }, 30000);
    const poll = async () => {
      try {
        const res = await fetch(readyUrl);
        if (res.ok) {
          clearTimeout(timer);
          resolveReady(proc);
          return;
        }
      } catch {}
      if (proc.exitCode !== null) {
        clearTimeout(timer);
        rejectReady(new Error(`Vite exited early (${proc.exitCode}) for ${readyUrl}\n${logs}`));
        return;
      }
      setTimeout(poll, 250);
    };
    proc.stdout.on("data", (d) => { logs += d.toString(); });
    proc.stderr.on("data", (d) => { logs += d.toString(); });
    poll();
  });
}

async function auditDom(page, label) {
  return page.evaluate((screenLabel) => {
    function parseRgb(str) {
      const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!m) return null;
      return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
    }
    function lum({ r, g, b }) {
      const f = (c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    }
    function contrast(c1, c2) {
      const l1 = lum(c1);
      const l2 = lum(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
    function effectiveBg(el) {
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const bg = parseRgb(getComputedStyle(cur).backgroundColor);
        if (bg && bg.a > 0.5) return bg;
        cur = cur.parentElement;
      }
      return { r: 28, g: 26, b: 23, a: 1 };
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const horizOverflow = document.documentElement.scrollWidth > vw + 1;
    const vertOverflow = document.documentElement.scrollHeight > vh + 1;

    const smallTargets = [];
    const interactive = document.querySelectorAll(
      'button, a, input, select, textarea, [role="button"], [role="tab"], [role="slider"], [role="option"]'
    );
    for (const el of interactive) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.width < 44 || r.height < 44) {
        smallTargets.push({
          tag: el.tagName.toLowerCase(),
          role: el.getAttribute("role") || "",
          text: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 40),
          w: Math.round(r.width),
          h: Math.round(r.height),
        });
      }
    }

    const smallText = [];
    const lowContrast = [];
    const nativeSelects = [];
    for (const sel of document.querySelectorAll("select")) {
      const r = sel.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        nativeSelects.push({
          label: sel.getAttribute("aria-label") || sel.name || sel.id || sel.value,
          w: Math.round(r.width),
          h: Math.round(r.height),
        });
      }
    }

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seenEl = new Set();
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      const el = node.parentElement;
      if (!el || seenEl.has(el)) continue;
      seenEl.add(el);
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.opacity === "0") continue;
      const fs = parseFloat(cs.fontSize);
      const txt = node.nodeValue.trim().slice(0, 40);
      if (fs < 13) {
        smallText.push({ text: txt, fontSize: Math.round(fs * 10) / 10, tag: el.tagName.toLowerCase() });
      }
      const fg = parseRgb(cs.color);
      const bg = effectiveBg(el);
      if (fg && bg) {
        const cr = contrast(fg, bg);
        const minReq = fs >= 18.66 || (fs >= 14 && parseInt(cs.fontWeight, 10) >= 700) ? 3.0 : 4.5;
        if (cr < minReq) {
          lowContrast.push({
            text: txt,
            ratio: Math.round(cr * 100) / 100,
            required: minReq,
            fg: cs.color,
            bg: `rgb(${bg.r},${bg.g},${bg.b})`,
            fontSize: Math.round(fs * 10) / 10,
          });
        }
      }
    }

    const focusableNoLabel = [];
    for (const el of interactive) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const name = (
        el.getAttribute("aria-label") ||
        el.getAttribute("title") ||
        el.textContent ||
        ""
      ).trim();
      if (!name) {
        focusableNoLabel.push({
          tag: el.tagName.toLowerCase(),
          cls: el.className?.toString?.().slice(0, 40) || "",
        });
      }
    }

    return {
      label: screenLabel,
      viewport: { vw, vh },
      scroll: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
      horizOverflow,
      vertOverflow,
      interactiveCount: interactive.length,
      smallTargetsCount: smallTargets.length,
      smallTargetsSample: smallTargets.slice(0, 20),
      smallTextCount: smallText.length,
      smallTextSample: smallText.slice(0, 20),
      lowContrastCount: lowContrast.length,
      lowContrastSample: lowContrast.slice(0, 20),
      nativeSelects,
      focusableNoLabelCount: focusableNoLabel.length,
    };
  }, label);
}

const procs = [];
let mockVersionServer;
let browser;

try {
  // Start a tiny version-mismatch HTTP server for testing product UI 'other version' state
  mockVersionServer = createServer((req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    if (req.url === "/version") res.end("999");
    else res.writeHead(404).end();
  });
  await new Promise((r) => mockVersionServer.listen(0, "127.0.0.1", r));
  const otherPort = mockVersionServer.address().port;

  // Start Vite servers for ui/, ui/src/catalog/, and mockups/
  const uiProc = await startVite(["ui", "--host", "127.0.0.1", "--port", "5274", "--strictPort"], root, "http://127.0.0.1:5274/");
  procs.push(uiProc);
  const catProc = await startVite(["ui/src/catalog", "--host", "127.0.0.1", "--port", "5275", "--strictPort"], root, "http://127.0.0.1:5275/");
  procs.push(catProc);
  const mockProc = await startVite(["--host", "127.0.0.1", "--port", "5299", "--strictPort"], resolve(root, "mockups"), "http://127.0.0.1:5299/");
  procs.push(mockProc);

  browser = await chromium.launch();
  const metrics = [];

  // ---- 1. LIVE PRODUCT UI (640x420 Tauri default window size from shell/src/main.rs:84)
  {
    const page = await browser.newPage({ viewport: { width: 640, height: 420 } });
    await page.goto("http://127.0.0.1:5274/?engine=ws://127.0.0.1:9/api");
    await page.waitForTimeout(800);
    await page.screenshot({ path: resolve(shotsDir, "01-product-ui-disconnected-640x420.png") });
    metrics.push(await auditDom(page, "product-ui-disconnected-640x420"));

    await page.goto(`http://127.0.0.1:5274/?engine=ws://127.0.0.1:${otherPort}/api`);
    await page.waitForTimeout(500);
    await page.screenshot({ path: resolve(shotsDir, "02-product-ui-other-version-640x420.png") });
    metrics.push(await auditDom(page, "product-ui-other-version-640x420"));

    await page.goto("http://127.0.0.1:5274/?engine=not-a-url");
    await page.waitForTimeout(300);
    await page.screenshot({ path: resolve(shotsDir, "03-product-ui-no-address-640x420.png") });
    await page.close();
  }

  // ---- 2. STORYBOARD CATALOG (1280x800)
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto("http://127.0.0.1:5275/");
    await page.waitForTimeout(500);
    await page.screenshot({ path: resolve(shotsDir, "04-catalog-index.png") });
    metrics.push(await auditDom(page, "catalog-index-1280x800"));

    const catRoutes = [
      ["#/kit/Pad", "05-catalog-kit-pad.png"],
      ["#/kit/Fader", "06-catalog-kit-fader.png"],
      ["#/kit/Picker", "07-catalog-kit-picker.png"],
      ["#/kit/Button", "08-catalog-kit-button.png"],
      ["#/top.live", "09-catalog-ctrl-top-live.png"],
      ["#/top.blackout", "10-catalog-ctrl-top-blackout.png"],
      ["#/top.now-strip", "11-catalog-ctrl-top-now-strip.png"],
      ["#/looks.step.dimmer", "12-catalog-ctrl-looks-step-dimmer.png"],
      ["#/looks.step.gobo", "13-catalog-ctrl-looks-step-gobo.png"],
      ["#/dmx.who-wins.brightness", "14-catalog-ctrl-who-wins.png"],
    ];
    for (const [hash, file] of catRoutes) {
      await page.goto(`http://127.0.0.1:5275/${hash}`);
      await page.waitForTimeout(350);
      await page.screenshot({ path: resolve(shotsDir, file) });
      metrics.push(await auditDom(page, `catalog-${hash}`));
    }
    await page.close();
  }

  // ---- 3. MOCKUPS (1280x800 laptop + 1024x768 touch)
  const screens = [
    ["Console", "console"],
    ["Songs", "songs"],
    ["Looks", "looks"],
    ["Patch", "patch"],
    ["DMX", "dmx"],
    ["In/Out", "inout"],
  ];
  for (const [vw, vh, tag] of [[1280, 800, "1280x800"], [1024, 768, "1024x768"]]) {
    const page = await browser.newPage({ viewport: { width: vw, height: vh } });
    await page.goto("http://127.0.0.1:5299/");
    await page.waitForTimeout(500);
    for (const [tabName, slug] of screens) {
      const tab = page.getByRole("tab", { name: tabName }).or(page.locator("nav button, .top-tabs button", { hasText: new RegExp(`^${tabName}$`) })).first();
      if (await tab.count()) {
        await tab.click();
        await page.waitForTimeout(300);
      }
      await page.screenshot({ path: resolve(shotsDir, `20-mockup-${slug}-${tag}.png`) });
      metrics.push(await auditDom(page, `mockup-${slug}-${tag}`));

      // Capture extra interactive states at 1280x800
      if (tag === "1280x800" && slug === "looks") {
        const autoBtn = page.getByRole("button", { name: /Autopilot/i }).or(page.locator("button", { hasText: /^Autopilot$/ })).first();
        if (await autoBtn.count()) {
          await autoBtn.click();
          await page.waitForTimeout(250);
          await page.screenshot({ path: resolve(shotsDir, `21-mockup-looks-autopilot-1280x800.png`) });
          metrics.push(await auditDom(page, "mockup-looks-autopilot-1280x800"));
        }
      }
      if (tag === "1280x800" && slug === "patch") {
        const addBtn = page.getByRole("button", { name: /Add lights/i }).first();
        if (await addBtn.count()) {
          await addBtn.click();
          await page.waitForTimeout(250);
          await page.screenshot({ path: resolve(shotsDir, `22-mockup-patch-add-1280x800.png`) });
          metrics.push(await auditDom(page, "mockup-patch-add-1280x800"));
        }
      }
    }
    await page.close();
  }

  // ---- 4. APC MINI MK2 GEMINI PROTOTYPE (1280x800)
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`file://${resolve(root, "research/386-apc-midi/gemini/prototype.html")}`);
    await page.waitForTimeout(600);
    await page.screenshot({ path: resolve(shotsDir, "30-apc-gemini-stage-boot.png") });
    metrics.push(await auditDom(page, "apc-gemini-stage-boot"));

    // Lock Varytec Mover (T1 = note 100)
    await page.evaluate(() => {
      if (window.apc?.input) {
        window.apc.input([0x90, 100, 127]);
        window.apc.input([0x80, 100, 0]);
      }
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: resolve(shotsDir, "31-apc-gemini-mover-lens.png") });
    metrics.push(await auditDom(page, "apc-gemini-mover-lens"));

    // Timeline view (S2 = note 113)
    await page.evaluate(() => {
      if (window.apc?.input) {
        window.apc.input([0x90, 113, 127]);
        window.apc.input([0x80, 113, 0]);
      }
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: resolve(shotsDir, "32-apc-gemini-timeline.png") });
    metrics.push(await auditDom(page, "apc-gemini-timeline"));
    await page.close();
  }

  writeFileSync(resolve(evidenceDir, "ui-metrics.json"), JSON.stringify(metrics, null, 2) + "\n");
  console.log(`Captured ${metrics.length} views cleanly.`);
} finally {
  if (browser) await browser.close();
  if (mockVersionServer) mockVersionServer.close();
  for (const p of procs) {
    try { p.kill("SIGTERM"); } catch {}
  }
}
