// What only a debug build of the shell may hold: the test hooks of shell/src/main.rs.
// A release build never reads another page, runs a test script, hides its window or lets a page close the window.

/** Names of the debug-only test hooks, as they stand in the program's bytes. */
export const DEBUG_ONLY = ["BOSSYLIGHTS_UI", "BOSSYLIGHTS_WINDOW_SCRIPT", "BOSSYLIGHTS_HIDDEN_WINDOW", "BOSSYLIGHTS_DATA_DIR", "test-page-closes-the-window"];

/** The names of `names` found in a program's bytes (read as latin1). */
export function found(bytes, names) {
  return names.filter((name) => bytes.includes(name));
}

/** Names of the WebDriver server that only the app of `npm run test:app` has (feature `test-app` of the shell). */
export const TEST_APP_ONLY = ["TAURI_WEBDRIVER_PORT"];

/** A program that we ship names no folder of the computer that built it (`home`: its home folder). */
const homeFolder = (bytes, program, home) => found(bytes, [home]).map(() => `the release ${program} holds the home folder of this computer`);

/** What is wrong: a name of the tests or the home folder in the release program, or a debug-only name missing from the debug program (the list is stale). */
export function releaseShellViolations(release, debug, names, home) {
  return [
    ...found(release, names).map((name) => `the release shell holds the debug-only ${name}`),
    ...found(release, TEST_APP_ONLY).map((name) => `the release shell holds ${name} of the test app`),
    ...homeFolder(release, "shell", home),
    ...names.filter((name) => !debug.includes(name)).map((name) => `the debug shell has no ${name}: update DEBUG_ONLY`),
  ];
}

/** The file of the machine's engine slot (crates/engine-slot, #319): only a test build may name it. */
export const SLOT = "bossylights-engine.slot";

/** Distinctive diagnostic emitted by the stepped test clock when it unwinds the real tick. */
const TICK_UNWIND = "injected tick failure at a test wake";
const TEST_CHILD = "BOSSYLIGHTS_PROCESS_TEST_CHILD";
/** The end-to-end tests' page, let into the API by a debug engine only (#368). */
const TEST_PAGE = "BOSSYLIGHTS_TEST_PAGE_PORT";
/** Virtual time: the flag that starts a debug engine in it, and its debug route. */
const CLOCK = "--clock";
const ADVANCE = "/test/advance";

/** Each test-only name and the home folder must stay out of the release engine, and each name must match its source. */
export function releaseEngineViolations(release, slotSource, wakeSource, childSource, serverSource, home) {
  return [
    ...found(release, [SLOT, TICK_UNWIND, TEST_CHILD, TEST_PAGE, CLOCK, ADVANCE]).map((name) => `the release engine holds the test-only ${name}`),
    ...homeFolder(release, "engine", home),
    ...(slotSource.includes(`"${SLOT}"`) ? [] : [`crates/engine-slot names no ${SLOT}: update SLOT`]),
    ...(wakeSource.includes(`"${TICK_UNWIND}"`) ? [] : [`the stepped clock names no ${TICK_UNWIND}: update TICK_UNWIND`]),
    ...(childSource.includes(`"${TEST_CHILD}"`) ? [] : [`the process test names no ${TEST_CHILD}: update TEST_CHILD`]),
    ...[TEST_PAGE, CLOCK, ADVANCE]
      .filter((name) => !serverSource.includes(`"${name}"`))
      .map((name) => `engine-server names no ${name}: update the name`),
  ];
}
