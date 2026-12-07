import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const read = (p) => readFileSync(resolve(root, p), "utf8");

// 1. Parse COMMANDS in ui/src/controls/commands.ts
const commandsSrc = read("ui/src/controls/commands.ts");
const cmdRegex = /^\s+([A-Z][A-Za-z0-9]+):\s*command\(([^)]+)\)/gm;
const catalogCommands = [];
for (const m of commandsSrc.matchAll(cmdRegex)) {
  const name = m[1];
  const args = m[2];
  const inEngine = /,\s*true\s*$/.test(args);
  catalogCommands.push({ name, inEngine });
}

// 2. Parse Command & Request variants in ui/src/engine-api.ts
const apiSrc = read("ui/src/engine-api.ts");
const cmdTypeLine = apiSrc.match(/export type Command = ([\s\S]*?);/)?.[1] ?? "";
const engineCommands = [...cmdTypeLine.matchAll(/"([A-Z][A-Za-z0-9]+)"/g)].map((m) => m[1]);
const propLine = apiSrc.match(/export type Property = ([^;]+);/)?.[1] ?? "";
const lightLine = apiSrc.match(/export type Light = ([^;]+);/)?.[1] ?? "";
const patternLine = apiSrc.match(/export type Pattern = ([^;]+);/)?.[1] ?? "";
const outputKindLine = apiSrc.match(/export type OutputKind = ([^;]+);/)?.[1] ?? "";

// 3. Parse ui/src/controls/rows/*.ts for controls, removed, kit, looks.step.*, plain-word checks
const rowsDir = resolve(root, "ui/src/controls/rows");
const rowFiles = readdirSync(rowsDir).filter((f) => f.endsWith(".ts")).sort();
const controls = [];
const plainWordViolations = [];
const forbiddenTerms = /\b(HTP|LTP|function|fixture)\b/gi;
for (const file of rowFiles) {
  const text = read(`ui/src/controls/rows/${file}`);
  const idMatches = [...text.matchAll(/id:\s*"([^"]+)"/g)];
  for (let i = 0; i < idMatches.length; i++) {
    const start = idMatches[i].index;
    const end = i + 1 < idMatches.length ? idMatches[i + 1].index : text.length;
    const chunk = text.slice(start, end);
    const id = idMatches[i][1];
    const name = chunk.match(/name:\s*"([^"]+)"/)?.[1] ?? "";
    const kit = chunk.match(/kit:\s*"([^"]+)"/)?.[1] ?? "";
    const removed = /removed:\s*/.test(chunk);
    const learn = chunk.match(/learn:\s*(true|false)/)?.[1] ?? "";
    const undo = chunk.match(/undo:\s*(true|false)/)?.[1] ?? "";
    controls.push({ id, name, file, kit, removed, learn, undo });
    if (file !== "dmx.ts" && file !== "explainers.ts") {
      const words = `${name}`;
      const hits = words.match(forbiddenTerms);
      if (hits) plainWordViolations.push({ id, name, file, hits });
    }
  }
}

// 4. Parse docs/design/catalog-reviews.json
const reviews = JSON.parse(read("docs/design/catalog-reviews.json"));
const lowRated = Object.entries(reviews)
  .filter(([, v]) => (v.rating ?? 5) <= 4 || (v.comment && v.comment.trim()))
  .map(([id, v]) => ({ id, rating: v.rating, comment: v.comment?.trim() ?? "" }));

// 5. Inspect looks.step.* controls specifically (static vs metadata-derived)
const stepControls = controls.filter((c) => c.id.startsWith("looks.step."));

// 6. Inspect research/rig-viz/scene.json fixture kinds
const scene = JSON.parse(read("research/rig-viz/scene.json"));
const rigVizKinds = scene.fixtures.map((f) => ({
  id: f.id,
  name: f.name,
  kind: f.kind,
  file: f.file,
  mode: f.mode,
  hasManualOptics: Boolean(f.optics),
  hasManualSimulation: Boolean(f.simulation),
}));

// 7. Parse QLC+ corpus summary from fixture-corpus-qlcplus.txt
const corpusTxt = read("research/ux-review/evidence/fixture-corpus-qlcplus.txt");
const garageTxt = read("research/ux-review/evidence/fixture-corpus-garage.txt");

const out = {
  generatedAt: new Date().toISOString(),
  commands: {
    catalogTotal: catalogCommands.length,
    catalogMarkedInEngine: catalogCommands.filter((c) => c.inEngine).length,
    catalogMarkedInEngineNames: catalogCommands.filter((c) => c.inEngine).map((c) => c.name),
    catalogMissingFromEngineCount: catalogCommands.filter((c) => !c.inEngine).length,
    engineApiV11Count: engineCommands.length,
    engineApiV11Names: engineCommands,
    engineOnlyNotInCatalog: engineCommands.filter(
      (ec) => !catalogCommands.some((cc) => cc.name === ec)
    ),
    catalogOnlyNotInEngine: catalogCommands
      .filter((cc) => !engineCommands.includes(cc.name))
      .map((cc) => cc.name),
  },
  engineTypesV11: {
    Light: lightLine,
    Property: propLine,
    Pattern: patternLine,
    OutputKind: outputKindLine,
  },
  controls: {
    totalRows: controls.length,
    activeRows: controls.filter((c) => !c.removed).length,
    removedRows: controls.filter((c) => c.removed).map((c) => ({ id: c.id, name: c.name })),
    stepEditorControls: stepControls,
    plainWordNameHits: plainWordViolations,
  },
  ownerCatalogReviews: {
    totalReviewed: Object.keys(reviews).length,
    notableOrLowRated: lowRated,
  },
  rigVizScene: {
    fixtureCount: rigVizKinds.length,
    fixtures: rigVizKinds,
  },
  corpusHighlights: {
    qlcHeader: corpusTxt.split("\n").slice(0, 6),
    garageHeader: garageTxt.split("\n").slice(0, 10),
  },
};

writeFileSync(
  resolve(root, "research/ux-review/evidence/param-audit.json"),
  JSON.stringify(out, null, 2) + "\n"
);
console.log(
  JSON.stringify(
    {
      catalogCommands: out.commands.catalogTotal,
      inEngineFlag: out.commands.catalogMarkedInEngine,
      engineApiV11: out.commands.engineApiV11Count,
      engineOnlyNotInCatalog: out.commands.engineOnlyNotInCatalog,
      controlsTotal: out.controls.totalRows,
      activeControls: out.controls.activeRows,
      removedControls: out.controls.removedRows.length,
      stepControls: out.controls.stepEditorControls.length,
      lowRatedReviews: out.ownerCatalogReviews.notableOrLowRated.length,
    },
    null,
    2
  )
);
