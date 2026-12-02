import assert from "node:assert/strict";
import { test } from "node:test";
import { bullets, ruleProblems, ruleRows, rulesTable, suiteOf } from "./rules.mjs";

const lines = (...text) => text.join("\n");
// [case, the text of AGENTS.md, the rules]
const bulletCases = [
  ["the bullets of the section Rules", lines("# AGENTS.md", "## Rules", "", "- One engine.", "- No GPL code.", "", "## Workflow", "- Push the branch."), ["One engine.", "No GPL code."]],
  ["a bullet in a section before", lines("## Commands", "- npm test", "## Rules", "- One engine."), ["One engine."]],
  ["the section is the last one", lines("## Rules", "- One engine."), ["One engine."]],
];
for (const [name, text, found] of bulletCases) {
  test(`bullets: ${name}`, () => assert.deepEqual(bullets(text), found));
}
// [case, the text of AGENTS.md, the error]
const refusedBulletCases = [
  ["no section Rules", lines("## Workflow", "- Push the branch."), /AGENTS\.md has no section "## Rules"/],
  ["a section Rules with no bullet", lines("## Rules", "", "## Workflow"), /AGENTS\.md: the section "## Rules" has no rule/],
  ["a bullet with a star", lines("## Rules", "- One engine.", "* No GPL code."), /AGENTS\.md: a rule is one line that starts with "- ": \* No GPL code\./],
  ["a numbered line", lines("## Rules", "1. One engine."), /a rule is one line that starts with "- ": 1\. One engine\./],
  ["a nested bullet", lines("## Rules", "- One engine.", "  - It outlives the window."), /a rule is one line that starts with "- ": {3}- It outlives the window\./],
  ["a bullet that goes on in the next line", lines("## Rules", "- One engine,", "  one API."), /a rule is one line that starts with "- ": {3}one API\./],
];
for (const [name, text, error] of refusedBulletCases) {
  test(`bullets: ${name} is refused`, () => assert.throws(() => bullets(text), error));
}

const HEAD = lines("| Rule | Check | Seen red with | Not covered |", "|---|---|---|---|");
// [case, the lines below the head of docs/agents/rules.md, the rows]
const rowCases = [
  [
    "a rule with one check",
    ["| One engine. | `scripts/check-layers.mjs` | a new edge | an outside crate |"],
    [{ rule: "One engine.", checks: ["scripts/check-layers.mjs"], seenRed: "a new edge", open: "an outside crate" }],
  ],
  [
    "two checks in one cell",
    ["| One engine. | `scripts/check-layers.mjs`, `e2e/shell.spec.ts` | a new edge | |"],
    [{ rule: "One engine.", checks: ["scripts/check-layers.mjs", "e2e/shell.spec.ts"], seenRed: "a new edge", open: "" }],
  ],
  ["no check", ["| No GPL code. | none | | no check reads copied code |"], [{ rule: "No GPL code.", checks: [], seenRed: "", open: "no check reads copied code" }]],
  ["a rule with code in backticks", ["| Code: `docs/coding.md`, read it. | none | | |"], [{ rule: "Code: `docs/coding.md`, read it.", checks: [], seenRed: "", open: "" }]],
  ["only the head", [], []],
];
for (const [name, below, found] of rowCases) {
  test(`rule rows: ${name}`, () => assert.deepEqual(ruleRows(lines("# Rules", "", HEAD, ...below)), found));
}
// [case, the line, the error]
const refusedRowCases = [
  ["an empty check cell", "| One engine. | | | |", /One engine\.: the cell "Check" names files in backticks, or says none/],
  ["other text in the check cell", "| One engine. | clippy, `Cargo.toml` | a lock | |", /the cell "Check" names files in backticks, or says none/],
  ["a path with a line", "| One engine. | `Cargo.toml:14` | a lock | |", /Cargo\.toml:14: a check is one file, with no line and no \*/],
  ["a path with a star", "| One engine. | `crates/rig/tests/*` | a lock | |", /crates\/rig\/tests\/\*: a check is one file, with no line and no \*/],
  ["three cells", "| One engine. | none | |", /a row has four cells: \| One engine\. \| none \| \|/],
  ["five cells", "| One engine. | none | | a \\| b | |", /a row has four cells/],
  ["a check with no plant", "| One engine. | `scripts/check-layers.mjs` | | |", /One engine\.: a row that names a check says the break that turned it red/],
];
for (const [name, line, error] of refusedRowCases) {
  test(`rule rows: ${name} is refused`, () => assert.throws(() => ruleRows(lines(HEAD, line)), error));
}

