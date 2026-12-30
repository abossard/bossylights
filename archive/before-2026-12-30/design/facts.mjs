// Makes the tables of a design study from the code: each state and who asks for it, each field that the window reads, each place that sends, rules that look the same, and files that change together.
//   nice -n 19 node facts.mjs CHECKOUT
// CHECKOUT/design/catalog.mjs says under `facts` where the parts are, and `out` is the folder of the tables. The index of rust-analyzer takes minutes in a large project, so this is no part of the checks.
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { closeSync, createReadStream, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TEST_ATTRIBUTE, TEST_FILE, TEST_FOLDERS } from "./check.mjs";

const CODE = resolve(process.argv[2]);
const { facts: OF } = (await import(pathToFileURL(join(CODE, "design/catalog.mjs")))).default;
const { window: WINDOW } = OF;
const { contract: CONTRACT = { requests: [] }, port: PORT } = WINDOW ?? {};
const ASKS = OF.asks ?? [];
const HERE = join(CODE, OF.out);
mkdirSync(HERE, { recursive: true });
const started = Date.now();
const say = (...words) => console.log(`${((Date.now() - started) / 1000).toFixed(1)}s`, ...words);
const git = (...args) => execFileSync("git", ["-C", CODE, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
const flat = (text, max = 160) => { const one = String(text ?? "").replace(/\s+/g, " ").trim(); return one.length > max ? `${one.slice(0, max - 3)}...` : one; };
const group = (rows, key) => { const map = new Map(); for (const row of rows) { const k = key(row); if (!map.has(k)) map.set(k, []); map.get(k).push(row); } return map; };
const uniq = (list) => [...new Set(list)];
function write(name, columns, rows) {
  writeFileSync(`${HERE}/${name}`, [columns.join("\t"), ...rows.map((row) => columns.map((c) => flat(row[c], 400)).join("\t"))].join("\n") + "\n");
  say(name, rows.length, "rows");
}
const isTestFile = (file) => OF.onlyTests?.test(file) || file.split("/").some((part) => part === TEST_FILE || TEST_FOLDERS.includes(part)) || /\.test\.(mjs|ts)$/.test(file);

// ---------- Rust: the syntax tree of rust-analyzer, and the references of its index

const rustFiles = git("ls-files", "--", ...OF.rust).split("\n").filter((f) => f.endsWith(".rs") && !isTestFile(f) && !f.endsWith("build.rs"));

/** One file as a tree. A node has its kind, its bytes, its parent and its children; blanks and plain comments are out. */
function rustTree(file) {
  return new Promise((done, fail) => {
    const bytes = readFileSync(`${CODE}/${file}`);
    const child = execFile("rust-analyzer", ["parse"], { maxBuffer: 1 << 28 }, (error, dump) => {
      if (error) return fail(error);
      const starts = [0];
      bytes.forEach((byte, i) => { if (byte === 10) starts.push(i + 1); });
      const stack = [];
      let root;
      for (const line of dump.split("\n")) {
        const m = /^( *)([A-Z_0-9]+)@(\d+)\.\.(\d+)( ")?/.exec(line);
        if (!m || m[2] === "WHITESPACE" || m[2] === "COMMENT") continue;
        const depth = m[1].length / 2;
        const node = { k: m[2], s: +m[3], e: +m[4], c: [], p: stack[depth - 1], leaf: Boolean(m[5]), file };
        root ??= node;
        node.p?.c.push(node);
        stack[depth] = node;
      }
      done({ file, bytes, starts, root });
    });
    child.stdin.end(bytes);
  });
}
const trees = new Map();
{
  const queue = [...rustFiles];
  await Promise.all(Array.from({ length: 8 }, async () => { while (queue.length) { const tree = await rustTree(queue.pop()); trees.set(tree.file, tree); } }));
}
say("parsed", trees.size, "Rust files");
const text = (n) => trees.get(n.file).bytes.toString("utf8", n.s, n.e);
const lineOf = (tree, at) => { let lo = 0, hi = tree.starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tree.starts[mid] <= at) lo = mid; else hi = mid - 1; } return lo; };
const place = (n) => `${n.file}:${lineOf(trees.get(n.file), n.s) + 1}`;
const kid = (n, ...kinds) => n?.c.find((c) => kinds.includes(c.k));
const nameOf = (n) => { const name = kid(n, "NAME"); return name ? text(name) : ""; };
function* walk(n) { yield n; for (const c of n.c) yield* walk(c); }
const leaves = (n) => { const out = []; for (const x of walk(n)) if (x.leaf && !/COMMENT/.test(x.k)) out.push(x); return out; };
const up = (n, ...kinds) => { let x = n.p; while (x && !kinds.includes(x.k)) x = x.p; return x; };
function leafAt(tree, at) { let n = tree.root; while (!n.leaf) { const next = n.c.find((c) => c.s <= at && at < c.e); if (!next) return undefined; n = next; } return n; }
const attrs = (n) => n.c.filter((c) => c.k === "ATTR").map(text).join(" ");
const TESTS = new RegExp(TEST_ATTRIBUTE);
function inTest(n) { for (let x = n; x; x = x.p) if ((x.k === "MODULE" || x.k === "FN" || x.k === "IMPL") && TESTS.test(attrs(x))) return true; return false; }
/** The function around a node, with its type and its module: `Front::runs`. */
function around(n) {
  const fn = up(n, "FN");
  const impl = up(fn ?? n, "IMPL", "TRAIT");
  const type = impl && (impl.k === "TRAIT" ? nameOf(impl) : text(impl.c.filter((c) => /_TYPE$/.test(c.k)).at(-1) ?? impl).replace(/<.*$/s, ""));
  return [type, fn ? nameOf(fn) : (nameOf(up(n, "CONST", "STATIC", "STRUCT", "ENUM") ?? { c: [] }) || "(module)")].filter(Boolean).join("::");
}
const crateOf = (file) => (file.startsWith("crates/") ? file.split("/")[1] : file.split("/")[0]);

{
  const index = openSync(`${HERE}/rust.lsif`, "w");
  const { status, error } = spawnSync("rust-analyzer", ["lsif", "."], { cwd: CODE, stdio: ["ignore", index, "ignore"] });
  closeSync(index);
  if (status !== 0) throw new Error(`rust-analyzer made no index: ${error?.message ?? `it ended with ${status}`}`);
  say("made the index");
}
const lsif = { ranges: new Map(), docs: new Map(), docOf: new Map(), next: new Map(), refsOf: new Map(), items: new Map(), at: new Map() };
{
  const rows = createInterface({ input: createReadStream(`${HERE}/rust.lsif`) });
  for await (const row of rows) {
    if (/"label":"(hoverResult|textDocument\/hover|moniker|packageInformation|foldingRangeResult|textDocument\/foldingRange|definitionResult|textDocument\/definition|referenceResult|resultSet)"/.test(row)) continue;
    const o = JSON.parse(row);
    if (o.label === "range") lsif.ranges.set(o.id, o);
    else if (o.label === "document") lsif.docs.set(o.id, relative(CODE, fileURLToPath(o.uri)));
    else if (o.label === "contains") { if (lsif.docs.has(o.outV)) for (const id of o.inVs) lsif.docOf.set(id, lsif.docs.get(o.outV)); }
    else if (o.label === "next") lsif.next.set(o.outV, o.inV);
    else if (o.label === "textDocument/references") lsif.refsOf.set(o.outV, o.inV);
    else if (o.label === "item" && o.property) { if (!lsif.items.has(o.outV)) lsif.items.set(o.outV, []); lsif.items.get(o.outV).push(o); }
  }
  for (const [id, r] of lsif.ranges) { const doc = lsif.docOf.get(id); if (trees.has(doc)) lsif.at.set(`${doc}:${r.start.line}:${r.start.character}`, id); }
}
say("read the index:", lsif.ranges.size, "ranges");
if (!lsif.ranges.size) throw new Error("rust.lsif is empty");
const utf16 = (tree, at) => { const line = lineOf(tree, at); return `${tree.file}:${line}:${tree.bytes.toString("utf8", tree.starts[line], at).length}`; };
const itemsAt = (key) => lsif.items.get(lsif.refsOf.get(lsif.next.get(lsif.at.get(key)))) ?? [];
/** The leaves in the product code that refer to the name node `name`. */
function references(name) {
  const tree = trees.get(name.file);
  const out = new Map();
  for (const item of itemsAt(utf16(tree, name.s))) {
    if (item.property !== "references") continue;
    for (const id of item.inVs) {
      const doc = trees.get(lsif.docOf.get(id));
      if (!doc) continue;
      const { line, character } = lsif.ranges.get(id).start;
      const start = doc.starts[line];
      const at = start + Buffer.byteLength(doc.bytes.toString("utf8", start, doc.starts[line + 1]).slice(0, character));
      const leaf = leafAt(doc, at);
      if (leaf && text(leaf) === text(name)) out.set(`${doc.file}:${at}`, leaf);
    }
  }
  return [...out.values()];
}
/** The definition behind a name leaf: the file and the line, or nothing for code outside the project. */
function definedIn(leaf) {
  const id = itemsAt(utf16(trees.get(leaf.file), leaf.s)).find((i) => i.property === "definitions")?.inVs[0];
  return id === undefined ? undefined : { file: lsif.docOf.get(id), line: lsif.ranges.get(id).start.line + 1 };
}

const PATTERN = /_PAT$/;
const inner = (pattern) => pattern.c.filter((c) => PATTERN.test(c.k));
/** True when a pattern takes every value. */
function takesAll(pattern) {
  if (["WILDCARD_PAT", "REST_PAT"].includes(pattern.k)) return true;
  if (pattern.k === "IDENT_PAT") return inner(pattern).every(takesAll) && /^(ref |mut )*[a-z_]/.test(text(pattern));
  return ["PAREN_PAT", "REF_PAT", "TUPLE_PAT"].includes(pattern.k) && inner(pattern).every(takesAll);
}
/** If a pattern takes a value that the use at `trail` does not name: 2 for each such value, 1 only together with
 * other values, such as `(_, true)`, 0 for none. With 1 the compiler can still ask for a new state. */
function takesRest(pattern, trail) {
  if (!pattern) return 0;
  if (takesAll(pattern)) return 2;
  if (["PAREN_PAT", "REF_PAT", "OR_PAT"].includes(pattern.k)) return Math.max(0, ...inner(pattern).map((c) => takesRest(c, trail)));
  if (pattern.k === "IDENT_PAT") return takesRest(inner(pattern)[0], trail);
  if (!trail.length) return 0;
  const [step, ...rest] = trail;
  if (pattern.k !== step.kind || (step.path && text(kid(pattern, "PATH") ?? pattern) !== step.path)) return 0;
  let own, others;
  if (pattern.k === "RECORD_PAT") {
    const fields = (kid(pattern, "RECORD_PAT_FIELD_LIST")?.c ?? []).filter((f) => f.k === "RECORD_PAT_FIELD");
    const field = fields.find((f) => fieldName(f) === step.at);
    own = field ? takesRest(inner(field)[0], rest) : 2;
    others = fields.filter((f) => f !== field).map((f) => inner(f)[0]);
  } else {
    const parts = inner(pattern);
    own = parts[step.at] ? takesRest(parts[step.at], rest) : parts.some((c) => c.k === "REST_PAT") ? 2 : 0;
    others = parts.filter((_, k) => k !== step.at);
  }
  return own && others.every((o) => !o || takesAll(o)) ? own : Math.min(own, 1);
}
const fieldName = (f) => { const name = kid(f, "NAME_REF"); return name ? text(name) : text(f).replace(/^(ref |mut )*/, "").split(/[^\w]/)[0]; };
/** The way from the pattern of an arm down to the use. */
function trailTo(top, node) {
  const trail = [];
  for (let x = node; x !== top; x = x.p) {
    const p = x.p;
    if (["TUPLE_PAT", "TUPLE_STRUCT_PAT", "SLICE_PAT"].includes(p.k) && PATTERN.test(x.k)) trail.unshift({ kind: p.k, at: p.c.filter((c) => PATTERN.test(c.k)).indexOf(x), path: p.k === "TUPLE_STRUCT_PAT" ? text(kid(p, "PATH")) : undefined });
    if (p.k === "RECORD_PAT_FIELD") { const record = up(p, "RECORD_PAT"); trail.unshift({ kind: "RECORD_PAT", at: fieldName(p), path: text(kid(record, "PATH")) }); }
  }
  return trail;
}
/** How the code uses an enum variant: the way, the expression that asks, and the names of the other patterns. */
function wayOfVariant(leaf) {
  if (up(leaf, "USE")) return undefined;
  const macro = up(leaf, "MACRO_CALL");
  if (macro) {
    // A macro in a macro, such as assert!(matches!(..)), is only a list of tokens: the innermost name before `!` counts.
    let tree = leaf, name;
    while (name === undefined) {
      tree = up(tree, "TOKEN_TREE", "MACRO_CALL");
      if (tree.k === "MACRO_CALL") return undefined;
      const beside = tree.p.c, i = beside.indexOf(tree);
      if (tree.p.k === "MACRO_CALL") name = text(kid(tree.p, "PATH"));
      else if (beside[i - 1]?.k === "BANG" && beside[i - 2]?.k === "IDENT") name = text(beside[i - 2]);
    }
    const tokens = leaves(tree);
    const at = tokens.indexOf(leaf);
    if (/(^|::)(debug_)?assert_(eq|ne)$/.test(name)) return { way: "==", at: tree };
    // The token before the path `Enum::Variant`, and the one after the variant and its braces.
    let first = at;
    while (first >= 3 && text(tokens[first - 1]) === ":" && text(tokens[first - 2]) === ":") first -= 3;
    let level = 0, comma = -1, guard = false, inPattern = false;
    if (/(^|::)(assert_)?matches$/.test(name)) {
      tokens.forEach((t, i) => {
        if (/^(L_PAREN|L_CURLY|L_BRACK)$/.test(t.k)) level++;
        if (/^(R_PAREN|R_CURLY|R_BRACK)$/.test(t.k)) level--;
        if (t.k === "COMMA" && level === 1 && comma < 0) comma = i;
        if (comma > 0 && t.k === "IF_KW" && level === 1 && i < at) guard = true;
      });
      inPattern = comma > 0 && at > comma && !guard;
      if (inPattern) return { way: "matches!", at: tree };
    }
    const before = tokens.slice(Math.max(0, first - 2), first).map(text).join("");
    const after = tokens.slice(at + 1, at + 3).map(text).join("");
    return { way: /[=!]=$/.test(before) || /^[=!]=/.test(after) ? "==" : "construct", at: tree };
  }
  let top, x = leaf;
  while (x.p && !PATTERN.test(x.k) && !["STMT_LIST", "ARG_LIST", "MATCH_ARM"].includes(x.k)) x = x.p;
  if (PATTERN.test(x.k)) {
    for (let y = x; y.p && (PATTERN.test(y.k) || /PAT_FIELD|TUPLE_PAT/.test(y.k)); y = y.p) if (PATTERN.test(y.k)) top = y;
    const holder = top.p;
    if (holder.k === "MATCH_ARM") {
      const match = up(holder, "MATCH_EXPR");
      const trail = trailTo(top, x);
      const rest = Math.max(...kid(match, "MATCH_ARM_LIST").c.map((arm) => (arm.k === "MATCH_ARM" && !kid(arm, "MATCH_GUARD") ? takesRest(inner(arm)[0], trail) : 0)));
      return { way: ["full match", "match with a partial rest arm", "match with a rest arm"][rest], at: match };
    }
    if (holder.k === "LET_EXPR") return { way: "if let", at: holder };
    if (holder.k === "LET_STMT") return { way: kid(holder, "LET_ELSE") ? "let else" : "let", at: holder };
    return { way: "pattern", at: holder };
  }
  for (let y = leaf; y.p && !["STMT_LIST", "CLOSURE_EXPR", "MATCH_ARM", "BLOCK_EXPR"].includes(y.k); y = y.p) {
    if (y.k === "BIN_EXPR") { const op = y.c.find((c) => c.leaf)?.k; if (/^(EQ2|NEQ|L_ANGLE|R_ANGLE|LTEQ|GTEQ)$/.test(op)) return { way: "==", at: y }; if (op !== undefined) break; }
    if (y.k === "CALL_EXPR" && !/^(Some|Ok|Err|&|(\w+::)*[A-Z]\w*)$/.test(text(y.c[0]))) break;
  }
  return { way: "construct", at: leaf };
}

const DERIVED_KIND = (node, variants) => {
  const name = nameOf(node);
  if (/(Command|Request|Press|Action)$/.test(name)) return "command";
  if (/(Error|Refusal|Refused|Problem|Unopened|Failure|Why)$/.test(name)) return "refusal";
  return variants.every((v) => !v.c.some((c) => /FIELD_LIST$/.test(c.k))) ? "kind" : "state";
};
/** The names that the index has no entry for, by their text: a few places in the code are not in it. */
const unindexed = new Map();
{
  let all = 0, gone = 0;
  const files = new Map();
  for (const tree of trees.values()) for (const leaf of walk(tree.root)) if (leaf.k === "IDENT" && leaf.p.k === "NAME_REF") {
    all++;
    if (lsif.at.has(utf16(tree, leaf.s))) continue;
    gone++;
    files.set(tree.file, (files.get(tree.file) ?? 0) + 1);
    const path = up(leaf, "PATH"), before = path && kid(path, "PATH");
    if (before) { const key = `${text(before).split("::").pop()}::${text(leaf)}`; unindexed.set(key, [...(unindexed.get(key) ?? []), leaf]); }
  }
  say(`names with no entry in the index: ${gone} of ${all}, most in`, [...files].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([f, n]) => `${f} ${n}`).join(", "));
}
const states = [];
const enums = new Map();
const enumNames = new Map();
for (const tree of trees.values()) for (const node of walk(tree.root)) if (node.k === "ENUM") enumNames.set(nameOf(node), (enumNames.get(nameOf(node)) ?? 0) + 1);
/** A Rust type with requests, also one of a part, such as `DoorCommand`. */
const isRequestType = (name) => CONTRACT.requests.some((request) => name.endsWith(request));
const commandUses = [];
for (const tree of trees.values()) for (const node of walk(tree.root)) {
  if (node.k === "ENUM") {
    const variants = kid(node, "VARIANT_LIST")?.c.filter((c) => c.k === "VARIANT") ?? [];
    const name = nameOf(node), kind = DERIVED_KIND(node, variants), owner = place(node);
    enums.set(`${name}@${node.file}`, { name, file: node.file, variants: variants.map(nameOf) });
    const uses = [];
    for (const variant of variants) for (const leaf of [...references(kid(variant, "NAME")), ...(enumNames.get(name) === 1 ? unindexed.get(`${name}::${nameOf(variant)}`) ?? [] : [])]) {
      const found = wayOfVariant(leaf);
      if (!found) continue;
      const row = { type: name, kind, owner, variant: nameOf(variant), place: place(leaf), function: around(leaf), crate: crateOf(leaf.file), way: found.way, asks_at: place(found.at), in_test: inTest(leaf) ? "yes" : "no", leaf, at: found.at };
      uses.push(row);
      if (found.way === "construct" && isRequestType(name)) commandUses.push(row);
    }
    for (const same of group(uses, (r) => (r.way === "construct" ? r : r.at)).values()) for (const row of same) {
      row.compiler_names = row.way === "full match" ? "yes" : row.way === "match with a partial rest arm" ? "read it" : row.way === "construct" ? "no need" : "no";
      row.not_named = row.way === "construct" ? "" : variants.map(nameOf).filter((v) => !same.some((r) => r.variant === v)).join(",");
    }
    states.push(...uses);
    if (!uses.length) states.push({ type: name, kind, owner, variant: "(no use found)", place: owner, function: "", crate: crateOf(node.file), way: "none", compiler_names: "", asks_at: owner, not_named: "", in_test: inTest(node) ? "yes" : "no" });
  }
  // A flag beside a state is a state too.
  if (node.k === "RECORD_FIELD" && /^bool$/.test(text(node.c.at(-1)))) {
    const struct = up(node, "STRUCT", "VARIANT");
    if (!struct) continue;
    for (const leaf of references(kid(node, "NAME"))) states.push({ type: `${nameOf(struct)}.${nameOf(node)}`, kind: "flag", owner: place(node), variant: "bool", place: place(leaf), function: around(leaf), crate: crateOf(leaf.file), way: wayOfFlag(leaf), compiler_names: "no", asks_at: place(leaf), not_named: "", in_test: inTest(leaf) ? "yes" : "no" });
  }
}
function wayOfFlag(leaf) {
  if (up(leaf, "MACRO_CALL")) return "flag in a macro";
  const field = up(leaf, "RECORD_EXPR_FIELD");
  if (field && (field.c[0] === leaf.p || field.s === leaf.s)) return "flag written";
  for (let x = leaf; x.p; x = x.p) {
    const p = x.p;
    if (/^(STMT_LIST|ARG_LIST|CLOSURE_EXPR)$/.test(x.k)) break;
    if (p.k === "BIN_EXPR") { const op = p.c.find((c) => c.leaf)?.k; if (/^(EQ|PIPEEQ|AMPEQ)$/.test(op)) return p.c[0] === x ? "flag written" : "flag read"; return "flag in a condition"; }
    if (p.k === "PREFIX_EXPR" && text(p)[0] === "!") return "flag in a condition";
    if ((p.k === "IF_EXPR" || p.k === "WHILE_EXPR" || p.k === "MATCH_GUARD") && p.c.find((c) => !c.leaf) === x) return "flag in a condition";
    if (p.k === "MATCH_EXPR") return "flag in a condition";
    if (PATTERN.test(p.k)) return "flag in a pattern";
  }
  return "flag read";
}
states.sort((a, b) => a.type.localeCompare(b.type) || a.owner.localeCompare(b.owner) || a.place.localeCompare(b.place, "en", { numeric: true }));

