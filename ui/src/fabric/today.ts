// The messages of today: the things and the state of the desk from the picture, and the commands for what the operator does. No other file of the fabric knows a message.
import { createEffect, createMemo, createRoot, createSignal, untrack, type Accessor } from "solid-js";
import type { Engine } from "../engine";
import { createStore } from "solid-js/store";
import type { ChannelNumbers, Command, Form, Grouped, Member, Patched, Reply } from "../engine-api";
import { shownValue, targetStep, type Target } from "../kit/machines";
import { holdsValue, masterLevel, masterPercent, outputFaults, outputName, universesOf, type Picture } from "../picture";
import { commandError, WORDS } from "../refusals";
import type { Act, Answer, Deed, Deeds, Edit, FixtureType, Kind, Live, Mode, Ref, Things, TypeName } from "./things";

/** The commands of each act. `level` is in percent. */
const ACTS: Record<Act, (level: number) => Command[]> = {
  // Each press with Toggle changes Blackout, and its end does nothing.
  Blackout: () => [{ Blackout: { on: true, press: "Toggle" } }, { Blackout: { on: false, press: "Toggle" } }],
  "Grand Master": (level) => [{ SetMaster: { level: masterLevel(level) } }],
  Release: () => [{ Release: { target: null, fade: 0 } }],
  Undo: () => ["Undo"],
};

/** Why an act does nothing now. */
const OFF: Partial<Record<Act, (live: Live) => string | undefined>> = {
  Release: (live) => (live.holds ? undefined : WORDS.EmptyProgrammer),
  Undo: (live) => (live.undo ? undefined : WORDS.NothingToUndo),
};

const idsOf = (refs: readonly Ref[]) => refs.map(({ id }) => id);
/** The fixture of a member of a group. A member can be 1 head of a fixture. */
const fixtureOf = (member: Member, patch: readonly Patched[]) =>
  "Fixture" in member ? member.Fixture.fixture : patch.find(({ first, lights }) => member.Light.light >= first && member.Light.light < first + lights)?.fixture;
const fixturesOf = ({ members }: Grouped, patch: readonly Patched[]) => [...new Set(members.flatMap((member) => fixtureOf(member, patch) ?? []))];
const memberOf = (fixture: number): Member => ({ Fixture: { fixture } });

/** What a command needs of the show of now. Today the name of a group is its identity in the engine: `nameOf` gives it. */
interface Now {
  picture: Picture;
  nameOf: (group: Ref<"Group">) => string;
}
/** The members of a group with `fixtures` in it, or without them. */
function membersOf({ picture: { patch, groups } }: Now, name: string, fixtures: readonly number[], isIn: boolean): Member[] {
  const group = groups.find((each) => each.name === name);
  if (!group) return [];
  if (!isIn) return group.members.filter((member) => !fixtures.includes(fixtureOf(member, patch) ?? 0));
  const there = fixturesOf(group, patch);
  return [...group.members, ...fixtures.filter((id) => !there.includes(id)).map(memberOf)];
}
const joined = (now: Now, { fixtures, group }: Deeds["Join"], isIn: boolean): Command => { const name = now.nameOf(group); return { SetGroup: { name, members: membersOf(now, name, idsOf(fixtures), isIn) } }; };

/** The command of each deed. */
const DEEDS: { [K in keyof Deeds]: (deed: Deeds[K], now: Now) => Command } = {
  Move: ({ fixtures, at, inLine = false }) => ({ Move: { fixtures: idsOf(fixtures), at, in_line: inLine } }),
  Patch: ({ fixtures: { maker, model, mode, quantity }, at }) => ({ PatchMany: { name: model, maker, model, mode, at, quantity } }),
  Rename: ({ fixtures, name }) => ({ Rename: { fixtures: idsOf(fixtures), name } }),
  ChangeType: ({ fixtures, type: { maker, model }, mode }) => ({ ChangeType: { fixtures: idsOf(fixtures), maker, model, mode } }),
  Join: (deed, now) => joined(now, deed, true),
  Leave: (deed, now) => joined(now, deed, false),
};
const commandOf = (deed: Deed, now: Now): Command => {
  const [[name, of]] = Object.entries(deed) as [[keyof Deeds, never]];
  return DEEDS[name](of, now);
};

/** The commands of some edits. The engine takes all fixtures that go in 1 command: it removes each of them or none. */
function commandsOf(edits: readonly Edit[], now: Now): Command[] {
  const removed: number[] = [];
  const commands = edits.flatMap((edit): Command[] => {
    if ("Do" in edit) return [commandOf(edit.Do, now)];
    if ("Put" in edit) return [{ SetGroup: { name: edit.Put.is.name, members: edit.Put.is.fixtures.map(memberOf) } }];
    if ("Set" in edit) return [{ RenameGroup: { from: now.nameOf(edit.Set.of), to: edit.Set.to.name } }];
    const { kind, id } = edit.Remove;
    if (kind === "Group") return [{ RemoveGroup: { name: now.nameOf({ kind, id }) } }];
    removed.push(id);
    return [];
  });
  return removed.length > 0 ? [...commands, { Unpatch: { fixtures: removed } }] : commands;
}

