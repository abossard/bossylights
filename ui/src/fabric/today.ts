// The messages of today: the things and the state of the desk from the picture, and the commands for what the operator does. No other file of the fabric knows a message.
import { createEffect, createMemo, createRoot, createSignal, untrack, type Accessor } from "solid-js";
import type { Engine } from "../engine";
import type { ChannelNumbers, Command, Form, Reply } from "../engine-api";
import { shownValue, targetStep, type Target } from "../kit/machines";
import { holdsValue, masterLevel, masterPercent, outputFaults, outputName, universesOf, type Picture } from "../picture";
import { commandError, WORDS } from "../refusals";
import type { Act, Answer, Deed, Deeds, Edit, FixtureType, Kind, Live, Ref, Things } from "./things";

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
/** The command of each deed. */
const DEEDS: { [K in keyof Deeds]: (deed: Deeds[K]) => Command } = {
  Move: ({ fixtures, at }) => ({ Move: { fixtures: idsOf(fixtures), at } }),
  Patch: ({ fixtures: { maker, model, mode, quantity }, at }) => ({ PatchMany: { name: model, maker, model, mode, at, quantity } }),
};
const commandOf = (deed: Deed): Command => ("Move" in deed ? DEEDS.Move(deed.Move) : DEEDS.Patch(deed.Patch));
/** The commands of some edits. The engine takes all fixtures that go in 1 command: it removes each of them or none. */
const commandsOf = (edits: readonly Edit[]): Command[] => {
  const deeds = edits.flatMap((edit) => ("Do" in edit ? [commandOf(edit.Do)] : []));
  const removed = edits.flatMap((edit) => ("Remove" in edit ? [edit.Remove] : []));
  return [...deeds, ...(removed.length > 0 ? [{ Unpatch: { fixtures: idsOf(removed) } }] : [])];
};

/** Sends the edits of 1 gesture: they are 1 change for Undo. The answer comes when the picture has the change. */
export async function change(engine: Engine, edits: readonly Edit[]): Promise<Answer> {
  const commands = commandsOf(edits);
  if (commands.length === 0) return {};
  const patch = () => engine.picture()?.patch;
  const before = untrack(patch);
  const step = engine.newStep();
  const replies = await Promise.all(commands.map((command) => engine.command(command, step)));
  const why = replies.map((reply) => commandError(reply, "patch", { picture: engine.picture() })).find((error) => error !== undefined);
  if (why !== undefined) return { why };
  const first = replies.map((reply) => (typeof reply === "object" && "Patched" in reply ? reply.Patched.fixture : undefined)).find((fixture) => fixture !== undefined);
  // Another client can change the patch at the same time. A picture after the reply always has this change.
  const replied = untrack(patch);
  const isIn = (list: ReturnType<typeof patch>, id: number) => list?.some(({ fixture }) => fixture === id) === true;
  await until(() => !engine.ready() || (first === undefined ? patch() !== before : patch() !== replied || isIn(patch(), first)));
  if (first === undefined) return {};
  return { made: (untrack(patch) ?? []).filter(({ fixture }) => !isIn(before, fixture)).map(({ fixture }) => ({ kind: "Fixture", id: fixture })) };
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

/** The things of the show. The lists of the fixtures and the screens are made again only when the picture has other ones. */
export function createThings(engine: Engine): { [K in Kind]: Accessor<Things[K][]> } {
  const { picture } = engine;
  const patch = createMemo(() => picture()?.patch);
  const screens = createMemo(() => picture()?.screens);
  const [forms, setForms] = createSignal<ReadonlyMap<number, Form>>(new Map());
  createEffect(() => {
    if (!engine.ready() || !patch()) return;
    void engine.bodies().then((reply) => {
      if (typeof reply === "object" && "Bodies" in reply) setForms(new Map(reply.Bodies.bodies.map(({ fixture, form }) => [fixture, form])));
    });
  });
  return {
    Fixture: createMemo(() => (patch() ?? []).map(({ fixture, name, universe, address, channels, runs }) => ({ id: fixture, name, at: { universe, address }, channels, runs, form: forms().get(fixture) }))),
    Output: createMemo(() => (picture()?.project.outputs ?? []).flatMap((output, at) => (output ? [{ id: at + 1, name: outputName(output), universes: [...universesOf(output)], works: engine.ready() && picture()?.state.outputs[at]?.status === "Running" }] : []))),
    Screen: createMemo(() => (screens() ?? []).map((screen) => ({ ...screen }))),
  };
}
