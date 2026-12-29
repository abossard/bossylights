import { expect, GARAGE, os2lFlags, test } from "../engine";
import { spawn, type ChildProcess } from "node:child_process";
import { createSocket } from "node:dgram";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pictureWhere, query, request, sent } from "../api";
import type { Network } from "../ddp";
import { programmerOf, useLayout } from "../layout";
import { programs } from "../programs";
import { rustFiles } from "../rust-tests";
import { afterEngine } from "../settled";

// UNIVERSE-DEFAULT (Q7): the engine program and the desktop app start an engine with 8 universes when no one asks for another number.
// Each program starts with no `--universes` on the garage rig with the Mover at 8/401, as the rig of Q7 needs. The engine has 8 universes of 512 channels,
// and it opens the show file. The Outputs layout shows U1 to U8. The operator adds a DDP output for universes 1 to 8, selects the Mover, and sets its Intensity to 100%.
// The debug mode of the output sends 8 universes, and only the channels of the Mover are not 0: the Spot dimmer and the Wash dimmer at 255, and the rest value of 5.
// A DDP output for universe 9 is refused, and the output list stays as it was.
// The default is one constant in `engine-core`: no other source of the programs and no Rust test names another number.

/** The number of universes that each program must start with, and the number of channels of each. */
const UNIVERSES = 8;
const CHANNELS = 512;

/** The garage rig with the Mover at universe 8, address 401. */
type Show = { patch: Array<{ name: string; at: { universe: number; address: number } }> } & Record<string, unknown>;
const moverAtUniverse8 = (show: Show): Show => ({ ...show, patch: show.patch.map((entry) => (entry.name === "Mover" ? { ...entry, at: { universe: UNIVERSES, address: 401 } } : entry)) });

/** The DMX channels of the Mover that are not 0 when its Intensity is 100%: the Spot dimmer and the Wash dimmer, and the rest value of the Mover. */
const MOVER_AT_FULL = ["8/406 255", "8/414 255", "8/421 5"];

/** A started program: the address of its engine, and its stop. */
type Started = { address: string; stop: () => Promise<void> };
type Place = { show: string; folder: string; adapters: string; network: Network };

/** The engine of a started program, once its show is open and it has read the fixture library: it waits for the event "the library is read". */
async function opened(address: string): Promise<string> {
  const { library } = await pictureWhere(address, ({ library }) => library !== "Reading");
  expect(library, "the engine reads the fixture library").not.toBe("Reading");
  return address;
}

/** A free port on this computer. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((closed) => server.close(() => closed()));
  return port;
}

/** Waits until the process `child` has ended. */
const exited = (child: ChildProcess) => (child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise((done) => child.once("exit", done)));

/** The programs, with no `--universes`. Each one runs in the environment of the test: its page may open the API, and no USB adapter or network is searched. */
const APPS: Array<{ name: string; start: (place: Place) => Promise<Started> }> = [
  {
    name: "the engine program",
    start: async ({ show, adapters, network }) => {
      const engine = spawn(programs()["bossylights-engine"], ["--listen", "127.0.0.1:0", ...os2lFlags(), "--fixtures", "crates/rig/tests/definitions", "--show", show], {
        stdio: ["ignore", "pipe", "inherit"],
        env: { ...process.env, BOSSYLIGHTS_TEST_ADAPTERS: adapters, BOSSYLIGHTS_TEST_BROADCAST: network.broadcast },
      });
      const ended = exited(engine);
      const address = await new Promise<string>((listening) => {
        createInterface({ input: engine.stdout! }).on("line", (line) => {
          const found = /listening on http:\/\/(\S+),/.exec(line);
          if (found) listening(found[1]);
        });
      });
      await opened(address);
      return { address, stop: async () => { engine.kill(); await ended; } };
    },
  },
  {
    name: "the desktop app",
    start: async ({ show, folder, adapters, network }) => {
      const data = join(folder, "data");
      mkdirSync(data, { recursive: true });
      copyFileSync(show, join(data, "Show.bossylights"));
      const address = `127.0.0.1:${await freePort()}`;
      const shell = spawn(programs().bossylights, [], {
        env: { ...process.env, BOSSYLIGHTS_ENGINE: address, BOSSYLIGHTS_HIDDEN_WINDOW: "1", BOSSYLIGHTS_DATA_DIR: data, BOSSYLIGHTS_TEST_ADAPTERS: adapters, BOSSYLIGHTS_TEST_BROADCAST: network.broadcast },
        stdio: ["ignore", "ignore", "pipe"],
      });
      // The app listens when its engine answers: the app says so, or it ends first.
      await new Promise<void>((started, failed) => {
        exited(shell).then(() => failed(new Error("the desktop app ended before it started its engine")));
        createInterface({ input: shell.stderr! }).on("line", (line) => line.includes(`started the engine on ${address}`) && started());
      });
      await opened(address);
      // The engine of the app has a process group of its own: ending the app leaves it, so the test stops it.
      return {
        address,
        stop: async () => {
          shell.kill("SIGKILL");
          await exited(shell);
          const ended = new Promise<void>((done) => {
            const socket = new WebSocket(`ws://${address}/api`);
            socket.onclose = () => done();
          });
          await request(address, "Stop");
          await ended;
          expect(await fetch(`http://${address}/health`).then(() => true, () => false), "the engine stops").toBe(false);
        },
      };
    },
  },
];