/** Each condition that must hold before the code at `n` runs, from the outside in, up to its function. */
function rustConditions(n) {
  const out = [];
  for (let x = n; x.p && x.k !== "FN"; x = x.p) {
    const p = x.p;
    if (p.k === "IF_EXPR") { const [condition, then] = p.c.filter((c) => !c.leaf); if (x !== condition) out.unshift(`${x === then ? "if" : "else of"} ${text(condition)}`); }
    if (p.k === "MATCH_ARM" && !PATTERN.test(x.k) && x.k !== "MATCH_GUARD") {
      const match = up(p, "MATCH_EXPR"), guard = kid(p, "MATCH_GUARD");
      out.unshift(`match ${text(match.c.find((c) => !c.leaf))} on ${text(p.c.find((c) => PATTERN.test(c.k)))}${guard ? ` ${text(guard)}` : ""}`);
    }
    if (p.k === "METHOD_CALL_EXPR" && x.k === "ARG_LIST" && /^(then|then_some|and_then|map|filter|is_some_and)$/.test(text(kid(p, "NAME_REF")))) out.unshift(`${text(p.c[0])}.${text(kid(p, "NAME_REF"))}`);
    if (p.k === "STMT_LIST") for (const before of p.c.slice(0, p.c.indexOf(x)).reverse()) {
      const branch = before.k === "EXPR_STMT" ? before.c[0] : before;
      if (branch?.k === "IF_EXPR" && [...walk(branch)].some((y) => /^(RETURN|CONTINUE|BREAK)_EXPR$/.test(y.k))) out.unshift(`after a return if ${text(branch.c.find((c) => !c.leaf))}`);
      if (before.k === "LET_STMT" && kid(before, "LET_ELSE")) out.unshift(`after ${text(before)}`);
    }
  }
  return out.map((c) => flat(c, 130));
}
const sends = [];
for (const row of commandUses) if (ASKS.some((part) => row.place.startsWith(part))) sends.push({ side: "server", command: `${row.type}::${row.variant}`, form: "made", place: row.place, function: row.function, condition: rustConditions(row.leaf).join(" && "), reads: "", in_test: row.in_test });
const ownerFns = new Map();
for (const file of rustFiles.filter((f) => f.startsWith(OF.decides))) for (const n of walk(trees.get(file).root)) if (n.k === "FN" && kid(n, "VISIBILITY")) ownerFns.set(place(kid(n, "NAME")), around(kid(n, "NAME")));
for (const file of rustFiles.filter((f) => ASKS.some((part) => f.startsWith(part)))) for (const n of walk(trees.get(file).root)) {
  if (n.k !== "METHOD_CALL_EXPR") continue;
  const to = definedIn(kid(n, "NAME_REF").c[0]);
  const called = to && ownerFns.get(`${to.file}:${to.line}`);
  if (called) sends.push({ side: "server", command: called, form: "call of the owner", place: place(kid(n, "NAME_REF")), function: around(n), condition: rustConditions(n).join(" && "), reads: "", in_test: inTest(n) ? "yes" : "no" });
}

