import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appTests,
  copies,
  countProblems,
  data,
  firstLines,
  headOf,
  kindOf,
  LIGHT_MEANS,
  lightWords,
  levelOf,
  listedTests,
  namesThisRun,
  onPage,
  page,
  pictureProblems,
  pictures,
  picturesBefore,
  picturesTable,
  plantsLine,
  playwrightTests,
  problems,
  results,
  rows,
  rustTests,
  seenBefore,
  stateOf,
  table,
  tables,
  unreadConfigs,
} from "./proof.mjs";

// [case, tests end to end, tests of the control, kind]
const kindCases = [
  ["an engine test or an app test", 1, 0, "end to end"],
  ["end-to-end tests and tests of the control", 2, 3, "end to end"],
  ["only tests of the control", 0, 3, "control"],
  ["no test", 0, 0, "none"],
];
for (const [name, endToEnd, control, kind] of kindCases) {
  test(`kindOf: ${name}`, () => assert.equal(kindOf(endToEnd, control), kind));
}

// [case, text, count, head, more]
const headCases = [
  ["a text longer than the count", "a\nb\nc\n", 2, ["a", "b"], 1],
  ["a text shorter than the count", "a\n", 15, ["a"], 0],
  ["no line break at the end", "a\nb", 2, ["a", "b"], 0],
  ["an empty text", "", 2, [], 0],
];
for (const [name, text, count, head, more] of headCases) {
  test(`headOf: ${name}`, () => assert.deepEqual(headOf(text, count), { head, more }));
}

// [case, text, rows] (the shapes of docs/plan/requirements.md)
const rowCases = [
  ["a table row", "| r-first60 | A press on a pad changes the real lights at once | The app opens |", [{ id: "r-first60", text: "A press on a pad changes the real lights at once" }]],
  ["a bold line with a letter", "- **f-engine (Q)** DMX engine", [{ id: "f-engine", text: "DMX engine" }]],
  ["a bold line with two letters", "- **f-tempo (Q, F)** One tempo: tap, audio beat.", [{ id: "f-tempo", text: "One tempo: tap, audio beat." }]],
  ["a bold line with the letter of a new feature", "- **f-shell (N)** The app: one window and one engine.", [{ id: "f-shell", text: "The app: one window and one engine." }]],
  ["a bold line with no letter", "- **t-laser-id** Identify the laser and its inputs.", [{ id: "t-laser-id", text: "Identify the laser and its inputs." }]],
  ["the head of the table", "| ID | Requirement | Passes when |", []],
  ["a line with no id", "## Foundation", []],
  ["an id inside a sentence", "Later (map #88), see f-qxw for the import.", []],
  ["two rows", "- **f-looks (Q)** Looks\n- **f-fx (Q)** Effects across a group", [{ id: "f-looks", text: "Looks" }, { id: "f-fx", text: "Effects across a group" }]],
];
for (const [name, text, found] of rowCases) {
  test(`rows: ${name}`, () => assert.deepEqual(rows(text), found));
}
test("rows: an id twice is refused", () => {
  assert.throws(() => rows("- **f-looks (Q)** Looks\n- **f-looks (Q)** Looks again"), /f-looks is in the list twice/);
});

const RUST = "crates/engine-server/tests/scenarios/wire/pixels.rs";
const rust = (...lines) => lines.join("\n");
// [case, source, tests]
const rustCases = [
  ["a comment above #[test]", rust("// proves: f-ddp", "#[test]", "fn pixel_171_is_green() {"), [{ name: "pixel_171_is_green", rows: ["f-ddp"] }]],
  ["a comment above #[tokio::test(...)]", rust("// proves: f-panic", '#[tokio::test(flavor = "multi_thread")]', "async fn blackout() {"), [{ name: "blackout", rows: ["f-panic"] }]],
  ["another attribute between", rust("// proves: f-ddp", "#[test]", "#[allow(clippy::too_many_lines)]", "fn long() {"), [{ name: "long", rows: ["f-ddp"] }]],
  ["another attribute first", rust("// proves: f-ddp", "#[allow(clippy::too_many_lines)]", "#[test]", "fn long() {"), [{ name: "long", rows: ["f-ddp"] }]],
  ["two rows", rust("// proves: f-ddp, f-patch", "#[test]", "fn both() {"), [{ name: "both", rows: ["f-ddp", "f-patch"] }]],
  ["no comment", rust("", "#[test]", "fn bare() {"), [{ name: "bare", rows: [] }]],
  ["a comment two lines up is not counted", rust("// proves: f-ddp", "", "#[test]", "fn far() {"), [{ name: "far", rows: [] }]],
  ["another comment above", rust("// A strip of 300 pixels.", "#[test]", "fn told() {"), [{ name: "told", rows: [] }]],
  ["a doc comment between", rust("// proves: f-ddp", "/// A strip of 300 pixels.", "#[test]", "fn told() {"), [{ name: "told", rows: [] }]],
  ["a function with no test attribute", rust("// proves: f-ddp", "fn helper() {"), []],
  ["two tests", rust("// proves: f-ddp", "#[test]", "fn one() {", "}", "", "// proves: f-patch", "#[test]", "fn two() {"), [{ name: "one", rows: ["f-ddp"] }, { name: "two", rows: ["f-patch"] }]],
];
for (const [name, source, found] of rustCases) {
  test(`rust tests: ${name}`, () => {
    assert.deepEqual(rustTests(RUST, source), found.map((t) => ({ file: RUST, level: "engine", ...t })));
  });
}

const spec = (title, tags, file = "live-press.spec.ts") => ({ title, tags, file });
// [case, the JSON of `playwright test --list --reporter=json`, tests]
const playwrightCases = [
  ["one tag", { suites: [{ specs: [spec("Blackout", ["f-panic"])] }] }, [{ name: "Blackout", rows: ["f-panic"] }]],
  ["two tags", { suites: [{ specs: [spec("Blackout", ["f-panic", "r-visible"])] }] }, [{ name: "Blackout", rows: ["f-panic", "r-visible"] }]],
  ["no tag", { suites: [{ specs: [spec("Blackout", [])] }] }, [{ name: "Blackout", rows: [] }]],
  ["a tag with its @", { suites: [{ specs: [spec("Blackout", ["@f-panic"])] }] }, [{ name: "Blackout", rows: ["f-panic"] }]],
  ["a describe inside a file", { suites: [{ specs: [], suites: [{ specs: [spec("inner", ["f-ddp"])] }] }] }, [{ name: "inner", rows: ["f-ddp"] }]],
  ["a loop at one call: a test for each title", { suites: [{ specs: [spec("shows connected", ["r-visible"]), spec("shows disconnected", ["r-visible"])] }] }, [{ name: "shows connected", rows: ["r-visible"] }, { name: "shows disconnected", rows: ["r-visible"] }]],
  ["no suites", {}, []],
];
for (const [name, json, found] of playwrightCases) {
  test(`playwright tests: ${name}`, () => {
    assert.deepEqual(playwrightTests(json, "e2e", "playwright.config.ts", "app"), found.map((t) => ({ file: "e2e/live-press.spec.ts", level: "app", ...t })));
  });
}
for (const level of ["app", "catalog"]) {
  test(`playwright tests: the level ${level}`, () => {
    assert.deepEqual(playwrightTests({ suites: [{ specs: [spec("Blackout", ["f-panic"])] }] }, "e2e", "a.config.ts", level).map((found) => found.level), [level]);
  });
}
test("playwright tests: a list with errors is refused", () => {
  assert.throws(() => playwrightTests({ suites: [], errors: [{ message: "Error: No tests found" }] }, "e2e", "playwright.shell.config.ts", "app"), /playwright\.shell\.config\.ts: Error: No tests found/);
});

