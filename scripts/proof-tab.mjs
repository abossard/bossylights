// The Proof tab of the cockpit (#499 part 2e): the HTML that the cockpit page shows, made from the `proof.json` of
// the branch `proof`. Calculations only: `proof-cockpit.mjs` reads the branch and the pictures and writes the file.
// The cockpit page puts the HTML into its tab and gives each `img[data-pic]` its picture. Each value is escaped here.
// The page holds the style of the classes: `research/planning/499-part2e/edits.json` is the change that added it.
import { LIGHT_MEANS, NO_TEST_MEANS, PROVEN_MEANS, STALE_MEANS, TEXT_LINES, headOf, kindOf, noPicture, pictureCount } from "./proof.mjs";

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (text) => String(text).replace(/[&<>"']/g, (sign) => ENTITIES[sign]);
// A text of the repository: the part between two backticks shows as code.
const inline = (text) => esc(text).replace(/`([^`]+)`/g, "<code>$1</code>");
// text: fixed words of this file.
const link = (url, text) => (url.startsWith("https://") ? `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>` : text);
const lamp = (kind) => `<span class="lamp ${kind}"></span>`;
const tests = (count) => `${count} test${count === 1 ? "" : "s"}`;
// The class of a row for the filter, from the word of `kindOf`.
const CLASS = { "end to end": "k-e2e", control: "k-control", none: "k-none" };
const kind = (row) => kindOf(row.engine.length + row.app.length, row.catalog);

// The pictures of an older commit: a run that did not pass keeps those of the last run that passed.
const older = (data) =>
  data.pictures && data.pictures.sha !== data.sha ? [`<p class="bad">The pictures are older than the table: they are of <code>${esc(data.pictures.sha.slice(0, 8))}</code>, the last run that passed and brought them.</p>`] : [];

// The first line: what the run says. A run that did not pass must not read as proof.
function ran({ of, sha, result, url }) {
  if (!result) return "<p>A local tree: no run of CI made this table.</p>";
  const commit = `${inline(of)} at <code>${esc(sha.slice(0, 8))}</code>.`;
  return result === "success"
    ? `<p>${commit} Each test in the proof table passed in ${link(url, "this run")}.</p>`
    : `<p class="bad">${commit} npm test did not pass in ${link(url, "this run")}: ${esc(result)}. The table shows which tests name a row, not that they pass.</p>`;
}

// label: fixed words of this file. value: a count.
const number = (label, value) => `<div class="num"><dt>${label}</dt><dd>${value}</dd></div>`;

// The names of the tests of a row in a state of the plant run, for each level. A page of before the plant run has none.
const inState = (row, key) => ({ engine: row[key]?.engine ?? [], app: row[key]?.app ?? [] });
// True for a row with a test that the plant run proved.
const hasProven = (row) => inState(row, "proven").engine.length + inState(row, "proven").app.length > 0;

// One cell of the levels Engine and App: the lamp of the level, and each test with what the plant run saw of it.
// names: the tests of the level. proven: those that a plant turned red. notRed: those that no plant turned red.
// The lamp is green for a level with a proven test, and hollow when no plant turned a test of the level red.
function level(names, proven, notRed, plants) {
  if (names.length === 0) return `<td class="level">${lamp("p-missing")}no test</td>`;
  const done = names.filter((name) => proven.includes(name)).length;
  const head =
    done > 0
      ? `${lamp("p-done")}${done} of ${tests(names.length)} proven, seen red at <code>${esc((plants?.sha ?? "").slice(0, 8))}</code>`
      : names.every((name) => notRed.includes(name))
        ? `${lamp("p-missing")}${tests(names.length)}, no plant turned one red`
        : `${lamp("p-partial")}${tests(names.length)}, none proven yet`;
  const state = (name) => (proven.includes(name) ? "seen red" : notRed.includes(name) ? "no plant turned it red" : "not run under the plants yet");
  return `<td class="level">${head}<details><summary>Names</summary><ul>${names.map((name) => `<li>${esc(name)}: ${state(name)}</li>`).join("")}</ul></details></td>`;
}

// The line about the plant run. plants: the `plants` of `proof.json`: the commit and the link of the run, or nothing.
const plantRun = (plants) =>
  plants ? `<p>The proof is from ${link(plants.url, "the plant run")} at <code>${esc(plants.sha.slice(0, 8))}</code>. ${PROVEN_MEANS}</p>` : "<p>No plant run yet: no test is proven.</p>";
// A catalog test sends no bytes, and the catalog has hundreds of tests: the cell holds the count only.
const control = (count) => `<td class="level">${count === 0 ? `${lamp("p-missing")}no test` : `${lamp("p-partial")}${esc(tests(count))}, not proven`}</td>`;

// The repository of a run, from the link of the run. "" for a link of another form.
const repoOf = (url) => /^(https:\/\/github\.com\/[^/]+\/[^/]+)\/actions\/runs\/\d+/.exec(url)?.[1] ?? "";

// The pictures and the texts of one row. saved: the `pictures` of `proof.json`, for the test of each file.
// where: the address of the folder of the page at GitHub, or "".
function shots(row, saved, texts, where) {
  const testOf = (key, file) => saved?.tests.find((test) => (test[key] ?? []).includes(file))?.name ?? "";
  const shown = row.pictures.map(
    (file) => `<button type="button" class="shot" aria-pressed="false"><img data-pic="${esc(file)}" alt="${esc(`Picture of the test: ${testOf("pictures", file)}`)}"></button>`,
  );
  const read = (row.evidence ?? [])
    .filter((file) => Object.hasOwn(texts, file))
    .map((file) => {
      const { head, more } = headOf(texts[file], TEXT_LINES);
      const rest = more > 0 ? `<p>${more} more ${more === 1 ? "line is" : "lines are"} in the file.</p>` : "";
      const whole = where ? `<p>${link(`${where}/${file}`, "The file on the branch proof")}</p>` : "";
      return `<details><summary>${esc(`Text of the test: ${testOf("evidence", file)}`)}</summary><pre>${esc(head.join("\n"))}</pre>${rest}${whole}</details>`;
    });
  if (shown.length + read.length > 0) return [...shown, ...read].join("");
  return row.app.length > 0 ? '<span class="mute">none</span>' : "";
}

// The cell of the real light: the lamp of the state, the day and the commit of the owner's trial, and the owner's
// words. A row with a word that this file does not know, or with no whole trial, shows its word as it is: a
// `proof.json` that is not whole never reads as a trial.
function light(row) {
  if (row.light === "never") return `<td>${lamp("p-missing")}never</td>`;
  const trial = row.tried;
  const whole = [trial?.date, trial?.sha, trial?.words].every((value) => typeof value === "string");
  const when = whole ? `tried on ${esc(trial.date)} at <code>${esc(trial.sha.slice(0, 8))}</code>` : "";
  if (whole && row.light === "tried") return `<td>${lamp("p-done")}${when}<br><q>${esc(trial.words)}</q></td>`;
  if (whole && row.light === "stale") return `<td>${lamp("p-partial")}stale: ${when}. ${STALE_MEANS}</td>`;
  if (whole && row.light === "no test") return `<td>${lamp("p-partial")}stale: ${when}. ${NO_TEST_MEANS}</td>`;
  return `<td>${esc(row.light)}</td>`;
}

const proofRow = (row, saved, texts, where, plants) =>
  `<tr class="${CLASS[kind(row)]}"><td class="what"><b>${inline(row.text)}</b><br><span class="mute">${esc(row.id)}</span></td>${["engine", "app"].map((one) => level(row[one], inState(row, "proven")[one], inState(row, "notRed")[one], plants)).join("")}${control(row.catalog)}${light(row)}<td class="shots">${shots(row, saved, texts, where)}</td></tr>`;

// One line of the rules table. No lamp is green: a person wrote the planted break into `docs/agents/rules.md`,
// and no run of CI plants it again.
function ruleRow({ rule, checks, seenRed, open }) {
  const state = checks.length === 0 ? `${lamp("p-missing")}no check` : `${lamp("p-partial")}${checks.map((check) => `<code>${esc(check)}</code>`).join("<br>")}`;
  return `<tr><td class="what">${inline(rule)}</td><td>${state}</td><td>${inline(seenRed)}</td><td>${inline(open)}</td></tr>`;
}

// The part about the pictures: where they are from, how many tests have one, and each test that has none with the reason.
function without(saved) {
  if (!saved) return "<p>This page has no pictures: no run that passed brought them here.</p>";
  const where = saved.url
    ? `<p>Pictures of ${inline(saved.of)} at <code>${esc(saved.sha.slice(0, 8))}</code>, from the artifact <code>${esc(saved.artifact)}</code> of ${link(saved.url, "the run that made them")}.</p>`
    : "<p>Pictures of a local tree.</p>";
  const none = saved.tests.filter((test) => test.pictures.length === 0 && (test.evidence ?? []).length === 0);
  const lines = none.map((test) => `<tr><td>${esc(test.file)}: ${esc(test.name)}</td><td>${esc(noPicture(test))}</td></tr>`).join("");
  const list = none.length > 0 ? `<div class="scroll"><table><thead><tr><th>App test with no picture</th><th>Why</th></tr></thead><tbody>${lines}</tbody></table></div>` : "";
  return `${where}<p>${pictureCount(saved)}</p>${list}`;
}

// The HTML of the tab. data: the content of `proof.json`. texts: { place: text } for each text of the branch.
// commit: the commit of the branch `proof` that holds them. The link of a text names it, so the link stays true
// when a later run writes the texts again.
export function tab(data, texts, commit) {
  const kinds = data.rows.map(kind);
  const how = (word) => kinds.filter((one) => one === word).length;
  const saved = data.pictures;
  const repo = repoOf(data.url);
  const where = repo && commit ? `${repo}/blob/${commit}` : "";
  const choice = (id, label, count, checked) => `<input type="radio" name="pf" id="pf-${id}"${checked ? " checked" : ""}><label for="pf-${id}">${label}<b>${count}</b></label>`;
  return [
    '<div class="proof">',
    ran(data),
    ...older(data),
    `<dl class="nums">${[
      number("Rows", data.rows.length),
      number("With an end-to-end test", how("end to end")),
      number("With only a test of the control", how("control")),
      number("With no test", how("none")),
      number("With a proven test", data.rows.filter(hasProven).length),
      number("Tried on the real light", data.rows.filter((row) => row.light === "tried").length),
      number("Trials that are stale", data.rows.filter((row) => row.light === "stale" || row.light === "no test").length),
      ...(saved ? [number("App tests with a picture", `${saved.tests.filter((test) => test.pictures.length > 0).length} of ${saved.tests.length}`)] : []),
    ].join("")}</dl>`,
    plantRun(data.plants),
    "<h2>Proof table</h2>",
    `<p class="mute">${lamp("p-done")}A plant run proved a test. ${lamp("p-partial")}A test names the row, and no plant run proved one yet. ${lamp("p-missing")}No test, or no plant turned a test red. A click on a picture makes it large.</p>`,
    `<p class="mute">In the column "Real light": ${lamp("p-done")}You tried the row. ${lamp("p-partial")}Your trial is stale. ${lamp("p-missing")}You never tried it.</p>`,
    `<p>${inline(LIGHT_MEANS)}</p>`,
    choice("all", "All", data.rows.length, true),
    choice("e2e", "With an end-to-end test", how("end to end"), false),
    choice("control", "Only a test of the control", how("control"), false),
    choice("none", "No test", how("none"), false),
    '<div class="scroll"><table><thead><tr><th>What you get</th><th>Engine: a command to bytes</th><th>App: a press in the window</th><th>Controls: a control alone, no engine</th><th>Real light: you tried it</th><th>Pictures</th></tr></thead><tbody>',
    ...data.rows.map((row) => proofRow(row, saved, texts, where, data.plants)),
    "</tbody></table></div>",
    "<h2>Rules of AGENTS.md</h2>",
    `<p class="mute">${lamp("p-partial")}A check enforces the rule. An agent planted the break by hand and saw the check red. No run plants it again. ${lamp("p-missing")}No check.</p>`,
    '<div class="scroll"><table><thead><tr><th>Rule</th><th>Checks</th><th>A break, planted by hand, that turned a check red</th><th>What no check covers</th></tr></thead><tbody>',
    ...data.rules.map(ruleRow),
    "</tbody></table></div>",
    "<h2>Pictures of the app tests</h2>",
    without(saved),
    "</div>",
  ].join("\n");
}

// What the branch gave as `proof.json`: { data }, or { problem } with the line that stops the script.
// text: the content of the file, or null when the branch has none.
export function parsed(text) {
  if (text === null) return { problem: "the branch proof has no proof.json" };
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { problem: `proof.json of the branch proof is no JSON: ${error.message}` };
  }
  return Array.isArray(data?.rows) && Array.isArray(data?.rules) ? { data } : { problem: "proof.json of the branch proof has no rows or no rules" };
}

// The texts that the tab shows: each text of a row, once.
export const places = (data) => [...new Set(data.rows.flatMap((row) => row.evidence ?? []))];

// A line for each text that the branch does not hold. texts: { place: text, or null }.
export const lostTexts = (texts) =>
  Object.keys(texts)
    .filter((place) => texts[place] === null)
    .map((place) => `proof.json names the text ${place}, and the branch proof does not hold it`);

// What stops the script before the download. A picture must be a path below the folder of the download.
// Pictures need the run that made them. names: the result of `named`.
export function pictureProblems(data, names) {
  const outside = names.filter((name) => name.startsWith("/") || name.split("/").includes(".."));
  if (outside.length > 0) return outside.map((name) => `proof.json names the picture ${name}, which is no path below the artifact`);
  const url = data.pictures?.url ?? "";
  return names.length > 0 && !runOf(url) ? [`proof.json names pictures and no run that made them: "${url}"`] : [];
}

// A line for each picture that the download does not hold. found: the names that are there.
export const lostPictures = (names, found) => missing(names, found).map((name) => `proof.json names the picture ${name}, and the artifact does not hold it`);

// The pictures that the file must hold: each picture of a row, once.
export const named = (data) => [...new Set(data.rows.flatMap((row) => row.pictures))];

// The names that are not found.
export const missing = (names, found) => names.filter((name) => !found.includes(name));

// The number of the run that made the pictures, from its link. "" for a link of another form.
export const runOf = (url) => /\/actions\/runs\/(\d+)(?:\/|$)/.exec(url)?.[1] ?? "";

// The text of the file `proof-tab.json`. pictures: { path: the picture as a `data:` address }.
export const file = (html, pictures) => `${JSON.stringify({ html, pictures })}\n`;
