// The real shell and engine processes: the engine outlives the window (#107).
// Its own free port, so it never meets the engine of `npm run dev`, the other tests or another run.
import { expect, test } from "@playwright/test";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createSocket } from "node:dgram";
import { mkdtempSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { API_VERSION, type Command, type Library, type OutputKind } from "../ui/src/engine-api.ts";
import * as api from "./api";
import { lowerKey, openMidi } from "./controller";
import { os2lFlags } from "./engine";
import { NOWHERE, SHELL_ENGINE, UI } from "./ports";
import { programs } from "./programs";
import { dataFolder, endEngine, enginePids, folders, gone, happen, health, litFolder, packet, until } from "./shell";

const ADDRESS = SHELL_ENGINE;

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

/** A program that a test started: its output and its end are events `happened`. An engine that a shell started keeps the output pipes of the shell, so the pipes close when that engine ends too. */
function track(child: ChildProcess) {
  started.add(child);
  child.stdout?.on("data", happen);
  child.stderr?.on("data", happen);
  child.on("exit", happen);
  child.on("close", happen);
  return child;
}

/** Starts the shell as the tests do: its window hidden, the app never in front (#316), a fresh data folder unless `env` names one. `{ BOSSYLIGHTS_HIDDEN_WINDOW: undefined }` starts it as a person does.
 * On the runner's display the window is visible unless `env` hides it, and shows the page of the run unless `env` names one.
 * `detached` starts it in a process group of its own, as a terminal does. `program` is the shell to start: it starts the engine that is beside its own file. */
function startShell(address = ADDRESS, env: Record<string, string | undefined> = {}, detached = false, program = programs().bossylights): Shell {
  const window = RUNNER_DISPLAY ? { BOSSYLIGHTS_UI: `${UI}/desk.html` } : { BOSSYLIGHTS_HIDDEN_WINDOW: "1" };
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

/** The app ends by itself, as after a normal quit. */
const endsWell = async (shell: Shell) => expect(await until("the app ends", () => shell.process.exitCode ?? shell.process.signalCode, (code) => code !== null)).toBe(0);

/** The library once the engine is past `Reading`: a slow read is no failure (#468). The wait is for the event "the library is read", with no limit. It ends when the engine ends. */
const libraryRead = (): Promise<Library> => api.pictureWhere(ADDRESS, ({ library }) => library !== "Reading").then(({ library }) => library);

// However the test ended: no window, no engine on the test port and no data folder are left.
test.afterEach(async () => {
  for (const child of started) await kill(child);
  started.clear();
  await endEngine();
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
      const command: Command = { SetOutput: { output: 16, kind, universes: [1], rate: "30" } };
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
    { id: 1, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } }, rate: "30", universes: [1] },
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
    expect(await send(ADDRESS, { SetOutput: { output: 16, kind, universes: [5], rate: "30" } })).toBe(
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
    // The app of a test gives its engine an OS2L link of its own: port 9996 and the name Bossylights stay free for the desk of the owner.
    const [engine] = await enginePids();
    expect(execFileSync("ps", ["-ww", "-o", "args=", "-p", String(engine)], { encoding: "utf8" })).toContain(`--os2l 127.0.0.1:0 --os2l-name Bossylights-test-${ADDRESS.split(":")[1]}`);
    // The shelf: fixtures/qlcplus, 1,782 files read, 5 modes refused (its README).
    expect(await libraryRead()).toEqual({ Read: { read: 1782, failed: 5 } });
    // The 70 FX scripts of fx-scripts/ and its 8 shapes, then 2 files that the operator puts in the data folder while the app runs: a new script, and one in place of a shipped script.
    const fxScripts = () => request(ADDRESS, "FxScripts");
    expect(await fxScripts()).toHaveProperty("FxScripts.scripts.length", 78);
    await mkdir(join(data, "fx-scripts"));
    const own = [{ file: "audiofire.js", name: "Operator fire" }, { file: "operator.js", name: "Operator wave" }];
    for (const { file, name } of own) await writeFile(join(data, "fx-scripts", file), `(function () { return { apiVersion: 3, name: "${name}", usesAudio: false, acceptColors: 1, properties: [], rgbMapStepCount: function () { return 1; }, rgbMapSetColors: function () {}, rgbMap: function (width, height) { return new Float32Array(width * height * 3); } }; })();`);
    const added = await fxScripts();
    expect(added).toHaveProperty("FxScripts.scripts.length", 79);
    expect(added).toHaveProperty("FxScripts.failures", []);
    expect(added).toMatchObject({ FxScripts: { scripts: expect.arrayContaining(own.map((script) => expect.objectContaining(script))) } });
    const projection = await fetch(`http://${ADDRESS}/engine/projection`);
    expect(await projection.json(), "the app gives the engine the own file of rules").toMatchObject({ errors: [{ line: 1 }] });
    // The operator selects Metrics for this session: the file of its log is in the data folder.
    expect(await request(ADDRESS, { SessionLog: { Choice: "Metrics" } })).toBe("Accepted");
    expect(await readdir(join(data, "session-logs")), "the app gives the engine a folder for the session logs").toEqual([expect.stringMatching(/^[0-9a-f]{16}\.jsonl$/)]);
    // The operator allows another number: the engine knows the limit from the shipped checks, and his number is in the data folder.
    expect(await request(ADDRESS, { Doctor: { Allow: { limit: "back-in", value: 3 } } } as unknown as Parameters<typeof request>[1]), "the app gives the engine the checks of Doctor").toBe("Accepted");
    expect(await readFile(join(data, "doctor", "own.rules"), "utf8"), "the app gives the engine a folder for Doctor").toMatch(/^allow back-in 3 /m);
    // No show-location yet: the engine keeps Show.bossylights beside it (docs/history/process/plans/398-slice-3.md, row B1).
    expect((await query(ADDRESS)).show).toBe("Kept");
    const patch: Command = { Patch: { name: "Wash", maker: "Generic", model: "Generic RGB", mode: "RGB", at } };
    expect(await send(ADDRESS, patch)).toHaveProperty("Patched");
    await lightUp();
    // The engine says which MIDI profiles it does not use, and uses the other one: Blackout is on while the first button below the pads is down, and ends when the USB cable goes.
    await said(first, `the MIDI profile ${join(profiles, "broken.json")} is not used: a number does not fit in its MIDI message`);
    for (const file of ["copy.json", "other.json"]) await said(first, `the MIDI profile ${join(profiles, file)} is not used: `);
    midi.adds((port, id) => api.addController(ADDRESS, port, id));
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
      const output: Command = { SetOutput: { output: 16, kind, universes: [1], rate: "30" } };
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
  /** Gives `text` to the page as its next press. */
  const tell = async (text: string) => {
    const page = (await until(`the window asks for the press of ${text}`, () => asked, (waiting) => waiting !== undefined))!;
    asked = undefined;
    page.end(text);
  };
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
        const label = name.match(/^close the window (.+)$/)?.[1];
        if (label) window.__TAURI_INTERNALS__.invoke("plugin:window|close", { label });
        [...document.querySelectorAll("button")].find((each) => each.textContent === name)?.click();
        ask();
      }, ask);
      ask();
    }`,
    /** Presses the button with the text `name` in the window. */
    press: tell,
    /** Closes the window as a person does. `label` is its name in the app: `main` or `visualizer`. */
    shut: (label: string) => tell(`close the window ${label}`),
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
  test(`an adopted engine ${what}: the app ${end === "force" ? "starts one engine when the port is free" : "starts no engine and ends"}`, { tag: ["@STAY-LIVE", "@ENGINE-START-AGAIN", "@DARK-QUIT"] }, async () => {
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
      expect(await until("the engine process ends", () => engine.exitCode ?? engine.signalCode, (code) => code !== null)).toBe(0);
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

      if (end !== "force") {
        await stop(engine, end);
        expect(await saysOfEnd()).toBe(`the engine on ${ADDRESS} stopped; the app does not start it again`);
        await endsWell(shell);
        expect(await until("the last frame is dark", () => device.levels([1]), (levels) => levels?.[0] === 0)).toEqual([0]);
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
      expect(await send(ADDRESS, { SetOutput: { output: 16, kind, universes: [1], rate: "30" } })).toBe(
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

/** How macOS shows the app of `pid`: its activation policy ("0" regular, with a Dock icon; "1" accessory, without), whether it is the frontmost app, how many of its windows are on screen, the size of each of its windows, also of a hidden one, and the size that each display has for a window. */
function macApp(pid: number) {
  const script = `ObjC.import("AppKit"); ObjC.import("CoreGraphics");
  function run(argv) {
    const pid = Number(argv[0]);
    const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
    const windows = (which) => ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(which, 0))).filter((w) => w.kCGWindowOwnerPID === pid);
    const size = ({ width, height }) => width + " x " + height;
    return JSON.stringify({
      policy: String(app.activationPolicy),
      frontmost: $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier === pid,
      onScreen: windows($.kCGWindowListOptionOnScreenOnly).length,
      sizes: windows($.kCGWindowListOptionAll).filter((w) => w.kCGWindowLayer === 0 && w.kCGWindowBounds.Width > 0).map((w) => size({ width: w.kCGWindowBounds.Width, height: w.kCGWindowBounds.Height })),
      displays: ObjC.unwrap($.NSScreen.screens).map((screen) => size(screen.visibleFrame.size)),
    });
  }`;
  return JSON.parse(execFileSync("osascript", ["-l", "JavaScript", "-e", script, String(pid)], { encoding: "utf8" })) as {
    policy: string;
    frontmost: boolean;
    onScreen: number;
    sizes: string[];
    displays: string[];
  };
}

// [who starts the window, the hook, what the page says, what macOS says]. #316: the tests' windows stay out of the owner's way.
const starts = [
  ["the tests start", "1", { visibility: "hidden", focus: "false" }, { policy: "1", frontmost: false, onScreen: 0 }],
  ["a person starts", undefined, { visibility: "visible", focus: "true" }, { policy: "0", frontmost: true, onScreen: 1 }],
] as const;
for (const [who, hook, page, mac] of starts) {
  test(`a window ${who}: ${page.visibility}, focus ${page.focus}, as large as the display`, { tag: "@f-shell" }, async ({ baseURL }) => {
    // A person's start takes the focus: on the owner's Mac that is what #316 removes, so it runs in CI only.
    test.skip(hook === undefined && !process.env.CI, "it would take the focus from the person at this computer");
    const window = await windowText();
    // No engine: what the window shows is all this test reads.
    const shell = startShell(NOWHERE, { BOSSYLIGHTS_UI: `${baseURL}/desk.html`, BOSSYLIGHTS_WINDOW_SCRIPT: window.script, BOSSYLIGHTS_HIDDEN_WINDOW: hook });
    try {
      // Linux CI runs on a display with no window manager: no window there gets the focus.
      const seen = hook === undefined && process.platform === "linux" ? { visibility: page.visibility } : page;
      const showing = await until("the window shows as asked", window.showing, (shown) => Object.entries(seen).every(([key, value]) => shown[key as keyof typeof shown] === value));
      expect(showing).toMatchObject(seen);
      if (process.platform !== "darwin") return;
      const { sizes, displays, ...app } = macApp(shell.process.pid!);
      expect(app).toEqual(mac);
      // The width and the height of the display without the menu bar and the Dock, in points. macOS gives some apps a hidden window of 500 x 500 too.
      expect(sizes.filter((size) => displays.includes(size)), `windows of ${sizes} on displays of ${displays}`).toHaveLength(1);
    } catch (cause) {
      throw new Error(`Shell output:\n${shell.said() || "(none)"}\n${window.status()}`, { cause });
    } finally {
      await kill(shell.process);
      await window.close();
    }
  });
}