// [config, level]
const levelCases = [
  ["playwright.config.ts", "app"],
  ["playwright.shell.config.ts", "app"],
  ["ui/src/catalog/playwright.config.ts", "catalog"],
];
for (const [config, level] of levelCases) {
  test(`level: ${config} is ${level}`, () => assert.equal(levelOf(config), level));
}
// [case, the Playwright configs in the repository, problems]
const unreadCases = [
  ["each config is read", levelCases.map(([config]) => config), []],
  ["a config that the table does not read", ["playwright.config.ts", "e2e/slow/playwright.config.ts"], ["e2e/slow/playwright.config.ts: the proof table does not read this Playwright config"]],
  ["a config of a spike is no suite of npm test", ["spikes/surface-scale/playwright.config.ts"], []],
  ["no config", [], []],
];
for (const [name, files, found] of unreadCases) {
  test(`configs: ${name}`, () => assert.deepEqual(unreadConfigs(files), found));
}

const NR = "not run under the plants yet";
const LIST = [{ id: "f-panic", text: "Blackout" }, { id: "f-ddp", text: "DDP pixel output" }];
const t = (name, rowsOf, level = "engine") => ({ file: "a.rs", name, level, rows: rowsOf });
// The real light of the rows of LIST with no trial of the owner.
const NEVERS = { "f-panic": { state: "never" }, "f-ddp": { state: "never" } };
const from = (tests, source = "scenarios") => ({ source, tests });
// [case, sources, problems]
const problemCases = [
  ["each test names a row of the list", [from([t("one", ["f-panic"])])], []],
  ["a test with no row", [from([t("one", [])])], ["a.rs: one names no row of docs/plan/requirements.md"]],
  ["a row that is not in the list", [from([t("one", ["f-nothing"])])], ["a.rs: one names f-nothing, which is no row of docs/plan/requirements.md"]],
  ["one row of two is not in the list", [from([t("one", ["f-panic", "f-x"])])], ["a.rs: one names f-x, which is no row of docs/plan/requirements.md"]],
  ["one source with no test beside one with tests", [from([t("one", ["f-panic"])]), from([], "playwright.shell.config.ts")], ["playwright.shell.config.ts: no test found"]],
  ["the catalog config with no test", [from([t("one", ["f-panic"])]), from([], "ui/src/catalog/playwright.config.ts")], ["ui/src/catalog/playwright.config.ts: no test found"]],
  ["a catalog test with no row", [from([t("one", [], "catalog")], "ui/src/catalog/playwright.config.ts")], ["a.rs: one names no row of docs/plan/requirements.md"]],
  ["no source", [], []],
];
for (const [name, sources, found] of problemCases) {
  test(`problems: ${name}`, () => assert.deepEqual(problems(LIST, sources), found));
}

// [case, tests, the lines of the table after its head]
const tableCases = [
  ["no test: each level grey", [], ["| f-panic | Blackout | no test | no test | no test | never |", "| f-ddp | DDP pixel output | no test | no test | no test | never |"]],
  [
    "an engine test and two app tests",
    [t("on_the_wire", ["f-panic"]), t("tap", ["f-panic"], "app"), t("hold", ["f-panic"], "app")],
    ["| f-panic | Blackout | 1 test, 0 proven: on_the_wire (not run under the plants yet) | 2 tests, 0 proven: tap (not run under the plants yet); hold (not run under the plants yet) | no test | never |", "| f-ddp | DDP pixel output | no test | no test | no test | never |"],
  ],
  ["a test with two rows is in both", [t("both", ["f-panic", "f-ddp"])], ["| f-panic | Blackout | 1 test, 0 proven: both (not run under the plants yet) | no test | no test | never |", "| f-ddp | DDP pixel output | 1 test, 0 proven: both (not run under the plants yet) | no test | no test | never |"]],
  ["a bar in a name does not break the table", [t("a | b", ["f-ddp"])], ["| f-panic | Blackout | no test | no test | no test | never |", "| f-ddp | DDP pixel output | 1 test, 0 proven: a \\| b (not run under the plants yet) | no test | no test | never |"]],
  ["one catalog test: a count, no name", [t("the pad alone", ["f-ddp"], "catalog")], ["| f-panic | Blackout | no test | no test | no test | never |", "| f-ddp | DDP pixel output | no test | no test | 1 test, not proven | never |"]],
  [
    "three catalog tests: a count, no name",
    [t("off: pad", ["f-ddp"], "catalog"), t("off: fader", ["f-ddp"], "catalog"), t("off: Blackout", ["f-ddp"], "catalog")],
    ["| f-panic | Blackout | no test | no test | no test | never |", "| f-ddp | DDP pixel output | no test | no test | 3 tests, not proven | never |"],
  ],
  [
    "an engine test and a catalog test: each in its column",
    [t("on_the_wire", ["f-panic"]), t("the control alone", ["f-panic"], "catalog")],
    ["| f-panic | Blackout | 1 test, 0 proven: on_the_wire (not run under the plants yet) | no test | 1 test, not proven | never |", "| f-ddp | DDP pixel output | no test | no test | no test | never |"],
  ],
];
for (const [name, tests, lines] of tableCases) {
  test(`table: ${name}`, () => assert.deepEqual(table(LIST, tests, null, NEVERS).split("\n").slice(6), lines));
}

// What a plant run saw: `one` went red under a plant, `two` passed under each plant, `three` changed after the run.
const PLANT_RUN = {
  sha: "abcdef0123456789abcdef0123456789abcdef01",
  url: "https://github.com/o/r/actions/runs/9",
  plants: ["ddp", "dmx-usb-pro"],
  tests: [
    { file: "a.rs", name: "one", hash: "h1", plants: ["ddp"] },
    { file: "a.rs", name: "two", hash: "h2", plants: [] },
    { file: "a.rs", name: "three", hash: "old", plants: ["ddp"] },
    { file: "b.rs", name: "four", hash: "h4", plants: ["ddp"] },
  ],
};
const NOT_READABLE = { problem: "`seen-red.json` of the branch is not readable: no test is proven." };
const h = (name, hash, rowsOf = ["f-panic"], level = "engine") => ({ ...t(name, rowsOf, level), hash });

// [case, the text of the file, result]
const seenBeforeCases = [
  ["the file of a plant run", JSON.stringify(PLANT_RUN), PLANT_RUN],
  ["no file", null, null],
  ["no JSON", "{", NOT_READABLE],
  ["no list of tests", '{ "sha": "abc", "url": "" }', NOT_READABLE],
  ["no link", '{ "sha": "abc", "tests": [] }', NOT_READABLE],
  ["a test with no list of plants", '{ "sha": "abc", "url": "", "tests": [{ "file": "a.rs", "name": "one", "hash": "h1" }] }', NOT_READABLE],
  ["a test with no hash", '{ "sha": "abc", "url": "", "tests": [{ "file": "a.rs", "name": "one", "plants": [] }] }', NOT_READABLE],
  ["a test that is null", '{ "sha": "abc", "url": "", "tests": [null] }', NOT_READABLE],
  ["no commit", '{ "url": "", "tests": [] }', NOT_READABLE],
  ["the word null", "null", NOT_READABLE],
];
for (const [name, text, found] of seenBeforeCases) {
  test(`seenBefore: ${name}`, () => assert.deepEqual(seenBefore(text), found));
}

// [case, test, what the plant run saw, state]
const stateCases = [
  ["the run holds the test with the hash of today, red under a plant", h("one", "h1"), PLANT_RUN, "proven"],
  ["the run holds the test with the hash of today, red under no plant", h("two", "h2"), PLANT_RUN, "not red"],
  ["the run holds the test with another hash: the test changed", h("three", "h3"), PLANT_RUN, "not run"],
  ["the run does not hold the test", h("five", "h5"), PLANT_RUN, "not run"],
  ["the run holds a test of this name in another file", h("four", "h4"), PLANT_RUN, "not run"],
  ["no plant run", h("one", "h1"), null, "not run"],
  ["a file that is not readable", h("one", "h1"), NOT_READABLE, "not run"],
  ["a test with no hash", t("one", ["f-panic"]), PLANT_RUN, "not run"],
];
for (const [name, one, seen, state] of stateCases) {
  test(`stateOf: ${name}`, () => assert.equal(stateOf(one, seen), state));
}

