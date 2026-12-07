import assert from "node:assert/strict";
import { test } from "node:test";
import { alone, baseOf, lightOf, lights, noTest, readTried, refusals, rowFiles, rowHash, withEntry } from "./tried.mjs";

const LIST = [
  { id: "f-panic", text: "Blackout" },
  { id: "f-ddp", text: "DDP pixel output" },
  { id: "f-cli", text: "Checks as commands" },
];
const SHA = "a".repeat(40);
const HASH = "b".repeat(64);
const E = { date: "2026-12-03", sha: SHA, hash: HASH, words: "Blackout works on both bars" };
const file = (entries) => JSON.stringify(entries);
const without = (key) => Object.fromEntries(Object.entries(E).filter(([name]) => name !== key));

const NO_JSON = "proof/tried.json is no JSON";
const NO_OBJECT = "proof/tried.json is no object of entries";
const GONE = "proof/tried.json: f-gone is no row of docs/plan/requirements.md. Remove the entry in its own pull request, before the row goes";
const NOT_WHOLE =
  "proof/tried.json: f-panic: an entry has date (2026-12-03), sha (40 hex characters), hash (64 hex characters) and words (one line), and no other key. Write it with npm run tried";
const notWhole = (name, entry) => [name, file({ "f-panic": entry }), {}, [NOT_WHOLE]];

// [case, the text of the file, the entries, the problems]
const readCases = [
  ["no file", null, {}, []],
  ["no entry", "{}", {}, []],
  ["a whole entry of a row of the list", file({ "f-panic": E }), { "f-panic": E }, []],
  ["a text that is no JSON", "not json", {}, [NO_JSON]],
  ...["[]", "null", "3", '"a"'].map((text) => [`${text} is no object of entries`, text, {}, [NO_OBJECT]]),
  ["an entry of a row that the list does not hold", file({ "f-gone": E }), {}, [GONE]],
  ...["date", "sha", "hash", "words"].map((key) => notWhole(`an entry with no ${key}`, without(key))),
  ...["3 Dec", "2026-13-01", "2026-02-30"].map((date) => notWhole(`the date ${date}`, { ...E, date })),
  ...[
    ["of 39 characters", "a".repeat(39)],
    ["of 41 characters", "a".repeat(41)],
    ["with a capital letter", `A${"a".repeat(39)}`],
  ].map(([name, sha]) => notWhole(`a sha ${name}`, { ...E, sha })),
  ...[
    ["of 63 characters", "b".repeat(63)],
    ["of 65 characters", "b".repeat(65)],
    ["with a capital letter", `B${"b".repeat(63)}`],
  ].map(([name, hash]) => notWhole(`a hash ${name}`, { ...E, hash })),
  ...[
    ["that are empty", ""],
    ["of spaces only", "  "],
    ["that are a number", 3],
    ["with a line break", "one\ntwo"],
    ["with a carriage return", "one\rtwo"],
    ["with a line separator", "one\u2028two"],
    ["with a paragraph separator", "one\u2029two"],
  ].map(([name, words]) => notWhole(`words ${name}`, { ...E, words })),
  notWhole("one more key", { ...E, by: "an agent" }),
  ...[
    ["null", null],
    ["a text", "tried"],
    ["a list", [E]],
  ].map(([name, entry]) => notWhole(`an entry that is ${name}`, entry)),
  ["a whole entry, one of a row that is gone, one that is not whole", file({ "f-ddp": E, "f-gone": E, "f-panic": without("hash") }), { "f-ddp": E }, [GONE, NOT_WHOLE]],
];
for (const [name, text, entries, problems] of readCases) {
  test(`readTried: ${name}`, () => assert.deepEqual(readTried(text, LIST), { entries, problems }));
}

const t = (path, level, rows) => ({ file: path, level, name: `a test of ${path}`, rows });

// [case, the tests, the files of f-panic]
const fileCases = [
  ["no test names the row", [], []],
  ["one engine test", [t("a.rs", "engine", ["f-panic"])], ["a.rs"]],
  ["two engine tests of one file: the file once", [t("a.rs", "engine", ["f-panic"]), t("a.rs", "engine", ["f-panic", "f-ddp"])], ["a.rs"]],
  ["an app test, then an engine test: sorted", [t("e2e/b.spec.ts", "app", ["f-panic"]), t("a.rs", "engine", ["f-panic"])], ["a.rs", "e2e/b.spec.ts"]],
  ["a catalog test only", [t("ui/src/catalog/catalog.spec.ts", "catalog", ["f-panic"])], []],
  ["a test that names another row only", [t("a.rs", "engine", ["f-ddp"])], []],
  ["the order of the code units, not of a locale", [t("a.rs", "engine", ["f-panic"]), t("Z.rs", "engine", ["f-panic"])], ["Z.rs", "a.rs"]],
];
for (const [name, tests, files] of fileCases) {
  test(`rowFiles: ${name}`, () => assert.deepEqual(rowFiles("f-panic", tests), files));
}

