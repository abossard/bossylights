import assert from "node:assert/strict";
import { test } from "node:test";
import { data, table } from "./proof.mjs";
import { file, lostPictures, lostTexts, missing, named, parsed, pictureProblems, places, runOf, tab } from "./proof-tab.mjs";

const SPEC = "e2e/live-press.spec.ts";
const RUN = { of: "`main`", sha: "60f02244aaaabbbbccccddddeeeeffff00001111", result: "success", url: "https://github.com/o/r/actions/runs/7" };
const SAVED = { of: "`main`", sha: RUN.sha, url: RUN.url, artifact: "proof-screenshots", tests: [] };
const row = (id, text, more = {}) => ({ id, text, engine: [], app: [], pictures: [], evidence: [], catalog: 0, light: "never", ...more });
const seen = (name, status, pictures = [], more = {}) => ({ file: SPEC, name, status, pictures, evidence: [], why: "", ...more });
const proof = (more = {}) => ({ ...RUN, rows: [], rules: [], pictures: null, ...more });
const COMMIT = "9f3c0de1";
// The lines of the tab after its first line, the opening of its box.
const body = (json, texts = {}) => tab(json, texts, COMMIT).split("\n").slice(1);
const LINK = '<a href="https://github.com/o/r/actions/runs/7" target="_blank" rel="noopener">';
const AMBER = '<span class="lamp p-partial"></span>';
const HOLLOW = '<span class="lamp p-missing"></span>';
const NO_TEST = `<td class="level">${HOLLOW}no test</td>`;

// [case, run, the first line]
const ranCases = [
  ["a run of main that passed", {}, `<p><code>main</code> at <code>60f02244</code>. Each test in the proof table passed in ${LINK}this run</a>.</p>`],
  [
    "a run that did not pass",
    { result: "failure" },
    `<p class="bad"><code>main</code> at <code>60f02244</code>. npm test did not pass in ${LINK}this run</a>: failure. The table shows which tests name a row, not that they pass.</p>`,
  ],
  ["a local tree", { of: "", sha: "", result: "", url: "" }, "<p>A local tree: no run of CI made this table.</p>"],
  ["a link that is no https address gets no link", { url: "javascript:alert(1)" }, "<p><code>main</code> at <code>60f02244</code>. Each test in the proof table passed in this run.</p>"],
  ["a link with https:// after its start gets no link", { url: "javascript:x//https://github.com" }, "<p><code>main</code> at <code>60f02244</code>. Each test in the proof table passed in this run.</p>"],
  ["an http address gets no link", { url: "http://github.com/o/r/actions/runs/7" }, "<p><code>main</code> at <code>60f02244</code>. Each test in the proof table passed in this run.</p>"],
  [
    "a run that was cancelled",
    { result: "cancelled" },
    `<p class="bad"><code>main</code> at <code>60f02244</code>. npm test did not pass in ${LINK}this run</a>: cancelled. The table shows which tests name a row, not that they pass.</p>`,
  ],
  ["the run of a pull request", { of: "The merge commit of pull request #555" }, `<p>The merge commit of pull request #555 at <code>60f02244</code>. Each test in the proof table passed in ${LINK}this run</a>.</p>`],
];
for (const [name, run, line] of ranCases) {
  test(`tab, first line: ${name}`, () => assert.equal(body(proof(run))[0], line));
}

const PAD = "pad/test-finished-1.png";
const WINDOW = "shell/window/attachments/screenshot-1a2b.png";
const TRACE = "evidence/e2e-trace.spec.ts-the-trace.txt";
const shot = (path, name) => `<button type="button" class="shot" aria-pressed="false"><img data-pic="${path}" alt="Picture of the test: ${name}"></button>`;
const TESTS = [seen("a pad", "passed", [PAD]), seen("the window", "passed", [WINDOW]), seen("the trace", "passed", [], { evidence: [TRACE] })];
const what = (text, id) => `<td class="what"><b>${text}</b><br><span class="mute">${id}</span></td>`;
const NOT_RUN = "not run under the plants yet";
// The names of a level, each with what the plant run saw of it. A name with no state did not run under the plants.
const names = (...list) => `<details><summary>Names</summary><ul>${list.map((name) => `<li>${Array.isArray(name) ? name.join(": ") : `${name}: ${NOT_RUN}`}</li>`).join("")}</ul></details>`;

