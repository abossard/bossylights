// Read-only cross-source audit of the Bossylights storyboard catalog against raw ground truth.
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

// Load TypeScript control sources via Node's native TS strip (Node 24!)
const { CONTROLS } = await import(path.join(root, "ui/src/controls/table.ts"));
const { COMMANDS } = await import(path.join(root, "ui/src/controls/commands.ts"));
const { SITUATIONS } = await import(path.join(root, "ui/src/controls/situations.ts"));
const { MACHINES } = await import(path.join(root, "ui/src/controls/machines.ts"));
const { PRIMITIVES, primitiveOf, kindOf, UNIVERSES, ADDRESSES, PIXELS } = await import(path.join(root, "ui/src/controls/spec.ts"));
const { recipe, linesOf } = await import(path.join(root, "ui/src/catalog/compose.ts"));
const { usual, inState, inSituation } = await import(path.join(root, "ui/src/catalog/look.ts"));
const { framesOf } = await import(path.join(root, "ui/src/catalog/frames.ts"));

const engineApiText = read("ui/src/engine-api.ts");
const reviews = JSON.parse(read("docs/design/catalog-reviews.json"));
const playbackText = read("ui/src/PlaybackControls.tsx");
const catalogCss = read("ui/src/catalog/catalog.css");
const kitCss = read("ui/src/kit/kit.css");
const designMd = read("DESIGN.md");

