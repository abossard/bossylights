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

// The tests of one results file: [{ file, name, status, pictures }]. dir: the config's testDir, as in `playwrightTests`.
// folder: the output folder on the machine of the run. status: the word of the last result of the test.
// pictures: the screenshots of that result, as paths below the folder. A test that did not start has no result: it is not here.
export function results(json, dir, folder) {
  return (json.suites ?? []).flatMap(specs).flatMap((spec) => {
    const last = spec.tests.flatMap((test) => test.results).at(-1);
    if (!last) return [];
    const shots = last.attachments.filter((file) => file.name === "screenshot" && file.path?.startsWith(`${folder}/`));
    return [{ file: `${dir}/${spec.file}`, name: spec.title, status: last.status, pictures: shots.map((file) => file.path.slice(folder.length + 1)) }];
  });
}

const sameTest = (one) => (other) => one.file === other.file && one.name === other.name;

// Each app test of the list with its result: [{ file, name, status, pictures }]. status is null when the run has no
// result for the test. found: the lines of `results` of each app config.
export const appTests = (tests, found) =>
  tests
    .filter((test) => test.level === "app")
    .map((test) => ({ file: test.file, name: test.name, status: null, pictures: [], ...found.find(sameTest(test)) }));

// The pictures that the page names: { of, sha, url, artifact, tests }, or null. A run that passed names its own.
// A run that did not pass keeps the pictures of the page before it: those of the last run that passed. So does a run
// that passed when CI did not bring its results files (brought: the download of the artifact passed).
// A local tree names the files of its output folder. before: the `pictures` of the page before, when it had them.
export function pictures(run, tests, before, brought) {
  if (run.result === "success" && brought) return { of: run.of, sha: run.sha, url: run.url, artifact: ARTIFACT, tests };
  if (run.result) return before ?? null;
  return tests.some((test) => test.status !== null) ? { of: "", sha: "", url: "", artifact: "", tests } : null;
}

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

// One cell of a level. Until the plant run (#499 slice 3) no test is proven, so no cell is green.
const count = (tests) => `${tests.length} test${tests.length === 1 ? "" : "s"}`;
const escaped = (text) => text.replaceAll("|", "\\|");
const named = (tests) => (tests.length === 0 ? "no test" : `${count(tests)}, bytes not proven: ${tests.map((test) => escaped(test.name)).join("; ")}`);
// A catalog test sends no bytes, and the catalog has hundreds of tests: the cell holds the count only.
const counted = (tests) => (tests.length === 0 ? "no test" : `${count(tests)}, not proven`);

// The table as Markdown: one line for each row of the list, a column for each level, "never" for the real light.
// The first line counts a row as end to end only when an engine test or an app test names it.
export function table(list, tests) {
  const of = (row, ...levels) => tests.filter((test) => levels.includes(test.level) && test.rows.includes(row.id));
  const lines = list.map((row) => `| ${row.id} | ${row.text} | ${named(of(row, "engine"))} | ${named(of(row, "app"))} | ${counted(of(row, "catalog"))} | never |`);
  const endToEnd = list.filter((row) => of(row, "engine", "app").length > 0);
  const controlOnly = list.filter((row) => !endToEnd.includes(row) && of(row, "catalog").length > 0);
  return [
    `${list.length} rows: ${endToEnd.length} with an end-to-end test, ${controlOnly.length} with only a test of the control, ${list.length - endToEnd.length - controlOnly.length} with no test.`,
    "",
    "| Row | What the owner gets | Engine: a command to bytes | App: a press in the window | Controls: a control alone, no engine | Real light: the owner tried it |",
    "|---|---|---|---|---|---|",
    ...lines,
  ].join("\n");
}

// The two tables as one text: `npm run proof` prints it, and the page holds it.
export const tables = (proofTable, rulesTable) => `${proofTable}\n\n## Rules of \`AGENTS.md\`\n\n${rulesTable}`;

function pictureCell({ status, pictures: files }) {
  if (files.length > 0) return files.map((file) => `\`${file}\``).join("<br/>");
  if (status === null) return "none: no result in this run";
  return status === "skipped" ? "none: skipped" : "none: the run gave no picture";
}

// The section of the page about the pictures, as Markdown: where the files are, how many tests have one, and a line
// for each app test. saved: the result of `pictures`. tests: the tests of the list, for the rows that a test names today.
export function picturesTable(saved, tests) {
  if (!saved) return "This page has no pictures: no run that passed brought them here.";
  const where = saved.url
    ? `Pictures of ${saved.of} at \`${saved.sha.slice(0, 8)}\`. The files are in the artifact \`${saved.artifact}\` of [the run that made them](${saved.url}).`
    : `Pictures of a local tree. The files are in \`${OUTPUT}/\`.`;
  const withOne = saved.tests.filter((test) => test.pictures.length > 0).length;
  const rowsOf = (test) => tests.find(sameTest(test))?.rows.join(", ") ?? "";
  return [
    where,
    "",
    `${withOne} of ${saved.tests.length} app tests have a picture of the page at the end of the test. A picture shows the page in Chromium. No picture shows the app window: Playwright cannot see it.`,
    "",
    "| App test | Rows | Picture |",
    "|---|---|---|",
    ...saved.tests.map((test) => `| ${test.file}: ${escaped(test.name)} | ${rowsOf(test)} | ${pictureCell(test)} |`),
  ].join("\n");
}

// What `proof.json` holds: the run, each row of the list with its tests and the pictures of its app tests, the rows of
// the rules table in the order of `AGENTS.md`, and the pictures. run: { of, sha, result, url }: what the commit is
// ("`main`", or the merge commit of a pull request), the commit, the result of the job `test` and the link of the run.
// saved: the result of `pictures`.
export function data(list, tests, rules, ruleRows, run, saved) {
  const naming = (row, level) => tests.filter((test) => test.level === level && test.rows.includes(row.id));
  const names = (row, level) => naming(row, level).map((test) => test.name);
  const shots = (row) => naming(row, "app").flatMap((test) => saved?.tests.find(sameTest(test))?.pictures ?? []);
  return {
    ...run,
    rows: list.map((row) => ({ id: row.id, text: row.text, engine: names(row, "engine"), app: names(row, "app"), pictures: shots(row), catalog: names(row, "catalog").length, light: "never" })),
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

// The page for the owner, as Markdown: what the run says, the two tables, then the text of `picturesTable`.
export const page = (proofTable, rulesTable, run, picturesText) =>
  ["# Bossylights: what works, with proof", "", ran(run), "", "## Proof table", "", tables(proofTable, rulesTable), "", "## Pictures of the app tests", "", picturesText, ""].join("\n");