const SCRIPTS = {
  test: "npm run test:checks && npm run test:rust && npm run test:proof && npm run test:release-shell && npm run test:ui && npm run test:e2e && npm run test:catalog",
  "test:checks": "node --test scripts/*.test.mjs scripts/agents/*.test.mjs && node scripts/check-layers.mjs",
  "test:rust": "cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace",
  "test:proof": "node scripts/check-proof-count.mjs",
  "test:release-shell": "node scripts/check-release-shell.mjs",
  "test:ui": "tsc -p ui && oxlint --type-aware --deny-warnings -c ui/.oxlintrc.json ui/src && node --test ui/src/*.test.mjs",
  "test:e2e": "playwright install chromium && cargo run -q -p engine-slot -- sh -c 'playwright test && playwright test -c playwright.shell.config.ts'",
  "test:catalog": "playwright install chromium && playwright test -c ui/src/catalog",
  "test-reach": "node scripts/test-reach-run.mjs",
};
const without = (script, words) => ({ ...SCRIPTS, [script]: SCRIPTS[script].replace(words, "") });
// [path, scripts, the suite]
const suiteCases = [
  ["scripts/check-layers.mjs", SCRIPTS, "test:checks"],
  ["scripts/timing.test.mjs", SCRIPTS, "test:checks"],
  ["scripts/agents/crew-watch.test.mjs", SCRIPTS, "test:checks"],
  ["ui/src/controls.test.mjs", SCRIPTS, "test:ui"],
  ["ui/.oxlintrc.json", SCRIPTS, "test:ui"],
  ["scripts/check-release-shell.mjs", SCRIPTS, "test:release-shell"],
  ["crates/engine/tests/no_alloc.rs", SCRIPTS, "test:rust"],
  ["crates/engine-core/src/mix.rs", SCRIPTS, "test:rust"],
  ["crates/engine-core/tests/unit/engine.rs", SCRIPTS, "test:rust"],
  ["crates/engine/clippy.toml", SCRIPTS, "test:rust"],
  ["Cargo.toml", SCRIPTS, "test:rust"],
  ["e2e/shell.spec.ts", SCRIPTS, "test:e2e"],
  ["e2e/sub/deep.spec.ts", SCRIPTS, "test:e2e"],
  ["e2e/helpers.ts", SCRIPTS, undefined],
  ["scripts/timing-test.mjs", SCRIPTS, undefined],
  ["ui/src/catalog/catalog.spec.ts", SCRIPTS, "test:catalog"],
  ["scripts/layers.mjs", SCRIPTS, undefined],
  ["scripts/sub/deep.test.mjs", SCRIPTS, undefined],
  ["scripts/test-reach-run.mjs", SCRIPTS, undefined],
  [".github/workflows/mutants.yml", SCRIPTS, undefined],
  ["crates/engine/tests/no_alloc.rs", without("test:rust", " && cargo test --workspace"), undefined],
  ["crates/engine/clippy.toml", without("test:rust", "cargo clippy --workspace --all-targets -- -D warnings && "), undefined],
  ["e2e/shell.spec.ts", without("test:e2e", "playwright test && playwright test -c playwright.shell.config.ts"), undefined],
  ["ui/src/catalog/catalog.spec.ts", without("test:catalog", " -c ui/src/catalog"), undefined],
  ["scripts/check-layers.mjs", without("test", "npm run test:checks && "), undefined],
  ["crates/engine/tests/no_alloc.rs", without("test", "npm run test:rust && "), undefined],
];
for (const [path, scripts, suite] of suiteCases) {
  test(`suite: ${path} is in ${suite ?? "no suite"}${scripts === SCRIPTS ? "" : ", with a changed script"}`, () => assert.equal(suiteOf(path, scripts), suite));
}

