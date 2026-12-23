// What the desk keeps for its next load, so that it comes back after a fault (A 217, A 218).
// The record is in the session storage of the window. It stays there when the page process ends.
//
// | how the page goes                                | the record          | the next load                       |
// |--------------------------------------------------|---------------------|-------------------------------------|
// | the operator loads it again or leaves it         | goes, at `pagehide` | the layout Show and Page 1          |
// | its process ends, or it fails and loads itself   | stays               | the layout and the page from before |
// | the same, after MOST_FAILURES pages in a row     | stays               | only the fault, with one button     |

/** Where the operator is: the show, the layout that shows and the page of Execute. */
export interface Place {
  show_id: number;
  layout: string;
  page: number;
}

/** `failures`: how many pages in a row failed, when the page that wrote the record fails too. */
interface Kept {
  engine: string;
  failures: number;
  place?: Place;
}

const KEY = "bossylights-stay";

/** After this many failures with no press between them, the desk loads itself no more. */
const MOST_FAILURES = 3;

/** The session storage, or nothing when the browser refuses it. Then the desk cannot count, so it never loads itself. */
function sessionOf(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** The record of the desk of the engine at the address `engine`. Make it one time for each load of the page. */
export function createStay(engine: string) {
  const storage = sessionOf();
  const found = JSON.parse(storage?.getItem(KEY) ?? "null") as Kept | null;
  const before = found?.engine === engine ? found : undefined;
  let place = before?.place;
  /** How many pages in a row failed before this one. */
  let failures = before?.failures ?? 0;
  let stopped = failures >= MOST_FAILURES;
  let loadsItself = false;
  /** The desk shows a picture, so a press is on the desk. */
  let shows = false;
  const write = (next: number) => storage?.setItem(KEY, JSON.stringify({ engine, failures: next, place } satisfies Kept));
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
    /** The place from before in the show `show_id`: after a failure of the page, and after a new engine, whose numbers start at 0 again. New and Open give a higher number, and the desk starts new there. */
    place: (show_id: number) => (place !== undefined && show_id <= place.show_id ? place : undefined),
    /** The desk shows a picture, and the operator is at `next` now. */
    keep: (next: Place) => {
      shows = true;
      place = next;
      write(failures + 1);
    },
    /** The page failed: it loads itself again. False when it does not, because it failed too often. */
    loadAfterFault: () => {
      stopped = storage === undefined || failures + 1 >= MOST_FAILURES;
      if (!stopped) load();
      return !stopped;
    },
    /** The operator asks for the desk again: it has one try, in Show and Page 1, because the place from before can be the fault. */
    again: () => {
      place = undefined;
      write(MOST_FAILURES - 1);
      load();
    },
  };
}

export type Stay = ReturnType<typeof createStay>;
