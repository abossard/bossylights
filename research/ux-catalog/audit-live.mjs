// Read-only live Playwright empirical sweep over the Bossylights storyboard catalog.
// Launches `vite ui/src/catalog` on a free port, measures geometry, contrast, fonts,
// layout shift, overflow, ARIA, and live gestures, and captures clean screenshots.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import net from "node:net";
import { chromium } from "@playwright/test";

const root = process.cwd();
const outDir = path.join(root, "research/ux-catalog");
const shotDir = path.join(outDir, "shots");
fs.mkdirSync(shotDir, { recursive: true });

// Find a free ephemeral port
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

// Color math: WCAG 2.1 relative luminance + contrast + Brettel/Viénot CVD approximation
function parseRgb(str) {
  const m = str?.match(/rgba?\((\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)(?:[,/\s]+(\d+(?:\.\d+)?))?\)/);
  if (!m) return null;
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
}
function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
    a: 1,
  };
}
function lin(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function relLum({ r, g, b }) {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrast(c1, c2) {
  const l1 = relLum(c1);
  const l2 = relLum(c2);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
}
// Standard Vienot/Machado linear RGB CVD matrices (severity 1.0)
function simCvd({ r, g, b }, type) {
  const R = lin(r), G = lin(g), B = lin(b);
  const M = {
    protanopia: [
      [0.152286, 1.052583, -0.204868],
      [0.114503, 0.786281, 0.099216],
      [-0.003882, -0.048116, 1.051998],
    ],
    deuteranopia: [
      [0.367322, 0.860646, -0.227968],
      [0.280085, 0.672501, 0.047413],
      [-0.011820, 0.042940, 0.968881],
    ],
    tritanopia: [
      [1.255528, -0.076749, -0.178779],
      [-0.078411, 0.930809, 0.147602],
      [0.004733, 0.691367, 0.303900],
    ],
  }[type];
  const unlin = (v) => {
    const c = Math.max(0, Math.min(1, v));
    return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  };
  return {
    r: unlin(M[0][0] * R + M[0][1] * G + M[0][2] * B),
    g: unlin(M[1][0] * R + M[1][1] * G + M[1][2] * B),
    b: unlin(M[2][0] * R + M[2][1] * G + M[2][2] * B),
  };
}
function rgbDist(a, b) {
  return Math.round(Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b));
}

// Compute token contrast & CVD matrix directly from DESIGN/kit tokens
const TOKENS = {
  bg: "#1c1a17",
  s1: "#26231f",
  s2: "#36322c",
  line: "#46413a",
  edge: "#756e62",
  paper: "#f4efe6",
  mute: "#c4bbad",
  ink: "#1c1a17",
  manual: "#ef3e7b",
  show: "#20b2c9",
  autopilot: "#f2b705",
  danger: "#ff4a3d",
  ok: "#5fcf80",
  warn: "#ff9233",
};
const tokenMatrix = {};
for (const [k, hex] of Object.entries(TOKENS)) {
  const rgb = hexToRgb(hex);
  tokenMatrix[k] = {
    hex,
    vsBg: contrast(rgb, hexToRgb(TOKENS.bg)),
    vsS1: contrast(rgb, hexToRgb(TOKENS.s1)),
    vsS2: contrast(rgb, hexToRgb(TOKENS.s2)),
    inkOnToken: contrast(hexToRgb(TOKENS.ink), rgb),
    paperOnToken: contrast(hexToRgb(TOKENS.paper), rgb),
  };
}
// Semantic signal pairs under normal + CVD
const SIGNAL_KEYS = ["manual", "show", "autopilot", "danger", "ok", "warn", "paper", "mute"];
const cvdPairs = [];
for (let i = 0; i < SIGNAL_KEYS.length; i++) {
  for (let j = i + 1; j < SIGNAL_KEYS.length; j++) {
    const a = SIGNAL_KEYS[i], b = SIGNAL_KEYS[j];
    const ra = hexToRgb(TOKENS[a]), rb = hexToRgb(TOKENS[b]);
    const entry = {
      pair: `${a} vs ${b}`,
      normalContrast: contrast(ra, rb),
      normalDist: rgbDist(ra, rb),
    };
    for (const cvd of ["protanopia", "deuteranopia", "tritanopia"]) {
      const sa = simCvd(ra, cvd), sb = simCvd(rb, cvd);
      entry[cvd] = { contrast: contrast(sa, sb), dist: rgbDist(sa, sb) };
    }
    if (
      entry.protanopia.dist < 55 ||
      entry.deuteranopia.dist < 55 ||
      entry.tritanopia.dist < 55 ||
      entry.normalContrast < 1.35
    ) {
      cvdPairs.push(entry);
    }
  }
}

const { CONTROLS } = await import(path.join(root, "ui/src/controls/table.ts"));
const { PRIMITIVES } = await import(path.join(root, "ui/src/controls/spec.ts"));
const KIT = Object.keys(PRIMITIVES);

const port = await freePort();
const url = `http://127.0.0.1:${port}/`;
const viteBin = path.join(root, "node_modules/.bin/vite");
const server = spawn(viteBin, ["ui/src/catalog", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
  stdio: ["ignore", "pipe", "pipe"],
});

// Wait for server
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
  server.on("exit", (code) => {
    clearTimeout(timer);
    reject(new Error(`vite exited early: ${code}`));
  });
});

