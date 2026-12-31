// The show file: the rows of the menu File, what each one asks the engine, and what the menu says about it.
import { createEffect, createMemo, createSignal, mapArray, on, type Accessor } from "solid-js";
import { copyTime, nativeShowPath } from "../picture";
import type { ShowFile } from "./today";

/** The 1 function that opens the file selector of the system. The app gives it to its page. `open` is false for a new file, and `name` is then the name that the selector proposes. The answer is the path, or null after Cancel. */
type Selector = (open: boolean, title: string, name?: string) => Promise<string | null>;
const selectorNow = () => (window as Window & { __BOSSYLIGHTS_PICK_SHOW__?: Selector }).__BOSSYLIGHTS_PICK_SHOW__;
const NO_SELECTOR = "The file selector opens only in the app Bossylights, on the computer of the engine.";

/** 1 action of the menu. `tip` is the text that shows when the mouse stays on it, and `off` says why it does nothing. */
export interface Row {
  name: string;
  key?: string;
  sub?: string | undefined;
  tip?: string;
  off?: string | undefined;
  /** With this, the row does its work at the second press: its label then, and what the press stops. */
  again?: { label: string; says: string } | undefined;
  does: () => Promise<void> | void;
}
interface Note {
  says: string;
  refused?: boolean;
}

/** The event with which the menu File of macOS comes to the page. `row` is the name of a row of the menu, or the path of a recent show. */
export type MenuEvent = CustomEvent<{ row: string }>;
/** The function that gives the recent shows to the menu File of macOS. Only the app has it. */
export const recentToMenu = () => (window as Window & { __BOSSYLIGHTS_SHOW_RECENT__?: (rows: readonly { name: string; path: string }[]) => Promise<void> }).__BOSSYLIGHTS_SHOW_RECENT__;

/** The key that opens the menu. The frame then goes to the row with this key. */
export const OPEN_KEY = "⌘O";
/** The key that opens the dialog Settings, as on macOS. */
export const SETTINGS_KEY = "⌘,";
const NEW_FILE = "Save a new show file";
const LIST = new Intl.ListFormat("en-GB");
/** The menu names up to so many cue stacks. For more it says how many play. */
const NAMES_SHOWN = 3;

const partsOf = (path: string) => path.split(/[\\/]/);
const fileOf = (path: string) => partsOf(path).at(-1)!;
const nameOf = (path: string) => fileOf(path).replace(/\.bossylights$/, "");

export const whoOf = (plays: readonly string[]) => (plays.length > NAMES_SHOWN ? `${plays.length} cue stacks` : LIST.format(plays));

/** What the programmer has values for, as the operator names it. */
export interface Held {
  who: string;
  many: boolean;
}
const heldWords = ({ who, many }: Held) => `${who} ${many ? "have" : "has"} values that are not recorded`;

/** What another show or Quit takes away, 1 text for each. New, Open, a recent show, a backup and Quit ask for a second press when there is one. */
export function lossOf(plays: readonly string[], held: Held | undefined): string[] {
  return [
    ...(plays.length > 0 ? [`${whoOf(plays)} ${plays.length === 1 ? "stops" : "stop"}`] : []),
    ...(held ? [heldWords(held)] : []),
  ];
}
/** What the menu says before another show opens. */
export function goesOf(plays: readonly string[], held: Held | undefined): string[] {
  const who = whoOf(plays);
  return [
    ...(plays.length > 0 ? [`${who} ${plays.length === 1 ? "is running. It stops" : "are running. They stop"} when another show opens. A device that the new show does not use keeps its last DMX values.`] : []),
    ...(held ? [`${heldWords(held)}. You lose them when another show opens.`] : []),
  ];
}
export const oldFileWords = (name: string) => `Saved in a new format. Old file: ${name}`;

