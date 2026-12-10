// The real shell and engine processes: the engine outlives the window (#107).
// Its own free port, so it never meets the engine of `npm run dev`, the other tests or another run.
import { expect as base, test } from "@playwright/test";
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { copyFileSync, mkdtempSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { API_VERSION, type Command, type Library, type OutputKind } from "../ui/src/engine-api.ts";
import { cargoBuild } from "../scripts/cargo-build.mjs";
import * as api from "./api";
import { GARAGE } from "./engine";
import { NOWHERE, SHELL_ENGINE, UI } from "./ports";

const ADDRESS = SHELL_ENGINE;
/** Where cargo put the shell and the engine: filled before the tests. */
let programs: Record<string, string> = {};

/** How long one test may wait for its events, all waits together: far past any run on a busy machine (docs/history/process/plans/469.md). No wait has a limit of its own. */
const HANG_MS = 600_000;
/** How long `afterEach` may take to stop what the test left. */
const TEARDOWN_MS = 120_000;
// #334: a hang ends at the named deadline, before the test's limit. The limit has room for `afterEach` too: once to end the programs
// (on the runner's display with their pictures), once to stop the engine.
test.describe.configure({ timeout: HANG_MS + 2 * TEARDOWN_MS + 60_000 });
/** A locator expect ends on its event; a text that never comes ends at the test's limit, which names the locator. */
const expect = base.configure({ timeout: HANG_MS });

/** When the running test, or its `afterEach`, hangs, and how the failure says so. */
let deadline = { at: 0, hang: "a hang" };

/** Rejects with a named hang at the deadline; `stop` ends it. Every wait races it, so none outlives the deadline. */
function hangAt(what: string, last: () => string) {
  let stop = () => {};
  const hang = new Promise<never>((_, failed) => {
    const left = Math.max(0, deadline.at - Date.now()); // guard
    const timer = setTimeout(() => failed(new Error(`${deadline.hang}: ${what}; last: ${last()}`)), left);
    stop = () => clearTimeout(timer);
  });
  return { hang, stop };
}

/** `answer`, or a named hang at the deadline. */
async function inTime<T>(what: string, answer: Promise<T>): Promise<T> {
  const { hang, stop } = hangAt(what, () => "no answer");
  try {
    return await Promise.race([answer, hang]);
  } finally {
    stop();
  }
}

/** Asks `probe` until its value is `ready`, and gives that value: the caller's expect compares it once. A probe that throws is
 * asked again. With `engine`, a wait for an engine the test has seen: it fails at once when the engine process ended. */
async function until<T>(what: string, probe: () => T | Promise<T>, ready: (value: T) => boolean, { engine = false } = {}): Promise<T> {
  let last = "nothing yet";
  const { hang, stop } = hangAt(what, () => last);
  try {
    for (;;) {
      const asked = Promise.resolve().then(probe).then((value) => ({ value }), (error: Error) => ({ error }));
      const answer = await Promise.race([asked, hang]);
      if ("value" in answer && ready(answer.value)) return answer.value;
      last = "value" in answer ? JSON.stringify(answer.value) : `an error: ${answer.error.message}`;
      let over = false;
      if (engine) {
        try {
          over = gone();
        } catch (error) {
          last += `; ${(error as Error).message}`; // not known: the next poll asks again
        }
      }
      if (over) throw new Error(`the engine ended: ${what}; last: ${last}`);
      await Promise.race([new Promise((later) => setTimeout(later, 200)), hang]); // poll
    }
  } finally {
    stop();
  }
}

/** The text of a shell, once it holds `line`. */
const said = (shell: Shell, line: string, engine = false) =>
  until(`the shell says "${line}"`, shell.said, (text) => text.includes(line), { engine });

/** The engine API, each answer raced against the deadline: a frozen engine is named. */
const request = (address: string, message: Parameters<typeof api.request>[1]) => inTime(`the engine's answer to ${JSON.stringify(message)}`, api.request(address, message));
const send = (address: string, command: Command) => inTime(`the engine's answer to ${JSON.stringify(command)}`, api.send(address, command));
const query = (address: string) => inTime("the engine's answer to a Query", api.query(address));

interface Shell {
  process: ChildProcess;
  said: () => string;
}

/** Every program a test started. A test that times out never reaches its `finally`, and its worker ends without them: `afterEach` stops them, so none meets the next test (#317). */
const started = new Set<ChildProcess>();

/** The Linux runner uses an Xvfb display, which no person looks at. There a shell shows the page of the run. */
const RUNNER_DISPLAY = process.platform === "linux" && Boolean(process.env.CI);

/** Every data folder a test made: `afterEach` removes them once no engine writes there. */
const folders = new Set<string>();

/** A fresh data folder of the app with a copy of the garage rig (Q58): the shell keeps its show there, never in the person's app data. */
const dataFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), "bossylights-data-"));
  copyFileSync(GARAGE, join(folder, "Show.bossylights"));
  folders.add(folder);
  return folder;
};

