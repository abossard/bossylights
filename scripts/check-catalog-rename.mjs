// Recheck #434 against its base: stable IDs, the files in the plan, and a real ratings file in a disposable catalog.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { createServer } from "vite";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const allowed = new Set([
  "DESIGN.md", "docs/design/controls.md", "docs/design/kit.md", "plans/434.md",
  "scripts/check-catalog-rename.mjs", "scripts/controls-doc.mjs",
  "ui/src/catalog.test.mjs", "ui/src/controls.test.mjs",
  ...["Live.tsx", "act.ts", "catalog.spec.ts", "compose.ts", "look.ts", "specimens.tsx"].map((name) => `ui/src/catalog/${name}`),
  ...["check.ts", "commands.ts", "spec.ts"].map((name) => `ui/src/controls/${name}`),
  ...["console", "dmx", "explainers", "inout", "looks", "patch"].map((name) => `ui/src/controls/rows/${name}.ts`),
  ...["Item.tsx", "Picker.tsx", "kit.css"].map((name) => `ui/src/kit/${name}`),
]);

const changedPaths = (base, head) => git("diff", "--name-only", "--no-renames", "-z", base, head).split("\0").filter(Boolean);
const checkPaths = (paths) => assert.deepEqual(paths.filter((path) => !allowed.has(path)), [], "Changes outside the #434 plan");
const checkIds = (base, head) => assert.deepEqual(head.toSorted(), base.toSorted(), "Control IDs changed");
const controlIds = (dir) => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e",
  'import { CONTROLS } from "./ui/src/controls/table.ts"; console.log(JSON.stringify(CONTROLS.map(({ id }) => id)));',
], { cwd: dir, encoding: "utf8" }));

const pages = [
  { id: "kit:Item", route: "kit/Item", name: "Item", where: "Kit", rating: 2, comment: "Saved Item review" },
  { id: "kit:Picker", route: "kit/Picker", name: "Picker", where: "Kit", rating: 3, comment: "Saved Picker review" },
  { id: "dmx.channel", route: "dmx.channel", name: "Channel", where: "DMX", rating: 4, comment: "Saved channel review" },
];
const saved = Object.fromEntries(pages.map(({ id, rating, comment }) => [id, { rating, comment }]));
const edited = { ...saved, "kit:Picker": { ...saved["kit:Picker"], rating: 5 } };
const reviewsPath = "docs/design/catalog-reviews.json";

function extract(dir, name, commit, paths = []) {
  const dest = join(dir, name);
  mkdirSync(dest);
  const archive = join(dir, `${name}.tar`);
  git("archive", "--format=tar", `--output=${archive}`, commit, "--", ...paths);
  execFileSync("tar", ["-xf", archive, "-C", dest]);
  return dest;
}

async function seeReviews(page, url, expected) {
  for (const { id, route } of pages) {
    const { rating, comment } = expected[id];
    await page.goto(`${url}#/${route}`);
    await expect(page.getByRole("button", { name: `${rating} of 5` })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("What works, what does not?")).toHaveValue(comment);
  }
}

async function checkFile(dir, catalog, source) {
  const file = join(catalog, reviewsPath);
  assert.notEqual(file, join(source, reviewsPath));
  writeFileSync(file, JSON.stringify(saved));
  symlinkSync(join(source, "node_modules"), join(catalog, "node_modules"), "dir");
  process.env.CATALOG_REVIEWS = "on";
  const server = await createServer({ root: join(catalog, "ui/src/catalog"), cacheDir: join(dir, "vite-cache"),
    server: { port: 0, host: "127.0.0.1", ws: false } });
  try {
    await server.listen();
    const { port } = server.httpServer.address();
    const url = `http://127.0.0.1:${port}/`;
    const browser = await chromium.launch();
    try {
      const before = await browser.newPage();
      await before.goto(url);
      assert.equal(await before.evaluate(() => localStorage.length), 0);
      await seeReviews(before, url, saved);
      await before.goto(`${url}#/kit/Picker`);
      const response = before.waitForResponse((r) => r.url() === `${url}reviews.json` && r.request().method() === "PUT");
      await before.getByRole("button", { name: "5 of 5" }).click();
      assert.equal((await response).status(), 200);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), edited);
      await before.close();

      const after = await browser.newPage();
      await after.goto(url);
      assert.equal(await after.evaluate(() => localStorage.length), 0);
      await after.reload();
      await seeReviews(after, url, edited);
      await after.goto(`${url}#/`);
      for (const { id, name, where } of pages) {
        const { rating, comment } = edited[id];
        await expect.poll(() => after.locator("[data-export]").inputValue()).toContain(`| ${name} | \`${id}\` | ${where} | ${rating} of 5 | ${comment} |`);
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}

const args = process.argv.slice(2);
assert.equal(args.length, 2, "Usage: node scripts/check-catalog-rename.mjs <base> <head>");
const [base, head] = args.map((ref) => git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim());
assert.notEqual(base, head, "Use different commits for base and head");
const dir = mkdtempSync(join(tmpdir(), "bossylights-catalog-rename-"));
const source = git("rev-parse", "--show-toplevel").trim();
const ownerFile = join(source, reviewsPath);
const ownerReviews = readFileSync(ownerFile);
try {
  const paths = changedPaths(base, head);
  checkPaths(paths);
  assert.throws(() => checkPaths([...paths, "ui/src/main.tsx"]), /Changes outside the #434 plan/);
  console.log("Changed paths are within the plan. A planted product file is rejected.");
  const catalog = extract(dir, "after", head);
  const before = controlIds(extract(dir, "before", base, ["package.json", "ui/src"]));
  const after = controlIds(catalog);
  checkIds(before, after);
  assert.throws(() => checkIds(before, [...after.slice(1), `${after[0]}.changed`]), /Control IDs changed/);
  console.log(`All ${after.length} control IDs match. A planted ID change is rejected.`);
  await checkFile(dir, catalog, source);
  console.log("The real catalog loaded, changed, reloaded and exported the three reviews from the isolated file.");
} finally {
  rmSync(dir, { recursive: true, force: true });
  assert.deepEqual(readFileSync(ownerFile), ownerReviews, "The owner's review file changed");
}
