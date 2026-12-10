// The steps of a test for the test report (Q59). A step is one action of the operator in the UI, on any page of the test.
// A page script that gives no value is also a step: the tests send pointer and key events that way.
// A step ends at the next action, at the next page script, at the next command that the test sends, or at the end of the test.
// Then the test keeps a picture of the page of the step and the DMX values that each output of its engine sends.
import type { BrowserContext, Page, TestInfo } from "@playwright/test";
import { sentLevels } from "../ui/src/picture.ts";
import { onCommand, query, sent } from "./api";

/** One step: the action, its picture (none when its page is closed), and the channels that each output sends and that are not at 0. */
export type Step = { step: string; picture?: string; outputs: Array<{ output: number; channels: Record<string, number> }> };

/** The actions of the operator, on a page, a locator, the keyboard or the mouse. */
const ACTIONS = new Set(["goto", "reload", "click", "dblclick", "tap", "fill", "press", "pressSequentially", "type", "check", "uncheck", "setChecked", "selectOption", "dragTo", "down", "up"]);

/** An object that can do an action of the operator: a page, a frame, a locator, the keyboard, the mouse or the touchscreen. */
const isActor = (value: unknown): value is object =>
  typeof value === "object" && value !== null && ["click", "press", "tap"].some((action) => typeof (value as Record<string, unknown>)[action] === "function");

const apiName = (value: object) => (value as { _apiName?: string })._apiName;

/** The name of a step: the action, the locator, and the values that it gives to the action. */
const stepName = (actor: object, action: string, args: unknown[]): string =>
  [action, apiName(actor) === "Locator" ? String(actor) : "", ...args.map((arg) => (typeof arg === "function" ? "" : isActor(arg) ? String(arg) : JSON.stringify(arg)))]
    .filter(Boolean)
    .join(" ");

/** `end` keeps the open step. `start` opens a step on a page. */
type Watch = { end: () => Promise<void>; start: (step: string, page?: Page) => void };

/** `actor`, and each actor that it gives, ends the open step before each action and opens the step of the action on `page`, the page of `actor`. */
function watched<T extends object>(actor: T, watch: Watch, page?: Page): T {
  const own = (value: unknown) => (isActor(value) ? watched(value, watch, apiName(value) === "Page" ? (value as Page) : page) : value);
  return new Proxy(actor, {
    get(target, name) {
      const value: unknown = Reflect.get(target, name, target);
      if (typeof name !== "string" || name.startsWith("_")) return typeof value === "function" ? value.bind(target) : value;
      if (typeof value !== "function") return own(value);
      if (ACTIONS.has(name))
        return async (...args: unknown[]) => {
          await watch.end();
          watch.start(stepName(target, name, args), page);
          return value.apply(target, args);
        };
      if (name === "evaluate")
        return async (...args: unknown[]) => {
          await watch.end();
          const result: unknown = await value.apply(target, args);
          if (result === undefined) watch.start(stepName(target, name, args), page);
          return result;
        };
      return (...args: unknown[]) => {
        const result: unknown = value.apply(target, args);
        return result instanceof Promise ? result.then(own) : own(result);
      };
    },
  });
}

/** The channels that each output of `engine` sends and that are not at 0, by "universe/address". */
async function outputs(engine: string): Promise<Step["outputs"]> {
  const numbers = (await query(engine)).state.outputs.flatMap((output, at) => (output ? [at + 1] : []));
  return Promise.all(
    numbers.map(async (output) => {
      const { first, bytes } = await sent(engine, output);
      return { output, channels: Object.fromEntries(sentLevels(first, bytes).map(({ universe, address, value }) => [`${universe}/${address}`, value])) };
    }),
  );
}

/** The context that the test uses, with each page that it gives, and `end`, which keeps the last step and gives all steps. */
export function recordSteps(context: BrowserContext, engine: string, testInfo: TestInfo): { context: BrowserContext; end: () => Promise<Step[]> } {
  const steps: Step[] = [];
  let open: { step: string; page?: Page } | undefined;
  const keep = async () => {
    if (open === undefined) return;
    const { step, page } = open;
    open = undefined;
    let picture: string | undefined;
    if (page && !page.isClosed()) {
      picture = testInfo.outputPath(`step-${steps.length + 1}.png`);
      await page.screenshot({ path: picture });
    }
    steps.push({ step, picture, outputs: await outputs(engine) });
  };
  onCommand(keep);
  return {
    context: watched(context, {
      end: keep,
      start: (step, page) => {
        open = { step, page };
      },
    }),
    end: async () => {
      onCommand(async () => {});
      await keep();
      return steps;
    },
  };
}