// [case, tests, the cell of the engine, the cell of the app]
const cellCases = [
  ["one proven, one that no plant turned red", [h("one", "h1"), h("two", "h2")], "2 tests, 1 proven: one (seen red at abcdef01); two (no plant turned it red)", "no test"],
  ["a changed test and a new test", [h("three", "h3"), h("five", "h5")], `2 tests, 0 proven: three (${NR}); five (${NR})`, "no test"],
  ["each level has its own count", [h("one", "h1"), h("two", "h2", ["f-panic"], "app")], "1 test, 1 proven: one (seen red at abcdef01)", "1 test, 0 proven: two (no plant turned it red)"],
];
for (const [name, tests, engine, appCell] of cellCases) {
  test(`table, after a plant run: ${name}`, () =>
    assert.equal(table(LIST, tests, PLANT_RUN, NEVERS).split("\n")[6], `| f-panic | Blackout | ${engine} | ${appCell} | no test | never |`));
}
test("table: the head has a column for each level and for the real light", () => {
  assert.deepEqual(table(LIST, [], null, NEVERS).split("\n").slice(4, 6), [
    "| Row | What the owner gets | Engine: a command to bytes | App: a press in the window | Controls: a control alone, no engine | Real light: the owner tried it |",
    "|---|---|---|---|---|---|",
  ]);
});
const TRIAL = { date: "2026-12-03", sha: "a".repeat(40), words: "Blackout works on both bars" };
const TRIED = { state: "tried", ...TRIAL };
const STALE = { state: "stale", ...TRIAL };
const TRIED_CELL = "tried on 2026-12-03 at aaaaaaaa: `Blackout works on both bars`";
const STALE_CELL = "stale: tried on 2026-12-03 at aaaaaaaa. The test files of this row are not the same as at that commit: try it again";
const NO_TEST_CELL = "stale: tried on 2026-12-03 at aaaaaaaa. The row has no end-to-end test now: it needs one before a new trial";
// The cells of the cases with signs are from GitHub (`gh api markdown`, a table with the cell, 3 Dec): it showed
// the words of each case letter for letter, as code.
const SAID = "tried on 2026-12-03 at aaaaaaaa: ";
// [case, the light, the cell]
const wordCases = [
  ["never", { state: "never" }, "never"],
  ["tried: the words as code", TRIED, `${SAID}\`Blackout works on both bars\``],
  ["stale", STALE, STALE_CELL],
  ["a trial of a row with no end-to-end test today", { ...STALE, state: "no test" }, NO_TEST_CELL],
  ["each bar in the words has a backslash: the table holds", { ...TRIED, words: "a | b | c" }, `${SAID}\`a \\| b \\| c\``],
  ["signs of Markdown and of HTML stay letters", { ...TRIED, words: "*a* _b_ [d](e) ~f~ <b>g</b> & \\ h" }, `${SAID}\`*a* _b_ [d](e) ~f~ <b>g</b> & \\ h\``],
  ["a web address and the name of an emoji stay letters", { ...TRIED, words: "see https://example.com/a_b :smile:" }, `${SAID}\`see https://example.com/a_b :smile:\``],
  ["a backtick in the words: a longer fence", { ...TRIED, words: "the `pad` works" }, `${SAID}\`\`the \`pad\` works\`\``],
  ["two backticks in a row: a fence of three", { ...TRIED, words: "a `` b" }, `${SAID}\`\`\`a \`\` b\`\`\``],
  ["a backtick at the end: a space on each side", { ...TRIED, words: "it is `on`" }, `${SAID}\`\` it is \`on\` \`\``],
  ["a space at the start: a space on each side", { ...TRIED, words: " it works" }, `${SAID}\`  it works \``],
];
for (const [name, light, cell] of wordCases) {
  test(`lightWords: ${name}`, () => assert.equal(lightWords(light), cell));
}
// [case, the real light of the two rows, the last cell of each row, the end of the first line]
const lightCases = [
  ["no row tried", NEVERS, ["never", "never"], "Real light: 0 rows tried, 0 trials are stale."],
  ["one row tried, one trial stale", { "f-panic": TRIED, "f-ddp": STALE }, [TRIED_CELL, STALE_CELL], "Real light: 1 row tried, 1 trial is stale."],
  ["two rows tried", { "f-panic": TRIED, "f-ddp": TRIED }, [TRIED_CELL, TRIED_CELL], "Real light: 2 rows tried, 0 trials are stale."],
  ["two trials stale", { "f-panic": STALE, "f-ddp": STALE }, [STALE_CELL, STALE_CELL], "Real light: 0 rows tried, 2 trials are stale."],
  ["a trial of a row with no end-to-end test today counts as stale", { "f-panic": TRIED, "f-ddp": { ...STALE, state: "no test" } }, [TRIED_CELL, NO_TEST_CELL], "Real light: 1 row tried, 1 trial is stale."],
];
for (const [name, light, cells, end] of lightCases) {
  test(`table, the real light: ${name}`, () => {
    const lines = table(LIST, [t("one", ["f-panic"])], null, light).split("\n");
    assert.deepEqual(lines.slice(6).map((line) => line.split(" | ").at(-1)), cells.map((cell) => `${cell} |`));
    assert.ok(lines[0].endsWith(` 0 rows have a proven test. ${end}`));
  });
}
test("table: the line about the real light is before the head", () => {
  assert.deepEqual(table(LIST, [], null, NEVERS).split("\n").slice(1, 4), ["", LIGHT_MEANS, ""]);
});
test("table: a row with no state of the real light is refused", () => {
  assert.throws(() => table(LIST, [], null, { "f-panic": TRIED }), /f-ddp: the caller gave no state of the real light/);
});
test("data: a row with no state of the real light is refused", () => {
  assert.throws(() => data(LIST, [], [], [], RUN, null, null, { "f-panic": TRIED }), /f-ddp: the caller gave no state of the real light/);
});
test("data: the state of the real light, and the trial of a row that has one", () => {
  const found = data([...LIST, { id: "f-cli", text: "Checks as commands" }, { id: "f-fx", text: "Effects" }], [], [], [], RUN, null, null, { "f-panic": TRIED, "f-ddp": STALE, "f-cli": { state: "never" }, "f-fx": { ...STALE, state: "no test" } });
  assert.deepEqual(found.rows.map((row) => [row.light, row.tried]), [["tried", TRIAL], ["stale", TRIAL], ["never", null], ["no test", TRIAL]]);
});
// [case, tests, the first line]
const countCases = [
  ["one row with an engine test", [t("one", ["f-panic"])], "2 rows: 1 with an end-to-end test, 0 with only a test of the control, 1 with no test."],
  ["a row with only an app test is end to end", [t("one", ["f-panic"]), t("tap", ["f-ddp"], "app")], "2 rows: 2 with an end-to-end test, 0 with only a test of the control, 0 with no test."],
  ["a row with only a catalog test is not end to end", [t("one", ["f-panic"]), t("alone", ["f-ddp"], "catalog")], "2 rows: 1 with an end-to-end test, 1 with only a test of the control, 0 with no test."],
  ["a row with an app test and a catalog test counts one time", [t("tap", ["f-ddp"], "app"), t("alone", ["f-ddp"], "catalog")], "2 rows: 1 with an end-to-end test, 0 with only a test of the control, 1 with no test."],
];
for (const [name, tests, line] of countCases) {
  test(`table: the first line counts the rows: ${name}`, () => assert.equal(table(LIST, tests, null, NEVERS).split("\n")[0], `${line} 0 rows have a proven test. Real light: 0 rows tried, 0 trials are stale.`));
}
// [case, tests, the end of the first line]
const provenCountCases = [
  ["one row with a proven test", [h("one", "h1"), h("two", "h2", ["f-ddp"])], "1 row has a proven test."],
  ["a proven test that names two rows", [h("one", "h1", ["f-panic", "f-ddp"])], "2 rows have a proven test."],
  ["a proven app test", [h("one", "h1", ["f-ddp"], "app")], "1 row has a proven test."],
  ["two proven tests in one row", [h("one", "h1"), { ...h("four", "h4"), file: "b.rs" }], "1 row has a proven test."],
  ["no proven test", [h("two", "h2"), h("three", "h3")], "0 rows have a proven test."],
];
for (const [name, tests, end] of provenCountCases) {
  test(`table: the first line counts the rows with a proven test: ${name}`, () => assert.ok(table(LIST, tests, PLANT_RUN, NEVERS).split("\n")[0].includes(` with no test. ${end} Real light: `)));
}

