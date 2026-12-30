// The messages of today: the things and the state of the desk from the picture, and the commands for what the operator does. No other file of the fabric knows a message.
import { createEffect, createMemo, createRoot, createSignal, untrack, type Accessor } from "solid-js";
import type { Engine, SaveRequest, Topics } from "../engine";
import { createStore } from "solid-js/store";
import type { ChannelNumbers, Command, Form, Grouped, Member, Panel, Patched, Play, Property, Reply, Target as Taker, Value } from "../engine-api";
import { shownValue, targetStep, type Target } from "../kit/machines";
import { saveError, showTrouble, holdsValue, masterLevel, masterPercent, outputFaults, outputName, universesOf, type Picture } from "../picture";
import { commandError, refusalWords, WORDS } from "../refusals";
import { addressOf } from "./channels";
import { changed } from "./panel";
import { ALL, baseOf } from "./things";
import type { Act, Answer, Control, Deeds, Edit, FixtureType, Kind, Live, Mode, NewFixtures, Of, Ref, Things, TypeName, What } from "./things";

/** The cue stack that Go works on. An action Go on the line works on the selected cue stack and comes before it. A play with chase timing has no rows. */
const stackOf = (state: Picture["state"] | undefined) =>
  state?.plays.filter(({ rows }) => rows.length > 0).reduce<Play | undefined>((last, play) => (last && last.start > play.start ? last : play), undefined)?.stack;
/** The numbers of the outputs that send a test. */
const testsOf = ({ outputs }: Picture["state"]) => outputs.flatMap((output, at) => (output?.testing ? [at + 1] : []));

/** The commands of each act. `level` is in percent. */
const ACTS: Record<Act, (level: number, state: Picture["state"] | undefined) => Command[]> = {
  // Each press with Toggle changes Blackout, and its end does nothing.
  Blackout: () => [{ Blackout: { on: true, press: "Toggle" } }, { Blackout: { on: false, press: "Toggle" } }],
  "Grand Master": (level) => [{ SetMaster: { level: masterLevel(level) } }],
  Go: (_, state) => { const stack = stackOf(state); return stack === undefined ? [] : [{ Go: { stack } }]; },
  Release: () => [{ Release: { target: null, fade: 0 } }],
  "Stop all": (_, state) => (state ? [...state.plays.map(({ play }): Command => ({ StopPlay: { play } })), ...testsOf(state).map((output): Command => ({ EndTest: { output } }))] : []),
  Tap: () => ["TapTempo"],
  Undo: () => ["Undo"],
};

/** Why an act does nothing now. */
const OFF: Partial<Record<Act, (live: Live) => string | undefined>> = {
  Go: (live) => (live.stack === undefined ? "Start a cue stack with cue timing first" : undefined),
  Release: (live) => (live.holds ? undefined : WORDS.EmptyProgrammer),
  "Stop all": (live) => (live.runs ? undefined : "No cue stack plays"),
  Tap: (live) => (live.tempoFrom === undefined ? undefined : `The tempo comes from ${live.tempoFrom}`),
  Undo: (live) => (live.undo ? undefined : WORDS.NothingToUndo),
};

const idsOf = (refs: readonly Ref[]) => refs.map(({ id }) => id);
/** The fixture of a member of a group. A member can be 1 head of a fixture. */
const fixtureOf = (member: Member, patch: readonly Patched[]) =>
  "Fixture" in member ? member.Fixture.fixture : patch.find(({ first, lights }) => member.Light.light >= first && member.Light.light < first + lights)?.fixture;
const fixturesOf = ({ members }: Pick<Grouped, "members">, patch: readonly Patched[]) => [...new Set(members.flatMap((member) => fixtureOf(member, patch) ?? []))];
const memberOf = (fixture: number): Member => ({ Fixture: { fixture } });

