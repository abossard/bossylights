// The layouts of the show and the dock: which ones there are, which one shows, and each change of one. This is the only file that stores a layout.
import { createMemo, createSignal, type Accessor } from "solid-js";
import type { Engine } from "../engine";
import { read, settled, write, type Layout, type Least, type Placed, type Role, type Stored } from "./grid";
import type { Tables } from "./tables";
import type { Answer, Things } from "./things";
import { putScreen, removeScreen, screenGoes, screenShows } from "./today";

/** What a layout is found by: its name when it comes with the desk, or else the id of its screen. */
type Key = string | number;
/** A layout as the desk shows it. `role`: it comes with the desk, so the operator can reset it. Without it, it is his own. `screen`: the stored one. */
export interface LayoutRow {
  key: Key;
  name: string;
  role?: Role | undefined;
  screen?: Things["Screen"] | undefined;
  layout: Layout;
}

const LEAST = [1, 1] as const;
const DOCK = "Dock";
const isLayout = (stored: Stored | undefined): stored is Layout => stored !== undefined && "widgets" in stored;

/**
 * A change shows at once, and goes to the engine after the change before it. So the first change gets the id of the new screen, and the later ones use it.
 * When the engine refuses a change, the stored layout shows again.
 * `first` is the key, as a text, of the layout that shows at the start: a stored one comes with the picture.
 */