const BULLETS = ["One engine.", "No GPL code."];
const FILES = ["scripts/check-layers.mjs", "scripts/layers.mjs", "e2e/shell.spec.ts"];
const row = (rule, checks = [], seenRed = "", open = "") => ({ rule, checks, seenRed, open });
// [case, rows, problems]
const problemCases = [
  ["each bullet has its row", [row("One engine.", ["scripts/check-layers.mjs"], "a new edge"), row("No GPL code.")], []],
  ["a bullet with no row", [row("One engine.")], ['AGENTS.md: the rule "No GPL code." has no row in docs/agents/rules.md']],
  ["a row that is no bullet", [row("One engine."), row("No GPL code."), row("No mocks.")], ['docs/agents/rules.md: "No mocks." is no rule of AGENTS.md']],
  [
    "a bullet whose tail changed",
    [row("One engine."), row("No GPL code")],
    ['AGENTS.md: the rule "No GPL code." has no row in docs/agents/rules.md', 'docs/agents/rules.md: "No GPL code" is no rule of AGENTS.md'],
  ],
  ["two rows for one bullet", [row("One engine."), row("One engine."), row("No GPL code.")], ['docs/agents/rules.md: the rule "One engine." has 2 rows']],
  ["a check that is not in git", [row("One engine.", ["scripts/check-gone.mjs"], "a break"), row("No GPL code.")], ['docs/agents/rules.md: "One engine." names scripts/check-gone.mjs, which is not in the repository']],
  ["a check that no suite runs", [row("One engine.", ["scripts/layers.mjs"], "a break"), row("No GPL code.")], ['docs/agents/rules.md: "One engine." names scripts/layers.mjs, which no suite of npm test runs']],
  ["a row with no check", [row("One engine."), row("No GPL code.")], []],
];
for (const [name, rows, found] of problemCases) {
  test(`rule problems: ${name}`, () => assert.deepEqual(ruleProblems(BULLETS, rows, FILES, SCRIPTS), found));
}
// [case, the rule, its name in a problem line]
const shortCases = [
  ["a rule of 7 words is named whole", "A press is in the next frame.", "A press is in the next frame."],
  ["a rule of 8 words is cut after 7", "A press is in the very next frame.", "A press is in the very next ..."],
  ["a long rule", "The output thread never blocks, locks or allocates, and runs real-time.", "The output thread never blocks, locks or ..."],
];
for (const [name, rule, short] of shortCases) {
  test(`rule problems: ${name}`, () => assert.deepEqual(ruleProblems([rule], [], FILES, SCRIPTS), [`AGENTS.md: the rule "${short}" has no row in docs/agents/rules.md`]));
}

// [case, rows, the lines of the table below its head]
const tableCases = [
  ["a check and its cells", [row("One engine.", ["scripts/check-layers.mjs"], "a new edge", "an outside crate"), row("No GPL code.")], ["| One engine. | `scripts/check-layers.mjs` | a new edge | an outside crate |", "| No GPL code. | no check | | |"]],
  ["two checks", [row("One engine.", ["scripts/check-layers.mjs", "e2e/shell.spec.ts"], "a new edge"), row("No GPL code.")], ["| One engine. | `scripts/check-layers.mjs`, `e2e/shell.spec.ts` | a new edge | |", "| No GPL code. | no check | | |"]],
  ["the order of AGENTS.md, not of the rows", [row("No GPL code."), row("One engine.")], ["| One engine. | no check | | |", "| No GPL code. | no check | | |"]],
];
for (const [name, rows, found] of tableCases) {
  test(`rules table: ${name}`, () => assert.deepEqual(rulesTable(BULLETS, rows).split("\n").slice(6), found));
}
// [case, rows, the first line]
const countCases = [
  ["one of two", [row("One engine.", ["scripts/check-layers.mjs"], "a new edge"), row("No GPL code.")], "2 rules: 1 with a check, 1 with no check."],
  ["none", [row("One engine."), row("No GPL code.")], "2 rules: 0 with a check, 2 with no check."],
];
for (const [name, rows, line] of countCases) {
  test(`rules table: the first line counts the rules: ${name}`, () => assert.equal(rulesTable(BULLETS, rows).split("\n")[0], line));
}
test("rules table: the lines above the table say what the script checks", () => {
  assert.deepEqual(rulesTable(BULLETS, [row("One engine."), row("No GPL code.")]).split("\n").slice(1, 6), [
    "",
    "A person writes each row. A script checks that the rule is in `AGENTS.md` letter for letter, that each check is a file in git, and that `npm test` runs its suite. It cannot check that the file runs in that suite, or that the check enforces its rule: the break in the column \"Seen red with\" is the evidence for both.",
    "",
    "| Rule of `AGENTS.md` | Check | Seen red with | Not covered |",
    "|---|---|---|---|",
  ]);
});
