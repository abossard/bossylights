// The rules of the layout system for the sources under ui/src, and the count of the places that break them.
// Pure: check-ui.mjs reads the files.
import { basename } from "node:path";
import { parse as parseTsx } from "@babel/parser";
import postcss from "postcss";

/** The CSS files that draw on a canvas of their own: they may set sizes, and `frame.css` also reacts to the window. */
const CANVAS = ["frame.css", "cell.css", "patch-grid.css", "phases.css", "timeline.css", "picture.css", "engine.css"];
const KIT_SELECTOR_ALLOWED = ["cell.css", "timeline.css"];
/** What a view file may set. */
const PAINT = /^(color|background(-.+)?|border(-.+)?|outline(-.+)?|opacity|box-shadow|text-decoration(-.+)?|text-transform|letter-spacing|font-weight|cursor|transition(-.+)?|fill|stroke(-.+)?)$/;
const RAW = new Set(["button", "input", "select", "textarea", "h1", "h2", "h3", "h4", "h5", "h6", "p", "ul", "ol", "table"]);
/** What only the kit draws in the new window. */
const CONTROL = new Set(["button", "input", "select", "textarea"]);
const LEAST_TEXT = 13;
const TARGET = 44;

export const RULES = ["view-property", "view-container", "window-reaction", "kit-selector", "canvas-px", "canvas-font-size", "small-text", "low-target", "kit-import", "raw-element", "tsx-class", "tsx-style", "view-part", "window-px", "window-colour", "window-text"];

/** The last element that `selector` names: what comes after the last combinator that is not in brackets. */
function subjectOf(selector) {
  let [depth, start] = [0, 0];
  for (const [at, sign] of [...selector].entries()) {
    if ("([".includes(sign)) depth += 1;
    else if (")]".includes(sign)) depth -= 1;
    else if (depth === 0 && /[\s>+~]/.test(sign)) start = at + 1;
  }
  return selector.slice(start);
}

