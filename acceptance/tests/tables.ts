// One table for each requirement of ../requirements.md. Each expected value comes from the requirement.
// Garage: the 2 Movers have their intensity at 1/6 and 1/14, the UV wash at 1/27 (README).
import type { Levels } from "../kit";

const m1 = "1/6";
const m2 = "1/14";
const uv = "1/27";
const levels = (a: number, b: number, c: number): Levels => ({ [m1]: a, [m2]: b, [uv]: c });

/** R1. Dimmers that he adds in this order, then all of them at 100 %. `buttons` is the name of the button before each press. */
export const patch: Array<{ name: string; add: number[]; buttons: string[]; fixtures: number; levels: Levels }> = [
  { name: "first address", add: [1], buttons: ["Add at 1/1"], fixtures: 1, levels: { "1/1": 255, "1/2": 0 } },
  { name: "last address", add: [512], buttons: ["Add at 1/512"], fixtures: 1, levels: { "1/512": 255, "1/511": 0 } },
  { name: "past the last address", add: [513], buttons: ["Add"], fixtures: 0, levels: { "1/1": 0, "1/512": 0 } },
  { name: "used address", add: [100, 100], buttons: ["Add at 1/100", "Add at 1/101"], fixtures: 2, levels: { "1/100": 255, "1/101": 255, "1/102": 0, "1/1": 0 } },
];

/** R2. Each entry is typed in turn for the fixture. `and` is a second fixture that he selects with Shift. */
export const intensity: Array<{ name: string; fixture: string; and?: string; typed: string[]; levels: Levels }> = [
  { name: "full, a fixture with 2 intensity channels", fixture: "Mover", typed: ["100"], levels: levels(255, 255, 0) },
  { name: "half, another type", fixture: "UV wash", typed: ["50"], levels: levels(0, 0, 128) },
  { name: "down to zero", fixture: "Mover", typed: ["100", "0"], levels: levels(0, 0, 0) },
  { name: "spread 20 to 80 over 2 fixtures", fixture: "Mover", and: "UV wash", typed: ["20 to 80"], levels: levels(51, 51, 204) },
  { name: "text that is no number", fixture: "Mover", typed: ["40", "abc"], levels: levels(102, 102, 0) },
];

/** R3. A new RGB pixel panel at 1/1. */
export const colour = [
  { name: "Red", levels: { "1/1": 255, "1/2": 0, "1/3": 0 } },
  { name: "Green", levels: { "1/1": 0, "1/2": 255, "1/3": 0 } },
  { name: "Blue", levels: { "1/1": 0, "1/2": 0, "1/3": 255 } },
];

/** R4 */
export const release: Array<{ name: string; set: Array<[string, string]>; before: Levels }> = [
  { name: "one fixture type", set: [["UV wash", "50"]], before: levels(0, 0, 128) },
  { name: "two fixture types", set: [["Mover", "100"], ["UV wash", "50"]], before: levels(255, 255, 128) },
];

/** R5. The stored look is the Movers at 60 %. */
export const play: Array<{ name: string; layout: "Show" | "Programmer"; by: "mouse" | "pad"; presses: number; levels: Levels }> = [
  { name: "1 click starts", layout: "Show", by: "mouse", presses: 1, levels: levels(153, 153, 0) },
  { name: "2 clicks stop", layout: "Show", by: "mouse", presses: 2, levels: levels(0, 0, 0) },
  { name: "1 pad starts", layout: "Show", by: "pad", presses: 1, levels: levels(153, 153, 0) },
  { name: "a pad in Programmer does not play", layout: "Programmer", by: "pad", presses: 1, levels: levels(0, 0, 0) },
];

/** R6. Cue 1, 2 and 3 are the Movers at 20, 60 and 100 %. The cue stack is at cue 1. Space is Go, z is Back. */
export const go = [
  { name: "1 Go", keys: ["Space"], levels: levels(153, 153, 0) },
  { name: "2 Go", keys: ["Space", "Space"], levels: levels(255, 255, 0) },
  { name: "Back", keys: ["Space", "Space", "z"], levels: levels(153, 153, 0) },
];

/** R7. The stored look is the Movers at 100 %. */
export const hold = [
  { name: "short hold", seconds: 0.2 },
  { name: "long hold", seconds: 5 },
];

/** R8. 2 cue stacks play: Movers at 60 %, UV wash at 100 %. `typed` is a Programmer value for the UV wash. */
export const stopAll: Array<{ name: string; by: "mouse" | "key"; typed?: string; levels: Levels }> = [
  { name: "click, 2 cue stacks", by: "mouse", levels: levels(0, 0, 0) },
  { name: "key, Programmer value stays", by: "key", typed: "50", levels: levels(0, 0, 128) },
];

/** R9. The Movers are at 100 % from the Programmer or from a cue stack. */
export const blackout: Array<{ name: string; source: "programmer" | "cue stack"; by: "mouse" | "key" | "pad"; presses: number; levels: Levels }> = [
  { name: "click cuts Programmer values", source: "programmer", by: "mouse", presses: 1, levels: levels(0, 0, 0) },
  { name: "key cuts a cue stack", source: "cue stack", by: "key", presses: 1, levels: levels(0, 0, 0) },
  { name: "2 presses give the light back", source: "cue stack", by: "key", presses: 2, levels: levels(255, 255, 0) },
  { name: "pad in Show", source: "cue stack", by: "pad", presses: 1, levels: levels(0, 0, 0) },
];

/** R10. Movers at 100 %, UV wash at 50 %. The values of `master` are set in turn. */
export const master = [
  { name: "half", master: ["50"], levels: levels(128, 128, 64) },
  { name: "zero", master: ["0"], levels: levels(0, 0, 0) },
  { name: "down and up again", master: ["0", "100"], levels: levels(255, 255, 128) },
];

/** R11. The stored look is the Movers at 60 %. */
export const keep = [
  { name: "nothing plays after the open", start: false, levels: levels(0, 0, 0) },
  { name: "stored values are the same", start: true, levels: levels(153, 153, 0) },
];

/** R12. Movers at 100 %, then the Grand Master to 50 %. */
export const undo = [
  { name: "Undo", keys: ["Meta+z"], levels: levels(255, 255, 0) },
  { name: "Undo then Redo", keys: ["Meta+z", "Meta+Shift+z"], levels: levels(128, 128, 0) },
];