/** Starts the shell as the tests do: its window hidden, the app never in front (#316), a fresh data folder unless `env` names one. `{ BOSSYLIGHTS_HIDDEN_WINDOW: undefined }` starts it as a person does.
 * On the runner's display the window is visible unless `env` hides it, and shows the page of the run unless `env` names one.
 * `detached` starts it in a process group of its own, as a terminal does. */
function startShell(address = ADDRESS, env: Record<string, string | undefined> = {}, detached = false): Shell {
  const window = RUNNER_DISPLAY ? { BOSSYLIGHTS_UI: UI } : { BOSSYLIGHTS_HIDDEN_WINDOW: "1" };
  const all = { ...process.env, BOSSYLIGHTS_ENGINE: address, ...window, BOSSYLIGHTS_DATA_DIR: env.BOSSYLIGHTS_DATA_DIR ?? dataFolder(), ...env };
  const child = spawn(programs.bossylights, [], { env: all, detached });
  started.add(child);
  let text = "";
  child.stdout?.on("data", (chunk: Buffer) => (text += chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => (text += chunk.toString()));
  child.on("error", (error) => (text += `the shell did not start: ${error.message}\n`)); // a failed test, not a crashed worker
  return { process: child, said: () => text };
}

/** Ends a program that still runs. */
async function kill(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((done) => child.once("exit", done));
  child.kill("SIGKILL");
  await exited;
}

/** No engine process for this address is left. The engine answers no more before it ends, and keeps the port's lock until it has: a new engine started too early is refused. */
const gone = () => {
  const pgrep = spawnSync("pgrep", ["-f", `bossylights-engine --listen ${ADDRESS}`], { stdio: "ignore" });
  if (pgrep.status === 0) return false;
  if (pgrep.status === 1) return true; // pgrep exits 1 when it finds none
  throw new Error(`pgrep could not look for the engine: ${pgrep.error?.message ?? `it ended with ${pgrep.signal ?? pgrep.status}`}`);
};

const health = () =>
  inTime(
    "health",
    fetch(`http://${ADDRESS}/health`).then(
      (response) => response.status,
      () => "nobody",
    ),
  );

/** The library once the engine is past `Reading`: a slow read is no failure (#468). A query that has no answer while the
 * process is still there: the engine is still starting. */
const libraryRead = (): Promise<Library> =>
  until("the engine reads the shelf", () => api.query(ADDRESS).then((picture) => picture.library), (library) => library !== "Reading", {
    engine: true,
  });

test.beforeAll(() => {
  test.setTimeout(600_000); // the first run compiles the shell
  programs = cargoBuild(["-q", "-p", "shell", "-p", "engine-server"]);
});

test.beforeEach(() => {
  deadline = { at: Date.now() + HANG_MS, hang: "a hang" };
});

// However the test ended, also at its deadline: no window, no engine on the test port and no data folder are left.
test.afterEach(async () => {
  deadline = { at: Date.now() + TEARDOWN_MS, hang: "a hang in teardown" };
  for (const child of started) await kill(child);
  started.clear();
  deadline = { at: Date.now() + TEARDOWN_MS, hang: "a hang in teardown" };
  if ((await health()) === 200) expect(await request(ADDRESS, "Stop")).toBe("Stopping");
  await until("the engine stops listening", health, (status) => status === "nobody");
  await until("the engine process ends", gone, (ended) => ended);
  for (const folder of folders) await rm(folder, { recursive: true, force: true });
  folders.clear();
});

test("save trouble and recovery follow the running show in both windows", { tag: "@f-project" }, async ({ page, context }) => {
  const folder = await mkdtemp(join(tmpdir(), "bossylights-save-"));
  const broken = join(folder, "Broken.bossylights");
  // `looks` is missing when the reader meets `}`, at column 2.
  const protectedBytes = "{}";
  await writeFile(broken, protectedBytes);
  const original = join(folder, "First.bossylights");
  const copy = join(folder, "Second.bossylights");
  const udp = createSocket("udp4");
  let levels: number[] = [];
  udp.on("message", (packet) => { levels = [...packet.subarray(10, 13)]; }); // RGB strip after the DDP header.
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const engine = spawn(programs["bossylights-engine"], ["--listen", ADDRESS, "--show", broken]);
  started.add(engine);
  try {
    await until("the show engine listens", health, (status) => status === 200);
    const other = await context.newPage();
    const url = `/?engine=ws://${ADDRESS}/api`;
    await Promise.all([page.goto(url), other.goto(url)]);
    const show = page.getByRole("region", { name: "Show file" });
    const observer = other.getByRole("region", { name: "Show file" });
    const saveAs = show.getByRole("button", { name: "Save as…" });
    const path = show.getByRole("textbox", { name: "New file on the engine" });
    const saveHere = show.getByRole("button", { name: "Save here" });
    const leftAlone = "The show file has an error at line 1, column 2. Changes are unsaved.";
    await expect(show.getByRole("status")).toHaveText(leftAlone);
    await expect(show.getByRole("button", { name: "Retry save" })).toHaveCount(0);

    const patch = (name: string, address: number) => send(ADDRESS, { PatchStrip: {
      name, pixels: 1, color: "Rgb", at: { universe: 1, address },
    } });
    const output: OutputKind = { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } };
    expect(await send(ADDRESS, { SetOutput: { output: 1, kind: output, universes: { first: 1, count: 1 }, rate: "30" } })).toBe("Accepted");
    const drive = async (value: number) => {
      expect(await send(ADDRESS, { SetChannel: { channel: { universe: 1, address: 1 }, value } })).toBe("Accepted");
      await until(`a DDP packet with ${value}`, () => levels, (rgb) => rgb[0] === value, { engine: true });
      expect(levels).toEqual([value, 0, 0]);
    };
    // A refusal keeps both the form and the running show. Escape returns to the same warning.
    await saveAs.click();
    await path.fill(broken);
    await saveHere.click();
    await expect(show.getByRole("alert")).toHaveText("A file already exists there. Choose a new name.");
    await expect(path).toHaveValue(broken);
    await expect(observer.getByRole("status")).toHaveText(leftAlone);
    expect(await readFile(broken, "utf8")).toBe(protectedBytes);
    await drive(39);
    await path.press("Escape");
    await expect(path).toHaveCount(0);
    await expect(show.getByRole("alert")).toHaveCount(0);
    await expect(show.getByRole("status")).toHaveText(leftAlone);
    await saveAs.click();
    await expect(path).toHaveValue("");
    await path.fill(original);
    await saveHere.click();
    await expect(observer.getByRole("status")).toHaveText("Autosave on");

    await mkdir(`${original}.saving`);
    expect(await patch("First strip", 1)).toEqual({ Patched: { fixture: 1 } });
    await expect(show).toContainText("Changes are unsaved");
    await expect(observer).toContainText("Changes are unsaved");
    await drive(71);

    await rmdir(`${original}.saving`);
    await show.getByRole("button", { name: "Retry save" }).click();
    await expect(observer).toContainText("Autosave on");
    expect(await readFile(original, "utf8")).toContain("First strip");

    await mkdir(`${original}.saving`);
    expect(await patch("Second strip", 4)).toEqual({ Patched: { fixture: 2 } });
    await expect(show).toContainText("Changes are unsaved");
    await saveAs.click();
    await path.fill(copy);
    await saveHere.click();
    await expect(observer).toContainText("Autosave on");
    expect(await readFile(copy, "utf8")).toContain("Second strip");
    expect(await patch("Third strip", 7)).toEqual({ Patched: { fixture: 3 } });
    await until("the copy keeps the third strip", () => readFile(copy, "utf8"), (text) => text.includes("Third strip"), { engine: true });
    expect(await readFile(original, "utf8")).not.toContain("Second strip");
    await drive(92);

    // An open form cannot submit a path from a previous connection.
    await saveAs.click();
    await path.fill(copy);
    await kill(engine);
    for (const window of [show, observer]) {
      await expect(window.getByRole("status")).toHaveText("Save status unknown");
      await expect(window.getByRole("button")).toHaveCount(0);
      await expect(window.getByRole("textbox")).toHaveCount(0);
    }
    expect(await readFile(broken, "utf8")).toBe(protectedBytes);
  } finally {
    await kill(engine);
    udp.close();
    await rm(folder, { recursive: true, force: true });
  }
});

