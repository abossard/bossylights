// What the open cue contains: its lines by kind, which of them show, and which are selected. The engine gives the lines.
import { batch, createComputed, createMemo, createSignal, on, untrack } from "solid-js";
import type { Engine, ShowEdits, TopicAnswer } from "../engine";
import { commandError } from "../refusals";
import { eachPart, pressed, type How } from "./selection";
import type { Fabric } from "./store";
import type { Control, Ref, Taker, What } from "./things";
import { createCues, type Cue } from "./today-cues";
import { createShow, type Added } from "./today-show";

export type Line = Extract<TopicAnswer, { CueContents: unknown }>["CueContents"]["lines"][number];
export type Contained = Cue["contains"][number];
/** A line of the engine, or a cue stack that the cue contains. `id` stays while its value changes. */
export type Entry = { id: string } & (Line | { kind: "Cue stacks"; contained: Contained });
export type Kind = Entry["kind"];

export const KINDS: Record<Kind, string> = { Intensity: "Intensity", Colour: "Colour", Position: "Position", Beam: "Beam", StopFx: "No FX", "Cue stacks": "Cue stacks" };
/** With more lines than this, a kind is 1 block until he opens it. */
const MOST = 8;

/** What a value sets. */
export const ofValue = (what: Extract<Line["is"], { Value: unknown }>["Value"]["what"]) =>
  "Amount" in what ? what.Amount.of : "Choice" in what ? what.Choice.of : "Raw" in what ? what.Raw.channel : "PatchPalette" in what ? what.PatchPalette.kind : Object.keys(what)[0];
const idOf = ({ kind, on: places, is }: Line) => JSON.stringify([kind, places, "Fx" in is ? is.Fx.key : "Release" in is.Value.what ? is.Value.what : ofValue(is.Value.what)]);
/** What Release ends for a line: undefined for an FX, for a released value, and for a beam palette, which is more than 1 value. */
export const releaseOf = ({ is }: Line): Control["of"] | undefined => {
  if (!("Value" in is)) return undefined;
  const { what } = is.Value;
  if ("Release" in what || "Palette" in what) return undefined;
  if ("Raw" in what) return { Raw: what.Raw.channel } as Control["of"];
  return ("Setting" in what ? what.Setting.of : ofValue(what)) as Control["of"];
};

/** The fixtures and the groups of a line, without its parts. */
export const refsOf = (places: Line["on"]): Ref<"Fixture" | "Group">[] =>
  [...new Map(places.flatMap(({ kind, id }) => (kind === "Fixture" || kind === "Group" ? [[`${kind} ${id}`, { kind, id }] as const] : []))).values()];

type ValueLine = Line & { is: Extract<Line["is"], { Value: unknown }> };
type FxLine = Line & { is: Extract<Line["is"], { Fx: unknown }> };
type Rows = Extract<Extract<ShowEdits[number], { Do: unknown }>["Do"], { Give: unknown }>["Give"]["values"];
/** A value for some places of the cue. `to`: the value of the last one, the others get even steps between. */
export interface CueRow { on: readonly Ref[] | readonly Taker[]; what: What; to?: What }
/** Places by fixture, or by a group with no fixture: its parts, or null for the whole one. */
type Places = ReadonlyMap<string, ReadonlySet<number> | null>;
/** Whether they have a fixture, or a part of one, in common. */
const overlaps = (one: Places, other: Places) => [...one].some(([key, parts]) => { const also = other.get(key); return also !== undefined && (parts === null || also === null || [...parts].some((part) => also.has(part))); });
/** A selected line. It stays selected when its value changes, and when a change joins or splits lines. */
interface Mark { kind: Kind; isFx: boolean; stack?: number; places: Places }