export function createFiles(desk: { file: ShowFile; held: () => Held | undefined; failed: (error: unknown) => void }) {
  const { file } = desk;
  const [isOpen, setOpen] = createSignal(false);
  /** What the menu says about the last press, until the next one. */
  const [note, setNote] = createSignal<Note>();
  createEffect(on(file.trouble, (trouble) => trouble === undefined && setNote(undefined), { defer: true }));
  /** What a row waits for. A press on another one then says it. */
  let waits: string | undefined;

  const refuse = (says: string) => { setNote({ says, refused: true }); };
  const stays = () => `${file.name()} stays open.`;
  const open = async (path: string) => {
    const why = await file.open(path);
    if (why === undefined) setOpen(false);
    else refuse(`${fileOf(path)} did not open. ${why} ${stays()}`);
  };
  /** Makes a new file with `make`. */
  const make = (send: (path: string) => Promise<string | undefined>) => async (path: string) => {
    const why = await send(nativeShowPath(path));
    if (why === undefined) setOpen(false);
    else refuse(why);
  };
  /** `row` takes this show away: its second press says what goes. `what` is what the press does. */
  const replaces = (what: string, row: Row): Row => Object.defineProperty(row, "again", {
    enumerable: true,
    get: () => { const loses = lossOf(file.plays(), desk.held()); return loses.length > 0 ? { label: `Click again to ${what}`, says: loses.join(". ") } : undefined; },
  });
  /** A row that opens the selector. `then` gets the path that the operator selected. */
  const selects = (name: string, isThere: boolean, title: string, then: (path: string) => Promise<void>, proposed?: string): Row => {
    const select = selectorNow();
    const word = name.replace("…", "");
    return {
      name,
      off: select ? undefined : `${word}: ${NO_SELECTOR}`,
      does: async () => {
        waits = "Close the file selector first.";
        const path = await select!(isThere, title, proposed).catch((error: unknown) => {
          console.error(error);
          refuse(`The file selector did not open. Try ${word} again.`);
          return null;
        });
        waits = "The desk is still opening or saving a show.";
        if (path !== null) await then(path);
      },
    };
  };

  /** The selector proposes the name of the show, so he changes only a part of it. A file name has no / and no colon. */
  const saveAs = () => selects("Save as…", false, `Save ${file.name()} as`, make(file.saveAs), file.name().replace(/[/:]/g, "-"));

  /** 2 recent shows with the same file name show their folder too. */
  const folderOf = (path: string) => (file.recent().some((other) => other !== path && fileOf(other) === fileOf(path)) ? partsOf(path).at(-2) : undefined);
  const recentRows = createMemo(() => file.recent().map((path) => { const folder = folderOf(path); return { name: folder ? `${nameOf(path)} (${folder})` : nameOf(path), path }; }), [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  createEffect(() => { recentToMenu()?.(recentRows()).catch(desk.failed); });

  return {
    isOpen, setOpen, note, saveAs,
    says: () => goesOf(file.plays(), desk.held()),
    loses: () => lossOf(file.plays(), desk.held()),
    next: () => { setNote(undefined); },
    press: ({ off, does }: Row) => {
      const why = off ?? waits;
      if (why !== undefined) return setNote({ says: why });
      Promise.resolve(does()).catch(desk.failed).finally(() => { waits = undefined; });
    },
    /** The rows of the menu, as they are when it opens. A row stays the same object, so its button keeps the frame. */
    rows: () => {
      const first: Row[] = [
        replaces("make a new show", selects("New…", false, NEW_FILE, make(file.create))),
        replaces("open the Garage example", selects("Open the Garage example…", false, NEW_FILE, make(file.openExample))),
        replaces("open a show", Object.assign(selects("Open…", true, "Open a show file", open), { key: OPEN_KEY })),
        saveAs(),
      ];
      const retry: Row = { name: "Retry save", does: async () => { const why = await file.retry(); if (why !== undefined) refuse(why); } };
      return {
        show: () => (file.canRetry() ? [...first, retry] : first),
        recent: mapArray(file.recent, (path): Row => {
          return replaces(`open ${nameOf(path)}`, {
            name: nameOf(path), tip: path, does: () => open(path),
            get sub() { return folderOf(path); },
          });
        }),
        copies: mapArray(file.copies, (time) => replaces("open the backup", selects(copyTime(time), false, `Save the backup of ${copyTime(time)} as`, make((path) => file.openCopy(time, path))))),
      } satisfies Record<string, Accessor<readonly Row[]>>;
    },
  };
}
