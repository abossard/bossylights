// Calculations for the proof table (#499): the rows of `docs/plan/requirements.md`, the row that each end-to-end
// test names, and the table. Text and data in, data and text out. No file, no process: `check-proof.mjs` and
// `write-proof.mjs` read and write.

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

// The tests of one Playwright config, from the JSON of `playwright test --list --reporter=json`.
// A test names its rows as tags: `test("...", { tag: "@f-panic" }, ...)`. dir: the config's testDir.
// A list with an error is refused: it can hide tests.
export function playwrightTests(json, dir, config) {
  if (json.errors?.length) throw new Error(`${config}: ${json.errors[0].message}`);
  const specs = (suite) => [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(specs)];
  return (json.suites ?? []).flatMap(specs).map((spec) => ({
    file: `${dir}/${spec.file}`,
    level: "app",
    name: spec.title,
    rows: spec.tags.map((tag) => tag.replace(/^@/, "")),
  }));
}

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

// One cell of a level. Until the plant run (#499 slice 3) no test has proven bytes, so no cell is green.
const cell = (tests) =>
  tests.length === 0 ? "no test" : `${tests.length} test${tests.length === 1 ? "" : "s"}, bytes not proven: ${tests.map((test) => test.name.replaceAll("|", "\\|")).join("; ")}`;

// The table as Markdown: one line for each row of the list, a level for each kind of test, "never" for the real light.
export function table(list, tests) {
  const of = (row, level) => tests.filter((test) => test.level === level && test.rows.includes(row.id));
  const lines = list.map((row) => `| ${row.id} | ${row.text} | ${cell(of(row, "engine"))} | ${cell(of(row, "app"))} | never |`);
  const tested = list.filter((row) => tests.some((test) => test.rows.includes(row.id))).length;
  return [
    `${list.length} rows: ${tested} with a test, ${list.length - tested} with no test.`,
    "",
    "| Row | What the owner gets | Engine: a command to bytes | App: a press in the window | Real light: the owner tried it |",
    "|---|---|---|---|---|",
    ...lines,
  ].join("\n");
}
