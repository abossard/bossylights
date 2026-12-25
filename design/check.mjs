// Finds a decision in a second place, and says who owns it. The catalog of a project has the decisions (settings file); this tool has no word of a project.
//   node check.mjs SETTINGS                 fails when a second place is not in baseline.json, or is gone from the code, or when the catalog is not true
//   node check.mjs SETTINGS --hook FILE     after an edit of FILE by an agent: says only the new places in FILE, and ends with 2
//   node check.mjs SETTINGS --update        writes baseline.json, and refuses it when a decision has a new second place
//   node check.mjs SETTINGS --table         prints the owner of each decision, for a brief and for a review
//   node check.mjs SETTINGS --list [ID]     prints each second place
//   node check.mjs SETTINGS --numbers BASE  prints the numbers of a merge as one JSON line. BASE is the commit before the package
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** The languages of a shape. TypeScript has 2 grammars, one for each file name. */
const LANGUAGES = { rust: ["Rust"], ts: ["TypeScript", "Tsx"], tsx: ["Tsx"] };

/** The owners of a decision as { what, place }. A decision about more than one kind of object has one owner for each kind. */
const ownersOf = ({ owner }) => (typeof owner === "string" ? [{ place: owner }] : Object.entries(owner).map(([what, place]) => ({ what, place })));
const fileOf = (place) => place.split("#")[0];

/** The rules of ast-grep for the catalog. The owner of a decision is no second place, except for a shape that names the file of the owner. */
const rulesOf = ({ decisions, ignore = [] }) =>
  decisions.flatMap(({ id, shapes = [], ...row }) =>
    shapes.flatMap(({ language, files, any }) =>
      LANGUAGES[language].map((grammar) => ({
        id,
        language: grammar,
        severity: "error",
        files,
        ignores: [...ignore, ...ownersOf(row).map(({ place }) => fileOf(place)).filter((file) => !files?.includes(file))],
        rule: { any: any.map((shape) => (typeof shape === "string" ? { pattern: shape } : shape)) },
      })),
    ),
  );

