// The messages of today: the things and the state of the desk from the picture, and the commands for what the operator does. No other file of the fabric knows a message.
import { createEffect, createMemo, createRoot, createSignal, untrack, type Accessor } from "solid-js";
import type { Engine, SaveRequest, Topics } from "../engine";
import { createStore } from "solid-js/store";
import type { ChannelNumbers, Command, Form, Grouped, Member, Panel, Patched, Reply } from "../engine-api";
import { shownValue, targetStep, type Target } from "../kit/machines";
import { notOpenedWords, saveError, showTrouble, masterLevel, masterPercent, outputName, outputParts, universesOf, type Picture } from "../picture";
import { commandError, refusalWords, WORDS } from "../refusals";
import { createSaving } from "../saving";
import { addressOf, channelOf } from "./channels";
import { changed } from "./panel";
import { stepName } from "./steps";
import { ALL } from "./things";
import type { Act, Answer, Deeds, Edit, FixtureType, Items, Kind, Live, Mode, NewFixtures, Ref, Things, TypeName } from "./things";

/** The commands of each act. `level` is in percent. */
const ACTS: Record<Act, (level: number, live: Live) => Command[]> = {
  // Each press with Toggle changes Blackout, and its end does nothing.
  Blackout: () => [{ Blackout: { on: true, press: "Toggle" } }, { Blackout: { on: false, press: "Toggle" } }],
  "Grand Master": (level) => [{ SetMaster: { level: masterLevel(level) } }],
  // An action Go on the line works on the same cue stack and comes before this one.
  Go: (_, { stack }) => (stack === undefined ? [] : [{ Go: { stack } }]),
  Release: () => [{ Release: { target: null, fade: 0 } }],
  "Stop all": () => ["StopAll"],
  Tap: () => ["TapTempo"],
  Undo: () => ["Undo"],
  Redo: () => ["Redo"],
};

/** What the window says after Undo or Redo, when a part of the step has a newer value. */
const LATER = "Later changes: kept";
/** Why an act does nothing now. */
const OFF: Partial<Record<Act, (live: Live) => string | undefined>> = {
  Go: (live) => (live.stack === undefined ? WORDS.NothingToGo : undefined),
  Release: (live) => (live.holds ? undefined : WORDS.EmptyProgrammer),
  "Stop all": (live) => (live.runs ? undefined : "Nothing plays"),
  Undo: (live) => (live.undo === undefined ? WORDS.NothingToUndo : undefined),
  Redo: (live) => (live.redo === undefined ? WORDS.NothingToRedo : undefined),
};

const idsOf = (refs: readonly Ref[]) => refs.map(({ id }) => id);
/** The fixture of a member of a group. A member can be 1 head of a fixture. */
const fixtureOf = (member: Member, patch: readonly Patched[]) =>
  "Fixture" in member ? member.Fixture.fixture : patch.find(({ first, lights }) => member.Light.light >= first && member.Light.light < first + lights)?.fixture;
export const fixturesOf = ({ members }: Pick<Grouped, "members">, patch: readonly Patched[]) => [...new Set(members.flatMap((member) => fixtureOf(member, patch) ?? []))];
export const memberOf = (fixture: number): Member => ({ Fixture: { fixture } });

/** What a command needs of the show of now. Today the name of a group is its identity in the engine: `nameOf` gives it. */
export interface Now {
  picture: Picture;
  nameOf: (group: Ref<"Group">) => string;
  /** The fixtures of the group All. Left out: each patched fixture. */
  inAll?: (() => readonly number[]) | undefined;
}

