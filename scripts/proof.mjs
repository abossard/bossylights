// Calculations for the proof table (#499): the rows of `docs/plan/requirements.md`, the row that each end-to-end
// test names, and the table. Text and data in, data and text out. No file, no process: `check-proof.mjs`,
// `check-proof-count.mjs` and `print-proof.mjs` read and write.

export const LIST = "docs/plan/requirements.md";
const TABLE_ROW = /^\| (r-[a-z0-9-]+) \| ([^|]+) \|/;
const LIST_ROW = /^- \*\*([ft]-[a-z0-9-]+)(?: \([A-Z, ]+\))?\*\* ?(.*)$/;

// The rows of the list, in its order: [{ id, text }]. An id twice is refused.
export function rows(text) {
  const found = text.split("\n").flatMap((line) => {
    const row = TABLE_ROW.exec(line) ?? LIST_ROW.exec(line);
    return row ? [{ id: row[1], text: row[2].trim() }] : [];
  });
  const twice = found.find((row, i) => found.findIndex((other) => other.id === row.id) < i);
  if (twice) throw new Error(`${LIST}: ${twice.id} is in the list twice`);
  return found;
}

const ATTRIBUTE = /^\s*#\[/;
const TEST_ATTRIBUTE = /^\s*#\[(tokio::)?test\b/;
const PROVES = /^\s*\/\/ proves: (.+)$/;
const FUNCTION = /^\s*(?:pub )?(?:async )?fn (\w+)/;

// The tests of one Rust file. A test names its rows in a line `// proves: f-panic` directly above its attributes.
export function rustTests(file, source) {
  const lines = source.split("\n");
  return lines.flatMap((line, at) => {
    if (!TEST_ATTRIBUTE.test(line)) return [];
    let top = at;
    while (top > 0 && ATTRIBUTE.test(lines[top - 1])) top -= 1;
    let end = at + 1;
    while (end < lines.length && ATTRIBUTE.test(lines[end])) end += 1;
    const proves = PROVES.exec(lines[top - 1] ?? "")?.[1] ?? "";
    return [{ file, level: "engine", name: FUNCTION.exec(lines[end] ?? "")?.[1], rows: proves.split(",").map((row) => row.trim()).filter(Boolean) }];
  });
}

// The Playwright configs that the proof table reads.
export const CONFIGS = ["playwright.config.ts", "playwright.shell.config.ts", "ui/src/catalog/playwright.config.ts"];

// The level of the tests of a config: the catalog has no engine, each other config starts the app.
export const levelOf = (config) => (config.startsWith("ui/src/catalog/") ? "catalog" : "app");

// What stops the check: a Playwright config of the repository that the table does not read. Its tests would name no row.
// A config under `spikes/` is a trial that `npm test` never runs: it is no suite.
export const unreadConfigs = (files) =>
  files.filter((file) => !CONFIGS.includes(file) && !file.startsWith("spikes/")).map((file) => `${file}: the proof table does not read this Playwright config`);

// Each test call of a Playwright JSON, in its order: the list and the results file have the same suites.
const specs = (suite) => [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(specs)];

// The tests of one Playwright config, from the JSON of `playwright test --list --reporter=json`.
// A test names its rows as tags: `test("...", { tag: "@f-panic" }, ...)`. dir: the config's testDir.
// level: the level of `levelOf`. A list with an error is refused: it can hide tests.
export function playwrightTests(json, dir, config, level) {
  if (json.errors?.length) throw new Error(`${config}: ${json.errors[0].message}`);
  return (json.suites ?? []).flatMap(specs).map((spec) => ({
    file: `${dir}/${spec.file}`,
    level,
    name: spec.title,
    rows: spec.tags.map((tag) => tag.replace(/^@/, "")),
  }));
}

// The results file that the `json` reporter of each app config writes. The configs name the same paths.
export const RESULTS = { "playwright.config.ts": "test-results/results.json", "playwright.shell.config.ts": "test-results/shell/results.json" };
// The output folder of the app tests. CI saves its pictures and results files as the artifact of the run.
export const OUTPUT = "test-results";
export const ARTIFACT = "proof-screenshots";