export function createLayouts(engine: Engine, desk: { tables: Tables; screens: Accessor<readonly Things["Screen"][]>; say: (text: string) => void; act: (act: "Undo" | "Redo") => Promise<string | undefined>; first?: string | undefined }) {
  const { tables, screens } = desk;
  const least: Least = (widget) => tables.widgets[widget]?.least ?? LEAST;
  const stays: readonly Placed[] = tables.dock.widgets.filter(({ widget }) => tables.widgets[widget]?.stays);

  /** What he changed, until a picture has it. `id` is that of its screen, after the reply. */
  interface Change { key: Key; stored: Stored; id?: number | undefined }
  const [waiting, setWaiting] = createSignal<readonly Change[]>([]);
  const lastOf = (key: Key) => waiting().filter((each) => each.key === key).at(-1);
  const known = createMemo(() => screens().flatMap((screen) => {
    const stored = read(screen.data);
    return stored ? [{ screen, stored }] : [];
  }));
  const shown = (key: Key, stored: Stored | undefined, own: Layout | undefined): Layout | undefined => {
    const now = lastOf(key)?.stored ?? stored;
    if (!isLayout(now)) return own;
    // What the controller does in a layout of the desk is not a part of a change of it.
    if (!now.dock) return settled(own ? { ...now, controller: own.controller } : now, [], least);
    const found = settled(now, stays, least);
    // A widget that takes the room of one that stays gives the dock that comes with the desk: else he could not repair it.
    return stays.every(({ widget }) => found.widgets.some((each) => each.widget === widget)) ? found : own;
  };
  /** A layout that comes with the desk, or the one that is stored in its place. */
  const ofDesk = (name: string, own: Layout): LayoutRow => {
    const { of, dock } = own;
    const found = known().find(({ stored }) => stored.of === of && stored.dock === dock);
    return { key: name, name, role: dock ? { dock } : { of: name }, screen: found?.screen, layout: shown(name, found?.stored, own)! };
  };
  const list = createMemo<LayoutRow[]>(() => [
    ...tables.layouts.map((own) => ofDesk(own.of, own)),
    ...known().flatMap(({ screen, stored }) => {
      const layout = stored.dock || stored.of !== undefined ? undefined : shown(screen.id, stored, undefined);
      return layout ? [{ key: screen.id, name: screen.name, screen, layout }] : [];
    }),
  ]);
  const dock = createMemo(() => ofDesk(DOCK, tables.dock));
  const [chosen, setChosen] = createSignal<Key>(desk.first ?? tables.layouts[0].of, { equals: false });
  /** The layout that shows. When it goes, the first one shows. */
  const now = createMemo(() => list().find(({ key }) => String(key) === String(chosen())) ?? list()[0]!);
  const rowOf = (key: Key) => (key === DOCK ? dock() : list().find((each) => each.key === key));

  let last: Promise<unknown> = Promise.resolve();
  const inTurn = (send: () => Promise<Answer>): Promise<Answer> => {
    const sent = last.then(send);
    last = sent.catch(() => {});
    return sent.then((answer) => {
      if (answer.why !== undefined) desk.say(answer.why);
      return answer;
    });
  };
  /** Ends when a picture has each change up to now. */
  let shows: Promise<unknown> = Promise.resolve();
  const change = (key: Key, stored: Stored, quiet = false): Promise<Answer> => {
    const answer = put(key, stored, quiet);
    shows = Promise.allSettled([shows, answer]);
    return answer;
  };
  const put = async (key: Key, stored: Stored, quiet: boolean): Promise<Answer> => {
    const mine: Change = { key, stored };
    const data = write(stored);
    setWaiting((before) => [...before, mine]);
    try {
      const answer = await inTurn(async () => {
        const row = rowOf(key);
        // The engine refuses the id of an own layout that is gone.
        const id = typeof key === "number" ? key : row?.screen?.id ?? waiting().find((each) => each.key === key)?.id ?? null;
        const { why, made } = await putScreen(engine, { id, name: row?.name ?? "", data }, quiet);
        mine.id = made?.[0]?.id;
        return { why, made };
      });
      if (mine.id !== undefined) await screenShows(engine, mine.id, data);
      return answer;
    } finally {
      setWaiting((before) => before.filter((each) => each !== mine));
    }
  };

  return {
    list, dock, now, least, change,
    /** The layout that he selected last. It also tells when he selects the one that shows. */
    chosen,
    show: setChosen,
    /** The text by which a control of a controller knows a layout. A new name does not change it. */
    textOf: ({ key, screen, role }: LayoutRow) => (role || !screen ? String(key) : `#${screen.id}`),
    ofText: (text: string) => list().find(({ key, screen, role }) => (role || !screen ? String(key) : `#${screen.id}`) === text),
    /** The next free name for a copy. */
    nameFor: (typed: string) => {
      const names = new Set(list().map(({ name }) => name));
      const base = typed.trim() || now().name;
      let name = typed.trim() || `${base} 2`;
      for (let number = 2; names.has(name); number++) name = `${base} ${number}`;
      return name;
    },
    /** Stores a new own layout and shows it. False when the engine refused it. */
    make: async (name: string, layout: Layout) => {
      const { columns, rows, widgets, page, controller } = layout;
      const data = write({ columns, rows, widgets, page, controller });
      const { made: [screen] = [] } = await inTurn(() => putScreen(engine, { id: null, name, data }));
      if (!screen) return false;
      await screenShows(engine, screen.id, data);
      setChosen(screen.id);
      return true;
    },
    rename: ({ id }: Things["Screen"], name: string) => inTurn(() => putScreen(engine, { id, name, data: screens().find((each) => each.id === id)?.data ?? "" })),
    /** When Undo brings it back, the first layout still shows. */
    remove: async ({ id }: Things["Screen"]) => {
      const { why } = await inTurn(() => removeScreen(engine, id));
      if (why === undefined && chosen() === id) setChosen(tables.layouts[0].of);
    },
    reset: async ({ key, role, screen }: LayoutRow) => {
      if (role && screen) await change(key, role);
    },
    /** What is stored for a layout, with the changes that wait. Nothing for a layout that is as it comes with the desk. */
    stored: (key: Key): Stored | undefined => lastOf(key)?.stored ?? known().find(({ screen }) => screen.id === rowOf(key)?.screen?.id)?.stored,
    /** Stores what `stored` gave before a change. When this change is the last step of the show, `way` of the show does it, so Undo has no step more. */
    putBack: (key: Key, stored: Stored | undefined, way: "Undo" | "Redo"): Promise<Answer> => {
      const before = shows;
      const isLast = () => { const { steps } = engine.picture() ?? {}; const step = way === "Undo" ? steps?.undo : steps?.redo; return step?.of === "Layout" && step.count === 1 && step.name === rowOf(key)?.name; };
      if (stored && !isLast()) return change(key, stored, true);
      return inTurn(async () => {
        // Only a picture has the id of the screen that goes.
        await before;
        if (isLast()) return { why: await desk.act(way) };
        const id = rowOf(key)?.screen?.id;
        if (id === undefined) return {};
        const answer = await removeScreen(engine, id);
        if (answer.why === undefined) await screenGoes(engine, id);
        return answer;
      });
    },
  };
}
export type Layouts = ReturnType<typeof createLayouts>;
