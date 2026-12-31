// The steps of a test for the test report (Q59). A step is one action of the operator in the UI, on any page of the test, in operator words.
// A page script that sends an event of the table is also a step: the tests send pointer and key events that way.
// A step ends at the next action, at the next page script, at the next command that the test sends, or at the end of the test.
// Then the test keeps the DMX values that each output of its engine sends, and in a report run (Q59) a picture of the page of the step.
import type { BrowserContext, Locator, Page, TestInfo } from "@playwright/test";
import { sentLevels } from "../ui/src/picture.ts";
import { onCommand, query, sent } from "./api";
import { takeWaits, waited, type Waits } from "./waits";

/**
 * One step: its sentence, when it started, its picture (none when the run takes no pictures or its page is closed), and the channels that each output sends and that are not at 0.
 * `until` is the start of the next step, or the end of the test, and `waits` is what the test waited for until then.
 */
export type Step = { step: string; time: number; picture?: string; outputs: Array<{ output: number; channels: Record<string, number> }>; until?: number; waits?: Waits };

/**
 * The sentence of each action of the operator, from the name of its control and the value that the action gives.
 * A row is an action on a page, a locator, the keyboard or the mouse, or an event that a page script sends.
 * To support a new action, add one row.
 */
const SENTENCES: Record<string, (control: string, value: string) => string> = {
  goto: () => "Open the UI",
  reload: () => "Reload the UI",
  click: (control) => `Press ${control}`,
  dblclick: (control) => `Press ${control} two times`,
  tap: (control) => `Press ${control}`,
  fill: (control, text) => `Type ${text} in ${control}`,
  type: (control, text) => `Type ${text} in ${control}`,
  pressSequentially: (control, text) => `Type ${text} in ${control}`,
  press: (control, key) => `Press ${key} on ${control}`,
  check: (control) => `Select ${control}`,
  uncheck: (control) => `Clear ${control}`,
  setChecked: (control, on) => `${on === "true" ? "Select" : "Clear"} ${control}`,
  selectOption: (control, option) => `Select ${option} in ${control}`,
  dragTo: (control, target) => `Drag ${control} to ${target}`,
  down: (control, key) => `Hold ${key || "the mouse button"} on ${control}`,
  up: (control, key) => `Release ${key || "the mouse button"} on ${control}`,
  pointerdown: (control) => `Hold ${control}`,
  pointerup: (control) => `Release ${control}`,
  pointercancel: (control) => `Stop the pointer on ${control}`,
  lostpointercapture: (control) => `${control} loses the pointer`,
  keydown: (control, key) => `Press ${key} on ${control}`,
  keyup: (control, key) => `Release ${key} on ${control}`,
  blur: () => "The window loses the focus",
  visibilitychange: (_, hidden) => (hidden === "true" ? "The window hides" : "The window shows"),
};

/** A pointer or a key that the operator holds, and the event that releases it. */
const RELEASES: Record<string, string> = { pointerdown: "pointerup", keydown: "keyup" };

/** One action of the operator: its row of `SENTENCES`, its control, its value, and its time in milliseconds (events of a page script only). */
type Move = { action: string; control: string; value: string; time?: number };

/** The sentence of the moves of one step. A hold and its release become one sentence with the time between them. */
function sentence(moves: Move[]): string {
  const sentences: string[] = [];
  for (let at = 0; at < moves.length; at++) {
    const { action, control, value, time } = moves[at];
    const release = moves[at + 1];
    if (release && release.action === RELEASES[action] && release.control === control && release.value === value && time !== undefined && release.time !== undefined) {
      sentences.push(`${SENTENCES[action](control, value)} for ${Number(((release.time - time) / 1000).toFixed(2))} s`);
      at++;
    } else sentences.push(SENTENCES[action](control, value));
  }
  return sentences.join(". ");
}

/** The accessible name of the control of `locator`, as the operator reads it, or `unnamed` for a control with no name. It waits for a control that is not on the page yet, as the action on it does. */
export async function nameOf(locator: Locator, unnamed = String(locator)): Promise<string> {
  const line = (await locator.ariaSnapshot().catch(() => "")).split("\n")[0];
  // A name with a colon is in single quotes, and a single quote in it is doubled.
  const name = /^- '?[\w-]+ ("(?:[^"\\]|\\.)*")/.exec(line.startsWith("- '") ? line.replaceAll("''", "'") : line)?.[1];
  return name ? (JSON.parse(name) as string) : unnamed;
}

/**
 * The name of the control of `locator` now, or `gone` when it is not on the page. An action can remove its control, and a wait for that control has no end.
 * So one read takes the last of the head of the page and the control. The head is always there, is before each control and has no name.
 */
const nameNow = (locator: Locator, gone: string): Promise<string> => nameOf(locator.page().locator("head").or(locator).last(), gone);

/** The name of the control that has the focus on `page`. */
const focused = (page?: Page): Promise<string> => (page ? nameNow(page.locator("*:focus"), "the page") : Promise.resolve("the page"));

/** The value that an action gives: a text, a key, an option, or the name of a target control. */
async function valueOf(arg: unknown): Promise<string> {
  if (typeof arg === "string" || typeof arg === "number" || typeof arg === "boolean") return String(arg);
  if (isActor(arg) && apiName(arg) === "Locator") return nameOf(arg as Locator);
  if (Array.isArray(arg)) return (await Promise.all(arg.map(valueOf))).join(", ");
  return "";
}