// ---------- the window: the type checker of TypeScript 7

// With no `window` in the settings there is no window: its files are none, and each table about it is empty.
let K = {}, uiFiles = [], project, checker, close = () => {};
if (WINDOW) {
  const need = createRequire(`${CODE}/package.json`);
  const { API } = await import(pathToFileURL(need.resolve("typescript/unstable/sync")));
  ({ SyntaxKind: K } = await import(pathToFileURL(need.resolve("typescript/unstable/ast"))));
  const api = new API({ cwd: `${CODE}/${WINDOW.folder}` });
  project = api.updateSnapshot({ openProjects: [`${CODE}/${WINDOW.folder}/tsconfig.json`] }).getProjects()[0];
  const { program } = project;
  ({ checker } = project);
  close = () => api.close();
  uiFiles = program.getSourceFileNames().filter((f) => f.startsWith(`${CODE}/${WINDOW.source}`)).map((f) => ({ file: relative(CODE, f), source: program.getSourceFile(f) }));
}
const kids = (n) => { const out = []; n.forEachChild((c) => { out.push(c); }); return out; };
const info = new Map(); // a node: its parent, its file
function* tsWalk(n) { yield n; for (const c of kids(n)) yield* tsWalk(c); }
for (const { file, source } of uiFiles) { source.lines = [0]; for (let i = 0; i < source.text.length; i++) if (source.text[i] === "\n") source.lines.push(i + 1); (function visit(n, parent) { info.set(n, { parent, file, source }); for (const c of kids(n)) visit(c, n); })(source, undefined); }
const par = (n) => info.get(n)?.parent;
const start = (n) => n.getStart(info.get(n).source);
const src = (n) => info.get(n).source.text.slice(start(n), n.end);
const at = (n) => { const { source, file } = info.get(n); let lo = 0, hi = source.lines.length - 1; const s = start(n); while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (source.lines[mid] <= s) lo = mid; else hi = mid - 1; } return `${file}:${lo + 1}`; };
const isFn = (n) => [K.ArrowFunction, K.FunctionExpression, K.FunctionDeclaration, K.MethodDeclaration].includes(n?.kind);
/** The name a function or a value has: its own, or the variable or key that holds it. */
function heldName(n) {
  for (let x = n; x; x = par(x)) {
    const p = par(x);
    if (x.name && (x.kind === K.FunctionDeclaration || x.kind === K.MethodDeclaration)) return x.name;
    if (!p) return undefined;
    if (p.kind === K.VariableDeclaration && p.initializer === x) return p.name;
    if (p.kind === K.PropertyAssignment && p.initializer === x) return p.name;
    if (p.kind === K.CallExpression && p.arguments.includes(x) && /^(createMemo|createSelector|on|untrack)$/.test(src(p.expression))) continue;
    if (![K.ParenthesizedExpression, K.AsExpression, K.SatisfiesExpression].includes(p.kind)) return undefined;
  }
}
function component(n) { const names = []; for (let x = par(n); x; x = par(x)) if (isFn(x)) { const name = heldName(x); if (name) names.unshift(src(name)); } return names.join(".") || "(module)"; }