/** The deeds that are 1 command. */
const DEEDS: { [K in Exclude<keyof Deeds, "Patch" | "Copy" | "ChangePanel" | "CloseGaps">]: (deed: Deeds[K], now: Now) => Command } = {
  Move: ({ fixtures, at, inLine = false }) => ({ Move: { fixtures: idsOf(fixtures), at, in_line: inLine } }),
  Number: ({ fixtures, first }) => ({ SetNumbers: { fixtures: idsOf(fixtures), first } }),
  Rename: ({ fixtures, name }) => ({ Rename: { fixtures: idsOf(fixtures), name } }),
  ChangeType: ({ fixtures, type: { maker, model }, mode }) => ({ ChangeType: { fixtures: idsOf(fixtures), maker, model, mode } }),
  MakeType: (deed) => ({ MakeType: deed }),
  EditType: (deed) => ({ EditType: deed }),
  Join: ({ fixtures, group }, { nameOf }) => ({ AddToGroup: { group: nameOf(group), fixtures: idsOf(fixtures) } }),
  Leave: ({ fixtures, group }, { nameOf }) => ({ RemoveFromGroup: { group: nameOf(group), fixtures: idsOf(fixtures) } }),
};
function commandOf(edit: Edit, now: Now): Command {
  if ("Put" in edit) return { AddToGroup: { fixtures: edit.Put.is.fixtures } };
  if ("Set" in edit) return { RenameGroup: { from: now.nameOf(edit.Set.of), to: edit.Set.to.name } };
  if ("Remove" in edit) return { RemoveGroup: { name: now.nameOf({ kind: "Group", id: edit.Remove.id }) } };
  const [[name, of]] = Object.entries(edit.Do) as [[keyof typeof DEEDS, never]];
  return DEEDS[name](of, now);
}
const patchPanel = (panel: Panel, { name, quantity, group, number, naming }: NewFixtures, at: ChannelNumbers): Command => ({ PatchPanel: { name, panel, at, quantity, ...(group && { into: group }), ...(number && { number }), ...(naming && { naming }) } });
const patchType = ({ maker, model, mode }: Extract<NewFixtures["of"], TypeName>, { name, quantity, group, number, naming }: NewFixtures, at: ChannelNumbers): Command => ({ PatchMany: { name, maker, model, mode, at, quantity, ...(group && { into: group }), ...(number && { number }), ...(naming && { naming }) } });
const patchOf = (fixtures: NewFixtures, at: ChannelNumbers) => { const { of } = fixtures; return "panel" in of ? patchPanel(of.panel, fixtures, at) : patchType(of, fixtures, at); };
const unpatch = (fixtures: number[]): Command => ({ Unpatch: { fixtures } });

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
  const send = async (command: Command, edit?: number): Promise<Reply | undefined> => {
    const { patch } = now();
    const reply = await engine.command(command, step);
    if (commandError(reply) !== undefined) { if (edit !== undefined) refused.set(edit, reply); }
    else if (typeof reply !== "object" || "Made" in reply) await until(() => isGone() || engine.picture()!.patch !== patch);
    return reply;
  };
  const made: number[] = [];
  /** The new groups, each by its place in the show. */
  const groups: Ref[] = [];
  /** How many cues use the copies. */
  let cues = 0;
  /** The new fixtures of each group, with the edits that they come from. */
  const into = new Map<string, { fixtures: number[]; edits: number[] }>();
  /** The new fixtures with no name of their own, by the name of their type. */
  const nameless = new Map<string, number[]>();
  const add = async (fixtures: NewFixtures, at: ChannelNumbers, edit: number) => {
    const reply = await send(patchOf(fixtures, at), edit);
    if (typeof reply !== "object" || !("Patched" in reply)) return;
    const { fixture, fixtures: news = [fixture] } = reply.Patched;
    made.push(...news);
    for (const name of fixtures.into) { const { fixtures: ids, edits } = into.get(name) ?? { fixtures: [], edits: [] }; into.set(name, { fixtures: [...ids, ...news], edits: [...edits, edit] }); }
    if (fixtures.naming === "Number") nameless.set(fixtures.name, [...(nameless.get(fixtures.name) ?? []), ...news]);
  };
  const copy = async ({ fixtures, quantity, at }: Deeds["Copy"], edit: number) => {
    const reply = await send({ CopyFixtures: { fixtures: idsOf(fixtures), at, quantity } }, edit);
    if (typeof reply !== "object" || !("Copied" in reply)) return;
    made.push(...reply.Copied.fixtures);
    cues += reply.Copied.cues;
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
    else if (!("Remove" in edit) || edit.Remove.kind !== "Fixture") { const reply = await send(commandOf(edit, { picture: now(), nameOf }), at); if (typeof reply === "object" && "Made" in reply) groups.push(...reply.Made.made.map(({ id }): Ref => ({ kind: "Group", id }))); }
  }
  await has(made);
  const groupWhys: (string | undefined)[] = [];
  for (const [name, { fixtures, edits: from }] of into) {
    const why = commandError(await send({ AddToGroup: { group: name, fixtures } }), "patch", { picture: engine.picture() });
    if (why !== undefined) for (const edit of from) groupWhys[edit] = why;
  }
  // The first of several has the number 1.
  for (const [name, [first, ...others]] of nameless) if (first !== undefined && others.length > 0 && now().patch.find(({ fixture }) => fixture === first)?.name === name) await send({ Rename: { fixtures: [first], name: `${name} 1` } });
  const whys = edits.map((_, at) => (refused.has(at) ? commandError(refused.get(at), "patch", { picture: engine.picture() }) : undefined));
  return { why: [...whys, ...groupWhys].find((why) => why !== undefined), whys, groupWhys, made: [...made.map((id): Ref => ({ kind: "Fixture", id })), ...groups], cues };
}

