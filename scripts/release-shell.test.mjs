import assert from "node:assert/strict";
import { test } from "node:test";
import { SLOT, releaseEngineViolations, releaseShellViolations } from "./release-shell.mjs";

const NAMES = ["HOOK_A", "hook-b"];
/** The home folder of the person who builds the program (`os.homedir()`). */
const HOME = "/Users/someone";

// [release bytes, debug bytes, violations]
const cases = [
  ["\0plain\0", "\0HOOK_A\0hook-b\0", []],
  ["\0HOOK_A\0", "\0HOOK_A\0hook-b\0", ["the release shell holds the debug-only HOOK_A"]],
  ["xhook-bx", "HOOK_A hook-b", ["the release shell holds the debug-only hook-b"]],
  ["", "HOOK_A", ["the debug shell has no hook-b: update DEBUG_ONLY"]],
  ["\0TAURI_WEBDRIVER_PORT\0", "HOOK_A hook-b", ["the release shell holds TAURI_WEBDRIVER_PORT of the test app"]],
  [`\0${HOME}/.cargo/registry/src/tauri/app.rs\0`, "HOOK_A hook-b", ["the release shell holds the home folder of this computer"]],
];
for (const [release, debug, expected] of cases) {
  test(`release ${JSON.stringify(release)}, debug ${JSON.stringify(debug)}`, () =>
    assert.deepEqual(releaseShellViolations(release, debug, NAMES, HOME), expected));
}

const SOURCE = `const NAME: &str = "${SLOT}";`;
const UNWIND = "injected tick failure at a test wake";
const WAKE_SOURCE = `panic!("${UNWIND}");`;
const CHILD = "BOSSYLIGHTS_PROCESS_TEST_CHILD";
const CHILD_SOURCE = `const CHILD: &str = "${CHILD}";`;
const PAGE = "BOSSYLIGHTS_TEST_PAGE_PORT";
const CLOCK = "--clock";
const ADVANCE = "/test/advance";
const SERVER_SOURCE = `std::env::var("${PAGE}") "${CLOCK}" => "${ADVANCE}"`;

// [release engine bytes, slot source, stepped clock source, child source, engine-server source, violations]
const engineCases = [
  ["\0plain\0", SOURCE, WAKE_SOURCE, CHILD_SOURCE, SERVER_SOURCE, []],
  [`\0/tmp/${SLOT}\0`, SOURCE, WAKE_SOURCE, CHILD_SOURCE, SERVER_SOURCE, [`the release engine holds the test-only ${SLOT}`]],
  [`\0${UNWIND}\0`, SOURCE, WAKE_SOURCE, CHILD_SOURCE, SERVER_SOURCE, [`the release engine holds the test-only ${UNWIND}`]],
  ["\0plain\0", 'const NAME: &str = "other.slot";', WAKE_SOURCE, CHILD_SOURCE, SERVER_SOURCE, [`crates/engine-slot names no ${SLOT}: update SLOT`]],
  [`\0${CHILD}\0`, SOURCE, WAKE_SOURCE, CHILD_SOURCE, SERVER_SOURCE, [`the release engine holds the test-only ${CHILD}`]],
  ["\0plain\0", SOURCE, WAKE_SOURCE, "", SERVER_SOURCE, [`the process test names no ${CHILD}: update TEST_CHILD`]],
  ["\0plain\0", SOURCE, "", CHILD_SOURCE, SERVER_SOURCE, [`the stepped clock names no ${UNWIND}: update TICK_UNWIND`]],
  [`\0${PAGE}\0`, SOURCE, WAKE_SOURCE, CHILD_SOURCE, SERVER_SOURCE, [`the release engine holds the test-only ${PAGE}`]],
  ["\0plain\0", SOURCE, WAKE_SOURCE, CHILD_SOURCE, "", [PAGE, CLOCK, ADVANCE].map((name) => `engine-server names no ${name}: update the name`)],
  [`\0${CLOCK}\0`, SOURCE, WAKE_SOURCE, CHILD_SOURCE, SERVER_SOURCE, [`the release engine holds the test-only ${CLOCK}`]],
  [`\0${ADVANCE}\0`, SOURCE, WAKE_SOURCE, CHILD_SOURCE, SERVER_SOURCE, [`the release engine holds the test-only ${ADVANCE}`]],
  ["\0plain\0", SOURCE, WAKE_SOURCE, CHILD_SOURCE, `"${PAGE}" "${CLOCK}"`, [`engine-server names no ${ADVANCE}: update the name`]],
  [`\0${HOME}/Desktop/bossylights/crates/engine/src/lane.rs\0`, SOURCE, WAKE_SOURCE, CHILD_SOURCE, SERVER_SOURCE, ["the release engine holds the home folder of this computer"]],
];
for (const [release, source, wakeSource, childSource, serverSource, expected] of engineCases) {
  test(`release engine ${JSON.stringify(release)}, slot ${JSON.stringify(source)}, wake ${JSON.stringify(wakeSource)}, child ${JSON.stringify(childSource)}, server ${JSON.stringify(serverSource)}`, () =>
    assert.deepEqual(releaseEngineViolations(release, source, wakeSource, childSource, serverSource, HOME), expected));
}