// The hashes are from `printf 'a.rs\nA\0' | shasum -a 256` and the like, by hand on 3 Dec.
const HASH_A = "d3c1ff73173843d6c3dfcbc180c2e8aee2522bcb448d7a983331e3c54221638b";
// [case, the files, the texts, the hash, or the words of the refusal]
const hashCases = [
  ["no file", [], {}, null],
  ["one file", ["a.rs"], { "a.rs": "A" }, HASH_A],
  ["two files", ["a.rs", "b.rs"], { "a.rs": "A", "b.rs": "B" }, "ca4b7d623d1b4ceadc3b999450ca9a95fe72361e3f2af92964e31647532b6012"],
  ["another text: another hash", ["a.rs"], { "a.rs": "A2" }, "8151cb13341ccff37964f107afecbe7d7e2819ec2e9538121bc14894d288a5c0"],
  ["a file of each level", ["a.rs", "e2e/b.spec.ts"], { "a.rs": "A", "e2e/b.spec.ts": "B" }, "4c8250821ec59110055f613a166c7541a1b3923b841f57ed7a9acd1afcfe7c57"],
  ["a file with no text is refused", ["a.rs"], {}, /a\.rs: the hash of a row needs this file/],
  ["a text of a file that is not of the row changes nothing", ["a.rs"], { "a.rs": "A", "c.rs": "C" }, HASH_A],
];
for (const [name, files, texts, result] of hashCases) {
  test(`rowHash: ${name}`, () => (result instanceof RegExp ? assert.throws(() => rowHash(files, texts), result) : assert.equal(rowHash(files, texts), result)));
}

// [case, the entry, the hash of today, the state]
const stateCases = [
  ["no entry", undefined, HASH, "never"],
  ["no entry, and the row has no end-to-end test", undefined, null, "never"],
  ["the hash of the entry is the hash of today", E, HASH, "tried"],
  ["the hash of today is another one", E, HASH_A, "stale"],
  ["an entry, and the row has no end-to-end test today", E, null, "no test"],
  ["an entry with the hash of today's files, and no file today cannot be", { ...E, hash: HASH_A }, null, "no test"],
];
for (const [name, entry, hashNow, state] of stateCases) {
  test(`lightOf: ${name}`, () => assert.equal(lightOf(entry, hashNow), state));
}

const TRIAL = { date: E.date, sha: SHA, words: E.words };
const NEVER = { state: "never" };
const PANIC = t("a.rs", "engine", ["f-panic"]);
const DDP = t("b.rs", "engine", ["f-ddp"]);
// [case, the tests, the texts, the entries, the lights]
const lightsCases = [
  [
    "no entry, an entry with the hash of today, an entry with another hash",
    [PANIC, DDP],
    { "a.rs": "A", "b.rs": "B" },
    { "f-panic": { ...E, hash: HASH_A }, "f-ddp": E },
    { "f-panic": { state: "tried", ...TRIAL }, "f-ddp": { state: "stale", ...TRIAL }, "f-cli": NEVER },
  ],
  ["an entry of a row with no end-to-end test", [PANIC], { "a.rs": "A" }, { "f-cli": E }, { "f-panic": NEVER, "f-ddp": NEVER, "f-cli": { state: "no test", ...TRIAL } }],
  ["no entry at all", [PANIC, DDP], { "a.rs": "A", "b.rs": "B" }, {}, { "f-panic": NEVER, "f-ddp": NEVER, "f-cli": NEVER }],
];
for (const [name, tests, texts, entries, result] of lightsCases) {
  test(`lights: ${name}`, () => assert.deepEqual(lights(LIST, tests, texts, entries), result));
}