/** What a command needs of the show of now. Today the name of a group is its identity in the engine: `nameOf` gives it. */
interface Now {
  picture: Picture;
  nameOf: (group: Ref<"Group">) => string;
}
/** The members of a group with `fixtures` in it, or without them. */
function membersOf(patch: readonly Patched[], groups: readonly Grouped[], name: string, fixtures: readonly number[], isIn: boolean): Member[] {
  const group = groups.find((each) => each.name === name) ?? { name, members: [] };
  if (!isIn) return group.members.filter((member) => !fixtures.includes(fixtureOf(member, patch) ?? 0));
  const there = fixturesOf(group, patch);
  return [...group.members, ...fixtures.filter((id) => !there.includes(id)).map(memberOf)];
}
const joined = ({ picture: { patch, groups }, nameOf }: Now, { fixtures, group }: Deeds["Join"], isIn: boolean): Command => { const name = nameOf(group); return { SetGroup: { name, members: membersOf(patch, groups, name, idsOf(fixtures), isIn) } }; };

/** The deeds that are 1 command. */
const DEEDS: { [K in Exclude<keyof Deeds, "Patch" | "Copy" | "ChangePanel" | "CloseGaps">]: (deed: Deeds[K], now: Now) => Command } = {
  Move: ({ fixtures, at, inLine = false }) => ({ Move: { fixtures: idsOf(fixtures), at, in_line: inLine } }),
  Rename: ({ fixtures, name }) => ({ Rename: { fixtures: idsOf(fixtures), name } }),
  ChangeType: ({ fixtures, type: { maker, model }, mode }) => ({ ChangeType: { fixtures: idsOf(fixtures), maker, model, mode } }),
  Join: (deed, now) => joined(now, deed, true),
  Leave: (deed, now) => joined(now, deed, false),
};
function commandOf(edit: Edit, now: Now): Command {
  if ("Put" in edit) return { SetGroup: { name: edit.Put.is.name, members: edit.Put.is.fixtures.map(memberOf) } };
  if ("Set" in edit) return { RenameGroup: { from: now.nameOf(edit.Set.of), to: edit.Set.to.name } };
  if ("Remove" in edit) return { RemoveGroup: { name: now.nameOf({ kind: "Group", id: edit.Remove.id }) } };
  const [[name, of]] = Object.entries(edit.Do) as [[keyof typeof DEEDS, never]];
  return DEEDS[name](of, now);
}
const patchPanel = (panel: Panel, { name, quantity }: NewFixtures, at: ChannelNumbers): Command => ({ PatchPanel: { name, panel, at, quantity } });
const patchType = ({ maker, model, mode }: Extract<NewFixtures["of"], TypeName>, { name, quantity }: NewFixtures, at: ChannelNumbers): Command => ({ PatchMany: { name, maker, model, mode, at, quantity } });
const patchOf = (fixtures: NewFixtures, at: ChannelNumbers) => { const { of } = fixtures; return "panel" in of ? patchPanel(of.panel, fixtures, at) : patchType(of, fixtures, at); };
const unpatch = (fixtures: number[]): Command => ({ Unpatch: { fixtures } });
/** The options that a copy gets from its fixture. */
function optionsOf({ options: { exclude_grand_master, exclude_blackout, dimmer_curve, maximum_intensity, pan, tilt, home } }: Patched) {
  return [
    ...(exclude_grand_master ? [{ ExcludeGrandMaster: true }] : []), ...(exclude_blackout ? [{ ExcludeBlackout: true }] : []),
    ...(dimmer_curve === "Linear" ? [] : [{ DimmerCurve: dimmer_curve }]), ...(maximum_intensity === 100 ? [] : [{ MaximumIntensity: maximum_intensity }]),
    ...(pan ? [{ MinimumPan: pan.min }, { MaximumPan: pan.max }] : []), ...(tilt ? [{ MinimumTilt: tilt.min }, { MaximumTilt: tilt.max }] : []),
    ...home.map((each) => ({ Home: each })),
  ];
}

/**
 * Does the edits of 1 gesture, one after the other: they are 1 change for Undo. A refused edit does not stop the others. The answer comes when the picture has the change.
 * The proof for this: the engine makes a new patch for each command here that it accepts, also when nothing in it is other, and sends it in `patch`. So the first other patch
 * after the last one has the command. New fixtures also have numbers, so many of them wait 1 time, together.
 */
