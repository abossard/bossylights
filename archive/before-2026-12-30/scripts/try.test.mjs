// `scripts/try.py` runs a test or a build for an agent and gives only its result (its own help has the use).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "try-")));
after(() => rmSync(root, { recursive: true, force: true }));
execFileSync("git", ["init", "-q"], { cwd: root });
for (const file of ["scripts/try.py", "design/look.py"]) { mkdirSync(join(root, file, ".."), { recursive: true }); cpSync(file, join(root, file)); }
/** The answer of one call. With `wait` 0 it never waits for the end of the command. */
const ask = (wait, ...args) => askAfter(0, wait, ...args);
/** The same, where a call less than `gap` seconds after the last one is in the same turn of the agent. */
const askAfter = (gap, wait, ...args) => spawnSync("python3", ["scripts/try.py", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, TRY_WAIT: String(wait), TRY_GAP: String(gap) } });

test("a call gives the result of a command that ends, with the faults of its log and its exit code", () => {
  const good = ask(60, "good", "--", "sh", "-c", "echo noise; echo 'test result: ok. 3 passed'");
  assert.equal(good.status, 0);
  assert.match(good.stdout, /^good: exit 0 after \d+ s, harness\/out\/try\/good\.log\ntest result: ok\. 3 passed\n$/);
  const bad = ask(60, "bad", "--", "sh", "-c", "echo noise; echo 'error: no such light'; exit 3");
  assert.equal(bad.status, 3);
  assert.match(bad.stdout, /^bad: exit 3 [^\n]*\nerror: no such light\n$/);
  assert.match(ask(60, "words", "--", "sh", "-c", "echo only words; exit 1").stdout, /\nonly words\n$/, "with no fault in the log, its last lines");
});

test("a command that needs longer goes on, a later call gives its result, and a call can wait for more than one", () => {
  const gate = join(root, "gate");
  const slow = ask(0, "slow", "--", "sh", "-c", `echo begins; until [ -e ${gate} ]; do sleep 0.05; done; echo 'test result: ok. 1 passed'`);
  assert.equal(slow.status, 0);
  assert.match(slow.stdout, /^slow: still runs [^\n]*\. Ask again: scripts\/try\.py slow\n$/);
  assert.match(askAfter(600, 0, "slow").stdout, /^slow: still runs [^\n]*\. This turn has no wait left\. End it, and ask in the next one: scripts\/try\.py slow\n$/, "a second call in the same turn does not wait again");
  writeFileSync(gate, "");
  assert.match(ask(60, "slow", "good").stdout, /^slow: exit 0 [^\n]*\ntest result: ok\. 1 passed\ngood: exit 0 [^\n]*\ntest result: ok\. 3 passed\n$/);
});

test("stop ends a command with all that it started, and an unknown name says so", () => {
  const mark = join(root, "mark");
  ask(0, "long", "--", "sh", "-c", `(sleep 600; touch ${mark}) & wait`);
  assert.match(ask(0, "--stop", "long").stdout, /^long: stopped\n$/);
  assert.match(ask(60, "long").stdout, /^long: exit -?\d+ /);
  assert.equal(existsSync(mark), false);
  const none = ask(0, "nothing");
  assert.equal(none.status, 2);
  assert.match(none.stdout, /^nothing: no such run\n$/);
});