// The annotation of a test that cannot have a picture. Its description says why, and the page shows it.
const NO_PICTURE = "no-picture";

// The tests of one results file: [{ file, name, status, pictures, evidence, why }]. dir: the config's testDir, as in
// `playwrightTests`. folder: the output folder on the machine of the run. status: the word of the last result of the test.
// pictures, evidence: the screenshots and the texts of that result, as paths below the folder. why: the reason that the
// test gives for no picture, or "". A test that did not start has no result: it is not here.
export function results(json, dir, folder) {
  return (json.suites ?? []).flatMap(specs).flatMap((spec) => {
    const last = spec.tests.flatMap((test) => test.results).at(-1);
    if (!last) return [];
    const named = (name) => last.attachments.filter((file) => file.name === name && file.path?.startsWith(`${folder}/`)).map((file) => file.path.slice(folder.length + 1));
    const why = spec.tests.flatMap((test) => test.annotations).find((note) => note.type === NO_PICTURE)?.description ?? "";
    return [{ file: `${dir}/${spec.file}`, name: spec.title, status: last.status, pictures: named("screenshot"), evidence: named("evidence"), why }];
  });
}

// True for the same test: a test is known by its file and its name.
export const sameTest = (one) => (other) => one.file === other.file && one.name === other.name;

// Each app test of the list with its result: the lines of `results`. status is null when the run has no
// result for the test. found: the lines of `results` of each app config.
export const appTests = (tests, found) =>
  tests
    .filter((test) => test.level === "app")
    .map((test) => ({ file: test.file, name: test.name, status: null, pictures: [], evidence: [], why: "", ...found.find(sameTest(test)) }));

// The tests, each text with its place on the page: `evidence/<file and name of the test>.txt`, with only `a` to `z`,
// `0` to `9`, `.` and `-`. A place that is taken gets the next free number.
export function onPage(tests) {
  const taken = new Set();
  const free = (base) => {
    let place = `${base}.txt`;
    for (let next = 2; taken.has(place); next += 1) place = `${base}-${next}.txt`;
    taken.add(place);
    return place;
  };
  const base = (test) => `evidence/${`${test.file}-${test.name}`.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-|-$/g, "")}`;
  return tests.map((test) => ({ ...test, evidence: test.evidence.map(() => free(base(test))) }));
}

// What the page script copies: [{ from, to }]. from: the text in the output folder. to: its place below the page folder.
// tests: the lines of `appTests`. placed: the result of `onPage` for them.
export const copies = (tests, placed) => tests.flatMap((test, at) => test.evidence.map((from, n) => ({ from: `${OUTPUT}/${from}`, to: placed[at].evidence[n] })));

// The head of a text: { head: its first `count` lines, more: how many more lines the text holds }.
export function headOf(text, count) {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return { head: lines.slice(0, count), more: Math.max(0, lines.length - count) };
}