export async function change(engine: Engine, edits: readonly Edit[], nameOf: Now["nameOf"]): Promise<Answer> {
  const step = engine.newStep();
  const now = () => untrack(engine.picture)!;
  const isGone = () => !engine.ready();
  /** Until the picture has these new fixtures. Another client can remove one at once: so many other patches as commands also end the wait. */
  const has = (ids: readonly number[]) => {
    const seen = new Set([now().patch]);
    return until(() => {
      const { patch } = engine.picture()!;
      seen.add(patch);
      return isGone() || seen.size > ids.length || ids.every((id) => patch.some(({ fixture }) => fixture === id));
    });
  };
  const refused = new Map<number, Reply | undefined>();
  const send = async (command: Command, edit: number): Promise<Reply | undefined> => {
    const { patch } = now();
    const reply = await engine.command(command, step);
    if (commandError(reply) !== undefined) refused.set(edit, reply);
    else if (typeof reply !== "object") await until(() => isGone() || engine.picture()!.patch !== patch);
    return reply;
  };
  const made: number[] = [];
  /** The new fixtures of each group. */
  const into = new Map<string, number[]>();
  const add = async (fixtures: NewFixtures, at: ChannelNumbers, edit: number) => {
    const before = new Set(now().patch.map(({ fixture }) => fixture));
    const reply = await send(patchOf(fixtures, at), edit);
    if (typeof reply !== "object" || !("Patched" in reply)) return [];
    const { fixture: first } = reply.Patched;
    if (fixtures.quantity > 1) await has([first]);
    const news = fixtures.quantity === 1 ? [first] : now().patch.flatMap(({ fixture }) => (before.has(fixture) || made.includes(fixture) ? [] : [fixture]));
    made.push(...news);
    for (const name of fixtures.into) into.set(name, [...(into.get(name) ?? []), ...news]);
    return news;
  };
  const copy = async ({ fixtures, quantity, at }: Deeds["Copy"], edit: number) => {
    let next: ChannelNumbers | null = at;
    for (const { id } of fixtures) {
      const { patch, groups } = now();
      const of = patch.find(({ fixture }) => fixture === id);
      if (!of || refused.has(edit)) return;
      const { name, maker, model, mode, channels, panel } = of;
      // The first copy goes exactly there. The copies of each other fixture start at the first free place after them.
      const free: ChannelNumbers | null = next === at ? at : (await freePlace(engine, next, channels)).at;
      if (!free) return void refused.set(edit, { Refused: { reason: { PastTheEnd: { channels } } } });
      // The engine numbers more than 1 copy after the fixtures with the same name.
      const news = await add({ kind: "Fixture", name: quantity > 1 ? baseOf(name) : name, of: panel ? { panel } : { maker, model, mode }, channels, quantity, into: groups.flatMap((group) => (fixturesOf(group, patch).includes(id) ? [group.name] : [])) }, free, edit);
      await has(news);
      if (news.length > 0) for (const option of optionsOf(of)) await send({ SetOption: { fixtures: news, option } }, edit);
      const last = now().patch.find(({ fixture }) => fixture === news.at(-1))?.runs.at(-1);
      if (last) next = addressOf(last.start + last.count);
    }
  };
  // The engine takes a whole panel, and each one keeps its other settings.
  const changePanel = async ({ fixtures, to }: Deeds["ChangePanel"], edit: number) => {
    for (const { id } of fixtures) {
      const panel = now().patch.find(({ fixture }) => fixture === id)?.panel;
      if (panel) await send({ ChangePanel: { fixtures: [id], panel: changed(panel, to) } }, edit);
    }
  };
  const closeGaps = async ({ lines }: Deeds["CloseGaps"], edit: number) => {
    for (const line of lines) {
      const first = now().patch.find(({ fixture }) => fixture === line[0]?.id);
      if (first) await send({ Move: { fixtures: idsOf(line), at: { universe: first.universe, address: first.address }, in_line: true } }, edit);
    }
  };
  // The engine takes all fixtures that go in 1 command: it removes each of them or none.
  const removed = edits.flatMap((edit) => ("Remove" in edit && edit.Remove.kind === "Fixture" ? [edit.Remove.id] : []));
  if (removed.length > 0) await send(unpatch(removed), 0);
  for (const [at, edit] of edits.entries()) {
    if ("Do" in edit && "Patch" in edit.Do) await add(edit.Do.Patch.fixtures, edit.Do.Patch.at, at);
    else if ("Do" in edit && "Copy" in edit.Do) await copy(edit.Do.Copy, at);
    else if ("Do" in edit && "ChangePanel" in edit.Do) await changePanel(edit.Do.ChangePanel, at);
    else if ("Do" in edit && "CloseGaps" in edit.Do) await closeGaps(edit.Do.CloseGaps, at);
    else if (!("Remove" in edit) || edit.Remove.kind !== "Fixture") await send(commandOf(edit, { picture: now(), nameOf }), at);
  }
  await has(made);
  for (const [name, fixtures] of into) await send({ SetGroup: { name, members: membersOf(now().patch, now().groups, name, fixtures, true) } }, 0);
  const whys = edits.map((_, at) => (refused.has(at) ? commandError(refused.get(at), "patch", { picture: engine.picture() }) : undefined));
  return { why: whys.find((why) => why !== undefined), whys, made: made.map((id) => ({ kind: "Fixture", id })) };
}

