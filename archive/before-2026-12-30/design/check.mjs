// Finds a decision in a second place, and says who owns it. The catalog of a project has the decisions (settings file); this tool has no word of a project.
//   node check.mjs SETTINGS                 fails when a second place is not in baseline.json, or is gone from the code, or when the catalog is not true
//   node check.mjs SETTINGS --hook FILE     after an edit of FILE by an agent: says only the new places in FILE, and ends with 2
//   node check.mjs SETTINGS --update        writes baseline.json, and refuses it when a decision has a new second place
//   node check.mjs SETTINGS --table         prints the owner of each decision, for a brief and for a review
//   node check.mjs SETTINGS --list [ID]     prints each second place
//   node check.mjs SETTINGS --numbers BASE  prints the numbers of a merge as one JSON line. BASE is the commit before the package
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** The languages of a shape. TypeScript has 2 grammars, one for each file name. */
const LANGUAGES = { rust: ["Rust"], ts: ["TypeScript", "Tsx"], tsx: ["Tsx"] };

/** What is test code in Rust: the attribute for a test, and the folders and the file that have nothing else. */
export const TEST_ATTRIBUTE = "cfg\\((all\\()?test\\b|#\\[(\\w+::)?test\\b";
export const TEST_FOLDERS = ["tests", "examples", "benches", "e2e"];
export const TEST_FILE = "tests.rs";

/** Test code in a file of the product: a module, a function or an impl after the attribute. Its answers reach no user, so it is no second place. */
const TEST_MARK = { kind: "attribute_item", regex: TEST_ATTRIBUTE };
const IN_TEST = { inside: { any: [{ kind: "mod_item" }, { kind: "function_item" }, { kind: "impl_item" }], follows: { ...TEST_MARK, stopBy: { not: { any: [{ kind: "attribute_item" }, { kind: "line_comment" }] } } }, stopBy: "end" } };

/** The owners of a decision as { what, place }. A decision about more than one kind of object has one owner for each kind. */
const ownersOf = ({ owner }) => (typeof owner === "string" ? [{ place: owner }] : Object.entries(owner).map(([what, place]) => ({ what, place })));
const fileOf = (place) => place.split("#")[0];

/** The 3 ways to ask for some variants of an enum that the compiler does not name when a variant is added. */
function asksFor(name) {
  const variant = `(\\w+::)*${name}::\\w+`;
  return [
    { kind: "macro_invocation", regex: `(?s)^matches!.*\\b${name}::` },
    { kind: "binary_expression", has: { field: "operator", regex: "^[!=]=$" }, regex: `(?s)([!=]= *[&*]?${variant}(\\(.*\\)| *\\{.*\\})?$|^[&*]?${variant} *[!=]=)` },
    { any: [{ kind: "let_condition" }, { all: [{ kind: "let_declaration" }, { has: { field: "alternative", kind: "block" } }] }], regex: `(?s)^let [^=]*\\b${name}::` },
  ];
}

/** The kinds of an item that `file#name` can name. */
const ITEMS = {
  rust: ["function_item", "function_signature_item", "const_item", "static_item", "struct_item", "enum_item", "type_item", "trait_item", "mod_item"],
  ts: ["function_declaration", "method_definition", "variable_declarator", "class_declaration", "interface_declaration", "type_alias_declaration", "enum_declaration"],
};
/** The rules that find the owner in its file: the item with this name, and each `impl` of a type. */
function itemRules(place) {
  const [file, name] = place.split("#");
  const language = file.endsWith(".rs") ? "rust" : "ts";
  const any = ITEMS[language].map((kind) => ({ kind, has: { field: "name", regex: `^${name}$` } }));
  if (language === "rust") any.push({ kind: "impl_item", has: { field: "type", regex: `^(\\w+::)*${name}\\b` } });
  return LANGUAGES[language].map((grammar) => ({ id: `item ${place}`, language: grammar, severity: "error", files: [file], rule: { any } }));
}

/** The rules of ast-grep for the catalog. A shape that names the file of the owner has the id with " all": the owner is no exception there. */
const rulesOf = ({ decisions, ignore = [] }) =>
  decisions.flatMap(({ id, shapes = [], ...row }) =>
    shapes.flatMap(({ language, files, enum: name, any = name && asksFor(name) }) => {
      const shape = { any: any.map((each) => (typeof each === "string" ? { pattern: each } : each)) };
      return LANGUAGES[language].map((grammar) => ({
        id: ownersOf(row).some(({ place }) => files?.includes(fileOf(place))) ? `${id} all` : id,
        language: grammar,
        severity: "error",
        files,
        ignores: ignore,
        rule: language === "rust" ? { all: [shape, { not: IN_TEST }] } : shape,
      }));
    }),
  );

