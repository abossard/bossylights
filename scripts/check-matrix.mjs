// Checks the design matrix in docs/design/axiomatic/matrix.json.
// Prints the class of each block, its order, its independent groups, and the build lanes of all leaf DPs.
// Exit 1 on a coupled block that is not accepted, or on a broken link.
// Usage: node scripts/check-matrix.mjs [--md FILE]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The DP ids that a block's FR i depends on, as index pairs [fr, dp]. */
const marks = (block) => {
  const dpIndex = new Map(block.dps.map(([id], i) => [id, i]));
  return block.frs.flatMap(([fr], i) => Object.keys(block.x[fr] ?? {}).map((dp) => [i, dpIndex.get(dp)]));
};

/** Strongly connected groups of a graph with n nodes and edges [from, to] (Tarjan). */
export const stronglyConnected = (n, edges) => {
  const next = Array.from({ length: n }, () => []);
  for (const [a, b] of edges) next[a].push(b);
  const index = Array(n).fill(-1), low = Array(n).fill(0), on = Array(n).fill(false), stack = [], groups = [];
  let counter = 0;
  const visit = (v) => {
    index[v] = low[v] = counter++;
    stack.push(v);
    on[v] = true;
    for (const w of next[v]) {
      if (index[w] < 0) { visit(w); low[v] = Math.min(low[v], low[w]); }
      else if (on[w]) low[v] = Math.min(low[v], index[w]);
    }
    if (low[v] === index[v]) {
      const group = [];
      let w;
      do { w = stack.pop(); on[w] = false; group.push(w); } while (w !== v);
      groups.push(group.sort((x, y) => x - y));
    }
  };
  for (let v = 0; v < n; v++) if (index[v] < 0) visit(v);
  return groups;
};

/** Longest-path depth of each node of an acyclic graph: the lane in which it can be built. */
export const depths = (n, edges) => {
  const depth = Array(n).fill(0);
  for (let round = 0; round < n; round++)
    for (const [a, b] of edges) depth[b] = Math.max(depth[b], depth[a] + 1);
  return depth;
};

/** Groups of nodes with no path to each other: they can be built apart. */
export const independentGroups = (n, edges) => {
  const parent = [...Array(n).keys()];
  const root = (v) => (parent[v] === v ? v : (parent[v] = root(parent[v])));
  for (const [a, b] of edges) parent[root(a)] = root(b);
  const groups = new Map();
  for (let v = 0; v < n; v++) groups.set(root(v), [...(groups.get(root(v)) ?? []), v]);
  return [...groups.values()];
};

/** Class of one square block: uncoupled, decoupled or coupled, with the order to set its DPs. */
export const classify = (block) => {
  const n = block.frs.length;
  // FR i depends on DP j: DP j must be set before DP i.
  const edges = marks(block).filter(([i, j]) => i !== j).map(([i, j]) => [j, i]);
  const cycles = stronglyConnected(n, edges).filter((g) => g.length > 1);
  const ids = block.dps.map(([id]) => id);
  if (cycles.length) return { kind: "coupled", cycles: cycles.map((g) => g.map((i) => ids[i])) };
  const depth = depths(n, edges);
  const order = [...Array(n).keys()].sort((a, b) => depth[a] - depth[b] || a - b).map((i) => ids[i]);
  return {
    kind: edges.length ? "decoupled" : "uncoupled",
    order,
    groups: independentGroups(n, edges).map((g) => g.map((i) => ids[i])),
  };
};

/** Broken links: not square, no diagonal, an unknown DP, a mark without a reason, an ext link that the parent lacks. */
export const problems = (matrix, frIds = []) => {
  const found = [];
  const blockOf = new Map(), parentOf = new Map();
  for (const b of matrix.blocks) for (const [dp] of b.dps) { blockOf.set(dp, b); parentOf.set(dp, b.parent ?? null); }
  const top = matrix.blocks.find((b) => !b.parent);
  for (const b of matrix.blocks) {
    if (b.frs.length !== b.dps.length) found.push(`${b.id}: ${b.frs.length} FRs and ${b.dps.length} DPs`);
    b.frs.forEach(([fr], i) => {
      const deps = b.x[fr] ?? {};
      if (!(b.dps[i]?.[0] in deps)) found.push(`${b.id}: ${fr} does not depend on its own ${b.dps[i]?.[0]}`);
      for (const [dp, why] of Object.entries(deps)) {
        if (blockOf.get(dp) !== b) found.push(`${b.id}: ${fr} names ${dp}, which is not in the block`);
        if (dp !== b.dps[i]?.[0] && !why) found.push(`${b.id}: ${fr} x ${dp} has no reason`);
      }
      for (const [dp, why] of Object.entries(b.ext?.[fr] ?? {})) {
        if (!blockOf.has(dp)) { found.push(`${b.id}: ${fr} ext names an unknown ${dp}`); continue; }
        if (!why) found.push(`${b.id}: ${fr} ext ${dp} has no reason`);
        const parentFr = top.frs[top.dps.findIndex(([id]) => id === b.parent)]?.[0];
        const parentDp = parentOf.get(dp);
        if (!(parentDp in (top.x[parentFr] ?? {}))) found.push(`${b.id}: ${fr} ext ${dp} needs ${parentFr} x ${parentDp} in ${top.id}`);
      }
    });
  }
  // Each off-diagonal mark of the top block has a link below it.
  top.frs.forEach(([fr], i) => {
    for (const dp of Object.keys(top.x[fr] ?? {})) {
      if (dp === top.dps[i][0]) continue;
      const child = matrix.blocks.find((b) => b.parent === top.dps[i][0]);
      const below = Object.values(child?.ext ?? {}).some((deps) => Object.keys(deps).some((d) => parentOf.get(d) === dp));
      if (child && !below) found.push(`${top.id}: ${fr} x ${dp} has no link in ${child.id}`);
    }
  });
  const covered = new Set(matrix.blocks.flatMap((b) => b.frs.flatMap(([, , from]) => from ?? [])));
  for (const id of frIds) if (!covered.has(id)) found.push(`fr.json ${id} is in no block`);
  return found;
};

