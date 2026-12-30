// Applies the list of the names (names.json) to the code, the tests and the scripts of this checkout:
//
//     node scripts/words/rename.mjs [--check]
//
// It goes by the names of the source and not by its text: a name in a comment or a string changes only when it has 2 words
// or more, or when a row of `texts` or `keys` names it. It can run again on a tree that changed, for example after a merge:
// a second run changes nothing. With --check it writes nothing and prints each file that it would change.
//
// renames: { old, new, kind, where, in?, field?, prev?, next? }
//   where: where the name is defined. in: only these folders, files or items of a file ("path#item").
//   The first row that fits is right, so a row with `in` goes before the row of all other places.
//   field: the new name as a field (after a dot, or a key of a record), when it is not `new`: `{ look }` becomes `{ stack: number }`.
//   With `field` equal to `new`, only fields change: `{ look }` becomes `{ stack: look }`.
//   prev, next: the source before and after the name must match.
//   The nearest of a row and a name that stays is right: `prev` and `next` first, and then the longest place.
// stays: { name, why, where?, prev?, next? }: a name that means another thing, in all places or only in these.
// keys:  { old, new?, in?, prev?, next? }: a pattern in a string or a template, for the words of the API in JSON. Without `new` it stays, and no later row reads it.
// texts: { old, new, in? }: a pattern in comments.
// lines: { in, old, new, why }: a text that no row reaches. It changes only where `old` is there.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, writeFileSync } from "node:fs";
import { beside, fitsBeside, partsOf } from "../names.mjs";

const LIST = "scripts/words/names.json";
/** These hold old words on purpose: the list, its check, old show files, and the reference scripts of another project. The wire test writes engine-api.ts. */
const KEPT = /^scripts\/(words\/|names(\.test)?\.mjs$|check-names\.mjs$)|^ui\/src\/engine-api\.ts$|\/(oracle|reference)\/|\.bossylights$/;
const CODE = /\.(rs|tsx?|m?js)$/;

/** Each name and each string of `source` with the items around it, the source before and after it and its role: field, short, local, or text. */
export function wordsIn(path, source) {
  const parts = partsOf(path, source).filter(({ text }) => text !== "");
  const names = [];
  const open = [];
  let [end, item] = [0, undefined];
  const signs = (from, to) => {
    for (const sign of source.slice(from, to)) {
      if ("{([".includes(sign)) {
        open.push({ sign, item: sign === "{" ? item : undefined });
        if (sign === "{") item = undefined;
      } else if ("})]".includes(sign)) open.pop();
      else if (sign === ";" && (open.at(-1)?.sign ?? "{") === "{") item = undefined;
    }
  };
  parts.forEach((part, at) => {
    if (part.at < end) return;
    signs(end, part.at);
    end = part.at + part.text.length;
    if (!part.code && !/\w/.test(part.text)) return void signs(part.at, end);
    const { before, after } = beside(source, part.at, end);
    const items = () => open.map((each) => each.item).concat(item);
    if (!part.code) return void names.push({ ...part, role: "text", before, after, items: items() });
    const word = parts[at - 1];
    if (word?.code && /^(fn|struct|enum|trait|mod|impl|function|const|type|interface)$/.test(word.text) && open.at(-1)?.sign !== "(") item ??= part.text;
    const held = open.at(-1)?.sign === "{";
    const first = /[{,]$|\]$|\bpub(\([a-z]+\))?$|\*\/$/.test(before) || /(^|\n)[^\S\n]*\/\/[^\n]*$/.test(before);
    const role =
      /(^|[^.])\.$/.test(before) || /\?\.$/.test(before)
        ? "field"
        : held && /^\??:(?!:)/.test(after) && (first || /[;}]$/.test(before))
          ? "field"
          : held && first && /^[,}]/.test(after)
            ? "short"
            : "local";
    names.push({ ...part, role, before, after, items: items() });
  });
  return names;
}

const inside = (path, items, places) =>
  places.some((place) => {
    const [folder, item] = place.split("#");
    return (path === folder || path.startsWith(`${folder}/`)) && (item === undefined || items.includes(item));
  });

