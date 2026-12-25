// The real shell and engine processes: the engine outlives the window (#107).
// Its own free port, so it never meets the engine of `npm run dev`, the other tests or another run.
import { expect, test } from "@playwright/test";
import { type ChildProcess, execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { EventEmitter } from "node:events";
import { copyFileSync, existsSync, linkSync, mkdtempSync, readFileSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { API_VERSION, type Command, type Library, type OutputKind } from "../ui/src/engine-api.ts";
import * as api from "./api";
import { lowerKey, openMidi } from "./controller";
import { playAgain, record, recordCue2, showStagePage2, toggle } from "./cue-stacks";
import { GARAGE, os2lFlags } from "./engine";
import { useLayout } from "./layout";
import { NOWHERE, SHELL_ENGINE, UI } from "./ports";
import { programs } from "./programs";

const ADDRESS = SHELL_ENGINE;
/** The song of the test (`.music/`, as `e2e/workflows/song-add-folder.spec.ts` takes it). */
const PURPLE_HAT = "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3";

/** The event "a program or a device of the test did something": a shell or an engine wrote output or ended, a fake device got a packet, a fake window got a request, or a file of a data folder changed. */
const happened = new EventEmitter();
/** True when something came that can be the end of the engine: `until` then looks for its process. */
let look = true;
const happen = () => {
  look = true;
  happened.emit("event");
};
/** A packet comes from an engine that runs. So `until` does not look for the process, which starts a program: a busy computer needs up to 1 s for that, and an engine sends 30 packets in 1 s. */
const packet = () => happened.emit("event");

/**
 * Gives the value of `probe` once it is `ready`: the caller's expect compares it once. It reads `probe` at once, and again after each event `happened`. A probe that throws is read again at the next event.
 * With `engine`, a wait for an engine the test has seen: it fails at once when the engine process ended. The wait has no time: the next event is the next read.
 */
async function until<T>(what: string, probe: () => T | Promise<T>, ready: (value: T) => boolean, { engine = false } = {}): Promise<T> {
  let last = "nothing yet";
  look = true;
  for (;;) {
    // The wait for the next event starts before the read, so no event between the read and the wait is lost.
    let next = () => {};
    const waiting = new Promise<void>((done) => {
      next = () => happened.off("event", done);
      happened.once("event", done);
    });
    try {
      const answer = await Promise.resolve()
        .then(probe)
        .then((value) => ({ value }), (error: Error) => ({ error }));
      if ("value" in answer && ready(answer.value)) return answer.value;
      last = "value" in answer ? JSON.stringify(answer.value) : `an error: ${answer.error.message}`;
      let over = false;
      if (engine && look) {
        look = false;
        try {
          over = await gone();
        } catch (error) {
          look = true;
          last += `; ${(error as Error).message}`; // not known: the next event reads again
        }
      }
      if (over) throw new Error(`the engine ended: ${what}; last: ${last}`);
      await waiting;
    } finally {
      next();
    }
  }
}

/** The text of a shell, once it holds `line` and the end of its line: a line can come in more than one chunk. */
const said = (shell: Shell, line: string, engine = false) =>
  until(`the shell says "${line}"`, shell.said, (text) => text.includes(line) && text.indexOf("\n", text.indexOf(line)) !== -1, { engine });

const { request, send, query } = api;

interface Shell {
  process: ChildProcess;
  said: () => string;
}

/** Every program a test started. A stopped test never reaches its `finally`, and its worker ends without them: `afterEach` stops them, so none meets the next test (#317). */
const started = new Set<ChildProcess>();

/** The Linux runner uses an Xvfb display, which no person looks at. There a shell shows the page of the run. */
const RUNNER_DISPLAY = process.platform === "linux" && Boolean(process.env.CI);

/** Every data folder a test made: `afterEach` removes them once no engine writes there. */
const folders = new Set<string>();

/** The watch of each folder that an engine writes into: a change is an event `happened`. `afterEach` closes them. */
const watchers = new Set<FSWatcher>();
const watchFolder = (folder: string) => watchers.add(watch(folder, { recursive: true }, happen));

/** A program that a test started: its output and its end are events `happened`. An engine that a shell started keeps the output pipes of the shell, so the pipes close when that engine ends too. */
function track(child: ChildProcess) {
  started.add(child);
  child.stdout?.on("data", happen);
  child.stderr?.on("data", happen);
  child.on("exit", happen);
  child.on("close", happen);
  return child;
}

/** A fresh data folder of the app with a copy of the garage rig (Q58): the shell keeps its show there, never in the person's app data. */
const dataFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), "bossylights-data-"));
  copyFileSync(GARAGE, join(folder, "Show.bossylights"));
  folders.add(folder);
  watchFolder(folder);
  return folder;
};