const identifiers = [];
for (const { source } of uiFiles) for (const n of tsWalk(source)) if (n.kind === K.Identifier) identifiers.push(n);
const symbolOf = new Map(), usesOf = new Map();
{
  const found = checker?.getSymbolAtLocation(identifiers) ?? [];
  const real = new Map();
  found.forEach((symbol, i) => {
    if (!symbol) return;
    if (!real.has(symbol.id)) { const first = symbol.declarations[0]; real.set(symbol.id, first && [K.ImportSpecifier, K.ExportSpecifier].includes(first.kind) ? checker.getAliasedSymbol(symbol) : symbol); }
    const own = real.get(symbol.id);
    symbolOf.set(identifiers[i], own);
    if (!usesOf.has(own.id)) usesOf.set(own.id, []);
    usesOf.get(own.id).push(identifiers[i]);
  });
}
say("read", uiFiles.length, "files of the window,", identifiers.length, "names");
const declaredIn = (symbol, file) => symbol?.declarations.some((d) => d.path.endsWith(file.toLowerCase()));
/** The files with the types of the contract. A path of the type checker is in small letters. */
const CONTRACT_FILES = [CONTRACT.file ?? [], CONTRACT.also ?? []].flat().map((file) => file.toLowerCase());
const isContract = (file) => CONTRACT_FILES.includes(file.toLowerCase());
const portMethods = new Set();
const requestNames = new Map(); // "Go" -> "Command"
if (WINDOW) for (const alias of kids(uiFiles.find((f) => f.file === CONTRACT.file).source).filter((n) => n.kind === K.TypeAliasDeclaration && CONTRACT.requests.includes(n.name.text)))
  for (const member of alias.type.types) {
    if (member.kind === K.LiteralType) requestNames.set(member.literal.text, { of: alias.name.text, unit: true });
    else for (const property of member.members ?? []) requestNames.set(property.name.text, { of: alias.name.text, unit: false });
  }
if (WINDOW) for (const n of kids(uiFiles.find((f) => f.file === PORT.file).source)) if (n.kind === K.InterfaceDeclaration && n.name.text === PORT.type)
  for (const m of n.members) if (!PORT.reads.includes(m.name.text)) portMethods.add(m.name.text);
/** The type that holds a contract field, for example `Door.state`. */
const owners = new Map();
function contractField(symbol) {
  if (!symbol) return undefined;
  if (owners.has(symbol.id)) return owners.get(symbol.id);
  let name;
  const own = symbol.declarations.find((d) => d.kind === K.PropertySignature && isContract(relative(CODE.toLowerCase(), d.path.toLowerCase())));
  const node = own?.resolve(project);
  if (node && info.has(node)) {
    const parts = [node.name.text];
    let x = par(node);
    for (; x && x.kind !== K.TypeAliasDeclaration && x.kind !== K.InterfaceDeclaration; x = par(x)) if (x.kind === K.PropertySignature) parts.unshift(x.name.text);
    const holder = x?.name.text;
    // What changed has the same fields as the whole.
    if (holder === CONTRACT.reply && parts[0] === CONTRACT.changed) parts[0] = CONTRACT.whole;
    if (holder === CONTRACT.reply) name = parts[0] === CONTRACT.whole && parts.length > 1 ? parts.join(".") : `${CONTRACT.reply}.${parts.join(".")}`;
    else if (holder) name = [holder, ...parts].join(".");
  }
  owners.set(symbol.id, name);
  return name;
}