// The head of a text as a code block of Markdown: its first `count` lines, and how many more the file holds.
// The fence is longer than each run of backticks in the lines, so no line can end the block.
export function firstLines(text, count) {
  const { head, more } = headOf(text, count);
  const fence = "`".repeat(Math.max(3, ...head.flatMap((line) => line.match(/`+/g) ?? []).map((run) => run.length + 1)));
  return [`${fence}text`, ...head, fence, ...(more > 0 ? ["", `${more} more ${more === 1 ? "line is" : "lines are"} in the file.`] : [])].join("\n");
}

// The pictures that the page names: { of, sha, url, artifact, tests }, or null. A run that passed names its own.
// A run that did not pass keeps the pictures of the page before it: those of the last run that passed. So does a run
// that passed when CI did not bring its results files (brought: the download of the artifact passed).
// A local tree names the files of its output folder. before: the `pictures` of the page before, when it had them.
export function pictures(run, tests, before, brought) {
  if (namesThisRun(run, tests, brought)) return run.result ? { of: run.of, sha: run.sha, url: run.url, artifact: ARTIFACT, tests } : { of: "", sha: "", url: "", artifact: "", tests };
  return run.result ? (before ?? null) : null;
}

// True when the page names the pictures and the texts of this run: a run of CI that passed and brought its results
// files, or a local tree with a result. Then the page script puts the texts of this run in place of the older ones.
export const namesThisRun = (run, tests, brought) => (run.result ? run.result === "success" && brought : tests.some((test) => test.status !== null));

// The `pictures` of a page that an older run wrote, or undefined: no page, a page with no pictures, a text that is no JSON.
export function picturesBefore(text) {
  try {
    const saved = JSON.parse(text ?? "null")?.pictures;
    return Array.isArray(saved?.tests) ? saved : undefined;
  } catch {
    return undefined;
  }
}

// What stops the page script: an app test with no result in a run that passed and brought its results files.
// The reader did not find the results file that a config wrote. A download that failed stops nothing: the page
// keeps the older pictures and names their commit.
export const pictureProblems = (run, tests, brought) =>
  run.result === "success" && brought ? tests.filter((test) => test.status === null).map((test) => `${test.file}: ${test.name} has no result in a run that passed`) : [];

// What stops the check: a source with no test, a test that names no row, and a name that is no row of the list.
// sources: [{ source, tests }], one for each place that tests come from.
export function problems(list, sources) {
  const known = new Set(list.map((row) => row.id));
  return sources.flatMap(({ source, tests }) =>
    tests.length === 0
      ? [`${source}: no test found`]
      : tests.flatMap((test) =>
          test.rows.length === 0
            ? [`${test.file}: ${test.name} names no row of ${LIST}`]
            : test.rows.filter((row) => !known.has(row)).map((row) => `${test.file}: ${test.name} names ${row}, which is no row of ${LIST}`),
        ),
  );
}

// The names that `cargo test --test scenarios -- --list` prints, one for each test: "pixels::pixel_171_is_green".
export function listedTests(text) {
  return text.split("\n").flatMap((line) => /^(\S+): test$/.exec(line)?.[1] ?? []);
}

// The names of `names` that `others` does not hold. A name that is there more often counts for each time more.
const notIn = (names, others) =>
  names.filter((name, at) => names.slice(0, at + 1).filter((same) => same === name).length > others.filter((same) => same === name).length);

// What stops the count check: a scenario test that cargo lists and the scan of the source did not find (a macro made it,
// or it is in a file outside the scenario folder), or one that the scan found and cargo does not list (no `mod` line
// names its file). One line, or none. scanned: the tests of `rustTests`. listed: the names of `listedTests`.
// A test is known by its function name: `scenarios.rs` names its module, the file does not.
export function countProblems(source, scanned, listed) {
  const found = scanned.map((test) => test.name ?? `a test with no function name in ${test.file}`);
  const run = listed.map((name) => name.split("::").at(-1));
  const parts = [["Not found by the scan", notIn(run, found)], ["Not listed by cargo", notIn(found, run)]].filter(([, names]) => names.length > 0);
  if (parts.length === 0) return [];
  const scan = `the scan finds ${found.length} test${found.length === 1 ? "" : "s"}, cargo lists ${run.length}.`;
  return [[`${source}: ${scan}`, ...parts.map(([what, names]) => `${what}: ${names.join(", ")}.`)].join(" ")];
}

// What the last plant run saw: { sha, url, plants, tests }. `plants-run.mjs` writes it. null: the page has no such
// file. { problem }: the file is not readable. text: the content of `seen-red.json` on the page, or null.
export function seenBefore(text) {
  if (text === null) return null;
  const whole = (test) => [test?.file, test?.name, test?.hash].every((value) => typeof value === "string") && Array.isArray(test.plants);
  try {
    const seen = JSON.parse(text);
    if (typeof seen?.sha === "string" && typeof seen.url === "string" && Array.isArray(seen.tests) && seen.tests.every(whole)) return seen;
  } catch {
    // The same answer as for a file of another shape.
  }
  return { problem: "`seen-red.json` of the branch is not readable: no test is proven." };
}

// What the plant run says about a test: "proven" (it passed on the clean tree and failed under a plant), "not red"
// (it passed under each plant), or "not run" (the run does not hold the test as it is today). seen: the result of
// `seenBefore`.
export function stateOf(test, seen) {
  const found = (seen?.tests ?? []).find((one) => sameTest(test)(one) && one.hash === test.hash);
  if (!found) return "not run";
  return found.plants.length > 0 ? "proven" : "not red";
}

// The words of a state in a cell.
export const stateWords = (state, seen) => (state === "proven" ? `seen red at ${seen.sha.slice(0, 8)}` : state === "not red" ? "no plant turned it red" : "not run under the plants yet");

// One cell of a level: each test with what the plant run says about it.
const count = (tests) => `${tests.length} test${tests.length === 1 ? "" : "s"}`;
const escaped = (text) => text.replaceAll("|", "\\|");
const provenIn = (tests, seen) => tests.filter((test) => stateOf(test, seen) === "proven");
const named = (tests, seen) =>
  tests.length === 0
    ? "no test"
    : `${count(tests)}, ${provenIn(tests, seen).length} proven: ${tests.map((test) => `${escaped(test.name)} (${stateWords(stateOf(test, seen), seen)})`).join("; ")}`;
// A catalog test sends no bytes, and the catalog has hundreds of tests: the cell holds the count only.
const counted = (tests) => (tests.length === 0 ? "no test" : `${count(tests)}, not proven`);

// What tests a row has: "end to end" when an engine test or an app test names it, "control" when only a test of
// the catalog does, or "none". endToEnd, control: how many tests of that kind name the row.
export const kindOf = (endToEnd, control) => (endToEnd > 0 ? "end to end" : control > 0 ? "control" : "none");

// What the owner does to fill the column of the real light, and what makes a trial stale. The page and the tab show it.
export const LIGHT_MEANS =
  "Real light: tell the lead which row you tried and what you saw. The lead writes your words with `npm run tried`. A trial is stale when a test file of its row changed after it. A change in a helper file that tests share does not make it stale.";
// What a stale trial asks of the owner.
export const STALE_MEANS = "The test files of this row are not the same as at that commit: try it again";
// Why a trial of a row that lost each end-to-end test is old, and why the owner cannot try the row again yet.
export const NO_TEST_MEANS = "The row has no end-to-end test now: it needs one before a new trial";

const trial = (light) => `tried on ${light.date} at ${light.sha.slice(0, 8)}`;

// The owner's words as a code span of a Markdown table: letter for letter on the page. GitHub reads no sign in a
// code span, and makes no link and no emoji there. The fence is one backtick longer than each run of backticks
// in the words. A space on each side keeps a backtick, or a space, at an end of the words apart from the fence.
// A bar gets a backslash: the table takes it away again.
function asCode(words) {
  const fence = "`".repeat(Math.max(0, ...(words.match(/`+/g) ?? []).map((run) => run.length)) + 1);
  const pad = /^[` ]|[` ]$/.test(words) ? " " : "";
  return `${fence}${pad}${words.replaceAll("|", "\\|")}${pad}${fence}`;
}

// The cell of the page for the real light of a row. light: one value of `lights` of `tried.mjs`.
export function lightWords(light) {
  if (light.state === "tried") return `${trial(light)}: ${asCode(light.words)}`;
  if (light.state === "stale") return `stale: ${trial(light)}. ${STALE_MEANS}`;
  if (light.state === "no test") return `stale: ${trial(light)}. ${NO_TEST_MEANS}`;
  return "never";
}

// The real light of a row. A row with no key is a fault of the caller, not a state.
function lightIn(light, row) {
  if (!Object.hasOwn(light, row.id)) throw new Error(`${row.id}: the caller gave no state of the real light`);
  return light[row.id];
}

// The table as Markdown: one line for each row of the list, a column for each level and for the real light.
// seen: the result of `seenBefore`. light: the result of `lights` of `tried.mjs`.
export function table(list, tests, seen, light) {
  const of = (row, ...levels) => tests.filter((test) => levels.includes(test.level) && test.rows.includes(row.id));
  const lines = list.map(
    (row) => `| ${row.id} | ${row.text} | ${named(of(row, "engine"), seen)} | ${named(of(row, "app"), seen)} | ${counted(of(row, "catalog"))} | ${lightWords(lightIn(light, row))} |`,
  );
  const kinds = list.map((row) => kindOf(of(row, "engine", "app").length, of(row, "catalog").length));
  const how = (kind) => kinds.filter((one) => one === kind).length;
  const proven = list.filter((row) => provenIn(of(row, "engine", "app"), seen).length > 0).length;
  const inLight = (state) => list.filter((row) => light[row.id].state === state).length;
  const tried = inLight("tried");
  const stale = inLight("stale") + inLight("no test");
  return [
    `${list.length} rows: ${how("end to end")} with an end-to-end test, ${how("control")} with only a test of the control, ${how("none")} with no test. ${proven} ${proven === 1 ? "row has" : "rows have"} a proven test. Real light: ${tried} ${tried === 1 ? "row" : "rows"} tried, ${stale} ${stale === 1 ? "trial is" : "trials are"} stale.`,
    "",
    LIGHT_MEANS,
    "",
    "| Row | What the owner gets | Engine: a command to bytes | App: a press in the window | Controls: a control alone, no engine | Real light: the owner tried it |",
    "|---|---|---|---|---|---|",
    ...lines,
  ].join("\n");
}

// The two tables as one text: `npm run proof` prints it, and the page holds it.
export const tables = (proofTable, rulesTable) => `${proofTable}\n\n## Rules of \`AGENTS.md\`\n\n${rulesTable}`;

// How many lines of a text the page shows.
export const TEXT_LINES = 15;
// A test of a page that an older run wrote can have no texts.
const textsOf = (test) => test.evidence ?? [];

// Why a test has no picture and no text.
export function noPicture(test) {
  if (test.status === null) return "no result in this run";
  if (test.status === "skipped") return "skipped";
  return test.why || "the run gave no picture";
}

function pictureCell(test) {
  const shown = [...test.pictures.map((file) => `\`${file}\``), ...textsOf(test).map((file) => `text: [${file}](${file})`)];
  return shown.length > 0 ? shown.join("<br/>") : `none: ${escaped(noPicture(test))}`;
}

// How many app tests have a picture, and how many have a text. saved: the result of `pictures`.
export function pictureCount(saved) {
  const withOne = saved.tests.filter((test) => test.pictures.length > 0).length;
  const withText = saved.tests.filter((test) => textsOf(test).length > 0).length;
  return `${withOne} of ${saved.tests.length} app tests have a picture, ${withText} ${withText === 1 ? "has" : "have"} a text.`;
}

// The section of the page about the pictures, as Markdown: where the files are, how many tests have one, a line
// for each app test, and the first lines of each text. saved: the result of `pictures`. tests: the tests of the list,
// for the rows that a test names today. texts: { place: text } for each text of the page that the page folder holds.
export function picturesTable(saved, tests, texts) {
  if (!saved) return "This page has no pictures: no run that passed brought them here.";
  const where = saved.url
    ? `Pictures of ${saved.of} at \`${saved.sha.slice(0, 8)}\`. The files are in the artifact \`${saved.artifact}\` of [the run that made them](${saved.url}).`
    : `Pictures of a local tree. The files are in \`${OUTPUT}/\`.`;
  const rowsOf = (test) => tests.find(sameTest(test))?.rows.join(", ") ?? "";
  const blocks = saved.tests.flatMap((test) =>
    textsOf(test)
      .filter((file) => Object.hasOwn(texts, file))
      .flatMap((file) => ["", `### Text of ${test.file}: ${test.name}`, "", `The first lines of [${file}](${file}):`, "", firstLines(texts[file], TEXT_LINES)]),
  );
  return [
    where,
    "",
    `${pictureCount(saved)} A picture shows the page in Chromium at the end of the test, or the app window on the Linux runner before the test stops the app.`,
    "",
    "| App test | Rows | Picture |",
    "|---|---|---|",
    ...saved.tests.map((test) => `| ${test.file}: ${escaped(test.name)} | ${rowsOf(test)} | ${pictureCell(test)} |`),
    ...blocks,
  ].join("\n");
}

// What `proof.json` holds: the run, each row of the list with its tests and the pictures and texts of its app tests, the rows of
// the rules table in the order of `AGENTS.md`, and the pictures. run: { of, sha, result, url }: what the commit is
// ("`main`", or the merge commit of a pull request), the commit, the result of the job `test` and the link of the run.
// saved: the result of `pictures`. seen: the result of `seenBefore`. plants: the commit and the link of the plant run,
// or null. proven, notRed: the names of the tests of the row in that state, for each level. A test in neither did
// not run under the plants as it is today. light: the result of `lights` of `tried.mjs`. A row has its state as
// `light`, and the day, the commit and the words of the owner's trial as `tried`, or null for a row never tried.
export function data(list, tests, rules, ruleRows, run, saved, seen, light) {
  const trialOf = ({ state, date, sha, words }) => (state === "never" ? null : { date, sha, words });
  const naming = (row, level) => tests.filter((test) => test.level === level && test.rows.includes(row.id));
  const names = (row, level) => naming(row, level).map((test) => test.name);
  const inState = (row, state) => Object.fromEntries(["engine", "app"].map((level) => [level, naming(row, level).filter((test) => stateOf(test, seen) === state).map((test) => test.name)]));
  const files = (row, kind) => naming(row, "app").flatMap((test) => saved?.tests.find(sameTest(test))?.[kind] ?? []);
  return {
    ...run,
    plants: seen && !seen.problem ? { sha: seen.sha, url: seen.url } : null,
    rows: list.map((row) => ({
      id: row.id,
      text: row.text,
      engine: names(row, "engine"),
      app: names(row, "app"),
      proven: inState(row, "proven"),
      notRed: inState(row, "not red"),
      pictures: files(row, "pictures"),
      evidence: files(row, "evidence"),
      catalog: names(row, "catalog").length,
      light: lightIn(light, row).state,
      tried: trialOf(lightIn(light, row)),
    })),
    rules: rules.flatMap((rule) => ruleRows.filter((row) => row.rule === rule)),
    pictures: saved,
  };
}

// The first line of the page: a red run must not read as proof.
function ran({ of, sha, result, url }) {
  if (!result) return "A local tree: no run of CI made this page.";
  const commit = `${of} at \`${sha.slice(0, 8)}\`.`;
  return result === "success"
    ? `${commit} Each test in the proof table passed in [this run](${url}).`
    : `${commit} **\`npm test\` did not pass in [this run](${url}): ${result}.** The table shows which tests name a row, not that they pass.`;
}

// What "proven" shows, and what it does not show.
export const PROVEN_MEANS =
  "A proven test passed first, and then failed when an adapter sent wrong bytes on purpose. So the test reads the bytes on the wire. It does not show that each claim of its row is checked in bytes.";

// The line of the page about the plant run. seen: the result of `seenBefore`. tests: the tests of the list.
export function plantsLine(seen, tests) {
  if (!seen) return "No plant run yet: no test is proven.";
  if (seen.problem) return seen.problem;
  const proven = provenIn(tests, seen).length;
  const where = seen.url.startsWith("https://") ? `[the plant run](${seen.url})` : "the plant run";
  return `${proven} ${proven === 1 ? "test of this page is" : "tests of this page are"} proven, by ${where} at \`${seen.sha.slice(0, 8)}\`. ${PROVEN_MEANS}`;
}

// The page for the owner, as Markdown: what the run says, the line of `plantsLine`, the two tables, then the text
// of `picturesTable`.
export const page = (proofTable, rulesTable, run, picturesText, plantsText) =>
  ["# Bossylights: what works, with proof", "", ran(run), "", plantsText, "", "## Proof table", "", tables(proofTable, rulesTable), "", "## Pictures of the app tests", "", picturesText, ""].join("\n");
