import assert from "node:assert/strict";
import { test } from "node:test";
import { SLOT, releaseEngineViolations, releaseShellViolations } from "./release-shell.mjs";

const NAMES = ["HOOK_A", "hook-b"];

// [release bytes, debug bytes, violations]
const cases = [
  ["\0plain\0", "\0HOOK_A\0hook-b\0", []],
  ["\0HOOK_A\0", "\0HOOK_A\0hook-b\0", ["the release shell holds the debug-only HOOK_A"]],
  ["xhook-bx", "HOOK_A hook-b", ["the release shell holds the debug-only hook-b"]],
  ["", "HOOK_A", ["the debug shell has no hook-b: update DEBUG_ONLY"]],
];
for (const [release, debug, expected] of cases) {
  test(`release ${JSON.stringify(release)}, debug ${JSON.stringify(debug)}`, () =>
    assert.deepEqual(releaseShellViolations(release, debug, NAMES), expected));
}

const SOURCE = `const NAME: &str = "${SLOT}";`;
const UNWIND = "injected tick failure at a test wake";
const WAKE_SOURCE = `panic!("${UNWIND}");`;
const CHILD = "BOSSYLIGHTS_PROCESS_TEST_CHILD";
const CHILD_SOURCE = `const CHILD: &str = "${CHILD}";`;

// [release engine bytes, slot source, stepped clock source, child source, violations]
const engineCases = [
  ["\0plain\0", SOURCE, WAKE_SOURCE, CHILD_SOURCE, []],
  [`\0/tmp/${SLOT}\0`, SOURCE, WAKE_SOURCE, CHILD_SOURCE, [`the release engine holds the test-only ${SLOT}`]],
  [`\0${UNWIND}\0`, SOURCE, WAKE_SOURCE, CHILD_SOURCE, [`the release engine holds the test-only ${UNWIND}`]],
  ["\0plain\0", 'const NAME: &str = "other.slot";', WAKE_SOURCE, CHILD_SOURCE, [`crates/engine-slot names no ${SLOT}: update SLOT`]],
  [`\0${CHILD}\0`, SOURCE, WAKE_SOURCE, CHILD_SOURCE, [`the release engine holds the test-only ${CHILD}`]],
  ["\0plain\0", SOURCE, WAKE_SOURCE, "", [`the process test names no ${CHILD}: update TEST_CHILD`]],
  ["\0plain\0", SOURCE, "", CHILD_SOURCE, [`the stepped clock names no ${UNWIND}: update TICK_UNWIND`]],
];
for (const [release, source, wakeSource, childSource, expected] of engineCases) {
  test(`release engine ${JSON.stringify(release)}, slot ${JSON.stringify(source)}, wake ${JSON.stringify(wakeSource)}, child ${JSON.stringify(childSource)}`, () =>
    assert.deepEqual(releaseEngineViolations(release, source, wakeSource, childSource), expected));
}