// [case, the text of `cargo test --test scenarios -- --list`, names]
const listedCases = [
  ["a test line", "pixels::pixel_171_is_green: test", ["pixels::pixel_171_is_green"]],
  ["the count line and the empty line", "pixels::one: test\n\n1 test, 0 benchmarks", ["pixels::one"]],
  ["a benchmark line", "pixels::fast: benchmark", []],
  ["no text", "", []],
];
for (const [name, text, found] of listedCases) {
  test(`listed tests: ${name}`, () => assert.deepEqual(listedTests(text), found));
}

const SCAN = "crates/engine-server/tests/scenarios";
// [case, the names that the scan finds, the names that cargo lists, problems]
const countCompareCases = [
  ["equal", ["one", "two"], ["pixels::one", "streams::two"], []],
  ["equal in another order", ["two", "one"], ["pixels::one", "streams::two"], []],
  ["one more in the list", ["one"], ["pixels::one", "streams::made_by_a_macro"], [`${SCAN}: the scan finds 1 test, cargo lists 2. Not found by the scan: made_by_a_macro.`]],
  ["one more in the scan", ["one", "in_a_file_with_no_mod_line"], ["pixels::one"], [`${SCAN}: the scan finds 2 tests, cargo lists 1. Not listed by cargo: in_a_file_with_no_mod_line.`]],
  ["equal counts, other names", ["one", "old"], ["pixels::one", "pixels::new"], [`${SCAN}: the scan finds 2 tests, cargo lists 2. Not found by the scan: new. Not listed by cargo: old.`]],
  ["one name in two files, both listed", ["one", "one"], ["pixels::one", "streams::one"], []],
  ["one name in two files, one listed", ["one", "one"], ["pixels::one"], [`${SCAN}: the scan finds 2 tests, cargo lists 1. Not listed by cargo: one.`]],
  ["cargo lists no test", ["one"], [], [`${SCAN}: the scan finds 1 test, cargo lists 0. Not listed by cargo: one.`]],
  ["two names in one part", ["one"], ["pixels::one", "pixels::made", "streams::other"], [`${SCAN}: the scan finds 1 test, cargo lists 3. Not found by the scan: made, other.`]],
  ["a test attribute with no function below it (in a macro) is named by its file", [undefined], ["pixels::made"], [`${SCAN}: the scan finds 1 test, cargo lists 1. Not found by the scan: made. Not listed by cargo: a test with no function name in a.rs.`]],
];
for (const [name, scanned, listed, found] of countCompareCases) {
  test(`count: ${name}`, () => assert.deepEqual(countProblems(SCAN, scanned.map((n) => t(n, ["f-ddp"])), listed), found));
}

const RUN = { of: "`main`", sha: "60f02244aaaabbbbccccddddeeeeffff00001111", result: "success", url: "https://github.com/o/r/actions/runs/7" };
const NONE = { engine: [], app: [] };
const RULE = { rule: "One engine.", checks: ["scripts/check-layers.mjs"], seenRed: "a new edge", open: "" };
const SPEC = "e2e/live-press.spec.ts";
const app = (name, rowsOf) => ({ file: SPEC, name, level: "app", rows: rowsOf });
const seen = (name, status, files = [], more = {}) => ({ file: SPEC, name, status, pictures: files, evidence: [], why: "", ...more });
// A test of a page that part 2c wrote: it has no text and no reason.
const older = (name, status, files = []) => ({ file: SPEC, name, status, pictures: files });
// The pictures of a run that passed: one page, two pages, a test of the app window.
const SEEN = [seen("tap", "passed", ["tap/test-finished-1.png"]), seen("hold", "passed", ["hold/test-finished-1.png", "hold/test-finished-2.png"]), seen("window", "passed")];
const SAVED = { of: RUN.of, sha: RUN.sha, url: RUN.url, artifact: "proof-screenshots", tests: SEEN };
// [case, tests, rules, the rows of the rules table, the data without the run]
const dataCases = [
  [
    "a row with a test at each level",
    [t("on_the_wire", ["f-panic"]), t("tap", ["f-panic"], "app"), t("hold", ["f-panic"], "app"), t("a", ["f-panic"], "catalog"), t("b", ["f-panic"], "catalog"), t("c", ["f-panic"], "catalog")],
    [],
    [],
    null,
    { rows: [{ id: "f-panic", text: "Blackout", engine: ["on_the_wire"], app: ["tap", "hold"], proven: NONE, notRed: NONE, pictures: [], evidence: [], catalog: 3, light: "never", tried: null }, { id: "f-ddp", text: "DDP pixel output", engine: [], app: [], proven: NONE, notRed: NONE, pictures: [], evidence: [], catalog: 0, light: "never", tried: null }], rules: [], pictures: null },
  ],
  [
    "the rules, in the order of AGENTS.md",
    [],
    ["No GPL code.", "One engine."],
    [RULE, { rule: "No GPL code.", checks: [], seenRed: "", open: "copied code" }],
    null,
    {
      rows: [{ id: "f-panic", text: "Blackout", engine: [], app: [], proven: NONE, notRed: NONE, pictures: [], evidence: [], catalog: 0, light: "never", tried: null }, { id: "f-ddp", text: "DDP pixel output", engine: [], app: [], proven: NONE, notRed: NONE, pictures: [], evidence: [], catalog: 0, light: "never", tried: null }],
      rules: [{ rule: "No GPL code.", checks: [], seenRed: "", open: "copied code" }, RULE],
      pictures: null,
    },
  ],
  [
    "pictures: each row has the files of the app tests that name it",
    [app("tap", ["f-panic"]), app("hold", ["f-panic", "f-ddp"]), app("window", ["f-ddp"]), { ...app("tap", ["f-ddp"]), file: "e2e/other.spec.ts" }],
    [],
    [],
    SAVED,
    {
      rows: [
        { id: "f-panic", text: "Blackout", engine: [], app: ["tap", "hold"], proven: NONE, notRed: NONE, pictures: ["tap/test-finished-1.png", "hold/test-finished-1.png", "hold/test-finished-2.png"], evidence: [], catalog: 0, light: "never", tried: null },
        { id: "f-ddp", text: "DDP pixel output", engine: [], app: ["hold", "window", "tap"], proven: NONE, notRed: NONE, pictures: ["hold/test-finished-1.png", "hold/test-finished-2.png"], evidence: [], catalog: 0, light: "never", tried: null },
      ],
      rules: [],
      pictures: SAVED,
    },
  ],
  [
    "texts: each row has the texts of the app tests that name it",
    [app("tap", ["f-panic"]), app("hold", ["f-panic", "f-ddp"])],
    [],
    [],
    { ...SAVED, tests: [seen("tap", "passed", [], { evidence: ["evidence/tap.txt", "evidence/tap-2.txt"] }), seen("hold", "passed", ["hold/test-finished-1.png"], { evidence: ["evidence/hold.txt"] })] },
    {
      rows: [
        { id: "f-panic", text: "Blackout", engine: [], app: ["tap", "hold"], proven: NONE, notRed: NONE, pictures: ["hold/test-finished-1.png"], evidence: ["evidence/tap.txt", "evidence/tap-2.txt", "evidence/hold.txt"], catalog: 0, light: "never", tried: null },
        { id: "f-ddp", text: "DDP pixel output", engine: [], app: ["hold"], proven: NONE, notRed: NONE, pictures: ["hold/test-finished-1.png"], evidence: ["evidence/hold.txt"], catalog: 0, light: "never", tried: null },
      ],
      rules: [],
      pictures: { ...SAVED, tests: [seen("tap", "passed", [], { evidence: ["evidence/tap.txt", "evidence/tap-2.txt"] }), seen("hold", "passed", ["hold/test-finished-1.png"], { evidence: ["evidence/hold.txt"] })] },
    },
  ],
  [
    "the tests of an older page have no texts: no row has one",
    [app("tap", ["f-panic"])],
    [],
    [],
    { ...SAVED, tests: [older("tap", "passed", ["tap/test-finished-1.png"])] },
    {
      rows: [
        { id: "f-panic", text: "Blackout", engine: [], app: ["tap"], proven: NONE, notRed: NONE, pictures: ["tap/test-finished-1.png"], evidence: [], catalog: 0, light: "never", tried: null },
        { id: "f-ddp", text: "DDP pixel output", engine: [], app: [], proven: NONE, notRed: NONE, pictures: [], evidence: [], catalog: 0, light: "never", tried: null },
      ],
      rules: [],
      pictures: { ...SAVED, tests: [older("tap", "passed", ["tap/test-finished-1.png"])] },
    },
  ],
];
for (const [name, tests, rules, ruleRows, saved, found] of dataCases) {
  test(`data: ${name}`, () => assert.deepEqual(data(LIST, tests, rules, ruleRows, RUN, saved, null, NEVERS), { ...RUN, plants: null, ...found }));
}
// [case, what the plant run saw, plants, proven of the first row, notRed of the first row]
const dataPlantCases = [
  ["a plant run: its commit and its link, and the names in each state", PLANT_RUN, { sha: PLANT_RUN.sha, url: PLANT_RUN.url }, { engine: ["one"], app: [] }, { engine: [], app: ["two"] }],
  ["no plant run", null, null, NONE, NONE],
  ["a file that is not readable", NOT_READABLE, null, NONE, NONE],
];
for (const [name, seen, plants, proven, notRed] of dataPlantCases) {
  test(`data, the plants: ${name}`, () => {
    const found = data(LIST, [h("one", "h1"), h("two", "h2", ["f-panic"], "app"), h("three", "h3")], [], [], RUN, null, seen, NEVERS);
    assert.deepEqual([found.plants, found.rows[0].proven, found.rows[0].notRed, found.rows[0].engine, found.rows[0].app], [plants, proven, notRed, ["one", "three"], ["two"]]);
  });
}

