// The messages of today for Auto-DJ: its rules, what the engine says that they do, and each change. No widget of the layout Auto-DJ knows a message.
import { batch, createMemo, createSignal } from "solid-js";
import type { Engine, ShowEdits, ShowThings } from "../engine";
import { commandError } from "../refusals";
import { drawn, placeFor, samePlace, whyNot, type Part, type Place } from "../rules/place";
import { createSongDesk } from "./song";
import type { Fabric } from "./store";
import type { SongRow } from "./today-song";
import { createShow } from "./today-show";
import { counted } from "../counted.ts";

type Is = ShowThings["things"][number]["is"];
type Record_ = Extract<Is, { Rule: unknown }>["Rule"];
/** A rule of the list. A negative `id` is a rule that he started and that has no cue stack yet: it is not in the show. */
export type Rule = { id: number } & Record_;
export type Way = Rule["pick"];
export type SongRules = NonNullable<ReturnType<Engine["picture"]>>["song_rules"][number];
export type Piece = SongRules["pieces"][number];

/** A song of the list with its phases in bars and what the rules select there. */
export interface Plan {
  row: SongRow;
  note: SongRules["note"];
  parts: readonly Part[];
  bars: number;
  pieces: readonly Piece[];
  /** The bars in which nothing plays. */
  empty: SongRules["empty"];
}
/** What a rule does at the Playhead. `k` is the block of the row that says it, and `by` is the rule above that hides it. */
export interface State {
  is: "plays" | "here" | "soon" | "not" | "never" | "off" | "empty";
  text: string;
  k: number;
  by?: number | undefined;
}

/** The bar of a time of a song, and the time of a bar. The pieces say both, also in a song with no beat grid. */
export function barAt({ pieces, bars }: Plan, ms: number): number {
  const at = pieces.find(({ end }) => ms < end);
  if (!at) return bars;
  return at.start_bar + Math.max(0, (ms - at.start) / (at.end - at.start)) * (at.end_bar - at.start_bar);
}
export function timeAt({ pieces }: Plan, bar: number): number {
  const at = pieces.find(({ end_bar }) => bar < end_bar) ?? pieces.at(-1);
  return at ? at.start + ((bar - at.start_bar) / (at.end_bar - at.start_bar)) * (at.end - at.start) : 0;
}

/** The rules that are there for a start: place, the names of the cue stacks, the way to select, and after how many bars it selects again. */
const step = (is: Place["path"][number]["is"]) => ({ is, not: false });
const at = (more: Partial<Place>): Place => ({ path: [step("Drop")], at: 0, span: null, nth: null, bpm: null, ...more });
const WHOLE_DROP = at({});
const READY: readonly (readonly [Place, readonly string[], Way, number | null])[] = [
  [at({ path: [step(null), step("Drop")], span: { edge: "End", bars: 4 } }), ["Chase", "Sparkle"], "NoRepeat", null],
  [at({ span: { edge: "Start", bars: 2 } }), ["Strobe"], "InOrder", null],
  [WHOLE_DROP, ["Colour chase", "Rainbow", "Red"], "NoRepeat", 16],
  [at({ path: [step("Buildup")] }), ["Violet", "Wave"], "InOrder", null],
  [at({ path: [step("Breakdown")] }), ["Cyan", "Blue"], "NoRepeat", 16],
  [at({ path: [step("Intro")] }), ["Amber", "Warm white"], "Random", null],
];

/** `{ New: n }` is the thing that the edits before made. */
const refOf = <Id,>(id: Id) => ({ kind: "Rule" as const, id });