/** Each place that takes a decision of another module, as { id, file, line, text }: one for each line. `text` is all that the shape found, with one space for each run of spaces and new lines. */
export function placesIn(settings, root, tool = join(root, "node_modules/.bin/ast-grep")) {
  const rules = rulesOf(settings).map((rule) => JSON.stringify(rule)).join("\n---\n");
  let found;
  try {
    found = execFileSync(tool, ["scan", "--inline-rules", rules, "--json=compact", ...settings.roots], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    if (!error.stdout?.startsWith("[")) throw new Error(`${tool} did not run: ${error.stderr ?? error.message}`);
    found = error.stdout; // it ends with 1 when it finds an error
  }
  const allowed = (id, file, text) => settings.decisions.some((each) => each.id === id && each.allowed?.some((place) => fileOf(place) === file && text.includes(place.split("#")[1])));
  const places = JSON.parse(found)
    .filter(({ ruleId, file, lines }) => !allowed(ruleId, file, lines))
    .map(({ ruleId, file, range, text }) => ({ id: ruleId, file, line: range.start.line + 1, text: text.replace(/\s+/g, " ").trim() }));
  return [...new Map(places.map((place) => [`${place.id} ${place.file}:${place.line}`, place])).values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/** What is not true in the catalog: an owner, a place with a reason, or the one file of a shape, that is not in the code. */
export function untrue({ decisions }, read) {
  const missing = (id, place) => {
    const [file, name] = place.split("#");
    const text = read(file);
    if (text === undefined) return [`${id}: ${file} is not there`];
    return name && !new RegExp(`\\b${name}\\b`).test(text) ? [`${id}: ${file} has no "${name}"`] : [];
  };
  const filesOf = (shapes) => shapes.flatMap(({ files = [] }) => files.filter((file) => !file.includes("*")));
  return decisions.flatMap(({ id, owner, allowed = [], shapes = [] }) => [...ownersOf({ owner }).map(({ place }) => place), ...allowed, ...filesOf(shapes)].flatMap((place) => missing(id, place)));
}

/** For each decision, the texts of its second places in each file. A line number is not in it, because each edit above a place moves it. */
export const placesByFile = ({ decisions }, places) =>
  Object.fromEntries(decisions.filter(({ shapes }) => shapes).map(({ id }) => [id, Object.fromEntries(Object.entries(Object.groupBy(places.filter((place) => place.id === id), ({ file }) => file)).map(([file, each]) => [file, each.map(({ text }) => text).sort()]))]));

const sum = (files = {}) => Object.values(files).flat().length;

/** Each place of `placesByFile` as { id, file, text }. */
const listed = (places) => Object.entries(places).flatMap(([id, files]) => Object.entries(files).flatMap(([file, texts]) => texts.map((text) => ({ id, file, text }))));

/** The places of `these` that `those` does not have. Two places with one key are 2 places. */
const without = (these, those, keyOf) => {
  const left = those.map(keyOf);
  return these.filter((place) => {
    const at = left.indexOf(keyOf(place));
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
};

/** Each second place that is new, and each one that is gone from its file, as { id, file, text }. A place that only moved to another file is gone from the old one, and is not new. */
export function compare(now, before) {
  const [these, those] = [listed(now), listed(before)];
  const inFile = ({ id, file, text }) => JSON.stringify([id, file, text]);
  const inDecision = ({ id, text }) => JSON.stringify([id, text]);
  const gone = without(those, these, inFile);
  return { added: without(without(these, those, inFile), gone, inDecision), gone };
}

/** What the builder reads: the question, the owner and what to do. */
export const messageOf = ({ decisions }, id) => {
  const { question, owner, instead } = decisions.find((each) => each.id === id);
  const owners = ownersOf({ owner }).map(({ what, place }) => (what ? `${what}: ` : "") + place.replace("#", ", "));
  return `"${question}" is a decision of ${owners.join("; ")}. ${instead}`;
};

async function main([settingsFile, flag, value]) {
  const settings = (await import(pathToFileURL(resolve(settingsFile)))).default;
  const root = process.cwd();
  if (flag === "--table") {
    for (const { id } of settings.decisions) console.log(`${id} | ${messageOf(settings, id)}`);
    return 0;
  }
  const places = placesIn(settings, root);
  const now = placesByFile(settings, places);
  if (flag === "--list") {
    for (const place of places.filter(({ id }) => !value || id === value)) console.log(`${place.id} ${place.file}:${place.line}: ${place.text.slice(0, 150)}`);
    return 0;
  }
  if (flag === "--numbers") {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
    const lines = git("ls-files", "--", ...settings.product).reduce((total, file) => total + readFileSync(join(root, file), "utf8").split("\n").length - 1, 0);
    const files = git("diff", "--name-only", value, "--", ...settings.product).length;
    console.log(JSON.stringify({ commit: git("rev-parse", "--short", "HEAD")[0], since: value, files, lines, ...Object.fromEntries(Object.entries(now).map(([id, files]) => [id, sum(files)])) }));
    return 0;
  }
  const lies = untrue(settings, (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : undefined));
  const file = join(dirname(resolve(settingsFile)), "baseline.json");
  const before = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  const { added, gone } = compare(now, before ?? now);
  // a new row of the catalog brings its places with it
  const refused = added.filter(({ id }) => id in before);
  const told = { "--hook": added.filter(({ file }) => file === value), "--update": refused }[flag] ?? added;
  const say = flag === "--hook" ? console.error : console.log;
  for (const lie of lies) say(`the catalog is not true: ${lie}`);
  for (const id of new Set(told.map((place) => place.id))) {
    say(`${id}: ${messageOf(settings, id)}\n  A new second place, or an old one that changed:`);
    const linesOf = ({ file, text }) => places.filter((place) => place.id === id && place.file === file && place.text === text).map(({ line }) => line);
    for (const line of new Set(told.filter((place) => place.id === id).map((place) => `  ${place.file}:${linesOf(place)}: ${place.text.slice(0, 120)}`))) say(line);
  }
  if (flag === "--hook") return told.length > 0 || lies.length > 0 ? 2 : 0;
  const storable = refused.length === 0 && lies.length === 0;
  if (flag === "--update") {
    if (storable) writeFileSync(file, `${JSON.stringify(now, null, 2)}\n`);
    return storable ? 0 : 1;
  }
  for (const { id, file, text } of gone) say(`gone from ${file}: ${id}: ${text.slice(0, 120)}`);
  const stale = !before || added.length > 0 || gone.length > 0;
  if (stale && storable) say(`run "node ${relative(root, process.argv[1])} ${settingsFile} --update"`);
  if (stale || lies.length > 0) return 1;
  say(`${settings.decisions.length} decisions, ${Object.values(now).reduce((total, files) => total + sum(files), 0)} second places, no new one`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