const newOf = ({ of }: NewFixtures) => ("panel" in of ? { Panel: of.panel } : { Type: of });
/** Where the engine puts new fixtures or copies ([`Ask.places`]). */
export async function places(engine: Engine, items: Items, from?: number): Promise<{ at: readonly number[]; why?: string | undefined }> {
  const [of, quantity] = "new" in items ? [newOf(items.new), items.new.quantity] : "copies" in items ? [{ CopyOf: idsOf(items.copies) }, items.quantity] : [{ MoveOf: idsOf(items.refs) }, 1];
  const reply = await engine.places(of, quantity, from === undefined ? undefined : addressOf(from));
  if (typeof reply === "object" && "Places" in reply) return { at: reply.Places.at.map(channelOf) };
  const isFull = typeof reply === "object" && "Refused" in reply && typeof reply.Refused.reason === "object" && "PastTheEnd" in reply.Refused.reason;
  return { at: [], why: isFull ? undefined : commandError(reply, "patch", { picture: engine.picture() }) };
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
/** After the reply for a removed screen: waits for the picture without it. */
export const screenGoes = (engine: Engine, id: number) => until(() => !engine.ready() || !engine.picture()?.screens?.some((screen) => screen.id === id));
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

/** Steps of Undo and Redo that the engine does not have, for example of an FX that is not on the stage. They come before those of the engine. */
export interface OwnSteps {
  /** What the next step takes back or does again. Nothing: the engine has it. */
  name: (way: "Undo" | "Redo") => string | undefined;
  step: (way: "Undo" | "Redo") => void;
}

/** What the operator sees and does now. */
export function createLive(engine: Engine, own: () => OwnSteps): { live: Live; act: (act: Act, level?: number) => Promise<string | undefined> } {
  const { picture } = engine;
  const frame = () => picture()?.state.frame;
  /** The level that the hand gave last, until the picture has it. */
  const [level, setLevel] = createSignal<Target<number>>({ sent: 0 });
  const blackout = createMemo(() => engine.ready() && picture()?.state.blackout === true);
  const master = createMemo(() => shownValue(targetStep(level(), { picture: frame() }), masterPercent(picture()?.state.master ?? 255)));
  const holds = createMemo(() => picture()?.controller.holds === true);
  const stack = createMemo(() => picture()?.controller.go ?? undefined);
  const runs = createMemo(() => picture()?.state.stops === true || picture()?.controller.devices.some(({ test }) => test.functions_off || test.leds) === true || (picture()?.lit.find.length ?? 0) + (picture()?.lit.highlight.length ?? 0) > 0);
  const clock = () => picture()?.state.clock;
  const tempo = createMemo(() => Math.round(clock()?.bpm ?? 0));
  // The beat can be below 0.
  const beat = createMemo(() => ((Math.floor(clock()?.beat ?? 0) % 4) + 4) % 4);
  const tempoFrom = createMemo(() => { const from = clock()?.from; return from === "Number" ? undefined : from; });
  /** An input gives the tempo, and it hears no beat. After a tap the tempo is the one of the taps. */
  const noBeat = createMemo(() => tempoFrom() !== undefined && clock()?.automatic !== false && clock()?.bpm_state === "NoBeat");
  const undo = createMemo(() => { const did = picture()?.steps.undo; return did ? stepName(did) : undefined; });
  const undoLive = createMemo(() => picture()?.steps.live === true);
  const redo = createMemo(() => { const did = picture()?.steps.redo; return did ? stepName(did) : undefined; });
  const universes = createMemo(() => picture()?.universes.length ?? 0);
  const live: Live = {
    get blackout() { return blackout(); },
    get master() { return master(); },
    get holds() { return holds(); },
    get stack() { return stack(); },
    get runs() { return runs(); },
    get tempo() { return tempo(); },
    get beat() { return beat(); },
    get tempoFrom() { return tempoFrom(); },
    get taps() { return clock()?.taps ?? 0; },
    get noBeat() { return noBeat(); },
    get undo() { return own().name("Undo") ?? undo(); },
    get redo() { return own().name("Redo") ?? redo(); },
    get undoLive() { return own().name("Undo") === undefined && undoLive(); },
    get universes() { return universes(); },
    off: (act) => OFF[act]?.(live),
  };
  const send = async (act: Act, percent: number) => {
    if ((act === "Undo" || act === "Redo") && own().name(act) !== undefined) { own().step(act); return; }
    const replies = await Promise.all(ACTS[act](percent, live).map((command) => engine.command(command, engine.gesture())));
    if (replies.includes("Kept")) return LATER;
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

/** The engine waits for the file `path`. macOS asks the operator before an app uses one of these folders. */
const fileWaitWords = (path: string) =>
  /^(\/Users\/[^/]+\/(Documents|Desktop|Downloads|Library\/CloudStorage)|\/Volumes)\//.test(path) ? "Waiting for: macOS · Allow: this folder" : "Disk: no answer";

/** What the window knows of the show file, and what it asks the engine for it. Each question answers why the engine refused it. */
export function createShowFile(engine: Engine) {
  const { picture } = engine;
  /** Undefined: the engine is gone, or it did not say it. */
  const state = () => (engine.ready() ? picture()?.show : undefined);
  /** What the window says of the file of the start that the desk did not open. */
  const notOpened = createMemo(() => { const [now, file] = [state(), picture()?.show_name]; return now && file ? notOpenedWords(now, file) : undefined; }, undefined, { equals: (was, now) => was?.file === now?.file && was?.why === now?.why });
  /** The name of the open show. A file that did not open is not an open show. */
  const name = createMemo(() => (notOpened() ? "" : picture()?.show_name ?? ""));
  const trouble = createMemo(() => { const now = state(); return now && showTrouble(now); });
  const saving = createSaving(state);
  const copies = createMemo(() => picture()?.copies);
  const ask = async (request: SaveRequest) => { const reply = await engine.save(request); return refusalWords(reply) ?? saveError(reply); };
  return {
    name, trouble, notOpened,
    /** The folder of the show file. */
    folder: createMemo(() => picture()?.show_folder ?? undefined),
    ready: engine.ready,
    /** What the top line says of the file. Empty: the engine is gone, or it did not say it. */
    saved: createMemo(() => {
      const waits = picture()?.file_waits?.[0];
      if (waits !== undefined) return fileWaitWords(waits);
      const song = picture()?.musicky.not_saved;
      if (song) return `Phases of ${song}: not saved`;
      return state() === undefined ? "" : state() === "Gone" ? "show file: gone" : trouble() ? "not saved" : saving() ? "saving…" : "saved";
    }),
    canRetry: createMemo(() => state() === "NotSaved"),
    isGone: createMemo(() => state() === "Gone"),
    /** The path of each show that was open before, the newest first. */
    recent: createMemo(() => picture()?.recent_files ?? []),
    /** The time of each copy, the newest first. */
    copies: createMemo(() => copies()?.times ?? []),
    copyFailed: createMemo(() => state() !== undefined && trouble() === undefined && copies()?.failed === true),
    /** The names of the cue stacks that play. */
    plays: () => stackNames([...new Set(picture()?.state.plays.map(({ stack }) => stack))], picture()),
    open: (path: string) => ask({ OpenShow: { path } }),
    create: (path: string) => ask({ NewShow: { path } }),
    saveAs: (path: string) => ask({ SaveShowAs: { path } }),
    openExample: (path: string) => ask({ OpenExample: { path } }),
    openCopy: (copy: number, path: string) => ask({ RecoverCopy: { copy, path } }),
    /** The name for a new file in the folder of the show: `name`, or `name 2` and so on when a file there has it. With no answer, `name`. */
    freeName: async (name: string) => {
      const folder = picture()?.show_folder;
      const reply = folder == null ? undefined : await engine.freeName(folder, name);
      return typeof reply === "object" && "FreeName" in reply ? reply.FreeName.name : name;
    },
    retry: () => ask("RetrySave"),
    /** Stops the engine: all outputs go dark. */
    quit: () => engine.quit(),
    rename: (to: string) => ask({ RenameShow: { name: to } }),
  };
}
export type ShowFile = ReturnType<typeof createShowFile>;

const stackNames = (ids: readonly number[], picture: Picture | undefined) => {
  const names = ids.length > 0 ? new Map(picture?.cues.map(({ stack, name }) => [stack, name])) : undefined;
  return ids.map((id) => names?.get(id) || `Cue stack ${id}`);
};

/** The cue stacks that played when the engine ended by a fault. `start` and `close` give the reason when the engine refuses. */
export function createPlayAgain(engine: Engine) {
  const { picture } = engine;
  return {
    names: createMemo(() => stackNames((engine.ready() && picture()?.play_again) || [], picture())),
    start: async () => refusalWords(await engine.playAgain()),
    close: async () => refusalWords(await engine.closePlayAgain()),
  };
}

/** The cue stacks that have a value for each fixture, by its number. */
function stacksWith({ cues, groups, patch }: Pick<Picture, "cues" | "groups" | "patch">): ReadonlyMap<number, number[]> {
  const found = new Map<number, Set<number>>(patch.map(({ fixture }) => [fixture, new Set()]));
  const members = new Map(groups.map((group) => [group.name, fixturesOf(group, patch)]));
  for (const { stack, cue } of cues) {
    const { entries, groups = [], channels = [] } = cue;
    for (const { fixture, first, lights } of patch) if (entries.some(({ light, count }) => light < first + lights && light + count > first)) found.get(fixture)!.add(stack);
    for (const fixture of [...groups.flatMap(({ group }) => members.get(group) ?? []), ...channels.map(({ fixture }) => fixture)]) found.get(fixture)?.add(stack);
  }
  return new Map([...found].map(([fixture, stacks]) => [fixture, [...stacks]]));
}

/** The things of the show. The lists are made again only when the picture has other ones. */
export function createThings(engine: Engine): { [K in Kind]: Accessor<Things[K][]> } {
  const { picture } = engine;
  const patch = createMemo(() => picture()?.patch);
  const groups = createMemo(() => picture()?.groups);
  const screens = createMemo(() => picture()?.screens);
  const cues = createMemo(() => picture()?.cues);
  const stacks = createMemo(() => stacksWith({ cues: cues() ?? [], groups: groups() ?? [], patch: patch() ?? [] }));
  const [forms, setForms] = createSignal<ReadonlyMap<number, Form>>(new Map());
  createEffect(() => {
    if (!engine.ready() || !patch()) return;
    void engine.bodies().then((reply) => {
      if (typeof reply === "object" && "Bodies" in reply) setForms(new Map(reply.Bodies.bodies.map(({ fixture, form }) => [fixture, form])));
    });
  });
  return {
    Fixture: createMemo(() => (patch() ?? []).map(({ fixture, number, name, maker, model, mode, universe, address, channels, runs, panel }) => ({ id: fixture, number, stacks: stacks().get(fixture) ?? [], name, type: { maker, model }, mode, at: { universe, address }, channels, runs, form: forms().get(fixture), panel })).sort((a, b) => a.number - b.number)),
    Group: createMemo(() => {
      return (groups() ?? []).map((group) => ({ id: group.id, name: group.name, fixtures: fixturesOf(group, patch() ?? []) }));
    }),
    Output: createMemo(() => (picture()?.project.outputs ?? []).flatMap((output, at) => (output ? [{ id: at + 1, name: outputName(output), parts: outputParts(output), universes: [...universesOf(output)], works: engine.ready() && picture()?.state.outputs[at]?.status === "Running" }] : []))),
    Screen: createMemo(() => (screens() ?? []).map((screen) => ({ ...screen }))),
  };
}

/** What a widget shows with no question for each change: the light of a cue or of a cue stack, or what some fixtures and groups can do. */
export type Topic = { choices: readonly Ref<"Fixture" | "Group">[] } | { cue: number } | Omit<Extract<Topics[number], { light: unknown }>, "id">;
/** The topic as the engine takes it. Undefined: a group is gone. */
export function wireTopic(topic: Topic, groups: readonly Grouped[]) {
  if (!("choices" in topic)) return topic;
  const choices = wireRefs(topic.choices, groups);
  return choices && { choices };
}
/** The fixtures and groups as the engine takes them. Undefined: a group is gone. */
export function wireRefs(refs: readonly Ref<"Fixture" | "Group">[], groups: readonly Grouped[]) {
  const isThere = ({ kind, id }: Ref) => kind !== "Group" || id === ALL.id || groups.some((group) => group.id === id);
  return refs.every(isThere) ? refs.map(({ kind, id }) => ({ kind, id })) : undefined;
}
