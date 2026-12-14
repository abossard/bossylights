import { roundTwoShow } from "../round2/show.js";

// The first show of the Round 3 desk: the show of round 2, and a cue stack in a cue stack.
// The cue "Rise" of "Sodium and steel" refers to "Rise steps", a cue stack with cue timing and 3 cues.
const STEPS = [
  ["Step 1", ["Steel run"]],
  ["Step 2", ["Steel run", "Floor eight"]],
  ["Step 3", ["Steel run", "Floor eight", "Ball sweep"]],
];

export function roundThreeShow() {
  const show = roundTwoShow();
  const idOf = (name) => Object.values(show.stacks).find((s) => s.name === name).id;
  const steps = "s-steps";
  const number = 1 + Math.max(...Object.values(show.stacks).map((s) => s.number));
  show.stacks[steps] = { id: steps, number, name: "Rise steps", colour: "Ice", level: "Normal", press: "Hybrid", cue: [], at: -1, cues: STEPS.map(([name, refs]) => ({ name, refs: refs.map(idOf) })) };
  const main = Object.values(show.stacks).find((s) => s.name === "Sodium and steel");
  main.cues.find((c) => c.name === "Rise").refs = [steps];
  return show;
}