/** Sends the edits of 1 gesture: they are 1 change for Undo. The answer comes when the picture has the change. */
export async function change(engine: Engine, edits: readonly Edit[], nameOf: Now["nameOf"]): Promise<string | undefined> {
  const now = untrack(engine.picture);
  const commands = now ? commandsOf(edits, { picture: now, nameOf }) : [];
  if (commands.length === 0) return undefined;
  const step = engine.newStep();
  const replies = await Promise.all(commands.map((command) => engine.command(command, step)));
  const why = replies.map((reply) => commandError(reply, "patch", { picture: engine.picture() })).find((error) => error !== undefined);
  if (why !== undefined) return why;
  const fixtures = replies.flatMap((reply) => (typeof reply === "object" && "Patched" in reply ? [reply.Patched.fixture] : []));
  const names = edits.flatMap((edit) => ("Put" in edit ? [edit.Put.is.name] : []));
  const hasNew = ({ patch, groups }: Picture) => fixtures.every((id) => patch.some(({ fixture }) => fixture === id)) && names.every((name) => groups.some((group) => group.name === name));
  // Another client can change the show at the same time. New things have an id or a name, and other lists after the reply always have this change.
  const makes = fixtures.length + names.length > 0;
  const replied = makes ? untrack(engine.picture) : now;
  await until(() => {
    const picture = engine.picture();
    return !engine.ready() || !picture || picture.patch !== replied?.patch || picture.groups !== replied.groups || (makes && hasNew(picture));
  });
  return undefined;
}

/** The first free place for a fixture with this number of channels, from the address `from` on. `at` is null when there is none. */
export async function freePlace(engine: Engine, from: ChannelNumbers, channels: number): Promise<{ at: ChannelNumbers | null; why?: string | undefined }> {
  const reply = await engine.nextPlace(from, channels, 0);
  return typeof reply === "object" && "NextPlace" in reply ? reply.NextPlace : { at: null, why: commandError(reply, "patch", { picture: engine.picture() }) };
}

/** Gives the function that finds the types of the library for a text, in the order of the engine. Only the list of all types has the mode for a new fixture, so it asks for this list 1 time. */
export function createSearch(engine: Engine): (text: string) => Promise<readonly FixtureType[]> {
  let types: ReadonlyMap<string, FixtureType> = new Map();
  const nameOf = ({ maker, model }: { maker: string; model: string }) => JSON.stringify([maker, model]);
  return async (text) => {
    const reply = await engine.search(text);
    const found = typeof reply === "object" && "Found" in reply ? reply.Found.fixtures : [];
    // The engine can have read the library after the last answer.
    if (found.some((each) => !types.has(nameOf(each)))) {
      const all = await engine.types();
      if (typeof all === "object" && "Types" in all) types = new Map(all.Types.types.map((type) => [nameOf(type), type]));
    }
    return found.flatMap((each) => types.get(nameOf(each)) ?? []);
  };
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
const until = (isSo: () => boolean) =>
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
  const show = createMemo(() => picture()?.show_name ?? "");
  const blackout = createMemo(() => engine.ready() && picture()?.state.blackout === true);
  const master = createMemo(() => shownValue(targetStep(level(), { picture: frame() }), masterPercent(picture()?.state.master ?? 255)));
  const holds = createMemo(() => holdsValue(picture()));
  const undo = createMemo(() => picture()?.undo === true);
  const universes = createMemo(() => picture()?.universes.length ?? 0);
  const rig = createMemo(() => rigOf(picture(), engine.ready()), undefined, { equals: (was, now) => was.says === now.says });
  const live: Live = {
    get show() { return show(); },
    get blackout() { return blackout(); },
    get master() { return master(); },
    get holds() { return holds(); },
    get undo() { return undo(); },
    get universes() { return universes(); },
    get rig() { return rig(); },
    off: (act) => OFF[act]?.(live),
  };
  const send = async (act: Act, percent: number) => {
    const replies = await Promise.all(ACTS[act](percent).map((command) => engine.command(command)));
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
    Fixture: createMemo(() => (patch() ?? []).map(({ fixture, name, maker, model, mode, universe, address, channels, runs }) => ({ id: fixture, name, type: { maker, model }, mode, at: { universe, address }, channels, runs, form: forms().get(fixture) }))),
    Group: createMemo(() => {
      const list = groups() ?? [];
      return numbers(list.map(({ name }) => name)).map(({ name, id }, at) => ({ id, name, fixtures: fixturesOf(list[at]!, patch() ?? []) }));
    }),
    Output: createMemo(() => (picture()?.project.outputs ?? []).flatMap((output, at) => (output ? [{ id: at + 1, name: outputName(output), universes: [...universesOf(output)], works: engine.ready() && picture()?.state.outputs[at]?.status === "Running" }] : []))),
    Screen: createMemo(() => (screens() ?? []).map((screen) => ({ ...screen }))),
  };
}
