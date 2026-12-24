import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { compare, countsOf, uiFaults } from "./ui.mjs";

const RULES = ["view-property", "view-container", "window-reaction", "kit-selector", "canvas-px", "canvas-font-size", "small-text", "low-target", "kit-import", "raw-element", "tsx-class", "tsx-style", "view-part"];
const NONE = Object.fromEntries(RULES.map((rule) => [rule, 0]));
const NO_VIEWS = { "layouts.ts": "export const VIEWS = [];" };

// [what, sources under ui/src, the one rule that they break, or null]
const cases = [
  ["a view file that sets layout", { "x.css": ".a { display: flex; }" }, "view-property"],
  ["a view file with a size in a custom property", { "x.css": ".a { --wide: 12px; }" }, "view-property"],
  ["a view file that only paints", { "x.css": ".a { color: red; border-top: 1px solid; font-weight: 700; }" }, null],
  ["a kit file that sets layout", { "kit/x.css": ".a { display: flex; }" }, null],
  ["a view file with a container query", { "x.css": "@container (width < 1px) {}" }, "view-container"],
  ["a canvas file with a container query", { "cell.css": "@container (width < 1px) {}" }, null],
  ["a canvas file that reacts to the window", { "cell.css": "@media (width < 1px) {}" }, "window-reaction"],
  ["a canvas file with a unit of the window", { "cell.css": ".a { height: 40vh; }" }, "window-reaction"],
  ["the frame of the window reacts to the window", { "frame.css": "@media (width < 1px) {}" }, null],
  ["a view file that selects into the kit", { "x.css": ".a .k-btn { color: red; }" }, "kit-selector"],
  ["a canvas file that may not select into the kit", { "patch-grid.css": ".a .k-btn { color: red; }" }, "kit-selector"],
  ["the cells of Execute select into the kit", { "cell.css": ".a .k-btn { color: red; }" }, null],
  ["a canvas file with a size in pixels", { "cell.css": ".a { height: 26px; }" }, "canvas-px"],
  ["a canvas file with lines of 1 pixel", { "cell.css": ".a { gap: 1px; margin: 0px; }" }, null],
  ["a canvas file with its own text size", { "cell.css": ".a { font-size: 1rem; }" }, "canvas-font-size"],
  ["a text floor under 13 px", { "kit/x.css": ".a { font-size: clamp(10px, 1cqh, 14px); }" }, "small-text"],
  ["a text under 13 px in the short form of the font", { "kit/x.css": ".a { font: 800 10px / 1 x; }" }, "small-text"],
  ["a text of 13 px", { "kit/x.css": ".a { font-size: 13px; }" }, null],
  ["a text of 13 px in the short form of the font, with a lower line", { "kit/x.css": ".a { font: 800 13px / 12px x; }" }, null],
  ["a press place under the target with no mark", { "kit/x.css": ".k-btn { min-height: 30px; }" }, "low-target"],
  ["a press place as low as the head of a view", { "kit/x.css": ".a button { min-width: var(--head); }" }, "low-target"],
  ["a marked press place under the target", { "kit/x.css": ".k-btn[data-compact] { min-height: 0; }" }, null],
  ["a view that imports past the index of the kit", { "X.tsx": 'import { a } from "./kit/common";' }, "kit-import"],
  ["a view that imports the index and the situations of the kit", { "X.tsx": 'import { a } from "./kit/index";\nimport { b } from "./kit/situations";' }, null],
  ["a view with a raw element", { "X.tsx": "const a = <button />;" }, "raw-element"],
  ["a part of the kit with a raw element", { "kit/X.tsx": "const a = <button />;" }, null],
  ["a view with a class", { "X.tsx": 'const a = <div class="a" />;' }, "tsx-class"],
  ["a view with a style", { "X.tsx": "const a = <div style={{}} />;" }, "tsx-style"],
  ["a class and a style that a canvas file selects", { "cell.css": ".a { color: red; }", "X.tsx": 'const a = <div class="a" style={{}} />;' }, null],
  ["a view of the desk with no View", { "layouts.ts": 'export const VIEWS = ["Nowhere"];' }, "view-part"],
  ["a view of the desk with its View", { "layouts.ts": 'export const VIEWS = ["Here"];', "X.tsx": 'const a = <View name="Here" />;' }, null],
];
for (const [what, sources, rule] of cases) {
  test(what, () => {
    const counts = countsOf(uiFaults({ ...NO_VIEWS, ...sources }));
    assert.deepEqual(counts, rule ? { ...NONE, [rule]: 1 } : NONE);
    assert.deepEqual(compare(counts, NONE), { rose: rule ? [`${rule} rose from 0 to 1`] : [], fell: [] });
  });
}