/** The first free place for a fixture with this number of channels, from the address `from` on, or after 1 such fixture there. `at` is null when there is none. */
export async function freePlace(engine: Engine, from: ChannelNumbers, channels: number, isAfter = false): Promise<{ at: ChannelNumbers | null; why?: string | undefined }> {
  const reply = await engine.nextPlace(from, channels, isAfter ? 1 : 0);
  return typeof reply === "object" && "NextPlace" in reply ? reply.NextPlace : { at: null, why: commandError(reply, "patch", { picture: engine.picture() }) };
}

/** All types of the library, each with its modes. It asks again when the engine read the library again. */
export function createTypes(engine: Engine): Accessor<readonly FixtureType[]> {
  const [types, setTypes] = createSignal<readonly FixtureType[]>([]);
  const library = createMemo(() => JSON.stringify(engine.picture()?.library));
  createEffect(() => {
    library();
    if (engine.ready()) void engine.types().then((reply) => typeof reply === "object" && "Types" in reply && setTypes(reply.Types.types));
  });
  return types;
}

/** Gives the function that says the modes of a type, with their channels: nothing until the engine told them. It asks 1 time for each type. A type that the library does not have has no modes. */
export function createModes(engine: Engine): (type: TypeName) => readonly Mode[] | undefined {
  const [known, setKnown] = createStore<Record<string, readonly Mode[]>>({});
  const asked = new Set<string>();
  return ({ maker, model }) => {
    const key = JSON.stringify([maker, model]);
    if (engine.ready() && !asked.has(key)) {
      asked.add(key);
      void engine.fixtureType(maker, model).then((reply) => {
        if (reply === undefined) asked.delete(key);
        else setKnown(key, typeof reply === "object" && "Fixture" in reply ? reply.Fixture.modes.map(({ name, channels }) => ({ name, channels: channels.map((channel) => ({ name: channel.name, does: channel.function })) })) : []);
      });
    }
    return known[key];
  };
}

const screenAnswer = (reply: Reply | undefined): Answer => ({ why: commandError(reply, "layout"), made: typeof reply === "object" && "Screen" in reply ? [{ kind: "Screen", id: reply.Screen.screen }] : undefined });

