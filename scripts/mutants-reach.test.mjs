import assert from "node:assert/strict";
import { test } from "node:test";
import { characterRegion, testGroups } from "./mutants-reach.mjs";

const health = "crates/wire/src/health.rs";
const shared = "research/rig-viz/fixtures/Varytec";
const patch = "crates/wire/tests/patch.rs";
const helper = "crates/wire/tests/support.rs";
const targets = [
  { exe: "unit", src: "crates/wire/src/lib.rs", inputs: [health], tests: [
    { name: "health::times", source_path: health }, { name: "round_trip", source_path: "crates/wire/src/lib.rs" },
  ] },
  { exe: "patch", src: patch, inputs: [patch, helper, shared], tests: [{ name: "hero", source_path: patch }] },
  { exe: "no_alloc", src: "crates/wire/tests/no_alloc.rs", inputs: [helper], tests: null },
];
// An empty filter runs that binary as a whole, including a target with harness=false.
const all = [["unit", []], ["patch", []], ["no_alloc", []]];
for (const [label, files, expected] of [
  ["inline test file", [health], [["unit", ["health::times"]]]],
  ["integration test file", [patch], [["patch", ["hero"]]]],
  ["helper compiled into two targets", [helper], [["patch", []], ["no_alloc", []]]],
  ["runtime fixture directory", [shared + "/Hero.qxf"], [["patch", []]]],
  ["a direct test plus shared helper", [patch, helper], [["patch", []], ["no_alloc", []]]],
  ["custom harness source", ["crates/wire/tests/no_alloc.rs"], [["no_alloc", []]]],
  ["missing or ambiguous source", ["crates/wire/tests/removed.rs"], all],
  ["empty scope on one revision", [], all],
]) {
  test(`mutation reach: ${label}`, () => {
    assert.deepEqual(testGroups(targets, files).map(({target, names}) => [target.exe, names]), expected);
  });
}

test("LLVM byte columns and cargo-mutants character columns agree across Unicode", () => {
  const lines = new Map([["src.rs", ["é + 😀;", "x二y"]]]);
  assert.equal(characterRegion("src.rs:1:6-2:5", lines), "src.rs:1:5-2:3");
  assert.equal(characterRegion("src.rs:1:10-1:11", lines), "src.rs:1:6-1:7");
});
