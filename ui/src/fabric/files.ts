// The show file: the rows of the menu File, what each one asks the engine, and what the menu says about it.
import { batch, createEffect, createMemo, createSignal, mapArray, on, type Accessor } from "solid-js";
import { copyTime, nativeShowPath } from "../picture";
import { createKept } from "./kept";
import type { ShowFile } from "./today";

/** The 1 function that opens the file selector of the system. The app gives it to its page. `open` is false for a new file, and the selector then proposes `name` and starts in `folder`. The answer is the path, or null after Cancel. */
type Selector = (open: boolean, title: string, name?: string, folder?: string) => Promise<string | null>;
const selectorNow = () => (window as Window & { __BOSSYLIGHTS_PICK_SHOW__?: Selector }).__BOSSYLIGHTS_PICK_SHOW__;
const NO_SELECTOR = "only in the app, on the engine computer";

/** 1 action of the menu. `tip` is the text that shows when the mouse stays on it, and `off` says why it does nothing. */
export interface Row {
  name: string;
  key?: string;
  sub?: string | undefined;
  tip?: string;
  off?: string | undefined;
  /** With this, the row does its work at the second press. */
  asks?: boolean | undefined;
  /** The name of the button that waits for the second press. */
  asked?: string;
  does: () => Promise<void> | void;
}
interface Note {
  says: string;
  refused?: boolean;
}

/** The event with which the menus File and Help of macOS come to the page. `row` is the name of a row of the menu, or the path of a recent show. */
export type MenuEvent = CustomEvent<{ row: string }>;
/** The function that gives the recent shows to the menu File of macOS. Only the app has it. */
export const recentToMenu = () => (window as Window & { __BOSSYLIGHTS_SHOW_RECENT__?: (rows: readonly { name: string; path: string }[]) => Promise<void> }).__BOSSYLIGHTS_SHOW_RECENT__;

/** The function that takes the path of the show file that the operator opened in the Finder, 1 time. The app has it, and a browser has none. */
export const takeShow = () => (window as Window & { __BOSSYLIGHTS_TAKE_SHOW__?: () => Promise<string | null> }).__BOSSYLIGHTS_TAKE_SHOW__;

/** The keys of the rows of the menu, as on macOS. A key is a press on its row, so it asks the same questions. The app gives its menu bar the same keys. */
export const ROW_KEYS = { "⌘N": "New…", "⌘O": "Open…", "⇧⌘S": "Save as…" } as const;
export const isRowKey = (key: string): key is keyof typeof ROW_KEYS => Object.hasOwn(ROW_KEYS, key);
/** The key of Open. The frame goes to the row with this key when it comes into the menu. */
export const OPEN_KEY = "⌘O";
/** The key that opens the dialog Settings, as on macOS. */
export const SETTINGS_KEY = "⌘,";
const NEW_FILE = "Save a new show file";
const EXAMPLE = "Garage";
const LIST = new Intl.ListFormat("en-GB");
/** The menu names up to so many cue stacks. For more it says how many play. */
const NAMES_SHOWN = 3;

const partsOf = (path: string) => path.split(/[\\/]/);
export const fileOf = (path: string) => partsOf(path).at(-1)!;
const nameOf = (path: string) => fileOf(path).replace(/\.bossylights$/, "");

export const whoOf = (plays: readonly string[]) => (plays.length > NAMES_SHOWN ? `${plays.length.toLocaleString("en")} cue stacks` : LIST.format(plays));

