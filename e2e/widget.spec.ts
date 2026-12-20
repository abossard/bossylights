import { expect, test } from "./engine";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { plugWidget } from "./widget";

const SERIAL = "EN000001";

/** The running processes of the fake adapter that is plugged at `link`: its arguments name the link. A process that exits (state Z or E) is already gone. */
async function adapterProcesses(link: string): Promise<number[]> {
  const { stdout } = await promisify(execFile)("ps", ["-axww", "-o", "stat=,pid=,command="]);
  const lines = stdout.split("\n").map((line) => line.match(/^\s*(\S+)\s+(\d+)\s+(.*)$/));
  return lines.flatMap((found) => (found && !/^[ZE]/.test(found[1]) && found[3].includes(link) ? [Number(found[2])] : []));
}

// ADAPTER-STOP (owner answer of 2026-12-20): each fake DMX USB Pro adapter of a test stops when its test ends, also when the test does not unplug it or fails.
// A test plugs an adapter. While the test runs, the adapter runs. After the test, no process of that adapter runs.
const ENDS: Array<{ name: string; fails: boolean }> = [
  { name: "a test that does not unplug it", fails: false },
  { name: "a test that fails with it plugged", fails: true },
];

test.describe("a fake DMX USB Pro adapter stops when its test ends", () => {
  // The last test runs after the tests before it: their fixtures have stopped.
  test.describe.configure({ mode: "serial" });
  const links: string[] = [];
  test.beforeAll(() => {
    links.length = 0;
  });

  for (const { name, fails } of ENDS) {
    test(`plug an adapter in ${name}`, async ({ adapters }) => {
      test.fail(fails, "the test fails on purpose, with the adapter plugged");
      const link = join(adapters, SERIAL);
      await plugWidget(adapters, SERIAL);
      links.push(link);
      expect(await adapterProcesses(link), "the adapter runs while its test runs").toHaveLength(1);
      expect(fails, "the test fails with the adapter plugged").toBe(false);
    });
  }

  test("after these tests, no process of their adapters runs", async () => {
    expect(links).toHaveLength(ENDS.length);
    for (const link of links) expect(await adapterProcesses(link), `the adapter at ${link}`).toEqual([]);
  });
});

// The process of a test can end with no teardown: a crash, the time limit of the whole run, Ctrl+C. The adapter then ends by itself.
// A process of the same kind as the test plugs an adapter, and the test ends that process with a kill. The adapter has the standard error of that process,
// so the standard error closes when the adapter has ended.
const PLUG = `
import { registerHooks } from "node:module";
registerHooks({ resolve: (name, context, next) => { try { return next(name, context); } catch { return next(name + ".ts", context); } } });
const { plugWidget } = await import(process.env.WIDGET);
await plugWidget(process.env.ADAPTERS, process.env.SERIAL);
console.log("plugged");
`;

test("a fake DMX USB Pro adapter stops when the process that plugged it ends with no teardown", async ({ adapters }) => {
  const link = join(adapters, SERIAL);
  const plugger = spawn(process.execPath, ["--input-type=module", "-e", PLUG], {
    env: { ...process.env, WIDGET: pathToFileURL(resolve("e2e/widget.ts")).href, ADAPTERS: adapters, SERIAL },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let errors = "";
  plugger.stderr.on("data", (chunk) => (errors += chunk));
  const closed = once(plugger.stderr, "close");
  try {
    const first = await Promise.race([once(plugger.stdout, "data").then(([chunk]) => String(chunk).trim()), once(plugger, "exit").then(() => "ended")]);
    expect(first, errors).toBe("plugged");
    expect(await adapterProcesses(link), "the adapter runs while its process runs").toHaveLength(1);

    // A widget that does not end keeps the standard error open: this wait then times out.
    plugger.kill("SIGKILL");
    await closed;
    expect(await adapterProcesses(link), "the adapter ends with its process").toEqual([]);
  } finally {
    plugger.kill("SIGKILL");
    for (const pid of await adapterProcesses(link)) process.kill(pid);
  }
});