// [case, row, texts, the line of the row]
const rowCases = [
  [
    "an engine test and two app tests",
    row("f-ddp", "DDP output", { engine: ["pixel 171 is green"], app: ["a pad", "the window"] }),
    {},
    `<tr class="k-e2e">${what("DDP output", "f-ddp")}<td class="level">${AMBER}1 test, none proven yet${names("pixel 171 is green")}</td><td class="level">${AMBER}2 tests, none proven yet${names("a pad", "the window")}</td>${NO_TEST}<td>${HOLLOW}never</td><td class="shots"><span class="mute">none</span></td></tr>`,
  ],
  [
    "only tests of the control",
    row("r-words", "Plain words", { catalog: 3 }),
    {},
    `<tr class="k-control">${what("Plain words", "r-words")}${NO_TEST}${NO_TEST}<td class="level">${AMBER}3 tests, not proven</td><td>${HOLLOW}never</td><td class="shots"></td></tr>`,
  ],
  ["one test of the control", row("r-words", "Plain words", { catalog: 1 }), {}, `<tr class="k-control">${what("Plain words", "r-words")}${NO_TEST}${NO_TEST}<td class="level">${AMBER}1 test, not proven</td><td>${HOLLOW}never</td><td class="shots"></td></tr>`],
  ["no test", row("f-cli", "Checks as commands", {}), {}, `<tr class="k-none">${what("Checks as commands", "f-cli")}${NO_TEST}${NO_TEST}${NO_TEST}<td>${HOLLOW}never</td><td class="shots"></td></tr>`],
  [
    "two pictures, each with the name of its test",
    row("f-panic", "Blackout", { app: ["a pad", "the window"], pictures: [PAD, WINDOW] }),
    {},
    `<tr class="k-e2e">${what("Blackout", "f-panic")}${NO_TEST}<td class="level">${AMBER}2 tests, none proven yet${names("a pad", "the window")}</td>${NO_TEST}<td>${HOLLOW}never</td><td class="shots">${shot(PAD, "a pad")}${shot(WINDOW, "the window")}</td></tr>`,
  ],
  [
    "a text: its first 15 lines, the count of the others and the file on the branch",
    row("f-trace", "The trace", { app: ["the trace"], evidence: [TRACE] }),
    { [TRACE]: `${Array.from({ length: 17 }, (_, at) => `line ${at + 1}`).join("\n")}\n` },
    `<tr class="k-e2e">${what("The trace", "f-trace")}${NO_TEST}<td class="level">${AMBER}1 test, none proven yet${names("the trace")}</td>${NO_TEST}<td>${HOLLOW}never</td><td class="shots"><details><summary>Text of the test: the trace</summary><pre>${Array.from({ length: 15 }, (_, at) => `line ${at + 1}`).join("\n")}</pre><p>2 more lines are in the file.</p><p><a href="https://github.com/o/r/blob/9f3c0de1/${TRACE}" target="_blank" rel="noopener">The file on the branch proof</a></p></details></td></tr>`,
  ],
  [
    "a text with one line more than the page shows",
    row("f-trace", "The trace", { app: ["the trace"], evidence: [TRACE] }),
    { [TRACE]: `${Array.from({ length: 16 }, () => "x").join("\n")}\n` },
    `<tr class="k-e2e">${what("The trace", "f-trace")}${NO_TEST}<td class="level">${AMBER}1 test, none proven yet${names("the trace")}</td>${NO_TEST}<td>${HOLLOW}never</td><td class="shots"><details><summary>Text of the test: the trace</summary><pre>${Array.from({ length: 15 }, () => "x").join("\n")}</pre><p>1 more line is in the file.</p><p><a href="https://github.com/o/r/blob/9f3c0de1/${TRACE}" target="_blank" rel="noopener">The file on the branch proof</a></p></details></td></tr>`,
  ],
  [
    "a short text with a sign of HTML",
    row("f-trace", "The trace", { app: ["the trace"], evidence: [TRACE] }),
    { [TRACE]: "a <b> & more\n" },
    `<tr class="k-e2e">${what("The trace", "f-trace")}${NO_TEST}<td class="level">${AMBER}1 test, none proven yet${names("the trace")}</td>${NO_TEST}<td>${HOLLOW}never</td><td class="shots"><details><summary>Text of the test: the trace</summary><pre>a &lt;b&gt; &amp; more</pre><p><a href="https://github.com/o/r/blob/9f3c0de1/${TRACE}" target="_blank" rel="noopener">The file on the branch proof</a></p></details></td></tr>`,
  ],
  [
    "a text that the branch does not hold is not shown",
    row("f-trace", "The trace", { app: ["the trace"], evidence: [TRACE] }),
    {},
    `<tr class="k-e2e">${what("The trace", "f-trace")}${NO_TEST}<td class="level">${AMBER}1 test, none proven yet${names("the trace")}</td>${NO_TEST}<td>${HOLLOW}never</td><td class="shots"><span class="mute">none</span></td></tr>`,
  ],
  [
    "signs of HTML in the text, the id, a test name and a picture path; code between backticks",
    row('r-<i>"', "A <b>press</b> & `Enter`", { engine: ['<script>"x"</script>'], app: ["it's"], pictures: ['a"b<c>.png'] }),
    {},
    `<tr class="k-e2e"><td class="what"><b>A &lt;b&gt;press&lt;/b&gt; &amp; <code>Enter</code></b><br><span class="mute">r-&lt;i&gt;&quot;</span></td><td class="level">${AMBER}1 test, none proven yet${names("&lt;script&gt;&quot;x&quot;&lt;/script&gt;")}</td><td class="level">${AMBER}1 test, none proven yet${names("it&#39;s")}</td>${NO_TEST}<td>${HOLLOW}never</td><td class="shots"><button type="button" class="shot" aria-pressed="false"><img data-pic="a&quot;b&lt;c&gt;.png" alt="Picture of the test: "></button></td></tr>`,
  ],
  [
    "a row of an older page: no list of texts",
    { id: "f-panic", text: "Blackout", engine: [], app: ["a pad"], pictures: [PAD], catalog: 0, light: "never" },
    {},
    `<tr class="k-e2e">${what("Blackout", "f-panic")}${NO_TEST}<td class="level">${AMBER}1 test, none proven yet${names("a pad")}</td>${NO_TEST}<td>${HOLLOW}never</td><td class="shots">${shot(PAD, "a pad")}</td></tr>`,
  ],
];
const GREEN = '<span class="lamp p-done"></span>';
const PLANTS = { sha: "abcdef0123456789abcdef0123456789abcdef01", url: "https://github.com/o/r/actions/runs/9" };
const MEANS =
  "A proven test passed first, and then failed when an adapter sent wrong bytes on purpose. So the test reads the bytes on the wire. It does not show that each claim of its row is checked in bytes.";
