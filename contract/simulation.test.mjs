// Runner 2 of the simulation harness (research/simulation-testing.md): the WebAssembly build of the
// in-browser engine plays the scripts of runner 1 through its port and must give the same trace.
// The example `simulation` of crates/browser-engine gives each script, its setup and the trace of runner 1.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { browser, client } from "./engines.mjs";

const SEEDS = 64;

/** 1/44 s in µs, the tick of runner 1 (`TICK_US` of crates/simulation). */
const TICK_US = Math.floor(1_000_000 / 44);

/** The address in universe 1 of the marker channel of `hand` (`marker` of crates/simulation). */
const marker = (hand) => 512 - hand;

const RUNS = execFileSync("cargo", ["run", "-q", "-p", "browser-engine", "--example", "simulation", "--", String(SEEDS)], { encoding: "utf8", maxBuffer: 1 << 28 })
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));

/** The trace reply of a wire reply. */
function reply(wire) {
  if (wire === "Accepted") return { kind: "Accepted" };
  if (wire.Started) return { kind: "Started", ...wire.Started.play };
  if (wire.Refused) return { kind: "Refused", reason: wire.Refused.reason };
  throw new Error(`not a slice reply: ${JSON.stringify(wire)}`);
}

/** The observation of a picture, with the marker channel of each of `hands`. */
function observe({ Picture: { state, universes, frame } }, hands) {
  return {
    event: "Tick",
    master: state.master,
    latched: state.blackout_hold.latched,
    holders: state.blackout_hold.holders,
    dark: state.blackout,
    plays: state.plays.map(({ play, look }) => ({ ...play, look })),
    light: frame[0].slice(0, 6),
    marks: hands.map((hand) => ({ hand, held: universes[0][marker(hand) - 1], byte: frame[0][marker(hand) - 1] })),
  };
}

/** Plays `script` after `setup` on a new WebAssembly engine and gives the trace. A tick reads the picture with Query. */
async function run(script, setup) {
  let now = 0;
  const engine = await client(browser(1, () => now).open);
  for (const command of setup) await engine.ask({ Send: { command } });
  const hands = [...new Set(script.steps.map((step) => step.hand))].sort((a, b) => a - b);
  const sent = new Map();
  const trace = [];
  let ticks = 0;
  const tick = async () => {
    now = ticks * TICK_US;
    trace.push(observe(await engine.ask("Query"), hands));
  };
  for (const { at_us, hand, command } of script.steps) {
    for (; ticks * TICK_US < at_us; ticks++) await tick();
    const n = (sent.get(hand) ?? 0) + 1;
    sent.set(hand, n);
    trace.push({ event: "Send", hand, n, command });
    now = at_us;
    trace.push({ event: "TakeHead", hand, n, reply: reply(await engine.ask({ Send: { command } })) });
  }
  await tick();
  engine.close();
  return trace;
}

for (const { script, setup, trace } of RUNS) {
  test(`runner 2 gives the trace of runner 1: ${script.case}`, async () => {
    assert.deepEqual(await run(script, setup), trace);
  });
}