// [how the shell ends, what ends it]. The engine has a process group of its own: Ctrl+C in the shell's terminal does not reach it.
const ends = [
  ["kill the shell", kill],
  ["SIGINT to the process group of the shell", (shell: ChildProcess) => {
    process.kill(-shell.pid!, "SIGINT");
    return until("the shell ends", () => shell.exitCode ?? shell.signalCode, (code) => code !== null, { engine: true });
  }],
] as const;
for (const [how, end] of ends) {
  test(`${how}: the engine keeps sending, a new shell adopts it and the frame count goes on`, { tag: "@r-outlive" }, async () => {
    const udp = createSocket("udp4");
    let level = -1;
    udp.on("message", (packet) => (level = packet[10])); // DDP has a ten-byte header.
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    const first = startShell(ADDRESS, {}, true);
    try {
      await said(first, `started the engine on ${ADDRESS}`);
      await said(first, `the window talks to the engine on ${ADDRESS}`);
      await until("the engine listens", health, (status) => status === 200, { engine: true });
      const kind: OutputKind = { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } };
      const command: Command = { SetOutput: { output: 16, kind, universes: { first: 1, count: 1 }, rate: "30" } };
      expect(await send(ADDRESS, command)).toBe("Accepted");
      const before = (await query(ADDRESS)).state.frame;

      await end(first.process);
      // Still sending, with no shell: a value set now reaches the wire.
      expect(await send(ADDRESS, { SetChannel: { channel: { universe: 1, address: 1 }, value: 88 } })).toBe("Accepted");
      await until("a DDP packet with 88", () => level, (value) => value === 88, { engine: true });
      expect(await health()).toBe(200);

      const second = startShell();
      await said(second, `adopted the engine on ${ADDRESS}`, true);
      const state = (await query(ADDRESS)).state;
      expect(state.frame).toBeGreaterThan(before);
      expect(state.outputs[15]?.rate).toBe("30"); // the same engine: it still has the output
    } finally {
      udp.close();
    }
  });
}

