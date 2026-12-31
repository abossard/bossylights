// The inside of `acceptance/kit/index.ts`. The writer of the acceptance tests does not see this file, so each message that comes from here has only words of the screen.
import { type Locator, type Page } from "@playwright/test";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Controller, Desk, Dmx, Expected, Levels, Pad, Part, Press, Role, Spot, Start, State } from "../../acceptance/kit/index";
import { addController, request, send } from "../api";
import { launchpad, lowerKey, padAt, rightKey } from "../controller";
import type { DdpDevice } from "../ddp";
import { drag, openDesk, showLayout, widgetOf } from "../desk";
import { expect as check, start, test as base } from "../engine";
import { recordRequests, settled } from "../settled";
import { nameOf } from "../steps";

const EXAMPLE = "crates/engine-server/src/garage.bossylights";
const UNIVERSES = [1, 2, 3, 4, 5, 6, 7, 8];
/** Each output sends a frame in this time. An action takes so long, and a wait goes on in such steps. */
const STEP_MS = 25;
/** A wait that failed in the time of the desk goes on for this real time: a file and a new connection do not follow the time of the desk. */
const REAL_MS = 4_000;
const ACTION_MS = 4_000;

/** A fault that the writer reads as it is. */
class Fault extends Error {}

// A test gets no way from a function to the class Function, which runs any text as a program (`allowed.mjs` refuses the other ways). Playwright calls the class by its name.
for (const kind of [function () {}, async function () {}, function* () {}, async function* () {}]) {
  const refuse = () => { throw new Fault("A test cannot run a text as a program"); };
  Object.defineProperty(Object.getPrototypeOf(kind), "constructor", { value: new Proxy(kind.constructor, { apply: refuse, construct: refuse }) });
}

/** A part inside the kit: it also gives a spot in it, with the place of the part in the window. */
type Own = Part & { spotIn: (at?: Spot) => Promise<{ x: number; y: number; left: number; top: number }> };

const words = (role: string, name?: string | RegExp) => (name === undefined ? `a ${role}` : `the ${role} ${typeof name === "string" ? `"${name}"` : name}`);

/** Reads 1 state of a control, as a screen reader does. */
const hasState = (locator: Locator, state: State) =>
  locator.evaluate((element, state) => {
    if (state === "focused") return element === document.activeElement;
    if (state === "disabled") return element.matches(":disabled") || element.closest('[aria-disabled="true"]') !== null;
    if (state === "checked" && element instanceof HTMLInputElement) return element.checked;
    return element.getAttribute(`aria-${state}`) === "true";
  }, state);

const textOf = (locator: Locator) =>
  locator.evaluate((element) => {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return element.value;
    return element.getAttribute("aria-valuetext") ?? element.getAttribute("aria-valuenow") ?? (element as HTMLElement).innerText;
  });

const has = (text: string, part: string | RegExp) => (typeof part === "string" ? text.replace(/\s+/g, " ").includes(part) : part.test(text));