test("tables: the rules table is below the proof table, under its heading", () => {
  assert.equal(tables("PROOF", "RULES"), "PROOF\n\n## Rules of `AGENTS.md`\n\nRULES");
});
const run = (result) => ({ ...RUN, result });
// [case, the run, the lines of the page above the first table]
const pageCases = [
  ["a green run", RUN, ["# Bossylights: what works, with proof", "", "`main` at `60f02244`. Each test in the proof table passed in [this run](https://github.com/o/r/actions/runs/7).", "", "PLANTS", "", "## Proof table", ""]],
  [
    "a red run",
    run("failure"),
    ["# Bossylights: what works, with proof", "", "`main` at `60f02244`. **`npm test` did not pass in [this run](https://github.com/o/r/actions/runs/7): failure.** The table shows which tests name a row, not that they pass.", "", "PLANTS", "", "## Proof table", ""],
  ],
  [
    "a cancelled run",
    run("cancelled"),
    ["# Bossylights: what works, with proof", "", "`main` at `60f02244`. **`npm test` did not pass in [this run](https://github.com/o/r/actions/runs/7): cancelled.** The table shows which tests name a row, not that they pass.", "", "PLANTS", "", "## Proof table", ""],
  ],
  [
    "a skipped run",
    run("skipped"),
    ["# Bossylights: what works, with proof", "", "`main` at `60f02244`. **`npm test` did not pass in [this run](https://github.com/o/r/actions/runs/7): skipped.** The table shows which tests name a row, not that they pass.", "", "PLANTS", "", "## Proof table", ""],
  ],
  [
    "a run of a pull request: its commit is not on main",
    { ...RUN, of: "The merge commit of pull request #12" },
    ["# Bossylights: what works, with proof", "", "The merge commit of pull request #12 at `60f02244`. Each test in the proof table passed in [this run](https://github.com/o/r/actions/runs/7).", "", "PLANTS", "", "## Proof table", ""],
  ],
  ["no run: a local tree", { of: "", sha: "", result: "", url: "" }, ["# Bossylights: what works, with proof", "", "A local tree: no run of CI made this page.", "", "PLANTS", "", "## Proof table", ""]],
];
for (const [name, ran, head] of pageCases) {
  test(`page: ${name}`, () => assert.deepEqual(page("PROOF", "RULES", ran, "PICTURES", "PLANTS").split("\n").slice(0, 8), head));
}
test("page: the two tables are below the head, as npm run proof prints them, then the pictures", () => {
  assert.equal(page("PROOF", "RULES", RUN, "PICTURES", "PLANTS").split("\n").slice(8).join("\n"), `${tables("PROOF", "RULES")}\n\n## Pictures of the app tests\n\nPICTURES\n`);
});

const MEANS =
  "A proven test passed first, and then failed when an adapter sent wrong bytes on purpose. So the test reads the bytes on the wire. It does not show that each claim of its row is checked in bytes.";
// [case, what the plant run saw, tests, line]
const plantsLineCases = [
  ["a plant run", PLANT_RUN, [h("one", "h1"), h("two", "h2"), h("three", "h3")], `1 test of this page is proven, by [the plant run](https://github.com/o/r/actions/runs/9) at \`abcdef01\`. ${MEANS}`],
  ["a plant run on a desk: no link", { ...PLANT_RUN, url: "" }, [h("one", "h1"), { ...h("four", "h4"), file: "b.rs" }], `2 tests of this page are proven, by the plant run at \`abcdef01\`. ${MEANS}`],
  ["a link that is no https address gets no link", { ...PLANT_RUN, url: "javascript:alert(1)" }, [h("one", "h1")], `1 test of this page is proven, by the plant run at \`abcdef01\`. ${MEANS}`],
  ["no plant run", null, [h("one", "h1")], "No plant run yet: no test is proven."],
  ["a file that is not readable", NOT_READABLE, [h("one", "h1")], "`seen-red.json` of the branch is not readable: no test is proven."],
];
for (const [name, seen, tests, line] of plantsLineCases) {
  test(`plantsLine: ${name}`, () => assert.equal(plantsLine(seen, tests), line));
}