test("the app opens a show file with a DDP output: its packets carry the patch with no SetOutput", { tag: "@f-project" }, async () => {
  const udp = createSocket("udp4");
  let first: Buffer | undefined;
  udp.on("message", (packet) => (first ??= packet));
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const data = dataFolder();
  // The garage rig (Q58), with output 1 to this socket (plan #507, row O6). Its Mover rests at 5 at 1/21.
  const show = JSON.parse(await readFile(join(data, "Show.bossylights"), "utf8"));
  show.outputs = [
    { id: 1, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } }, rate: "30", universes: { first: 1, count: 1 } },
  ];
  await writeFile(join(data, "Show.bossylights"), JSON.stringify(show));
  try {
    const shell = startShell(ADDRESS, { BOSSYLIGHTS_DATA_DIR: data });
    await said(shell, `started the engine on ${ADDRESS}`);
    const packet = (await until("a DDP packet", () => first, (bytes) => bytes !== undefined, { engine: true })) as Buffer;
    expect((await query(ADDRESS)).show).toBe("Kept");
    // DDP (3waylabs): version 1 and push, then (byte 2) RGB 8 bits, device 1, offset 0, length 510: the whole RGB
    // pixels of one universe. Data byte 20 is the Mover at rest.
    expect(packet.length).toBe(10 + 510);
    expect(packet[0]).toBe(0x41);
    expect([...packet.subarray(2, 10)]).toEqual([0x0b, 1, 0, 0, 0, 0, 0x01, 0xfe]);
    expect(packet[10 + 20]).toBe(5);
  } finally {
    udp.close();
  }
});

