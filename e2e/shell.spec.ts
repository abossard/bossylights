// The real shell and engine processes: the engine outlives the window (#107).
// Its own free port, so it never meets the engine of `npm run dev`, the other tests or another run.
import { expect, test } from "@playwright/test";
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { mkdtempSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Command, Library, OutputKind } from "../ui/src/engine-api.ts";
import { cargoBuild } from "../scripts/cargo-build.mjs";
import { query, request, send } from "./api";
import { NOWHERE, SHELL_ENGINE } from "./ports";

const ADDRESS = SHELL_ENGINE;
/** Where cargo put the shell and the engine: filled before the tests. */
let programs: Record<string, string> = {};
/** How long one wait may take. */
const WAIT_MS = 30_000;
/** The waits the running test, or its `afterEach`, has started, added up. */
let waited = 0;

/** One wait: its own limit, and what it waits for when `message` is given. It counts towards its test's limit (#334). */
function wait(message?: string) {
  waited += WAIT_MS;
  return { timeout: WAIT_MS, message };
}

interface Shell {
  process: ChildProcess;
  said: () => string;
}

/** Every program a test started. A test that times out never reaches its `finally`, and its worker ends without them: `afterEach` stops them, so none meets the next test (#317). */
const started = new Set<ChildProcess>();

/** Every data folder a test made: `afterEach` removes them once no engine writes there. */
const folders = new Set<string>();

/** A fresh data folder of the app: the shell keeps its show there, never in the person's app data. */
const dataFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), "bossylights-data-"));
  folders.add(folder);
  return folder;
};