const OUT = "/home/runner/work/bossylights/bossylights/test-results";
const shot = (path) => ({ name: "screenshot", contentType: "image/png", path });
const ended = (status, ...attachments) => ({ status, attachments });
const text = (path) => ({ name: "evidence", contentType: "text/plain", path });
const ran = (title, ...ends) => ({ title, file: "live-press.spec.ts", tests: [{ annotations: [], results: ends }] });
const noted = (title, annotations, ...ends) => ({ title, file: "live-press.spec.ts", tests: [{ annotations, results: ends }] });
// [case, the JSON of the results file, tests]
const resultCases = [
  ["a test that passed, with one picture", { suites: [{ specs: [ran("tap", ended("passed", shot(`${OUT}/live-press-tap/test-finished-1.png`)))] }] }, [seen("tap", "passed", ["live-press-tap/test-finished-1.png"])]],
  [
    "two pages: two pictures, in the order of the file",
    { suites: [{ specs: [ran("hold", ended("passed", shot(`${OUT}/live-press-hold/test-finished-1.png`), shot(`${OUT}/live-press-hold/test-finished-2.png`)))] }] },
    [seen("hold", "passed", ["live-press-hold/test-finished-1.png", "live-press-hold/test-finished-2.png"])],
  ],
  ["no attachment: the test has no page", { suites: [{ specs: [ran("window", ended("passed"))] }] }, [seen("window", "passed")]],
  [
    "a trace, a picture with no path and a picture outside the folder are no pictures",
    { suites: [{ specs: [ran("tap", ended("passed", { name: "trace", contentType: "application/zip", path: `${OUT}/live-press-tap/trace.zip` }, { name: "screenshot", contentType: "image/png", body: "aGk=" }, shot("/tmp/elsewhere/test-finished-1.png")))] }] },
    [seen("tap", "passed")],
  ],
  ["a test that failed", { suites: [{ specs: [ran("tap", ended("failed", shot(`${OUT}/live-press-tap/test-failed-1.png`)))] }] }, [seen("tap", "failed", ["live-press-tap/test-failed-1.png"])]],
  [
    "a retry: the last result",
    { suites: [{ specs: [ran("tap", ended("failed", shot(`${OUT}/live-press-tap/test-failed-1.png`)), ended("passed", shot(`${OUT}/live-press-tap-retry1/test-finished-1.png`)))] }] },
    [seen("tap", "passed", ["live-press-tap-retry1/test-finished-1.png"])],
  ],
  ["a describe inside a file", { suites: [{ specs: [], suites: [{ specs: [ran("inner", ended("passed"))] }] }] }, [seen("inner", "passed")]],
  ["a skipped test", { suites: [{ specs: [ran("tap", ended("skipped"))] }] }, [seen("tap", "skipped")]],
  [
    "a test that opened a page and then skipped itself keeps its picture",
    { suites: [{ specs: [ran("tap", ended("skipped", shot(`${OUT}/live-press-tap/test-finished-1.png`)))] }] },
    [seen("tap", "skipped", ["live-press-tap/test-finished-1.png"])],
  ],
  ["a test that did not start has no result", { suites: [{ specs: [ran("tap")] }] }, []],
  ["the shell config: a folder below the output folder", { suites: [{ specs: [ran("save", ended("passed", shot(`${OUT}/shell/shell-save/test-finished-1.png`)))] }] }, [seen("save", "passed", ["shell/shell-save/test-finished-1.png"])]],
  ["a run that ended before its tests", { errors: [{ message: "Timed out waiting 60000ms from config.webServer." }], suites: [] }, []],
  [
    "a test that says why it has no picture",
    { suites: [{ specs: [noted("close", [{ type: "no-picture", description: "the test closes the window" }], ended("passed"))] }] },
    [seen("close", "passed", [], { why: "the test closes the window" })],
  ],
  ["another annotation is no reason", { suites: [{ specs: [noted("tap", [{ type: "skip", description: "not on this desk" }], ended("skipped"))] }] }, [seen("tap", "skipped")]],
  [
    "a text below the folder",
    { suites: [{ specs: [ran("trace", ended("passed", text(`${OUT}/trace-trace/attachments/evidence-0a1b.log`)))] }] },
    [seen("trace", "passed", [], { evidence: ["trace-trace/attachments/evidence-0a1b.log"] })],
  ],
  [
    "a text outside the folder and a text with no path are no texts",
    { suites: [{ specs: [ran("trace", ended("passed", text("/tmp/trace-1/traces/trace.log"), { name: "evidence", contentType: "text/plain", body: "aGk=" }))] }] },
    [seen("trace", "passed")],
  ],
  [
    "a picture and a text",
    { suites: [{ specs: [ran("tap", ended("passed", shot(`${OUT}/live-press-tap/test-finished-1.png`), text(`${OUT}/live-press-tap/attachments/evidence-0a1b.log`)))] }] },
    [seen("tap", "passed", ["live-press-tap/test-finished-1.png"], { evidence: ["live-press-tap/attachments/evidence-0a1b.log"] })],
  ],
  [
    "a picture of the app window, saved by an attach",
    { suites: [{ specs: [ran("window", ended("passed", shot(`${OUT}/shell/shell-window/attachments/screenshot-9f8e.png`)))] }] },
    [seen("window", "passed", ["shell/shell-window/attachments/screenshot-9f8e.png"])],
  ],
];
for (const [name, json, found] of resultCases) {
  test(`results: ${name}`, () => assert.deepEqual(results(json, "e2e", OUT), found));
}

// [case, the tests of the list, the results, the app tests]
const appTestCases = [
  ["a result for a listed app test", [app("tap", ["f-panic"])], [SEEN[0]], [SEEN[0]]],
  ["no result: the config of the test did not run", [app("tap", ["f-panic"])], [], [seen("tap", null)]],
  ["a result for a test that the list does not hold", [app("tap", ["f-panic"])], [SEEN[0], SEEN[1]], [SEEN[0]]],
  ["engine tests and catalog tests are no app tests", [t("tap", ["f-panic"]), t("tap", ["f-panic"], "catalog"), app("tap", ["f-panic"])], [SEEN[0]], [SEEN[0]]],
  [
    "one name in two files: each has the result of its file",
    [app("tap", ["f-panic"]), { ...app("tap", ["f-ddp"]), file: "e2e/press.spec.ts" }],
    [{ ...seen("tap", "failed"), file: "e2e/press.spec.ts" }, SEEN[0]],
    [SEEN[0], { ...seen("tap", "failed"), file: "e2e/press.spec.ts" }],
  ],
];
for (const [name, tests, found, joined] of appTestCases) {
  test(`app tests: ${name}`, () => assert.deepEqual(appTests(tests, found), joined));
}

const LOCAL = { of: "", sha: "", result: "", url: "" };
const OLD = { ...SAVED, sha: "0b2cac4000001111222233334444555566667777", url: "https://github.com/o/r/actions/runs/5" };
// [case, the run, the app tests, the pictures of the page before, the pictures] (CI brought the results files)
const pictureCases = [
  ["a run that passed: its own pictures", RUN, SEEN, OLD, SAVED],
  ["a run that passed, and no page before", RUN, SEEN, undefined, SAVED],
  ["a run of a pull request that passed", { ...RUN, of: "The merge commit of pull request #12" }, SEEN, OLD, { ...SAVED, of: "The merge commit of pull request #12" }],
  ["a red run keeps the pictures of the last run that passed", run("failure"), [seen("tap", "failed", ["tap/test-failed-1.png"])], OLD, OLD],
  ["a cancelled run keeps them", run("cancelled"), [], OLD, OLD],
  ["a skipped run keeps them", run("skipped"), [], OLD, OLD],
  ["a red run, and no page before", run("failure"), SEEN, undefined, null],
  ["a red run, and a page before with no pictures", run("failure"), SEEN, null, null],
  ["a local tree with results", LOCAL, SEEN, OLD, { of: "", sha: "", url: "", artifact: "", tests: SEEN }],
  ["a local tree with no result", LOCAL, [seen("tap", null), seen("hold", null)], OLD, null],
];
for (const [name, ranAs, tests, before, found] of pictureCases) {
  test(`pictures: ${name}`, () => assert.deepEqual(pictures(ranAs, tests, before, true), found));
}
// [case, the pictures of the page before, the pictures]
const notBroughtCases = [
  ["a run that passed keeps the older pictures when CI did not bring its results", OLD, OLD],
  ["the same, and no page before", undefined, null],
];
for (const [name, before, found] of notBroughtCases) {
  test(`pictures: ${name}`, () => assert.deepEqual(pictures(RUN, [seen("tap", null)], before, false), found));
}

// [case, the run, the app tests, CI brought the results files, the page names this run]
const thisRunCases = [
  ["a run that passed and brought its results", RUN, SEEN, true, true],
  ["a run that passed, the download of the results failed", RUN, SEEN, false, false],
  ["a red run", run("failure"), SEEN, true, false],
  ["a cancelled run", run("cancelled"), SEEN, true, false],
  ["a skipped run", run("skipped"), [], true, false],
  ["a local tree with a result", LOCAL, [seen("tap", null), seen("hold", "failed")], false, true],
  ["a local tree with no result", LOCAL, [seen("tap", null)], false, false],
];
for (const [name, ranAs, tests, brought, names] of thisRunCases) {
  test(`names this run: ${name}`, () => assert.equal(namesThisRun(ranAs, tests, brought), names));
}

