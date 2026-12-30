// The light of each shape as the mockup calculates it (theorylab/src/round4/shapes.js). It shares no code with fx-scripts/.
// Use: node crates/fx-script/oracle/shapes.mjs   It writes crates/fx-script/reference/shapes.json.
import fs from "node:fs";
import { fxNow } from "../../../theorylab/src/round4/shapes.js";

const COLOUR = [255, 102, 0], BEATS = [0, 0.3, 1.1, 2.625, 7.9, 33.33], LAYOUTS = [[8, 1], [1, 6], [6, 4]];
const SETTINGS = {
  Chase: [{}, { beats: 2, along: "Rows" }, { along: "Both", spread: 50, size: 60 }], Wave: [{}, { beats: 1, along: "Both", spread: 30 }, { size: 40 }], Pulse: [{}, { beats: 16, along: "Rows" }],
  Sparkle: [{}, { beats: 1, size: 50 }], Noise: [{}, { beats: 2, along: "Rows" }], Strobe: [{}, { flashes: 1 }, { flashes: 8, size: 50 }],
  Rainbow: [{}, { beats: 1, along: "Rows", size: 50 }], Plasma: [{}, { beats: 4, along: "Both", size: 80 }],
};
const cases = [];
for (const [shape, list] of Object.entries(SETTINGS)) for (const settings of list) for (const [columns, rows] of LAYOUTS) for (const beat of BEATS) {
  const { along = "Columns", spread = 100, size = 100, flashes = 4, beats = ["Rainbow", "Plasma"].includes(shape) ? 8 : 4 } = settings, strobe = shape === "Strobe";
  const cells = Array.from({ length: columns * rows }, (_, i) => {
    const x = ((i % columns) + 0.5) / columns, y = (Math.floor(i / columns) + 0.5) / rows, at = along === "Rows" ? [y, x] : along === "Both" ? [(x * columns + y * rows) / (columns + rows), y] : [x, y];
    // each light has a chance of its own in Sparkle
    const is = fxNow({ shape, beats: strobe ? 1 / flashes : beats, spread: strobe ? 0 : spread, size, i: 0, of: 1 }, beat, at, i, i, columns * rows);
    return Array.isArray(is) ? is.map((v) => v * 255) : COLOUR.map((v) => v * is);
  });
  cases.push({ shape, settings: Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, `${v}`])), columns, rows, beat, cells: cells.map((c) => c.map((v) => Math.round(v))) });
}
fs.writeFileSync(new URL("../reference/shapes.json", import.meta.url), `{"colour":${JSON.stringify(COLOUR)},"cases":[\n${cases.map((x) => JSON.stringify(x)).join(",\n")}\n]}\n`);
console.log(`${cases.length} cases`);