/** The program that the engine of the test is, and its show: the garage rig with the Mover at 8/401. */
const it = test.extend<{ app: string }>({
  app: [APPS[0].name, { option: true }],
  show: async ({}, use, testInfo) => {
    const show = testInfo.outputPath("garage.bossylights");
    writeFileSync(show, JSON.stringify(moverAtUniverse8(JSON.parse(readFileSync(GARAGE, "utf8")))));
    await use(show);
  },
  engine: async ({ app, show, adapters, network }, use, testInfo) => {
    const started = await APPS.find(({ name }) => name === app)!.start({ show, folder: testInfo.outputPath(), adapters, network });
    await use(started.address);
    await started.stop();
  },
});

/** For `output`: the count of universes that its debug mode sends, the first one, and each channel that is not 0 as "universe/address value". */
async function levels(engine: string, output: number) {
  const { universes: [[first]], bytes } = await sent(engine, output);
  return {
    first,
    universes: bytes.length / CHANNELS,
    lit: bytes.flatMap((value, at) => (value === 0 ? [] : [`${first + Math.floor(at / CHANNELS)}/${(at % CHANNELS) + 1} ${value}`])),
  };
}

for (const { name } of APPS) {
  it.describe(name, () => {
    it.use({ app: name });
    it(`start ${name} with no number of universes: it has 8 universes, and a DDP output for universes 1 to 8 sends the Mover at 8/406 in the debug mode, and universe 9 is refused`, { tag: ["@UNIVERSE-DEFAULT", "@WORKFLOW-WAITS"] }, async ({ page, engine: ENGINE }) => {
      // The engine of the program: 8 universes of 512 channels in the picture and in its frame, and it keeps the show file with the Mover at universe 8.
      const picture = await query(ENGINE);
      expect(picture.universes.map((universe) => universe.length)).toEqual(Array(UNIVERSES).fill(CHANNELS));
      expect(picture.frame.map((universe) => universe.length)).toEqual(Array(UNIVERSES).fill(CHANNELS));
      expect(picture.show).toBe("Kept");

      const udp = createSocket("udp4");
      await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
      const to = `127.0.0.1:${udp.address().port}`;
      try {
        await page.goto(`/?engine=ws://${ENGINE}/api`);
        await expect(page.getByTestId("status")).toHaveText("connected");

        // The Outputs layout opens the show: its autosave is on, and the view of the frame has the grids U1 to U8, and no other.
        await useLayout(page, "Outputs");
        await expect(page.getByRole("region", { name: "Show file" }).getByRole("status")).toHaveText("Autosave on");
        await expect(page.getByTestId("frame").locator(".frame-name")).toHaveText(Array.from({ length: UNIVERSES }, (_, at) => `U${at + 1}`));

        // Add a DDP output with first universe 1 and 8 universes, and open its debug mode. Each channel is 0, but the Mover sends its rest value 5 at 8/421.
        const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
        await addOutput.getByRole("radio", { name: "DDP" }).click();
        await addOutput.getByLabel("IP address", { exact: true }).fill(to);
        await addOutput.getByLabel("First universe", { exact: true }).fill("1");
        await addOutput.getByLabel("Number of universes", { exact: true }).fill(String(UNIVERSES));
        await addOutput.getByRole("button", { name: "Add output" }).click();
        const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
        await expect(line).toHaveCount(1);
        await line.getByRole("button", { name: "Debug" }).click();
        const debug = line.locator('[data-testid^="debug-"]');
        await expect(debug).toHaveCount(1);
        const output = Number((await debug.getAttribute("data-testid"))?.slice("debug-".length));
        expect(Number.isInteger(output) && output >= 1).toBe(true);
        await afterEngine(() => levels(ENGINE, output)).toEqual({ first: 1, universes: UNIVERSES, lit: ["8/421 5"] });
        await expect(debug.locator("[data-channel]")).toHaveCount(1);
        await expect(debug.locator('[data-channel="8/421"]')).toHaveAttribute("data-value", "5");

        // Select the Mover in the programmer and move its Intensity fader to 100%: the Spot dimmer and the Wash dimmer of universe 8 send 255.
        await useLayout(page, "Programmer");
        const programmer = programmerOf(page);
        const mover = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Mover", exact: true });
        await mover.click();
        await expect(mover).toHaveAttribute("aria-pressed", "true");
        const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
        await intensity.focus();
        await intensity.press("End");
        await expect(intensity).toHaveAttribute("aria-valuenow", "100");
        await afterEngine(() => levels(ENGINE, output)).toEqual({ first: 1, universes: UNIVERSES, lit: MOVER_AT_FULL });
        await useLayout(page, "Outputs");
        await expect(debug.locator("[data-channel]")).toHaveCount(MOVER_AT_FULL.length);
        for (const mark of MOVER_AT_FULL) {
          const [channel, value] = mark.split(" ");
          await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", value);
        }

        // A DDP output for universe 9 is refused: the engine has no universe 9. The output list and the bytes of the output stay as they were.
        await addOutput.getByLabel("IP address", { exact: true }).fill(to);
        await addOutput.getByLabel("First universe", { exact: true }).fill(String(UNIVERSES + 1));
        await addOutput.getByLabel("Number of universes", { exact: true }).fill("1");
        await addOutput.getByRole("button", { name: "Add output" }).click();
        await expect(page.getByRole("region", { name: "Outputs", exact: true }).getByRole("alert")).toBeVisible();
        await expect(page.getByTestId("outputs").getByRole("listitem")).toHaveCount(1);
        expect(await levels(ENGINE, output)).toEqual({ first: 1, universes: UNIVERSES, lit: MOVER_AT_FULL });
        await expect(page.getByTestId("frame").locator(".frame-name")).toHaveCount(UNIVERSES);
      } finally {
        udp.close();
      }
    });
  });
}

