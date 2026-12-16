// The plan: one folder for each item under plan/. The location of the folder is the state of the item, and its name is its place.
//
//   plan/<state>/<SS>-<NNNN>[.<KK>]-<ID>/task.md
//     state: open, done, or _process/<phase> for the item of the step that runs.
//     SS: the section number. NNNN: the place in the section. KK: the place of a slice below its parent.
//     task.md: the text of the item, on one or more lines. The name of the item is only in the name of its folder.
//   plan/sections/<SS>.md   the heading "## <n>. <name>" and the text of the section
//   plan/handover/<NNN>.md  one entry of the handover log; the highest number is the newest
//
// Only the harness moves a folder, and a move is one rename(2).
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const NAME = "[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*";
const FOLDER = new RegExp(`^(\\d{2})-(\\d{4})(?:\\.(\\d{2}))?-(${NAME})$`);
const SECTION = /^## (\d+)\. (.*)$/;
const ITEM = new RegExp(`^(\\s*)- \\[( |x)\\] (${NAME}) (.*)$`);
const pad = (n, w) => String(n).padStart(w, "0");
const dirs = (path) => (existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);

/** Each item folder: its state, its path from the root and the parts of its name, in the order of the plan. */
const STATES = ["open", "done"];
function folders(root) {
  const states = [...dirs(join(root, "plan")).filter((d) => STATES.includes(d)),
    ...dirs(join(root, "plan/_process")).map((phase) => `_process/${phase}`)];
  return states.flatMap((state) => dirs(join(root, "plan", state)).flatMap((name) => {
    const m = FOLDER.exec(name);
    // A folder with no task.md is not an item: git keeps no empty folder.
    return m && existsSync(join(root, "plan", state, name, "task.md")) ? [{ state, name, dir: `plan/${state}/${name}`, section: m[1], place: m[2], slice: m[3] ?? null, id: m[4] }] : [];
  })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

const sectionNames = (root) => new Map(existsSync(join(root, "plan/sections")) ? readdirSync(join(root, "plan/sections")).filter((f) => /^\d{2}\.md$/.test(f))
  .map((f) => [f.slice(0, 2), SECTION.exec(readFileSync(join(root, "plan/sections", f), "utf8").split("\n")[0])?.[2].trim() ?? ""]) : []);

/** The items of the plan in their order, each with its section, its parent, its state and its folder. */
export function items(root) {
  const list = folders(root), sections = sectionNames(root);
  const parents = new Map(list.filter((f) => !f.slice).map((f) => [`${f.section}-${f.place}`, f.id]));
  return list.map((f) => {
    const text = readFileSync(join(root, f.dir, "task.md"), "utf8").trim().replace(/\s*\n\s*/g, " ");
    return { id: f.id, done: f.state === "done", text, section: sections.get(f.section) ?? "",
      parent: f.slice ? parents.get(`${f.section}-${f.place}`) ?? null : null, state: f.state, dir: f.dir };
  });
}

/** Move the folder of an item to a state with one rename. A move to the state that it has already does nothing. */
export function move(root, id, state) {
  const found = folders(root).filter((f) => f.id === id);
  if (found.length !== 1) throw new Error(`${id}: ${found.length ? "more than one folder" : "no folder"} in plan/`);
  const to = `plan/${state}/${found[0].name}`;
  if (found[0].dir === to) return to;
  mkdirSync(join(root, "plan", state), { recursive: true });
  // A folder with no task.md is not an item (for example a folder with only .DS_Store): it does not stop the move.
  if (existsSync(join(root, to)) && !existsSync(join(root, to, "task.md"))) rmSync(join(root, to), { recursive: true });
  renameSync(join(root, found[0].dir), join(root, to));
  return to;
}

/** The item is done: its folder goes to done/. Its parent goes too when each slice of the parent is done. */
export function finish(root, id) {
  move(root, id, "done");
  const parent = items(root).find((it) => it.id === id)?.parent;
  if (parent && items(root).filter((it) => it.parent === parent).every((it) => it.done)) move(root, parent, "done");
}

/** Make a folder for each slice below its parent, with the references of the parent at the end of the text. */
export function split(root, id, slices) {
  const parent = folders(root).find((f) => f.id === id);
  const text = readFileSync(join(root, parent.dir, "task.md"), "utf8").trim();
  const refs = /(\([^()]*\))\s*$/.exec(text)?.[1] ?? "";
  const used = folders(root).filter((f) => f.section === parent.section && f.place === parent.place && f.slice).map((f) => Number(f.slice));
  slices.forEach((s, i) => {
    const dir = join(root, "plan/open", `${parent.section}-${parent.place}.${pad(Math.max(0, ...used) + i + 1, 2)}-${s.name}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "task.md"), `${`${s.text.trim().replace(/\s*\([^()]*\)\s*$/, "")} ${refs}`.trimEnd()}\n`);
  });
}

/** An item as the commit HEAD has it: its parent and its text, or null. The hook reads this, so that a change on disk gives an agent no more rights. */
export function headItem(root, id) {
  const paths = execFileSync("git", ["-C", root, "ls-tree", "-r", "--name-only", "HEAD", "--", "plan"], { encoding: "utf8" }).split("\n").filter((p) => p.endsWith("/task.md"));
  const parse = (p) => FOLDER.exec(p.split("/").at(-2) ?? "");
  const own = paths.find((p) => parse(p)?.[4] === id);
  if (!own) return null;
  const m = parse(own), top = m[3] ? paths.find((p) => { const x = parse(p); return x && !x[3] && x[1] === m[1] && x[2] === m[2]; }) : null;
  return { id, parent: top ? parse(top)[4] : null, text: execFileSync("git", ["-C", root, "show", `HEAD:${own}`], { encoding: "utf8" }).trim().replace(/\s*\n\s*/g, " ") };
}

/** The newest entry of the handover log, or "none". */
export function newestHandover(root) {
  const dir = join(root, "plan/handover");
  const last = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")).sort().at(-1) : null;
  return last ? readFileSync(join(dir, last), "utf8").trim() : "none";
}

/** The folders in plan/ that are not a state, a phase, an item, sections or handover. */
export function strange(root) {
  const top = dirs(join(root, "plan")).filter((d) => ![...STATES, "_process", "sections", "handover"].includes(d)).map((d) => `plan/${d}`);
  const states = [...STATES, ...dirs(join(root, "plan/_process")).map((p) => `_process/${p}`)];
  // An empty folder is not strange: git keeps no empty folder.
  const inner = states.flatMap((state) => dirs(join(root, "plan", state)).filter((name) => (!FOLDER.test(name) || !existsSync(join(root, "plan", state, name, "task.md"))) && readdirSync(join(root, "plan", state, name)).length > 0).map((name) => `plan/${state}/${name}`));
  return [...top, ...inner];
}

/** The first rule of the folders that plan/ breaks, or null: only states and items, one folder for each item,
 * only the item of the step that runs (`active`) in _process/, and no open item whose slices are all done. */
export function problem(root, active = null) {
  const list = items(root), odd = strange(root), two = twice(root);
  if (odd.length) return `ERROR: plan/ has folders that are not a state or an item: ${odd.join(", ")}. The states are open, done and _process/<phase>.`;
  if (two.length) return `ERROR: each item has one folder in plan/. These items have more than one: ${two.join(", ")}.`;
  const stuck = list.filter((it) => it.state.startsWith("_process/") && it.id !== active);
  if (stuck.length) return `ERROR: only the item of the step that runs is in plan/_process/. These items are there too: ${stuck.map((it) => it.id).join(", ")}.`;
  const parents = list.filter((it) => !it.done && list.some((x) => x.parent === it.id) && list.filter((x) => x.parent === it.id).every((x) => x.done));
  return parents.length ? `ERROR: each slice of these items is done, but the item is not in plan/done/: ${parents.map((it) => it.id).join(", ")}.` : null;
}

/** The names that more than one folder has. Each item has one folder. */
export const twice = (root) => { const ids = folders(root).map((f) => f.id); return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))]; };

/** The index of the plan (`node harness/run.mjs plan-index`): the open items with their first sentence and their folder, and the names of the done items. */
export function index(root) {
  const list = items(root);
  const out = ["# Plan", "",
    "The index of `plan/`, from `node harness/run.mjs plan-index`.",
    "The text of an open item is in `plan/open/<folder>/task.md`, or in `plan/_process/<phase>/<folder>/task.md` while a step builds it.",
    "The text of each section is in `plan/sections/`. The handover log is in `plan/handover/`: the highest number is the newest entry.", ""];
  for (const section of [...new Set(list.map((it) => it.section))]) {
    const open = list.filter((it) => it.section === section && !it.done), done = list.filter((it) => it.section === section && it.done);
    out.push(`## ${section}`, "");
    for (const it of open) out.push(`${it.parent ? "  " : ""}- ${it.id}: ${it.text.split(/(?<=\.) /)[0]} (\`${it.dir.split("/").at(-1)}\`)`);
    if (done.length) out.push(...(open.length ? [""] : []), `Done: ${done.map((it) => it.id).join(", ")}.`);
    out.push("");
  }
  return out.join("\n");
}

/** The plan files of an old PLAN.md text, path -> text. For the change to plan folders and for tests. */
export function convert(text) {
  const files = new Map();
  let section = "00", place = 0, slice = 0, parentKey = null, target = "plan/sections/00.md", handover = 0, inHandover = false;
  const names = new Set();
  const add = (path, line) => files.set(path, files.has(path) ? `${files.get(path)}\n${line}` : line);
  for (const line of text.split("\n")) {
    const s = SECTION.exec(line);
    if (s) {
      section = pad(s[1], 2); place = 0; parentKey = null; inHandover = s[2].trim() === "Handover log";
      target = `plan/sections/${section}.md`; add(target, line); continue;
    }
    const m = ITEM.exec(line);
    if (m) {
      const isSlice = m[1] !== "" && parentKey !== null;
      let key;
      if (isSlice) { slice += 1; key = `${parentKey}.${pad(slice, 2)}`; } else { place += 10; slice = 0; key = `${section}-${pad(place, 4)}`; parentKey = key; }
      if (names.has(m[3])) throw new Error(`Two items with one name: ${m[3]}`);
      names.add(m[3]);
      files.set(`plan/${m[2] === "x" ? "done" : "open"}/${key}-${m[3]}/task.md`, m[4]);
      // A line below an item that is not an item is text of the section.
      target = `plan/sections/${section}.md`;
      continue;
    }
    if (inHandover && line.startsWith("### ")) { handover += 1; target = `plan/handover/${pad(handover, 3)}.md`; }
    add(target, line);
  }
  return new Map([...files].map(([p, t]) => [p, `${t.replace(/\n+$/, "")}\n`]));
}