test("the engine the shell starts reads the fixtures shipped with the app, has universe 5 and keeps the show", { tag: "@f-project" }, async () => {
  const udp = createSocket("udp4");
  let bytes: number[] = [];
  // LED Matrix line 4 of the garage rig is at 5/1 to 5/320. The Wash goes to the free address 5/321.
  const at = { universe: 5, address: 321 };
  udp.on("message", (packet) => (bytes = [...packet.subarray(10 + at.address - 1, 10 + at.address + 3)])); // DDP has a ten-byte header.
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const data = dataFolder();
  const kind: OutputKind = { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } };
  const lightUp = async () => {
    expect(await send(ADDRESS, { SetOutput: { output: 16, kind, universes: { first: 5, count: 1 }, rate: "30" } })).toBe(
      "Accepted",
    );
    expect(await send(ADDRESS, { SetChannel: { channel: at, value: 200 } })).toBe("Accepted");
    // Red, green, blue of the fixture, then address 324, which nobody patched.
    await until("a DDP packet with 200", () => bytes, (rgbw) => rgbw[0] === 200, { engine: true });
    expect(bytes).toEqual([200, 0, 0, 0]);
  };
  const patched = async () =>
    (await query(ADDRESS)).patch.filter(({ name }) => name === "Wash").map(({ name, universe, address }) => ({ name, universe, address }));
  try {
    const first = startShell(ADDRESS, { BOSSYLIGHTS_DATA_DIR: data });
    await said(first, `started the engine on ${ADDRESS}`);
    // The shelf: fixtures/qlcplus, 1,782 files read, 5 modes refused (its README).
    expect(await libraryRead()).toEqual({ Read: { read: 1782, failed: 5 } });
    // No show-location yet: the engine keeps Show.bossylights beside it (docs/history/process/plans/398-slice-3.md, row B1).
    expect((await query(ADDRESS)).show).toBe("Kept");
    const patch: Command = { Patch: { name: "Wash", maker: "Generic", model: "Generic RGB", mode: "RGB", at } };
    expect(await send(ADDRESS, patch)).toHaveProperty("Patched");
    await lightUp();
    // The engine finishes its saves when it stops; the shell is gone first, as when the app quits and the engine ends.
    await kill(first.process);
    expect(await request(ADDRESS, "Stop")).toBe("Stopping");
    await until("the stopped engine ends", gone, (ended) => ended);
    expect((await stat(join(data, "Show.bossylights"))).isFile()).toBe(true);
    // The app again, on the same data folder: the patch is back without a Patch.
    const second = startShell(ADDRESS, { BOSSYLIGHTS_DATA_DIR: data });
    await said(second, `started the engine on ${ADDRESS}`);
    const back = await until("the patch from the show file", patched, (patch) => patch.length > 0, { engine: true });
    expect(back).toEqual([{ name: "Wash", universe: 5, address: 321 }]);
    expect((await query(ADDRESS)).show).toBe("Kept");
    bytes = [];
    await lightUp();
  } finally {
    udp.close();
  }
});

// [where the data folder is, below a fresh folder that holds the file "a file", whether the shell makes it, the show]. Table F of docs/history/process/plans/398-slice-4.md: F2, F3.
const dataFolders = [
  ["two levels below a new folder", "new/two deep", true, "Kept"],
  ["below a file", "a file/below", false, "None"],
] as const;
for (const [where, below, made, show] of dataFolders) {
  test(`a data folder ${where}: made ${made}, show ${show}`, { tag: "@f-project" }, async () => {
    const root = dataFolder();
    await writeFile(join(root, "a file"), "");
    const data = join(root, below);
    const shell = startShell(ADDRESS, { BOSSYLIGHTS_DATA_DIR: data });
    await said(shell, `started the engine on ${ADDRESS}`);
    expect((await query(ADDRESS)).show).toBe(show);
    expect(await stat(data).then((found) => found.isDirectory(), () => false)).toBe(made);
  });
}

/** A page for the window that closes the window, as a person does, once `close` is called. The page asks, the answer
 * waits for `close`, and a dropped ask is asked again: a hidden window's timers are slowed, so the page uses none. */