/** Starts the shell as the tests do: its window hidden, the app never in front (#316), a fresh data folder unless `env` names one. `{ BOSSYLIGHTS_HIDDEN_WINDOW: undefined }` starts it as a person does. */
function startShell(address = ADDRESS, env: Record<string, string | undefined> = {}): Shell {
  const child = spawn(programs.bossylights, [], {
    env: { ...process.env, BOSSYLIGHTS_ENGINE: address, BOSSYLIGHTS_HIDDEN_WINDOW: "1", BOSSYLIGHTS_DATA_DIR: env.BOSSYLIGHTS_DATA_DIR ?? dataFolder(), ...env },
  });
  started.add(child);
  let text = "";
  child.stdout?.on("data", (chunk: Buffer) => (text += chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => (text += chunk.toString()));
  child.on("error", (error) => (text += `the shell did not start: ${error.message}\n`)); // a failed test, not a crashed worker
  return { process: child, said: () => text };
}

async function kill(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((done) => child.once("exit", done));
  child.kill("SIGKILL");
  await exited;
}

/** No engine process for this address is left. The engine answers no more before it ends, and keeps the port's lock until it has: a new engine started too early is refused. */
const gone = () => {
  try {
    execFileSync("pgrep", ["-f", `bossylights-engine --listen ${ADDRESS}`], { stdio: "ignore" });
    return false;
  } catch {
    return true; // pgrep exits 1 when it finds none
  }
};

const health = () =>
  fetch(`http://${ADDRESS}/health`).then(
    (response) => response.status,
    () => "nobody",
  );

/** How long the engine may read the shelf before the test calls it a hang: far past any read on a busy machine (37 s seen at load 240, #468). */
const HANG_MS = 600_000;

/** The library once the engine is past `Reading`. No cap of its own: a slow read is no failure (#468). It fails at once when
 * the engine process is gone, and names a hang after `HANG_MS`, also when a query never comes back. */
async function libraryRead(): Promise<Library> {
  waited += HANG_MS;
  let last = "nothing";
  let hung = (_: Error) => {};
  const hang = new Promise<never>((_, failed) => (hung = failed));
  const guard = setTimeout(() => hung(new Error(`the engine never finished reading the shelf: a hang; Query said library ${last}`)), HANG_MS);
  try {
    for (;;) {
      const library = await Promise.race([query(ADDRESS).then((picture) => picture.library, () => undefined), hang]);
      // No answer from a process that is still there: it is still starting.
      if (library === undefined && gone()) throw new Error("the engine ended while reading the shelf");
      if (library !== undefined && library !== "Reading") return library;
      if (library !== undefined) last = JSON.stringify(library);
      await Promise.race([new Promise((later) => setTimeout(later, 200)), hang]);
    }
  } finally {
    clearTimeout(guard);
  }
}

test.beforeAll(() => {
  test.setTimeout(600_000); // the first run compiles the shell
  programs = cargoBuild(["-q", "-p", "shell", "-p", "engine-server"]);
});

test.beforeEach(() => {
  waited = 0;
});

// However the test ended: no window, no engine on the test port and no data folder are left.
// #334: a slow start ends at a named wait, never at the test's own limit. So the test's waits added up, and those of
// `afterEach`, fit in the test's limit (`afterEach` runs in a slot of its own, at least as long).
test.afterEach(async () => {
  const inTest = waited;
  waited = 0;
  for (const child of started) await kill(child);
  started.clear();
  if ((await health()) === 200) expect(await request(ADDRESS, "Stop")).toBe("Stopping");
  await expect.poll(health, wait()).toBe("nobody");
  await expect.poll(gone, wait()).toBe(true);
  for (const folder of folders) await rm(folder, { recursive: true, force: true });
  folders.clear();
  const limit = test.info().timeout;
  expect(inTest, "the test's waits added up fit in its own limit").toBeLessThanOrEqual(limit);
  expect(waited, "afterEach's waits added up fit in the test's limit").toBeLessThanOrEqual(limit);
});

test("save trouble and recovery follow the running show in both windows", async ({ page, context }) => {
  test.setTimeout(90_000); // Includes both process-cleanup waits in afterEach.
  const folder = await mkdtemp(join(tmpdir(), "bossylights-save-"));
  const newer = join(folder, "Newer.bossylights");
  const protectedBytes = '{"version":999}';
  await writeFile(newer, protectedBytes);
  const original = join(folder, "First.bossylights");
  const copy = join(folder, "Second.bossylights");
  const udp = createSocket("udp4");
  let levels: number[] = [];
  udp.on("message", (packet) => { levels = [...packet.subarray(10, 13)]; }); // RGB strip after the DDP header.
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const engine = spawn(programs["bossylights-engine"], ["--listen", ADDRESS, "--show", newer]);
  started.add(engine);
  try {
    await expect.poll(health, wait("the show engine listens")).toBe(200);
    const other = await context.newPage();
    const url = `/?engine=ws://${ADDRESS}/api`;
    await Promise.all([page.goto(url), other.goto(url)]);
    const show = page.getByRole("region", { name: "Show file" });
    const observer = other.getByRole("region", { name: "Show file" });
    const saveAs = show.getByRole("button", { name: "Save as…" });
    const path = show.getByRole("textbox", { name: "New file on the engine" });
    const saveHere = show.getByRole("button", { name: "Save here" });
    const leftAlone = "This show uses a newer file format (version 999). Changes are unsaved.";
    await expect(show.getByRole("status")).toHaveText(leftAlone);
    await expect(show.getByRole("button", { name: "Retry save" })).toHaveCount(0);

    const patch = (name: string, address: number) => send(ADDRESS, { PatchStrip: {
      name, pixels: 1, color: "Rgb", at: { universe: 1, address },
    } });
    const output: OutputKind = { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } };
    expect(await send(ADDRESS, { SetOutput: { output: 1, kind: output, universes: { first: 1, count: 1 }, rate: "30" } })).toBe("Accepted");
    const drive = async (value: number) => {
      expect(await send(ADDRESS, { SetChannel: { channel: { universe: 1, address: 1 }, value } })).toBe("Accepted");
      await expect.poll(() => levels).toEqual([value, 0, 0]);
    };
    // A refusal keeps both the form and the running show. Escape returns to the same warning.
    await saveAs.click();
    await path.fill(newer);
    await saveHere.click();
    await expect(show.getByRole("alert")).toHaveText("A file already exists there. Choose a new name.");
    await expect(path).toHaveValue(newer);
    await expect(observer.getByRole("status")).toHaveText(leftAlone);
    expect(await readFile(newer, "utf8")).toBe(protectedBytes);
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
    await expect.poll(() => readFile(copy, "utf8")).toContain("Third strip");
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
    expect(await readFile(newer, "utf8")).toBe(protectedBytes);
  } finally {
    await kill(engine);
    udp.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("kill the shell: the engine keeps sending, a new shell adopts it and the frame count goes on", async () => {
  test.setTimeout(150_000);
  const udp = createSocket("udp4");
  let level = -1;
  udp.on("message", (packet) => (level = packet[10])); // DDP has a ten-byte header.
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const first = startShell();
  try {
    await expect.poll(first.said, wait()).toContain(`started the engine on ${ADDRESS}`);
    await expect.poll(first.said, wait()).toContain(`the window talks to the engine on ${ADDRESS}`);
    await expect.poll(health, wait()).toBe(200);
    const kind: OutputKind = { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } };
    const command: Command = { SetOutput: { output: 16, kind, universes: { first: 1, count: 1 }, rate: "30" } };
    expect(await send(ADDRESS, command)).toBe("Accepted");
    const before = (await query(ADDRESS)).state.frame;

    await kill(first.process);
    // Still sending, with no shell: a value set now reaches the wire.
    expect(await send(ADDRESS, { SetChannel: { channel: { universe: 1, address: 1 }, value: 88 } })).toBe("Accepted");
    await expect.poll(() => level, wait()).toBe(88);
    expect(await health()).toBe(200);

    const second = startShell();
    await expect.poll(second.said, wait()).toContain(`adopted the engine on ${ADDRESS}`);
    const state = (await query(ADDRESS)).state;
    expect(state.frame).toBeGreaterThan(before);
    expect(state.outputs[15]?.rate).toBe("30"); // the same engine: it still has the output
  } finally {
    udp.close();
  }
});

test("the engine the shell starts reads the fixtures shipped with the app, has universe 5 and keeps the show", async () => {
  test.setTimeout(HANG_MS + 240_000); // The read, six waits in the test, two in afterEach.
  const udp = createSocket("udp4");
  let bytes: number[] = [];
  udp.on("message", (packet) => (bytes = [...packet.subarray(10, 14)])); // DDP has a ten-byte header.
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const data = dataFolder();
  const at = { universe: 5, address: 1 };
  const kind: OutputKind = { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } };
  const lightUp = async () => {
    expect(await send(ADDRESS, { SetOutput: { output: 16, kind, universes: { first: 5, count: 1 }, rate: "30" } })).toBe(
      "Accepted",
    );
    expect(await send(ADDRESS, { SetChannel: { channel: at, value: 200 } })).toBe("Accepted");
    // Red, green, blue of the fixture, then address 4, which nobody patched.
    await expect.poll(() => bytes, wait()).toEqual([200, 0, 0, 0]);
  };
  const patched = async () => (await query(ADDRESS)).patch.map(({ name, universe, address }) => ({ name, universe, address }));
  try {
    const first = startShell(ADDRESS, { BOSSYLIGHTS_DATA_DIR: data });
    await expect.poll(first.said, wait()).toContain(`started the engine on ${ADDRESS}`);
    // The shelf: fixtures/qlcplus, 1,782 files read, 5 modes refused (its README).
    expect(await libraryRead()).toEqual({ Read: { read: 1782, failed: 5 } });
    // No show-location yet: the engine keeps Show.bossylights beside it (plans/398-slice-3.md, row B1).
    expect((await query(ADDRESS)).show).toBe("Kept");
    const patch: Command = { Patch: { name: "Wash", maker: "Generic", model: "Generic RGB", mode: "RGB", at } };
    expect(await send(ADDRESS, patch)).toHaveProperty("Patched");
    await lightUp();
    // The engine finishes its saves when it stops; the shell is gone first, as when the app quits and the engine ends.
    await kill(first.process);
    expect(await request(ADDRESS, "Stop")).toBe("Stopping");
    await expect.poll(gone, wait()).toBe(true);
    expect((await stat(join(data, "Show.bossylights"))).isFile()).toBe(true);
    // The app again, on the same data folder: the patch is back without a Patch.
    const second = startShell(ADDRESS, { BOSSYLIGHTS_DATA_DIR: data });
    await expect.poll(second.said, wait()).toContain(`started the engine on ${ADDRESS}`);
    await expect.poll(patched, wait()).toEqual([{ name: "Wash", universe: 5, address: 1 }]);
    expect((await query(ADDRESS)).show).toBe("Kept");
    bytes = [];
    await lightUp();
  } finally {
    udp.close();
  }
});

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
  test(`close the window: the engine ${whose} keeps sending its DDP bytes`, async () => {
    test.setTimeout(210_000);
    const udp = createSocket("udp4");
    let level = -1;
    udp.on("message", (packet) => (level = packet[10])); // DDP (3waylabs): a 10 byte header, then channel 1 of universe 1.
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    if (before) started.add(spawn(programs["bossylights-engine"], ["--listen", ADDRESS], { stdio: "ignore", detached: true }));
    if (before) await expect.poll(health, wait()).toBe(200);
    const window = await closingPage();
    const shell = startShell(ADDRESS, { BOSSYLIGHTS_UI: window.page, BOSSYLIGHTS_WINDOW_SCRIPT: window.script });
    try {
      await expect.poll(shell.said, wait()).toContain(`${before ? "adopted" : "started"} the engine on ${ADDRESS}`);
      await expect.poll(health, wait()).toBe(200);
      const kind: OutputKind = { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } };
      const output: Command = { SetOutput: { output: 16, kind, universes: { first: 1, count: 1 }, rate: "30" } };
      expect(await send(ADDRESS, output)).toBe("Accepted");
      expect(await send(ADDRESS, { SetChannel: { channel: { universe: 1, address: 1 }, value: 77 } })).toBe("Accepted");

      window.close();
      await expect.poll(window.heard, wait("the window's page asks whether to close")).toBe(true);
      await expect
        .poll(() => shell.process.exitCode, wait("the app ends after its last window closed"))
        .toBe(0);
      // The close left the level alone, and a value set now still reaches the wire.
      level = -1;
      await expect.poll(() => level, wait()).toBe(77);
      expect(await send(ADDRESS, { SetChannel: { channel: { universe: 1, address: 1 }, value: 78 } })).toBe("Accepted");
      await expect.poll(() => level, wait()).toBe(78);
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
test("the window shows the engine on the test port", async ({ baseURL }) => {
  test.setTimeout(120_000);
  const window = await windowText();
  const shell = startShell(ADDRESS, { BOSSYLIGHTS_UI: baseURL!, BOSSYLIGHTS_WINDOW_SCRIPT: window.script });
  try {
    await expect.poll(window.lines, wait()).toContain("connected");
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

test("a second shell for the same engine opens no window and stops nothing", async () => {
  test.setTimeout(120_000);
  const first = startShell();
  await expect.poll(first.said, wait()).toContain("the window talks to");
  await expect.poll(health, wait()).toBe(200); // the engine the first shell started is up
  const second = startShell();
  await expect.poll(second.said, wait()).toContain("a window for the engine on");
  await expect.poll(() => second.process.exitCode, wait()).toBe(0);
  expect(second.said()).not.toContain("the window talks to");
  expect(await health()).toBe(200);
});

// [what holds the engine's port, how it answers GET /version, what the shell says]. Rows E1, E2, E3 of plans/398.md.
const holders = [
  ["another engine version", (answer: ServerResponse) => answer.end("0"), "speaks api 0"],
  ["something that is not Bossylights", (answer: ServerResponse) => answer.writeHead(404).end(), "speaks api unknown (HTTP/1.1 404 Not Found)"],
] as const;
for (const [holder, answers, says] of holders) {
  test(`${holder} on the port: the shell says so and starts its engine once the port is free`, async () => {
    test.setTimeout(150_000);
    const udp = createSocket("udp4");
    let first = -1;
    udp.on("message", (packet) => (first = packet[10])); // DDP has a ten-byte header.
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    const [host, port] = ADDRESS.split(":");
    const other = createServer((ask, answer) => (ask.url === "/version" ? answers(answer) : answer.writeHead(404).end()));
    await new Promise<void>((listening) => other.listen(Number(port), host, listening));
    const shell = startShell();
    try {
      await expect.poll(shell.said, wait()).toContain(`the engine on ${ADDRESS} ${says}`);
      expect(shell.said()).toContain("starting one once it is gone");
      expect(shell.said()).not.toContain("started the engine");

      other.closeAllConnections();
      await new Promise((closed) => other.close(closed));
      await expect.poll(shell.said, wait()).toContain(`started the engine on ${ADDRESS}`);
      await expect.poll(health, wait()).toBe(200);
      const kind: OutputKind = { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } };
      expect(await send(ADDRESS, { SetOutput: { output: 16, kind, universes: { first: 1, count: 1 }, rate: "30" } })).toBe(
        "Accepted",
      );
      expect(await send(ADDRESS, { SetChannel: { channel: { universe: 1, address: 1 }, value: 77 } })).toBe("Accepted");
      await expect.poll(() => first, wait()).toBe(77);
    } finally {
      await kill(shell.process);
      other.closeAllConnections();
      if (other.listening) await new Promise((closed) => other.close(closed));
      udp.close();
    }
  });
}

test("an engine of its own that ends at start: the shell does not say the window talks to it", async () => {
  test.setTimeout(120_000);
  // An address of no machine here (TEST-NET-1): nothing answers on it, and the engine cannot listen on it.
  const nowhere = NOWHERE;
  const shell = startShell(nowhere);
  await expect.poll(shell.said, wait()).toContain(`the window has no engine on ${nowhere}`);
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
  test(`a window ${who}: ${page.visibility}, focus ${page.focus}`, async ({ baseURL }) => {
    test.setTimeout(120_000); // before the skip: a skipped test's `afterEach` still waits
    // A person's start takes the focus: on the owner's Mac that is what #316 removes, so it runs in CI only.
    test.skip(hook === undefined && !process.env.CI, "it would take the focus from the person at this computer");
    const window = await windowText();
    // No engine: what the window shows is all this test reads.
    const shell = startShell(NOWHERE, { BOSSYLIGHTS_UI: baseURL!, BOSSYLIGHTS_WINDOW_SCRIPT: window.script, BOSSYLIGHTS_HIDDEN_WINDOW: hook });
    try {
      // Linux CI runs on a display with no window manager: no window there gets the focus.
      const seen = hook === undefined && process.platform === "linux" ? { visibility: page.visibility } : page;
      await expect.poll(window.showing, wait()).toMatchObject(seen);
      if (process.platform === "darwin") expect(macApp(shell.process.pid!)).toEqual(mac);
    } catch (cause) {
      throw new Error(`Shell output:\n${shell.said() || "(none)"}\n${window.status()}`, { cause });
    } finally {
      await kill(shell.process);
      await window.close();
    }
  });
}
