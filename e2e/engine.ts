// Each test starts its own engine on a free port and stops it at its end, so no test sees what another test left.
// Each engine opens its own copy of the garage rig (Q58): the engine saves each change into its show file.
// Each engine runs in virtual time: its time moves only for a request (1 engine frame) and for `clock.advance(ms)` (DESIGN 3.2).
// `npm run test:e2e -- --clock real` runs the same tests with the real-time clock (`scripts/e2e-run.mjs`).
import { type BrowserContext, expect, test as base } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, copyFileSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readSync } from "node:fs";
import { basename, delimiter, resolve } from "node:path";
import { createInterface } from "node:readline";
import type { OutputKind } from "../ui/src/engine-api.ts";
import { addController, closeQuestions, connect, controls, pictureWhere, query, send, type Connection } from "./api";
import { failureText, type Checked, type Recording, type Rig } from "./checks";
import { openMidi, type Midi } from "./controller";
import { openNetwork, type Network } from "./ddp";
import { frameLogIn, now, readFrames, timeFrames, untilWritten, type Frame } from "./frames";
import { programs } from "./programs";
import { recordRequests } from "./settled";
import { recordSteps } from "./steps";
import { waited } from "./waits";
import { unplugAll } from "./widget";
import { startSimulator, type Simulator } from "./wled";

export { expect } from "@playwright/test";

/** The show file of the garage rig. */
export const GARAGE = "e2e/garage.bossylights";

/** The clock of the engines of a test: virtual time, or the real-time clock. */
export type ClockMode = "virtual" | "real";

/** The time that the UI waits before it connects again, in milliseconds (`RETRY_MS` in `ui/src/engine.ts`). */
export const RETRY_MS = 1000;

/** The engine time of a test. */
export type Clock = {
  /**
   * Moves the engine time on by `ms` milliseconds, and the browser clock with it. In virtual time the engine runs the frames of the span
   * at full speed, in one request for the full span. After the reply each fake device of the test must have at least the count of new frames that its
   * outputs sent, and the first of these frames get their engine time `t` in the frame log. The advance waits for the frames of a device that is
   * plugged in, with no time limit. A device that is unplugged gets no frame: fewer frames fail the test, with the full span. A frame
   * after them comes from a press or a close during the span, after the reply of the engine: the next advance gives it its engine time.
   * The browser clock runs by the span in one step, after the engine frames of the full span: a test that needs a timer of the UI
   * to fire before an engine frame inside the span splits the advance at the time of the timer.
   * With `gone`, the advance goes on without the frames of that device, which the test unplugged: its name as the error of an advance gives it, for example "DMX USB Pro EN000001, not plugged".
   * With the real-time clock it waits `ms` milliseconds.
   */
  advance: (ms: number, gone?: string) => Promise<void>;
  /**
   * The time of the last engine frame, in the time of the frames (`timeOf` of `checks.ts`). In virtual time it is the engine time, and
   * each frame until then is in the frame log with its engine time. With the real-time clock it is the time now since 1970. `gone` is as in `advance`.
   */
  now: (gone?: string) => Promise<number>;
};

/** The patch and the outputs of the engine of a test at each mark, for the checks over time (`checks.ts`). */
export type Recorder = {
  /**
   * Keeps the patch, the channels of each fixture and the universes of each output of the picture of the engine now. They hold from
   * `clock.now()`: the engine time of the last engine frame, which made the picture. Mark directly after the change of the test, in the UI
   * or on a connection that stays open. The close of a connection that holds Blackout runs 1 engine frame: a frame between the change and the mark has the new
   * patch, but the checks read it with the rig before the mark.
   */
  mark: () => Promise<void>;
  /** Each frame of the test until now, and each mark. */
  read: () => Recording;
};

/** What `POST /test/advance` answers: for each output and each device that it sent to since the last answer, the engine time of each frame. */
type Advanced = { now: number; outputs: { output: number; kind: OutputKind | null; times: number[] }[] };

