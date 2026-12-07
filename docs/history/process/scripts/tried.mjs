// Calculations for "the owner tried it on the real light" (#499 part 4). `proof/tried.json` holds one entry for each
// row that the owner tried: the day, the commit, the owner's words, and a hash of the test files of the row.
// A trial is stale when the hash of today is another one. Text and data in, data and text out. No file, no process:
// `tried-run.mjs`, `check-tried.mjs` and `proof-read.mjs` read and write.
import { createHash } from "node:crypto";
import { LIST } from "./proof.mjs";

export const TRIED = "proof/tried.json";

const KEYS = ["date", "hash", "sha", "words"];

// A sign that ends a line in a text file or in a browser. The owner's words go into one cell of a table.
const LINE_END = /[\r\n\u2028\u2029]/;
// True for words that are not empty and are one line.
const oneLine = (words) => words.trim() !== "" && !LINE_END.test(words);

// True for a day of the calendar in the form 2026-12-03.
function isDay(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text);
}

// True for an entry as `npm run tried` writes it: the four keys and no other, each a text of its form.
const whole = (entry) =>
  entry !== null &&
  typeof entry === "object" &&
  !Array.isArray(entry) &&
  Object.keys(entry).sort().join() === KEYS.join() &&
  KEYS.every((key) => typeof entry[key] === "string") &&
  isDay(entry.date) &&
  /^[0-9a-f]{40}$/.test(entry.sha) &&
  /^[0-9a-f]{64}$/.test(entry.hash) &&
  oneLine(entry.words);

// The entries of the file: { entries: { id: entry }, problems }. text: the content of `TRIED`, or null for no file.
// list: the rows of `rows`. entries holds each whole entry of a row of the list. An entry with a problem is no
// entry: the page shows its row as never tried, and `check-tried.mjs` stops `npm test` with the problems.
export function readTried(text, list) {
  if (text === null) return { entries: {}, problems: [] };
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return { entries: {}, problems: [`${TRIED} is no JSON`] };
  }
  if (file === null || typeof file !== "object" || Array.isArray(file)) return { entries: {}, problems: [`${TRIED} is no object of entries`] };
  const known = new Set(list.map((row) => row.id));
  const problemOf = (id, entry) => {
    if (!known.has(id)) return `${TRIED}: ${id} is no row of ${LIST}. Remove the entry in its own pull request, before the row goes`;
    if (!whole(entry)) return `${TRIED}: ${id}: an entry has date (2026-12-03), sha (40 hex characters), hash (64 hex characters) and words (one line), and no other key. Write it with npm run tried`;
    return null;
  };
  const read = Object.entries(file).map(([id, entry]) => ({ id, entry, problem: problemOf(id, entry) }));
  return {
    entries: Object.fromEntries(read.filter(({ problem }) => problem === null).map(({ id, entry }) => [id, entry])),
    problems: read.flatMap(({ problem }) => problem ?? []),
  };
}

// The test files of a row: the file of each engine test and each app test that names it, each once, sorted by
// code units. A catalog test does not count: a control alone sends no bytes.
export const rowFiles = (id, tests) => [...new Set(tests.filter((test) => (test.level === "engine" || test.level === "app") && test.rows.includes(id)).map((test) => test.file))].sort();

// The hash of a row: the sha256 of its test files, or null for a row with no test file. Each file goes in as its
// path, a line end, its text and a zero byte, as in `hashed` of `plants.mjs`. No helper of a level is in it: the
// helpers change each day, and each change would ask the owner to try each row again. texts: { path: text }.
export function rowHash(files, texts) {
  if (files.length === 0) return null;
  const part = (path) => {
    if (!Object.hasOwn(texts, path)) throw new Error(`${path}: the hash of a row needs this file`);
    return `${path}\n${texts[path]}\0`;
  };
  return createHash("sha256").update(files.map(part).join("")).digest("hex");
}

// The state of the real light of a row: "never" (no entry), "tried" (the test files are those of the commit of
// the trial), "stale" (they are not) or "no test" (the row has an entry and no end-to-end test today: the trial
// is old, and no new trial is possible before the row has a test). entry: a whole entry, or undefined.
// hashNow: the result of `rowHash`.
export function lightOf(entry, hashNow) {
  if (entry === undefined) return "never";
  if (hashNow === null) return "no test";
  return entry.hash === hashNow ? "tried" : "stale";
}

// The real light of each row of the list: { id: { state, date, sha, words } }, or { state: "never" } for a row
// with no entry. tests: the tests of the list. entries: the `entries` of `readTried`.
export const lights = (list, tests, texts, entries) =>
  Object.fromEntries(
    list.map((row) => {
      const entry = Object.hasOwn(entries, row.id) ? entries[row.id] : undefined;
      const state = lightOf(entry, rowHash(rowFiles(row.id, tests), texts));
      return [row.id, entry ? { state, date: entry.date, sha: entry.sha, words: entry.words } : { state }];
    }),
  );

// What stops `npm run tried` before it reads the commit of the trial: a file with a problem (the command would
// write it again without the entries that it cannot read), an id that is no row, and words that are empty or not
// one line. problems: the `problems` of `readTried`. The problems of the file come alone, then the row alone:
// the other lines need a file and a row.
export function refusals(id, list, words, problems) {
  if (problems.length > 0) return problems;
  if (!list.some((row) => row.id === id)) return [`${id} is no row of ${LIST}`];
  if (words.trim() === "") return ["give the owner's words, letter for letter"];
  return LINE_END.test(words) ? ["the owner's words are one line"] : [];
}

// What stops `npm run tried` after it read the commit of the trial: the row had no end-to-end test there.
// Nothing can make a trial of such a row stale. files: the result of `rowFiles` at that commit.
export const noTest = (id, files, sha) =>
  files.length === 0 ? [`${id} has no end-to-end test at ${sha.slice(0, 8)}: nothing can tell when a trial of it is old. The row needs a test first`] : [];

// The content of the file with one more entry, or with a newer entry of the same row: the keys in the order of
// the list. entries: the `entries` of `readTried`.
export function withEntry(entries, list, id, entry) {
  const all = { ...entries, [id]: entry };
  return `${JSON.stringify(Object.fromEntries(list.filter((row) => Object.hasOwn(all, row.id)).map((row) => [row.id, all[row.id]])), null, 2)}\n`;
}

// What stops the check: the file changes together with another file. An entry is the owner's word, so it is
// alone in its pull request, where a reader sees it. files: the paths that changed.
export function alone(files) {
  const others = files.filter((path) => path !== TRIED);
  if (others.length === files.length || others.length === 0) return [];
  const names = others.length > 3 ? `${others.slice(0, 3).join(", ")} and ${others.length - 3} more` : others.join(", ");
  return [`${TRIED} changes together with ${others.length} other file${others.length === 1 ? "" : "s"} (${names}). An entry of the owner goes alone in its pull request`];
}

// The commit that `HEAD` is compared with: { base }, or { problem }. mergeBase: the merge base of `HEAD` and
// `origin/main`, or null when git has no `origin/main` (the run of a pull request). parent: the first parent of
// `HEAD`, or null. On a branch the base is the merge base. On `main`, and on the merge commit of a pull request,
// it is the first parent: each commit of `main` is one pull request.
export function baseOf({ head, mergeBase, parent }) {
  const base = mergeBase !== null && mergeBase !== head ? mergeBase : parent;
  return base === null ? { problem: "git holds no commit before this one. The check needs the parent: a checkout with fetch-depth 2" } : { base };
}
