// Generates crisp Running-Order-styled annotated PNG screenshots for F01..F10
// by overlaying callout boxes and measured metrics on the live Chromium captures.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const root = process.cwd();
const shotDir = path.join(root, "research/ux-catalog/shots");
const outDir = path.join(shotDir, "annotated");
fs.mkdirSync(outDir, { recursive: true });

const toDataUrl = (file) => `data:image/png;base64,${fs.readFileSync(path.join(shotDir, file)).toString("base64")}`;

// Each annotation item: { src, out, title, badge, boxes: [{x,y,w,h,color,label,labelPos}] }
// All coordinates are in original screenshot CSS pixels (1280x800 unless noted).
const SPECS = [
  {
    src: "01-home-1280x800.png",
    out: "F01-home-first-look.png",
    width: 1280,
    height: 800,
    banner: "F01 | First-Look Teaching Gap: 0 live controls on Home, 239-link sidebar (15.5 scroll pages)",
    boxes: [
      { x: 4, y: 205, w: 292, h: 590, color: "#f2b705", label: "239 links (32 px, 15.5 pages)", lx: 10, ly: 520 },
      { x: 325, y: 20, w: 925, h: 175, color: "#ff4a3d", label: "0 live controls, 0 Running Order colour | '16 rated' stale after #102", lx: 335, ly: 162 },
      { x: 325, y: 210, w: 925, h: 582, color: "#20b2c9", label: "Text-only table pushes 'A page, frame by frame' below 800 px fold (y=861)", lx: 335, ly: 758 },
    ],
  },
  {
    src: "ctrl-top-learn-cancel.png",
    out: "F02-removed-and-drift.png",
    width: 1280,
    height: 800,
    banner: "F02 | Spec Drift: 7 'remove' + 40 'change' mockup ghosts live; 22 real engine commands missing",
    boxes: [
      { x: 325, y: 20, w: 720, h: 118, color: "#ff4a3d", label: "Marked 'remove' (owner 1/5) yet still ships as a live catalog page", lx: 335, ly: 142 },
      { x: 642, y: 262, w: 340, h: 125, color: "#f2b705", label: "21 rows still cite 'In the mockup...' instead of live engine API", lx: 642, ly: 392 },
      { x: 985, y: 148, w: 280, h: 165, color: "#20b2c9", label: "Owner's 1/5 comment still open", lx: 985, ly: 318 },
    ],
  },
  {
    src: "probe-blackout-situations.png",
    out: "F03-width-explosion-and-shift.png",
    width: 1280,
    height: 800,
    banner: "F03 | Top Bar Width Paradox: 4 lamps x 189 px = 756 px (Row 1 = 1,785 px), yet Blackout jumps +32 px",
    boxes: [
      { x: 325, y: 196, w: 300, h: 335, color: "#ff4a3d", label: "Offline Blackout grows 111 -> 143 px (+32 px)", lx: 330, ly: 164 },
      { x: 636, y: 196, w: 300, h: 335, color: "#f2b705", label: "Compare: normal Blackout = 111 px (62 controls shift)", lx: 640, ly: 164 },
      { x: 325, y: 542, w: 925, h: 42, color: "#20b2c9", label: "Meanwhile 4 LIVE lamps reserve 'Engine not connected' = 189 px each; Learn = 224 px -> Row 1 = 1,785 px (> 1,024 px!)", lx: 335, ly: 550 },
    ],
  },
  {
    src: "ctrl-top-now-strip-1024x768.png",
    out: "F04-now-strip-crushed.png",
    width: 1024,
    height: 768,
    banner: "F04 | Now Strip (Owner 2/5): Equal flex:1 1 0 chops Deck 2 to 'Cued: Sunris...' beside empty lanes",
    boxes: [
      { x: 328, y: 262, w: 500, h: 28, color: "#f2b705", label: "Fact says 'nothing held, no song' yet strip shows Manual + Deck 2", lx: 332, ly: 228 },
      { x: 500, y: 354, w: 225, h: 66, color: "#20b2c9", label: "Empty 'nothing' lanes steal 2/5 of width", lx: 460, ly: 428 },
      { x: 832, y: 354, w: 142, h: 66, color: "#ff4a3d", label: "Truncated: 115 -> 94 px ('Sunris...')", lx: 730, ly: 320 },
    ],
  },
  {
    src: "kit-field.png",
    out: "F05-steps-off-broken.png",
    width: 1280,
    height: 800,
    banner: "F05 | Field.steps Layout Collapse: 'Engine not connected' duplicated 2x and wraps onto broken 2nd row",
    boxes: [
      { x: 948, y: 214, w: 306, h: 145, color: "#20b2c9", label: "Enabled 1-row layout (for comparison)", lx: 954, ly: 184 },
      { x: 948, y: 366, w: 306, h: 205, color: "#ff4a3d", label: "Reason duplicated 2x + 'x2' wraps under '/2' (value orphaned)", lx: 790, ly: 578 },
      { x: 326, y: 366, w: 306, h: 205, color: "#f2b705", label: "One-side-off stretches single button unpredictably", lx: 332, ly: 578 },
    ],
  },
  {
    src: "kit-block.png",
    out: "F06-contrast-and-cvd.png",
    width: 1280,
    height: 800,
    banner: "F06 | Dark-Booth Contrast & CVD: 1.72:1 button edges, 1.12:1 Manual+Clash, 1.36:1 plain block",
    boxes: [
      { x: 326, y: 216, w: 182, h: 138, color: "#f2b705", label: "plain (--s2 on --bg) = 1.36:1", lx: 326, ly: 184 },
      { x: 514, y: 216, w: 368, h: 138, color: "#20b2c9", label: "picked vs lifted: 95% identical at glance", lx: 525, ly: 184 },
      { x: 1072, y: 360, w: 182, h: 140, color: "#ff4a3d", label: "Manual pink + Danger clash = 1.12:1 (tritanopia dist 24)", lx: 825, ly: 506 },
    ],
  },
  {
    src: "kit-fader.png",
    out: "F07-fader-ergonomics.png",
    width: 1280,
    height: 800,
    banner: "F07 | Fader & XY Ergonomics: 5 px thumb overhang, 1.23:1 fill, instant pointerdown jump, no held/16-bit",
    boxes: [
      { x: 326, y: 204, w: 304, h: 266, color: "#ff4a3d", label: "at 0: thumb overhangs -5 px", lx: 332, ly: 476 },
      { x: 638, y: 204, w: 304, h: 266, color: "#f2b705", label: "Fill = 1.23:1 | No held state | Jumps on tap", lx: 638, ly: 476 },
      { x: 950, y: 204, w: 304, h: 266, color: "#20b2c9", label: "at 100: thumb overhangs +5 px", lx: 956, ly: 476 },
    ],
  },
  {
    src: "kit-status.png",
    out: "F08-aria-and-lamp-ring.png",
    width: 1280,
    height: 800,
    banner: "F08 | Accessibility & Visual Semantics: 12 px dashed ring = solid; 14 sliders lack vertical ARIA; Learn misses keys",
    boxes: [
      { x: 638, y: 214, w: 616, h: 132, color: "#ff4a3d", label: "12 px CSS dashed circle merges into solid ring (identical to 'outline'!)", lx: 642, ly: 184 },
      { x: 326, y: 214, w: 304, h: 274, color: "#f2b705", label: "plain vs paper solid = 1.66:1", lx: 332, ly: 494 },
      { x: 326, y: 690, w: 928, h: 42, color: "#20b2c9", label: "Kit ARIA gaps: 14 Faders omit aria-orientation='vertical'; 5 ready-toggles say aria-pressed='true'; Learn misses keys on Fader/XY/Picker", lx: 334, ly: 698 },
    ],
  },
  {
    src: "ctrl-top-blackout.png",
    out: "F09-catalog-chrome-bugs.png",
    width: 1280,
    height: 800,
    banner: "F09 | Catalog Polish & Missing CSS: '4/of/5' crushed to 12 px, 7 undefined CSS classes, Google Fonts offline drop",
    boxes: [
      { x: 992, y: 148, w: 274, h: 118, color: "#ff4a3d", label: "'4 of 5' crushed to 12 x 51 px stack", lx: 970, ly: 272 },
      { x: 332, y: 256, w: 294, h: 228, color: "#f2b705", label: "Left-aligned text in ghost-widened box", lx: 336, ly: 490 },
      { x: 325, y: 108, w: 720, h: 36, color: "#20b2c9", label: "8 flat tags + unstyled .c-refused / .c-unsaved + HTP/LTP on kit/Picker + offline fonts", lx: 330, ly: 76 },
    ],
  },
  {
    src: "probe-menubar-open.png",
    out: "F10-situations-and-menu.png",
    width: 1280,
    height: 800,
    banner: "F10 | Missing Live Situations & Unstyled Menu: No Blackout/Clash/Cell columns; 225 empty 'Window closed' boxes",
    boxes: [
      { x: 636, y: 382, w: 306, h: 218, color: "#ff4a3d", label: ".c-menu has 0 CSS (transparent bg, 0 border, 0 padding)", lx: 590, ly: 606 },
      { x: 325, y: 24, w: 925, h: 42, color: "#f2b705", label: "Missing situations: Blackout active, Shared-address clash, Multi-cell/segment, Engine refusal", lx: 335, ly: 32 },
      { x: 325, y: 690, w: 925, h: 42, color: "#20b2c9", label: "Meanwhile 'Window closed' creates 225 identical empty 'Not there' boxes (98.7% noise across 228 controls)", lx: 335, ly: 698 },
    ],
  },
];

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const spec of SPECS) {
    await page.setViewportSize({ width: spec.width, height: spec.height + 44 });
    const imgUrl = toDataUrl(spec.src);
    const svgOverlays = spec.boxes
      .map((b) => {
        const ly = b.ly ?? Math.max(4, b.y - 28);
        const lx = b.lx ?? b.x;
        // Approximate pill width from label chars
        const estW = Math.min(spec.width - lx - 8, Math.max(180, b.label.length * 7.6 + 18));
        return `
          <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${b.color}18" stroke="${b.color}" stroke-width="3" />
          <rect x="${lx}" y="${ly}" width="${estW}" height="26" fill="#1c1a17" stroke="${b.color}" stroke-width="2" />
          <text x="${lx + 8}" y="${ly + 17}" fill="#f4efe6" font-family="system-ui, -apple-system, sans-serif" font-size="13" font-weight="700">${b.label.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>
        `;
      })
      .join("\n");

    await page.setContent(`
      <!doctype html>
      <html>
      <body style="margin:0;padding:0;background:#1c1a17;overflow:hidden;">
        <div style="height:44px;background:#1c1a17;border-bottom:2px solid #f4efe6;color:#f4efe6;font:700 15px/44px system-ui,-apple-system,sans-serif;padding:0 16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${spec.banner.replace(/&/g, "&amp;").replace(/</g, "&lt;")}
        </div>
        <div style="position:relative;width:${spec.width}px;height:${spec.height}px;">
          <img src="${imgUrl}" width="${spec.width}" height="${spec.height}" style="display:block;" />
          <svg width="${spec.width}" height="${spec.height}" style="position:absolute;top:0;left:0;pointer-events:none;">
            ${svgOverlays}
          </svg>
        </div>
      </body>
      </html>
    `);
    await page.screenshot({ path: path.join(outDir, spec.out) });
  }

  // Also generate 1 single 2x5 QA contact sheet so we can visually inspect ALL 10 annotated PNGs in one view!
  await page.setViewportSize({ width: 1400, height: 2250 });
  const tiles = SPECS.map((s) => {
    const data = `data:image/png;base64,${fs.readFileSync(path.join(outDir, s.out)).toString("base64")}`;
    return `<div style="border:2px solid #46413a;"><img src="${data}" style="width:100%;display:block;" /></div>`;
  }).join("");
  await page.setContent(`
    <!doctype html>
    <html>
    <body style="margin:0;padding:12px;background:#111;display:grid;grid-template-columns:1fr 1fr;gap:12px;">
      ${tiles}
    </body>
    </html>
  `);
  await page.screenshot({ path: path.join(outDir, "_qa-sheet.png"), fullPage: true });
} finally {
  await browser.close();
}

console.log(`Generated ${SPECS.length} annotated screenshots + _qa-sheet.png in ${outDir}`);