/** The events of the table that page scripts sent on a page since the last call, recorded by the script that `recordSteps` adds to each page. */
const sentEvents = (page?: Page): Promise<Array<{ type: string; value: string; time: number }>> =>
  page && !page.isClosed() ? page.evaluate(() => (window as unknown as { sentEvents: Array<{ type: string; value: string; time: number }> }).sentEvents.splice(0)).catch(() => []) : Promise.resolve([]);

/** An object that can do an action of the operator: a page, a frame, a locator, the keyboard, the mouse or the touchscreen. */
const isActor = (value: unknown): value is object =>
  typeof value === "object" && value !== null && ["click", "press", "tap"].some((action) => typeof (value as Record<string, unknown>)[action] === "function");

const apiName = (value: object) => (value as { _apiName?: string })._apiName;

/** The move of `action` on `actor`: a locator names its control. The keyboard and the mouse act on the control that has the focus. */
async function moveOf(actor: object, action: string, args: unknown[], page?: Page): Promise<Move> {
  const control = apiName(actor) === "Locator" ? await nameOf(actor as Locator) : actor === page?.keyboard || actor === page?.mouse ? await focused(page) : "";
  return { action, control, value: action === "goto" ? "" : await valueOf(args[0]) };
}

/** `end` keeps the open step. `start` opens a step on a page. */
type Watch = { end: () => Promise<void>; start: (moves: Move[], page?: Page) => void };

/** `actor`, and each actor that it gives, ends the open step before each action and opens the step of the action on `page`, the page of `actor`. */
function watched<T extends object>(actor: T, watch: Watch, page?: Page): T {
  const own = (value: unknown) => (isActor(value) ? watched(value, watch, apiName(value) === "Page" ? (value as Page) : page) : value);
  return new Proxy(actor, {
    get(target, name) {
      const value: unknown = Reflect.get(target, name, target);
      if (typeof name !== "string" || name.startsWith("_")) return typeof value === "function" ? value.bind(target) : value;
      if (typeof value !== "function") return own(value);
      if (Object.hasOwn(SENTENCES, name))
        return async (...args: unknown[]) => {
          const move = await moveOf(target, name, args, page);
          await watch.end();
          watch.start([move], page);
          return waited("browser", () => value.apply(target, args));
        };
      if (name === "evaluate")
        return async (...args: unknown[]) => {
          await watch.end();
          const result: unknown = await waited("browser", () => value.apply(target, args));
          if (result !== undefined) return result;
          const events = await sentEvents(page);
          if (events.length === 0) return result;
          const control = apiName(target) === "Locator" ? await nameNow(target as Locator, String(target)) : "the page";
          watch.start(events.map(({ type, value, time }) => ({ action: type, control, value, time })), page);
          return result;
        };
      return (...args: unknown[]) => {
        const result: unknown = value.apply(target, args);
        return result instanceof Promise ? waited("browser", () => result).then(own) : own(result);
      };
    },
  });
}

/** The channels that each output of `engine` sends and that are not at 0, by "universe/address". After a quit no engine answers, and no output sends. */
async function outputs(engine: string): Promise<Step["outputs"]> {
  const picture = await query(engine).catch((error: Error) => (error.message.startsWith("no connection to the engine") ? undefined : Promise.reject(error)));
  if (picture === undefined) return [];
  const numbers = picture.state.outputs.flatMap((output, at) => (output ? [at + 1] : []));
  return Promise.all(
    numbers.map(async (output) => {
      const { universes, bytes } = await sent(engine, output);
      return { output, channels: Object.fromEntries(sentLevels(universes, bytes).map(({ universe, address, value }) => [`${universe}/${address}`, value])) };
    }),
  );
}

/** The context that the test uses, with each page that it gives, and `end`, which keeps the last step and gives all steps. Only a report run (`pictures`) takes a picture of each step. */
export async function recordSteps(context: BrowserContext, engine: string, testInfo: TestInfo, pictures: boolean): Promise<{ context: BrowserContext; end: () => Promise<Step[]> }> {
  // Each page records the events of the table that a page script sends. The input of the test sends trusted events only.
  await context.addInitScript((types: string[]) => {
    const events: Array<{ type: string; value: string; time: number }> = [];
    Object.assign(window, { sentEvents: events });
    for (const type of types)
      window.addEventListener(
        type,
        (event) => {
          if (!event.isTrusted) events.push({ type, value: type === "visibilitychange" ? String(document.hidden) : ((event as KeyboardEvent).key ?? ""), time: event.timeStamp });
        },
        { capture: true },
      );
  }, Object.keys(SENTENCES));
  const steps: Step[] = [];
  let open: { moves: Move[]; time: number; page?: Page } | undefined;
  const keep = async () => {
    if (open === undefined) return;
    const { moves, time, page } = open;
    open = undefined;
    let picture: string | undefined;
    if (pictures && page && !page.isClosed()) {
      picture = testInfo.outputPath(`step-${steps.length + 1}.png`);
      await page.screenshot({ path: picture });
    }
    steps.push({ step: sentence(moves), time, picture, outputs: await outputs(engine) });
  };
  /** Ends the wait of the last step now, and gives this time. */
  const waitEnds = () => {
    const now = Date.now();
    const waits = takeWaits();
    if (steps.length > 0) Object.assign(steps.at(-1)!, { until: now, waits });
    return now;
  };
  onCommand(keep);
  return {
    context: watched(context, {
      end: keep,
      start: (moves, page) => {
        open = { moves, time: waitEnds(), page };
      },
    }),
    end: async () => {
      onCommand(async () => {});
      await keep();
      waitEnds();
      return steps;
    },
  };
}
