// Calculations for the rules table (#499): the rule bullets of `AGENTS.md`, the rows of `docs/agents/rules.md` that
// pair each rule with the checks that enforce it, what stops the check, and the table. Text and data in, data and
// text out. No file, no process: `rules-read.mjs` reads.
import { suitesOf } from "./verify.mjs";

export const AGENTS = "AGENTS.md";
export const RULES = "docs/agents/rules.md";
const SECTION = "## Rules";

// The rules: the text of each bullet in the section "Rules" of `AGENTS.md`, without its "- ".
// A rule is one line. Another list form, a nested bullet or a line that goes on is refused: it would hide a rule.
export function bullets(agentsText) {
  const lines = agentsText.split("\n");
  const start = lines.indexOf(SECTION);
  if (start < 0) throw new Error(`${AGENTS} has no section "${SECTION}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## "));
  const section = rest.slice(0, end < 0 ? rest.length : end).filter((line) => line.trim() !== "");
  const other = section.find((line) => !line.startsWith("- "));
  if (other !== undefined) throw new Error(`${AGENTS}: a rule is one line that starts with "- ": ${other}`);
  if (section.length === 0) throw new Error(`${AGENTS}: the section "${SECTION}" has no rule`);
  return section.map((line) => line.slice(2));
}

const CHECK = /`([^`]+)`/g;

// The files that a cell "Check" names, each in backticks, or none for the word `none`.
function checksOf(rule, cell) {
  const paths = [...cell.matchAll(CHECK)].map((found) => found[1]);
  const rest = cell.replace(CHECK, "").replaceAll(",", "").trim();
  if (rest !== (paths.length === 0 ? "none" : "")) throw new Error(`${RULES}: ${rule}: the cell "Check" names files in backticks, or says none`);
  const notAFile = paths.find((path) => /[:*]/.test(path));
  if (notAFile) throw new Error(`${RULES}: ${notAFile}: a check is one file, with no line and no *`);
  return paths;
}

// The rows of `docs/agents/rules.md`: [{ rule, checks, seenRed, open }]. A row has four cells: the rule as its
// bullet says it, the checks, the planted break that turned a check red, and what no check covers.
export function ruleRows(rulesText) {
  const table = rulesText.split("\n").filter((line) => line.startsWith("|"));
  return table.slice(2).map((line) => {
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    if (cells.length !== 4) throw new Error(`${RULES}: a row has four cells: ${line}`);
    const [rule, check, seenRed, open] = cells;
    const checks = checksOf(rule, check);
    if (checks.length > 0 && seenRed === "") throw new Error(`${RULES}: ${rule}: a row that names a check says the break that turned it red`);
    return { rule, checks, seenRed, open };
  });
}

// A kind of file that a suite runs without its name in the script: [the paths, the suite, the words the suite must hold].
const KINDS = [
  [/^(crates\/.+|Cargo\.toml)$/, "test:rust", ["cargo clippy --workspace", "cargo test --workspace"]],
  [/^e2e\/.+\.spec\.ts$/, "test:e2e", ["playwright test"]],
  [/^ui\/src\/catalog\/catalog\.spec\.ts$/, "test:catalog", ["playwright test -c ui/src/catalog"]],
];
// A word of a script with a `*` stands for each file of that folder.
const names = (word, path) => new RegExp(`^${word.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`).test(path);

// The suite of `npm test` that runs a file, or undefined. scripts: the scripts of `package.json`.
// Only a suite that the script `test` chains counts. A module that a check imports has no suite: name the check.
export function suiteOf(path, scripts) {
  const chained = suitesOf(scripts.test ?? "").filter((suite) => scripts[suite] !== undefined);
  const byName = chained.find((suite) => scripts[suite].split(/[\s']+/).some((word) => names(word, path)));
  const kind = KINDS.find(([paths, suite, words]) => paths.test(path) && chained.includes(suite) && words.every((text) => scripts[suite].includes(text)));
  return byName ?? kind?.[1];
}

const short = (rule) => (rule.split(" ").length > 7 ? `${rule.split(" ").slice(0, 7).join(" ")} ...` : rule);

// What stops the check: a rule with no row or with two, a row that is no rule (letter for letter), a check that
// is not in git, and a check that no suite of `npm test` runs. files: the paths that git holds.
export function ruleProblems(rules, rows, files, scripts) {
  const rowsOf = (rule) => rows.filter((row) => row.rule === rule).length;
  return [
    ...rules.filter((rule) => rowsOf(rule) === 0).map((rule) => `${AGENTS}: the rule "${short(rule)}" has no row in ${RULES}`),
    ...rules.filter((rule) => rowsOf(rule) > 1).map((rule) => `${RULES}: the rule "${short(rule)}" has ${rowsOf(rule)} rows`),
    ...rows.filter((row) => !rules.includes(row.rule)).map((row) => `${RULES}: "${short(row.rule)}" is no rule of ${AGENTS}`),
    ...rows.flatMap((row) =>
      row.checks.flatMap((path) =>
        !files.includes(path)
          ? [`${RULES}: "${short(row.rule)}" names ${path}, which is not in the repository`]
          : suiteOf(path, scripts) === undefined
            ? [`${RULES}: "${short(row.rule)}" names ${path}, which no suite of npm test runs`]
            : [],
      ),
    ),
  ];
}

// The table as Markdown, in the order of `AGENTS.md`. rows: the rows of a tree that `ruleProblems` passed.
export function rulesTable(rules, rows) {
  const found = rules.map((rule) => rows.find((row) => row.rule === rule)).filter(Boolean);
  const checked = found.filter((row) => row.checks.length > 0).length;
  const cells = (row) => [row.rule, row.checks.length === 0 ? "no check" : row.checks.map((path) => `\`${path}\``).join(", "), row.seenRed, row.open];
  return [
    `${rules.length} rules: ${checked} with a check, ${rules.length - checked} with no check.`,
    "",
    `A person writes each row. A script checks that the rule is in \`${AGENTS}\` letter for letter, that each check is a file in git, and that \`npm test\` runs its suite. It cannot check that the file runs in that suite, or that the check enforces its rule: the break in the column "Seen red with" is the evidence for both.`,
    "",
    `| Rule of \`${AGENTS}\` | Check | Seen red with | Not covered |`,
    "|---|---|---|---|",
    ...found.map((row) => `|${cells(row).map((cell) => (cell === "" ? " " : ` ${cell} `)).join("|")}|`),
  ].join("\n");
}