/** Stores a screen, or makes a new one when `id` is null. `quiet`: it is no step of Undo. */
export const putScreen = async (engine: Engine, { id, name, data }: { id: number | null; name: string; data: string }, quiet = false) => screenAnswer(await engine.putScreen({ screen: id, name, data, quiet }));
export const removeScreen = async (engine: Engine, id: number) => screenAnswer(await engine.removeScreen(id));
/** Takes back the last change. When it was one of a screen, the answer comes with the picture that has the screen from before. */
export async function undoScreen(engine: Engine): Promise<Answer> {
  const screens = () => engine.picture()?.screens;
  const before = untrack(screens);
  const answer = screenAnswer(await engine.command("Undo"));
  if (answer.made) await until(() => screens() !== before);
  return answer;
}
/** After the reply for a screen: waits for the picture that has this text. Another client can have changed it at once, so other screens after the reply also end the wait. */
export function screenShows(engine: Engine, id: number, data: string) {
  const screens = () => engine.picture()?.screens;
  const replied = untrack(screens);
  return until(() => screens() !== replied || replied?.find((screen) => screen.id === id)?.data === data);
}
/** Until the engine has it. */
export const until = (isSo: () => boolean) =>
  new Promise<void>((resolve) => createRoot((dispose) => createEffect(() => {
    if (!isSo()) return;
    dispose();
    resolve();
  })));

const rigOf = (picture: Picture | undefined, ready: boolean): Live["rig"] => {
  if (!ready || !picture) return { lamp: "danger", says: "Not connected" };
  const faults = outputFaults(picture);
  if (faults !== "") return { lamp: "danger", says: faults };
  return picture.project.outputs.some((output) => output !== null) ? { lamp: "ok", says: "OK" } : { lamp: "warn", says: "No output" };
};

/** What the operator sees and does now. */
export function createLive(engine: Engine): { live: Live; act: (act: Act, level?: number) => Promise<string | undefined> } {
  const { picture } = engine;
  const frame = () => picture()?.state.frame;
  /** The level that the hand gave last, until the picture has it. */
  const [level, setLevel] = createSignal<Target<number>>({ sent: 0 });
  const blackout = createMemo(() => engine.ready() && picture()?.state.blackout === true);
  const master = createMemo(() => shownValue(targetStep(level(), { picture: frame() }), masterPercent(picture()?.state.master ?? 255)));
  const holds = createMemo(() => holdsValue(picture()));
  const stack = createMemo(() => stackOf(picture()?.state));
  const runs = createMemo(() => { const state = picture()?.state; return state !== undefined && (state.plays.length > 0 || testsOf(state).length > 0); });
  const clock = () => picture()?.state.clock;
  const tempo = createMemo(() => Math.round(clock()?.bpm ?? 0));
  // The beat can be below 0.
  const beat = createMemo(() => ((Math.floor(clock()?.beat ?? 0) % 4) + 4) % 4);
  const tempoFrom = createMemo(() => { const from = clock()?.selected; return from === "Number" ? undefined : from; });
  const undo = createMemo(() => picture()?.undo === true);
  const universes = createMemo(() => picture()?.universes.length ?? 0);
  const rig = createMemo(() => rigOf(picture(), engine.ready()), undefined, { equals: (was, now) => was.says === now.says });
  const live: Live = {
    get blackout() { return blackout(); },
    get master() { return master(); },
    get holds() { return holds(); },
    get stack() { return stack(); },
    get runs() { return runs(); },
    get tempo() { return tempo(); },
    get beat() { return beat(); },
    get tempoFrom() { return tempoFrom(); },
    get undo() { return undo(); },
    get universes() { return universes(); },
    get rig() { return rig(); },
    off: (act) => OFF[act]?.(live),
  };
  const send = async (act: Act, percent: number) => {
    const replies = await Promise.all(ACTS[act](percent, untrack(picture)?.state).map((command) => engine.command(command)));
    return replies.map((reply) => commandError(reply)).find((error) => error !== undefined);
  };
  return {
    live,
    act: async (act, percent = 0) => {
      if (act !== "Grand Master") return send(act, percent);
      const { sent } = setLevel((before) => targetStep(before, { send: percent }));
      const error = await send(act, percent);
      setLevel((before) => targetStep(before, { reply: sent, accepted: error === undefined, frame: frame() }));
      return error;
    },
  };
}

