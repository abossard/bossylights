// The events that a test waits for, so that it never polls (POLL-TO-EVENT). A test waits for its event, then reads the value one time and checks it.
// In virtual time (`engine.ts`) the engine runs 1 frame for each command that it accepts, and answers the command after each output wrote that frame (`crates/engine-server/src/clock.rs`).
// So when the engine has answered each request of the pages, and each page shows the picture of the last frame, the engine state, the DMX values and the pages are final: `afterEngine` reads then,
// and a wrong value fails at once with its message. A value that no command or request gives, for example a file that the engine saves, ends with an event of its own: its wait ends when the value is right.
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { EventEmitter } from "node:events";
import { watch } from "node:fs";
import { dirname } from "node:path";
import { onQuestion, pictureWhere, query, send } from "./api";
import { untilWritten } from "./frames";
import { waited } from "./waits";

/** One request of a page to the engine. */
type Asked = object;

/** The page after `recordRequests`: the requests that it sent to the engine and that have no answer yet, and the checks that wait for the next message. */
type Own = {
  engineRequests?: { open: Set<Asked>; ended: Array<() => void> };
  pageChanges?: { count: number; waiting: Array<() => void> };
};

/** The pages of the test that are open now, in each browser context that `recordRequests` served. */
const desks = new Set<Page>();

/** Each page with a connection to an engine: the address of the engine, and the requests of the page that it has not answered. */
const asked = new Map<Page, { engine: string; open: Asked[] }>();
/** The event `answer`: a page has fewer requests with no answer. */
const answers = new EventEmitter();
const openTo = (engine: string) => [...asked.values()].flatMap((page) => (page.engine === engine ? page.open : []));
// A question on the connection of the test can be faster than a press of a page. So it waits until the engine answered each request that the pages sent before it: in virtual time the picture then has each press.
// A page asks again and again, and on a busy computer it can have an open request all the time. So the question does not wait for the requests after it.
onQuestion(async (engine) => {
  const before = new Set(openTo(engine));
  if (before.size > 0) await waited("answer", () => untilEmitted(answers, "answer", () => !openTo(engine).some((request) => before.has(request))));
});

/**
 * Keeps `asked` for `page`. It reads the messages on the wire, as the browser tells them to this process: a sent message comes before the end of the press.
 * So a test that holds an answer back from its page does not hold back a question.
 */
function countRequests(page: Page) {
  const forget = () => {
    asked.delete(page);
    answers.emit("answer");
  };
  page.on("websocket", (socket) => {
    const { host: engine, pathname } = new URL(socket.url());
    if (!pathname.endsWith("/api")) return;
    const own = { engine, open: [] as Asked[] };
    asked.set(page, own);
    socket.on("framesent", ({ payload }) => {
      if (String(payload) !== '"Subscribe"') own.open.push({});
    });
    socket.on("framereceived", ({ payload }) => {
      if (/^\{"(?:Picture|Changed|Health)"/.test(String(payload)) || own.open.length === 0) return;
      own.open.shift();
      answers.emit("answer");
    });
    socket.on("close", () => asked.get(page) === own && forget());
  });
  page.on("framenavigated", (frame) => frame === page.mainFrame() && forget());
  page.on("close", forget);
}

/**
 * Keeps, in each page of `context`, the requests that the page sent to the engine, and the answers of the engine.
 * The page opens one connection to the engine at the path `/api`. The engine answers each request of it in order. A `Picture`, a `Changed` and a `Health` are no answers (`ui/src/engine.ts`).
 */
export async function recordRequests(context: BrowserContext) {
  const add = (page: Page) => {
    desks.add(page);
    page.on("close", () => desks.delete(page));
    countRequests(page);
  };
  context.pages().forEach(add);
  context.on("page", add);
  await context.addInitScript(() => {
    const own = window as unknown as Own;
    const track = { open: new Set<Asked>(), ended: [] as Array<() => void> };
    own.engineRequests = track;
    // The count of the changes of the page: each mutation of its document is one change.
    const changes = { count: 0, waiting: [] as Array<() => void> };
    own.pageChanges = changes;
    new MutationObserver(() => {
      changes.count += 1;
      changes.waiting.splice(0).forEach((wait) => wait());
    }).observe(document, { subtree: true, attributes: true, childList: true, characterData: true });
    /** The requests of each engine connection of the page that have no answer yet. */
    const queues = new WeakMap<WebSocket, Asked[]>();
    const end = () => track.ended.splice(0).forEach((wait) => wait());
    const Native = window.WebSocket;
    const send = Native.prototype.send;
    Native.prototype.send = function (this: WebSocket, data: Parameters<WebSocket["send"]>[0]) {
      const queue = queues.get(this);
      // The engine answers a `Subscribe` with a `Picture`, which is no answer.
      if (queue && String(data) !== '"Subscribe"') {
        const request = {};
        queue.push(request);
        track.open.add(request);
      }
      send.call(this, data);
    };
    window.WebSocket = new Proxy(Native, {
      construct(target, args: ConstructorParameters<typeof WebSocket>) {
        const socket = new target(...args);
        if (!new URL(String(args[0]), location.href).pathname.endsWith("/api")) return socket;
        const queue: Asked[] = [];
        queues.set(socket, queue);
        socket.addEventListener("message", (event) => {
          let reply: unknown;
          try {
            reply = JSON.parse(String(event.data));
          } catch {
            return;
          }
          const keys = typeof reply === "object" && reply !== null ? Object.keys(reply) : [];
          if (!keys.some((key) => ["Picture", "Changed", "Health", "type"].includes(key)) && queue.length > 0) track.open.delete(queue.shift()!);
          end();
        });
        socket.addEventListener("close", () => {
          queue.splice(0).forEach((request) => track.open.delete(request));
          end();
        });
        return socket;
      },
    });
  });
}

/** The address of the engine that the page shows: the parameter `engine` of its address, `ws://<address>/api`. A page with no such parameter shows no engine. */
const engineOf = (page: Page) => {
  const address = new URL(page.url()).searchParams.get("engine");
  return address === null ? undefined : new URL(address).host;
};

/**
 * Ends when the engine has answered each request that the page sent before the call. It does not wait for a frame, so it also ends on a page that shows a bad reply of the engine.
 * The page runs the check in the task of each message, so the wait has no time and no loop.
 */
export async function answered(page: Page): Promise<void> {
  if (engineOf(page) === undefined) return;
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        const track = (window as unknown as Own).engineRequests!;
        const before = [...track.open];
        const again = () => (before.some((request) => track.open.has(request)) ? track.ended.push(again) : done());
        again();
      }),
  );
}