/** Whether a rule for `selector` sets the box of a press place, and not only of a text or a sign in it. */
const setsPressPlace = (selector) => /\.k-(btn|pick-opt)(?![\w-])|(^|[(,\s])button\b/.test(subjectOf(selector));

/** Whether `value` lets a press place get smaller than the target: a shorter length, or a size that another box or a text gives. `--fit` is the target in a strip, or the height of a row that is lower. */
function isLow(value) {
  const length = value.match(/^(\d*\.?\d+)(px)?$/);
  return length ? Number(length[1]) < TARGET : !/var\(--(target|fit)\)/.test(value) || /\b(min|clamp)\(/.test(value);
}

/** The new window: its fabric and its widgets. Their sizes are cells, tokens, rem, % and units of the container. */
const inWindow = (file) => /^(fabric|widgets)\//.test(file);
/** The one file of the new window that gives the tokens a value and that reacts to the window. */
const TOKENS = "fabric/fabric.css";
const COLOUR = /#[0-9a-f]{3,8}\b|\b(rgb|hsl|hwb|lab|lch|oklab|oklch)a?\(|\b(white|black|red|green|blue|yellow|orange|gr[ae]y)\b/i;
/** Whether `text` has a size in pixels that is no line and no edge. */
const hasPixels = (text) => [...text.matchAll(/(?<![\w.-])(\d*\.?\d+)px/g)].some(([, n]) => Number(n) > 3);

/** The faults of one CSS file of the new window, as [rule, line]. */
function windowFaults(file, text) {
  const faults = [];
  const at = (rule, node) => faults.push([rule, node.source.start.line]);
  const root = postcss.parse(text);
  root.walkAtRules("media", (rule) => void (file === TOKENS || at("window-reaction", rule)));
  root.walkDecls((decl) => {
    const { prop, value } = decl;
    const token = file === TOKENS && prop.startsWith("--");
    if (hasPixels(value)) at("window-px", decl);
    if (!token && COLOUR.test(value)) at("window-colour", decl);
    if (/^font(-size)?$/.test(prop) && /\d(px|r?em|pt|%)/.test(value.split("/")[0])) at("window-text", decl);
    if (file !== TOKENS && /\d(d|s|l)?v[wh]\b/.test(value)) at("window-reaction", decl);
  });
  return faults;
}

const cssKind = (file) => (file.startsWith("kit/") ? "kit" : CANVAS.includes(basename(file)) ? "canvas" : "view");

/** The faults of one CSS file, as [rule, line]. */
function cssFaults(file, text) {
  const kind = cssKind(file);
  const mayReact = kind === "kit" || basename(file) === "frame.css";
  const faults = [];
  const at = (rule, node) => faults.push([rule, node.source.start.line]);
  const root = postcss.parse(text);
  root.walkAtRules((rule) => {
    if (!mayReact && rule.name === "media") at("window-reaction", rule);
    if (kind === "view" && rule.name === "container") at("view-container", rule);
  });
  root.walkRules((rule) => {
    if (/\.k-/.test(rule.selector) && (kind === "view" || (kind === "canvas" && !KIT_SELECTOR_ALLOWED.includes(basename(file))))) at("kit-selector", rule);
  });
  root.walkDecls((decl) => {
    const { prop, value } = decl;
    const selector = decl.parent.selector ?? "";
    if (!mayReact && /\d(d|s|l)?v[wh]\b/.test(value)) at("window-reaction", decl);
    if (kind === "view" && (prop.startsWith("--") ? /\d(px|r?em)\b/.test(value) : !PAINT.test(prop))) at("view-property", decl);
    if (kind === "canvas" && [...value.matchAll(/(?<![\w.-])(\d*\.?\d+)px/g)].some(([, n]) => Number(n) > 1)) at("canvas-px", decl);
    if (kind === "canvas" && /^font(-size)?$/.test(prop) && /\d(px|r?em)\b/.test(value)) at("canvas-font-size", decl);
    // The first length of a size is its floor, also in clamp(10px, ..., 14px). In the short form `font` the size is before the "/" of the line height.
    const size = /^font(-size)?$/.test(prop) && value.split("/")[0].match(/(\d*\.?\d+)px/);
    if (size && Number(size[1]) < LEAST_TEXT) at("small-text", decl);
    if (/^min-(height|width)$/.test(prop) && isLow(value) && (decl.parent.selectors ?? []).some((each) => setsPressPlace(each) && !each.includes("[data-compact"))) at("low-target", decl);
  });
  return faults;
}

function walk(node, visit) {
  if (Array.isArray(node)) return node.forEach((each) => walk(each, visit));
  if (!node || typeof node.type !== "string") return;
  visit(node);
  for (const [key, child] of Object.entries(node)) if (key !== "loc" && child && typeof child === "object") walk(child, visit);
}

/** The faults of one view TSX file, as [rule, line]. `canvasClasses` are the class names that a canvas CSS file selects: only they may be written. */
function tsxFaults(text, canvasClasses) {
  const faults = [];
  const at = (rule, node) => faults.push([rule, node.loc.start.line]);
  const ast = parseTsx(text, { sourceType: "module", plugins: ["typescript", "jsx"] });
  walk(ast.program, (node) => {
    if (node.type === "ImportDeclaration" && /^\.\/kit\//.test(node.source.value) && !/^\.\/kit\/(index|situations)/.test(node.source.value)) at("kit-import", node);
    if (node.type !== "JSXOpeningElement") return;
    if (RAW.has(node.name.name)) at("raw-element", node);
    const attributes = node.attributes.filter((each) => each.type === "JSXAttribute");
    const named = (name) => attributes.find((each) => each.name.name === name);
    const words = named("class")?.value?.value?.split(/\s+/) ?? [];
    const canvas = words.length > 0 && words.every((word) => canvasClasses.has(word));
    for (const name of ["class", "classList", "style"]) if (named(name) && !canvas) at(name === "style" ? "tsx-style" : "tsx-class", named(name));
  });
  return faults;
}

/** The faults of one TSX file of the new window. A widget draws its controls with the kit. */
function windowTsxFaults(file, text) {
  const faults = [];
  walk(parseTsx(text, { sourceType: "module", plugins: ["typescript", "jsx"] }).program, (node) => {
    if (file.startsWith("widgets/") && node.type === "JSXOpeningElement" && CONTROL.has(node.name.name)) faults.push(["raw-element", node.loc.start.line]);
    if ((node.type === "StringLiteral" && hasPixels(node.value)) || (node.type === "TemplateElement" && hasPixels(node.value.raw))) faults.push(["window-px", node.loc.start.line]);
  });
  return faults;
}

const faultsOf = (file, text, canvasClasses) => {
  if (file.endsWith(".css")) return inWindow(file) ? windowFaults(file, text) : cssFaults(file, text);
  if (!file.endsWith(".tsx") || file.startsWith("kit/") || file === "desk.tsx") return [];
  return inWindow(file) ? windowTsxFaults(file, text) : tsxFaults(text, canvasClasses);
};

/** The names that the `View` of the kit gets in one TSX file. The file may import `View` under another name. */
function viewsIn(text) {
  const part = text.match(/import \{[^}]*\bView as (\w+)[^}]*\} from "\.\/kit\/index/)?.[1] ?? "View";
  return [...text.matchAll(new RegExp(`<${part}\\s(?:[^<>]*\\s)?name="([^"]+)"`, "g"))].map(([, name]) => name);
}

/** Each view of `layouts.ts` that no TSX file draws with the `View` of the kit. */
function viewFaults(sources) {
  const list = sources["layouts.ts"]?.match(/export const VIEWS[^=]*=\s*\[([^\]]*)\]/)?.[1];
  if (list === undefined) return [{ rule: "view-part", file: "layouts.ts", line: 0 }];
  const drawn = new Set(Object.entries(sources).filter(([file]) => file.endsWith(".tsx")).flatMap(([, text]) => viewsIn(text)));
  return [...list.matchAll(/"([^"]+)"/g)]
    .filter(([, view]) => !drawn.has(view))
    .map(([, view]) => ({ rule: "view-part", file: `view ${view}`, line: 0 }));
}

/** The faults of the sources, a map from a path under ui/src to its text, as {rule, file, line}. */
export function uiFaults(sources) {
  const files = Object.keys(sources);
  const canvasClasses = new Set(files.filter((file) => file.endsWith(".css") && cssKind(file) === "canvas").flatMap((file) => [...sources[file].matchAll(/\.([a-z][\w-]*)/gi)].map((match) => match[1])));
  const found = files.flatMap((file) => faultsOf(file, sources[file], canvasClasses).map(([rule, line]) => ({ rule, file, line })));
  return [...found, ...viewFaults(sources)];
}

/** One number for each rule, also 0. */
export const countsOf = (faults) => Object.fromEntries(RULES.map((rule) => [rule, faults.filter((fault) => fault.rule === rule).length]));

/** The numbers that rose and that fell against the baseline, each as { rule, from, to }. */
export function compare(counts, baseline) {
  const all = RULES.map((rule) => ({ rule, from: baseline[rule] ?? 0, to: counts[rule] ?? 0 }));
  return { rose: all.filter(({ from, to }) => to > from), fell: all.filter(({ from, to }) => to < from) };
}
