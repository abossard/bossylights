import { STACKS } from "../concepts/engine.js";

// The first show of the Round 2 desk: the cue stacks of round 1, four of them on faders,
// "Sodium and steel" with cue timing, and a page with each kind of control of Execute (Q33).
const AT = { 0.2: "Door", 0.25: "Crowd", 0.3: "Floor", 0.42: "Ball home" };
const toPalette = (position) => (position && position.pan === 0.5 && AT[position.tilt] ? (({ pan, tilt, ...rest }) => ({ palette: AT[tilt], ...rest }))(position) : position);

const FADERS = ["Sparkle", "Lines swap", "Red wash", "Ball white"];
const CUES = [
  ["Doors", ["Door gobo", "Ember"]],
  ["Sodium", ["Sodium tide", "Ball sodium"]],
  ["Steel", ["Steel", "Wall sweep"]],
  ["Undertow", ["Undertow"]],
  ["Rise", ["Steel run", "Floor eight", "Ball sweep"]],
  ["Peak", ["Peak"]],
  ["Afterglow", ["Cobalt", "Mover wash", "UV"]],
  ["Last light", ["Last light"]],
];

export function roundTwoShow() {
  const all = [...STACKS.filter(Boolean), { name: "Ball white", colour: "White", cue: [{ group: "Ball", intensity: 1, colour: { palette: "White" }, position: { pan: 0.5, tilt: 0.42 } }] }];
  const stacks = {};
  const byName = {};
  all.forEach((s, i) => {
    const id = `s${i}`;
    const cue = s.cue.map((e) => ({ ...e, ...(e.position ? { position: toPalette(e.position) } : {}) }));
    stacks[id] = { id, number: i + 1, name: s.name, colour: s.colour, level: s.level ?? "Normal", press: s.press ?? "Hybrid", cue, ...(FADERS.includes(s.name) ? { fader: 0 } : {}) };
    byName[s.name] = id;
  });
  const sns = "s-cues";
  stacks[sns] = { id: sns, number: all.length + 1, name: "Sodium and steel", colour: "Sodium", level: "Normal", press: "Hybrid", cue: [], at: -1, cues: CUES.map(([name, refs]) => ({ name, refs: refs.map((n) => byName[n]) })) };

  const buttons = all.filter((s) => !FADERS.includes(s.name));
  const cells = buttons.map((s, i) => ({ stack: byName[s.name], col: 1 + (i % 3), row: 1 + Math.floor(i / 3), cols: 1, rows: 1 }));
  FADERS.forEach((name, i) => cells.push({ id: `fader-${byName[name]}`, kind: "fader", stack: byName[name], col: 4 + i, row: 1, cols: 1, rows: 3 }));
  cells.push(
    { id: "master-LED Matrix", kind: "master", group: "LED Matrix", col: 8, row: 1, cols: 1, rows: 3 },
    { id: "go", kind: "go", stack: sns, col: 4, row: 4, cols: 3, rows: 2 },
    { id: "tap", kind: "tap", col: 7, row: 4, cols: 2, rows: 2 },
    { id: "xy-Mover", kind: "xy", group: "Mover", col: 4, row: 6, cols: 3, rows: 3 },
    { id: "colour-LED Matrix", kind: "colour", group: "LED Matrix", col: 7, row: 6, cols: 2, rows: 3 },
  );
  return { stacks, pages: [{ name: "Page 1", cells }, { name: "Page 2", cells: [] }] };
}