/** The code of a Rust source with no comment: a comment that names a number of universes sets none. */
const codeOf = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

/** The Rust files at `path`: the file, or each file of the folder. */
const sourcesAt = (path: string) => (path.endsWith(".rs") ? [path] : rustFiles(path));

/**
 * Where the default is set, and what the item allows there. `found` gives each place in the code of one file that breaks the rule, and `count` is how many the rule needs:
 * `engine-core` has the one constant of the default, and no other source of the programs and no Rust test has another number.
 */
const SOURCES: Array<{ clause: string; at: string[]; found: (code: string) => string[]; count: number }> = [
  {
    clause: "`engine-core` holds the default number of universes, 8, in one constant",
    at: ["crates/engine-core/src"],
    // A constant of the type `Universes` (or `Self` in it), or with "universes" in its name, that holds 8.
    found: (code) =>
      [...code.matchAll(/\bconst\s+(\w+)\s*:\s*([^=;]+?)\s*=\s*([^;]+);/g)]
        .filter(([, name, type, value]) => (/universe/i.test(name) || /^(?:Universes|Self)$/.test(type.trim())) && /\b8\b/.test(value))
        .map(([constant]) => constant),
    count: 1,
  },
  {
    clause: "the engine program and the desktop app set no number of universes of their own, and say 8 in the usage text",
    at: ["crates/engine-server/src", "shell/src"],
    found: (code) => [...code.matchAll(/Universes::new\(\s*\d+\s*\)|\bconst\s+UNIVERSES\b[^;]*=\s*\d+|\[--universes (?!8\])\d+\]/g)].map(([place]) => place),
    count: 0,
  },
  {
    clause: "the Rust test of a show file past the universes names no other number than 8",
    at: ["crates/engine-server/tests/show.rs"],
    found: (code) => [...code.matchAll(/"NoSuchUniverse"\s*:\s*\{\s*"universes"\s*:\s*(?!8\b)\d+/g)].map(([place]) => place),
    count: 0,
  },
];

for (const { clause, at, found, count } of SOURCES) {
  test(`the default number of universes is one constant: ${clause}`, { tag: ["@UNIVERSE-DEFAULT"] }, async () => {
    const places = at.flatMap(sourcesAt).flatMap((file) => found(codeOf(readFileSync(file, "utf8"))).map((place) => `${file}: ${place}`));
    expect(places).toHaveLength(count);
  });
}