/** Build lanes of all leaf DPs: links inside blocks and ext links. Lane 0 first; a lane's DPs can be built at the same time. */
export const lanes = (matrix) => {
  const leaves = matrix.blocks.filter((b) => b.parent).flatMap((b) => b.dps.map(([id]) => id));
  const at = new Map(leaves.map((id, i) => [id, i]));
  const edges = [];
  for (const b of matrix.blocks.filter((b) => b.parent))
    b.frs.forEach(([fr], i) => {
      const own = at.get(b.dps[i][0]);
      for (const dp of [...Object.keys(b.x[fr] ?? {}), ...Object.keys(b.ext?.[fr] ?? {})])
        if (at.has(dp) && at.get(dp) !== own) edges.push([at.get(dp), own]);
    });
  const cycles = stronglyConnected(leaves.length, edges).filter((g) => g.length > 1);
  if (cycles.length) return { cycles: cycles.map((g) => g.map((i) => leaves[i])) };
  const depth = depths(leaves.length, edges);
  const out = [];
  leaves.forEach((id, i) => (out[depth[i]] ??= []).push(id));
  return { lanes: out };
};

const table = (b) => {
  const head = `| | ${b.dps.map(([id]) => id).join(" | ")} |\n|---|${b.dps.map(() => "---").join("|")}|`;
  const rows = b.frs.map(([fr]) => `| ${fr} | ${b.dps.map(([dp]) => (dp in (b.x[fr] ?? {}) ? "X" : "0")).join(" | ")} |`);
  return [head, ...rows].join("\n");
};

/** The record in Markdown: one section for each block, as the axiomatic-decompose skill writes it. */
export const markdown = (matrix) => {
  const parts = ["# Design matrix", "", "Made by `node scripts/check-matrix.mjs --md` from `matrix.json`. Do not change it by hand.", ""];
  for (const b of matrix.blocks) {
    const c = classify(b);
    parts.push(`## ${b.parent ? `Level 2 under ${b.parent}` : "Level 1"}`, "", "| FR | DP |", "|---|---|");
    b.frs.forEach(([fr, text], i) => parts.push(`| ${fr} ${text} | ${b.dps[i][0]} ${b.dps[i][1]} |`));
    parts.push("", table(b), "", c.kind === "coupled" ? `Class: coupled. Cycles: ${c.cycles.map((g) => g.join(", ")).join("; ")}.` : `Class: ${c.kind}. Sequence: ${c.order.join(", ")}.`, "");
    for (const [fr, deps] of Object.entries(b.x)) for (const [dp, why] of Object.entries(deps)) if (why) parts.push(`- Why (${fr}, ${dp}): ${why}`);
    for (const [fr, deps] of Object.entries(b.ext ?? {})) for (const [dp, why] of Object.entries(deps)) parts.push(`- Link to another branch (${fr}, ${dp}): ${why}`);
    parts.push("");
  }
  const l = lanes(matrix);
  parts.push("## Build lanes", "", ...(l.lanes ?? []).map((ids, i) => `- Lane ${i}: ${ids.join(", ")}`), "");
  return parts.join("\n");
};

const main = () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "design", "axiomatic");
  const matrix = JSON.parse(readFileSync(join(dir, "matrix.json"), "utf8"));
  const fr = JSON.parse(readFileSync(join(dir, "fr.json"), "utf8"));
  const frIds = fr.fr.filter((f) => f.status === "owner" || f.status === "principle").map((f) => f.id);
  const accepted = new Set((matrix.accepted ?? []).map((a) => a.block));
  let bad = problems(matrix, frIds);
  for (const b of matrix.blocks) {
    const c = classify(b);
    if (c.kind === "coupled") {
      console.log(`${b.id}: coupled ${JSON.stringify(c.cycles)}`);
      if (!accepted.has(b.id)) bad = [...bad, `${b.id} is coupled and not accepted`];
    } else console.log(`${b.id}: ${c.kind}. Order ${c.order.join(" ")}. Independent: ${c.groups.map((g) => `[${g.join(" ")}]`).join(" ")}`);
  }
  const l = lanes(matrix);
  if (l.cycles) bad = [...bad, `leaf DPs in a cycle: ${JSON.stringify(l.cycles)}`];
  else l.lanes.forEach((ids, i) => console.log(`Lane ${i}: ${ids.join(" ")}`));
  const at = process.argv.indexOf("--md");
  if (at > 0) writeFileSync(process.argv[at + 1], markdown(matrix));
  for (const p of bad) console.error(`problem: ${p}`);
  process.exitCode = bad.length ? 1 : 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