/** What the window knows of the show file, and what it asks the engine for it. Each question answers why the engine refused it. */
export function createShowFile(engine: Engine) {
  const { picture } = engine;
  const name = createMemo(() => picture()?.show_name ?? "");
  /** Undefined: the engine is gone, or it did not say it. */
  const state = () => (engine.ready() ? picture()?.show : undefined);
  const trouble = createMemo(() => { const now = state(); return now && showTrouble(now); });
  const copies = createMemo(() => picture()?.copies);
  const ask = async (request: SaveRequest) => { const reply = await engine.save(request); return refusalWords(reply) ?? saveError(reply); };
  return {
    name, trouble,
    isSaved: createMemo(() => state() && trouble() === undefined),
    canRetry: createMemo(() => state() === "NotSaved"),
    /** The path of each show that was open before, the newest first. */
    recent: createMemo(() => picture()?.recent_files ?? []),
    /** The time of each copy, the newest first. */
    copies: createMemo(() => copies()?.times ?? []),
    copyFailed: createMemo(() => state() === "Kept" && copies()?.failed === true),
    /** The name of the file from before the first save, when the show came from an older desk. */
    oldFile: createMemo(() => picture()?.old_file ?? undefined),
    /** The names of the cue stacks that play. */
    plays: () => [...new Set(picture()?.state.plays.map(({ stack }) => stack))].map((id) => picture()?.cues.find(({ stack }) => stack === id)?.name || `Cue stack ${id}`),
    open: (path: string) => ask({ OpenShow: { path } }),
    create: (path: string) => ask({ NewShow: { path } }),
    saveAs: (path: string) => ask({ SaveShowAs: { path } }),
    openCopy: (copy: number, path: string) => ask({ RecoverCopy: { copy, path } }),
    retry: () => ask("RetrySave"),
    rename: (to: string) => ask({ RenameShow: { name: to } }),
  };
}
export type ShowFile = ReturnType<typeof createShowFile>;

/** Gives each group a number that stays, because the engine has only its name. A group with a new name at the place of an old one is this group: he renamed it, or Undo did. */
function createNumbers() {
  let before: readonly { name: string; id: number }[] = [];
  let last = 0;
  return (names: readonly string[]) => {
    const renamed = (at: number) => (names.length === before.length && before[at] && !names.includes(before[at].name) ? before[at].id : undefined);
    before = names.map((name, at) => ({ name, id: before.find((group) => group.name === name)?.id ?? renamed(at) ?? ++last }));
    return before;
  };
}

/** The things of the show. The lists are made again only when the picture has other ones. */
export function createThings(engine: Engine): { [K in Kind]: Accessor<Things[K][]> } {
  const { picture } = engine;
  const patch = createMemo(() => picture()?.patch);
  const groups = createMemo(() => picture()?.groups);
  const screens = createMemo(() => picture()?.screens);
  const numbers = createNumbers();
  const [forms, setForms] = createSignal<ReadonlyMap<number, Form>>(new Map());
  createEffect(() => {
    if (!engine.ready() || !patch()) return;
    void engine.bodies().then((reply) => {
      if (typeof reply === "object" && "Bodies" in reply) setForms(new Map(reply.Bodies.bodies.map(({ fixture, form }) => [fixture, form])));
    });
  });
  return {
    Fixture: createMemo(() => (patch() ?? []).map(({ fixture, name, maker, model, mode, universe, address, channels, runs, panel }) => ({ id: fixture, name, type: { maker, model }, mode, at: { universe, address }, channels, runs, form: forms().get(fixture), panel }))),
    Group: createMemo(() => {
      const list = groups() ?? [];
      return numbers(list.map(({ name }) => name)).map(({ name, id }, at) => ({ id, name, fixtures: fixturesOf(list[at]!, patch() ?? []) }));
    }),
    Output: createMemo(() => (picture()?.project.outputs ?? []).flatMap((output, at) => (output ? [{ id: at + 1, name: outputName(output), universes: [...universesOf(output)], works: engine.ready() && picture()?.state.outputs[at]?.status === "Running" }] : []))),
    Screen: createMemo(() => (screens() ?? []).map((screen) => ({ ...screen }))),
  };
}

