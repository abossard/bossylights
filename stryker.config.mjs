// @ts-check
// StrykerJS for the pure UI layers (data, calc, controls in scripts/layers.mjs). scripts/mutants-ui.mjs gives the
// changed lines with --mutate. The tests are the node:test tables of ui/src (docs/testing.md, "Oracles, mutants and agents").
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  testRunner: "tap",
  tap: { testFiles: ["ui/src/*.test.mjs"] },
  reporters: ["json", "clear-text"],
  jsonReporter: { fileName: "target/mutants-local/ui/mutation.json" },
  tempDirName: "target/mutants-local/ui/stryker-tmp",
  // No incremental file: it can keep an old "Survived" after only a test changed. The run covers changed lines only.
  incremental: false,
  // Copy only what the UI tables need: ui/, package.json, scripts/, and crates/ (the catalog table reads engine sources).
  ignorePatterns: ["/*", "!/ui", "!/package.json", "!/scripts", "!/crates"],
  cleanTempDir: "always",
  thresholds: { high: 100, low: 100, break: null },
};
export default config;