/**
 * Ends when the engine has answered each request that the page sent before the call (`answered`), and the page shows the picture of the frame that the engine has run, its debug cells included (the attribute `data-frame` of the status).
 * In virtual time the engine has run the frame of each command when it answers the command, and the answer can come before the picture of the frame. So the engine frame is read after the answers.
 * The page runs each check in the task of the message or of the change, so the wait has no time and no loop.
 */
export async function settled(page: Page): Promise<void> {
  const engine = engineOf(page);
  if (engine === undefined) return;
  await answered(page);
  const { frame } = (await query(engine)).state;
  await page.evaluate(
    (last) =>
      new Promise<void>((done) => {
        const shown = () => Number(document.querySelector('[data-testid="status"]')?.getAttribute("data-frame") ?? NaN) >= last;
        const watching = new MutationObserver(() => {
          if (!shown()) return;
          watching.disconnect();
          done();
        });
        watching.observe(document, { subtree: true, attributes: true, attributeFilter: ["data-frame"] });
        if (shown()) {
          watching.disconnect();
          done();
        }
      }),
    frame,
  );
}

type Now<T> = ReturnType<typeof expect<T>>;
type Later<T> = { [K in keyof Now<T>]: Now<T>[K] extends (...args: infer Args) => unknown ? (...args: Args) => Promise<void> : never };
/** The matchers of `expect`, after an event: each one waits for the event, reads the value one time and checks it. */
type Matchers<T> = Omit<Later<T>, "not"> & { not: Omit<Later<T>, "not"> };
type Option = string | { message?: string } | undefined;

/** The matchers of `expect`: each runs `check` with its name, its arguments and `not`. */
function matchers<T>(check: (name: string, args: unknown[], negated: boolean) => Promise<void>): Matchers<T> {
  const of = (negated: boolean): object =>
    new Proxy(
      {},
      {
        get: (_, name) => (name === "not" && !negated ? of(true) : (...args: unknown[]) => check(String(name), args, negated)),
      },
    );
  return of(false) as Matchers<T>;
}

const messageOf = (option: Option) => (typeof option === "string" ? option : option?.message);

/** Runs the matcher `name` of `expect` on `value`: it throws when the check fails. */
function checkValue(value: unknown, option: Option, name: string, args: unknown[], negated: boolean) {
  const check = expect(value, messageOf(option)) as unknown as { not: Record<string, (...args: unknown[]) => unknown> } & Record<string, (...args: unknown[]) => unknown>;
  (negated ? check.not : check)[name](...args);
}

/** Ends when `wait` ended for each open page of the test. A page that closes during its wait has no more event. */
const eachDesk = (wait: (page: Page) => Promise<void>) =>
  Promise.all([...desks].filter((page) => !page.isClosed()).map((page) => wait(page).catch((error: Error) => page.isClosed() || Promise.reject(error)))).then(() => undefined);