/** A fake device: its name in the frame log, and whether it is plugged in now. A device that is not plugged in gets no frame. */
type Device = { name: string; plugged: boolean };

/**
 * The fake device of `kind` (`ddp.ts`, `widget.ts`), or undefined when a network output sends to an address that is not
 * a device of `network`. A DMX USB Pro is the adapter with that serial number in the folder `adapters`, or the one at that place in it.
 */
function deviceOf(kind: OutputKind, adapters: string, network: Network): Device | undefined {
  if (!("DmxUsbPro" in kind)) {
    const { address } = "Ddp" in kind ? kind.Ddp : kind.ArtNet;
    const name = network.names().find((name) => name === `ddp ${address}`);
    return name === undefined ? undefined : { name, plugged: network.plugged().includes(name) };
  }
  // The picture has the number of the adapter. The answer of `/test/advance` has the kind as the show has it, with the serial number.
  const adapter = kind.DmxUsbPro.adapter as number | string;
  const listed = readdirSync(adapters).sort();
  const serial = typeof adapter === "string" ? adapter : listed[adapter - 1];
  return serial === undefined || !listed.includes(serial) ? { name: `DMX USB Pro ${adapter}, not plugged`, plugged: false } : { name: `usb-pro ${serial}`, plugged: true };
}

/** For each device in the frame log `log`: the count of its frames. */
const countsIn = (log: string): Map<string, number> => readFrames(log).reduce((counts, { device }) => counts.set(device, (counts.get(device) ?? 0) + 1), new Map<string, number>());

/**
 * Gives the function that answers, for each device in the frame log `log`, the count of its frames.
 * The log only grows, so each call reads only the whole lines that came after the last call.
 */
function frameCounter(log: string): () => Map<string, number> {
  const counts = new Map<string, number>();
  let read = 0;
  return () => {
    if (!existsSync(log)) return new Map(counts);
    const file = openSync(log, "r");
    try {
      const text = Buffer.alloc(fstatSync(file).size - read);
      readSync(file, text, 0, text.length, read);
      const end = text.lastIndexOf("\n") + 1;
      for (const line of text.subarray(0, end).toString("utf8").split("\n").filter((line) => line !== "")) {
        const { device, received } = JSON.parse(line) as { device: string; received?: number };
        if (received !== undefined) counts.set(device, (counts.get(device) ?? 0) + 1);
      }
      read += end;
    } finally {
      closeSync(file);
    }
    return new Map(counts);
  };
}

/**
 * The clock of the engine at `address` in virtual time. Its frames get their engine time in the frame log `log`.
 * `before` gives for each device the count of its frames that came before this engine started, from another engine.
 */