const browser = await chromium.launch();
const findings = {
  tokenMatrix,
  cvdCollisionPairs: cvdPairs,
  fonts: null,
  homeMetrics: {},
  kitMetrics: [],
  controlSweep: {
    totalChecked: 0,
    smallTargets: [],
    overflows1280: [],
    overflows1024: [],
    overflows820: [],
    widthShiftsOnPress: [],
    ariaFindings: [],
    consoleErrors: [],
  },
  interactiveProbes: {},
};

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("pageerror", (e) => consoleErrors.push({ type: "pageerror", msg: e.message }));
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push({ type: "console.error", msg: m.text() });
  });

  // Block external fonts optionally? First test WITH default network to see what actually loads!
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);

  // 1. Check loaded fonts
  findings.fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    const loaded = [...document.fonts].map((f) => ({ family: f.family, weight: f.weight, status: f.status }));
    const h1 = document.querySelector("h1");
    const body = document.body;
    return {
      totalFontFaces: loaded.length,
      loadedFamilies: [...new Set(loaded.filter((f) => f.status === "loaded").map((f) => f.family))],
      failedOrUnloaded: loaded.filter((f) => f.status !== "loaded").slice(0, 10),
      h1Font: h1 ? getComputedStyle(h1).fontFamily : null,
      bodyFont: getComputedStyle(body).fontFamily,
    };
  });

  // 2. Capture Home at 1280x800 (above the fold + full) and 1024x768
  await page.screenshot({ path: path.join(shotDir, "01-home-1280x800.png"), fullPage: false });
  await page.screenshot({ path: path.join(shotDir, "01b-home-full-1280.png"), fullPage: true });

  findings.homeMetrics["1280x800"] = await page.evaluate(() => {
    const main = document.querySelector(".c-main");
    const nav = document.querySelector(".c-index");
    const listLinks = [...document.querySelectorAll(".c-list a")];
    const linkHeights = listLinks.map((a) => Math.round(a.getBoundingClientRect().height));
    const h2s = [...document.querySelectorAll(".c-main h2")].map((h) => ({
      text: h.textContent?.trim(),
      top: Math.round(h.getBoundingClientRect().top),
    }));
    const textWords = (document.querySelector(".c-page")?.textContent ?? "").trim().split(/\s+/).length;
    const firstVisual = document.querySelector(".c-main .k-btn, .c-main .k-pad, .c-main svg, .c-main canvas");
    return {
      navWidth: nav ? Math.round(nav.getBoundingClientRect().width) : 0,
      sidebarLinkCount: listLinks.length,
      sidebarLinkMinHeight: Math.min(...linkHeights),
      sidebarLinkMedianHeight: linkHeights[Math.floor(linkHeights.length / 2)],
      homeWordCount: textWords,
      hasLiveControlOnHome: Boolean(firstVisual),
      h2Positions: h2s,
      mainScrollHeight: main?.scrollHeight ?? 0,
      mainClientHeight: main?.clientHeight ?? 0,
      docOverflowX: document.documentElement.scrollWidth > window.innerWidth,
    };
  });

  // 3. Capture all 11 primitive pages + inspect metrics
  for (const prim of KIT) {
    await page.goto(`${url}#/kit/${prim}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(`[data-kit-page="${prim}"]`);
    const m = await page.evaluate((p) => {
      const main = document.querySelector(".c-main");
      const specimens = [...document.querySelectorAll("[data-specimen]")];
      const clipped = [];
      for (const sp of specimens) {
        const stage = sp.querySelector(".c-stage");
        if (stage && stage.scrollWidth > stage.clientWidth + 1) {
          clipped.push({ caption: sp.querySelector("figcaption")?.textContent?.trim(), scrollW: stage.scrollWidth, clientW: stage.clientWidth });
        }
      }
      // Check small targets inside specimens
      const targets = [...document.querySelectorAll(".c-stage button, .c-stage [role='slider'], .c-stage [role='application'], .c-stage [role='separator'], .c-stage input")];
      const small = targets
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            tag: el.tagName,
            cls: el.className,
            text: el.textContent?.trim().slice(0, 30),
            w: Math.round(r.width),
            h: Math.round(r.height),
            smallAttr: el.getAttribute("data-size") || el.closest("[data-size]")?.getAttribute("data-size"),
          };
        })
        .filter((t) => (t.w < 44 || t.h < 44) && t.w > 0 && t.h > 0);
      return {
        primitive: p,
        specimenCount: specimens.length,
        clippedSpecimens: clipped,
        smallTargets: small,
        pageOverflowX: main ? main.scrollWidth > main.clientWidth + 1 : false,
      };
    }, prim);
    findings.kitMetrics.push(m);
    await page.screenshot({ path: path.join(shotDir, `kit-${prim.toLowerCase()}.png`), fullPage: false });
  }

  // 4. Capture key control pages at 1280x800
  const KEY_CONTROLS = [
    "top.now-strip",
    "console.autopilot.style",
    "top.blackout",
    "top.live",
    "top.indicator.dj",
    "top.indicator.recording",
    "top.indicator.autopilot",
    "top.indicator.lock",
    "top.trouble",
    "top.learn",
    "top.learn.cancel",
    "top.undo",
    "top.workspaces",
    "console.pad",
    "console.fader",
    "console.xy",
    "console.surprise",
    "console.running.release-all",
    "looks.step.colour.add",
    "looks.step.colour.slot",
    "looks.step.gobo",
    "looks.step.dimmer.part",
    "looks.step.macro",
    "looks.try",
    "patch.grid.light",
    "patch.details.address",
    "patch.panel.add",
    "patch.fixtures.order",
    "dmx.channel",
    "dmx.channel.fader",
    "dmx.who-wins.brightness",
    "inout.out.test",
    "inout.tempo.feed",
    "menubar.item",
  ];
  for (const id of KEY_CONTROLS) {
    await page.goto(`${url}#/${id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(`[data-page="${id}"]`);
    await page.screenshot({ path: path.join(shotDir, `ctrl-${id.replace(/\./g, "-")}.png`), fullPage: false });
  }

  // 5. Full automated sweep across ALL 228 controls at 1280x800
  for (const c of CONTROLS) {
    await page.goto(`${url}#/${c.id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(`[data-page="${c.id}"]`);
    const res = await page.evaluate((ctrl) => {
      const main = document.querySelector(".c-main");
      const overflowX = main ? main.scrollWidth > main.clientWidth + 1 : false;
      const stages = [...document.querySelectorAll(".c-frame .c-stage")];
      const stageOverflows = [];
      for (const st of stages) {
        if (st.scrollWidth > st.clientWidth + 1) {
          const frame = st.closest(".c-frame");
          stageOverflows.push({
            frame: frame?.getAttribute("data-frame"),
            scrollW: st.scrollWidth,
            clientW: st.clientWidth,
          });
        }
      }
      // Check interactive target sizes in Alone frame
      const alone = document.querySelector('[data-frame="alone"] .c-stage');
      const smallTargets = [];
      const ariaIssues = [];
      if (alone) {
        for (const el of alone.querySelectorAll("button, [role='slider'], [role='application'], [role='separator'], input")) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.width < 44 || r.height < 44) {
            smallTargets.push({
              tag: el.tagName,
              cls: el.className,
              w: Math.round(r.width),
              h: Math.round(r.height),
              sizeAttr: el.getAttribute("data-size") || el.closest("[data-size]")?.getAttribute("data-size") || "",
              text: (el.textContent ?? "").trim().slice(0, 30),
            });
          }
          if (el.getAttribute("role") === "slider" && !el.getAttribute("aria-orientation")) {
            ariaIssues.push("slider missing aria-orientation='vertical'");
          }
          if (el.getAttribute("aria-pressed") === "true" && el.getAttribute("data-state") === "ready") {
            ariaIssues.push("toggle in 'ready' state reports aria-pressed='true' (indistinguishable from 'on')");
          }
        }
      }
      // Check width shifts across all non-gone frames of this control (for buttons/toggles)
      let widthRange = null;
      const btnWidths = [...document.querySelectorAll(".c-frame .c-stage > .k-btn")].map((b) => ({
        frame: b.closest(".c-frame")?.getAttribute("data-frame"),
        w: Math.round(b.getBoundingClientRect().width),
        h: Math.round(b.getBoundingClientRect().height),
        disabled: b.hasAttribute("disabled"),
        text: (b.textContent ?? "").trim(),
      }));
      if (btnWidths.length > 1) {
        const enabledWidths = btnWidths.filter((b) => !b.disabled).map((b) => b.w);
        const allWidths = btnWidths.map((b) => b.w);
        const minAll = Math.min(...allWidths), maxAll = Math.max(...allWidths);
        const minEn = enabledWidths.length ? Math.min(...enabledWidths) : 0;
        const maxEn = enabledWidths.length ? Math.max(...enabledWidths) : 0;
        if (maxAll - minAll > 4) {
          widthRange = {
            enabledDelta: maxEn - minEn,
            allDelta: maxAll - minAll,
            minAll,
            maxAll,
            samples: btnWidths.filter((b) => b.w === minAll || b.w === maxAll).slice(0, 4),
          };
        }
      }
      return { overflowX, stageOverflows, smallTargets, ariaIssues, widthRange };
    }, c);

    findings.controlSweep.totalChecked++;
    if (res.overflowX || res.stageOverflows.length) {
      findings.controlSweep.overflows1280.push({ id: c.id, overflowX: res.overflowX, stageOverflows: res.stageOverflows });
    }
    if (res.smallTargets.length) {
      findings.controlSweep.smallTargets.push({ id: c.id, screen: c.screen, kind: c.kind, kit: c.kit, targets: res.smallTargets });
    }
    if (res.ariaIssues.length) {
      findings.controlSweep.ariaFindings.push({ id: c.id, issues: [...new Set(res.ariaIssues)] });
    }
    if (res.widthRange) {
      findings.controlSweep.widthShiftsOnPress.push({ id: c.id, screen: c.screen, kind: c.kind, ...res.widthRange });
    }
  }

  // 6. Interactive deep probes (the edge cases existing catalog.spec.ts doesn't test!)
  // Probe A: Does Learn mode intercept KEYBOARD actions on Fader, XY, Picker.segments, Pad, Button?
  const learnKeyboardProbe = {};
  for (const [id, selector, key] of [
    ["console.fader", '[data-frame="learn"] [role="slider"]', "ArrowUp"],
    ["console.xy", '[data-frame="learn"] [role="application"]', "ArrowRight"],
    ["console.speed", '[data-frame="learn"] [role="radio"]', "ArrowRight"],
    ["console.pad", '[data-frame="learn"] .k-pad', "Enter"],
    ["top.blackout", '[data-frame="learn"] .k-btn', " "],
  ]) {
    await page.goto(`${url}#/${id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(selector);
    await page.locator(selector).first().focus();
    await page.keyboard.press(key);
    const sent = await page.locator('[data-frame="learn"] [data-sent]').textContent();
    const valAfter = await page.locator(selector).first().getAttribute("aria-valuenow") ?? await page.locator(selector).first().getAttribute("aria-label") ?? "";
    learnKeyboardProbe[id] = { key, sent: sent?.trim(), after: valAfter };
  }
  findings.interactiveProbes.learnKeyboardBypass = learnKeyboardProbe;

  // Probe B: top.now-strip text truncation & layout at 1280x800 and 1024x768
  await page.goto(`${url}#/top.now-strip`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-page="top.now-strip"]');
  const nowStrip1280 = await page.evaluate(() => {
    const frames = [...document.querySelectorAll(".c-frame")];
    return frames.map((f) => {
      const strip = f.querySelector('.k-item[data-kind="strip"]');
      if (!strip) return { frame: f.getAttribute("data-frame"), missing: true };
      const pills = [...strip.querySelectorAll(".k-status[data-kind='pill']")].map((p) => {
        const lbl = p.querySelector(".k-status-label");
        return {
          name: p.querySelector(".k-status-name")?.textContent,
          text: lbl?.textContent,
          truncated: lbl ? lbl.scrollWidth > lbl.clientWidth + 1 : false,
          clientW: lbl ? Math.round(lbl.clientWidth) : 0,
          scrollW: lbl ? Math.round(lbl.scrollWidth) : 0,
        };
      });
      return { frame: f.getAttribute("data-frame"), stripW: Math.round(strip.getBoundingClientRect().width), pills };
    });
  });
  findings.interactiveProbes.nowStrip1280 = nowStrip1280;

  // Probe C: Fader thumb overflow at 0 and 100 + instant jump on pointerdown
  await page.goto(`${url}#/kit/Fader`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-kit-page="Fader"]');
  findings.interactiveProbes.faderGeometry = await page.evaluate(() => {
    return [...document.querySelectorAll("[data-specimen]")].map((sp) => {
      const track = sp.querySelector(".k-fader-track")?.getBoundingClientRect();
      const thumb = sp.querySelector(".k-fader-thumb")?.getBoundingClientRect();
      return {
        caption: sp.querySelector("figcaption")?.textContent,
        trackTop: track ? Math.round(track.top) : 0,
        trackBottom: track ? Math.round(track.bottom) : 0,
        thumbTop: thumb ? Math.round(thumb.top) : 0,
        thumbBottom: thumb ? Math.round(thumb.bottom) : 0,
        thumbOverhangTop: track && thumb ? Math.round(track.top - thumb.top) : 0,
        thumbOverhangBottom: track && thumb ? Math.round(thumb.bottom - track.bottom) : 0,
      };
    });
  });

  // Probe D: Refusal styling in FrameView (looks.library.look in no-engine)
  await page.goto(`${url}#/looks.library.look`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-frame="no-engine"] .k-item');
  const box = await page.locator('[data-frame="no-engine"] .k-item').boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 25, box.y + box.height / 2);
    await page.mouse.up();
  }
  findings.interactiveProbes.refusedStyle = await page.evaluate(() => {
    const el = document.querySelector('[data-frame="no-engine"] .c-refused');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { text: el.textContent, color: cs.color, bg: cs.backgroundColor, fontWeight: cs.fontWeight, border: cs.border };
  });
  await page.screenshot({ path: path.join(shotDir, "probe-refusal-unstyled.png"), fullPage: false });

  // Probe E: Open Picker.list inside console.autopilot.style + capture screenshot
  await page.goto(`${url}#/console.autopilot.style`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-frame="alone"] .k-list-button');
  await page.locator('[data-frame="alone"] .k-list-button').click();
  await page.screenshot({ path: path.join(shotDir, "probe-picker-list-open.png"), fullPage: false });

  // Probe F: 1024x768 viewport checks (Home + key pages + top.now-strip + kit/Button + kit/Picker)
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".c-homepage");
  await page.screenshot({ path: path.join(shotDir, "02-home-1024x768.png"), fullPage: false });
  await page.goto(`${url}#/top.now-strip`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-page="top.now-strip"]');
  await page.screenshot({ path: path.join(shotDir, "ctrl-top-now-strip-1024x768.png"), fullPage: false });
  findings.interactiveProbes.nowStrip1024 = await page.evaluate(() => {
    const f = document.querySelector('[data-frame="song"]');
    const strip = f?.querySelector('.k-item[data-kind="strip"]');
    if (!strip) return null;
    return {
      stripW: Math.round(strip.getBoundingClientRect().width),
      pills: [...strip.querySelectorAll(".k-status[data-kind='pill']")].map((p) => {
        const lbl = p.querySelector(".k-status-label");
        return {
          name: p.querySelector(".k-status-name")?.textContent,
          text: lbl?.textContent,
          truncated: lbl ? lbl.scrollWidth > lbl.clientWidth + 1 : false,
          clientW: lbl ? Math.round(lbl.clientWidth) : 0,
          scrollW: lbl ? Math.round(lbl.scrollWidth) : 0,
        };
      }),
    };
  });

  // Probe G: 820px narrow breakpoint check on Home, kit/Button, kit/Block, top.blackout
  await page.setViewportSize({ width: 820, height: 900 });
  for (const [slug, hash] of [
    ["home-820", "#/"],
    ["kit-button-820", "#/kit/Button"],
    ["kit-block-820", "#/kit/Block"],
    ["ctrl-top-blackout-820", "#/top.blackout"],
  ]) {
    await page.goto(`${url}${hash}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(150);
    const ov = await page.evaluate(() => ({
      docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      docScrollW: document.documentElement.scrollWidth,
      winW: window.innerWidth,
    }));
    if (ov.docOverflowX) findings.controlSweep.overflows820.push({ slug, ...ov });
    await page.screenshot({ path: path.join(shotDir, `${slug}.png`), fullPage: false });
  }

  // Probe H: Offline font check (abort fonts.googleapis.com / fonts.gstatic.com to test real gig-laptop offline rendering!)
  const offlineCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const offlinePage = await offlineCtx.newPage();
  const blockedFonts = [];
  await offlinePage.route(/fonts\.(googleapis|gstatic)\.com/, (route) => {
    blockedFonts.push(route.request().url());
    return route.abort();
  });
  await offlinePage.goto(`${url}#/top.live`, { waitUntil: "domcontentloaded" });
  await offlinePage.waitForSelector('[data-page="top.live"]');
  await offlinePage.waitForTimeout(300);
  findings.interactiveProbes.offlineFonts = await offlinePage.evaluate(async () => {
    await document.fonts.ready;
    const h1 = document.querySelector("h1");
    const btn = document.querySelector('[data-frame="alone"] .k-btn');
    return {
      loadedFamilies: [...new Set([...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family))],
      h1Width: h1 ? Math.round(h1.getBoundingClientRect().width) : 0,
      liveBtnWidth: btn ? Math.round(btn.getBoundingClientRect().width) : 0,
    };
  });
  findings.interactiveProbes.offlineFonts.blockedRequests = blockedFonts.length;
  await offlinePage.screenshot({ path: path.join(shotDir, "probe-offline-fonts-top-live.png"), fullPage: false });
  await offlineCtx.close();

  findings.controlSweep.consoleErrors = consoleErrors;
  await ctx.close();
} finally {
  await browser.close();
  server.kill("SIGTERM");
}

fs.writeFileSync(path.join(outDir, "live-audit.json"), JSON.stringify(findings, null, 2));
console.log(JSON.stringify({
  fonts: findings.fonts,
  offlineFonts: findings.interactiveProbes.offlineFonts,
  homeMetrics: findings.homeMetrics,
  cvdCollisionCount: findings.cvdCollisionPairs.length,
  cvdCollisionPairs: findings.cvdCollisionPairs,
  totalControlsChecked: findings.controlSweep.totalChecked,
  smallTargetsCount: findings.controlSweep.smallTargets.length,
  overflows1280Count: findings.controlSweep.overflows1280.length,
  overflows820Count: findings.controlSweep.overflows820.length,
  widthShiftsCount: findings.controlSweep.widthShiftsOnPress.length,
  ariaFindingsCount: findings.controlSweep.ariaFindings.length,
  learnKeyboardBypass: findings.interactiveProbes.learnKeyboardBypass,
  refusedStyle: findings.interactiveProbes.refusedStyle,
  faderGeometry: findings.interactiveProbes.faderGeometry,
  nowStrip1024: findings.interactiveProbes.nowStrip1024,
  consoleErrors: findings.controlSweep.consoleErrors,
}, null, 2));
