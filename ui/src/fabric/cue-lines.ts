// What the open cue contains: its lines by kind, which of them show, and which are selected. The engine gives the lines.
import { batch, createComputed, createMemo, createSignal, on, untrack } from "solid-js";
import type { Engine, ShowEdits, TopicAnswer } from "../engine";
import { commandError } from "../refusals";
import { eachPart, pressed, type How } from "./selection";
import type { Fabric } from "./store";
import type { Control, Ref, Taker, What } from "./things";
import { createCues, type Cue } from "./today-cues";
import { createShow } from "./today-show";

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
  "Amount" in what ? what.Amount.of : "Choice" in what ? what.Choice.of : "Raw" in what ? what.Raw.channel : Object.keys(what)[0];
const idOf = ({ kind, on: places, is }: Line) => JSON.stringify([kind, places, "Fx" in is ? is.Fx.key : ofValue(is.Value.what)]);

/** The fixtures and the groups of a line, without its parts. */
export const refsOf = (places: Line["on"]): Ref<"Fixture" | "Group">[] =>
  [...new Map(places.flatMap(({ kind, id }) => (kind === "Fixture" || kind === "Group" ? [[`${kind} ${id}`, { kind, id }] as const] : []))).values()];

type ValueLine = Line & { is: Extract<Line["is"], { Value: unknown }> };
type FxLine = Line & { is: Extract<Line["is"], { Fx: unknown }> };
type Rows = Extract<Extract<ShowEdits[number], { Do: unknown }>["Do"], { Give: unknown }>["Give"]["values"];
/** A value for some places of the cue. `to`: the value of the last one, the others get even steps between. */
export interface CueRow { on: readonly Ref[] | readonly Taker[]; what: What; to?: What }
/** A selected line. It stays selected when its value changes, and when a change joins or splits lines. */
interface Mark { kind: Kind; isFx: boolean; stack?: number; places: ReadonlySet<string> }

