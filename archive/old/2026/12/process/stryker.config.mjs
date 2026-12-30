// @ts-check
// `npm run test:mutants:ui`: StrykerJS mutates the UI code and runs the browser tests for each mutant (https://stryker-mutator.io/docs/stryker-js/getting-started/).
// Playwright has no Stryker runner: the command runner runs the tests and reads their exit code (https://stryker-mutator.io/docs/stryker-js/configuration/).
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: "command",
  // `-x` stops at the first failed test, like the bail of the other Stryker runners.
  commandRunner: { command: "node scripts/e2e-run.mjs --project page --grep-invert @hardware -x --reporter dot" },
  coverageAnalysis: "off",
  // One mutant at a time: each run of the tests builds the engine first (`e2e/programs.ts`), and a build replaces the engine program
  // while a parallel run in the same sandbox starts it.
  concurrency: 1,
  // The first run of the tests also builds the engine and the shell in the sandbox.
  dryRunTimeoutMinutes: 30,
  mutate: ["ui/src/**/*.ts?(x)"],
  // The sandbox gets no copy of these large folders. It keeps `.music`: `e2e/workflows/song-add-folder.spec.ts` reads it.
  ignorePatterns: ["/target", "/harness/out", "/test-results"],
};