export function createCueLines(engine: Engine, desk: Fabric) {
  const cues = desk.part(createCues);
  const [isPressed, setPressed] = createSignal(false);
  // While the mouse is down on a cue, the open one stays open, so no row moves under a drag.
  const open = createMemo<number | undefined>((was) => (isPressed() && was !== undefined ? was : cues.toEdit()?.id));
  const cue = createMemo(() => cues.cues().find(({ id }) => id === open()));
  const answer = desk.watch(() => { const id = open(); return id === undefined || !desk.isOpen("cues") ? undefined : { cue: id }; });
  /** All lines that the engine gives: the own ones of the cue, and with `from` those that it has from earlier cues (tracking). */
  const given = createMemo((): readonly Line[] => { const now = answer(); return now && "CueContents" in now ? now.CueContents.lines : []; });
  /** What the cue itself has. */
  const entries = createMemo((): Entry[] => [
    ...given().filter(({ from }) => from === undefined).map((line) => ({ ...line, id: idOf(line) })),
    ...(cue()?.contains ?? []).map((contained): Entry => ({ id: `Cue stack ${contained.stack}`, kind: "Cue stacks", contained })),
  ]);

  const fixturesIn = (refs: readonly Ref[]) => refs.flatMap(({ kind, id }) => (kind === "Fixture" ? [id] : kind === "Group" ? desk.fixturesOf(id) : []));
  /** The places of lines (`part`) and of the selection (`parts`). */
  const placesOf = (on: Line["on"] | readonly Taker[]): Places => {
    const found = new Map<string, Set<number> | null>();
    for (const place of on as readonly (Taker & { part?: number })[]) {
      if (place.kind !== "Fixture" && place.kind !== "Group") continue;
      const parts = place.parts ?? (place.part === undefined ? undefined : [place.part]);
      const keys = place.kind === "Group" && desk.fixturesOf(place.id).length === 0 ? [`Group ${place.id}`] : fixturesIn([place]).map((id) => `Fixture ${id}`);
      for (const key of keys) {
        const now = found.get(key);
        if (!parts) found.set(key, null);
        else if (now === undefined) found.set(key, new Set(parts));
        else for (const part of parts) now?.add(part);
      }
    }
    return found;
  };
  const markOf = (entry: Entry): Mark => (entry.kind === "Cue stacks" ? { kind: entry.kind, isFx: false, stack: entry.contained.stack, places: new Map() } : { kind: entry.kind, isFx: "Fx" in entry.is, places: placesOf(entry.on) });
  const isOf = (mark: Mark, entry: Entry) => entry.kind === "Cue stacks" ? mark.stack === entry.contained.stack : mark.kind === entry.kind && mark.isFx === "Fx" in entry.is && overlaps(placesOf(entry.on), mark.places);
  /** The selected fixtures and parts. A group and its fixtures are the same selection: the Rig selects the fixtures of a group when the frame comes to it. */
  const selection = () => { const to = desk.targets(); return JSON.stringify([[...placesOf(to).keys()].sort(), to.flatMap(({ parts }) => parts ?? [])]); };
  const [marks, setMarks] = createSignal<readonly Mark[]>([]);
  /** The line of the last press: Shift selects from it. */
  const [from, setFrom] = createSignal<string>();
  /** The fixtures that the selected lines made. Another selection shows only what these fixtures do. */
  const [mine, setMine] = createSignal("");
  const [query, setQuery] = createSignal("");
  const [opened, setOpened] = createSignal<readonly (Kind | "Earlier")[]>([]);
  const only = createMemo(() => (desk.targets().length === 0 || selection() === mine() ? undefined : desk.targets()));
  /** The entries for the selection. A cue stack stays: its fixtures are not on its line. */
  const forSelection = createMemo(() => {
    const to = only();
    if (!to) return entries();
    const places = placesOf(to);
    return entries().filter((entry) => entry.kind === "Cue stacks" || overlaps(placesOf(entry.on), places));
  });

  /** What the cue has from earlier cues, for the selection. A value that an earlier cue released is on no place, so it has no line here. */
  const earlier = createMemo((): (Line & { id: string })[] => {
    const places = only() && placesOf(only()!);
    return given().filter(({ from, is, on }) => from !== undefined && !("Value" in is && "Release" in is.Value.what) && (!places || overlaps(placesOf(on), places)))
      .map((line) => ({ ...line, id: `From ${line.from} ${idOf(line)}` }));
  });

  /** His last press was on a line, so Remove is for lines and never for the cue, also when the last line is gone. */
  const [inLines, setInLines] = createSignal(false);
  createComputed(on([open, desk.part(createShow).chosen], () => batch(() => { setMarks([]); setOpened([]); setQuery(""); setInLines(false); }), { defer: true }));
  createComputed(on(selection, (now) => { if (now !== untrack(mine)) setMarks([]); }, { defer: true }));

  /** Selects the fixtures of these lines. A group alone stays a group, so a value is also for the fixtures that come into it. With a selection from elsewhere, that one stays. */
  const aim = (ids: readonly string[]) => {
    if (untrack(only)) return;
    const places = untrack(entries).flatMap((entry) => (ids.includes(entry.id) && entry.kind !== "Cue stacks" ? entry.on : []));
    const refs = refsOf(places);
    const [group, ...more] = [...new Set(refs.flatMap(({ kind, id }) => (kind === "Group" ? [id] : [])))];
    if (group !== undefined && more.length === 0 && refs.every(({ kind }) => kind === "Group")) desk.select("Group", [group]);
    else desk.select("Fixture", [...new Set(fixturesIn(refs))]);
    // Parts of 1 panel stay parts, so a value is only for them.
    const parts = places.flatMap(({ part }) => part ?? []);
    if (parts.length > 0 && parts.length === places.length && new Set(places.map(({ id }) => id)).size === 1) desk.pixels.pick(parts);
    setMine(untrack(selection));
  };

  const isMarked = (entry: Entry) => marks().some((mark) => isOf(mark, entry));
  const marked = () => entries().filter(isMarked);
  const select = (ids: readonly string[]) => { setMarks(untrack(entries).filter(({ id }) => ids.includes(id)).map(markOf)); aim(ids); };
  /** Takes the selected lines out of the cue, in 1 step of Undo, and selects the line after them. */
  const remove = async () => {
    const [from, gone] = [untrack(cue), untrack(marked)];
    if (!from || gone.length === 0) return;
    const of = { kind: "Cue" as const, id: from.id };
    const stacks = new Set(gone.flatMap((entry) => (entry.kind === "Cue stacks" ? [entry.contained.stack] : [])));
    const edits: ShowEdits = [
      ...gone.flatMap((entry): ShowEdits[number][] => (entry.kind === "Cue stacks" ? [] : "Fx" in entry.is ? [{ Do: { TakeFxOut: { from: of, on: entry.on } } }] : [{ Do: { TakeOut: { from: of, on: entry.on, kinds: [entry.kind] } } }])),
      ...(stacks.size > 0 ? [{ Set: { of, to: { contains: from.contains.filter(({ stack }) => !stacks.has(stack)) } } }] : []),
    ];
    const list = untrack(forSelection);
    const after = list.slice(list.findIndex((entry) => gone.includes(entry)) + 1).filter((entry) => !gone.includes(entry)).map(({ id }) => id);
    setMarks([]);
    const why = commandError(await engine.change(edits, engine.newStep()));
    desk.say(why);
    if (why !== undefined) return;
    // The lines of the engine can come after its answer, and the next line keeps its id.
    const next = untrack(entries).find((entry) => after.includes(entry.id));
    if (next) batch(() => {
      if (!untrack(opened).includes(next.kind)) setOpened([...untrack(opened), next.kind]);
      setFrom(next.id);
      select([next.id]);
    });
  };

  /** Ends these values from this cue on. In the cue that he edits, the programmer lets them go too. */
  const release = async (lines: readonly Line[]) => {
    const to = untrack(cue);
    const rows = lines.flatMap((line) => { const of = releaseOf(line); return of === undefined ? [] : [{ on: line.on, of }]; });
    if (!to || rows.length === 0) return;
    const step = engine.newStep();
    const values = { rows: rows.map(({ on: places, of }) => ({ on: places, what: { Release: of } })), fx: [] } as unknown as Rows;
    const why = commandError(await engine.change([{ Do: { Give: { to: { kind: "Cue", id: to.id }, values } } }], step));
    desk.say(why);
    if (why !== undefined) return;
    setMarks([]);
    const edited = untrack(cues.editing);
    if (!edited || edited.stack !== untrack(cues.stack)?.id || edited.cue !== to.number) return;
    for (const { on: places, of } of rows) {
      const takers = places.flatMap(({ kind, id, part }): Taker[] => (kind === "Fixture" || kind === "Group" ? [{ kind, id, ...(part === undefined ? {} : { parts: [part] }) }] : []));
      await desk.values.releaseHeld(takers, of, step);
    }
  };

  /** Where a change of the selected lines goes. A line of parts keeps to its parts, also where the desk selects only the whole fixture. */
  const placesFor = (to: readonly Taker[]) => {
    const own = untrack(selection) === untrack(mine) ? untrack(marked).flatMap((entry) => (entry.kind === "Cue stacks" ? [] : entry.on)) : [];
    return own.length > 0 && own.every(({ part }) => part !== undefined) ? own : eachPart(to);
  };
  /** The cue that the controls change: a line of it is selected. */
  const edited = () => (marks().length > 0 && desk.isOpen("cues") ? cue() : undefined);
  const refOfCue = (id: number) => ({ kind: "Cue" as const, id });
  const change = async (edits: ShowEdits, step: number) => commandError(await engine.change(edits, step));
  /** The lines that give these fixtures and groups a value that `has` takes, and whether each of them has one. */
  const under = <Of extends Line>(to: readonly Taker[], has: (line: Line) => line is Of): { lines: Of[]; isWhole: boolean } => {
    const places = placesOf(to);
    const own = entries().flatMap((entry) => (entry.kind !== "Cue stacks" && has(entry) ? [{ line: entry, at: placesOf(entry.on) }] : [])).filter(({ at }) => overlaps(at, places));
    return { lines: own.map(({ line }) => line), isWhole: [...places.keys()].every((place) => own.some(({ at }) => at.has(place))) };
  };

  /** A value of a line as a control shows it. A linked colour palette is its colour. A linked position palette has no 1 pan and tilt. */
  const asShown = (what: ValueLine["is"]["Value"]["what"] | undefined): Control["now"] | undefined => {
    if (!what || !("PatchPalette" in what)) return what as unknown as Control["now"] | undefined;
    const palette = what.PatchPalette.kind === "Colour" ? engine.picture()?.palettes[what.PatchPalette.number - 1] : undefined;
    if (!palette) return undefined;
    const { red, green, blue } = palette.colour;
    return { Colour: { red: (red * 100) / 65535, green: (green * 100) / 65535, blue: (blue * 100) / 65535 } };
  };

  /** The selected fixtures, groups and parts that the cue does not have. */
  const missing = createMemo((): readonly Taker[] => {
    const to = only();
    if (!to) return [];
    const have = placesOf(entries().flatMap((entry) => (entry.kind === "Cue stacks" ? [] : entry.on)));
    return to.flatMap((ref): Taker[] => {
      if (!ref.parts) return [...placesOf([ref]).keys()].some((place) => !have.has(place)) ? [ref] : [];
      const had = have.get(`Fixture ${ref.id}`);
      const parts = had === null ? [] : ref.parts.filter((part) => !had?.has(part));
      return parts.length > 0 ? [{ ...ref, parts }] : [];
    });
  });
  /** They get the intensity at 100% and white, and their lines are selected. */
  const add = async () => {
    const [to, added] = [untrack(cue), untrack(missing)];
    if (!to || added.length === 0) return;
    const on = eachPart(added);
    const rows = [{ on, what: { Amount: { of: "Intensity", at: 100 } } }, { on, what: { Colour: { red: 100, green: 100, blue: 100 } } }];
    const why = await change([{ Do: { Give: { to: refOfCue(to.id), values: { rows, fx: [] } as unknown as Rows } } }], engine.newStep());
    desk.say(why);
    if (why !== undefined) return;
    const places = placesOf(added);
    batch(() => {
      setOpened(Object.keys(KINDS) as Kind[]);
      setInLines(true);
      setMarks(untrack(entries).filter((entry) => entry.kind !== "Cue stacks" && overlaps(placesOf(entry.on), places)).map(markOf));
    });
  };
  /** A cue stack goes into the cue with this id. */
  const contain = async (id: number, stack: number) => {
    const to = untrack(cues.cues).find((each) => each.id === id);
    if (!to) return;
    if (to.contains.some((each) => each.stack === stack)) return desk.say(`${desk.part(createShow).stackOf(stack)?.name ?? "Cue stack"}: already in the cue`);
    const contains = [...to.contains, { stack, advance: "AsCues" as const, order: "Loop" as const }];
    const why = await change([{ Set: { of: refOfCue(id), to: { contains } } }], engine.newStep());
    desk.say(why);
    if (why === undefined) { cues.pick(id, "only"); setOpened(Object.keys(KINDS) as Kind[]); }
  };
  /** A palette, a gobo or an FX goes into the cue with this id: on the fixtures of the line with `line`, else on the ones that the thing names. */
  const put = async (id: number, what: Extract<Added, { source: unknown }>, line?: string) => {
    const entry = line === undefined || id !== untrack(open) ? undefined : untrack(entries).find((each) => each.id === line);
    const refs = entry && entry.kind !== "Cue stacks" ? refsOf(entry.on) : undefined;
    const [group, ...more] = refs ?? [];
    const at = !refs ? { on: what.on, fixtures: what.fixtures }
      : group?.kind === "Group" && more.length === 0 ? { on: desk.get(group)?.name ?? null, fixtures: [] }
      : { on: null, fixtures: fixturesIn(refs) };
    const why = await change([{ Do: { Add: { what: what.source, name: what.name, ...at, page: null, cell: null, into: id } } }], engine.newStep());
    desk.say(why);
    if (why === undefined) cues.pick(id, "only");
  };
  /** The cue stack from which he opened a contained one, and that one. */
  const [came, setCame] = createSignal<{ from: number; to: number }>();
  const openStack = (to: number) => {
    const from = desk.part(createShow).chosen();
    const id = from && "stack" in from ? from.stack : cues.stack()?.id;
    if (id !== undefined) setCame({ from: id, to });
    cues.open(to);
  };
  /** The cue stack to go back to, while the one that he opened from it shows. */
  const back = () => { const now = came(); return now && cues.stack()?.id === now.to ? desk.part(createShow).stackOf(now.from) : undefined; };
  /** How this cue takes the cue stack that it contains. */
  const setHow = async (stack: number, how: Partial<Contained>) => {
    const to = untrack(cue);
    if (!to) return;
    desk.say(await change([{ Set: { of: refOfCue(to.id), to: { contains: to.contains.map((each) => (each.stack === stack ? { ...each, ...how } : each)) } } }], engine.newStep()));
  };
  /** Where the thing that he drags goes now: a cue, or a line of it. */
  const [aimed, setAimed] = createSignal<{ cue: number; line: string | undefined }>();

  return {
    open, cue, only, marked, remove, release, earlier,
    /** Opens the cue from which a line comes. */
    openEarlier: (id: number) => cues.pick(id, "only"),
    /** The number of a cue of the open cue stack. */
    numberOf: (id: number) => cues.cues().find((each) => each.id === id)?.number,
    /** Whether the lines from earlier cues show: a long list of them is 1 block. */
    showsEarlier: () => forSelection().length + earlier().length <= MOST || query() !== "" || opened().includes("Earlier"),
    isManyEarlier: () => forSelection().length + earlier().length > MOST,
    toggle: (kind: Kind | "Earlier") => setOpened((now) => (now.includes(kind) ? now.filter((each) => each !== kind) : [...now, kind])),
 isMarked, edited, missing, add, contain, put, aimed, setAimed, back, setHow,
    goBack: () => { const to = untrack(back); setCame(undefined); if (to) cues.open(to.id); },
    /** The lines that give the selected fixtures and groups a value. */
    ofTargets: () => { const places = placesOf(desk.targets()); return entries().filter((entry) => entry.kind !== "Cue stacks" && overlaps(placesOf(entry.on), places)); },
    /** What a control shows for these fixtures while it changes the cue. `held`: the cue has a value for them. */
    shown: (control: Control, to: readonly Taker[]) => {
      const raw = typeof control.of === "object" && "Raw" in control.of ? control.of.Raw : undefined;
      const { lines, isWhole } = under(to, (line): line is ValueLine => "Value" in line.is && JSON.stringify(ofValue(line.is.Value.what)) === JSON.stringify(raw ?? control.of));
      const values = [...new Set(lines.map(({ is }) => JSON.stringify([is.Value.what, is.Value.to])))];
      return { now: asShown(lines[0]?.is.Value.what) ?? control.now, mixed: values.length > 1 || lines.some(({ is }) => is.Value.to !== undefined) || (lines.length > 0 && !isWhole), held: lines.length > 0 };
    },
    /** The FX that the cue has for all of these fixtures. */
    fxOf: (to: readonly Taker[]) => {
      const { lines, isWhole } = under(to, (line): line is FxLine => "Fx" in line.is);
      return isWhole && new Set(lines.map(({ is }) => JSON.stringify(is.Fx.fx))).size === 1 ? lines[0]!.is.Fx.fx : undefined;
    },
    give: async (rows: readonly CueRow[], step: number, fx: Rows["fx"] = []) => {
      const to = untrack(edited);
      if (!to || rows.length + fx.length === 0) return undefined;
      const values = { rows: rows.map(({ on: places, ...row }) => ({ on: placesFor(places as readonly Taker[]), ...row })), fx } as unknown as Rows;
      return change([{ Do: { Give: { to: refOfCue(to.id), values } } }], step);
    },
    /** The pan and the tilt that the cue has for these fixtures, in degrees: each value, and both ends of a range. */
    angles: (to: readonly Taker[]) => under(to, (line): line is ValueLine => "Value" in line.is && ofValue(line.is.Value.what) === "Position").lines
      .flatMap(({ is }) => [is.Value.what, is.Value.to].flatMap((what) => (what && "Position" in what && "Angles" in what.Position ? [what.Position.Angles] : []))),
    /** Takes 1 value, or with none the FX, of these fixtures out of the cue. */
    takeOut: async (to: readonly Taker[], step: number, of?: Control["of"]) => {
      const from = untrack(edited);
      if (!from) return undefined;
      const places = placesFor(to);
      return change([{ Do: of === undefined ? { TakeFxOut: { from: refOfCue(from.id), on: places } } : { TakeOut: { from: refOfCue(from.id), on: places, kinds: [], of: [of] } } }] as unknown as ShowEdits, step);
    },
    inLines: () => inLines() && desk.isOpen("cues"),
    /** He works with the cue itself again. */
    leave: () => batch(() => { setInLines(false); setMarks([]); }),
    hold: () => { setPressed(true); addEventListener("pointerup", () => setPressed(false), { once: true, capture: true }); },
    entries: forSelection,
    /** The entry with this id, for its line. */
    byId: createMemo(() => new Map<string, Entry>([...entries(), ...earlier()].map((entry) => [entry.id, entry]))),
    query, setQuery,
    isLong: () => forSelection().length > MOST,
    isOpen: (kind: Kind) => forSelection().length <= MOST || query() !== "" || opened().includes(kind),
    /** A press on the only selected line ends the selection of it. */
    press: (id: string, how: How) => batch(() => {
      // The cue stays open while a cue stack plays on.
      const now = untrack(open);
      if (now !== undefined && cues.picked().length === 0) cues.pick(now, "only");
      setInLines(true);
      const ids = untrack(marked).map((entry) => entry.id);
      if (how === "only" && ids.length === 1 && ids[0] === id) {
        const entry = untrack(entries).find((each) => each.id === id);
        // A second press on the line of a cue stack opens it.
        if (entry?.kind === "Cue stacks") return openStack(entry.contained.stack);
        setMarks([]);
        if (selection() === mine()) desk.select("Fixture", []);
        return;
      }
      const next = pressed({ ids, ...(from() === undefined ? {} : { from: from()! }) }, id, how, untrack(forSelection).map((entry) => entry.id));
      setFrom(next.from);
      select(next.ids);
    }),
  };
}