// [case, the text of the proof.json before, the pictures]
const beforeCases = [
  ["no page before", null, undefined],
  ["a page with pictures", JSON.stringify({ sha: "0b2cac4", pictures: OLD }), OLD],
  ["a page of a run with no pictures", JSON.stringify({ sha: "0b2cac4", pictures: null }), undefined],
  ["a page from before the pictures", JSON.stringify({ sha: "0b2cac4", rows: [] }), undefined],
  ["pictures with no list of tests", JSON.stringify({ pictures: { sha: "0b2cac4" } }), undefined],
  ["a text that is no JSON", "<<<<<<< HEAD", undefined],
];
for (const [name, text, found] of beforeCases) {
  test(`pictures before: ${name}`, () => assert.deepEqual(picturesBefore(text), found));
}

const LISTED = [app("tap", ["f-panic"]), app("hold", ["f-panic", "f-ddp"]), app("window", ["f-ddp"])];
const SHOWS = "A picture shows the page in Chromium at the end of the test, or the app window on the Linux runner before the test stops the app.";
const HEAD = [
  "",
  `2 of 3 app tests have a picture, 0 have a text. ${SHOWS}`,
  "",
  "| App test | Rows | Picture |",
  "|---|---|---|",
];
const LINES = [
  `| ${SPEC}: tap | f-panic | \`tap/test-finished-1.png\` |`,
  `| ${SPEC}: hold | f-panic, f-ddp | \`hold/test-finished-1.png\`<br/>\`hold/test-finished-2.png\` |`,
  `| ${SPEC}: window | f-ddp | none: the run gave no picture |`,
];
// [case, the pictures, the tests of the list, the lines]
const pictureTableCases = [
  ["no pictures", null, LISTED, ["This page has no pictures: no run that passed brought them here."]],
  [
    "one name in two files: each line has the rows of its file",
    { ...SAVED, tests: [SEEN[0], { ...seen("tap", "passed", ["press-tap/test-finished-1.png"]), file: "e2e/press.spec.ts" }] },
    [app("tap", ["f-panic"]), { ...app("tap", ["f-ddp"]), file: "e2e/press.spec.ts" }],
    [
      "Pictures of `main` at `60f02244`. The files are in the artifact `proof-screenshots` of [the run that made them](https://github.com/o/r/actions/runs/7).",
      "",
      `2 of 2 app tests have a picture, 0 have a text. ${SHOWS}`,
      "",
      "| App test | Rows | Picture |",
      "|---|---|---|",
      `| ${SPEC}: tap | f-panic | \`tap/test-finished-1.png\` |`,
      "| e2e/press.spec.ts: tap | f-ddp | `press-tap/test-finished-1.png` |",
    ],
  ],
  [
    "the pictures of a run",
    SAVED,
    LISTED,
    ["Pictures of `main` at `60f02244`. The files are in the artifact `proof-screenshots` of [the run that made them](https://github.com/o/r/actions/runs/7).", ...HEAD, ...LINES],
  ],
  ["a local tree", { ...SAVED, of: "", sha: "", url: "", artifact: "" }, LISTED, ["Pictures of a local tree. The files are in `test-results/`.", ...HEAD, ...LINES]],
  [
    "a skipped test, a test with no result, a name with a bar, a test that the list does not hold today, a failed test with no picture",
    { ...SAVED, tests: [seen("tap", "skipped"), seen("hold", null), seen("a | b", "passed", ["a-b/test-finished-1.png"]), seen("gone", "passed", ["gone/test-finished-1.png"]), seen("window", "failed")] },
    [...LISTED, app("a | b", ["f-ddp"])],
    [
      "Pictures of `main` at `60f02244`. The files are in the artifact `proof-screenshots` of [the run that made them](https://github.com/o/r/actions/runs/7).",
      "",
      `2 of 5 app tests have a picture, 0 have a text. ${SHOWS}`,
      "",
      "| App test | Rows | Picture |",
      "|---|---|---|",
      `| ${SPEC}: tap | f-panic | none: skipped |`,
      `| ${SPEC}: hold | f-panic, f-ddp | none: no result in this run |`,
      `| ${SPEC}: a \\| b | f-ddp | \`a-b/test-finished-1.png\` |`,
      `| ${SPEC}: gone |  | \`gone/test-finished-1.png\` |`,
      `| ${SPEC}: window | f-ddp | none: the run gave no picture |`,
    ],
  ],
  [
    "the tests of an older page have no text and no reason",
    { ...SAVED, tests: [older("tap", "passed", ["tap/test-finished-1.png"]), older("window", "passed")] },
    LISTED,
    [
      "Pictures of `main` at `60f02244`. The files are in the artifact `proof-screenshots` of [the run that made them](https://github.com/o/r/actions/runs/7).",
      "",
      `1 of 2 app tests have a picture, 0 have a text. ${SHOWS}`,
      "",
      "| App test | Rows | Picture |",
      "|---|---|---|",
      LINES[0],
      LINES[2],
    ],
  ],
];
for (const [name, saved, tests, lines] of pictureTableCases) {
  test(`pictures table: ${name}`, () => assert.deepEqual(picturesTable(saved, tests, {}).split("\n"), lines));
}

const TRACE = "evidence/e2e-live-press.spec.ts-trace.txt";
const TOP = ["Pictures of `main` at `60f02244`. The files are in the artifact `proof-screenshots` of [the run that made them](https://github.com/o/r/actions/runs/7).", ""];
const TABLE = ["", "| App test | Rows | Picture |", "|---|---|---|"];
// [case, the tests of the pictures, the texts that the folder holds, the lines below the first line]
const textCases = [
  [
    "a reason, and a reason with a bar",
    [seen("tap", "passed", ["tap/test-finished-1.png"]), seen("close", "passed", [], { why: "the test closes the window" }), seen("hidden", "passed", [], { why: "hidden | not shown" })],
    {},
    [`1 of 3 app tests have a picture, 0 have a text. ${SHOWS}`, ...TABLE, `| ${SPEC}: tap |  | \`tap/test-finished-1.png\` |`, `| ${SPEC}: close |  | none: the test closes the window |`, `| ${SPEC}: hidden |  | none: hidden \\| not shown |`],
  ],
  [
    "a reason does not hide that a test was skipped or has no result",
    [seen("close", "skipped", [], { why: "the test closes the window" }), seen("hidden", null, [], { why: "the window is hidden" })],
    {},
    [`0 of 2 app tests have a picture, 0 have a text. ${SHOWS}`, ...TABLE, `| ${SPEC}: close |  | none: skipped |`, `| ${SPEC}: hidden |  | none: no result in this run |`],
  ],
  [
    "a text that the folder holds: the link in the cell, and its first lines below the table",
    [seen("trace", "passed", [], { evidence: [TRACE] })],
    { [TRACE]: "one\ntwo\n" },
    [`0 of 1 app tests have a picture, 1 has a text. ${SHOWS}`, ...TABLE, `| ${SPEC}: trace |  | text: [${TRACE}](${TRACE}) |`, "", `### Text of ${SPEC}: trace`, "", `The first lines of [${TRACE}](${TRACE}):`, "", "```text", "one", "two", "```"],
  ],
  [
    "a text that the folder does not hold: the link only",
    [seen("trace", "passed", [], { evidence: [TRACE] })],
    {},
    [`0 of 1 app tests have a picture, 1 has a text. ${SHOWS}`, ...TABLE, `| ${SPEC}: trace |  | text: [${TRACE}](${TRACE}) |`],
  ],
  [
    "pictures and two texts: each in the cell, and a block for each text",
    [seen("tap", "passed", ["tap/test-finished-1.png"], { evidence: ["evidence/a.txt", "evidence/a-2.txt"] }), seen("trace", "passed", [], { evidence: [TRACE] })],
    { "evidence/a.txt": "first", "evidence/a-2.txt": "second", [TRACE]: "third" },
    [
      `1 of 2 app tests have a picture, 2 have a text. ${SHOWS}`,
      ...TABLE,
      `| ${SPEC}: tap |  | \`tap/test-finished-1.png\`<br/>text: [evidence/a.txt](evidence/a.txt)<br/>text: [evidence/a-2.txt](evidence/a-2.txt) |`,
      `| ${SPEC}: trace |  | text: [${TRACE}](${TRACE}) |`,
      "",
      `### Text of ${SPEC}: tap`,
      "",
      "The first lines of [evidence/a.txt](evidence/a.txt):",
      "",
      "```text",
      "first",
      "```",
      "",
      `### Text of ${SPEC}: tap`,
      "",
      "The first lines of [evidence/a-2.txt](evidence/a-2.txt):",
      "",
      "```text",
      "second",
      "```",
      "",
      `### Text of ${SPEC}: trace`,
      "",
      `The first lines of [${TRACE}](${TRACE}):`,
      "",
      "```text",
      "third",
      "```",
    ],
  ],
];
for (const [name, tests, texts, lines] of textCases) {
  test(`pictures table: ${name}`, () => assert.deepEqual(picturesTable({ ...SAVED, tests }, [], texts).split("\n"), [...TOP, ...lines]));
}
test("pictures table: a long text shows its first 15 lines", () => {
  const long = Array.from({ length: 40 }, (_, at) => `line ${at + 1}`).join("\n");
  const lines = picturesTable({ ...SAVED, tests: [seen("trace", "passed", [], { evidence: [TRACE] })] }, [], { [TRACE]: long }).split("\n");
  assert.deepEqual(lines.slice(-5), ["line 14", "line 15", "```", "", "25 more lines are in the file."]);
});

