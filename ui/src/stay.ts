// What the desk keeps for its next load: after a fault (A 217, A 218), and when he opens a show again.
// The failures are in the session storage of the window, so they stay when the page process ends.
// The place is in the local storage, one for each show name, so it also stays when he closes the app.
//
// | how the page goes                                | the failures        | the next load                                 |
// |--------------------------------------------------|---------------------|-----------------------------------------------|
// | the operator loads it again or leaves it         | go, at `pagehide`   | the layout and the page of this show          |
// | its process ends, or it fails and loads itself   | stay                | the layout and the page of this show          |
// | the same, after MOST_FAILURES pages in a row     | stay                | only the fault, with one button               |

/** Where the operator is in a show: the layout that shows and the number of the page. */
export interface Place {
  layout: string;
  page: number;
}

/** `failures`: how many pages in a row failed, when the page that wrote the record fails too. */
interface Kept {
  engine: string;
  failures: number;
}

const KEY = "bossylights-stay";
/** The key of the place of a show is this and the name of the show. */
const PLACE = "bossylights-place ";

/** After this many failures with no press between them, the desk loads itself no more. */
const MOST_FAILURES = 3;

/** A storage of the window, or nothing when the browser refuses it. Without the session storage the desk cannot count, so it never loads itself. */
function storageOf(kind: "sessionStorage" | "localStorage"): Storage | undefined {
  try {
    return window[kind];
  } catch {
    return undefined;
  }
}

/** The record of the desk of the engine at the address `engine`. Make it one time for each load of the page. */
export function createStay(engine: string) {
  const storage = storageOf("sessionStorage");
  const places = storageOf("localStorage");
  const found = JSON.parse(storage?.getItem(KEY) ?? "null") as Kept | null;
  /** How many pages in a row failed before this one. */
  let failures = found?.engine === engine ? found.failures : 0;
  let stopped = failures >= MOST_FAILURES;
  let loadsItself = false;
  /** The desk shows a picture, so a press is on the desk. */
  let shows = false;
  const write = (next: number) => storage?.setItem(KEY, JSON.stringify({ engine, failures: next } satisfies Kept));
  const load = () => {
    loadsItself = true;
    location.reload();
  };
  if (!stopped) write(failures + 1);
  window.addEventListener("pagehide", () => loadsItself || storage?.removeItem(KEY));
  // A press on the desk that shows: it works, so the next failure is the first one. A key that the operator holds repeats on each page: it is no press.
  for (const press of ["pointerdown", "click", "keydown"]) {
    window.addEventListener(press, (event) => {
      if (!shows || stopped || failures === 0 || (event instanceof KeyboardEvent && event.repeat)) return;
      failures = 0;
      write(1);
    }, { capture: true });
  }
  return {
    /** The page starts with only its fault: the pages before it failed again and again. */
    stopped,
    /** The place from before in the show with this name. */
    place: (show: string): Place | undefined => (JSON.parse(places?.getItem(PLACE + show) ?? "null") as Place | null) ?? undefined,
    /** The desk shows a picture, and the operator is at `next` now. A show with no file has no name and no place. */
    keep: (show: string | undefined, next: Place) => {
      shows = true;
      write(failures + 1);
      try {
        if (show !== undefined) places?.setItem(PLACE + show, JSON.stringify(next));
      } catch (error) {
        console.warn(error);
      }
    },
    /** The page failed: it loads itself again. False when it does not, because it failed too often. */
    loadAfterFault: () => {
      stopped = storage === undefined || failures + 1 >= MOST_FAILURES;
      if (!stopped) load();
      return !stopped;
    },
    /** The operator asks for the desk again: it has one try, in Show and Page 1, because the place from before can be the fault. */
    again: () => {
      for (const key of Object.keys(places ?? {})) if (key.startsWith(PLACE)) places?.removeItem(key);
      write(MOST_FAILURES - 1);
      load();
    },
  };
}

export type Stay = ReturnType<typeof createStay>;