const cell = (text) => `<td class="level">${text}</td>`;
// [case, the tests of the engine, proven, not red, the cell of the engine]
const levelCases = [
  ["a proven test: the green lamp, and the commit of the plant run", ["one", "two", "three"], ["one"], ["two"], `${GREEN}1 of 3 tests proven, seen red at <code>abcdef01</code>${names(["one", "seen red"], ["two", "no plant turned it red"], "three")}`],
  ["each test proven", ["one"], ["one"], [], `${GREEN}1 of 1 test proven, seen red at <code>abcdef01</code>${names(["one", "seen red"])}`],
  ["no proven test, one did not run: the amber lamp", ["one", "two"], [], ["one"], `${AMBER}2 tests, none proven yet${names(["one", "no plant turned it red"], "two")}`],
  ["no plant turned a test red: the hollow lamp", ["one", "two"], [], ["one", "two"], `${HOLLOW}2 tests, no plant turned one red${names(["one", "no plant turned it red"], ["two", "no plant turned it red"])}`],
];
for (const [name, engine, proven, notRed, found] of levelCases) {
  test(`tab, a level after a plant run: ${name}`, () => {
    const one = row("f-ddp", "DDP output", { engine, proven: { engine: proven, app: [] }, notRed: { engine: notRed, app: [] } });
    const html = tab(proof({ rows: [one], plants: PLANTS }), {}, COMMIT);
    assert.equal(/<td class="level">.*?<\/td>/s.exec(html)[0], cell(found));
  });
}
test("tab, a level after a plant run: the app has its own states", () => {
  const one = row("f-ddp", "DDP output", { engine: ["one"], app: ["one"], proven: { engine: ["one"], app: [] }, notRed: { engine: [], app: ["one"] } });
  const html = tab(proof({ rows: [one], plants: PLANTS }), {}, COMMIT);
  assert.deepEqual(html.match(/<td class="level">.*?<\/td>/gs).slice(0, 2), [
    cell(`${GREEN}1 of 1 test proven, seen red at <code>abcdef01</code>${names(["one", "seen red"])}`),
    cell(`${HOLLOW}1 test, no plant turned one red${names(["one", "no plant turned it red"])}`),
  ]);
});

// [case, the plants of the page, the line below the numbers]
const plantRunCases = [
  ["a plant run", { plants: PLANTS }, `<p>The proof is from <a href="https://github.com/o/r/actions/runs/9" target="_blank" rel="noopener">the plant run</a> at <code>abcdef01</code>. ${MEANS}</p>`],
  ["a plant run on a desk: no link", { plants: { ...PLANTS, url: "" } }, `<p>The proof is from the plant run at <code>abcdef01</code>. ${MEANS}</p>`],
  ["no plant run", { plants: null }, "<p>No plant run yet: no test is proven.</p>"],
  ["a page of before the plant run: no key", {}, "<p>No plant run yet: no test is proven.</p>"],
];
for (const [name, more, line] of plantRunCases) {
  test(`tab, the plant run: ${name}`, () => assert.equal(body(proof(more))[2], line));
}
test("tab: the number of rows with a proven test counts a row with two proven tests one time", () => {
  const two = row("f-ddp", "DDP output", { engine: ["one", "two"], app: ["a pad"], proven: { engine: ["one", "two"], app: ["a pad"] } });
  const html = tab(proof({ rows: [two, row("f-panic", "Blackout", { engine: ["three"] })], plants: PLANTS }), {}, COMMIT);
  assert.ok(html.includes('<div class="num"><dt>With a proven test</dt><dd>1</dd></div>'));
});