export function createFiles(desk: { file: ShowFile; held: () => boolean; failed: (error: unknown) => void }) {
  const { file } = desk;
  /** The switch in Settings. It belongs to this desk and not to the show. */
  const [confirms, setConfirms] = createKept(() => "bossylights-confirm-shows", true);
  /** New, Open, a recent show, a backup and Quit ask for a second press while a cue stack plays or the programmer has values. `more`: another thing that the press destroys. */
  const asksFirst = (more = false) => confirms() && (file.plays().length > 0 || desk.held() || more);
  const [isOpen, setOpen] = createSignal(false);
  /** What the menu says about the last press, until the next one. */
  const [note, setNote] = createSignal<Note>();
  createEffect(on(file.trouble, (trouble) => trouble === undefined && setNote(undefined), { defer: true }));
  /** The show file from the Finder, while the menu is open. The same file a second time is a new row, so it asks again. */
  const [given, give] = createSignal<string | undefined>(undefined, { equals: false });
  /** What a row waits for. A press on another one then says it. */
  let waits: string | undefined;

  /** The menu closed at the press, so it opens again to say why. */
  const refuse = (says: string) => batch(() => { setNote({ says, refused: true }); setOpen(true); });
  const stays = () => (file.name() ? ` · Open show: ${file.name()}` : "");
  const open = async (path: string) => {
    const why = await file.open(path);
    if (why !== undefined) refuse(`${fileOf(path)}: not opened · ${why}${stays()}`);
  };
  /** Makes a new file with `make`. */
  const make = (send: (path: string) => Promise<string | undefined>) => async (path: string) => {
    const why = await send(nativeShowPath(path));
    if (why !== undefined) refuse(why);
  };
  /** `row` takes this show away. */
  const replaces = (row: Row, asked = "Confirm Open"): Row => Object.defineProperty(Object.assign(row, { asked }), "asks", { enumerable: true, get: () => asksFirst() });
  /** A file name has no / and no colon. */
  const inFileName = (name: string) => name.replace(/[/:]/g, "-");
  /** A row that opens the selector. `then` gets the path that the operator selected. */
  const selects = (name: string, isThere: boolean, title: string, then: (path: string) => Promise<void>, proposed?: () => string | Promise<string>): Row => {
    const select = selectorNow();
    const word = name.replace("…", "");
    return {
      name,
      off: select ? undefined : `${word}: ${NO_SELECTOR}`,
      does: async () => {
        waits = "Close the file selector";
        const path = await select!(isThere, title, await proposed?.(), isThere ? undefined : file.folder()).catch((error: unknown) => {
          console.error(error);
          refuse("File selector: did not open");
          return null;
        });
        waits = "Show file: busy";
        if (path !== null) await then(path);
      },
    };
  };

  /** The selector proposes the name of the show, so he changes only a part of it. */
  const saveAs = () => Object.assign(selects(ROW_KEYS["⇧⌘S"], false, `Save ${file.name() || "the show"} as`, make(file.saveAs), () => inFileName(file.name())), { key: "⇧⌘S" });

  /** 2 recent shows with the same file name show their folder too. */
  const folderOf = (path: string) => (file.recent().some((other) => other !== path && fileOf(other) === fileOf(path)) ? partsOf(path).at(-2) : undefined);
  const recentRows = createMemo(() => file.recent().map((path) => { const folder = folderOf(path); return { name: folder ? `${nameOf(path)} (${folder})` : nameOf(path), path }; }), [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  createEffect(() => { recentToMenu()?.(recentRows()).catch(desk.failed); });

  return {
    isOpen, setOpen, note, give, saveAs, confirms, setConfirms, asksFirst,
    next: () => { setNote(undefined); },
    press: ({ off, does }: Row) => {
      const why = off ?? waits;
      if (why !== undefined) return setNote({ says: why });
      setOpen(false);
      Promise.resolve(does()).catch(desk.failed).finally(() => { waits = undefined; });
    },
    /** The rows of the menu, as they are when it opens. A row stays the same object, so its button keeps the frame. */
    rows: () => {
      const first: Row[] = [
        replaces(Object.assign(selects(ROW_KEYS["⌘N"], false, NEW_FILE, make(file.create)), { key: "⌘N" }), "Confirm New"),
        replaces(selects(`Open the ${EXAMPLE} example…`, false, `Save a copy of the example ${EXAMPLE}`, make(file.openExample), () => file.freeName(EXAMPLE))),
        replaces(Object.assign(selects(ROW_KEYS[OPEN_KEY], true, "Open a show file", open), { key: OPEN_KEY })),
        saveAs(),
      ];
      const retry: Row = { name: "Retry save", does: async () => { const why = await file.retry(); if (why !== undefined) refuse(why); } };
      return {
        show: () => (file.canRetry() ? [...first, retry] : first),
        given: createMemo(() => { const path = given(); return path === undefined ? [] : [replaces({ name: "Open", tip: path, does: () => open(path) })]; }),
        recent: mapArray(file.recent, (path): Row => {
          return replaces({
            name: nameOf(path), tip: path, does: () => open(path),
            get sub() { return folderOf(path); },
          });
        }),
        copies: mapArray(file.copies, (time) => replaces(selects(copyTime(time), false, `Save the backup of ${copyTime(time)} as`, make((path) => file.openCopy(time, path)), () => file.freeName(inFileName(file.name()))))),
      } satisfies Record<string, Accessor<readonly Row[]>>;
    },
  };
}