const PASS = new Set([K.ParenthesizedExpression, K.AsExpression, K.NonNullExpression, K.SatisfiesExpression, K.TemplateSpan, K.TemplateExpression, K.SpreadElement, K.SpreadAssignment, K.ArrayLiteralExpression, K.AwaitExpression, K.JsxSpreadAttribute]);
const COMPARES = new Set([K.EqualsEqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsToken, K.LessThanToken, K.GreaterThanToken, K.LessThanEqualsToken, K.GreaterThanEqualsToken, K.InKeyword]);
const isPortCall = (n) => n.kind === K.CallExpression && n.expression.kind === K.PropertyAccessExpression && portMethods.has(n.expression.name.text) && declaredIn(symbolOf.get(n.expression.name), `/${PORT.file}`);
const isRequestObject = (n) => n.kind === K.ObjectLiteralExpression && n.properties.length === 1 && n.properties[0].name && requestNames.get(n.properties[0].name.text)?.unit === false;
/** What the window does with the value of an expression: the ways that it reaches, strongest first. */
function waysOf(node, depth = 0, seen = new Set()) {
  const notes = [];
  let compared = false, sameThing = false; // sameThing: `=== id` finds one thing by its number, and decides nothing
  for (let x = node, p = par(node); p; x = p, p = par(p)) {
    const end = (way, detail) => [{ way, detail: [...notes, detail].filter(Boolean).join(", ") }];
    if (PASS.has(p.kind)) continue;
    if (p.kind === K.PropertyAccessExpression) { if (p.expression === x) { notes.push(`.${p.name.text}`); continue; } return end("path"); }
    if (p.kind === K.ElementAccessExpression) { if (p.expression === x) continue; return end("looked up", `in ${flat(src(p.expression), 50)}`); }
    if (p.kind === K.PrefixUnaryExpression || p.kind === K.TypeOfExpression) { if (p.kind === K.TypeOfExpression) notes.push("typeof"); else if (src(p)[0] === "!") notes.push("!"); continue; }
    if (p.kind === K.BinaryExpression) {
      const op = p.operatorToken.kind;
      if (COMPARES.has(op)) { compared = true; sameThing = op === K.EqualsEqualsEqualsToken && !/^["'\d]|^(undefined|null|true|false)$/.test(src(p.left === x ? p.right : p.left)); notes.push(op === K.InKeyword ? src(p) : `${src(p.operatorToken)} ${flat(src(p.left === x ? p.right : p.left), 50)}`); continue; }
      if (op === K.AmpersandAmpersandToken && p.left === x && sameThing) continue;
      if ((op === K.AmpersandAmpersandToken || op === K.BarBarToken) && p.left === x) return end("branched on", `${src(p.operatorToken)} ${flat(src(p.right), 60)}`);
      if (op === K.EqualsToken && p.right === x) return end("kept", `in ${flat(src(p.left), 40)}`);
      continue;
    }
    if (p.kind === K.ConditionalExpression) { if (p.condition === x) return end("branched on", `? ${flat(src(p.whenTrue), 40)} : ${flat(src(p.whenFalse), 40)}`); continue; }
    if ([K.IfStatement, K.WhileStatement, K.SwitchStatement].includes(p.kind)) return end("branched on", p.kind === K.SwitchStatement ? "switch" : "if");
    if (p.kind === K.JsxExpression) continue;
    const taken = p.kind === K.JsxAttribute && propOf.get(p);
    if (taken && usesOf.has(taken.id)) return throughSymbol(taken, `prop ${p.name.text}`, "given");
    if (p.kind === K.JsxAttribute) return end(["when", "fallback"].includes(p.name.text) && p.name.text === "when" ? "branched on" : compared ? "compared" : "shown", `${p.name.text}=`);
    if (p.kind === K.JsxElement || p.kind === K.JsxFragment) return end(compared ? "compared" : "shown", "text");
    if (isRequestObject(p)) return end("sent back", src(p.properties[0].name));
    if (p.kind === K.PropertyAssignment || p.kind === K.ShorthandPropertyAssignment || p.kind === K.ObjectLiteralExpression) { if (p.kind !== K.ObjectLiteralExpression) notes.push(`${p.name.text}:`); continue; }
    if (p.kind === K.CallExpression) {
      if (p.expression === x) { notes.push("()"); continue; }
      if (isPortCall(p)) return end("sent back", src(p.expression));
      const callee = src(p.expression);
      if (/\.(includes|has|indexOf|startsWith)$/.test(callee)) { compared = true; notes.push(`in ${flat(callee, 50)}`); continue; }
      if (/^(createMemo|createSelector|untrack|on|String|Number|Boolean|Math\.\w+|structuredClone)$|\.(map|flatMap|concat|join)$/.test(callee)) continue;
      const parameter = p.expression.kind === K.Identifier && parameterOf(p.expression, p.arguments.indexOf(x));
      if (parameter) return through(parameter, `given to ${callee}`);
      return end(compared ? "compared" : "passed", `to ${flat(callee, 50)}`);
    }
    if (isFn(p)) {
      const q = par(p);
      if (q?.kind === K.CallExpression && q.arguments.includes(p)) {
        const callee = src(q.expression);
        if (/\.(filter|find|findIndex|findLast|some|every)$/.test(callee)) return end(sameThing ? "looked up" : "branched on", `selects with ${flat(callee.slice(callee.lastIndexOf(".")), 40)}`);
        if (/\.(sort|toSorted)$/.test(callee)) return end("compared", "sorts");
        p = par(info.get(p) ? p : p) && p; x = p; continue;
      }
      const held = heldName(p);
      return held ? through(held, "kept") : end(compared ? "compared" : "kept", "in a function with no name");
    }
    if (p.kind === K.ReturnStatement) { let f = p; while (f && !isFn(f)) f = par(f); const held = f && heldName(f); if (held) return through(held, "returned"); if (f) { p = f; continue; } return end("kept", "returned"); }
    if (p.kind === K.VariableDeclaration) return p.name.kind === K.Identifier ? through(p.name, "kept") : end("path");
    return end(compared ? "compared" : "kept", K[p.kind]);

    function through(name, how) { return throughSymbol(symbolOf.get(name), src(name), how, name); }
    function throughSymbol(symbol, called, how, name) {
      const text = `${compared ? [...notes, ""].join(", ") : ""}${how} in ${called}`;
      if (!symbol || depth > 3 || seen.has(symbol.id)) return [{ way: compared ? "compared" : "kept", detail: text }];
      seen.add(symbol.id);
      const next = usesOf.get(symbol.id).filter((u) => u !== name && isUse(u)).flatMap((u) => waysOf(u, depth + 1, seen).map((w) => ({ ...w, detail: `${text} > ${at(u).split("/").pop()} ${w.detail}`, via: called })));
      if (compared) next.push({ way: "compared", detail: text });
      return next.length ? next : [{ way: how === "given" ? "shown" : "kept", detail: text }];
    }
  }
  return [{ way: "kept", detail: "" }];
}
/** False for the name in a declaration, an import or a key: that is no use of the value. */
const isUse = (u) => !([K.ImportSpecifier, K.ExportSpecifier, K.PropertySignature, K.Parameter, K.VariableDeclaration, K.FunctionDeclaration, K.PropertyAssignment, K.JsxAttribute, K.BindingElement].includes(par(u).kind) && par(u).name === u);
function parameterOf(callee, i) {
  const symbol = symbolOf.get(callee), d = symbol?.valueDeclaration;
  const declared = d && [K.VariableDeclaration, K.FunctionDeclaration].includes(d.kind) ? d.resolve(project) : undefined;
  const fn = declared && info.has(declared) ? declared.initializer ?? declared : undefined;
  const name = isFn(fn) ? fn.parameters[i]?.name : undefined;
  return name?.kind === K.Identifier ? name : undefined;
}
/** Each attribute of a component with the prop that takes it, and each prop with the values that it gets. */
const propOf = new Map(), givenTo = new Map();
for (const { source } of uiFiles) for (const n of tsWalk(source)) if (n.kind === K.JsxAttributes && n.properties.length && /^[A-Z]/.test(src(par(n).tagName))) {
  const type = checker.getContextualType(n);
  const named = new Map((type ? checker.getPropertiesOfType(type) : []).map((s) => [s.name, s]));
  for (const a of n.properties) if (a.kind === K.JsxAttribute && named.has(a.name.text) && a.initializer) {
    const prop = named.get(a.name.text);
    propOf.set(a, prop);
    if (!givenTo.has(prop.id)) givenTo.set(prop.id, []);
    givenTo.get(prop.id).push(a.initializer);
  }
}
say("read", propOf.size, "props");
const STRENGTH = ["sent back", "branched on", "compared", "looked up", "shown", "passed", "kept", "path"];
const strongest = (ways) => ways.reduce((a, b) => (STRENGTH.indexOf(b.way) < STRENGTH.indexOf(a.way) ? b : a));
const fields = [], steps = [];
const inContract = (file) => file === CONTRACT.file;
for (const n of identifiers) {
  const { file } = info.get(n), p = par(n);
  if (inContract(file)) continue;
  const read = p.kind === K.PropertyAccessExpression && p.name === n ? p : p.kind === K.BindingElement && (p.propertyName ?? p.name) === n ? n : undefined;
  if (!read) continue;
  let symbol = symbolOf.get(n), field;
  if (p.kind === K.BindingElement) { const type = checker.getTypeAtLocation(par(p)); symbol = type && checker.getPropertiesOfType(type).find((s) => s.name === n.text); }
  field = contractField(symbol);
  if (!field) continue;
  // `a.b` in `a.b.c` is only a step: the last field has the row.
  const after = par(read);
  if (after?.kind === K.PropertyAccessExpression && after.expression === read && contractField(symbolOf.get(after.name))) { steps.push({ field, place: at(n) }); continue; }
  const written = par(read)?.kind === K.BinaryExpression && par(read).operatorToken.kind === K.EqualsToken && par(read).left === read;
  if (written) { fields.push({ field, place: at(n), function: component(n), way: "written", through: "direct", all_ways: "", detail: "" }); continue; }
  const ways = p.kind === K.BindingElement ? (usesOf.get(symbolOf.get(p.name)?.id) ?? []).filter((u) => u !== p.name).flatMap((u) => waysOf(u, 1)) : waysOf(read);
  if (!ways.length || ways.every((w) => w.way === "path")) { if (par(read)?.kind !== K.PropertyAccessExpression || ways.length === 0) fields.push({ field, place: at(n), function: component(n), way: "kept", through: "direct", all_ways: "", detail: "" }); continue; }
  const best = strongest(ways);
  fields.push({ field, place: at(n), function: component(n), way: best.way, through: best.via ?? "direct", all_ways: uniq(ways.map((w) => w.way)).filter((w) => w !== "path").join(","), detail: best.detail });
}
// `"Name" in value` names a state by its text.
for (const { file, source } of uiFiles) if (!inContract(file)) for (const n of tsWalk(source)) if (n.kind === K.BinaryExpression && n.operatorToken.kind === K.InKeyword && n.left.kind === K.StringLiteral) {
  const best = strongest(waysOf(n));
  const type = checker.getTypeAtLocation(n.right);
  fields.push({ field: `"${n.left.text}" in ${flat(src(n.right), 60)}`, place: at(n), function: component(n), way: best.way === "sent back" ? best.way : "branched on", through: best.via ?? "direct", all_ways: best.way, detail: flat(type ? checker.typeToString(type) : "", 120) });
}
fields.sort((a, b) => a.field.localeCompare(b.field) || a.place.localeCompare(b.place, "en", { numeric: true }));

/** True for a field of a request: the window writes it and does not read it. */
const isRequest = (field) => CONTRACT.requests.includes(field.split(".")[0]);
/** Each contract field that an expression depends on, also through the constants and functions that it names. */
function readsOf(node, depth = 0, seen = new Set()) {
  const out = [];
  for (const n of tsWalk(node)) {
    if (n.kind !== K.Identifier) continue;
    const symbol = symbolOf.get(n), field = contractField(symbol);
    if (field) { if (!isRequest(field)) out.push(field); continue; }
    if (n.text === "ready" && declaredIn(symbol, `/${PORT.file}`)) out.push("(connection)");
    if (!symbol || depth > 2 || seen.has(symbol.id)) continue;
    seen.add(symbol.id);
    for (const given of givenTo.get(symbol.id) ?? []) if (src(given).length < 400) out.push(...readsOf(given, depth + 1, seen));
    const d = symbol.valueDeclaration;
    if (!d || ![K.VariableDeclaration, K.FunctionDeclaration, K.PropertyAssignment].includes(d.kind)) continue;
    const declared = d.resolve(project);
    const body = declared && info.has(declared) && (declared.initializer ?? declared.body);
    if (body && src(body).length < 1500) out.push(...readsOf(body, depth + 1, seen));
  }
  return uniq(out);
}
function tsConditions(n) {
  const out = [];
  for (let x = n, p = par(n); p; x = p, p = par(p)) {
    if (p.kind === K.ConditionalExpression && p.condition !== x) out.unshift({ text: `${p.whenTrue === x ? "if" : "else of"} ${flat(src(p.condition), 130)}`, node: p.condition });
    if (p.kind === K.IfStatement && p.expression !== x) out.unshift({ text: `${p.thenStatement === x ? "if" : "else of"} ${flat(src(p.expression), 130)}`, node: p.expression });
    if (p.kind === K.CaseClause) out.unshift({ text: `case ${flat(src(p.expression), 60)} of ${flat(src(par(par(p)).expression), 60)}`, node: par(par(p)).expression });
    if (p.kind === K.BinaryExpression && p.right === x && [K.AmpersandAmpersandToken, K.BarBarToken, K.QuestionQuestionToken].includes(p.operatorToken.kind)) out.unshift({ text: `${src(p.operatorToken)} after ${flat(src(p.left), 100)}`, node: p.left });
    if (p.kind === K.JsxElement && /^(Show|Match)$/.test(src(p.openingElement.tagName))) { const when = p.openingElement.attributes.properties.find((a) => a.name?.text === "when"); if (when) out.unshift({ text: `shown when ${flat(src(when.initializer), 100)}`, node: when.initializer }); }
    if (p.kind === K.Block || p.kind === K.CaseClause) for (const before of kids(p).slice(0, kids(p).indexOf(x)).reverse()) if (before.kind === K.IfStatement && [...tsWalk(before.thenStatement)].some((y) => y.kind === K.ReturnStatement)) out.unshift({ text: `after a return if ${flat(src(before.expression), 130)}`, node: before.expression });
  }
  return out;
}
function conditionRow(n) {
  const conditions = tsConditions(n);
  const say = (list) => ({ text: list.map((c) => c.text).join(" && "), reads: uniq(list.flatMap((c) => readsOf(c.node))).join(",") });
  // The choice can be one step out: `runs() ? stop() : start()` calls the function that sends.
  let fn = par(n);
  while (fn && !(isFn(fn) && heldName(fn))) fn = par(fn);
  const name = fn && heldName(fn), symbol = name && symbolOf.get(name);
  const callers = (usesOf.get(symbol?.id) ?? []).filter((u) => u !== name && isUse(u)).map((u) => ({ u, ...say(tsConditions(u)) })).filter((c) => c.text);
  const own = say(conditions);
  return { condition: own.text, reads: own.reads, callers: callers.map((c) => `${at(c.u).split("/").pop()} ${c.text}`).join(" | "), callers_read: uniq(callers.flatMap((c) => c.reads.split(",")).filter(Boolean)).join(",") };
}
const values = (n) => uniq(readsOf(n)).filter((f) => f !== "(connection)").join(",");
for (const { file, source } of uiFiles) if (!inContract(file)) for (const n of tsWalk(source)) {
  const base = { side: "window", place: at(n), function: component(n), in_test: "no" };
  if (isRequestObject(n)) {
    const name = n.properties[0].name.text;
    let holder = par(n);
    while (holder && PASS.has(holder.kind)) holder = par(holder);
    if (holder?.kind === K.TypeAliasDeclaration) continue;
    sends.push({ ...base, command: `${requestNames.get(name).of}::${name}`, form: "made", ...conditionRow(n), value_from: values(n.properties[0].initializer ?? n) });
  } else if (n.kind === K.StringLiteral && requestNames.get(n.text)?.unit && par(n).kind !== K.LiteralType && par(n).kind !== K.PropertyAssignment) {
    const context = checker.getContextualType(n);
    const wanted = context ? checker.typeToString(context) : "";
    if (!(WINDOW.sends ?? new RegExp(CONTRACT.requests.join("|"))).test(wanted)) continue;
    sends.push({ ...base, command: `${requestNames.get(n.text).of}::${n.text}`, form: "made", ...conditionRow(n), value_from: "" });
  } else if (isPortCall(n)) {
    const inner = n.arguments.flatMap((a) => [...tsWalk(a)]).some((a) => isRequestObject(a) || (a.kind === K.StringLiteral && requestNames.get(a.text)?.unit));
    if (inner && PORT.carries.includes(n.expression.name.text)) continue;
    sends.push({ ...base, command: `${PORT.type}.${n.expression.name.text}`, form: "call of the owner", ...conditionRow(n), value_from: n.arguments.map(values).filter(Boolean).join(",") });
  }
}
sends.sort((a, b) => a.side.localeCompare(b.side) || a.command.localeCompare(b.command) || a.place.localeCompare(b.place, "en", { numeric: true }));

// ---------- rules that look the same in 2 places

const GENERIC = new Set("new default from fmt drop next run main get set len is_empty clone eq cmp hash into deref iter push pop read write send close open start stop name text label state on off show kind value of at as_str try_from index add clear reset update".split(" "));
const STOP = new Set("the a an of to in is it and or that this its for with from as at by on one no not each if when then than which has have are be can does do so only but into out up all what where who how other same after before while until also there their they them was were will would i s t none some true false self value values returns".split(" "));
const words = (textOf) => (textOf.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(ies)$/, "y").replace(/(?<=[a-z]{3})(ing|ed|es|s)$/, ""));
const marks = (doc) => uniq(doc.match(/\b(A|Q|M|T) ?\d+\b/g) ?? []).map((m) => m.replace(" ", ""));
const functions = [];
/** The tokens of a body, where a name that the function itself brings in becomes `v`. */
const shape = (tokens, locals) => tokens.map((t) => (locals.has(t) ? "v" : t.replace(/^['"`](.*)['"`]$/s, "$1")));
for (const tree of trees.values()) for (const n of walk(tree.root)) {
  const closure = n.k === "CLOSURE_EXPR";
  if (!(n.k === "FN" && kid(n, "BLOCK_EXPR")) && !closure) continue;
  if (inTest(n)) continue;
  const body = closure ? n.c.at(-1) : kid(n, "BLOCK_EXPR");
  const locals = new Set([...walk(n)].filter((x) => x.k === "IDENT_PAT").map(nameOf));
  const tokens = shape(leaves(body).map(text), locals);
  const held = closure && n.p.k === "LET_STMT" ? text(n.p.c.find((c) => PATTERN.test(c.k))) : "";
  const comments = n.c.filter((c) => c.k === "DOC_COMMENT").map(text).join(" ").replace(/\/\/\/?/g, " ");
  const trait = !closure && up(n, "IMPL") && up(n, "IMPL").c.some((c) => c.k === "FOR_KW");
  functions.push({ lang: "rust", file: tree.file, place: place(closure ? n : kid(n, "NAME")), node: n, name: closure ? held : nameOf(n), called: closure ? `${around(n)} closure ${held}` : around(kid(n, "NAME")), comments, tokens, trait });
}
for (const { file, source } of uiFiles) if (!inContract(file)) for (const n of tsWalk(source)) if (isFn(n) && n.body) {
  const name = heldName(n);
  const locals = new Set([...tsWalk(n)].filter((x) => [K.Parameter, K.VariableDeclaration, K.BindingElement].includes(x.kind) && x.name?.kind === K.Identifier).map((x) => x.name.text));
  const tokens = shape(src(n.body).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").match(/"[^"\n]*"|[A-Za-z_$][\w$]*|\d[\w.]*|=>|[=!]==?|&&|\|\||\?\?|\?\.|[^\s\w]/g) ?? [], locals);
  let holder = n;
  while (par(holder) && ![K.VariableStatement, K.FunctionDeclaration, K.PropertyAssignment, K.Block, K.SourceFile].includes(holder.kind)) holder = par(holder);
  const comments = name ? (source.text.slice(holder.pos, start(holder)).match(/\/\*\*[\s\S]*?\*\/|\/\/.*$/gm) ?? []).join(" ") : "";
  functions.push({ lang: "ts", file, place: at(n), node: n, name: name ? src(name) : "", sends: [...tsWalk(n)].some((x) => isRequestObject(x) || isPortCall(x)), called: name ? [component(n), src(name)].filter((x) => x !== "(module)").join(".") : `${component(n)} closure`, comments, tokens, trait: false });
}
const inside = (a, b) => { const range = (f) => (f.lang === "rust" ? [f.node.s, f.node.e] : [f.node.pos, f.node.end]); if (a.file !== b.file) return false; const [as, ae] = range(a), [bs, be] = range(b); return (as <= bs && be <= ae) || (bs <= as && ae <= be); };
const pairs = new Map();
const pair = (i, j) => { const key = i < j ? `${i},${j}` : `${j},${i}`; if (!pairs.has(key)) pairs.set(key, { i: Math.min(i, j), j: Math.max(i, j), signals: [], score: 0 }); return pairs.get(key); };
/** Finds each pair that shares enough of its features; a feature that many functions have says nothing. */
function alike(featuresOf, common, least, take) {
  const index = new Map(), all = functions.map((f) => featuresOf(f));
  all.forEach((features, i) => features?.forEach((_, feature) => { if (!index.has(feature)) index.set(feature, []); index.get(feature).push(i); }));
  const weight = (feature) => Math.log(functions.length / index.get(feature).length);
  const size = all.map((features) => (features ? Math.sqrt([...features].reduce((sum, [f, n]) => sum + (n * weight(f)) ** 2, 0)) : 0));
  const dot = new Map();
  for (const [feature, list] of index) if (list.length > 1 && list.length <= common) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const key = list[a] * 100000 + list[b];
    dot.set(key, (dot.get(key) ?? 0) + all[list[a]].get(feature) * all[list[b]].get(feature) * weight(feature) ** 2);
  }
  for (const [key, sum] of dot) { const i = Math.floor(key / 100000), j = key % 100000, score = sum / (size[i] * size[j]); if (score >= least) take(i, j, score); }
}
const count = (list) => { const map = new Map(); for (const x of list) map.set(x, (map.get(x) ?? 0) + 1); return map; };
// Bodies: runs of 4 tokens. A body with fewer than 10 tokens says too little.
alike((f) => (f.tokens.length >= 10 ? count(f.tokens.slice(3).map((_, i) => f.tokens.slice(i, i + 4).join(" "))) : undefined), 60, 0.7, (i, j, score) => {
  const same = functions[i].tokens.join(" ") === functions[j].tokens.join(" ");
  Object.assign(pair(i, j), { body: same ? 1 : Math.min(score, 0.99) }).signals.push(same ? "equal body" : "almost equal body");
});
// Words: of the comment and of the name.
const wordsOf = functions.map((f) => (f.comments ? words(`${f.comments.replace(/\[|\]|`/g, " ")} ${f.name} ${f.name}`) : []));
alike((f) => { const list = wordsOf[functions.indexOf(f)]; return list.length >= 4 ? count(list) : undefined; }, 250, 0.45, (i, j, score) => Object.assign(pair(i, j), { words: score }).signals.push("same words"));
const nameKey = (f) => f.name.replace(/_/g, "").toLowerCase();
for (const [name, list] of group(functions.map((f, i) => ({ f, i })).filter(({ f }) => f.name && !f.trait && !GENERIC.has(f.name)), ({ f }) => nameKey(f))) if (name.length > 3 && list.length > 1 && list.length <= 6)
  for (const a of list) for (const b of list) if (a.i < b.i && a.f.file !== b.f.file) pair(a.i, b.i).signals.push("same name");
// Marks: 2 functions that name the same decision, such as (A 40), and share a word that says something.
const marked = functions.flatMap((f, i) => marks(f.comments).map((mark) => ({ f, i, mark })));
for (const [mark, list] of group(marked, (m) => m.mark)) for (const a of list) for (const b of list) {
  if (a.i >= b.i || a.f.file === b.f.file) continue;
  const shared = uniq(wordsOf[a.i]).filter((w) => wordsOf[b.i].includes(w) && !/^\w$/.test(w));
  if (shared.length >= 3 || (list.length <= 8 && shared.length >= 1)) Object.assign(pair(a.i, b.i), { mark: uniq([...(pair(a.i, b.i).mark ?? []), mark]) }).signals.push(`same mark`);
}
let twins = [...pairs.values()].filter(({ i, j }) => !inside(functions[i], functions[j])).map((p) => {
  const a = functions[p.i], b = functions[p.j];
  const score = (p.body ?? 0) * 4 * Math.min(1, a.tokens.length / 25) + (p.words ?? 0) * 3 + (p.signals.includes("same name") ? 2 : 0) + (p.mark ? 1.5 : 0) + (a.lang !== b.lang ? 1 : 0) + (a.file !== b.file ? 0.5 : 0) - (a.lang !== b.lang && [a, b].some((f) => f.sends) ? 1.5 : 0);
  return { score: score.toFixed(2), signals: uniq(p.signals).join(", "), body: p.body?.toFixed(2) ?? "", words: p.words?.toFixed(2) ?? "", marks: p.mark?.join(",") ?? "", languages: a.lang === b.lang ? a.lang : "rust+ts", place: a.place, function: a.called, place2: b.place, function2: b.called, says: flat(a.comments.replace(/\/\*\*|\*\/|\/\//g, "") || a.tokens.join(" "), 150), says2: flat(b.comments.replace(/\/\*\*|\*\/|\/\//g, "") || b.tokens.join(" "), 150) };
}).filter((p) => +p.score >= 2.3).sort((a, b) => b.score - a.score || a.place.localeCompare(b.place));

// ---------- the slices

const SLICES = OF.slices ?? { all: /./g };
/** The slice with the most words: of the thing (3 times), then of the function and the file (once each). */
function sliceOf(thing, ...around) {
  const split = (x) => x.replace(/([a-z])([A-Z])/g, "$1_$2");
  const hits = (list) => (list.length ? 1 + Math.min(2, uniq(list.map((x) => x.toLowerCase())).length) / 10 : 0);
  const score = Object.entries(SLICES).map(([slice, re]) => [slice, 3 * hits(split(thing).replace(/_/g, " ").match(re) ?? thing.match(re) ?? []) + around.reduce((sum, x) => sum + hits(split(x).replace(/_/g, " ").match(re) ?? []), 0)]);
  const best = score.reduce((a, b) => (b[1] > a[1] ? b : a));
  return best[1] ? best[0] : score.at(-1)[0]; // the last slice takes the rest
}
const fileOf = (place) => place.replace(/:\d+$/, "");
const FOLDERS = new RegExp(`^(crates/${WINDOW ? `|${WINDOW.source}` : ""})|/src|\\.\\w+$`, "g");
const shortFile = (place) => fileOf(place).replace(FOLDERS, " ");
for (const row of states) row.slice = sliceOf(row.type, shortFile(row.owner));
for (const row of fields) row.slice = sliceOf(row.field, row.function, shortFile(row.place));
for (const row of sends) row.slice = sliceOf(row.command.replace(/^\w+::/, row.side === "server" && row.form !== "made" ? "$&" : ""), row.function, shortFile(row.place));
for (const row of twins) row.slice = sliceOf(`${row.function} ${row.function2}`, row.says, row.says2, shortFile(row.place), shortFile(row.place2));

write("states.tsv", ["type", "kind", "owner", "variant", "place", "function", "crate", "way", "compiler_names", "asks_at", "not_named", "in_test", "slice"], states);
write("fields.tsv", ["field", "place", "function", "way", "through", "all_ways", "detail", "slice"], fields);
write("sends.tsv", ["side", "command", "form", "place", "function", "condition", "reads", "callers", "callers_read", "value_from", "in_test", "slice"], sends);
write("twins.tsv", ["score", "signals", "body", "words", "marks", "languages", "place", "function", "place2", "function2", "says", "says2", "slice"], twins);

const WAY = { "matches!": 5, "==": 5, "if let": 5, "let else": 4, "match with a rest arm": 5, "match with a partial rest arm": 3, "flag in a condition": 5, "flag in a pattern": 2, "flag in a macro": 1, "flag written": 2, "flag read": 1, "full match": 2, pattern: 2, let: 1, construct: 1, used: 0, none: 5, "branched on": 4, compared: 3, "sent back": 3, "looked up": 1, shown: 0, passed: 0.5, kept: 0.5, written: 2 };
const lines = (rows) => { const by = group(uniq(rows.map((r) => r.place)), fileOf); return [...by].map(([file, list]) => `${file}:${list.map((x) => x.split(":").pop()).join(",")}`).join(" "); };
const strongestOf = (rows) => rows.reduce((a, b) => (WAY[b.way] > WAY[a.way] ? b : a));
const signals = [];
/** Code that drives devices holds no rule: its signals are weaker. */
const inDevice = (place) => OF.devices?.test(place) ?? false;
const live = states.filter((r) => r.in_test === "no");
for (const uses of group(live, (r) => `${r.type}@${r.owner}`).values()) {
  const ask = uses.filter((r) => !["construct", "flag written", "none", "used"].includes(r.way));
  const spread = Math.min(3, Math.max(0, uniq(ask.map((r) => fileOf(r.place))).length - 1));
  for (const rows of group(uses, (r) => `${r.function}@${fileOf(r.place)}`).values()) {
    const best = strongestOf(rows), own = fileOf(best.place) === fileOf(best.owner);
    if (best.way === "used") continue;
    signals.push({ slice: best.slice, score: WAY[best.way] * (own && best.way !== "none" && best.kind !== "flag" ? 0.6 : 1) + spread - (best.kind === "refusal" ? 1 : 0) - (inDevice(best.owner) && inDevice(best.place) ? 3 : 0), table: "states", what: best.type, places: lines(rows), function: best.function, way: uniq(rows.map((r) => r.way)).join(", "), detail: `owner ${best.owner}; ${uniq(rows.filter((r) => r.variant && r.variant !== "bool").map((r) => r.variant)).join(",")}${best.not_named ? `; not named: ${best.not_named}` : ""}` });
  }
}
for (const uses of group(fields, (r) => r.field).values()) {
  const spread = Math.min(3, uniq(uses.filter((r) => ["branched on", "compared"].includes(r.way)).map((r) => r.function)).length / 2);
  for (const rows of group(uses, (r) => `${r.function}@${fileOf(r.place)}`).values()) {
    const best = strongestOf(rows);
    signals.push({ slice: best.slice, score: WAY[best.way] + (WAY[best.way] >= 3 ? spread : 0) - (WINDOW.noRule?.test(best.field) ? 2 : 0), table: "fields", what: best.field, places: lines(rows), function: best.function, way: uniq(rows.map((r) => r.way)).join(", "), detail: best.detail });
  }
}
const notOnlyConnection = (reads) => uniq((reads ?? "").split(",")).filter((r) => r && r !== "(connection)");
for (const rows of group(sends.filter((r) => r.in_test === "no"), (r) => `${r.command}@${r.function}@${fileOf(r.place)}`).values()) {
  const value = (r) => (r.side === "window" ? (notOnlyConnection(r.reads).length ? 7 : notOnlyConnection(r.callers_read).length ? 6 : r.value_from ? 4 : r.condition ? 3 : 1.5) : (r.form === "made" ? 3 : 1) + (r.condition ? 2 : 0));
  const best = rows.reduce((a, b) => (value(b) > value(a) ? b : a));
  signals.push({ slice: best.slice, score: value(best), table: "sends", what: best.command, places: lines(rows), function: best.function, way: `${best.side}, ${best.form}`, detail: [best.condition, best.reads && `the condition reads ${best.reads}`, best.callers_read && `its callers read ${best.callers_read}`, best.value_from && `the value comes from ${best.value_from}`].filter(Boolean).join("; ") });
}
for (const row of twins) signals.push({ slice: row.slice, score: +row.score + 0.5, table: "twins", what: `${row.function} ~ ${row.function2}`, places: `${row.place} ${row.place2}`, function: "", way: row.signals, detail: `${row.says} ~ ${row.says2}` });
const MOST = 400;
for (const slice of Object.keys(SLICES)) {
  const rows = signals.filter((r) => r.slice === slice).sort((a, b) => b.score - a.score || a.what.localeCompare(b.what));
  // A twin says less for each row than a use, so twins take at most 100 of the rows.
  let taken = 0;
  const kept = rows.filter((r) => r.table !== "twins" || ++taken <= 100).slice(0, MOST);
  for (const row of kept) row.kept = true;
  write(`slice-${slice}.tsv`, ["score", "table", "what", "places", "function", "way", "detail"], kept.map((r) => ({ ...r, score: r.score.toFixed(1) })));
  say(`  left out of ${slice}: ${rows.length - kept.length} of ${rows.length}, the lowest score in is ${kept.at(-1)?.score.toFixed(1)};`, [...group(rows.filter((r) => !kept.includes(r)), (r) => r.table)].map(([t, l]) => `${t} ${l.length}`).join(", "));
}

// The contract: each command and request, and each field, with who sends it and who reads it.
const contract = [];
const makers = group(states.filter((r) => isRequestType(r.type) && r.in_test === "no"), (r) => r.variant);
for (const [name, { of }] of requestNames) {
  const window = sends.filter((r) => r.side === "window" && r.command === `${of}::${name}`);
  const rust = makers.get(name) ?? [];
  const reads = uniq(window.flatMap((r) => [...notOnlyConnection(r.reads), ...notOnlyConnection(r.callers_read)]));
  contract.push({ first: 1, kind: of.toLowerCase(), item: name, window: lines(window), server: lines(rust.filter((r) => r.way === "construct")), owner_matches: lines(rust.filter((r) => r.way !== "construct")), decides: reads.length ? `chosen from ${reads.join(",")}` : "", counts: `${window.length} places in the window`, score: 5 + reads.length + (window.length > 1 ? 1 : 0) });
}
const readersOf = group(fields, (r) => r.field);
const contractFields = new Set();
for (const n of identifiers) { const p = par(n); if (p.kind === K.PropertySignature && p.name === n && isContract(info.get(n).file)) { const field = contractField(symbolOf.get(n)); if (field) contractFields.add(field); } }
for (const field of contractFields) {
  if (isRequest(field)) continue;
  const rows = readersOf.get(field) ?? [];
  const deciding = rows.filter((r) => ["branched on", "compared"].includes(r.way));
  contract.push({ kind: "field", item: field, window: lines(rows.filter((r) => !deciding.includes(r))), server: "", owner_matches: "", decides: lines(deciding), counts: rows.length ? [...group(rows, (r) => r.way)].map(([w, l]) => `${w} ${l.length}`).join(", ") : "no reader found", score: rows.length ? deciding.length : 0.5 });
}
contract.sort((a, b) => (b.first ?? 0) - (a.first ?? 0) || b.score - a.score || a.item.localeCompare(b.item));
for (const name of ["contract.tsv", "slice-contract.tsv"]) write(name, ["kind", "item", "decides", "window", "server", "owner_matches", "counts"], name === "contract.tsv" ? contract : contract.slice(0, MOST));
say(`  left out of the contract: ${Math.max(0, contract.length - MOST)} of ${contract.length};`, [...group(contract.slice(MOST), (r) => r.counts.replace(/\d+/g, "n"))].map(([t, l]) => `${t}: ${l.length}`).slice(0, 6).join(" | "));

// ---------- what changes together

const byPackage = new Map();
const commitsOf = new Map();
for (const block of git("log", ...(OF.since ? [`--since=${OF.since} 00:00`] : []), "--no-merges", "--name-only", "--format=@@%s").split("@@").slice(1)) {
  const [subject, ...files] = block.split("\n").filter(Boolean);
  const name = /^([A-Z][A-Z0-9-]{2,}):/.exec(subject)?.[1];
  for (const file of files) {
    if (!/\.(rs|tsx?|mjs|css)$/.test(file)) continue;
    commitsOf.set(file, (commitsOf.get(file) ?? 0) + 1);
    if (name) { if (!byPackage.has(name)) byPackage.set(name, new Set()); byPackage.get(name).add(file); }
  }
}
const packagesOf = new Map(), together = new Map();
for (const [name, files] of byPackage) { const list = [...files].sort(); list.forEach((a, i) => { packagesOf.set(a, [...(packagesOf.get(a) ?? []), name]); if (!isTestFile(a)) for (const b of list.slice(i + 1)) if (!isTestFile(b)) together.set(`${a}\t${b}`, (together.get(`${a}\t${b}`) ?? 0) + 1); }); }
const change = [...commitsOf].map(([file, commits]) => ({ row: "file", file, with: "", packages: packagesOf.get(file)?.length ?? 0, share: "", commits, names: packagesOf.get(file)?.join(",") ?? "", in_test: isTestFile(file) ? "yes" : "no" })).sort((a, b) => b.packages - a.packages || b.commits - a.commits || a.file.localeCompare(b.file));
const share = (a, b, n) => n / (packagesOf.get(a).length + packagesOf.get(b).length - n);
const pairRows = [...together].map(([key, n]) => { const [a, b] = key.split("\t"); return { row: "pair", file: a, with: b, packages: n, share: share(a, b, n).toFixed(2), commits: "", names: "", in_test: "no" }; }).sort((a, b) => b.packages - a.packages || b.share - a.share).slice(0, 30);
write("change.tsv", ["row", "file", "with", "packages", "share", "commits", "names", "in_test"], [...pairRows, ...change]);
say("packages", OF.since ? `since ${OF.since}` : "", byPackage.size);

// ---------- the proof: the same counts made from the plain text

/** The text of a file with its comments and its strings as blanks, made without a syntax tree. */
const plain = (source) => source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\[\s\S])*"|'"'/g, (x) => x.replace(/[^\n]/g, " "));
const textLine = (source, i) => source.slice(0, i).split("\n").length;
const plainRust = new Map([...trees.values()].map((t) => [t.file, plain(t.bytes.toString("utf8"))]));
const compare = (what, a, b) => { const A = new Set(a), B = new Set(b); const onlyA = [...A].filter((x) => !B.has(x)), onlyB = [...B].filter((x) => !A.has(x)); console.log("cmp ", `${what}: table ${A.size}, text ${B.size}, only in the table ${onlyA.length}, only in the text ${onlyB.length}`); if (onlyA.length) console.log("       only table:", onlyA.slice(0, 80).join(" ")); if (onlyB.length) console.log("       only text: ", onlyB.slice(0, 80).join(" ")); };
const variantNames = new Map();
for (const e of enums.values()) variantNames.set(e.name, variantNames.has(e.name) ? null : e);
const matchesInText = [], usesInText = [];
for (const [file, code] of plainRust) {
  for (const m of code.matchAll(/\bmatches!\s*\(/g)) { let level = 0, i = m.index + m[0].length - 1, e = i; do { if (code[e] === "(") level++; if (code[e] === ")") level--; e++; } while (level && e < code.length); if (code.slice(i, e).includes(`${OF.state}::`)) matchesInText.push(`${file}:${textLine(code, m.index)}`); }
  for (const m of code.matchAll(/\b([A-Z]\w*)::([A-Z]\w*)\b/g)) if (variantNames.get(m[1])?.variants.includes(m[2])) usesInText.push(`${file}:${textLine(code, m.index + m[0].lastIndexOf("::") + 2)}:${m[2]}`);
}
const asked = uniq(states.filter((r) => r.type === OF.state && r.way === "matches!").map((r) => r.asks_at));
compare(`matches! on ${OF.state}`, asked, matchesInText);
const missed = matchesInText.filter((place) => !asked.includes(place));
if (missed.length) console.log("BAD ", `the table misses a matches! on ${OF.state}:`, missed.join(" "));
const spelled = (r) => { const { bytes } = trees.get(r.leaf.file); return new RegExp(`\\b${r.type}\\s*::\\s*$`).test(bytes.toString("utf8", Math.max(0, r.leaf.s - 60), r.leaf.s)); };
const unique = states.filter((r) => r.leaf && variantNames.get(r.type));
compare("each Enum::Variant of the enums with a name of their own", unique.filter(spelled).map((r) => `${r.place}:${r.variant}`), usesInText);
console.log("       the table has", unique.filter((r) => !spelled(r)).length, "more uses that the text cannot see: Self::Variant, an alias, or the name of the variant alone");
const sentInText = [], shownInText = [];
for (const { file, source } of uiFiles) {
  if (inContract(file)) continue;
  const code = plain(source.text);
  for (const m of code.matchAll(/\{\s*([A-Z]\w*)\s*:/g)) if (requestNames.get(m[1])?.unit === false) sentInText.push(`${file}:${textLine(code, m.index)}:${m[1]}`);
  for (const m of code.matchAll(new RegExp(`\\b${PORT.whole}\\(\\)\\??\\.(\\w+)`, "g"))) shownInText.push(`${file}:${textLine(code, m.index + m[0].length - 1)}:${m[1]}`);
}
if (WINDOW) compare("commands made in the window", sends.filter((r) => r.side === "window" && r.form === "made" && requestNames.get(r.command.split("::")[1])?.unit === false).map((r) => `${r.place}:${r.command.split("::")[1]}`), sentInText);
if (WINDOW) compare(`reads of ${PORT.whole}().x, with the steps (the table also has reads through a name)`, [...fields, ...steps].filter((r) => new RegExp(`^${CONTRACT.whole}\\.\\w+$`).test(r.field)).map((r) => `${r.place}:${r.field.split(".")[1]}`), shownInText);

const windowSends = sends.filter((r) => r.side === "window");
const asksOf = (type) => group(live.filter((r) => r.type === type && !["construct", "full match"].includes(r.way)), (r) => r.asks_at).size;
const outside = group(live.filter((r) => ["matches!", "==", "if let", "let else", "match with a rest arm"].includes(r.way) && ["state", "kind"].includes(r.kind) && fileOf(r.place) !== fileOf(r.owner)), (r) => `${r.type}@${r.asks_at}`);
console.log("num ", `places that ask for ${OF.state} and that the compiler does not name:`, asksOf(OF.state), "in all;", [...outside.values()].filter((r) => r[0].type === OF.state).length, "outside the file of its owner");
console.log("num ", "the same for each state and kind, outside the file of its owner:", outside.size);
console.log("num ", "flags (bool in a struct):", uniq(live.filter((r) => r.kind === "flag").map((r) => `${r.type}@${r.owner}`)).length);
console.log("num ", "places in the window that send:", windowSends.length, "; the condition reads the contract:", windowSends.filter((r) => notOnlyConnection(r.reads).length).length, "; only the condition of the caller:", windowSends.filter((r) => !notOnlyConnection(r.reads).length && notOnlyConnection(r.callers_read).length).length, "; the value is made from it:", windowSends.filter((r) => r.value_from).length);
console.log("num ", "reads of a contract field that branch or compare:", fields.filter((r) => ["branched on", "compared"].includes(r.way)).length, "of", fields.length, "in", uniq(fields.filter((r) => ["branched on", "compared"].includes(r.way)).map((r) => r.field)).length, "fields");
console.log("num ", "fields of the contract with no reader found in the window:", contract.filter((r) => r.counts === "no reader found").length, "of", contract.filter((r) => r.kind === "field").length);
console.log("num ", "twins:", twins.length, "; equal bodies:", twins.filter((t) => t.body === "1.00").length, "; between Rust and TypeScript:", twins.filter((t) => t.languages === "rust+ts").length);
close();
process.exitCode = missed.length ? 1 : 0;