test("tab: the legend names the three lamps", () => {
  assert.equal(
    body(proof())[4],
    `<p class="mute">${GREEN}A plant run proved a test. ${AMBER}A test names the row, and no plant run proved one yet. ${HOLLOW}No test, or no plant turned a test red. A click on a picture makes it large.</p>`,
  );
});

for (const [name, one, texts, line] of rowCases) {
  test(`tab, a row: ${name}`, () => {
    const html = tab(proof({ rows: [one], pictures: { ...SAVED, tests: TESTS } }), texts, COMMIT);
    assert.deepEqual(html.match(/<tr class="k-.*?<\/tr>/gs), [line]);
  });
}

test("tab: the numbers and the filter count the rows as the first line of the page does", () => {
  const list = [
    { id: "f-ddp", text: "DDP output" },
    { id: "f-panic", text: "Blackout" },
    { id: "r-words", text: "Plain words" },
    { id: "f-cli", text: "Checks as commands" },
    { id: "f-script", text: "Scripting" },
    { id: "f-engine", text: "DMX engine" },
  ];
  const tests = [
    { level: "engine", file: "pixels.rs", name: "pixel 171 is green", rows: ["f-ddp", "f-engine"] },
    { level: "app", file: SPEC, name: "a pad", rows: ["f-panic", "f-ddp"], hash: "h" },
    { level: "catalog", file: "pad.spec.ts", name: "a word", rows: ["r-words", "f-ddp"] },
  ];
  const plantRun = { sha: "abcdef0123456789", url: "", plants: ["ddp"], tests: [{ file: SPEC, name: "a pad", hash: "h", plants: ["ddp"] }] };
  const trial = { date: "2026-12-03", sha: "a".repeat(40), words: "It works" };
  const never = { state: "never" };
  const light = { "r-words": never, "f-panic": { state: "tried", ...trial }, "f-ddp": { state: "stale", ...trial }, "f-cli": never, "f-script": never, "f-engine": { state: "no test", ...trial } };
  assert.equal(
    table(list, tests, plantRun, light).split("\n")[0],
    "6 rows: 3 with an end-to-end test, 1 with only a test of the control, 2 with no test. 2 rows have a proven test. Real light: 1 row tried, 2 trials are stale.",
  );
  const lines = body(data(list, tests, [], [], RUN, { ...SAVED, tests: [seen("a pad", "passed", [PAD]), seen("the window", "passed")] }, plantRun, light));
  const number = (label, value) => `<div class="num"><dt>${label}</dt><dd>${value}</dd></div>`;
  assert.equal(
    lines[1],
    `<dl class="nums">${number("Rows", 6)}${number("With an end-to-end test", 3)}${number("With only a test of the control", 1)}${number("With no test", 2)}${number("With a proven test", 2)}${number("Tried on the real light", 1)}${number("Trials that are stale", 2)}${number("App tests with a picture", "1 of 2")}</dl>`,
  );
  assert.deepEqual(lines.slice(7, 11), [
    '<input type="radio" name="pf" id="pf-all" checked><label for="pf-all">All<b>6</b></label>',
    '<input type="radio" name="pf" id="pf-e2e"><label for="pf-e2e">With an end-to-end test<b>3</b></label>',
    '<input type="radio" name="pf" id="pf-control"><label for="pf-control">Only a test of the control<b>1</b></label>',
    '<input type="radio" name="pf" id="pf-none"><label for="pf-none">No test<b>2</b></label>',
  ]);
  assert.deepEqual(
    lines.filter((line) => line.startsWith("<tr class=")).map((line) => /^<tr class="(k-[a-z0-9]+)"/.exec(line)[1]),
    ["k-e2e", "k-e2e", "k-control", "k-none", "k-none", "k-e2e"],
  );
});

// [case, pictures, the line after the first line]
const olderCases = [
  ["the pictures are of the commit of the table", { ...SAVED, tests: [] }, '<dl class="nums">'],
  ["a run that did not pass keeps the pictures of an older commit", { ...SAVED, sha: "0a1b2c3d4e5f", tests: [] }, '<p class="bad">The pictures are older than the table: they are of <code>0a1b2c3d</code>, the last run that passed and brought them.</p>'],
  ["no pictures", null, '<dl class="nums">'],
];
for (const [name, pictures, start] of olderCases) {
  test(`tab, older pictures: ${name}`, () => assert.ok(body(proof({ pictures }))[1].startsWith(start)));
}

test("tab: a text gets no link when the run or the commit of the branch is not known", () => {
  const one = row("f-trace", "The trace", { app: ["the trace"], evidence: [TRACE] });
  for (const [run, commit] of [[{ url: "" }, COMMIT], [{}, ""]]) {
    const html = tab(proof({ ...run, rows: [one], pictures: { ...SAVED, tests: TESTS } }), { [TRACE]: "one line\n" }, commit);
    assert.match(html, /<pre>one line<\/pre><\/details>/);
  }
});

test("tab: a page with no pictures has no number for them", () => {
  assert.equal(body(proof())[1], '<dl class="nums"><div class="num"><dt>Rows</dt><dd>0</dd></div><div class="num"><dt>With an end-to-end test</dt><dd>0</dd></div><div class="num"><dt>With only a test of the control</dt><dd>0</dd></div><div class="num"><dt>With no test</dt><dd>0</dd></div><div class="num"><dt>With a proven test</dt><dd>0</dd></div><div class="num"><dt>Tried on the real light</dt><dd>0</dd></div><div class="num"><dt>Trials that are stale</dt><dd>0</dd></div></dl>');
});

// [case, rule, the line of the rule]
const ruleCases = [
  [
    "two checks and a planted break",
    { rule: "Code: `docs/coding.md`, read first.", checks: ["Cargo.toml", "scripts/check-layers.mjs"], seenRed: "an `unwrap()` in `rig`", open: "that the doc was read" },
    `<tr><td class="what">Code: <code>docs/coding.md</code>, read first.</td><td>${AMBER}<code>Cargo.toml</code><br><code>scripts/check-layers.mjs</code></td><td>an <code>unwrap()</code> in <code>rig</code></td><td>that the doc was read</td></tr>`,
  ],
  ["no check", { rule: "Words: looks, pads.", checks: [], seenRed: "", open: "all of it" }, `<tr><td class="what">Words: looks, pads.</td><td>${HOLLOW}no check</td><td></td><td>all of it</td></tr>`],
  ["a check that no planted break turned red", { rule: "Apache-2.0 only.", checks: ["deny.toml"], seenRed: "", open: "" }, `<tr><td class="what">Apache-2.0 only.</td><td>${AMBER}<code>deny.toml</code></td><td></td><td></td></tr>`],
  [
    "signs of HTML",
    { rule: 'A <rule> & "more"', checks: ["a<b>.mjs"], seenRed: "x < y", open: "`a<b>`" },
    `<tr><td class="what">A &lt;rule&gt; &amp; &quot;more&quot;</td><td>${AMBER}<code>a&lt;b&gt;.mjs</code></td><td>x &lt; y</td><td><code>a&lt;b&gt;</code></td></tr>`,
  ],
];
for (const [name, rule, line] of ruleCases) {
  test(`tab, a rule: ${name}`, () => assert.deepEqual(body(proof({ rules: [rule] })).filter((found) => found.startsWith('<tr><td class="what">')), [line]));
}

const WHERE = `<p>Pictures of <code>main</code> at <code>60f02244</code>, from the artifact <code>proof-screenshots</code> of ${LINK}the run that made them</a>.</p>`;
const HEAD = '<div class="scroll"><table><thead><tr><th>App test with no picture</th><th>Why</th></tr></thead><tbody>';
// [case, pictures of proof.json, the last part of the tab]
const pictureCases = [
  ["no pictures", null, "<p>This page has no pictures: no run that passed brought them here.</p>"],
  ["each test has a picture or a text", { ...SAVED, tests: TESTS }, `${WHERE}<p>2 of 3 app tests have a picture, 1 has a text.</p>`],
  [
    "a skipped test, a test with a reason, a test with no result, a test with no picture and no reason",
    { ...SAVED, tests: [seen("tap", "skipped"), seen("no <engine>", "passed", [], { why: "the test starts no window & no page" }), seen("hold", null), seen("fail", "failed"), seen("a pad", "passed", [PAD])] },
    `${WHERE}<p>1 of 5 app tests have a picture, 0 have a text.</p>${HEAD}<tr><td>${SPEC}: tap</td><td>skipped</td></tr><tr><td>${SPEC}: no &lt;engine&gt;</td><td>the test starts no window &amp; no page</td></tr><tr><td>${SPEC}: hold</td><td>no result in this run</td></tr><tr><td>${SPEC}: fail</td><td>the run gave no picture</td></tr></tbody></table></div>`,
  ],
  [
    "the tests of an older page have no text and no reason",
    { ...SAVED, tests: [{ file: SPEC, name: "window", status: "passed", pictures: [] }] },
    `${WHERE}<p>0 of 1 app tests have a picture, 0 have a text.</p>${HEAD}<tr><td>${SPEC}: window</td><td>the run gave no picture</td></tr></tbody></table></div>`,
  ],
  ["a local tree", { ...SAVED, of: "", sha: "", url: "", artifact: "", tests: [seen("a pad", "passed", [PAD])] }, "<p>Pictures of a local tree.</p><p>1 of 1 app tests have a picture, 0 have a text.</p>"],
];
for (const [name, pictures, part] of pictureCases) {
  test(`tab, the pictures: ${name}`, () => assert.equal(body(proof({ pictures })).at(-2), part));
}

// [case, the row of `proof.json`, the cell of the real light]
const TRIAL = { date: "2026-12-03", sha: "a".repeat(40), words: "Blackout works on both bars" };
const WHEN = "tried on 2026-12-03 at <code>aaaaaaaa</code>";
const lightCases = [
  ["never", { light: "never" }, `<td>${HOLLOW}never</td>`],
  ["tried: the green lamp, the day, the commit and the words", { light: "tried", tried: TRIAL }, `<td>${GREEN}${WHEN}<br><q>Blackout works on both bars</q></td>`],
  ["stale: the amber lamp, and what to do", { light: "stale", tried: TRIAL }, `<td>${AMBER}stale: ${WHEN}. The test files of this row are not the same as at that commit: try it again</td>`],
  ["a trial of a row with no end-to-end test today: the amber lamp, and why no new trial is possible", { light: "no test", tried: TRIAL }, `<td>${AMBER}stale: ${WHEN}. The row has no end-to-end test now: it needs one before a new trial</td>`],
  ["no test with no trial: the word as it is", { light: "no test" }, "<td>no test</td>"],
  ["the words of the owner are a text, never HTML", { light: "tried", tried: { ...TRIAL, words: "<b>on</b> & off" } }, `<td>${GREEN}${WHEN}<br><q>&lt;b&gt;on&lt;/b&gt; &amp; off</q></td>`],
  ["signs of HTML in the day and the commit", { light: "stale", tried: { ...TRIAL, date: "<i>", sha: "<&>" } }, `<td>${AMBER}stale: tried on &lt;i&gt; at <code>&lt;&amp;&gt;</code>. The test files of this row are not the same as at that commit: try it again</td>`],
  ["tried with no trial: the word as it is", { light: "tried" }, "<td>tried</td>"],
  ["stale with a trial of null: the word as it is", { light: "stale", tried: null }, "<td>stale</td>"],
  ["tried with a trial that has no words: the word as it is", { light: "tried", tried: { date: TRIAL.date, sha: TRIAL.sha } }, "<td>tried</td>"],
  ["tried with a trial that has no commit: the word as it is", { light: "tried", tried: { date: TRIAL.date, words: TRIAL.words } }, "<td>tried</td>"],
  ["stale with a trial that has no day: the word as it is", { light: "stale", tried: { sha: TRIAL.sha, words: TRIAL.words } }, "<td>stale</td>"],
  ["a word that the tab does not know, with a trial: the word as it is", { light: "soon", tried: TRIAL }, "<td>soon</td>"],
  ["never with a trial: never", { light: "never", tried: TRIAL }, `<td>${HOLLOW}never</td>`],
];
for (const [name, more, cell] of lightCases) {
  test(`tab, the real light: ${name}`, () => {
    const line = body(proof({ rows: [row("f-panic", "Blackout", more)] })).find((one) => one.startsWith("<tr class="));
    assert.equal(line, `<tr class="k-none">${what("Blackout", "f-panic")}${NO_TEST}${NO_TEST}${NO_TEST}${cell}<td class="shots"></td></tr>`);
  });
}
test("tab: the lamps of the real light and what the owner does, between the lamps of the tests and the filter", () => {
  assert.deepEqual(body(proof()).slice(5, 7), [
    `<p class="mute">In the column "Real light": ${GREEN}You tried the row. ${AMBER}Your trial is stale. ${HOLLOW}You never tried it.</p>`,
    "<p>Real light: tell the lead which row you tried and what you saw. The lead writes your words with <code>npm run tried</code>. A trial is stale when a test file of its row changed after it. A change in a helper file that tests share does not make it stale.</p>",
  ]);
});

test("tab: the parts in their order", () => {
  const lines = body(proof({ rows: [row("f-cli", "Checks as commands")], rules: [{ rule: "Words.", checks: [], seenRed: "", open: "all of it" }] }));
  assert.deepEqual(
    lines.map((line) => /^<(?:h2>[^<]+|[a-z0-9]+)/.exec(line)?.[0] ?? line),
    ["<p", "<dl", "<p", "<h2>Proof table", "<p", "<p", "<p", "<input", "<input", "<input", "<input", "<div", "<tr", "</tbody></table></div>", "<h2>Rules of AGENTS.md", "<p", "<div", "<tr", "</tbody></table></div>", "<h2>Pictures of the app tests", "<p", "</div>"],
  );
  assert.equal(tab(proof(), {}, COMMIT).split("\n")[0], '<div class="proof">');
});

// Each value of `proof.json` and each line of a text is a text for the tab, never HTML.
const SIGNS = `<"&'>`;
const SAFE = "&lt;&quot;&amp;&#39;&gt;";
const FULL = { rows: [row("f-trace", "The trace", { engine: ["an engine test"], app: ["the trace", "a pad"], pictures: [PAD], evidence: [TRACE], catalog: 2 })], rules: [{ rule: "A rule.", checks: ["a.mjs"], seenRed: "a break", open: "the rest" }] };
const withRow = (more) => ({ rows: [{ ...FULL.rows[0], ...more }] });
const withRule = (more) => ({ rules: [{ ...FULL.rules[0], ...more }] });
const withSaved = (more, test = {}) => ({ pictures: { ...SAVED, ...more, tests: [seen("a pad", "passed", [PAD]), seen("the trace", "passed", [], { evidence: [TRACE] }), seen("no window", "passed", [], test)] } });
// [the value, the change of the page, texts]
const signCases = [
  ["the text of a row", withRow({ text: SIGNS })],
  ["the id of a row", withRow({ id: SIGNS })],
  ["the name of an engine test", withRow({ engine: [SIGNS] })],
  ["the name of an app test", withRow({ app: [SIGNS] })],
  ["the path of a picture", withRow({ pictures: [SIGNS] })],
  ["the count of the catalog tests", withRow({ catalog: SIGNS })],
  ["the real light", withRow({ light: SIGNS })],
  ["the place of a text, in its link", { ...withRow({ evidence: [SIGNS] }), ...withSaved({}) }, { [SIGNS]: "one line\n" }],
  ["a line of a text", {}, { [TRACE]: `${SIGNS}\n` }],
  ["the name of the test of a picture", { pictures: { ...SAVED, tests: [seen(SIGNS, "passed", [PAD])] } }],
  ["the name of the test of a text", { pictures: { ...SAVED, tests: [seen(SIGNS, "passed", [], { evidence: [TRACE] })] } }, { [TRACE]: "one line\n" }],
  ["what the commit is", { of: SIGNS }],
  ["the commit", { sha: SIGNS }],
  ["the result", { result: SIGNS }],
  ["the link of the run", { url: `https://github.com/o/r/actions/runs/7${SIGNS}` }],
  ["what the commit of the pictures is", withSaved({ of: SIGNS })],
  ["the commit of the pictures", withSaved({ sha: SIGNS })],
  ["the artifact", withSaved({ artifact: SIGNS })],
  ["the link of the run of the pictures", withSaved({ url: `https://github.com/o/r/actions/runs/7${SIGNS}` })],
  ["the file of a test with no picture", withSaved({}, { file: SIGNS })],
  ["the name of a test with no picture", withSaved({}, { name: SIGNS })],
  ["the reason of a test with no picture", withSaved({}, { why: SIGNS })],
  ["the status of a test with no picture", withSaved({}, { status: "skipped", why: SIGNS }), {}, false],
  ["the name of a proven test", withRow({ engine: [SIGNS], proven: { engine: [SIGNS], app: [] } })],
  ["the commit of the plant run, in the line", { plants: { sha: SIGNS, url: "" } }],
  ["the commit of the plant run, in a cell", { ...withRow({ proven: { engine: ["an engine test"], app: [] } }), plants: { sha: SIGNS, url: "" } }],
  ["the link of the plant run", { plants: { sha: "abcdef01", url: `https://github.com/o/r/actions/runs/9${SIGNS}` } }],
  ["a rule", withRule({ rule: SIGNS })],
  ["a check", withRule({ checks: [SIGNS] })],
  ["a planted break", withRule({ seenRed: SIGNS })],
  ["what no check covers", withRule({ open: SIGNS })],
];
for (const [name, change, texts = { [TRACE]: "one line\n" }, shown = true] of signCases) {
  test(`tab, signs of HTML in ${name}`, () => {
    const html = tab(proof({ ...FULL, pictures: { ...SAVED, tests: TESTS }, ...change }), texts, COMMIT);
    assert.ok(!html.includes(SIGNS), "the signs are in the HTML as they came");
    assert.equal(html.includes(SAFE), shown);
  });
}

// [case, text, the result]
const parsedCases = [
  ["the page of a run", '{"rows":[],"rules":[],"sha":"60f0"}', { data: { rows: [], rules: [], sha: "60f0" } }],
  ["no file", null, { problem: "the branch proof has no proof.json" }],
  ["no rows", '{"rules":[]}', { problem: "proof.json of the branch proof has no rows or no rules" }],
  ["no rules", '{"rows":[]}', { problem: "proof.json of the branch proof has no rows or no rules" }],
  ["rows that are no list", '{"rows":{},"rules":[]}', { problem: "proof.json of the branch proof has no rows or no rules" }],
  ["the word null", "null", { problem: "proof.json of the branch proof has no rows or no rules" }],
];
for (const [name, text, result] of parsedCases) {
  test(`parsed: ${name}`, () => assert.deepEqual(parsed(text), result));
}
test("parsed: a text that is no JSON", () => assert.match(parsed("<html>").problem, /^proof\.json of the branch proof is no JSON: /));

// [case, rows, the places]
const placeCases = [
  ["no row", [], []],
  ["two rows show one text", [row("a", "A", { evidence: [TRACE] }), row("b", "B", { evidence: [TRACE, "evidence/b.txt"] })], [TRACE, "evidence/b.txt"]],
  ["a row of an older page", [{ id: "a", text: "A", engine: [], app: [], pictures: [], catalog: 0, light: "never" }], []],
];
for (const [name, rows, found] of placeCases) {
  test(`places: ${name}`, () => assert.deepEqual(places(proof({ rows })), found));
}

// [case, texts, the lines]
const lostTextCases = [
  ["each text is there", { [TRACE]: "a line\n", "evidence/b.txt": "" }, []],
  ["one is not there", { [TRACE]: null, "evidence/b.txt": "b\n" }, [`proof.json names the text ${TRACE}, and the branch proof does not hold it`]],
  ["no text", {}, []],
];
for (const [name, texts, lines] of lostTextCases) {
  test(`lostTexts: ${name}`, () => assert.deepEqual(lostTexts(texts), lines));
}

// [case, pictures of proof.json, names, the lines]
const pictureProblemCases = [
  ["pictures of a run", SAVED, [PAD, WINDOW], []],
  ["no picture and no pictures", null, [], []],
  ["no picture, a local tree", { ...SAVED, url: "" }, [], []],
  ["pictures and no pictures part", null, [PAD], ['proof.json names pictures and no run that made them: ""']],
  ["pictures and a link that names no run", { ...SAVED, url: "https://github.com/o/r" }, [PAD], ['proof.json names pictures and no run that made them: "https://github.com/o/r"']],
  ["a path that goes up", SAVED, [PAD, "../../package.json", "a/../../b.png"], ["proof.json names the picture ../../package.json, which is no path below the artifact", "proof.json names the picture a/../../b.png, which is no path below the artifact"]],
  ["a path from the root", SAVED, ["/etc/hosts"], ["proof.json names the picture /etc/hosts, which is no path below the artifact"]],
  ["two dots inside a name are no step up", SAVED, ["a..b/c.png"], []],
];
for (const [name, pictures, names, lines] of pictureProblemCases) {
  test(`pictureProblems: ${name}`, () => assert.deepEqual(pictureProblems(proof({ pictures }), names), lines));
}

// [case, names, found, the lines]
const lostPictureCases = [
  ["each is there", [PAD, WINDOW], [PAD, WINDOW], []],
  ["one is not there", [PAD, WINDOW], [PAD], [`proof.json names the picture ${WINDOW}, and the artifact does not hold it`]],
];
for (const [name, names, found, lines] of lostPictureCases) {
  test(`lostPictures: ${name}`, () => assert.deepEqual(lostPictures(names, found), lines));
}

// [case, rows, the pictures]
const namedCases = [
  ["no row", [], []],
  ["two rows show one picture", [row("a", "A", { pictures: [PAD, WINDOW] }), row("b", "B", { pictures: [PAD] })], [PAD, WINDOW]],
  ["a row with no picture", [row("a", "A")], []],
];
for (const [name, rows, found] of namedCases) {
  test(`named: ${name}`, () => assert.deepEqual(named(proof({ rows })), found));
}

// [case, names, found, missing]
const missingCases = [
  ["each is there", [PAD, WINDOW], [WINDOW, PAD], []],
  ["one is not there", [PAD, WINDOW], [PAD], [WINDOW]],
  ["no name", [], [PAD], []],
];
for (const [name, list, found, gone] of missingCases) {
  test(`missing: ${name}`, () => assert.deepEqual(missing(list, found), gone));
}

// [case, link, number]
const runCases = [
  ["the link of a run", "https://github.com/o/r/actions/runs/47007650201", "47007650201"],
  ["the link of an attempt", "https://github.com/o/r/actions/runs/47007650201/attempts/2", "47007650201"],
  ["a local tree", "", ""],
  ["another link", "https://github.com/o/r/pull/555", ""],
];
for (const [name, url, id] of runCases) {
  test(`runOf: ${name}`, () => assert.equal(runOf(url), id));
}

test("file: one line of JSON with the HTML and the pictures", () => {
  const text = file('<p class="a">x</p>', { [PAD]: "data:image/png;base64,AAAA" });
  assert.equal(text, `{"html":"<p class=\\"a\\">x</p>","pictures":{"${PAD}":"data:image/png;base64,AAAA"}}\n`);
});