test("a fault says its rule, its file and its line", () => {
  assert.deepEqual(uiFaults({ ...NO_VIEWS, "x.css": ".a {\n  display: flex;\n}" }), [{ rule: "view-property", file: "x.css", line: 2 }]);
});

// [what, counts, baseline, rose, fell]
const compared = [
  ["the counts of the baseline", { "small-text": 2 }, { "small-text": 2 }, [], []],
  ["a number that rises", { "small-text": 3 }, { "small-text": 2 }, ["small-text rose from 2 to 3"], []],
  ["a number that falls", { "small-text": 1 }, { "small-text": 2 }, [], ["small-text fell from 2 to 1"]],
  ["one number rises and one falls", { "small-text": 3, "tsx-class": 0 }, { "small-text": 2, "tsx-class": 1 }, ["small-text rose from 2 to 3"], ["tsx-class fell from 1 to 0"]],
];
for (const [what, counts, baseline, rose, fell] of compared) {
  test(what, () => assert.deepEqual(compare({ ...NONE, ...counts }, { ...NONE, ...baseline }), { rose, fell }));
}

// The kit has 2 users. A `var()` of a token that is gone makes its whole declaration invalid, with no message.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const [user, folders] of [["the desk", ["ui/src"]], ["the Theory Lab", ["theorylab/src", "ui/src/kit"]]]) {
  test(`each token that ${user} reads has a value`, () => {
    const files = folders.flatMap((folder) => readdirSync(join(ROOT, folder), { recursive: true }).filter((file) => /\.(css|[jt]sx?)$/.test(file)).map((file) => join(folder, file)));
    const texts = files.map((file) => [file, readFileSync(join(ROOT, file), "utf8")]);
    const given = new Set(texts.flatMap(([, text]) => [...text.matchAll(/(--[\w-]+)["']?\s*:/g)].map(([, token]) => token)));
    assert.deepEqual(texts.flatMap(([file, text]) => [...text.matchAll(/var\((--[\w-]+)\)/g)].filter(([, token]) => !given.has(token)).map(([, token]) => `${file} ${token}`)), []);
  });
}

const CHECK = join(dirname(fileURLToPath(import.meta.url)), "check-ui.mjs");

test("check-ui passes on its baseline, fails when a number rises or falls, and --update refuses a number that rises", () => {
  const root = mkdtempSync(join(tmpdir(), "check-ui-"));
  const write = (file, text) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  const run = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [CHECK, ...args], { cwd: root, encoding: "utf8" });
    return { status, says: stdout + stderr };
  };
  const baseline = () => JSON.parse(readFileSync(join(root, "scripts/ui-baseline.json"), "utf8"));
  try {
    write("ui/src/layouts.ts", NO_VIEWS["layouts.ts"]);
    write("ui/src/x.css", ".a { display: flex; }");
    mkdirSync(join(root, "scripts"));
    assert.equal(run("--update").status, 0, "the first baseline is written");
    assert.deepEqual(baseline(), { ...NONE, "view-property": 1 });
    assert.equal(run().status, 0, "the check passes on its baseline");

    write("ui/src/kit/y.css", ".a { font-size: 10px; }\n.b { font-size: 11px; }");
    for (const args of [[], ["--update"]]) {
      const risen = run(...args);
      assert.equal(risen.status, 1, `a number that rises fails: check-ui ${args.join(" ")}`);
      assert.match(risen.says, /^small-text rose from 0 to 2\n +kit\/y\.css 2\n(?! )/, "one line for each file, with its number of places");
    }
    assert.deepEqual(baseline(), { ...NONE, "view-property": 1 }, "--update leaves the baseline");

    rmSync(join(root, "ui/src/kit/y.css"));
    write("ui/src/x.css", ".a { color: red; }");
    const fallen = run();
    assert.equal(fallen.status, 1, "a number that falls fails while the file has the old one");
    assert.match(fallen.says, /view-property fell from 1 to 0/);
    assert.equal(run("--update").status, 0);
    assert.deepEqual(baseline(), NONE);
    assert.equal(run().status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