/**
 * Ends when each open page that shows an engine has the event "the engine answered each request of the page and the page shows the picture of the frame that the engine ran" (`settled`).
 * A test with no page, or with a page that shows no engine, waits for nothing: each command of the test is answered when its call returns, and in virtual time the answer comes after the engine ran
 * the frame of the command and each output wrote it.
 */
const deskSettled = () => eachDesk(settled);

/**
 * The check of the value that `read` gives from the engine, one time, after the engine answered each request of each page and each page shows the picture of the last frame (`deskSettled`).
 * It has the matchers of `expect`.
 */
export const afterEngine = <T>(read: () => T | Promise<T>, option?: Option): Matchers<T> =>
  matchers<T>(async (name, args, negated) => {
    await deskSettled();
    checkValue(await read(), option, name, args, negated);
  });

/**
 * The check of the value that `read` gives from the engine, one time, after the engine answered each request of each page (`answered`): in virtual time the answer comes after the engine ran
 * the frame of the request and each output wrote it. No frame of a page is a part of the event. For a test whose pages show a bad reply of the engine and so never show the last frame.
 * It has the matchers of `expect`.
 */
export const afterRequests = <T>(read: () => T | Promise<T>, option?: Option): Matchers<T> =>
  matchers<T>(async (name, args, negated) => {
    await eachDesk(answered);
    checkValue(await read(), option, name, args, negated);
  });

/**
 * The check of the value that `read` gives from the engine, one time, when the engine already answered each command of the test (no page is a part of the event): in virtual time the answer
 * comes after the engine ran the frame of the command and each output wrote it. For a page that holds an answer of the engine on purpose, so that it has an open request. It has the matchers of `expect`.
 */
export const afterAnswered = <T>(read: () => T | Promise<T>, option?: Option): Matchers<T> =>
  matchers<T>(async (name, args, negated) => {
    checkValue(await read(), option, name, args, negated);
  });

/** Ends when the page has the places for the size of its window. The page places some parts in a `ResizeObserver`: the browser calls the observers in the order in which they started, so the observer of this wait comes last. */
export const fitted = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        new ResizeObserver((_, own) => {
          own.disconnect();
          done();
        }).observe(document.documentElement);
      }),
  );

/** Ends when each animation and transition of the page ended (`Animation.finished`). The colours of the page change with a transition. A cancelled animation is ended. */
export const transitioned = (page: Page): Promise<void> =>
  page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.then(() => undefined, () => undefined))).then(() => undefined));

/**
 * The check of the value that `read` gives from the page, one time, after the events "the page shows the picture of the last frame" (`settled`) and "each transition of the page ended" (`transitioned`).
 * It has the matchers of `expect`.
 */
export const afterTransitions = <T>(page: Page, read: () => T | Promise<T>, option?: Option): Matchers<T> =>
  matchers<T>(async (name, args, negated) => {
    await settled(page);
    await transitioned(page);
    checkValue(await read(), option, name, args, negated);
  });

/**
 * Ends when `holds` is true: at once, and after each change of the page (a mutation of its document) or each event of `sources`. The wait has no time.
 * The test registers the next event before it reads, so no change between the read and the wait is lost.
 */
export async function untilPage(page: Page, holds: () => Promise<boolean> | boolean, ...sources: Array<[EventEmitter, string]>): Promise<void> {
  for (;;) {
    const listening: Array<() => void> = [];
    const emitted = sources.map(
      ([source, name]) =>
        new Promise<void>((done) => {
          source.once(name, done);
          listening.push(() => source.off(name, done));
        }),
    );
    // The count of the changes comes before the read: a change after it ends the wait at once, so none is lost.
    const seen = await page.evaluate(() => (window as unknown as Own).pageChanges!.count);
    try {
      if (await holds()) return;
      const changed = page.evaluate(
        (from) =>
          new Promise<void>((done) => {
            const changes = (window as unknown as Own).pageChanges!;
            if (changes.count > from) done();
            else changes.waiting.push(done);
          }),
        seen,
      );
      // The wait of the page that loses the race ends at the next change, or with the page.
      changed.catch(() => undefined);
      await Promise.race([changed, ...emitted]);
    } finally {
      listening.forEach((stop) => stop());
    }
  }
}

/** Runs `act`, and ends when the page has loaded again after it: the page has a new document. */
export async function loadedAgain(page: Page, act: () => Promise<unknown>) {
  await page.evaluate(() => void (document.documentElement.dataset.before = "the next load"));
  await act();
  await expect(page.locator("html[data-before]"), "the page loads again").toHaveCount(0);
}

