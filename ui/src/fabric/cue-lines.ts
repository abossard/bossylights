// What the open cue contains: its lines by kind, which of them show, and which are selected. The engine gives the lines.
import { batch, createComputed, createMemo, createSignal, on, untrack } from "solid-js";
import type { Engine, ShowEdits, TopicAnswer } from "../engine";
import { commandError } from "../refusals";
import { NOTHING, pressed, type How, type Selection } from "./selection";
import type { Fabric } from "./store";
import type { Ref } from "./things";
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
  const selection = () => JSON.stringify(desk.targets());
  const [marks, setMarks] = createSignal<Selection<string>>(NOTHING);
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
  createComputed(on([open, desk.part(createShow).chosen], () => batch(() => { setMarks(NOTHING); setOpened([]); setQuery(""); setInLines(false); }), { defer: true }));
  createComputed(on(selection, (now) => { if (now !== untrack(mine)) setMarks(NOTHING); }, { defer: true }));

  /** Selects the fixtures of these lines. A group alone stays a group, so a value is also for the fixtures that come into it. With a selection from elsewhere, that one stays. */
  const aim = (ids: readonly string[]) => {
    if (untrack(only)) return;
    const refs = untrack(entries).flatMap((entry) => (ids.includes(entry.id) && entry.kind !== "Cue stacks" ? refsOf(entry.on) : []));
    const [group, ...more] = [...new Set(refs.flatMap(({ kind, id }) => (kind === "Group" ? [id] : [])))];
    if (group !== undefined && more.length === 0 && refs.every(({ kind }) => kind === "Group")) desk.select("Group", [group]);
    else desk.select("Fixture", [...new Set(fixturesIn(refs))]);
    setMine(untrack(selection));
  };

  const marked = () => entries().filter((entry) => marks().ids.includes(entry.id));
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
    setMarks(NOTHING);
    const why = commandError(await engine.change(edits, engine.newStep()));
    desk.say(why);
    if (why !== undefined) return;
    // The lines of the engine can come after its answer, and the next line keeps its id.
    const next = untrack(entries).find((entry) => after.includes(entry.id));
    if (next) batch(() => {
      if (!untrack(opened).includes(next.kind)) setOpened([...untrack(opened), next.kind]);
      setMarks({ ids: [next.id], from: next.id });
      aim([next.id]);
    });
  };

  return {
    open, cue, only, marked, remove,
    inLines: () => inLines() && desk.isOpen("cues"),
    /** He works with the cue itself again. */
    leave: () => batch(() => { setInLines(false); setMarks(NOTHING); }),
    hold: () => { setPressed(true); addEventListener("pointerup", () => setPressed(false), { once: true, capture: true }); },
    entries: forSelection,
    /** The entry with this id, for its line. */
    byId: createMemo(() => new Map(entries().map((entry) => [entry.id, entry]))),
    query, setQuery,
    isShown: (entry: Entry, words: string) => !query() || `${KINDS[entry.kind]} ${words}`.toLowerCase().includes(query().toLowerCase()),
    isLong: () => forSelection().length > MOST,
    isOpen: (kind: Kind) => forSelection().length <= MOST || query() !== "" || opened().includes(kind),
    toggle: (kind: Kind) => setOpened((now) => (now.includes(kind) ? now.filter((each) => each !== kind) : [...now, kind])),
    isMarked: (id: string) => marks().ids.includes(id),
    /** A press on the only selected line ends the selection of it. */
    press: (id: string, how: How) => batch(() => {
      // The cue stays open while a cue stack plays on.
      const now = untrack(open);
      if (now !== undefined && cues.picked().length === 0) cues.pick(now, "only");
      setInLines(true);
      const { ids } = marks();
      if (how === "only" && ids.length === 1 && ids[0] === id) {
        setMarks(NOTHING);
        if (selection() === mine()) desk.select("Fixture", []);
        return;
      }
      const next = pressed(marks(), id, how, untrack(forSelection).map((entry) => entry.id));
      setMarks(next);
      aim(next.ids);
    }),
  };
}
