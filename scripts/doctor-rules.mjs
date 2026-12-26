// The rules for a package that changes a test (DOCTOR): a check of Doctor says what a test means for the operator.
import { createHash } from "node:crypto";
import { parse } from "@babel/parser";

/** Each node of `node`, outer ones first. */
function* nodesOf(node) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) return yield* node.flatMap((each) => [...nodesOf(each)]);
  if (typeof node.type !== "string") return;
  yield node;
  for (const [key, value] of Object.entries(node)) if (key !== "loc" && value && typeof value === "object") yield* nodesOf(value);
}

const TAG = /@[A-Za-z][A-Za-z0-9-]*/g;
const nameOf = (node) => node?.name ?? node?.value;

/**
 * The tests of a file of Playwright: `{ title, tags }`. The title is its source text, because many titles are templates.
 * A tag is in the title or in `tag` of the test or of a `describe` around it. It can come from a name of the file. A name of a loop has each `tag` of the rows in the file.
 */
export function testsIn(source) {
  const { program } = parse(source, { sourceType: "module", plugins: ["typescript"] });
  const nodes = [...nodesOf(program)];
  const names = new Map(nodes.flatMap((node) => (node.type === "VariableDeclarator" && node.id.type === "Identifier" && node.init ? [[node.id.name, node.init]] : [])));
  const own = (object) => (object?.type === "ObjectExpression" ? object.properties.filter(({ type, key }) => type === "ObjectProperty" && nameOf(key) === "tag").map(({ value }) => value) : []);
  const isTest = ({ type, callee, arguments: given }) => type === "CallExpression" && callee.type === "Identifier" && callee.name === "test" && given.length > 1;
  const isGroup = ({ type, callee }) => type === "CallExpression" && callee.type === "MemberExpression" && nameOf(callee.object) === "test" && nameOf(callee.property) === "describe";
  const options = new Set(nodes.filter((node) => isTest(node) || isGroup(node)).flatMap((node) => node.arguments));
  const rows = () => nodes.filter((node) => !options.has(node)).flatMap(own);
  const read = (node, seen = []) => {
    if (seen.includes(node)) return [];
    const inside = (each) => read(each, [...seen, node]);
    switch (node?.type) {
      case "StringLiteral": return node.value.match(TAG) ?? [];
      case "ArrayExpression": return node.elements.flatMap(inside);
      case "SpreadElement": return inside(node.argument);
      case "ConditionalExpression": return [...inside(node.consequent), ...inside(node.alternate)];
      case "TSAsExpression": return inside(node.expression);
      case "Identifier": return names.has(node.name) ? inside(names.get(node.name)) : rows().flatMap(inside);
      case "MemberExpression": return rows().flatMap(inside);
      default: return [];
    }
  };
  const groups = nodes.filter(isGroup);
  return nodes.filter(isTest).map((node) => {
    const [title] = node.arguments;
    const text = source.slice(title.start, title.end);
    const around = groups.filter(({ start, end }) => start < node.start && node.end <= end);
    const tags = [node, ...around].flatMap((each) => each.arguments.flatMap(own)).flatMap((value) => read(value));
    return { title: text, tags: [...new Set([...tags, ...(text.match(TAG) ?? [])])] };
  });
}

/** The same for each order of the titles. */
export const hashOf = (titles) => createHash("sha256").update([...titles].sort().join("\n")).digest("hex").slice(0, 6);

const linesOf = (text) => text.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#"));
/** What comes after the first word `word` in each of its lines. */
const after = (lines, word) => lines.filter((line) => line.startsWith(`${word} `)).map((line) => line.slice(word.length + 1));

/** The parts of a check that the scripts read. The engine reads the rest. */
export function checkOf(text) {
  const lines = linesOf(text);
  return {
    id: after(lines, "check")[0]?.split(" ")[0] ?? "",
    tags: after(lines, "for").map((line) => line.split(" ")[0]),
    lines,
    /** The desk decides it alone. */
    alone: after(lines, "last").length > 0,
  };
}