/** What a widget shows with no question for each change: the light of a cue or of a cue stack, or what some fixtures and groups can do. */
export type Topic = { choices: readonly Ref<"Fixture" | "Group">[] } | Omit<Extract<Topics[number], { light: unknown }>, "id">;
/** The topic as the engine takes it. Today the number of a group there is its place in the show. Undefined: the group is gone. */
export function wireTopic(topic: Topic, groups: readonly Grouped[], nameOf: Now["nameOf"]) {
  if (!("choices" in topic)) return topic;
  const choices = topic.choices.map(({ kind, id }) => ({ kind, id: kind === "Group" && id !== ALL.id ? groups.findIndex(({ name }) => name === nameOf({ kind, id })) + 1 || -1 : id }));
  return choices.some(({ id }) => id < 0) ? undefined : { choices };
}

/** Where a value goes. */
const takerOf = ({ kind, id }: Ref<"Fixture" | "Group">, { picture: { patch }, nameOf }: Now): Taker => {
  if (kind === "Fixture") return { Fixture: { fixture: id } };
  return id === ALL.id ? { Members: { members: patch.map(({ fixture }) => memberOf(fixture)) } } : { Group: { group: nameOf({ kind, id }) } };
};
/** Whether the desk can set an amount for this control today. */
export const takesAmount = ({ of, ranges, travel }: Control) => ranges.length === 0 && !travel && (of === "Intensity" || (typeof of === "object" && "Control" in of));
/** A part of `most` as the engine takes it today: from 0 to 65535. */
const wide = (at: number, most = 100) => Math.round((at * 65535) / most);
function valueOf(what: What, most: number | undefined): Value {
  if ("Colour" in what) { const { red, green, blue } = what.Colour; return { Colour: { red: wide(red), green: wide(green), blue: wide(blue) } }; }
  const { of, at } = what.Amount;
  return typeof of === "object" && "Control" in of ? { Control: { control: of.Control, setting: { Amount: wide(at, most) } } } : { Intensity: wide(at, most) };
}
/** 1 change of the values of the programmer: a value for these fixtures and groups, or with no value they release the control. */
export interface Giving {
  to: readonly Ref<"Fixture" | "Group">[];
  control: Pick<Control, "of" | "most">;
  what?: What | undefined;
}
/** Sends it. A fixture that does not have the control refuses it. The answer says why only when each one refused it. */
export async function give(engine: Engine, { to, control: { of, most }, what }: Giving, nameOf: Now["nameOf"]): Promise<string | undefined> {
  const picture = untrack(engine.picture);
  if (!picture) return undefined;
  const now = { picture, nameOf };
  const replies = await Promise.all(to.map((ref) => {
    const target = takerOf(ref, now);
    return engine.command(what ? { SetProperty: { target, value: valueOf(what, most) } } : { ReleaseProperty: { target, property: of as Exclude<Of, { Raw: number }> satisfies Property } });
  }));
  const whys = replies.map((reply) => commandError(reply));
  return whys.includes(undefined) ? undefined : whys[0];
}

/** What the programmer has a value for: the ids of the fixtures, and the names of the groups with a value of their own. */
export function createHeld(engine: Engine): Accessor<{ fixtures: ReadonlySet<number>; groups: ReadonlySet<string> }> {
  return createMemo(() => {
    const picture = engine.picture();
    const lights = (picture?.lights ?? []).map(({ light }) => light);
    return {
      fixtures: new Set((picture?.patch ?? []).filter(({ first, lights: count }) => lights.some((light) => light >= first && light < first + count)).map(({ fixture }) => fixture)),
      groups: new Set((picture?.programmer.groups ?? []).map(({ group }) => group)),
    };
  });
}