async function closingPage() {
  let closing = false;
  let heard = false;
  const asked: ServerResponse[] = [];
  const server = createServer((ask, answer) => {
    answer.setHeader("access-control-allow-origin", "*");
    if (ask.url !== "/close") return answer.end("<!doctype html><title>Bossylights</title><p>closing page</p>");
    heard = true;
    if (closing) answer.end("yes");
    else asked.push(answer);
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const page = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  return {
    page,
    /** The page has asked: it loaded and its script runs. */
    heard: () => heard,
    script: `const ask = () => fetch("${page}close").then((r) => r.text()).then((said) => {
      if (said === "yes") window.__TAURI_INTERNALS__.invoke("plugin:window|close", { label: "main" });
      else ask();
    }, ask);
    ask();`,
    close: () => {
      closing = true;
      for (const answer of asked.splice(0)) answer.end("yes");
    },
    stop: () => {
      server.closeAllConnections();
      return new Promise((closed) => server.close(closed));
    },
  };
}

// [whose engine, how it is there before the window]. Theory idea 9: a closed window cannot stop the lights.
const engines = [
  ["started by the shell", false],
  ["adopted", true],
] as const;
for (const [whose, before] of engines) {
  test(`close the window: the engine ${whose} keeps sending its DDP bytes`, { tag: "@r-outlive", annotation: { type: "no-picture", description: "the test closes the window" } }, async () => {
    const udp = createSocket("udp4");
    let level = -1;
    udp.on("message", (packet) => (level = packet[10])); // DDP (3waylabs): a 10 byte header, then channel 1 of universe 1.
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    const show = join(dataFolder(), "Show.bossylights");
    if (before) started.add(spawn(programs["bossylights-engine"], ["--listen", ADDRESS, "--universes", "5", "--show", show], { stdio: "ignore", detached: true }));
    if (before) await until("the engine listens", health, (status) => status === 200);
    const window = await closingPage();
    const shell = startShell(ADDRESS, { BOSSYLIGHTS_UI: window.page, BOSSYLIGHTS_WINDOW_SCRIPT: window.script });
    try {
      await said(shell, `${before ? "adopted" : "started"} the engine on ${ADDRESS}`);
      await until("the engine listens", health, (status) => status === 200, { engine: true });
      const kind: OutputKind = { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } };
      const output: Command = { SetOutput: { output: 16, kind, universes: { first: 1, count: 1 }, rate: "30" } };
      expect(await send(ADDRESS, output)).toBe("Accepted");
      expect(await send(ADDRESS, { SetChannel: { channel: { universe: 1, address: 1 }, value: 77 } })).toBe("Accepted");

      window.close();
      await until("the window's page asks whether to close", window.heard, (heard) => heard, { engine: true });
      const exit = await until("the app ends after its last window closed", () => shell.process.exitCode, (code) => code !== null, {
        engine: true,
      });
      expect(exit).toBe(0);
      // The close left the level alone, and a value set now still reaches the wire.
      level = -1;
      await until("a fresh DDP packet with 77", () => level, (value) => value !== -1, { engine: true });
      expect(level).toBe(77);
      expect(await send(ADDRESS, { SetChannel: { channel: { universe: 1, address: 1 }, value: 78 } })).toBe("Accepted");
      await until("a DDP packet with 78", () => level, (value) => value === 78, { engine: true });
      expect(await health()).toBe(200);
    } finally {
      await kill(shell.process);
      await window.stop();
      udp.close();
    }
  });
}

/** What the window's page shows, as the text its layout makes, and whether it is visible and focused: the page posts it
 * here on every change. A hidden window's timers are slowed, so the page uses none. The newest post wins. */
async function windowText() {
  let posts = 0;
  let last = new URLSearchParams({ post: "0" });
  let seen = "";
  const server = createServer((ask, answer) => {
    let text = "";
    ask.on("data", (chunk: Buffer) => (text += chunk.toString()));
    ask.on("end", () => {
      posts++;
      const said = new URL(ask.url ?? "/", to).searchParams;
      if (Number(said.get("post")) > Number(last.get("post"))) [last, seen] = [said, text];
      answer.end();
    });
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const to = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  return {
    /** Runs in the window before its page, and on: posts what the page shows. */
    script: `{
      let post = 0;
      const send = () => {
        const page = new URLSearchParams({
          post: String(++post),
          readyState: document.readyState,
          href: location.href,
          visibility: document.visibilityState,
          focus: String(document.hasFocus()),
        });
        fetch("${to}?" + page, { method: "POST", mode: "no-cors", body: document.body?.innerText ?? "" }).catch(() => {});
      };
      new MutationObserver(send).observe(document, { subtree: true, childList: true, characterData: true });
      for (const change of ["readystatechange", "visibilitychange"]) document.addEventListener(change, send);
      for (const change of ["focus", "blur"]) window.addEventListener(change, send);
      send();
    }`,
    /** The lines the page showed last, in lower case (the status is styled upper case). */
    lines: () => seen.toLowerCase().split("\n"),
    /** How the window showed last: page visibility and focus, as the page said them. */
    showing: () => ({ visibility: last.get("visibility"), focus: last.get("focus") }),
    status: () =>
      `Window posts: ${posts}\nLast readyState: ${last.get("readyState") ?? "(none)"}\nLast href: ${last.get("href") ?? "(none)"}`,
    close: () => new Promise((closed) => server.close(closed)),
  };
}

function windowProcesses(): string {
  const ps = spawnSync("ps", ["-eo", "pid,ppid,stat,etime,args"], { encoding: "utf8" });
  if (ps.status !== 0) return ps.error?.message || ps.stderr?.trim() || `ps exited with ${ps.signal ?? ps.status}`;
  return ps.stdout.split("\n").filter((line) => /WebKit|bwrap|bossylights/.test(line)).join("\n") || "(none)";
}

// The page's text as laid out in the window's web view is read, not its pixels.
test("the window shows the engine on the test port", { tag: "@f-shell" }, async ({ baseURL }) => {
  const window = await windowText();
  const shell = startShell(ADDRESS, { BOSSYLIGHTS_UI: baseURL!, BOSSYLIGHTS_WINDOW_SCRIPT: window.script });
  try {
    await until("the window shows connected", window.lines, (lines) => lines.includes("connected"));
    expect(window.lines()).toContain(`engine on ${ADDRESS}`);
  } catch (cause) {
    throw new Error(
      `Shell output:\n${shell.said() || "(none)"}\nLast window lines: ${JSON.stringify(window.lines())}\n` +
        `${window.status()}\nProcesses (pid, ppid, stat, etime, args):\n${windowProcesses()}`,
      { cause },
    );
  } finally {
    await kill(shell.process);
    await window.close();
  }
});

// [which engine, the address of the second shell from the port of the first and another port, whether it opens a window].
// Every address of this machine is one engine for the window lock: an engine on 0.0.0.0 answers on 127.0.0.1 too.
const seconds = [
  ["the same engine", (port: string) => `127.0.0.1:${port}`, false],
  ["the same engine on 0.0.0.0", (port: string) => `0.0.0.0:${port}`, false],
  ["another engine", (_port: string, other: string) => `127.0.0.1:${other}`, true],
] as const;
for (const [engine, address, opens] of seconds) {
  test(`a second shell for ${engine} opens ${opens ? "a" : "no"} window and stops nothing`, { tag: "@f-shell" }, async () => {
    const first = startShell();
    await said(first, "the window talks to");
    await until("the engine the first shell started listens", health, (status) => status === 200);
    // Something that is not Bossylights holds the other port: the second shell starts no engine there.
    const other = createServer((_, answer) => answer.writeHead(404).end());
    await new Promise<void>((listening) => other.listen(0, "127.0.0.1", listening));
    const to = address(ADDRESS.split(":")[1], String((other.address() as AddressInfo).port));
    const second = startShell(to);
    try {
      if (opens) await said(second, `the window talks to the engine on ${to}`, true);
      else {
        await said(second, `a window for the engine on ${to} is already open`, true);
        const exit = await until("the second shell ends", () => second.process.exitCode, (code) => code !== null, { engine: true });
        expect(exit).toBe(0);
        expect(second.said()).not.toContain("the window talks to");
      }
      expect(await health()).toBe(200);
    } finally {
      await kill(second.process);
      other.closeAllConnections();
      await new Promise((closed) => other.close(closed));
    }
  });
}

// [what holds the engine's port, how it answers GET /version, what the shell says]. Rows E1, E2, E3 of docs/history/process/plans/398.md.
const holders = [
  ["another engine version", (answer: ServerResponse) => answer.end("0"), "speaks api 0"],
  ["something that is not Bossylights", (answer: ServerResponse) => answer.writeHead(404).end(), "speaks api unknown (HTTP/1.1 404 Not Found)"],
  ["an engine with an empty version", (answer: ServerResponse) => answer.end(""), "speaks api , this app"],
  ["something with no answer", (answer: ServerResponse) => answer.socket?.destroy(), "speaks api unknown, this app"],
  ["something that fails with this version", (answer: ServerResponse) => answer.writeHead(500, "Oops").end(String(API_VERSION)), "speaks api unknown (HTTP/1.1 500 Oops)"],
] as const;
for (const [holder, answers, says] of holders) {
  test(`${holder} on the port: the shell says so and starts its engine once the port is free`, { tag: "@f-shell" }, async () => {
    const udp = createSocket("udp4");
    let first = -1;
    udp.on("message", (packet) => (first = packet[10])); // DDP has a ten-byte header.
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    const [host, port] = ADDRESS.split(":");
    const other = createServer((ask, answer) => (ask.url === "/version" ? answers(answer) : answer.writeHead(404).end()));
    await new Promise<void>((listening) => other.listen(Number(port), host, listening));
    const shell = startShell();
    try {
      await said(shell, `the engine on ${ADDRESS} ${says}`);
      expect(shell.said()).toContain("starting one once it is gone");
      expect(shell.said()).not.toContain("started the engine");

      other.closeAllConnections();
      await new Promise((closed) => other.close(closed));
      await said(shell, `started the engine on ${ADDRESS}`);
      await until("the engine listens", health, (status) => status === 200);
      const kind: OutputKind = { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } };
      expect(await send(ADDRESS, { SetOutput: { output: 16, kind, universes: { first: 1, count: 1 }, rate: "30" } })).toBe(
        "Accepted",
      );
      expect(await send(ADDRESS, { SetChannel: { channel: { universe: 1, address: 1 }, value: 77 } })).toBe("Accepted");
      await until("a DDP packet with 77", () => first, (value) => value === 77, { engine: true });
    } finally {
      await kill(shell.process);
      other.closeAllConnections();
      if (other.listening) await new Promise((closed) => other.close(closed));
      udp.close();
    }
  });
}

test("an engine of this version that ends its answer with a new line: the shell adopts it and starts no engine", { tag: "@f-shell" }, async () => {
  const [host, port] = ADDRESS.split(":");
  const same = createServer((ask, answer) => (ask.url === "/version" ? answer.end(`${API_VERSION}\n`) : answer.writeHead(404).end()));
  await new Promise<void>((listening) => same.listen(Number(port), host, listening));
  const shell = startShell();
  try {
    await said(shell, `adopted the engine on ${ADDRESS}`);
    expect(gone()).toBe(true);
    expect(shell.said()).not.toContain("started the engine");
  } finally {
    await kill(shell.process);
    same.closeAllConnections();
    await new Promise((closed) => same.close(closed));
  }
});

test("an engine of its own that ends at start: the shell does not say the window talks to it", { tag: "@f-shell" }, async () => {
  // An address of no machine here (TEST-NET-1): nothing answers on it, and the engine cannot listen on it.
  const nowhere = NOWHERE;
  const shell = startShell(nowhere);
  await said(shell, `the window has no engine on ${nowhere}`);
  expect(shell.said()).not.toContain("the window talks to");
});

/** How macOS shows the app of `pid`: its activation policy ("0" regular, with a Dock icon; "1" accessory, without), whether it is the frontmost app, and how many of its windows are on screen. */
function macApp(pid: number) {
  const script = `ObjC.import("AppKit"); ObjC.import("CoreGraphics");
  function run(argv) {
    const pid = Number(argv[0]);
    const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
    const windows = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)));
    return JSON.stringify({
      policy: String(app.activationPolicy),
      frontmost: $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier === pid,
      onScreen: windows.filter((w) => w.kCGWindowOwnerPID === pid).length,
    });
  }`;
  return JSON.parse(execFileSync("osascript", ["-l", "JavaScript", "-e", script, String(pid)], { encoding: "utf8" })) as {
    policy: string;
    frontmost: boolean;
    onScreen: number;
  };
}

// [who starts the window, the hook, what the page says, what macOS says]. #316: the tests' windows stay out of the owner's way.
const starts = [
  ["the tests start", "1", { visibility: "hidden", focus: "false" }, { policy: "1", frontmost: false, onScreen: 0 }],
  ["a person starts", undefined, { visibility: "visible", focus: "true" }, { policy: "0", frontmost: true, onScreen: 1 }],
] as const;
for (const [who, hook, page, mac] of starts) {
  test(`a window ${who}: ${page.visibility}, focus ${page.focus}`, { tag: "@f-shell" }, async ({ baseURL }) => {
    // A person's start takes the focus: on the owner's Mac that is what #316 removes, so it runs in CI only.
    test.skip(hook === undefined && !process.env.CI, "it would take the focus from the person at this computer");
    const window = await windowText();
    // No engine: what the window shows is all this test reads.
    const shell = startShell(NOWHERE, { BOSSYLIGHTS_UI: baseURL!, BOSSYLIGHTS_WINDOW_SCRIPT: window.script, BOSSYLIGHTS_HIDDEN_WINDOW: hook });
    try {
      // Linux CI runs on a display with no window manager: no window there gets the focus.
      const seen = hook === undefined && process.platform === "linux" ? { visibility: page.visibility } : page;
      const showing = await until("the window shows as asked", window.showing, (shown) => Object.entries(seen).every(([key, value]) => shown[key as keyof typeof shown] === value));
      expect(showing).toMatchObject(seen);
      if (process.platform === "darwin") expect(macApp(shell.process.pid!)).toEqual(mac);
    } catch (cause) {
      throw new Error(`Shell output:\n${shell.said() || "(none)"}\n${window.status()}`, { cause });
    } finally {
      await kill(shell.process);
      await window.close();
    }
  });
}