function virtualClock(address: string, context: BrowserContext, adapters: string, network: Network, log: string, before = new Map<string, number>()): Clock {
  /** For each device: how many of its frames have their engine time, or came from another engine. */
  const timed = new Map(before);
  const counted = frameCounter(log);
  const run = async (ms: number, gone?: string) => {
    const reply = await waited("answer", () => fetch(`http://${address}/test/advance`, { method: "POST", body: String(ms) }));
    if (!reply.ok) throw new Error(`the engine did not advance ${ms} ms: ${await reply.text()}`);
    const { now, outputs }: Advanced = await reply.json();
    /** For each fake device: if it is plugged in, the outputs that sent to it, and the engine time of each frame that they sent, in order. */
    const sent = new Map<string, { plugged: boolean; outputs: number[]; times: number[] }>();
    for (const { output, kind, times } of outputs) {
      if (kind === null) throw new Error(`output ${output} got ${times.length} frames, but it has no device`);
      const device = deviceOf(kind, adapters, network);
      if (device === undefined) continue;
      const to = sent.get(device.name) ?? { plugged: device.plugged, outputs: [], times: [] };
      sent.set(device.name, { plugged: device.plugged, outputs: [...to.outputs, output], times: [...to.times, ...times].sort((a, b) => a - b) });
    }
    if (gone !== undefined) sent.delete(gone);
    /**
     * Each device with fewer new frames in the frame log than the engine sent to it. A device gets the frames of the engine in order. A new frame
     * after these is the frame of a press or a close that came after the reply: the next part gives it its engine time.
     */
    const wrong = () => {
      const got = counted();
      return [...sent]
        .map(([device, sent]) => ({ device, got: (got.get(device) ?? 0) - (timed.get(device) ?? 0), sent }))
        .filter(({ got, sent }) => got < sent.times.length);
    };
    // A device that is plugged in gets each frame that the engine sent, and writes it into the frame log. Only a device that is not plugged in stays short.
    await untilWritten(log, () => wrong().every(({ sent }) => !sent.plugged));
    const off = wrong();
    if (off.length > 0) {
      const of = `of the engine time from ${now - ms} ms to ${now} ms`;
      throw new Error(off.map(({ device, got, sent }) => `output ${sent.outputs.join(", ")} (${device}) got ${got} of ${sent.times.length} frames ${of}`).join("; "));
    }
    for (const [device, { times }] of sent) {
      const before = timed.get(device) ?? 0;
      timeFrames(log, device, before + 1, times);
      timed.set(device, before + times.length);
    }
    await context.clock.runFor(ms);
    return now;
  };
  return {
    advance: async (ms, gone) => {
      await run(ms, gone);
    },
    // An advance of 0 ms runs no engine frame. It gives the frames since the last advance, and the engine time.
    now: (gone) => run(0, gone),
  };
}

/** The real-time clock. */
const realClock: Clock = { advance: (ms) => new Promise((later) => setTimeout(later, ms)), now: async () => now() };

/** The marks of the engine at `connection`, at the time of `clock`, and the frames that `frames` gives. */
function recorder(connection: Connection, clock: Clock, adapters: string, network: Network, frames: () => Frame[]): Recorder {
  const rigs: Rig[] = [];
  return {
    mark: async () => {
      const picture = await query(connection);
      const t = await clock.now();
      const fixtures = await Promise.all(
        picture.patch.map(async ({ fixture, name }) => ({
          name,
          // Cell `k` of a run of cells adds `k * stride` to each address of the first cell.
          channels: (await controls(connection, fixture)).flatMap(({ count, stride, channels }) =>
            Array.from({ length: count }, (_, k) => channels.map(({ name, channel }) => ({ name, universe: channel.universe, address: channel.address + k * stride }))).flat(),
          ),
        })),
      );
      const outputs = picture.project.outputs.flatMap((output, at) => {
        const rate = picture.state.outputs[at]?.rate;
        if (!output || !("Kind" in output) || !rate) return [];
        const device = deviceOf(output.Kind.kind, adapters, network)?.name;
        return device === undefined ? [] : [{ output: at + 1, device, universes: output.Kind.universes, rate: Number(rate) }];
      });
      rigs.push({ t, fixtures, outputs });
    },
    read: () => ({ frames: frames(), rigs: [...rigs] }),
  };
}

/** A name for the Bonjour service of one engine of a test: its own, so that it is not the name of the desk of the owner (Bossylights) and not the name of another engine (VDJ-OS2L-LINK). */
export const newOs2lName = () => `Bossylights-test-${randomUUID()}`;

/**
 * The flags that give an engine of a test its own OS2L link (VDJ-OS2L-LINK, `decisions/beat-audio-and-song.md`): a free TCP port, which the system gives, and the Bonjour name `name`.
 * The desk of the owner keeps port 9996 and the name Bossylights, so it can run with VirtualDJ during a test run: that VirtualDJ does not find the engine of a test (`e2e/local-only/dns-sd`). In virtual time no engine opens a socket.
 */
export const os2lFlags = (name = newOs2lName()) => ["--os2l", "127.0.0.1:0", "--os2l-name", name];

/** How long the test report waits for the load report of an engine, in milliseconds. An engine that does not answer has no load report, and the test does not fail. */
const LOAD_MS = 10_000;

