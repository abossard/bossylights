// CI judges what is sent, never how fast. A test that compares an elapsed time with a
// bound would fail on a noisy runner. Allowed: a literal bound of a second or more, or a
// bound that is not a literal on a line marked `// guard` (a hang guard of seconds).
// A test also takes each time that it gives to `clock.advance` from its data: a fade time, a hold, a time of a requirement,
// or the frame period of an output. It does not write a number literal, alone or as a margin.

/** Folders whose tests the check reads. */
export const CHECKED = ["crates", "e2e", "shell"];

const SECOND_MS = 1000;
const COMPARE = /[<>]=?|\bassert_(?:eq|ne)!|toBeLessThan|toBeGreaterThan/;
const ELAPSED = /\.elapsed\(\)|\.duration_since\(|Instant::now\(\)\s*-|Date\.now\(\)|performance\.now\(\)/;

/** The bound in milliseconds when the line writes one, else undefined. */
function boundMs(line) {
  const from = line.match(/Duration::from_(millis|micros|nanos|secs_f64|secs_f32|secs)\(\s*([\d._]+)/);
  if (from) {
    const n = Number(from[2].replaceAll("_", ""));
    const unit = { millis: 1, micros: 1e-3, nanos: 1e-6, secs_f64: 1000, secs_f32: 1000, secs: 1000 }[from[1]];
    return n * unit;
  }
  const as = line.match(/as_(millis|micros|nanos)\(\)\s*[<>]=?\s*([\d._]+)/);
  if (as) return Number(as[2].replaceAll("_", "")) * { millis: 1, micros: 1e-3, nanos: 1e-6 }[as[1]];
  const js = line.match(/toBe(?:LessThan|GreaterThan)\(\s*([\d._]+)/);
  return js ? Number(js[1].replaceAll("_", "")) : undefined;
}

const WAIT = /\bwaitForTimeout\(/;
const SLEEP = /\bsleep\(\s*Duration::from_(millis|micros|nanos|secs_f64|secs_f32)\(\s*([\d._]+)/;
const SLEEP_CONSTANT = /\bsleep\(\s*[A-Z][A-Z0-9_]*\s*\)/; // a named time: its size is not known here
const GUARD = /\/\/\s*guard\b/; // a hang guard of seconds, on a bound that is not a literal
const POLL = /\/\/\s*poll\b/;

/** True when the statement sleeps under a second, or waits for a fixed time, and is not marked `// poll`. */
function fixedWait(statement) {
  if (POLL.test(statement)) return false;
  if (WAIT.test(statement) || SLEEP_CONSTANT.test(statement)) return true;
  const sleep = statement.match(SLEEP);
  if (!sleep) return false;
  const n = Number(sleep[2].replaceAll("_", ""));
  const unit = { millis: 1, micros: 1e-3, nanos: 1e-6, secs_f64: 1000, secs_f32: 1000 }[sleep[1]];
  return n * unit < SECOND_MS;
}

/** The statements of a source with the line each starts on: lines are joined up to one that ends in `;`, `{`, or `}`. */
function statements(source) {
  const found = [];
  let text = "";
  let from = 0;
  source.split("\n").forEach((line, at) => {
    if (text === "") from = at + 1;
    text += `${line}\n`;
    if (/[;{}]\s*(?:\/\/.*)?$/.test(line)) {
      found.push({ at: from, text });
      text = "";
    }
  });
  if (text.trim() !== "") found.push({ at: from, text });
  return found;
}

/**
 * Every statement of a test file that compares an elapsed time with anything but a literal of a second or more (or a `// guard`),
 * or sleeps or waits a fixed time under a second without the `// poll` mark: "path:line: text".
 * A wait that polls a condition is marked `// poll` and is guarded by seconds.
 */
export function timingBounds(path, source) {
  return statements(source).flatMap(({ at, text }) => {
    const bound = boundMs(text);
    const safe = (bound !== undefined && bound >= SECOND_MS) || GUARD.test(text);
    const compares = ELAPSED.test(text) && COMPARE.test(text) && !safe;
    const first = text.split("\n").find((line) => line.trim() !== "") ?? "";
    return compares || fixedWait(text) ? [`${path}:${at + text.split("\n").findIndex((l) => l.trim() !== "")}: ${first.trim()}`] : [];
  });
}

const RETRY = /\bexpect\s*\.\s*poll\b|\.poll\s*\(|\.toPass\s*\(/;

/** A source with no comment: a comment that names a poll is no poll. Blank lines stay, so line numbers stay. */
const withoutComments = (source) =>
  source
    .replace(/^\s*\/\*[\s\S]*?\*\//gm, (block) => block.replace(/[^\n]/g, ""))
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");

/**
 * Every statement of a file of `e2e/` that tries a condition again and again: `expect.poll`, also with its call on the next line, and `toPass`: "path:line: text".
 * A test waits for an event, or for a web-first assertion where no event exists.
 */
export function pollsIn(path, source) {
  if (!/(^|\/)e2e\//.test(path)) return [];
  return statements(withoutComments(source)).flatMap(({ at, text }) => {
    const first = text.split("\n").findIndex((line) => line.trim() !== "");
    return RETRY.test(text) ? [`${path}:${at + first}: ${text.split("\n")[first].trim()}`] : [];
  });
}

/** The call of an advance of the clock of a test: `clock.advance(`, `again.clock.advance(`, `clockAgain.advance(`. */
const ADVANCE = /\b[\w.]*[cC]lock\w*\.advance\s*\(/g;
const NUMBER = String.raw`\d[\d_]*(?:\.\d+)?`;
/** Number literals with nothing else: `500`, `500 * 1`, `1.5 / 2`. */
const LITERALS = String.raw`${NUMBER}(?:\s*[*/]\s*${NUMBER})*`;
/**
 * A number literal that is the whole argument, or the operand of a `+` or a `-`, to the right or to the left: a margin.
 * It stands also in a group of parentheses that is only arithmetic. A factor or a divisor of a time, as in `fadeOut * 1000`,
 * `2 * period` or `FADE_MS / 2`, and a number inside a call, as in `Math.ceil((beats + 0.25) * 60_000 / bpm)`, are conversions of a time.
 */
const LITERAL_TIME = new RegExp(
  String.raw`^[\s(]*${LITERALS}[\s)]*$` +
    String.raw`|[+-][\s(]*${LITERALS}(?![\w.])(?!\s*[*/])` +
    String.raw`|(?<![\w.]|[*/][\s(]*)${LITERALS}(?![\w.])[\s)]*[+-]`,
);

/** The argument of the call that starts at `from` in `text`: the text up to the closing parenthesis. */
function argumentOf(text, from) {
  let depth = 1;
  let at = from;
  for (; at < text.length && depth > 0; at += 1) depth += text[at] === "(" ? 1 : text[at] === ")" ? -1 : 0;
  return text.slice(from, at - 1);
}

/** A `(` after this opens the arguments of a call, and `await (` does not. */
const CALLED = /[\w$\])]$/;
const AWAITED = /(?:^|[^\w$])await$/;

/** The argument with the arguments of each call and each bracket group blanked. A group of parentheses that is only arithmetic stays. */
function outside(time) {
  const hides = []; // One flag for each open group: true when the group hides its text.
  return [...time].map((c, at) => {
    if ("([".includes(c)) {
      const before = time.slice(0, at).trimEnd();
      hides.push(c === "[" || (CALLED.test(before) && !AWAITED.test(before)));
    }
    const kept = hides.includes(true) ? " " : c;
    if (")]".includes(c)) hides.pop();
    return kept;
  }).join("");
}

/**
 * Every `clock.advance` call of a file of `e2e/` with a number literal as its time, or with a number literal as a margin: "path:line: call".
 * A test gives the clock a fade time, a hold, a time of a requirement, or the frame period of an output: a time from its data.
 */
export function advancesIn(path, source) {
  if (!/(^|\/)e2e\//.test(path)) return [];
  const code = withoutComments(source);
  return [...code.matchAll(ADVANCE)].flatMap((call) => {
    const time = argumentOf(code, call.index + call[0].length);
    const line = code.slice(0, call.index).split("\n").length;
    return LITERAL_TIME.test(outside(time)) ? [`${path}:${line}: ${call[0]}${time.replace(/\s+/g, " ").trim()})`] : [];
  });
}

/** The test code of a file: all of a tests or e2e file, the `#[cfg(test)]` module of a source file. Earlier lines are blanked so line numbers stay. */
export function testSource(path, source) {
  if (/(^|\/)(tests|e2e)\//.test(path)) return source;
  const at = source.search(/^#\[cfg\(test\)\]/m);
  return at === -1 ? "" : source.slice(0, at).replace(/[^\n]/g, "") + source.slice(at);
}

// Files the check reads: Rust and TypeScript sources, whose test code is picked by testSource.
export const isTestFile = (path) => /\.(rs|ts|mjs)$/.test(path);