/** The ast-grep of the project, or else the one in PATH. */
function toolOf(root) {
  const own = join(root, "node_modules/.bin/ast-grep");
  return existsSync(own) ? own : "ast-grep";
}

/** The rules as few arguments for ast-grep: Linux takes less than 128 kB for one. */
const argumentsOf = (rules) =>
  rules.map((rule) => JSON.stringify(rule)).reduce((parts, rule) => {
    const longer = [...parts.slice(-1), rule].join("\n---\n");
    return Buffer.byteLength(longer) < 1 << 17 ? [...parts.slice(0, -1), longer] : [...parts, rule];
  }, []);

/** What ast-grep finds in these folders. */
function scan(tool, rules, folders, root) {
  try {
    return JSON.parse(execFileSync(tool, ["scan", "--inline-rules", rules, "--json=compact", ...folders], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] }));
  } catch (error) {
    if (!error.stdout?.startsWith("[")) throw new Error(`${tool} did not run: ${error.stderr ?? error.message}`);
    return JSON.parse(error.stdout); // it ends with 1 when it finds an error
  }
}

/** Each place that takes a decision of another module, as { id, file, line, text }: one for each line. `text` is all that the shape found, with one space for each run of spaces and new lines. */
export function placesIn(settings, root, tool = toolOf(root)) {
  const rowOf = (ruleId) => settings.decisions.find(({ id }) => ruleId === id || ruleId === `${id} all`);
  const owned = [...new Set(settings.decisions.filter(({ shapes }) => shapes).flatMap((row) => ownersOf(row).map(({ place }) => place)))];
  const found = argumentsOf([...rulesOf(settings), ...owned.flatMap(itemRules)]).flatMap((rules) => scan(tool, rules, settings.roots, root));
  const items = Object.groupBy(found, ({ ruleId }) => (ruleId.startsWith("item ") ? ruleId.slice("item ".length) : ""));
  const isIn = ({ file, range: { byteOffset } }) => (item) => item.file === file && item.range.byteOffset.start <= byteOffset.start && byteOffset.end <= item.range.byteOffset.end;
  const isOwner = (hit) => rowOf(hit.ruleId).id === hit.ruleId && ownersOf(rowOf(hit.ruleId)).some(({ place }) => items[place]?.some(isIn(hit)));
  const isAllowed = ({ ruleId, file, lines }) => rowOf(ruleId).allowed?.some((place) => fileOf(place) === file && new RegExp(`\\b${place.split("#")[1]}\\b`).test(lines));
  const places = (items[""] ?? [])
    .filter((hit) => !isOwner(hit) && !isAllowed(hit))
    .map(({ ruleId, file, range, text }) => ({ id: rowOf(ruleId).id, file, line: range.start.line + 1, text: text.replace(/\s+/g, " ").trim() }));
  return [...new Map(places.map((place) => [`${place.id} ${place.file}:${place.line}`, place])).values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/** Shows that the shapes work: one sentence for each planted fault [id, file, text] that no shape finds, and for each place in a text [file, text] that is right. Start it in the top folder of the project. */
export function misses(settings, planted, right = []) {
  const root = mkdtempSync(join(tmpdir(), "planted-"));
  try {
    for (const folder of settings.roots) mkdirSync(join(root, folder), { recursive: true });
    const lines = {};
    const placed = (file, text) => {
      const all = (lines[file] ??= []);
      const before = all.length;
      const last = all.push(...text.split("\n"));
      return (place) => place.file === file && place.line > before && place.line <= last;
    };
    const faults = planted.map(([id, file, text]) => ({ id, file, text, here: placed(file, text) }));
    const good = right.map(([file, text]) => placed(file, text));
    for (const [file, texts] of Object.entries(lines)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), `${texts.join("\n")}\n`);
    }
    const places = placesIn(settings, root, toolOf(process.cwd()));
    return [
      ...faults.filter(({ id, here }) => !places.some((place) => place.id === id && here(place))).map(({ id, file, text }) => `${id} does not find the planted fault in ${file}: ${text}`),
      ...places.filter((place) => good.some((here) => here(place))).map(({ id, file, text }) => `${id} finds a place in ${file}, and the code is right: ${text}`),
    ];
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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