/** Gives the load report of the engine at `address` (`GET /load`, A 185) to the test report, if the engine still answers. */
async function keepLoad(address: string) {
  const load = await fetch(`http://${address}/load`, { signal: AbortSignal.timeout(LOAD_MS) }).then((answer) => answer.text()).catch(() => undefined);
  if (load) await base.info().attach("load", { body: load, contentType: "application/json" });
}

/** Removes each output of the engine at `desk`, and gives the name of the fake device of each one that is plugged in. */
async function removeOutputs(desk: Connection, adapters: string, network: Network): Promise<string[]> {
  const devices: string[] = [];
  for (const [at, output] of (await query(desk)).project.outputs.entries()) {
    if (!output) continue;
    const reply = await send(desk, { RemoveOutput: { output: at + 1 } });
    if (reply !== "Accepted") throw new Error(`an engine of the test did not remove output ${at + 1}: ${JSON.stringify(reply)}`);
    const device = "Kind" in output ? deviceOf(output.Kind.kind, adapters, network) : undefined;
    if (device?.plugged) devices.push(device.name);
  }
  return devices;
}

/** True when the last frame of each device of `devices` in the frame log `log` has no engine time: it is the dark frame of the last removed output that sent to the device. A device with no frame gets none. */
function endedDark(log: string, devices: string[]): boolean {
  const all = readFrames(log);
  return devices.every((device) => all.filter((frame) => frame.device === device).at(-1)?.t === undefined);
}

/**
 * Starts the engine program on a show file or with the show locator of a test. It gives the address once the engine has opened the show and read the fixture library, the process id `pid`, `stop`, which ends it by force as a crash does (a SIGTERM is a log out), and `ended`, which ends with the engine.
 * With the folder `midi` the engine finds the MIDI controllers of the test (`controller.ts`). With no folder it opens no MIDI port. A MIDI profile in the folder `midiProfiles` replaces the built-in profile with its name.
 * The file `engineRules` is the own file of the rules of the view Engine (`--engine-rules`), and the file `controls` has the own lines of the fixture controls (`--controls`, ALL-FADERS).
 * The engine has the FX scripts of `fx-scripts/`, as the app gives them, and those of the folder `ownFxScripts` of the operator (`--own-fx-scripts`).
 * In the folder `sessionLogs` the engine writes the file of each session log (`--session-logs`). `environment` has more variables of the computer for the engine.
 * With the folder `doctor` the engine has Doctor: it reads the checks of the folder `doctorChecks` (`--doctor-checks`), by default those of `doctor/`, as the app gives them, and keeps the results and the limits of the operator in this folder (`--doctor`). With no folder it has no Doctor. With `build` it names this commit as its build (`--build`), as the app gives it.
 * With `largestFile` the disk refuses each write that makes a file of the engine larger than this, in KiB.
 * With the file `log` the engine writes its log into this file.
 * In the folder `copies` the engine keeps the copies of each show (SHOW-COPIES). With no folder it keeps none.
 * The engine has 8 universes, as the largest rig (Q7). With the real-time clock it listens for VirtualDJ on a free port and announces the name `os2lName`.
 */