/** A serial number of an adapter, and the address of a device: the repository is public. */
const PRIVATE = /\b[A-Z]{2}\d{6}\b|\b\d{1,3}(?:\.\d{1,3}){3}\b/g;

/** The words that a check does not have. A step has a `do`, a `look` and an `until`. */
function lacks({ lines }) {
  const steps = { do: after(lines, "do").length, look: after(lines, "look").length, until: after(lines, "until").length };
  const most = Math.max(...Object.values(steps));
  const breaks = after(lines, "breaks").map((line) => line.split(" finds ")[1] ?? "");
  const found = breaks.flatMap((rules) => rules.split(", "));
  const rules = after(lines, "rule").map((rule) => rule.split(" at ")[0].trim());
  return [
    ...Object.keys(steps).filter((word) => steps[word] < most).map((word) => `a step has no line ${word}`),
    ...(after(lines, "ask").some((ask) => !/ because \S+ "/.test(ask)) ? ["a question has no because, the reason why the desk cannot decide it"] : []),
    ...(breaks.length === 0 ? ["it has no line breaks, a fault that a test plants"] : rules.filter((rule) => !found.includes(rule)).map((rule) => `no line breaks finds the rule ${rule}`)),
  ];
}

/** Why the line `tests` of a check is not right. The titles of its tests changed, or a test came. */
function changed({ lines, tags }, tests) {
  const now = hashOf(tests.filter((test) => test.tags.some((tag) => tags.includes(tag.slice(1)))).map(({ title }) => title));
  const same = after(lines, "same").some((line) => new RegExp(`^${now} "[^"]+"$`).test(line));
  return after(lines, "tests")[0] === now || same ? [] : [`its tests changed. When the operator has something new to see, add a line for, and "tests ${now}". Else add: same ${now} "REASON"`];
}

/** What `tests`, the files `checks` ({ name: text }), `none.txt` and `start.txt` have wrong, each as a sentence. */
export function doctorFaults({ tests, checks, none, start }) {
  const all = Object.entries(checks).map(([file, text]) => ({ file, text, ...checkOf(text) }));
  const out = linesOf(none).map((line) => ({ line, tag: line.split(" ")[0], ...(/^\S+(?: (?<check>[a-z][a-z-]*))? "[^"]+"$/.exec(line)?.groups ?? { wrong: true }) }));
  const known = new Set([...linesOf(start), ...all.flatMap(({ tags }) => tags), ...out.map(({ tag }) => tag)]);
  /** The checks that have a test with this tag. */
  const besides = (tag) => {
    const others = tests.filter(({ tags }) => tags.includes(`@${tag}`)).flatMap(({ tags }) => tags.map((each) => each.slice(1)));
    return all.filter(({ tags }) => tags.some((each) => others.includes(each))).map(({ id }) => id);
  };
  const news = [...new Set(tests.flatMap(({ tags }) => tags.map((tag) => tag.slice(1))))].filter((tag) => !known.has(tag));
  return [
    ...all.flatMap((check) => [...lacks(check), ...changed(check, tests), ...(check.text.match(PRIVATE) ?? []).map((found) => `it has private data: ${found}`)].map((fault) => `doctor/${check.file}: ${fault}`)),
    ...(none.match(PRIVATE) ?? []).map((found) => `doctor/none.txt has private data: ${found}`),
    ...out.flatMap(({ line, tag, check, wrong }) => {
      if (wrong) return [`doctor/none.txt: a line is TAG [CHECK] "REASON". It is: ${line}`];
      const near = besides(tag);
      return near.length > 0 && !near.includes(check) ? [`doctor/none.txt: a test of ${tag} is also a test of the check ${near.join(", ")}. Name the check: ${tag} ${near[0]} "REASON"`] : [];
    }),
    ...news.map((tag) => {
      const near = besides(tag);
      return `the tag ${tag} is new. Add to a check in doctor/${near.length > 0 ? `, for example ${near.join(", ")}` : ""}: for ${tag} asks QUESTION "WHAT IS NEW". Or add to doctor/none.txt: ${tag} ${near[0] ? `${near[0]} ` : ""}"REASON"`;
    }),
  ];
}
