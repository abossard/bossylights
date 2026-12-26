import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { doctorFaults, hashOf, testsIn } from "./doctor-rules.mjs";

test("the tests of a file: the title is its source text, and a tag can come from a name in the file", () => {
  const source = `
const TAGS = ["@ONE", "@TWO"];
test("plain", { tag: "@ONE" }, async () => {});
for (const fault of FAULTS) test(\`finds \${fault}\`, { tag: TAGS }, async () => {});
test("both", { tag: ["@THREE", ...TAGS] }, async ({ page }) => {});
test("no tag", async () => {});`;
  assert.deepEqual(testsIn(source), [
    { title: '"plain"', tags: ["@ONE"] },
    { title: "`finds ${fault}`", tags: ["@ONE", "@TWO"] },
    { title: '"both"', tags: ["@THREE", "@ONE", "@TWO"] },
    { title: '"no tag"', tags: [] },
  ]);
});

const MASTERS = { title: '"Blackout takes each light to 0"', tags: ["@MASTERS"] };
const SHARED = { title: '"Blackout from the controller"', tags: ["@MASTERS", "@PAD"] };
const FADER = { title: '"the fader moves"', tags: ["@FADER"] };
const OLD = { title: '"a test of the first day"', tags: ["@OLD"] };

/** A complete check for the tests with the tag of its line `for`. `more` has more lines, and `without` is the first word of a line that is not there. */
const blackout = ({ tests = [MASTERS], more = [], without } = {}) =>
  [
    'check blackout "Blackout on each light"',
    'for MASTERS asks glow "Blackout makes each light dark"',
    `tests ${hashOf(tests.map(({ title }) => title))}`,
    ...more,
    "when show memory",
    'do "Press [Blackout]."',
    'look "The lights, not this screen."',
    "until Blackout is on",
    'ask glow picture lit none "All dark" because real-light "Press each light that still glows."',
    'rule Glows at light when glow is yes says "still glows"',
    "breaks light-ignores-zero finds Glows",
  ]
    .filter((line) => without === undefined || !line.startsWith(`${without} `))
    .map((line) => (without === "because" ? line.replace("because real-light ", "") : line))
    .join("\n");

/** What the script says of a desk with these parts. The first day has the tag of 1 test. */
const faults = ({ tests = [OLD, MASTERS], check = blackout(), none = "" }) => doctorFaults({ tests, checks: { "blackout.check": check }, none, start: "OLD\n" });

const RENAMED = { ...MASTERS, title: '"Blackout takes each light to 0 in 1 frame"' };
// [name, parts, what the 1 fault names. No words: no fault]
const cases = [
  ["each tag has its line", {}],
  ["a new tag with no check", { tests: [OLD, MASTERS, FADER] }, ["FADER"]],
  ["a new tag with a reason in none.txt", { tests: [OLD, MASTERS, FADER], none: 'FADER "Only the computer sees it"' }],
  ["a line in none.txt with no reason", { tests: [OLD, MASTERS, FADER], none: "FADER" }, ["FADER"]],
  ["a changed title", { tests: [OLD, RENAMED] }, ["blackout", hashOf([RENAMED.title])]],
  ["a changed title that means the same", { tests: [OLD, RENAMED], check: blackout({ more: [`same ${hashOf([RENAMED.title])} "Only the words changed"`] }) }],
  ["a changed title with the reason of an older change", { tests: [OLD, RENAMED], check: blackout({ more: [`same ${hashOf([FADER.title])} "Only the words changed"`] }) }, ["blackout"]],
  ["a changed title that means the same, with no reason", { tests: [OLD, RENAMED], check: blackout({ more: [`same ${hashOf([RENAMED.title])}`] }) }, ["blackout"]],
  ["a new test of the check", { tests: [OLD, MASTERS, { ...FADER, tags: ["@MASTERS"] }] }, ["blackout"]],
  ["none.txt does not name the check of the same test", { tests: [OLD, SHARED], check: blackout({ tests: [SHARED] }), none: 'PAD "The same Blackout"' }, ["PAD", "blackout"]],
  ["none.txt names another check", { tests: [OLD, SHARED], check: blackout({ tests: [SHARED] }), none: 'PAD tonight "The same Blackout"' }, ["PAD", "blackout"]],
  ["none.txt names the check of the same test", { tests: [OLD, SHARED], check: blackout({ tests: [SHARED] }), none: 'PAD blackout "The same Blackout"' }],
  ...["look", "do", "because", "breaks"].map((word) => [`a check with no ${word}`, { check: blackout({ without: word }) }, ["blackout", word]]),
  ["the serial number of an adapter", { check: blackout({ more: ["# seen with EN264168"] }) }, ["blackout", "EN264168"]],
  ["the address of a device", { check: blackout({ more: ["# the strips are at 192.168.1.20"] }) }, ["blackout", "192.168.1.20"]],
];
for (const [name, parts, words] of cases)
  test(`${name}: ${words ? `refused with ${words.join(" and ")}` : "no fault"}`, () => {
    const found = faults(parts);
    assert.equal(found.length, words ? 1 : 0, found.join("\n"));
    for (const word of words ?? []) assert.ok(found[0].includes(word), found[0]);
  });

test("the order of the tests does not change the hash", () => assert.equal(hashOf(["a", "b"]), hashOf(["b", "a"])));

test("the checks of this repository pass, and `npm run test:checks` runs the script", () => {
  assert.match(JSON.parse(readFileSync("package.json", "utf8")).scripts["test:checks"], /node scripts\/check-doctor\.mjs/);
  execFileSync("node", ["scripts/check-doctor.mjs"], { encoding: "utf8" });
});

test("2 branches that each add a line to a check merge with no conflict", () => {
  const files = ["doctor/blackout.check", "doctor/none.txt"];
  const merges = execFileSync("git", ["check-attr", "merge", ...files], { encoding: "utf8" });
  assert.equal(merges, files.map((file) => `${file}: merge: union\n`).join(""));
});