export async function start(program: string, show: string | { locator: string }, adapters: string, network: Network, clockMode: ClockMode, os2lName = newOs2lName(), { listen = "127.0.0.1:0", fixtures = "crates/rig/tests/definitions", midi, midiProfiles, songData, copies, engineRules, controls, sessionLogs, environment, ownFxScripts, doctor, doctorChecks = "doctor", build, largestFile, log }: { listen?: string; fixtures?: string; midi?: string; midiProfiles?: string; songData?: string; copies?: string; engineRules?: string; controls?: string; sessionLogs?: string; environment?: Record<string, string>; ownFxScripts?: string; doctor?: string; doctorChecks?: string; build?: string; largestFile?: number; log?: string } = {}) {
  const source = typeof show === "string" ? ["--show", show] : ["--show-locator", show.locator];
  const limited = largestFile === undefined ? [] : ["sh", "-c", `trap "" XFSZ; ulimit -f ${largestFile}; exec "$0" "$@"`];
  const [command, ...before] = [...limited, program];
  const engine = spawn(command, [...before, ...(clockMode === "virtual" ? ["--clock", "virtual"] : os2lFlags(os2lName)), "--listen", listen, "--universes", "8", "--fixtures", fixtures, "--fx-scripts", "fx-scripts", ...(ownFxScripts === undefined ? [] : ["--own-fx-scripts", ownFxScripts]), ...(midiProfiles === undefined ? [] : ["--midi-profiles", midiProfiles]), ...(songData === undefined ? [] : ["--song-data", songData]), ...(copies === undefined ? [] : ["--copies", copies]), ...(engineRules === undefined ? [] : ["--engine-rules", engineRules]), ...(controls === undefined ? [] : ["--controls", controls]), ...(sessionLogs === undefined ? [] : ["--session-logs", sessionLogs]), ...(doctor === undefined ? [] : ["--doctor-checks", doctorChecks, "--doctor", doctor]), ...(build === undefined ? [] : ["--build", build]), ...source], {
    stdio: ["ignore", "pipe", log === undefined ? "inherit" : openSync(log, "a")],
    env: { ...process.env, PATH: `${resolve("e2e/local-only")}${delimiter}${process.env.PATH}`, ...environment, BOSSYLIGHTS_TEST_ADAPTERS: adapters, BOSSYLIGHTS_TEST_BROADCAST: network.broadcast, ...(midi !== undefined && { BOSSYLIGHTS_TEST_MIDI: midi }) },
  });
  const ended = new Promise((exited) => engine.on("exit", exited));
  // A test that reaches its time limit before the engine listens never calls `stop`.
  const kill = () => engine.kill("SIGKILL");
  process.once("exit", kill);
  void ended.then(() => process.off("exit", kill));
  const address = await waited("start", () => new Promise<string>((listening, failed) => {
    ended.then((code) => failed(new Error(`the engine ended with code ${code} before it listened`)));
    createInterface({ input: engine.stdout! }).on("line", (line) => {
      const found = /listening on http:\/\/(\S+),/.exec(line);
      if (found) listening(found[1]);
    });
  }));
  await pictureWhere(address, ({ library }) => library !== "Reading");
  const stop = async () => {
    await keepLoad(address);
    closeQuestions(address);
    kill();
    await ended;
  };
  return { address, pid: engine.pid!, stop, ended };
}

/** The frames that the fake devices got until now, and the frame log `log` that they write into: a test waits for the event "a device wrote a frame" with `afterFrames(frames.log, ...)`. */
export type Frames = (() => Frame[]) & { log: string };

export const test = base.extend<
  {
    clockMode: ClockMode;
    pictures: boolean;
    os2lName: string;
    show: string;
    songData: string | undefined;
    library: string | undefined;
    engineRules: string | undefined;
    ownControls: string | undefined;
    sessionLogs: string | undefined;
    environment: Record<string, string> | undefined;
    ownFxScripts: string | undefined;
    doctor: string | undefined;
    doctorChecks: string;
    build: string | undefined;
    largestFile: number | undefined;
    engine: string;
    openShow: (show: string, options?: { fixtures?: string; songData?: string; log?: string }) => Promise<string>;
    reopen: (show: string, controls?: string) => Promise<{ engine: string; clock: Clock; recording: Recorder }>;
    adapters: string;
    network: Network;
    wled: (columns: number, rows: number) => Promise<Simulator | undefined>;
    midi: Midi;
    own: { address: string; pid: () => number; end: () => Promise<void>; startAgain: (midiProfiles?: string) => Promise<void> };
    frames: Frames;
    clock: Clock;
    recording: Recorder;
    check: (checked: Checked) => void;
  },
  { program: string }