const NO_ROW = "f-gone is no row of docs/plan/requirements.md";
const NO_WORDS = "give the owner's words, letter for letter";
const ONE_LINE = "the owner's words are one line";
const BROKEN = ["proof/tried.json is no JSON"];
// [case, the row, the words, the problems of the file, the lines]
const refusalCases = [
  ["a row of the list, words of one line, a file with no problem", "f-panic", E.words, [], []],
  ["an id that is no row", "f-gone", E.words, [], [NO_ROW]],
  ["no words", "f-panic", "", [], [NO_WORDS]],
  ["words of spaces only", "f-panic", "  ", [], [NO_WORDS]],
  ["words with a line break", "f-panic", "one\ntwo", [], [ONE_LINE]],
  ["words with a carriage return", "f-panic", "one\rtwo", [], [ONE_LINE]],
  ["words with a line separator", "f-panic", "one\u2028two", [], [ONE_LINE]],
  ["no row and no words: the line of the row only", "f-gone", "", [], [NO_ROW]],
  ["a file with a problem: its lines", "f-panic", E.words, BROKEN, BROKEN],
  ["a file with two problems, no row and no words: the lines of the file only", "f-gone", "", ["one", "two"], ["one", "two"]],
];
for (const [name, id, words, problems, lines] of refusalCases) {
  test(`refusals: ${name}`, () => assert.deepEqual(refusals(id, LIST, words, problems), lines));
}

// [case, the files of the row at the commit, the lines]
const noTestCases = [
  ["a row with a test file at the commit", ["a.rs"], []],
  ["a row with no end-to-end test at the commit", [], ["f-panic has no end-to-end test at aaaaaaaa: nothing can tell when a trial of it is old. The row needs a test first"]],
];
for (const [name, files, lines] of noTestCases) {
  test(`noTest: ${name}`, () => assert.deepEqual(noTest("f-panic", files, SHA), lines));
}

const E2 = { ...E, date: "2026-12-04", words: "Again, with the haze on" };
const text = (entries) => `${JSON.stringify(entries, null, 2)}\n`;
// [case, the entries before, the row, the new entry, the text of the file]
const entryCases = [
  ["the first entry", {}, "f-panic", E, text({ "f-panic": E })],
  ["a row that is before the others in the list: the order of the list", { "f-ddp": E }, "f-panic", E2, text({ "f-panic": E2, "f-ddp": E })],
  ["the same row again: the new entry only", { "f-panic": E }, "f-panic", E2, text({ "f-panic": E2 })],
];
for (const [name, entries, id, entry, result] of entryCases) {
  test(`withEntry: ${name}`, () => assert.equal(withEntry(entries, LIST, id, entry), result));
}
test("withEntry: readTried reads the text back with no problem", () =>
  assert.deepEqual(readTried(withEntry({ "f-ddp": E }, LIST, "f-panic", E2), LIST), { entries: { "f-panic": E2, "f-ddp": E }, problems: [] }));

const ALONE = "An entry of the owner goes alone in its pull request";
// [case, the files that changed, the lines]
const aloneCases = [
  ["no file", [], []],
  ["the file alone", ["proof/tried.json"], []],
  ["the file and one more", ["a.rs", "proof/tried.json"], [`proof/tried.json changes together with 1 other file (a.rs). ${ALONE}`]],
  ["the file and four more", ["a.rs", "b.rs", "c.rs", "d.rs", "proof/tried.json"], [`proof/tried.json changes together with 4 other files (a.rs, b.rs, c.rs and 1 more). ${ALONE}`]],
  ["the file and three more: each name", ["proof/tried.json", "a.rs", "b.rs", "c.rs"], [`proof/tried.json changes together with 3 other files (a.rs, b.rs, c.rs). ${ALONE}`]],
  ["other files only", ["a.rs", "b.rs"], []],
  ["a file with the same end of its path is not the file", ["docs/proof/tried.json", "x/proof/tried.json", "a.rs"], []],
];
for (const [name, files, lines] of aloneCases) {
  test(`alone: ${name}`, () => assert.deepEqual(alone(files), lines));
}

const HEAD = "1".repeat(40);
const FORK = "2".repeat(40);
const PARENT = "3".repeat(40);
const NO_PARENT = { problem: "git holds no commit before this one. The check needs the parent: a checkout with fetch-depth 2" };
// [case, the merge base with origin/main, the first parent, the result]
const baseCases = [
  ["a branch: the merge base", FORK, PARENT, { base: FORK }],
  ["main: the first parent", HEAD, PARENT, { base: PARENT }],
  ["the merge commit of a pull request, with no origin/main: the first parent", null, PARENT, { base: PARENT }],
  ["one commit, and no origin/main", null, null, NO_PARENT],
  ["one commit, which is origin/main", HEAD, null, NO_PARENT],
  ["a branch in a clone with a cut history: the merge base", FORK, null, { base: FORK }],
];
for (const [name, mergeBase, parent, result] of baseCases) {
  test(`baseOf: ${name}`, () => assert.deepEqual(baseOf({ head: HEAD, mergeBase, parent }), result));
}