export function createCueLines(engine: Engine, desk: Fabric) {
  const cues = desk.part(createCues);
  const [isPressed, setPressed] = createSignal(false);
  // While the mouse is down on a cue, the open one stays open, so no row moves under a drag.
  const open = createMemo<number | undefined>((was) => (isPressed() && was !== undefined ? was : cues.toEdit()?.id));
  const cue = createMemo(() => cues.cues().find(({ id }) => id === open()));
  const answer = desk.watch(() => { const id = open(); return id === undefined || !desk.isOpen("cues") ? undefined : { cue: id }; });
  const entries = createMemo((): Entry[] => {
    const now = answer();
    const lines = now && "CueContents" in now ? now.CueContents.lines : [];
    return [...lines.map((line) => ({ ...line, id: idOf(line) })), ...(cue()?.contains ?? []).map((contained): Entry => ({ id: `Cue stack ${contained.stack}`, kind: "Cue stacks", contained }))];
  });

  const fixturesIn = (refs: readonly Ref[]) => refs.flatMap(({ kind, id }) => (kind === "Fixture" ? [id] : kind === "Group" ? desk.fixturesOf(id) : []));
  /** The fixtures of these places. A group with no fixture counts itself. */
  const placesOf = (refs: readonly Ref[]) => new Set(refs.flatMap((ref) => (ref.kind === "Group" && desk.fixturesOf(ref.id).length === 0 ? [`Group ${ref.id}`] : fixturesIn([ref]).map((id) => `Fixture ${id}`))));
  const markOf = (entry: Entry): Mark => (entry.kind === "Cue stacks" ? { kind: entry.kind, isFx: false, stack: entry.contained.stack, places: new Set() } : { kind: entry.kind, isFx: "Fx" in entry.is, places: placesOf(refsOf(entry.on)) });
  const isOf = (mark: Mark, entry: Entry) => entry.kind === "Cue stacks" ? mark.stack === entry.contained.stack : mark.kind === entry.kind && mark.isFx === "Fx" in entry.is && [...placesOf(refsOf(entry.on))].some((place) => mark.places.has(place));
  const selection = () => JSON.stringify(desk.targets());
  const [marks, setMarks] = createSignal<readonly Mark[]>([]);
  /** The line of the last press: Shift selects from it. */
  const [from, setFrom] = createSignal<string>();
  /** The fixtures that the selected lines made. Another selection shows only what these fixtures do. */
  const [mine, setMine] = createSignal("");
  const [query, setQuery] = createSignal("");
  const [opened, setOpened] = createSignal<readonly Kind[]>([]);
  const only = createMemo(() => (desk.targets().length === 0 || selection() === mine() ? undefined : desk.targets()));
  /** The entries for the selection. A cue stack stays: its fixtures are not on its line. */
  const forSelection = createMemo(() => {
    const to = only();
    if (!to) return entries();
    const [fixtures, groups] = [new Set(fixturesIn(to)), new Set(to.flatMap(({ kind, id }) => (kind === "Group" ? [id] : [])))];
    return entries().filter((entry) => entry.kind === "Cue stacks" || fixturesIn(refsOf(entry.on)).some((id) => fixtures.has(id)) || entry.on.some(({ kind, id }) => kind === "Group" && groups.has(id)));
  });

  /** His last press was on a line, so Remove is for lines and never for the cue, also when the last line is gone. */
  const [inLines, setInLines] = createSignal(false);
  createComputed(on([open, desk.part(createShow).chosen], () => batch(() => { setMarks([]); setOpened([]); setQuery(""); setInLines(false); }), { defer: true }));
  createComputed(on(selection, (now) => { if (now !== untrack(mine)) setMarks([]); }, { defer: true }));

  /** Selects the fixtures of these lines. A group alone stays a group, so a value is also for the fixtures that come into it. With a selection from elsewhere, that one stays. */
  const aim = (ids: readonly string[]) => {
    if (untrack(only)) return;
    const refs = untrack(entries).flatMap((entry) => (ids.includes(entry.id) && entry.kind !== "Cue stacks" ? refsOf(entry.on) : []));
    const [group, ...more] = [...new Set(refs.flatMap(({ kind, id }) => (kind === "Group" ? [id] : [])))];
    if (group !== undefined && more.length === 0 && refs.every(({ kind }) => kind === "Group")) desk.select("Group", [group]);
    else desk.select("Fixture", [...new Set(fixturesIn(refs))]);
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

  /** The cue that the controls change: a line of it is selected. */
  const edited = () => (marks().length > 0 && desk.isOpen("cues") ? cue() : undefined);
  const refOfCue = (id: number) => ({ kind: "Cue" as const, id });
  const change = async (edits: ShowEdits, step: number) => commandError(await engine.change(edits, step));
  /** The lines that give these fixtures and groups a value that `has` takes, and whether each of them has one. */
  const under = <Of extends Line>(to: readonly Taker[], has: (line: Line) => line is Of): { lines: Of[]; isWhole: boolean } => {
    const places = placesOf(to);
    const own = entries().flatMap((entry) => (entry.kind !== "Cue stacks" && has(entry) ? [{ line: entry, at: placesOf(refsOf(entry.on)) }] : [])).filter(({ at }) => [...places].some((place) => at.has(place)));
    return { lines: own.map(({ line }) => line), isWhole: [...places].every((place) => own.some(({ at }) => at.has(place))) };
  };

  return {
    open, cue, only, marked, remove, isMarked, edited,
    /** The lines that give the selected fixtures and groups a value. */
    ofTargets: () => { const places = placesOf(desk.targets()); return entries().filter((entry) => entry.kind !== "Cue stacks" && [...placesOf(refsOf(entry.on))].some((place) => places.has(place))); },
    /** What a control shows for these fixtures while it changes the cue. `held`: the cue has a value for them. */
    shown: (control: Control, to: readonly Taker[]) => {
      const raw = typeof control.of === "object" && "Raw" in control.of ? control.of.Raw : undefined;
      const { lines, isWhole } = under(to, (line): line is ValueLine => "Value" in line.is && JSON.stringify(ofValue(line.is.Value.what)) === JSON.stringify(raw ?? control.of));
      const values = [...new Set(lines.map(({ is }) => JSON.stringify([is.Value.what, is.Value.to])))];
      const what = lines[0]?.is.Value.what as unknown as Control["now"] | undefined;
      return { now: what ?? control.now, mixed: values.length > 1 || lines.some(({ is }) => is.Value.to !== undefined) || (lines.length > 0 && !isWhole), held: lines.length > 0 };
    },
    /** The FX that the cue has for all of these fixtures. */
    fxOf: (to: readonly Taker[]) => {
      const { lines, isWhole } = under(to, (line): line is FxLine => "Fx" in line.is);
      return isWhole && new Set(lines.map(({ is }) => JSON.stringify(is.Fx.fx))).size === 1 ? lines[0]!.is.Fx.fx : undefined;
    },
    give: async (rows: readonly CueRow[], step: number, fx: Rows["fx"] = []) => {
      const to = untrack(edited);
      if (!to || rows.length + fx.length === 0) return undefined;
      const values = { rows: rows.map(({ on: places, ...row }) => ({ on: eachPart(places as readonly Taker[]), ...row })), fx } as unknown as Rows;
      return change([{ Do: { Give: { to: refOfCue(to.id), values } } }], step);
    },
    /** Takes the values of these kinds, or with none the FX, of these fixtures out of the cue. */
    takeOut: async (to: readonly Taker[], step: number, kind?: Line["kind"]) => {
      const from = untrack(edited);
      if (!from) return undefined;
      const places = eachPart(to);
      return change([{ Do: kind ? { TakeOut: { from: refOfCue(from.id), on: places, kinds: [kind] } } : { TakeFxOut: { from: refOfCue(from.id), on: places } } }], step);
    },
    inLines: () => inLines() && desk.isOpen("cues"),
    /** He works with the cue itself again. */
    leave: () => batch(() => { setInLines(false); setMarks([]); }),
    hold: () => { setPressed(true); addEventListener("pointerup", () => setPressed(false), { once: true, capture: true }); },
    entries: forSelection,
    /** The entry with this id, for its line. */
    byId: createMemo(() => new Map(entries().map((entry) => [entry.id, entry]))),
    query, setQuery,
    isShown: (entry: Entry, words: string) => !query() || `${KINDS[entry.kind]} ${words}`.toLowerCase().includes(query().toLowerCase()),
    isLong: () => forSelection().length > MOST,
    isOpen: (kind: Kind) => forSelection().length <= MOST || query() !== "" || opened().includes(kind),
    toggle: (kind: Kind) => setOpened((now) => (now.includes(kind) ? now.filter((each) => each !== kind) : [...now, kind])),
    /** A press on the only selected line ends the selection of it. */
    press: (id: string, how: How) => batch(() => {
      // The cue stays open while a cue stack plays on.
      const now = untrack(open);
      if (now !== undefined && cues.picked().length === 0) cues.pick(now, "only");
      setInLines(true);
      const ids = untrack(marked).map((entry) => entry.id);
      if (how === "only" && ids.length === 1 && ids[0] === id) {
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