>({
  /** The clock of the engines of the test. `--clock real` of `scripts/e2e-run.mjs` makes the real-time clock the default. */
  clockMode: [(process.env.BOSSYLIGHTS_CLOCK as ClockMode | undefined) ?? "virtual", { option: true }],
  /** A report run takes a picture of each step (`--pictures` of `scripts/e2e-run.mjs`, Q59). The other runs take none. */
  pictures: [process.env.BOSSYLIGHTS_PICTURES === "on", { option: true }],
  /** The Bonjour name that the engine of this test announces for VirtualDJ with the real-time clock (VDJ-OS2L-LINK). Its port is free: the system gives it. */
  os2lName: async ({}, use) => use(newOs2lName()),
  /** The browser of this worker after its first animation frame. Its graphics process is a new program, and a busy computer starts it late: no press of a test waits for that. */
  browser: [
    async ({ browser }, use) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.evaluate(() => new Promise(requestAnimationFrame));
      // The page closes before its context: a failed test keeps a picture of each page that a context closes.
      await page.close();
      await context.close();
      await use(browser);
    },
    { scope: "worker" },
  ],
  /** The engine program, built one time before the workers start (`programs.ts`). */
  program: [async ({}, use) => use(programs()["bossylights-engine"]), { scope: "worker" }],
  /**
   * The folder of the DMX USB Pro adapters that this test's engine finds, empty at the start (`widget.ts`).
   * A debug build of the engine reads `BOSSYLIGHTS_TEST_ADAPTERS` and finds only the entries of this folder, never a USB adapter.
   * The name of an entry is the USB serial number of the adapter. The entry is a link to its port, a pseudo terminal.
   * The folder is in the output folder of the test, so each adapter writes into the frame log of the test.
   * At the end of the test, also when the test fails, each adapter that the test plugged stops, plugged and not unplugged (ADAPTER-STOP).
   */
  adapters: async ({}, use, testInfo) => {
    const adapters = testInfo.outputPath("adapters");
    mkdirSync(adapters, { recursive: true });
    await use(adapters);
    await unplugAll(adapters);
  },
  /**
   * The network of the DDP devices that this test's engine finds, with no device at the start (`ddp.ts`).
   * A debug build of the engine reads `BOSSYLIGHTS_TEST_BROADCAST` and sends its DDP discovery query only to this address,
   * never to the broadcast address of a network interface. Each device answers from its own IP address.
   */
  network: async ({}, use, testInfo) => {
    const network = await openNetwork(frameLogIn(testInfo.outputPath()));
    await use(network);
    await network.close();
  },
  /** Starts the WLED simulator (`wled.ts`), which ends with the test. It gives none in a run with no `WLED_SIMULATOR`, the folder with the source of the simulator. */
  wled: async ({}, use) => {
    const source = process.env.WLED_SIMULATOR;
    const started: Simulator[] = [];
    await use(async (columns, rows) => {
      if (source !== undefined) started.push(await startSimulator(source, columns, rows));
      return started.at(-1);
    });
    for (const simulator of started) await simulator.stop();
  },
  /**
   * The MIDI ports that this test's engine finds, with no controller at the start (`controller.ts`).
   * A debug build of the engine reads `BOSSYLIGHTS_TEST_MIDI` and opens only the ports of this folder, never a real MIDI controller.
   * A test that waits for an LED until its limit tells which LEDs were on.
   */
  midi: async ({}, use, testInfo) => {
    const midi = openMidi();
    await use(midi);
    const shows = await midi.close();
    if (testInfo.status === "timedOut" && shows.length > 0) throw new Error(`the MIDI controller at the end of the test: ${shows.join(", ")}`);
  },
  /** Each frame that the DDP devices and the DMX USB Pro adapters of this test got until now, from its frame log (`frames.ts`). */
  frames: async ({}, use, testInfo) => {
    const log = frameLogIn(testInfo.outputPath());
    await use(Object.assign(() => readFrames(log), { log }));
  },
  /** This test's copy of the garage rig. Its engine saves each change into it. */
  show: async ({}, use, testInfo) => {
    const show = testInfo.outputPath("garage.bossylights");
    copyFileSync(GARAGE, show);
    await use(show);
  },
  /** The folder that each engine of the test reads the song data below (`--song-data`, SONG-DATA). By default it has none. */
  songData: async ({}, use) => use(undefined),
  /** The folder of the fixture library. By default the engine reads the definitions of the tests. */
  library: async ({}, use) => use(undefined),
  /** The own file of the rules of the view Engine. By default the engine has none. */
  engineRules: async ({}, use) => use(undefined),
  /** The file with the own lines of the fixture controls (ALL-FADERS). By default the engine has only its own lines. */
  ownControls: async ({}, use) => use(undefined),
  /** The folder of the session logs. By default the engine has none. */
  sessionLogs: async ({}, use) => use(undefined),
  /** More variables of the computer for the engine. By default it has only those of the test run. */
  environment: async ({}, use) => use(undefined),
  /** The folder of the FX scripts of the operator. By default he has none. */
  ownFxScripts: async ({}, use) => use(undefined),
  /** The folder of Doctor for the results and the limits of the operator. By default the engine has no Doctor. */
  doctor: async ({}, use) => use(undefined),
  /** The folder with the checks of Doctor. By default those of the app. */
  doctorChecks: async ({}, use) => use("doctor"),
  /** The commit that the engine names as its build (`--build`). By default the engine is a development build. */
  build: [undefined, { option: true }],
  /** The largest file that the disk takes from the engine, in KiB. By default the disk has no such limit. */
  largestFile: [undefined, { option: true }],
  /** This test's engine. `pid` is the process id of the engine that runs now. `end` ends it by force, as after a crash. After that or after the request Stop, `startAgain` waits for its end and starts it again, at the same address and with the same show file, devices and MIDI ports. The new engine has the MIDI profiles of the folder `midiProfiles`. */
  own: async ({ program, adapters, network, midi, show, clockMode, os2lName, songData, library, engineRules, ownControls, sessionLogs, environment, ownFxScripts, doctor, doctorChecks, build, largestFile }, use, testInfo) => {
    // The project `theatre` runs each test with the tag @BOTH-RIGS. Without the `test` of `rigs.ts` it would pass on the garage rig a second time.
    if (testInfo.project.name === "theatre") expect(basename(show), "A test with the tag @BOTH-RIGS takes `test` from e2e/rigs.ts, so its engine opens the theatre rig").toBe("theatre.bossylights");
    const launch = (listen?: string, midiProfiles?: string) => start(program, show, adapters, network, clockMode, os2lName, { listen, fixtures: library, midi: midi.folder, midiProfiles, songData, engineRules, controls: ownControls, sessionLogs, environment, ownFxScripts, doctor, doctorChecks, build, largestFile });
    let running = await launch();
    const { address } = running;
    midi.adds((port, id) => addController(address, port, id));
    await use({
      address,
      pid: () => running.pid,
      end: () => running.stop(),
      startAgain: async (midiProfiles) => {
        await running.ended;
        running = await launch(address, midiProfiles);
      },
    });
    await running.stop();
  },
  /** The address of this test's engine, once it has opened the garage rig and read the fixture library. */
  engine: async ({ own }, use) => use(own.address),
  /** Opens a show file in a new engine, as the desk opens it at its start, and gives the address of that engine. The engine reads the fixture library from the folder `fixtures`. Each of these engines stops at the end of the test. */
  openShow: async ({ program, adapters, network, clockMode, songData, ownFxScripts }, use) => {
    const engines: Array<Awaited<ReturnType<typeof start>>> = [];
    await use(async (show, options) => {
      const engine = await start(program, show, adapters, network, clockMode, undefined, { songData, ownFxScripts, ...options });
      engines.push(engine);
      return engine.address;
    });
    for (const engine of engines) await engine.stop();
  },
  /**
   * Opens a show file in a new engine, as the desk opens it at its start, for the checks over time. It gives the address of that engine, its clock and its recording.
   * First each engine before it, the engine of the test and each one that this function opened, stops its outputs: it removes each output, and each frame that it listed is then in the frame log with its engine time.
   * A removed output sends one more frame, the dark one (OUTPUT-REMOVE). It comes after the answer of the engine, and the engine does not list it, so it has no engine time. In virtual time the new engine starts after these frames.
   * So the devices get only the frames of the new engine, and its recording has only these frames. Each of these engines stops at the end of the test.
   */
  reopen: async ({ program, adapters, network, clockMode, engine, clock, context, frames, songData, sessionLogs, ownFxScripts }, use, testInfo) => {
    const opened: Array<{ stop: () => Promise<void>; connection: Connection; clock: Clock }> = [];
    await use(async (show, controls) => {
      const desk = await connect(engine);
      const dark: string[] = [];
      try {
        for (const connection of [desk, ...opened.map(({ connection }) => connection)]) dark.push(...(await removeOutputs(connection, adapters, network)));
      } finally {
        desk.close();
      }
      for (const each of [clock, ...opened.map(({ clock }) => clock)]) await each.now();
      const log = frameLogIn(testInfo.outputPath());
      if (clockMode === "virtual") await untilWritten(log, () => endedDark(log, dark));
      const [before, first] = [countsIn(log), frames().length];
      const started = await start(program, show, adapters, network, clockMode, undefined, { songData, controls, sessionLogs, ownFxScripts });
      const connection = await connect(started.address);
      const own = clockMode === "real" ? realClock : virtualClock(started.address, context, adapters, network, log, before);
      opened.push({ stop: started.stop, connection, clock: own });
      return { engine: started.address, clock: own, recording: recorder(connection, own, adapters, network, () => frames().slice(first)) };
    });
    for (const { stop, connection } of opened) {
      connection.close();
      await stop();
    }
  },
  /** The browser context, and so `page`. Each action of the operator on a page of it is a step of the test report (Q59), in operator words. */
  context: async ({ context, engine, pictures }, use, testInfo) => {
    await recordRequests(context);
    const steps = await recordSteps(context, engine, testInfo, pictures);
    await use(steps.context);
    await testInfo.attach("steps", { body: JSON.stringify(await steps.end()), contentType: "application/json" });
  },
  /**
   * The engine time of this test's engine, and the browser clock with it (`Clock`). In virtual time the browser clock is at 0 and stands still between the calls of the test:
   * it pauses at once after the install, and only `advance` moves it. A page that opens later is paused too. The browser clock does not read the real time.
   */
  clock: async ({ engine, context, adapters, network, clockMode }, use, testInfo) => {
    if (clockMode === "real") return use(realClock);
    // The clock of a page that is open already runs between the two calls, and `pauseAt` refuses a time in the past.
    await context.clock.install({ time: -60_000 });
    await context.clock.pauseAt(0);
    await use(virtualClock(engine, context, adapters, network, frameLogIn(testInfo.outputPath())));
  },
  /** The frames of this test and the marks of the patch and the outputs of its engine (`Recorder`). */
  recording: async ({ engine, adapters, network, frames, clock }, use) => {
    // One connection for all marks of the test: its requests run no engine frame, so a mark does not change the frames of the test.
    const connection = await connect(engine);
    await use(recorder(connection, clock, adapters, network, frames));
    connection.close();
  },
  /** Gives each check of this test (`checks.ts`) to the report. A check with a failure fails the test. */
  check: async ({}, use, testInfo) => {
    const checks: Checked[] = [];
    await use((checked) => {
      checks.push(checked);
      expect(checked.failures.length, failureText(checked)).toBe(0);
    });
    if (checks.length > 0) await testInfo.attach("checks", { body: JSON.stringify(checks), contentType: "application/json" });
  },
});