/** `source` with the names, the keys and the texts of `list`. */
export function renamed(path, source, list) {
  const rows = Map.groupBy(list.renames.filter(({ kind }) => kind !== "crate" && kind !== "file"), ({ old }) => old);
  const stays = Map.groupBy(list.stays, ({ name }) => name);
  const fits = (places, row, items, before, after) => (!places || inside(path, items, places)) && fitsBeside(row, { before, after });
  /** How closely a row names this place: one that reads the source beside the name first, then the longest path. */
  const nearness = (places, { prev, next }, items) =>
    (prev || next ? 1000 : 0) + Math.max(0, ...(places ?? []).filter((place) => inside(path, items, [place])).map((place) => place.length));
  /** The row of `name` here: `undefined` when it has none, or when a name that stays is nearer. */
  const rowOf = (name, items = [], before = "", after = "") => {
    const row = rows.get(name)?.find((each) => fits(each.in, each, items, before, after));
    const kept = (stays.get(name) ?? []).filter((each) => fits(each.where, each, items, before, after));
    return row && kept.every((each) => nearness(each.where, each, items) <= nearness(row.in, row, items)) ? row : undefined;
  };
  const changes = [];
  for (const { at, text, role, before, after, items } of wordsIn(path, source)) {
    if (role === "text") {
      const comment = /^\/[/*]/.test(text);
      let to = text;
      if (comment) for (const row of list.texts) to = fits(row.in, {}, items) ? to.replace(new RegExp(row.old, "g"), row.new) : to;
      if (!comment)
        for (const row of list.keys) {
          if (!new RegExp(row.old).test(to) || !fits(row.in, row, items, before, after)) continue;
          if (row.new === undefined) break;
          to = to.replace(new RegExp(row.old, "g"), row.new);
        }
      to = to.replace(/[A-Za-z_$][\w$]*/g, (name) => (/[a-z]_?[A-Z]|_[a-zA-Z]/.test(name) ? (rowOf(name)?.new ?? name) : name));
      // a name that a Rust format takes from the code around it: "{look}"
      if (!comment && path.endsWith(".rs")) to = to.replace(/\{(\w+)(?=[:}])/g, (whole, name) => `{${rowOf(name, items)?.new ?? name}`);
      if (to !== text) changes.push([at, text, to]);
      continue;
    }
    const row = rowOf(text, items, before, after);
    if (row === undefined || (row.field === row.new && role === "local")) continue;
    const field = row.field ?? row.new;
    const local = row.field === row.new ? text : row.new;
    changes.push([at, text, role === "field" ? field : role === "short" && field !== local ? `${field}: ${local}` : local]);
  }
  let [out, end] = ["", 0];
  for (const [at, text, to] of changes.sort(([one], [two]) => one - two)) {
    if (at < end) continue;
    out += source.slice(end, at) + to;
    end = at + text.length;
  }
  out += source.slice(end);
  for (const { in: places, old, new: neu } of list.lines) if (inside(path, [], places)) out = out.replaceAll(old, neu);
  return out;
}

const git = (...words) => execFileSync("git", words, { encoding: "utf8", maxBuffer: 1 << 28 });

function main() {
  const list = JSON.parse(readFileSync(LIST, "utf8"));
  const check = process.argv.includes("--check");
  let count = 0;
  const said = (what) => {
    count += 1;
    if (check) console.log(what);
  };
  for (const { old, new: neu, kind } of list.renames) {
    if ((kind !== "crate" && kind !== "file") || !existsSync(old)) continue;
    said(`${old} -> ${neu}`);
    if (!check) git("mv", old, neu);
  }
  const files = git("ls-files", "-co", "--exclude-standard", "crates", "ui/src", "shell", "e2e", "scripts", "design", "Cargo.toml")
    .split("\n")
    .filter((path) => path && (CODE.test(path) || path.endsWith("Cargo.toml")) && !KEPT.test(path) && existsSync(path) && !lstatSync(path).isSymbolicLink());
  for (const path of files) {
    const source = readFileSync(path, "utf8");
    const to = path.endsWith(".toml")
      ? list.crates.reduce((text, { old, new: neu }) => text.replace(new RegExp(old, "gm"), neu), source)
      : renamed(path, source, list);
    if (to === source) continue;
    said(path);
    if (!check) writeFileSync(path, to);
  }
  if (!check && count > 0) execFileSync("cargo", ["fmt", "--all"], { stdio: "inherit" });
  if (!check && count > 0) console.log("Then: UPDATE_TS=1 cargo test -p wire, and node harness/batch/relock.mjs");
  console.log(`${count} files ${check ? "to change" : "changed"}`);
}

if (process.argv[1]?.endsWith("rename.mjs")) main();