const fixtures = base.extend<{ start: Start; folder: string; node: DdpDevice; tools: { desk: Desk; dmx: Dmx } }>({
  start: [{}, { option: true }],
  clockMode: "virtual",
  /** The data folder of the desk, as the app has one. */
  folder: async ({ start }, use, info) => {
    const folder = info.outputPath("desk");
    mkdirSync(folder, { recursive: true });
    if (start.show === "Garage") {
      const show = join(folder, "Garage.bossylights");
      copyFileSync(EXAMPLE, show);
      writeFileSync(join(folder, "show-location"), `${show}\n`);
    }
    await use(folder);
  },
  /** The device that gets the DMX values. */
  node: async ({ network }, use) => use(await network.plug("Test node", 0)),
  own: async ({ start: from, program, adapters, network, node, midi, folder, os2lName }, use) => {
    const inFolder = (name: string) => join(folder, name);
    const launch = (listen?: string) =>
      start(program, { locator: inFolder("show-location") }, adapters, network, "virtual", os2lName, {
        listen, midi: midi.folder, copies: inFolder("copies"), engineRules: inFolder("engine-rules.txt"), controls: inFolder("controls.txt"),
        sessionLogs: inFolder("session-logs"), ownFxScripts: inFolder("fx-scripts"), doctor: inFolder("doctor"), log: inFolder("log.txt"),
      });
    let running = await launch();
    const { address } = running;
    if (from.output !== "found") {
      const reply = await send(address, { SetOutput: { output: 1, kind: { ArtNet: { address: node.address, first: 0 } }, universes: UNIVERSES, rate: null } });
      if (reply !== "Accepted") throw new Fault("The kit could not connect the output");
      // A new start has no steps for Undo.
      await request(address, "Stop");
      await running.ended;
      running = await launch(address);
    }
    midi.adds((port, id) => addController(address, port, id));
    await use({
      address,
      pid: () => running.pid,
      end: () => running.stop(),
      startAgain: async () => {
        await running.ended;
        running = await launch(address);
      },
    });
    await running.stop();
  },
  /** Without the steps of the test report: they ask the engine after each action. */
  context: async ({ browser }, use) => {
    const context = await browser.newContext();
    await recordRequests(context);
    await use(context);
    await context.close();
  },
  tools: async ({ own, engine, node, midi, clock, context, page: first, folder }, use, info) => {
    let page: Page = first;
    let file: string | null = null;
    await context.exposeFunction("__BOSSYLIGHTS_PICK_SHOW__", () => (file === null ? null : join(folder, `${file}.bossylights`)));
    await openDesk(page, engine, "Programmer");

    const act = async (does: () => Promise<unknown>) => {
      await does();
      await settled(page);
      await clock.advance(STEP_MS);
    };
    /** Ends when `fault` finds none. It moves the time of the desk on only while there is one. */
    const until = async (fault: () => Promise<string | undefined>, within = 1) => {
      const end = Date.now() + REAL_MS;
      await settled(page);
      for (let passed = 0, found = await fault(); found !== undefined; found = await fault()) {
        if (passed < within * 1000) {
          await clock.advance(STEP_MS);
          passed += STEP_MS;
        } else if (Date.now() < end) await new Promise((later) => setTimeout(later, 20));
        else throw new Fault(`${found} (after ${within} s)`);
        await settled(page);
      }
    };

    /** A part keeps how to find it, so it also works in the window after `reopen`. */
    const partOf = (find: () => Locator, label: string, listed?: () => Promise<string[]>): Own => {
      const oneFault = async () => {
        const count = await find().count();
        return count === 1 ? undefined : count === 0 ? `There is no ${label.replace(/^(a|the) /, "")}` : `There are ${count} things for ${label}. Use a complete name or nth`;
      };
      /** The names are only for the message: to read them takes long. */
      const withNames = async (error: Error) => {
        const others = (await find().count()) === 0 ? ((await listed?.().catch(() => [])) ?? []) : [];
        throw others.length === 0 ? error : new Fault(`${error.message}. The names there: ${others.map((name) => `"${name}"`).join(", ")}`);
      };
      const find1 = async () => {
        await until(oneFault).catch(withNames);
        return find();
      };
      const spotIn = async (at: Spot = { x: 0.5, y: 0.5 }) => {
        const locator = await find1();
        await locator.scrollIntoViewIfNeeded({ timeout: ACTION_MS }).catch(() => { throw new Fault(`${label} is not in view`); });
        const box = await locator.boundingBox();
        if (box === null) throw new Fault(`${label} is not in view`);
        // The edge itself belongs to the next thing.
        const inside = (part: number, size: number) => Math.min(Math.max(part * size, 1), size - 1);
        return { x: inside(at.x, box.width), y: inside(at.y, box.height), left: box.x, top: box.y };
      };
      const press = async ({ button = "left", times = 1, keys = [], seconds, at }: Press = {}) => {
        const locator = await find1();
        const { x, y } = await spotIn(at);
        const how = { position: { x, y }, modifiers: keys, timeout: ACTION_MS, force: await hasState(locator, "disabled") };
        const fault = () => { throw new Fault(`He cannot press ${label}: another thing covers it, or it moves`); };
        if (seconds === undefined) return act(() => locator.click({ ...how, button, clickCount: times }).catch(fault));
        await locator.hover(how).catch(fault);
        for (const key of keys) await page.keyboard.down(key);
        await page.mouse.down({ button });
        await settled(page);
        await clock.advance(seconds * 1000);
        await act(() => page.mouse.up({ button }));
        for (const key of keys) await page.keyboard.up(key);
      };
      const holds = (fault: (locator: Locator) => Promise<string | undefined>) =>
        until(async () => (await oneFault()) ?? (await fault(find()).catch(() => `${label} is not there now`))).catch(withNames);
      const names = async (role: Role) => Promise.all((await find().getByRole(role).all()).map((each) => nameOf(each, "")));
      const shows = (text: string | RegExp, is: boolean) =>
        holds(async (locator) => {
          const now = await textOf(locator);
          return has(now, text) === is ? undefined : `${label} ${is ? "does not show" : "still shows"} ${text instanceof RegExp ? text : `"${text}"`}. It shows "${now.replace(/\s+/g, " ").slice(0, 400)}"`;
        });
      const stateIs = (state: State, is: boolean) => holds(async (locator) => ((await hasState(locator, state)) === is ? undefined : `${label} is ${is ? "not " : ""}${state}`));
      return {
        spotIn,
        find: (role, name) => partOf(() => find().getByRole(role, { name, exact: true }), `${words(role, name)} in ${label}`, () => names(role)),
        nth: (n) => partOf(() => find().nth(n - 1), `${label}, number ${n}`),
        press,
        type: async (text) => {
          await press();
          if (await (await find1()).evaluate((element) => element.matches("input, textarea"))) await act(() => page.keyboard.press("Meta+a"));
          await act(() => (text === "" ? page.keyboard.press("Backspace") : page.keyboard.type(text)));
        },
        dragTo: async (target, { from, to } = {}) => {
          const [a, b] = [await spotIn(from), await (target as Own).spotIn(to)];
          await act(() => drag(page, { x: a.left + a.x, y: a.top + a.y }, { x: b.left + b.x, y: b.top + b.y }));
        },
        shows: (text) => shows(text, true),
        showsNot: (text) => shows(text, false),
        is: (state) => stateIs(state, true),
        isNot: (state) => stateIs(state, false),
        count: (n) => until(async () => {
          const count = await find().count();
          return count === n ? undefined : `There are ${count} and not ${n} things for ${label}`;
        }),
        text: async () => textOf(await find1()),
        names: async (role) => {
          await find1();
          return names(role);
        },
      };
    };
    const now = async () => {
      await settled(page);
      await clock.now();
    };
    /** The device counts the universes of Art-Net from 0. */
    const valueAt = (channel: string) => {
      const at = /^(\d+)\/(\d+)$/.exec(channel);
      if (at === null) throw new Fault(`"${channel}" is not a channel. Write universe/channel, for example "1/6"`);
      return node.artNet.get(Number(at[1]) - 1)?.[Number(at[2]) - 1] ?? 0;
    };
    const levelFault = (levels: Levels, tolerance: number) => {
      const wrong = Object.entries(levels).filter(([channel, value]) => Math.abs(valueAt(channel) - value) > tolerance);
      return wrong.length === 0 ? undefined : `The desk sends ${wrong.map(([channel, value]) => `${valueAt(channel)} on ${channel} and not ${value}`).join(", ")}`;
    };
    const lit = (): Levels =>
      Object.fromEntries([...node.artNet].sort(([a], [b]) => a - b).flatMap(([universe, values]) => values.flatMap((value, at) => (value > 0 ? [[`${universe + 1}/${at + 1}`, value]] : []))));
    const dmx: Dmx = {
      reaches: (levels, { within = 1, tolerance = 0 } = {}) => until(async () => { await clock.now(); return levelFault(levels, tolerance); }, within),
      keeps: async (levels, seconds, tolerance = 0) => {
        await now();
        for (let passed = 0; ; passed += STEP_MS) {
          const fault = levelFault(levels, tolerance);
          if (fault !== undefined) throw new Fault(`${fault} (after ${passed / 1000} s)`);
          if (passed >= seconds * 1000) return;
          await clock.advance(STEP_MS);
        }
      },
      levels: async () => {
        await now();
        return lit();
      },
      record: async (seconds, channels) => {
        await now();
        const samples: Awaited<ReturnType<Dmx["record"]>> = [];
        for (let passed = 0; ; passed += STEP_MS) {
          samples.push({ time: passed / 1000, levels: Object.fromEntries(channels.map((channel) => [channel, valueAt(channel)])) });
          if (passed >= seconds * 1000) return samples;
          await clock.advance(STEP_MS);
        }
      },
    };

    const desk: Desk = {
      layout: (name) => act(() => showLayout(page, name).catch(() => { throw new Fault(`There is no button for the layout "${name}", or something covers it`); })),
      widget: (name) => partOf(() => widgetOf(page, name), `the widget "${name}"`, () => namesIn(page, "region")),
      find: (role, name) => partOf(() => page.getByRole(role, { name, exact: true }), words(role, name), () => namesIn(page, role)),
      key: async (...keys) => {
        for (const key of keys) await act(() => page.keyboard.press(key).catch(() => { throw new Fault(`"${key}" is not a key`); }));
      },
      holdKey: async (key, seconds) => {
        const keys = key.split(/(?<=.)\+/);
        for (const each of keys) await page.keyboard.down(each).catch(() => { throw new Fault(`"${key}" is not a key`); });
        await settled(page);
        await clock.advance(seconds * 1000);
        await act(async () => { for (const each of keys.reverse()) await page.keyboard.up(each); });
      },
      type: (text) => act(() => page.keyboard.type(text)),
      wait: async (seconds) => {
        await settled(page);
        await clock.advance(Math.round(seconds * 1000));
      },
      reopen: async () => {
        await settled(page);
        await page.close();
        await request(engine, "Stop");
        await own.startAgain();
        page = await context.newPage();
        await openDesk(page, engine, "Programmer");
        await clock.advance(STEP_MS);
      },
      selectsFile: async (name) => {
        if (name !== null && !/^[\w -]+$/.test(name)) throw new Fault(`"${name}" is not the name of a show. Use letters, numbers, spaces and - without a folder`);
        file = name;
      },
      plug: async (model, added = false) => {
        const device = await midi.connect(model);
        if (added) {
          await addController(engine, model === "APC mini mk2" ? "APC mini mk2 Control" : "LPMiniMK3 MIDI", 1);
          await device.opened;
        }
        const isApc = model === "APC mini mk2";
        const padOf = (note: number, label: string): Pad => ({
          down: () => act(async () => device.press(note)),
          up: () => act(async () => device.release(note)),
          tap: () => act(async () => device.tap(note)),
          isLit: (on) => until(async () => (device.lit()[note] !== undefined) === on ? undefined : `The light of ${label} is ${on ? "off" : "on"}`),
        });
        const edges: Record<string, ((n: number) => number) | undefined> = isApc ? { below: lowerKey, right: rightKey } : { above: launchpad.topKey, right: launchpad.rightKey };
        const inRange = (n: number, most: number, what: string) => {
          if (!Number.isInteger(n) || n < 1 || n > most) throw new Fault(`The ${model} has no ${what} ${n}`);
        };
        const controller: Controller = {
          pad: (column, row) => {
            inRange(column, 8, "column");
            inRange(row, 8, "row");
            return padOf((isApc ? padAt : launchpad.padAt)(column, row), `the pad in column ${column}, row ${row}`);
          },
          button: (edge, n) => {
            const key = edges[edge];
            if (key === undefined) throw new Fault(`The ${model} has no buttons ${edge}`);
            inRange(n, 8, "button");
            return padOf(key(n), `the button ${n} (${edge})`);
          },
          fader: async (n, ...positions) => {
            inRange(n, isApc ? 9 : 0, "fader");
            await act(async () => device.move(n, ...positions));
          },
          unplug: () => act(() => device.unplug()),
        };
        return controller;
      },
      look: async () => {
        await now();
        await clock.advance(4 * STEP_MS); // the window draws the new light
        await info.attach("picture", { body: await page.screenshot({ type: "jpeg", quality: 80 }), contentType: "image/jpeg" });
        await info.attach("screen", { body: await page.locator("body").ariaSnapshot(), contentType: "text/plain" });
        await info.attach("dmx", { body: JSON.stringify(lit()), contentType: "text/plain" });
      },
    };
    await clock.advance(STEP_MS);
    await use({ desk, dmx });
  },
});

const namesIn = async (page: Page, role: Role) => (await Promise.all((await page.getByRole(role).all()).map((each) => nameOf(each, "")))).filter((name) => name !== "");

export function test(name: string, start: Start, body: (tools: { desk: Desk; dmx: Dmx }) => Promise<void>) {
  fixtures.describe(() => {
    fixtures.use({ start });
    fixtures(name, async ({ tools }) => {
      try {
        await body(tools);
      } catch (error) {
        await tools.desk.look().catch(() => {});
        throw error;
      }
    });
  });
}

/** Only these checks: the others of Playwright read and write files. */
export function expect<T>(value: T, why: string): Expected<T> {
  const checks = check<unknown>(value, why);
  return {
    toEqual: (other) => checks.toEqual(other),
    toContain: (other) => checks.toContain(other),
    toBeGreaterThan: (other) => checks.toBeGreaterThan(other),
    toBeLessThan: (other) => checks.toBeLessThan(other),
  };
}