const lined = (count) => Array.from({ length: count }, (_, at) => `line ${at + 1}`);
// [case, the text, the count, the lines]
const firstLineCases = [
  ["fewer lines than the count", "one\ntwo", 3, ["```text", "one", "two", "```"]],
  ["exactly the count", "one\ntwo\nthree", 3, ["```text", "one", "two", "three", "```"]],
  ["one line more", lined(4).join("\n"), 3, ["```text", "line 1", "line 2", "line 3", "```", "", "1 more line is in the file."]],
  ["many lines more", lined(30).join("\n"), 3, ["```text", "line 1", "line 2", "line 3", "```", "", "27 more lines are in the file."]],
  ["a line end at the end is no line", "one\ntwo\nthree\n", 3, ["```text", "one", "two", "three", "```"]],
  ["an empty line inside the text is a line", "one\n\nthree\nfour", 3, ["```text", "one", "", "three", "```", "", "1 more line is in the file."]],
  ["a code fence in the text: the fence of the block is longer", "see\n```js\ncode\n```", 4, ["````text", "see", "```js", "code", "```", "````"]],
  ["a longer run of backticks in a line", "a ````` b", 3, ["``````text", "a ````` b", "``````"]],
  ["a fence below the first lines does not count", "one\n`````", 1, ["```text", "one", "```", "", "1 more line is in the file."]],
  ["an empty text", "", 3, ["```text", "```"]],
];
for (const [name, source, count, lines] of firstLineCases) {
  test(`first lines: ${name}`, () => assert.deepEqual(firstLines(source, count).split("\n"), lines));
}

const TRACE_SPEC = "e2e/trace.spec.ts";
const traced = (name, evidence, file = TRACE_SPEC) => ({ ...seen(name, "passed", [], { evidence }), file });
// [case, the app tests, the place of each text]
const onPageCases = [
  ["a test with no text", [seen("tap", "passed", ["tap/test-finished-1.png"])], [[]]],
  ["one text: the file and the name of the test", [traced("The trace writes a pad press, Blackout: in this order", ["trace-a/attachments/evidence-0a.log"])], [["evidence/e2e-trace.spec.ts-the-trace-writes-a-pad-press-blackout-in-this-order.txt"]]],
  ["two texts of one test", [traced("trace", ["a/evidence-0a.log", "a/evidence-0b.log"])], [["evidence/e2e-trace.spec.ts-trace.txt", "evidence/e2e-trace.spec.ts-trace-2.txt"]]],
  ["one name in two files", [traced("trace", ["a/evidence-0a.log"]), traced("trace", ["b/evidence-0b.log"], "e2e/shell.spec.ts")], [["evidence/e2e-trace.spec.ts-trace.txt"], ["evidence/e2e-shell.spec.ts-trace.txt"]]],
  [
    "names that give one place",
    [traced("a: b", ["a/evidence-0a.log"]), traced("a b", ["b/evidence-0b.log"]), traced("A (b)", ["c/evidence-0c.log"])],
    [["evidence/e2e-trace.spec.ts-a-b.txt"], ["evidence/e2e-trace.spec.ts-a-b-2.txt"], ["evidence/e2e-trace.spec.ts-a-b-3.txt"]],
  ],
  [
    "a second text and a test with that name: each place is free",
    [traced("a", ["a/evidence-0a.log", "a/evidence-0b.log"]), traced("a 2", ["b/evidence-0c.log"])],
    [["evidence/e2e-trace.spec.ts-a.txt", "evidence/e2e-trace.spec.ts-a-2.txt"], ["evidence/e2e-trace.spec.ts-a-2-2.txt"]],
  ],
];
for (const [name, tests, places] of onPageCases) {
  test(`on page: ${name}`, () => assert.deepEqual(onPage(tests), tests.map((line, at) => ({ ...line, evidence: places[at] }))));
}

// [case, the app tests, the copies]
const copyCases = [
  ["no test has a text", [seen("tap", "passed", ["tap/test-finished-1.png"])], []],
  ["one text", [traced("trace", ["trace-a/attachments/evidence-0a.log"])], [{ from: "test-results/trace-a/attachments/evidence-0a.log", to: "evidence/e2e-trace.spec.ts-trace.txt" }]],
  [
    "two tests, one with two texts: in the order of the tests",
    [traced("a", ["a/evidence-0a.log", "a/evidence-0b.log"]), seen("tap", "passed"), traced("b", ["b/evidence-0c.log"])],
    [
      { from: "test-results/a/evidence-0a.log", to: "evidence/e2e-trace.spec.ts-a.txt" },
      { from: "test-results/a/evidence-0b.log", to: "evidence/e2e-trace.spec.ts-a-2.txt" },
      { from: "test-results/b/evidence-0c.log", to: "evidence/e2e-trace.spec.ts-b.txt" },
    ],
  ],
];
for (const [name, tests, found] of copyCases) {
  test(`copies: ${name}`, () => assert.deepEqual(copies(tests, onPage(tests)), found));
}

const MISSING = [seen("tap", "passed"), seen("hold", null)];
// [case, the run, CI brought the results files, the app tests, problems]
const pictureProblemCases = [
  ["a run that passed, each test has a result", RUN, true, SEEN, []],
  ["a run that passed, a skipped test", RUN, true, [seen("tap", "skipped")], []],
  ["a run that passed, a test with no result", RUN, true, MISSING, [`${SPEC}: hold has no result in a run that passed`]],
  ["a run that passed, the download of the results failed", RUN, false, MISSING, []],
  ["a red run", run("failure"), true, MISSING, []],
  ["a cancelled run", run("cancelled"), true, MISSING, []],
  ["a skipped run", run("skipped"), true, MISSING, []],
  ["a local tree", LOCAL, false, MISSING, []],
];
for (const [name, ranAs, brought, tests, found] of pictureProblemCases) {
  test(`picture problems: ${name}`, () => assert.deepEqual(pictureProblems(ranAs, tests, brought), found));
}
