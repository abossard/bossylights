import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { classify, problems } from "./check-matrix.mjs";

const block = (x) => ({
  id: "B",
  frs: Object.keys(x).map((fr) => [fr, fr]),
  dps: Object.keys(x).map((fr) => [fr.replace("FR", "DP"), ""]),
  x: Object.fromEntries(Object.entries(x).map(([fr, dps]) => [fr, Object.fromEntries(dps.map((dp) => [dp, dp.slice(2) === fr.slice(2) ? "" : "why"]))])),
});

// [what, marks, kind, order or cycles, independent groups]
const cases = [
  ["only the diagonal", { FR1: ["DP1"], FR2: ["DP2"] }, "uncoupled", ["DP1", "DP2"], [["DP1"], ["DP2"]]],
  ["lower triangle", { FR1: ["DP1"], FR2: ["DP1", "DP2"] }, "decoupled", ["DP1", "DP2"], [["DP1", "DP2"]]],
  ["a hidden order", { FR1: ["DP1", "DP2"], FR2: ["DP2"], FR3: ["DP3"] }, "decoupled", ["DP2", "DP3", "DP1"], [["DP1", "DP2"], ["DP3"]]],
  ["a cycle of two", { FR1: ["DP1", "DP2"], FR2: ["DP1", "DP2"] }, "coupled", [["DP1", "DP2"]], undefined],
  ["a cycle of three", { FR1: ["DP1", "DP3"], FR2: ["DP1", "DP2"], FR3: ["DP2", "DP3"] }, "coupled", [["DP1", "DP2", "DP3"]], undefined],
];

for (const [what, x, kind, orderOrCycles, groups] of cases)
  test(what, () => {
    const c = classify(block(x));
    assert.equal(c.kind, kind);
    if (kind === "coupled") assert.deepEqual(c.cycles, orderOrCycles);
    else {
      assert.deepEqual(c.order, orderOrCycles);
      assert.deepEqual(c.groups, groups);
    }
  });

// [what, change to a correct matrix, problem]
const top = () => ({ id: "L1", frs: [["FR1", ""], ["FR2", ""]], dps: [["DP1", ""], ["DP2", ""]], x: { FR1: { DP1: "" }, FR2: { DP1: "why", DP2: "" } } });
const child = () => ({ id: "L2", parent: "DP2", frs: [["FR2.1", "", ["#1"]]], dps: [["DP2.1", ""]], x: { "FR2.1": { "DP2.1": "" } }, ext: { "FR2.1": { "DP1.1": "why" } } });
const leaf1 = () => ({ id: "L2a", parent: "DP1", frs: [["FR1.1", "", ["#2"]]], dps: [["DP1.1", ""]], x: { "FR1.1": { "DP1.1": "" } } });
const broken = [
  ["a correct matrix", (m) => m, []],
  ["no reason", (m) => { m.blocks[0].x.FR2.DP1 = ""; return m; }, ["L1: FR2 x DP1 has no reason"]],
  ["no diagonal", (m) => { delete m.blocks[0].x.FR1.DP1; return m; }, ["L1: FR1 does not depend on its own DP1"]],
  ["ext without the parent mark", (m) => { delete m.blocks[0].x.FR2.DP1; return m; }, ["L2: FR2.1 ext DP1.1 needs FR2 x DP1 in L1"]],
  ["parent mark without ext", (m) => { delete m.blocks[1].ext; return m; }, ["L1: FR2 x DP1 has no link in L2"]],
  ["a requirement in no block", (m) => { m.blocks[2].frs[0][2] = []; return m; }, ["fr.json #2 is in no block"]],
];
for (const [what, change, expected] of broken)
  test(what, () => assert.deepEqual(problems(change({ blocks: [top(), child(), leaf1()] }), ["#1", "#2"]), expected));

test("the real matrix has no problem", () => {
  const m = JSON.parse(readFileSync(new URL("../docs/design/axiomatic/matrix.json", import.meta.url), "utf8"));
  const fr = JSON.parse(readFileSync(new URL("../docs/design/axiomatic/fr.json", import.meta.url), "utf8"));
  const ids = fr.fr.filter((f) => f.status === "owner" || f.status === "principle").map((f) => f.id);
  assert.deepEqual(problems(m, ids), []);
  for (const b of m.blocks) assert.notEqual(classify(b).kind, "coupled", b.id);
});