/** Starts the shell as the tests do: its window hidden, the app never in front (#316), a fresh data folder unless `env` names one. `{ BOSSYLIGHTS_HIDDEN_WINDOW: undefined }` starts it as a person does.
 * On the runner's display the window is visible unless `env` hides it, and shows the page of the run unless `env` names one.
 * `detached` starts it in a process group of its own, as a terminal does. `program` is the shell to start: it starts the engine that is beside its own file. */
function startShell(address = ADDRESS, env: Record<string, string | undefined> = {}, detached = false, program = programs().bossylights): Shell {
  const window = RUNNER_DISPLAY ? { BOSSYLIGHTS_UI: UI } : { BOSSYLIGHTS_HIDDEN_WINDOW: "1" };
  const all = { ...process.env, BOSSYLIGHTS_ENGINE: address, ...window, BOSSYLIGHTS_DATA_DIR: env.BOSSYLIGHTS_DATA_DIR ?? dataFolder(), ...env };
  const child = spawn(program, [], { env: all, detached });
  track(child);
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

/** The engine processes for this address. The test reads packets and requests while pgrep looks: a look takes longer than the time between two DDP packets. */
const enginePids = () =>
  new Promise<number[]>((found, failed) => {
    execFile("pgrep", ["-f", `bossylights-engine --listen ${ADDRESS}`], (error, stdout) => {
      if (!error) found(stdout.trim().split("\n").map(Number));
      else if (error.code === 1) found([]); // pgrep exits 1 when it finds none
      else failed(new Error(`pgrep could not look for the engine: ${error.message}`));
    });
  });

/** No engine process for this address is left. The engine answers no more before it ends, and keeps the port's lock until it has: a new engine started too early is refused. */
const gone = async () => {
  const pids = await enginePids();
  // An engine closes its pipes and its port before its process ends. The end of the process is an event too: a program waits for each engine that the test saw.
  const [program, ...flags] = process.platform === "darwin" ? ["caffeinate", "-w"] : ["tail", "-f", "/dev/null", "--pid"];
  for (const pid of pids.filter((each) => !seen.has(each))) {
    seen.add(pid);
    execFile(program, [...flags, String(pid)], happen);
  }
  return pids.length === 0;
};
const seen = new Set<number>();

const health = () =>
  fetch(`http://${ADDRESS}/health`).then(
    (response) => response.status,
    () => "nobody",
  );

/** The library once the engine is past `Reading`: a slow read is no failure (#468). The wait is for the event "the library is read", with no limit. It ends when the engine ends. */
const libraryRead = (): Promise<Library> => api.pictureWhere(ADDRESS, ({ library }) => library !== "Reading").then(({ library }) => library);

// However the test ended: no window, no engine on the test port and no data folder are left.
test.afterEach(async () => {
  for (const child of started) await kill(child);
  started.clear();
  // A shell can end while its engine starts: that engine gets the Stop once it listens.
  await until("the engine listens or is gone", async () => (await health()) === 200 || gone(), (over) => over);
  if ((await health()) === 200) expect(await request(ADDRESS, "Stop")).toBe("Stopping");
  await until("the engine stops listening", health, (status) => status === "nobody");
  await until("the engine process ends", gone, (ended) => ended);
  for (const watcher of watchers) watcher.close();
  watchers.clear();
  for (const folder of folders) await rm(folder, { recursive: true, force: true });
  folders.clear();
});

test("save trouble and recovery follow the running show in both windows", { tag: "@f-project" }, async ({ page, context }) => {
  const folder = await mkdtemp(join(tmpdir(), "bossylights-save-"));
  watchFolder(folder);
  const broken = join(folder, "Broken.bossylights");
  // `looks` is missing when the reader meets `}`, at column 2.
  const protectedBytes = "{}";
  await writeFile(broken, protectedBytes);
  const original = join(folder, "First.bossylights");
  const copy = join(folder, "Second.bossylights");
  const udp = createSocket("udp4");
  udp.on("message", packet);
  let levels: number[] = [];
  udp.on("message", (packet) => { levels = [...packet.subarray(10, 13)]; }); // RGB strip after the DDP header.
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const engine = spawn(programs()["bossylights-engine"], ["--listen", ADDRESS, ...os2lFlags(), "--show", broken]);
  track(engine);
  try {
    await until("the show engine listens", health, (status) => status === 200);
    const other = await context.newPage();
    const url = `/?engine=ws://${ADDRESS}/api`;
    await Promise.all([page.goto(url), other.goto(url)]);
    await Promise.all([useLayout(page, "Outputs"), useLayout(other, "Outputs")]);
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
    udp.on("message", packet);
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
  udp.on("message", packet);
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

test("the engine the shell starts reads the fixtures and the FX scripts shipped with the app and the MIDI profiles and the FX scripts of the data folder, writes the session log there, has universe 5 and keeps the show", { tag: ["@f-project", "@APC-MINI", "@HUE-SCRIPTS-RUN", "@ENGINE-VIEW", "@ENGINE-PROJECTION", "@SESSION-LOG"] }, async () => {
  const udp = createSocket("udp4");
  udp.on("message", packet);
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
  // The operator has 4 MIDI profiles: one with a number that no MIDI message can hold, the built-in one with Blackout on the first button below the pads in place of the last one, a copy of it, and one with another name.
  const midi = openMidi();
  const profiles = join(data, "midi-profiles");
  const profile: { key_led: object; controls: { name: string; address: object }[] } = JSON.parse(await readFile("crates/midi/profiles/apc-mini-mk2.json", "utf8"));
  await mkdir(profiles);
  await writeFile(join(profiles, "broken.json"), JSON.stringify({ ...profile, key_led: { ...profile.key_led, on: 200 } }));
  const [firstKey, lastKey] = ["Below 1", "Below 8"].map((name) => profile.controls.find((control) => control.name === name)!);
  [firstKey.address, lastKey.address] = [lastKey.address, firstKey.address];
  for (const file of ["changed.json", "copy.json"]) await writeFile(join(profiles, file), JSON.stringify(profile));
  await writeFile(join(profiles, "other.json"), JSON.stringify({ ...profile, name: "Another controller" }));
  // The operator has his own file of rules for the view Engine. Its only line is wrong.
  await writeFile(join(data, "engine-rules.txt"), 'rule Broken at nothing when state is lost says "x"\n');
  const patched = async () =>
    (await query(ADDRESS)).patch.filter(({ name }) => name === "Wash").map(({ name, universe, address }) => ({ name, universe, address }));
  try {
    const first = startShell(ADDRESS, { BOSSYLIGHTS_DATA_DIR: data, BOSSYLIGHTS_TEST_MIDI: midi.folder });
    await said(first, `started the engine on ${ADDRESS}`);
    // The shelf: fixtures/qlcplus, 1,782 files read, 5 modes refused (its README).
    expect(await libraryRead()).toEqual({ Read: { read: 1782, failed: 5 } });
    // The 70 FX scripts of fx-scripts/, then 2 files that the operator puts in the data folder while the app runs: a new script, and one in place of a shipped script.
    const fxScripts = () => request(ADDRESS, "FxScripts");
    expect(await fxScripts()).toHaveProperty("FxScripts.scripts.length", 70);
    await mkdir(join(data, "fx-scripts"));
    const own = [{ file: "audiofire.js", name: "Operator fire" }, { file: "operator.js", name: "Operator wave" }];
    for (const { file, name } of own) await writeFile(join(data, "fx-scripts", file), `(function () { return { apiVersion: 3, name: "${name}", usesAudio: false, acceptColors: 1, properties: [], rgbMapStepCount: function () { return 1; }, rgbMapSetColors: function () {}, rgbMap: function (width, height) { return new Float32Array(width * height * 3); } }; })();`);
    const added = await fxScripts();
    expect(added).toHaveProperty("FxScripts.scripts.length", 71);
    expect(added).toHaveProperty("FxScripts.failures", []);
    expect(added).toMatchObject({ FxScripts: { scripts: expect.arrayContaining(own.map((script) => expect.objectContaining(script))) } });
    const projection = await fetch(`http://${ADDRESS}/engine/projection`);
    expect(await projection.json(), "the app gives the engine the own file of rules").toMatchObject({ errors: [{ line: 1 }] });
    // The operator selects Metrics for this session: the file of its log is in the data folder.
    expect(await request(ADDRESS, { SessionLog: { Choice: "Metrics" } })).toBe("Accepted");
    expect(await readdir(join(data, "session-logs")), "the app gives the engine a folder for the session logs").toEqual([expect.stringMatching(/^[0-9a-f]{16}\.jsonl$/)]);
    // No show-location yet: the engine keeps Show.bossylights beside it (docs/history/process/plans/398-slice-3.md, row B1).
    expect((await query(ADDRESS)).show).toBe("Kept");
    const patch: Command = { Patch: { name: "Wash", maker: "Generic", model: "Generic RGB", mode: "RGB", at } };
    expect(await send(ADDRESS, patch)).toHaveProperty("Patched");
    await lightUp();
    // The engine says which MIDI profiles it does not use, and uses the other one: Blackout is on while the first button below the pads is down, and ends when the USB cable goes.
    await said(first, `the MIDI profile ${join(profiles, "broken.json")} is not used: a number does not fit in its MIDI message`);
    for (const file of ["copy.json", "other.json"]) await said(first, `the MIDI profile ${join(profiles, file)} is not used: `);
    const controller = await midi.plug();
    controller.press(lowerKey(1));
    await until("a DDP packet in Blackout", () => bytes, (rgbw) => rgbw[0] === 0, { engine: true });
    expect(bytes).toEqual([0, 0, 0, 0]);
    await controller.unplug();
    await until("a DDP packet after Blackout", () => bytes, (rgbw) => rgbw[0] !== 0, { engine: true });
    expect(bytes).toEqual([200, 0, 0, 0]);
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
    // SHOW-COPIES: the app keeps the copies of the show in its data folder, here the state at the first start and the state with the patch.
    expect((await query(ADDRESS)).copies?.times.length).toBeGreaterThanOrEqual(2);
    expect((await stat(join(data, "copies"))).isDirectory()).toBe(true);
    bytes = [];
    await lightUp();
  } finally {
    udp.close();
    await midi.close();
  }
});

// [where the data folder is, below a fresh folder that holds the file "a file", whether the shell makes it, the show, the line at the bottom of the window (SHOW-NAME)]. Table F of docs/history/process/plans/398-slice-4.md: F2, F3.
const dataFolders = [
  ["two levels below a new folder", "new/two deep", true, "Kept", "Show, saved"],
  ["below a file", "a file/below", false, "None", "No show file, changes are unsaved"],
] as const;
for (const [where, below, made, show, line] of dataFolders) {
  test(`a data folder ${where}: made ${made}, show ${show}`, { tag: ["@f-project", "@DESK-STATUS", "@SHOW-NAME"] }, async ({ baseURL }) => {
    const root = dataFolder();
    await writeFile(join(root, "a file"), "");
    const data = join(root, below);
    const window = await windowText();
    try {
      const shell = startShell(ADDRESS, { BOSSYLIGHTS_DATA_DIR: data, BOSSYLIGHTS_UI: baseURL!, BOSSYLIGHTS_WINDOW_SCRIPT: window.script });
      await said(shell, `started the engine on ${ADDRESS}`);
      expect((await query(ADDRESS)).show).toBe(show);
      expect(await stat(data).then((found) => found.isDirectory(), () => false)).toBe(made);
      await until(`the window shows "${line}"`, window.lines, (lines) => lines.includes(line.toLowerCase()), { engine: true });
    } finally {
      await window.close();
    }
  });
}

/** A page for the window that closes the window, as a person does, once `close` is called. The page asks, the answer
 * waits for `close`, and a dropped ask is asked again: a hidden window's timers are slowed, so the page uses none. */
async function closingPage() {
  let closing = false;
  let heard = false;
  const asked: ServerResponse[] = [];
  const server = createServer((ask, answer) => {
    happen();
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
    udp.on("message", packet);
    let level = -1;
    udp.on("message", (packet) => (level = packet[10])); // DDP (3waylabs): a 10 byte header, then channel 1 of universe 1.
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    const show = join(dataFolder(), "Show.bossylights");
    if (before) track(spawn(programs()["bossylights-engine"], ["--listen", ADDRESS, ...os2lFlags(), "--universes", "5", "--show", show], { stdio: ["ignore", "pipe", "ignore"], detached: true }));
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
 * here on every change. A hidden window's timers are slowed, so the page uses none. The newest post of the newest load wins.
 * The page also asks for a press of the test. The answer waits for the press, as in `closingPage`. */
async function windowText() {
  let posts = 0;
  let last = new URLSearchParams({ load: "0", post: "0" });
  let seen = "";
  let asked: ServerResponse | undefined;
  const loads = new Set<string>();
  // The event comes after the change that it tells: the text of a post can come later than its request, and a quiet page sends no other post.
  const server = createServer((ask, answer) => {
    if (ask.url === "/press") {
      answer.setHeader("access-control-allow-origin", "*");
      answer.on("close", () => asked === answer && (asked = undefined)); // the page ended
      asked = answer;
      happen();
      return;
    }
    let text = "";
    ask.on("data", (chunk: Buffer) => (text += chunk.toString()));
    ask.on("end", () => {
      posts++;
      const said = new URL(ask.url ?? "/", to).searchParams;
      loads.add(said.get("load")!);
      const newer = (name: string) => Number(said.get(name)) - Number(last.get(name));
      if ((newer("load") || newer("post")) > 0) [last, seen] = [said, text];
      answer.end();
      happen();
    });
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const to = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  return {
    /** Runs in the window before its page, and on: posts what the page shows. */
    script: `{
      let post = 0;
      const send = () => {
        // The sound of the window (SONG-PLAY-AUDIO): the computer of the test stays silent.
        const audio = document.querySelector("audio");
        if (audio) audio.volume = 0;
        const page = new URLSearchParams({
          load: String(performance.timeOrigin),
          post: String(++post),
          on: [...document.querySelectorAll('[aria-pressed="true"], [aria-selected="true"]')].filter((each) => each.checkVisibility()).map((each) => each.textContent).join(),
          readyState: document.readyState,
          href: location.href,
          visibility: document.visibilityState,
          focus: String(document.hasFocus()),
          sound: audio ? JSON.stringify({ plays: !audio.paused, place: audio.currentTime, address: audio.currentSrc }) : "null",
        });
        fetch("${to}?" + page, { method: "POST", mode: "no-cors", body: document.body?.innerText ?? "" }).catch(() => {});
      };
      new MutationObserver(send).observe(document, { subtree: true, childList: true, characterData: true, attributeFilter: ["aria-pressed", "aria-selected"] });
      for (const change of ["readystatechange", "visibilitychange"]) document.addEventListener(change, send);
      for (const change of ["timeupdate", "pause"]) document.addEventListener(change, send, true);
      for (const change of ["focus", "blur"]) window.addEventListener(change, send);
      send();
      const ask = () => fetch("${to}press").then((r) => r.text()).then((name) => {
        [...document.querySelectorAll("button")].find((each) => each.textContent === name)?.click();
        ask();
      }, ask);
      ask();
    }`,
    /** Presses the button with the text `name` in the window. */
    press: async (name: string) => {
      const page = (await until(`the window asks for the press of ${name}`, () => asked, (waiting) => waiting !== undefined))!;
      asked = undefined;
      page.end(name);
    },
    /** How many times the window loaded its page. */
    loads: () => loads.size,
    /** The text of each control that shows and is on: a layout, a page of Execute, a cue stack that plays. */
    on: () => (last.get("on") ?? "").split(","),
    /** The lines the page showed last, in lower case (the status is styled upper case). */
    lines: () => seen.toLowerCase().split("\n"),
    /** How the window showed last: page visibility and focus, as the page said them. */
    showing: () => ({ visibility: last.get("visibility"), focus: last.get("focus") }),
    /** The sound of the window as the page said it last: whether it plays, its place, and the address of its file. `null` while the page has no sound. */
    sound: (): { plays: boolean; place: number; address: string } | null => JSON.parse(last.get("sound") ?? "null"),
    status: () =>
      `Window posts: ${posts}\nLast readyState: ${last.get("readyState") ?? "(none)"}\nLast href: ${last.get("href") ?? "(none)"}`,
    close: () => {
      server.closeAllConnections();
      return new Promise((closed) => server.close(closed));
    },
  };
}

function windowProcesses(): string {
  const ps = spawnSync("ps", ["-eo", "pid,ppid,stat,etime,args"], { encoding: "utf8" });
  if (ps.status !== 0) return ps.error?.message || ps.stderr?.trim() || `ps exited with ${ps.signal ?? ps.status}`;
  return ps.stdout.split("\n").filter((line) => /WebKit|bwrap|bossylights/.test(line)).join("\n") || "(none)";
}

// The page's text as laid out in the window's web view is read, not its pixels.
test("the window shows the engine on the test port, its title has the name of the show file, and Play in the layout Song plays the open song", { tag: ["@f-shell", "@DESK-STATUS", "@SHOW-NAME", "@SONG-PLAY-AUDIO"] }, async ({ baseURL }) => {
  const window = await windowText();
  const shell = startShell(ADDRESS, { BOSSYLIGHTS_UI: baseURL!, BOSSYLIGHTS_WINDOW_SCRIPT: window.script });
  try {
    await until("the window shows connected", window.lines, (lines) => lines.includes("connected"));
    expect(window.lines()).toContain(`engine on ${ADDRESS}`);
    await said(shell, "the window has the title Show - Bossylights");

    // SONG-PLAY-AUDIO: the web view of the app plays the file of the engine.
    const added = await fetch(`http://${ADDRESS}/test/add-folder`, { method: "POST", body: resolve(".music", PURPLE_HAT) });
    expect(added.ok, `the engine adds the song: ${await added.text()}`).toBe(true);
    const { songs, show_id } = await query(ADDRESS);
    expect(await request(ADDRESS, { OpenSong: { song: 0, show_id } })).toBe("Accepted");
    await window.press("Song");
    await until("the window shows the open song", window.lines, (lines) => lines.includes("pause"));
    expect(window.sound(), "the window has the sound of the open song, and it holds").toMatchObject({ plays: false });
    await window.press("Play");
    const first = await until("the window plays the sound", window.sound, (sound) => sound?.plays === true);
    const next = await until("the sound runs on", window.sound, (sound) => sound!.plays && sound!.place > first!.place);
    expect(next!.address).toBe(`http://${ADDRESS}/song/${songs[0].hash}`);
    await window.press("Pause");
    await until("Pause holds the sound", window.sound, (sound) => sound?.plays === false);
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

/** A DDP device of the test, and a data folder with the garage rig (Q58) that sends universe 1 to it: each engine that opens the show sends at once. */
async function litFolder() {
  const udp = createSocket("udp4");
  let frame: Buffer | undefined;
  udp.on("message", (packet) => (frame = packet));
  udp.on("message", happen);
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const data = dataFolder();
  const show = join(data, "Show.bossylights");
  const outputs = [{ id: 1, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } }, rate: "30", universes: { first: 1, count: 1 } }];
  writeFileSync(show, JSON.stringify({ ...JSON.parse(readFileSync(show, "utf8")), outputs }));
  /** The channels of the last frame, or nothing before the first one. DDP has a ten-byte header. */
  const levels = (addresses: number[]) => frame && addresses.map((address) => frame![10 + address - 1]);
  /** The channels of the first new frame for which `ready` is true. */
  const next = (addresses: number[], ready: (levels: number[]) => boolean = () => true) => {
    frame = undefined;
    return until(`a DDP packet for ${addresses}`, () => levels(addresses), (now) => now !== undefined && ready(now));
  };
  /** A value that the test sends now is on the wire. */
  const drive = async (value: number) => {
    expect(await send(ADDRESS, { SetChannel: { channel: { universe: 1, address: 1 }, value } })).toBe("Accepted");
    expect(await next([1], ([level]) => level === value)).toEqual([value]);
  };
  return { data, show, levels, next, drive, close: () => udp.close() };
}

/** Ends the process of the page of the window of `program` by force. macOS names it after the program, so the program of the test has a name that no other app has. */
async function endPage(program: string) {
  const name = `"${basename(program)} Web Content"`;
  await until(
    `macOS ends the process ${name}`,
    () => {
      const pid = execFileSync("lsappinfo", ["list"], { encoding: "utf8" }).split(name)[1]?.match(/ pid = (\d+)/)?.[1];
      return pid !== undefined && process.kill(Number(pid), "SIGKILL"); // it throws for a process that ended before
    },
    (killed) => killed,
  );
}

/** The two dimmers of the Mover, its colour macro, which rests at 5, the dimmer of the UV wash and the dimmer of the Ball. */
const LIGHTS = [6, 14, 21, 27, 36];
const REST = [0, 0, 5, 0, 0];
/** Cue stack 1 is a chase: Cue 1 has the Mover at full, and Cue 2 has the Ball at full. Cue stack 2 holds the UV wash at full. */
const CHASE = [[255, 255, 5, 255, 0], [0, 0, 5, 255, 255]];

test("the engine ends by force: the app starts it again and no cue stack, and one press on Play again gives the DMX values from before. The page of the window ends by force: the app loads it again with the same layout and page of Execute, and the output goes on. After a normal Stop the app starts no engine", { tag: ["@STAY-LIVE", "@ENGINE-START-AGAIN", "@PLAY-AGAIN", "@PAGE-RETURN", "@DESK-STATUS", "@STAY-LIVE-REPAIR"] }, async ({ page, baseURL }) => {
  test.slow(); // A busy computer gives the page of a hidden window little time (#413), and this test reads it more than once.
  const device = await litFolder();
  const window = await windowText();
  // The app of this test has a name of its own, for `endPage`. It starts the engine that is beside it.
  const app = mkdtempSync(join(tmpdir(), "bossylights-app-"));
  folders.add(app);
  const program = join(app, `bossylights-${ADDRESS.split(":")[1]}`);
  linkSync(programs().bossylights, program);
  linkSync(programs()["bossylights-engine"], join(app, "bossylights-engine"));
  const shell = startShell(ADDRESS, { BOSSYLIGHTS_DATA_DIR: device.data, BOSSYLIGHTS_UI: baseURL!, BOSSYLIGHTS_WINDOW_SCRIPT: window.script }, false, program);
  const file = `${device.show}.playing`;
  const again = playAgain(page);
  const starts = () => shell.said().split(`started the engine on ${ADDRESS}`).length - 1;
  const expectChase = async () => {
    for (const cue of CHASE) expect(await device.next(LIGHTS, (levels) => isDeepStrictEqual(levels, cue))).toEqual(cue);
  };
  /** The window shows the line `Play again`, or none, and a Stop in Running for each cue stack that plays. */
  const windowShows = (line: string | undefined, plays: number) =>
    until(
      `the window shows ${line} and ${plays} cue stacks in Running`,
      () => ({ line: window.lines().find((each) => each.startsWith("play again")), plays: window.lines().filter((each) => each === "stop").length }),
      (shown) => shown.line === line && shown.plays === plays,
    );
  try {
    await test.step("Cue stack 1 and Cue stack 2 play", async () => {
      await said(shell, `started the engine on ${ADDRESS}`);
      await page.goto(`/?engine=ws://${ADDRESS}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      expect(await device.next(LIGHTS)).toEqual(REST);
      await record(page, device.show, "Mover", 100, 1);
      await toggle(page, 1, false);
      await recordCue2(page, "Ball", 100, 1);
      await toggle(page, 1, true);
      await record(page, device.show, "UV wash", 100, 2);
      await expectChase();
      // A forced end after this keeps what plays.
      const stacks = [{ look: 1, level: 255, cues: [] }, { look: 2, level: 255, cues: [] }];
      expect(await until("the file beside the show has both cue stacks", () => JSON.parse(readFileSync(file, "utf8")), (kept) => kept.stacks.length === 2)).toEqual({ stacks, master: 255 });
    });

    await test.step("The engine ends by force, and nobody presses a button", async () => {
      const [engine] = await enginePids();
      process.kill(engine, "SIGKILL");
      await said(shell, `the engine on ${ADDRESS} ended; starting it again`);
      expect(await until("the shell starts the engine again", starts, (count) => count > 1)).toBe(2);
      await expect(again).toHaveText("Play again: Cue stack 1, Cue stack 2");
      expect(await device.next(LIGHTS)).toEqual(REST);
      expect(await enginePids()).toHaveLength(1);
      expect(await enginePids()).not.toContain(engine);
      await windowShows("play again: cue stack 1, cue stack 2", 0);
    });

    await test.step("One press on Play again", async () => {
      await again.click();
      await expectChase();
      await expect(again).toHaveCount(0);
      await windowShows(undefined, 2);
    });

    /** Ends the page process with no press after it, and waits until the window shows its next load. */
    const pageEnds = async () => {
      const loads = window.loads();
      await endPage(program);
      expect(await until("the window loads its page again", window.loads, (count) => count > loads)).toBe(loads + 1);
      const lines = await until("the window shows the desk or its text", window.lines, (shown) => shown.includes("connected") || shown.includes("show the desk again"));
      return lines.includes("connected");
    };

    await test.step("The window shows Stage and Page 2, and its page process ends", async () => {
      await showStagePage2(page);
      for (const name of ["Stage", "Page 2"]) {
        await window.press(name);
        await until(`the window shows ${name}`, window.on, (on) => on.includes(name));
      }
      expect(await pageEnds()).toBe(true);
      await expectChase();
      await windowShows(undefined, 2);
      expect(window.on()).toEqual(["Page 2", "Stage"]);
      for (const plays of [1, 0]) {
        await window.press("Stop");
        await windowShows(undefined, plays);
      }
      expect(await device.next(LIGHTS, (levels) => isDeepStrictEqual(levels, REST))).toEqual(REST);
    });

    await test.step("The page process ends after each load: the window shows one button that loads the desk", async () => {
      let ends = 1;
      while (await pageEnds()) expect(ends++, "ends of the page with no press between them").toBeLessThan(3);
      expect(window.lines()).toContain("the desk stopped again after each start. this does not stop the output.");
      await device.drive(88);
      const loads = window.loads();
      await window.press("Show the desk again");
      await until("the window shows the desk", window.lines, (lines) => lines.includes("connected"));
      expect(window.loads()).toBe(loads + 1);
    });

    await test.step("The engine gets a normal Stop", async () => {
      expect(await request(ADDRESS, "Stop")).toBe("Stopping");
      await said(shell, `the engine on ${ADDRESS} stopped; the app does not start it again`);
      await until("the engine process ends", gone, (ended) => ended);
      expect(starts()).toBe(2);
      expect(existsSync(file)).toBe(false);
    });
  } finally {
    await kill(shell.process);
    await window.close();
    device.close();
  }
});

test("the engine ends again directly after each start: the app stops after 3 starts, and the desk says what the operator can do", { tag: ["@STAY-LIVE", "@ENGINE-START-AGAIN"] }, async ({ baseURL }) => {
  test.slow(); // As the test before it.
  const device = await litFolder();
  const app = mkdtempSync(join(tmpdir(), "bossylights-app-"));
  folders.add(app);
  const [program, log, fault] = ["bossylights", "starts", "fault"].map((name) => join(app, name));
  linkSync(programs().bossylights, program);
  // The engine of this app writes a line at each start, and it ends at once while the file `fault` is there.
  writeFileSync(join(app, "bossylights-engine"), `#!/bin/sh\necho start >> "${log}"\n[ -e "${fault}" ] && exit 1\nexec "${programs()["bossylights-engine"]}" "$@"\n`, { mode: 0o755 });
  const starts = () => readFileSync(log, "utf8").split("\n").length - 1;
  const windows: Array<Awaited<ReturnType<typeof windowText>>> = [];
  const open = async () => {
    const window = await windowText();
    windows.push(window);
    return { window, shell: startShell(ADDRESS, { BOSSYLIGHTS_DATA_DIR: device.data, BOSSYLIGHTS_UI: baseURL!, BOSSYLIGHTS_WINDOW_SCRIPT: window.script }, false, program) };
  };
  const text = "the engine does not start. quit bossylights, then open it again.";
  const givesUp = async ({ window, shell }: Awaited<ReturnType<typeof open>>) => {
    await said(shell, `the engine on ${ADDRESS} does not start; the app starts no more`);
    await until("the window says what the operator can do", window.lines, (lines) => lines.includes(text));
    expect(await gone()).toBe(true);
  };
  try {
    writeFileSync(fault, "");
    const first = await open();
    await givesUp(first);
    expect(starts()).toBe(3);
    expect(device.levels([1])).toBeUndefined();

    // The operator does what the text says, and the fault is gone.
    await kill(first.shell.process);
    await rm(fault);
    const second = await open();
    await said(second.shell, `started the engine on ${ADDRESS}`);
    const lines = await until("the window shows connected", second.window.lines, (lines) => lines.includes("connected"));
    expect(lines).not.toContain(text);
    expect(starts()).toBe(4);
    expect(await device.next([1])).toEqual([0]);
    await device.drive(88);

    // The fault comes back while the engine runs. A forced end soon after a start counts as one of the 3, so the app starts it 2 or 3 times.
    writeFileSync(fault, "");
    process.kill((await enginePids())[0], "SIGKILL");
    await givesUp(second);
    expect(starts()).toBeGreaterThan(5);
  } finally {
    for (const child of started) await kill(child);
    for (const window of windows) await window.close();
    device.close();
  }
});

/** How a test ends an engine: by force, as after a crash, or with the request Stop, as after a normal quit. */
type End = "force" | "Stop";
// [what happens to the adopted engine, how it ends, whether another program then holds the port, how an earlier engine on the port ended].
// The app is not the parent of an adopted engine, so it cannot read its exit status. After an earlier engine, the adopted engine has a temp folder of its own, as in a terminal with its own TMPDIR.
const adopted: Array<[what: string, end: End, taken?: boolean, earlier?: End]> = [
  ["ends by force and nothing holds the port", "force"],
  ["ends by force and another program holds the port", "force", true],
  ["ends by force after an earlier engine got a normal Stop", "force", false, "Stop"],
  ["gets a normal Stop", "Stop"],
  ["gets a normal Stop after an earlier engine ended by force", "Stop", false, "force"],
];
for (const [what, end, taken, earlier] of adopted) {
  test(`an adopted engine ${what}: the app starts ${end === "Stop" ? "no engine" : "one engine when the port is free"}`, { tag: ["@STAY-LIVE", "@ENGINE-START-AGAIN"] }, async () => {
    const device = await litFolder();
    const [host, port] = ADDRESS.split(":");
    const other = createServer((_, answer) => answer.writeHead(404).end());
    const run = async (env: Record<string, string> = {}) => {
      const engine = track(spawn(programs()["bossylights-engine"], ["--listen", ADDRESS, ...os2lFlags(), "--show", device.show], { stdio: ["ignore", "pipe", "ignore"], detached: true, env: { ...process.env, ...env } }));
      await until("the engine listens", health, (status) => status === 200);
      return engine;
    };
    const stop = async (engine: ChildProcess, how: End) => {
      if (how === "force") return kill(engine);
      expect(await request(ADDRESS, "Stop")).toBe("Stopping");
      await until("the engine process ends", () => engine.exitCode, (code) => code !== null);
    };
    const temp = mkdtempSync(join(tmpdir(), "bossylights-temp-"));
    folders.add(temp);
    if (earlier) await stop(await run(), earlier);
    const engine = await run(earlier && { TMPDIR: temp });
    const shell = startShell(ADDRESS, { BOSSYLIGHTS_DATA_DIR: device.data });
    /** What the shell says first about the end of the engine. */
    const saysOfEnd = () => until("the shell says that the engine ended or stopped", () => /the engine on \S+ (?:ended|stopped); .*(?=\n)/.exec(shell.said())?.[0], (line) => line !== undefined);
    try {
      await said(shell, `adopted the engine on ${ADDRESS}`);
      await device.drive(77);

      if (end === "Stop") {
        await stop(engine, end);
        expect(await saysOfEnd()).toBe(`the engine on ${ADDRESS} stopped; the app does not start it again`);
        expect(shell.said()).not.toContain("started the engine");
        expect(await gone()).toBe(true);
        return;
      }

      // The shell stands still while the port changes hands: it sees the end of the engine and the new holder together.
      shell.process.kill("SIGSTOP");
      await stop(engine, end);
      if (taken) await new Promise<void>((listening) => other.listen(Number(port), host, listening));
      shell.process.kill("SIGCONT");
      if (taken) {
        await said(shell, `the engine on ${ADDRESS} speaks api unknown (HTTP/1.1 404 Not Found)`);
        expect(shell.said()).toContain("starting one once it is gone");
        expect(shell.said()).not.toContain("started the engine");
        expect(await gone()).toBe(true);
        other.closeAllConnections();
        await new Promise((closed) => other.close(closed));
      } else expect(await saysOfEnd()).toBe(`the engine on ${ADDRESS} ended; starting it again`);
      await said(shell, `started the engine on ${ADDRESS}`);
      expect(await device.next([1])).toEqual([0]);
      await device.drive(88);
      expect(await enginePids()).toHaveLength(1);
    } finally {
      await kill(shell.process);
      other.closeAllConnections();
      if (other.listening) await new Promise((closed) => other.close(closed));
      device.close();
    }
  });
}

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
    udp.on("message", packet);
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
    expect(await gone()).toBe(true);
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