export function createAutoDj(engine: Engine, desk: Fabric) {
  const { picture } = engine;
  const song = desk.part(createSongDesk);
  const show = desk.part(createShow);

  const [records, setRecords] = createSignal<ReadonlyMap<number, Record_>>(new Map());
  const [order, setOrder] = createSignal<readonly number[]>([]);
  engine.onThings(({ all, things, order: now, removed }) => batch(() => {
    setRecords((before) => {
      const next = new Map(all ? [] : before);
      for (const { kind, id } of removed) if (kind === "Rule") next.delete(id);
      for (const { id, is } of things) if ("Rule" in is) next.set(id, is.Rule);
      return next;
    });
    if (all || now.Rule) setOrder(now.Rule ?? []);
  }));
  const saved = createMemo<readonly Rule[]>(() => order().flatMap((id) => { const record = records().get(id); return record ? [{ id, ...record }] : []; }));

  const [draft, setDraft] = createSignal<Rule>();
  const [selected, setSelected] = createSignal<number>();
  /** The rule as it was before he changed its place. */
  const [keep, setKeep] = createSignal<Rule>();
  /** The rules of the list, the top one first, with the one that he started. */
  const rules = createMemo<readonly Rule[]>(() => { const own = draft(); if (!own) return saved(); const at = placeFor(saved().map(({ place }) => place), own.place); return [...saved().slice(0, at), own, ...saved().slice(at)]; });
  const ruleOf = (id: number | undefined) => rules().find((rule) => rule.id === id);
  const rule = () => ruleOf(selected());
  const numberOf = (id: number) => rules().findIndex((each) => each.id === id) + 1;
  /** Selects a rule. A rule with no cue stack that he started goes when he selects another one. */
  const select = (id: number | undefined) => { if (id !== selected()) batch(() => { setSelected(id); setKeep(undefined); if (draft()?.id !== id) setDraft(undefined); }); };

  const auto = createMemo(() => picture()?.auto_dj);
  const on = () => auto()?.on === true;
  const songRules = createMemo(() => picture()?.song_rules);
  const plans = createMemo<ReadonlyMap<string, Plan>>(() => {
    const rows = new Map(song.list().map((row) => [row.hash, row]));
    return new Map((songRules() ?? []).flatMap(({ song: hash, note, pieces, empty }) => {
      const row = rows.get(hash);
      if (!row) return [];
      const parts: Part[] = [];
      for (const { phase, start_bar, end_bar } of pieces) {
        const last = parts[phase];
        parts[phase] = { is: note === "NoPhases" ? null : row.phases[phase]?.label ?? null, from: last?.from ?? start_bar, to: end_bar };
      }
      return [[hash, { row, note, parts, bars: pieces.at(-1)?.end_bar ?? 0, pieces, empty }]];
    }));
  });
  /** The open song. */
  const shown = createMemo(() => { const hash = song.open()?.hash; return hash === undefined ? undefined : plans().get(hash); });
  /** The bar of the Playhead of the open song. A time on the line of a bar is in that bar. */
  const bar = () => { const now = shown(); return now ? barAt(now, song.playhead()) + 0.01 : 0; };
  const partAt = (plan: Plan, at: number) => plan.parts.findIndex(({ from, to }) => from <= at && at < to);
  /** The piece of the open song at the Playhead. */
  const piece = () => shown()?.pieces.find(({ start_bar, end_bar }) => start_bar <= bar() && bar() < end_bar);
  /** Whether a song plays, the open one or another one. */
  const playing = () => picture()?.song_that_plays.runs === true;

  const stateOf = (of: Rule): State => {
    const k = of.place.at;
    const says = (is: State["is"], text: string, more?: Partial<State>): State => ({ is, text, k, ...more });
    if (of.off) return says("off", "Off");
    if (of.stacks.length === 0) return says("empty", "Add a cue stack");
    const now = auto()?.rules.find((each) => each.rule === of.id)?.is;
    const count = (bars: number) => counted(bars, "bar");
    if (typeof now === "object" && "Never" in now) { const { by } = now.Never; return says("never", by === null ? "Never plays: no song has this shape" : `Never plays: rule ${numberOf(by)} above hides it`, { by: by ?? undefined }); }
    if (!on() || now === undefined || now === "NoSong") return says("not", "");
    if (now === "Here") return !song.other() && song.runs() ? says("plays", "Plays now") : says("here", "Starts with Play");
    if (now === "OwnShow") return says("not", "This song has its own cues");
    if (now === "NotInSong") return says("not", "Not in this song");
    if (now === "BarsOver") return says("not", "Its bars are over");
    if (now === "NotAgain") return says("not", "Not again in this song");
    if (now === "End") return says("not", "The song is over");
    if (now === "Off" || now === "Empty") return says("not", "");
    if ("Under" in now) return says("not", `Rule ${numberOf(now.Under.by)} above wins`);
    if ("Later" in now) return says("soon", `In ${count(now.Later.bars)}`);
    const plan = shown();
    const part = plan ? partAt(plan, bar()) : -1;
    if (!plan || part < 0) return says("not", "");
    const why = whyNot(of.place, now.Not.why, plan.parts, part, plan.row.bpm);
    return says("not", why.text, { k: why.k });
  };

  const change = async (edits: ShowEdits) => {
    const reply = await engine.change(edits, engine.newStep());
    const why = commandError(reply);
    desk.say(why);
    return why === undefined ? (typeof reply === "object" && "Made" in reply ? reply.Made.made : []) : undefined;
  };
  const set = (id: number, to: Partial<Record_>) => change([{ Set: { of: refOf(id), to } }]);
  /** 2 quick presses on cue stacks go one after the other. */
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T,>(make: () => Promise<T>) => { const made = last.then(make); last = made.catch(() => {}); return made; };

  let drafts = 0;
  const newRule = (place: Place) => {
    const id = --drafts;
    batch(() => { setDraft({ id, place, stacks: [], pick: "Random", every: null, off: false }); setSelected(id); setKeep(undefined); });
    return id;
  };
  /** The phase at the Playhead as a whole, or a Drop while there is no song. */
  const placeNow = () => {
    const plan = shown();
    if (!plan) return WHOLE_DROP;
    const at = Math.max(0, partAt(plan, bar()));
    return drawn(plan.parts, at, plan.parts[at]!.from, at, plan.parts[at]!.to);
  };
  /** Selects the rule with this place, or starts one. */
  const pickPlace = (place: Place) => {
    const old = rules().find((each) => samePlace(each.place, place));
    if (!old) return newRule(place);
    select(old.id);
    return old.id;
  };
  const reshape = (id: number, place: Place) => {
    const was = ruleOf(id);
    if (!was || samePlace(was.place, place)) return;
    if (id < 0) return void setDraft({ ...was, place });
    const before = keep() ?? (was.stacks.length > 0 ? was : undefined);
    setKeep(before && !samePlace(before.place, place) ? before : undefined);
    void set(id, { place });
  };
  /** Puts the rule as it was before he changed its place below it again. */
  const keepOld = () => {
    const was = keep();
    const list = saved();
    const now = list.findIndex((each) => each.id === selected());
    if (!was || now < 0) return;
    const before = list[Math.max(now + 1, placeFor(list.map(({ place }) => place), was.place))];
    const { id: _, ...record } = was;
    setKeep(undefined);
    void change([{ Put: { new: 1, is: { Rule: record } } }, { Order: { of: refOf({ New: 1 }), before: before ? refOf(before.id) : null } }]);
  };
  const addStack = (id: number, stack: number) => inTurn(async () => {
    let to = id;
    const own = draft();
    if (own?.id === id) {
      const { id: _, ...record } = own;
      const made = (await change([{ Put: { new: 1, is: { Rule: record } } }]))?.[0]?.id;
      if (made === undefined) return;
      batch(() => { setDraft(undefined); if (selected() === id) setSelected(made); });
      to = made;
    }
    // A rule that the last press made is maybe not in the list yet.
    const stacks = records().get(to)?.stacks ?? [];
    if (stacks.includes(stack)) desk.say(`Rule ${numberOf(to)} already has ${show.stackOf(stack)?.name}`);
    else await set(to, { stacks: [...stacks, stack] });
  });
  /** Which cue stack it takes, and after how many bars it selects again. */
  const setThen = (id: number, to: Partial<Pick<Record_, "pick" | "every">>) => { const own = draft(); if (own?.id === id) setDraft({ ...own, ...to }); else void set(id, to); };
  const dropStack = (id: number, stack: number) => void set(id, { stacks: (ruleOf(id)?.stacks ?? []).filter((each) => each !== stack) });
  /** Moves a rule to the place `to` of the list, from 0. */
  const move = (id: number, to: number) => {
    const before = saved().filter((each) => each.id !== id)[Math.max(0, to)];
    if (id > 0) void change([{ Order: { of: refOf(id), before: before ? refOf(before.id) : null } }]);
  };
  const toggle = (id: number) => { const now = ruleOf(id); if (now && id > 0) void set(id, { off: !now.off }); };
  const remove = (id: number) => {
    if (id < 0) return select(undefined);
    const list = rules();
    const at = list.findIndex((each) => each.id === id);
    const next = list[at + 1] ?? list[at - 1];
    if (selected() === id) select(next?.id);
    void change([{ Remove: refOf(id) }]);
  };
  const copy = async (id: number) => { const made = (await change([{ Do: { Copy: refOf(id) } }]))?.[0]?.id; if (made !== undefined) select(made); };
  /** A rule for each kind of phase, with the cue stacks of the show that have these names. */
  const addReady = async () => {
    const idOf = (name: string) => show.stacks().find((each) => each.name === name)?.id;
    setDraft(undefined);
    const made = await change(READY.map(([place, names, pick, every], at) => ({ Put: { new: at + 1, is: { Rule: { place, stacks: names.flatMap((name) => idOf(name) ?? []), pick, every, off: false } } } })));
    if (made) select(made[READY.findIndex(([place]) => place === WHOLE_DROP)]?.id);
  };
  const setOn = async (next: boolean) => desk.say(commandError(await engine.command({ SetAutoDj: { on: next } })));

  /** The song beside the open one in the list. After the last one comes the first one. */
  const songBeside = (by: number) => { const list = song.list(); const at = list.findIndex(({ hash }) => hash === song.open()?.hash); return list[(at + by + list.length) % list.length]; };
  /** To a bar of a song. What played goes on playing from there. `start`: it plays from there. */
  const go = async (row: SongRow, to: number, start = false) => {
    const goes = start || playing();
    const isOther = row.hash !== song.open()?.hash;
    if (isOther && playing()) await song.ask(song.pause());
    if (isOther && !await song.ask(song.show(row.place))) return;
    const plan = plans().get(row.hash);
    await song.jump(plan ? timeAt(plan, to) : 0);
    if (goes && (isOther || !song.runs())) await song.startPlay();
  };
  /** Shows a song at a bar, and does not change what plays. */
  const look = async (plan: Plan, to: number) => {
    const plays = (song.other()?.hash ?? (playing() ? song.open()?.hash : undefined)) === plan.row.hash;
    if (plan.row.hash !== song.open()?.hash && !await song.ask(song.show(plan.row.place))) return;
    if (!plays) await song.jump(timeAt(plan, to));
  };
  /** Play and Pause. While a song plays it pauses that one, also when he looks at another one. */
  const play = () => void (song.other() && playing() ? song.ask(song.pause()) : song.play());

  return {
    rules, ruleOf, rule, selected, select, numberOf, stateOf, keep, keepOld,
    placeNow, newRule, pickPlace, reshape, addStack, setThen, dropStack, move, toggle, remove, copy, addReady,
    on, setOn, auto, plans, shown, bar, partAt, piece, playing, songBeside, go, look, play,
    isDraft: (id: number) => id < 0,
  };
}
export type AutoDj = ReturnType<typeof createAutoDj>;