// 1. Parse real engine-api Command & Request names
const cmdBlock = engineApiText.match(/export type Command = ([\s\S]*?);\n\n/)?.[1] ?? "";
const engineCommands = new Set([
  ...[...cmdBlock.matchAll(/\{\s*"([A-Za-z0-9_]+)":/g)].map((m) => m[1]),
  ...[...cmdBlock.matchAll(/\|\s*"([A-Za-z0-9_]+)"/g)].map((m) => m[1]),
]);
const reqBlock = engineApiText.match(/export type Request = ([\s\S]*?);\n\n/)?.[1] ?? "";
const engineRequests = new Set([
  ...[...reqBlock.matchAll(/\{\s*"([A-Za-z0-9_]+)":/g)].map((m) => m[1]),
  ...[...reqBlock.matchAll(/\|\s*"([A-Za-z0-9_]+)"/g)].map((m) => m[1]),
]);
const refusalBlock = engineApiText.match(/export type Refusal = ([\s\S]*?);\n\n/)?.[1] ?? "";
const engineRefusals = [
  ...[...refusalBlock.matchAll(/\{\s*"([A-Za-z0-9_]+)":/g)].map((m) => m[1]),
  ...[...refusalBlock.matchAll(/(?:^|\|\s*)"([A-Za-z0-9_]+)"/g)].map((m) => m[1]),
];

// 2. Compare catalog COMMANDS vs engine-api Command/Request
const catalogCmdNames = Object.keys(COMMANDS);
const markedEngineTrue = catalogCmdNames.filter((k) => COMMANDS[k].engine);
const inEngineNotMarked = [...engineCommands].filter((k) => catalogCmdNames.includes(k) && !COMMANDS[k].engine);
const inEngineNotInCatalog = [...engineCommands].filter((k) => !catalogCmdNames.includes(k));
const markedEngineButMissing = markedEngineTrue.filter((k) => !engineCommands.has(k) && !engineRequests.has(k));

// 3. Verdicts & distribution
const byVerdict = { keep: [], change: [], remove: [] };
const byScreen = {};
const byPrimitive = {};
const byKit = {};
for (const c of CONTROLS) {
  byVerdict[c.first.verdict].push({ id: c.id, name: c.name, screen: c.screen, why: c.first.why });
  byScreen[c.screen] = (byScreen[c.screen] ?? 0) + 1;
  const p = primitiveOf(c.kit);
  byPrimitive[p] = (byPrimitive[p] ?? 0) + 1;
  byKit[c.kit] = (byKit[c.kit] ?? 0) + 1;
}

// 4. Owner rules checks on controls & catalog text
const allControlStrings = (c) =>
  [
    c.name,
    c.part,
    c.does,
    c.ui,
    c.feedback.screen,
    c.feedback.controller,
    c.undo.why,
    c.learn.why,
    c.first.why,
    ...Object.values(c.gestures),
    ...Object.values(c.cells).map((x) => x.says),
    ...c.states,
  ].join(" | ");

const headMentions = [];
const htpLtpMentions = [];
const vjOrVideoMentions = [];
const emDashControls = [];
const staleUniverse64 = [];
const mockupDriftMentions = [];

for (const c of CONTROLS) {
  const txt = allControlStrings(c);
  if (/\bheads?\b/i.test(txt)) headMentions.push({ id: c.id, match: txt.match(/.{0,30}\bheads?\b.{0,30}/gi) });
  if (/\b(HTP|LTP)\b/.test(txt)) htpLtpMentions.push({ id: c.id, match: txt.match(/.{0,30}\b(HTP|LTP)\b.{0,30}/g) });
  if (/\b(VJ|video|shader|syphon)\b/i.test(txt)) vjOrVideoMentions.push({ id: c.id, match: txt.match(/.{0,30}\b(VJ|video|shader|syphon)\b.{0,30}/gi) });
  if (/—/.test(txt)) emDashControls.push({ id: c.id });
  if (/\b64\b/.test(txt)) staleUniverse64.push({ id: c.id, match: txt.match(/.{0,40}\b64\b.{0,40}/g) });
  if (/in the mockup|today it|mockup says/i.test(txt)) mockupDriftMentions.push({ id: c.id, verdict: c.first.verdict, why: c.first.why });
}

// Check catalog & kit files for HTP/LTP, heads, em dashes, VJ
const uiFiles = [
  ...fs.readdirSync(path.join(root, "ui/src/catalog")).map((f) => `ui/src/catalog/${f}`),
  ...fs.readdirSync(path.join(root, "ui/src/kit")).map((f) => `ui/src/kit/${f}`),
];
const codeTermFindings = [];
for (const f of uiFiles) {
  if (!/\.(ts|tsx|css|html)$/.test(f)) continue;
  const txt = read(f);
  const lines = txt.split("\n");
  lines.forEach((line, i) => {
    if (/\b(HTP|LTP)\b/.test(line)) codeTermFindings.push({ file: f, line: i + 1, kind: "HTP/LTP", text: line.trim() });
    if (/\bheads?\b/i.test(line) && !/header|head>|c-page-head|c-frame-head|thead/i.test(line)) codeTermFindings.push({ file: f, line: i + 1, kind: "head", text: line.trim() });
    if (/—/.test(line)) codeTermFindings.push({ file: f, line: i + 1, kind: "em-dash", text: line.trim() });
  });
}

// 5. Check feedback vs actual rendered recipe mismatches (e.g., top.trouble says "Red outline, red lamp" — does it have mark="lamp"?)
const recipeMismatches = [];
for (const c of CONTROLS) {
  const r = recipe(c);
  if (/red lamp/i.test(c.feedback.screen) && r.props.mark !== "lamp" && !r.inside.includes("Status.lamp")) {
    recipeMismatches.push({ id: c.id, issue: "feedback.screen promises a red lamp, but recipe has no lamp", feedback: c.feedback.screen, recipe: r });
  }
  // Check controls with multiple label states that are NOT buttons or don't hold width
  const frames = framesOf(c);
  const labels = new Set(frames.filter((f) => f.is !== "gone").map((f) => f.look.label).filter(Boolean));
  const subs = new Set(frames.filter((f) => f.is !== "gone").map((f) => f.look.sub).filter(Boolean));
  const offs = new Set(frames.filter((f) => f.is === "off").map((f) => f.look.off).filter(Boolean));
  if (primitiveOf(c.kit) === "Button" && (labels.size > 1 || subs.size > 1 || offs.size > 0)) {
    const held = linesOf(c);
    const unheldOffs = [...offs].filter((o) => !held.includes(o));
    if (unheldOffs.length > 0 && r.props.mark !== "lamp") {
      // Non-lamp buttons don't hold off-reason widths, check top bar / console live buttons
      if (c.screen === "Top bar" || c.screen === "Console") {
        recipeMismatches.push({ id: c.id, issue: "Top bar / Console button does not hold width of its off-reason lines", held, unheldOffs });
      }
    }
  }
  // Check controls whose state list has an option off in a Picker.segments or Picker.tabs (which ignores option.off!)
  if (c.kit === "Picker.segments" || c.kit === "Picker.tabs") {
    const offOptFrames = frames.filter((f) => f.look.off && f.look.offOption);
    if (offOptFrames.length > 0) {
      recipeMismatches.push({ id: c.id, issue: `${c.kit} renders option.off silently without showing reason text`, frames: offOptFrames.map((f) => ({ title: f.title, off: f.look.off, offOption: f.look.offOption })) });
    }
  }
}

// 6. Check CSS classes referenced in catalog TSX vs defined in catalog.css / kit.css
const catalogTsx = uiFiles.filter((f) => f.startsWith("ui/src/catalog/") && f.endsWith(".tsx")).map(read).join("\n");
const referencedCClasses = new Set([...catalogTsx.matchAll(/class(?:List)?="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)).filter((c) => c.startsWith("c-")));
const undefinedCClasses = [...referencedCClasses].filter((cls) => !catalogCss.includes(`.${cls}`));

// 7. Check owner reviews in docs/design/catalog-reviews.json
const ownerReviewsSummary = Object.entries(reviews).map(([id, r]) => {
  const ctrl = CONTROLS.find((c) => c.id === id);
  return { id, rating: r.rating, comment: (r.comment ?? "").trim(), verdict: ctrl?.first.verdict ?? (id.startsWith("kit:") ? "primitive" : "unknown") };
});

// 8. Check 5 real .qxf fixtures channel inventory vs looks.step.* controls
const qxfDir = path.join(root, "research/rig-viz/fixtures");
const qxfFiles = [];
for (const maker of fs.readdirSync(qxfDir)) {
  const dir = path.join(qxfDir, maker);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const file of fs.readdirSync(dir)) {
    if (file.endsWith(".qxf")) qxfFiles.push(path.join(dir, file));
  }
}
const fixtureSummary = qxfFiles.map((fp) => {
  const xml = fs.readFileSync(fp, "utf8");
  const maker = xml.match(/<Manufacturer>(.*?)<\/Manufacturer>/)?.[1] ?? "";
  const model = xml.match(/<Model>(.*?)<\/Model>/)?.[1] ?? "";
  const type = xml.match(/<Type>(.*?)<\/Type>/)?.[1] ?? "";
  const channels = [...xml.matchAll(/<Channel Name="([^"]+)"(?:\s+Preset="([^"]+)")?[\s\S]*?(?:\/>|<\/Channel>)/g)].map((m) => {
    const block = m[0];
    const group = block.match(/<Group[^>]*>(.*?)<\/Group>/)?.[1] ?? "";
    const caps = [...block.matchAll(/<Capability Min="(\d+)" Max="(\d+)"(?:\s+Preset="([^"]+)")?[^>]*>(.*?)<\/Capability>/g)].map((c) => ({
      min: Number(c[1]),
      max: Number(c[2]),
      preset: c[3] ?? "",
      label: c[4],
    }));
    return { name: m[1], preset: m[2] ?? "", group, capCount: caps.length, caps: caps.slice(0, 6) };
  });
  const modes = [...xml.matchAll(/<Mode Name="([^"]+)">([\s\S]*?)<\/Mode>/g)].map((m) => ({
    name: m[1],
    channels: [...m[2].matchAll(/<Channel Number="(\d+)"[^>]*>(.*?)<\/Channel>/g)].length,
    heads: [...m[2].matchAll(/<Head>/g)].length,
  }));
  return { file: path.relative(root, fp), maker, model, type, channelCount: channels.length, modes, sampleChannels: channels.map((c) => `${c.name} [${c.preset || c.group || "custom"}] (${c.capCount} caps)`) };
});