/** The page fails when it shows the next picture, as after a fault in the code of the desk. The command changes no value: the engine runs 1 frame for it and sends the next picture. */
export async function failsAtNextPicture(page: Page, engine: string) {
  await page.getByTestId("status").evaluate((line) => {
    line.setAttribute = () => {
      throw new Error("the status line fails");
    };
  });
  expect(await send(engine, { ReleaseChannel: { channel: { universe: 8, address: 512 } } })).toBe("Accepted");
}

/** The picture of an engine, as `pictureWhere` gives it. */
type Seen = Parameters<Parameters<typeof pictureWhere>[1]>[0];

/**
 * The check of the value that `read` gives from the picture of the engine at `address`, after the event "a picture of the engine has the value that the matcher expects" (`pictureWhere`):
 * the first picture, or the next `Changed`. For a state that changes with no command that the test sent, for example when a connection closes. It has the matchers of `expect`.
 */
export const afterPicture = <T>(address: string, read: (picture: Seen) => T, option?: Option): Matchers<T> =>
  matchers<T>(async (name, args, negated) => {
    const picture = await pictureWhere(address, (seen) => passes(() => checkValue(read(seen), undefined, name, args, negated)));
    checkValue(read(picture), option, name, args, negated);
  });

/** True when `check` does not throw. */
function passes(check: () => void): boolean {
  try {
    check();
    return true;
  } catch {
    return false;
  }
}

/** Ends when `holds` is true: at once, or after an event `event` of `source`. The wait listens for the event before the first check, so no event between them is lost. It has no time and no loop. */
function untilEmitted(source: EventEmitter, event: string, holds: () => boolean): Promise<void> {
  return new Promise((ended) => {
    const check = () => {
      if (!holds()) return;
      source.off(event, check);
      ended();
    };
    source.on(event, check);
    check();
  });
}

/** The watch of each folder that a wait named, with the folders in it (`fs.watch`): each change is the event "change" of its emitter. */
const watched = new Map<string, EventEmitter>();

/**
 * The emitter of the changes in `folder` (`watched`). The watch starts at the first wait for the folder and stays open for each later wait, also after the test (`unref`).
 * On macOS a new watch starts its stream after `watch` returns, so a watch for each wait can miss a change that comes before its stream starts.
 */
function changesIn(folder: string): EventEmitter {
  const known = watched.get(folder);
  if (known !== undefined) return known;
  const changes = new EventEmitter();
  watch(folder, { recursive: true }, () => changes.emit("change")).unref();
  watched.set(folder, changes);
  return changes;
}

/**
 * Ends when `holds` is true: at once, or after a change in `folder` and the folders in it (`changesIn`). The engine writes a show file as a new file and a rename, so the folder has the event.
 * It has no time and no loop. A `holds` that throws is false: the file is not there yet.
 */
export function untilFolder(folder: string, holds: () => boolean): Promise<void> {
  return waited("file", () => untilEmitted(changesIn(folder), "change", () => {
    try {
      return holds();
    } catch {
      // The file is not there yet, or not complete: the next change is the next event.
      return false;
    }
  }));
}

/**
 * The check of the value that `read` gives, one time, after the event that a source gives while the matcher does not hold: `until` ends when its `holds` is true, at once or after an event.
 * The wait has no time and no loop. A wrong value that no event changes ends the test at its limit. It has the matchers of `expect`.
 */
function afterEvents<T>(until: (holds: () => boolean) => Promise<void>, read: () => T, option: Option): Matchers<T> {
  return matchers<T>(async (name, args, negated) => {
    await until(() => passes(() => checkValue(read(), undefined, name, args, negated)));
    checkValue(read(), option, name, args, negated);
  });
}

/** The check of the value that `read` gives from the file `path`, one time, after the event "the folder of the file changed, and the matcher holds" (`untilFolder`). */
export const afterFile = <T>(path: string, read: () => T, option?: Option): Matchers<T> => afterEvents(untilFolder.bind(undefined, dirname(path)), read, option);

/** The check of the value that `read` gives from the files in `folder`, one time, after the event "a file in the folder changed, and the matcher holds" (`untilFolder`). */
export const afterFolder = <T>(folder: string, read: () => T, option?: Option): Matchers<T> => afterEvents(untilFolder.bind(undefined, folder), read, option);

/** The check of the value that `read` gives, one time, after the event `event` of `source` (for example a `message` of a UDP socket) while the matcher does not hold. */
export const afterEmitted = <T>(source: EventEmitter, event: string, read: () => T, option?: Option): Matchers<T> =>
  afterEvents((holds) => untilEmitted(source, event, holds), read, option);

/** The check of the value that `read` gives, one time, after the event "a fake device wrote a frame into the frame log `log`, and the matcher holds" (`untilWritten`). */
export const afterFrames = <T>(log: string, read: () => T, option?: Option): Matchers<T> => afterEvents((holds) => untilWritten(log, holds), read, option);
