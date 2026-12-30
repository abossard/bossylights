import { parse } from "@babel/parser";

// The engine knows "an output", never a protocol or a device. Only the list of kinds
// may name one.

/** Folders checked, and the files in them that may name protocols and devices. */
export const CHECKED = ["crates/engine-core", "crates/engine"];
export const KINDS = "crates/engine-core/src/model/kinds.rs"; // the list of kinds
export const ALLOWED = [
  KINDS,
  "crates/engine/clippy.toml", // the ban list names the std socket types it bans
];

/** Ways out that are no kind of their own, banned with every kind. Not "serialize". */
const TRANSPORTS = ["udp", "serial"];

/** The variants of `enum OutputKind` in the source of the list of kinds, e.g. ["Ddp", "DmxUsbPro"]. */
export function kindsOf(source) {
  const start = source.search(/\benum\s+OutputKind\s*\{/);
  if (start === -1) return [];
  const body = source.slice(source.indexOf("{", start) + 1).replace(/\/\/.*$/gm, "");
  const kinds = [];
  let depth = 0;
  for (const token of body.matchAll(/[{}()[\]]|#\[[^\]]*\]|\b[A-Za-z_]\w*\b/g)) {
    const t = token[0];
    if ("{([".includes(t)) depth += 1;
    else if ("})]".includes(t)) depth -= 1;
    else if (depth === 0 && /^[A-Z]/.test(t)) kinds.push(t);
    if (depth < 0) break;
  }
  return kinds;
}

/** The words of a text, lowercase, split at spaces, `_`, `-` and camel case: "DmxUsbPro" is dmx usb pro. */
export function wordsOf(text) {
  return [...text.matchAll(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g)].map((m) => m[0].toLowerCase());
}

/** Whether `words` holds `name` (a run of words) in a row. */
const holds = (words, name) => words.some((_, at) => name.every((word, i) => words[at + i] === word));

/**
 * Every line of `source` that names a protocol or device: "path:line: text". `kinds`:
 * the variants of `OutputKind`. A line names one when it spells a kind or a transport in
 * any case or separator, or names any variant of `OutputKind`.
 */
export function protocolNames(path, source, kinds) {
  if (ALLOWED.includes(path)) return [];
  const names = [...kinds, ...TRANSPORTS].map(wordsOf);
  return source.split("\n").flatMap((line, at) => {
    const words = wordsOf(line);
    const named = /\bOutputKind\s*::\s*[A-Z]/.test(line) || names.some((name) => holds(words, name));
    return named ? [`${path}:${at + 1}: ${line.trim()}`] : [];
  });
}

// A test file says what it proves, not when it was written (plain words, #267).
/** Folders whose test files are named by what they prove. */
export const TEST_FOLDERS = ["crates", "e2e", "shell"];
const DATED = /^(?:m\d+_|t\d+_|review_\d+)/;

/** The test files among `paths` named by a milestone, a ticket or a review: "m3_wake.rs", "review_248_x.rs". */
export function datedTestNames(paths) {
  return paths.filter((path) => /(^|\/)(tests|e2e)\//.test(path) && DATED.test(path.split("/").pop()));
}

// The code has the words of the desk (OLD-WORDS). `scripts/words/names.json` is the list of the names.
/** The old words of a cue, a cue stack and an FX. */
const OLD_WORDS = /^(looks?|scenes?|chasers?|effects?|steps?|sequences?|patterns?|waves?|ranks?)$/;
const isOld = (words) => words.some((word, at) => OLD_WORDS.test(word) || (word === "cue" && /^lists?$/.test(words[at + 1] ?? "")));

/** Rust: the comments, the strings, the characters and the lifetimes, and what is between them. */
const RUST = /(?<text>\/\/.*|\/\*[\s\S]*?\*\/|\bb?r(?<hash>#*)"[\s\S]*?"\k<hash>|b?"(?:\\[\s\S]|[^"\\])*"|'(?:\\[^']+|[^'\\])'|\\')|'?[A-Za-z_]\w*/g;

/** The parts of `source`: `{ at, text, code }`. A part with `code` is one name, and the others are a comment or a string. */
export function partsOf(path, source) {
  if (path.endsWith(".rs")) return [...source.matchAll(RUST)].map((m) => ({ at: m.index, text: m[0], code: m.groups.text === undefined }));
  const { tokens } = parse(source, { sourceType: "module", plugins: ["typescript", ...(/x$/.test(path) ? ["jsx"] : [])], tokens: true, errorRecovery: true });
  return tokens.map(({ type, start, end }) => ({
    at: start,
    text: source.slice(start, end),
    code: type.label === "name" || type.label === "jsxName" || type.label === "#name" || type.keyword !== undefined,
  }));
}

/** The source before and after the part from `from` to `to`, for `prev` and `next` of a row. */
export const beside = (source, from, to) => ({ before: source.slice(Math.max(0, from - 300), from).trimEnd(), after: source.slice(to, to + 300).trimStart() });

/** Whether `prev` and `next` of a row match the source beside a name. A row without them fits each place. */
export const fitsBeside = ({ prev, next }, { before, after }) => (!prev || new RegExp(`${prev}$`).test(before)) && (!next || new RegExp(`^${next}`).test(after));

/** The rows of `list.stays` for the file `path`. */
const staysIn = (path, list) =>
  list.stays.filter(({ where }) => !where || where.map((at) => at.split("#")[0]).some((at) => path === at || path.startsWith(`${at}/`)));

/** The names of `rows` that stay in the whole file, not only beside a `prev` or a `next`. */
const inAllPlaces = (rows) => new Set(rows.filter(({ prev, next }) => !prev && !next).map(({ name }) => name));

/** `words` without a step that means another thing: where `step` or `steps` stays, it stays in a longer name too, but never as the step of a cue. */
const withoutSteps = (words, stays) => words.filter((word, at) => !(/^steps?$/.test(word) && stays.has(word) && words[at - 1] !== "cue"));

/** The paths with an old word in the name of the file or of a folder, when neither that name nor the word stays there. */
export function oldPathNames(paths, list) {
  return paths.filter((path) => {
    const stays = inAllPlaces(staysIn(path, list));
    return path
      .split("/")
      .map((part) => part.split(".")[0])
      .some((name) => !stays.has(name) && isOld(wordsOf(name).filter((word) => !stays.has(word))));
  });
}

/**
 * Every name of `source` with an old word that is not in `list.stays`: "path:line: name". In a comment or a string
 * only a name of 2 words or more counts, because one word alone is English there, or a key of a show file.
 */
export function oldNames(path, source, list) {
  const rows = staysIn(path, list);
  const stays = inAllPlaces(rows);
  const staysAt = (name, at) => rows.some((row) => row.name === name && fitsBeside(row, beside(source, at, at + name.length)));
  const lineAt = (at) => source.slice(0, at).split("\n").length;
  return partsOf(path, source).flatMap((part) =>
    [...part.text.matchAll(/[A-Za-z_$][\w$]*/g)]
      .filter(([name]) => ((words) => isOld(withoutSteps(words, stays)) && (part.code || words.length > 1))(wordsOf(name)))
      .filter((m) => !staysAt(m[0], part.at + m.index))
      .map((m) => `${path}:${lineAt(part.at + m.index)}: ${m[0]}`),
  );
}