// 9. Check PlaybackControls.tsx kit usage vs extra product scaffolding
const playbackKitImports = playbackText.match(/from "\.\/kit\/index"[\s\S]*/)?.[0] ? playbackText.match(/import \{([^}]+)\} from "\.\/kit\/index"/)?.[1]?.trim() : "";
const looksStepControls = CONTROLS.filter((c) => c.id.startsWith("looks.step.")).map((c) => ({ id: c.id, name: c.name, kit: c.kit, decided: c.decided }));

const report = {
  counts: {
    primitives: Object.keys(PRIMITIVES).length,
    controls: CONTROLS.length,
    situations: SITUATIONS.length,
    machines: Object.keys(MACHINES).length,
    catalogCommands: catalogCmdNames.length,
    engineCommands: engineCommands.size,
    engineRefusals: engineRefusals.length,
    specUniverses: UNIVERSES,
    specAddresses: ADDRESSES,
    specPixels: PIXELS,
  },
  verdicts: {
    keep: byVerdict.keep.length,
    change: byVerdict.change.length,
    remove: byVerdict.remove.length,
    removedList: byVerdict.remove,
  },
  byScreen,
  byPrimitive,
  byKit,
  commandDrift: {
    markedEngineTrueCount: markedEngineTrue.length,
    inEngineNotMarked,
    inEngineNotInCatalog,
    markedEngineButMissing,
    engineRefusals,
  },
  termAudit: {
    headMentions,
    htpLtpMentions,
    vjOrVideoMentions,
    emDashControls,
    staleUniverse64,
    mockupDriftCount: mockupDriftMentions.length,
    codeTermFindings,
  },
  recipeMismatches,
  undefinedCClasses,
  ownerReviews: {
    totalRated: ownerReviewsSummary.length,
    belowFive: ownerReviewsSummary.filter((r) => r.rating < 5),
    withComments: ownerReviewsSummary.filter((r) => r.comment.length > 0),
  },
  looksStepControlsCount: looksStepControls.length,
  looksStepControls,
  playbackKitImports,
  fixtures: fixtureSummary,
};

fs.writeFileSync(path.join(root, "research/ux-catalog/contract-audit.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  counts: report.counts,
  verdicts: { keep: report.verdicts.keep, change: report.verdicts.change, remove: report.verdicts.remove },
  commandDrift: {
    markedEngineTrue: report.commandDrift.markedEngineTrueCount,
    inEngineNotMarked: report.commandDrift.inEngineNotMarked,
    inEngineNotInCatalog: report.commandDrift.inEngineNotInCatalog,
    markedEngineButMissing: report.commandDrift.markedEngineButMissing,
  },
  termAuditCounts: {
    headMentions: headMentions.length,
    htpLtpMentions: htpLtpMentions.length,
    vjOrVideoMentions: vjOrVideoMentions.length,
    emDashControls: emDashControls.length,
    staleUniverse64: staleUniverse64.length,
    mockupDriftCount: mockupDriftMentions.length,
    codeTermFindings,
  },
  undefinedCClasses,
  recipeMismatchesCount: recipeMismatches.length,
  recipeMismatches,
  ownerReviewsBelowFive: report.ownerReviews.belowFive,
  looksStepControlsCount: report.looksStepControlsCount,
}, null, 2));
