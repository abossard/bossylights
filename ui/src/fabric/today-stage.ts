// The room of the layout Stage: the place of each fixture, the size of the room, and its walls and booths, with the requests of today that change them.
// Lengths are in mm and angles in tenths of a degree, as the engine has them. X goes to the right, Y up and Z to the viewer.
import { createEffect, createMemo, createSignal, on } from "solid-js";
import type { Act, Engine } from "../engine";
import type { Command, PlaceAct, RoomEdit, RoomPicture, StripAct, Surface, Target } from "../engine-api";
import { createDrawRate } from "../draw-rate";
import { NO_ROOM } from "../picture";
import { commandError } from "../refusals";
import { edited, shifted } from "../stage-text";
import type { HandAct } from "../Visualizer3D";
import type { Stand, Stands } from "./drawn";
import { createUses } from "./uses";

type Place = RoomPicture["places"][number];
type Point = Place["at"];
export type PanelForm = RoomPicture["shapes"][number];
/** The sum or the difference of 2 points. */
const sum = (one: Point, other: Point, times = 1): Point => [one[0] + other[0] * times, one[1] + other[1] * times, one[2] + other[2] * times];

/** What a press in the room aims: moving heads, and groups with no fixture. */
export interface Heads { fixtures: readonly number[]; groups: readonly { id: number; name: string }[] }
export const countOf = ({ fixtures, groups }: Heads) => fixtures.length + groups.length;

/** The middle of a pan or a tilt. */
const HALF = 32768;
/** The height of a face, in mm. */
export const FACE = 1600;

/** The height of all rows of a panel. */
export const heightOf = ({ rows, row_step, width }: PanelForm) => (rows - 1) * row_step + width;

/** So near to a truss or to the floor, as a part of the height of the room, a fixture goes to it. */
const NEAR = 0.15;
/** The room for the picture of the rig, seen from the front, with the places that the operator gave and those of `also`. The picture gives each other fixture a place, so the angle on the floor of the room does not count for it. */
const standsIn = ({ size: { sides: [left, right], height }, places }: RoomPicture, also: readonly number[]): Stands => {
  const given = places.filter(({ fixture, own }) => own || also.includes(fixture));
  return {
    shape: (right - left) / height,
    at: new Map(given.map(({ fixture, at: [x, y] }) => [fixture, [(x - left) / (right - left), y / height]])),
    turns: new Map(given.map(({ fixture, turn }) => [fixture, turn])),
  };
};
/** The same places as text, to compare them. */
const textOf = ({ shape, at, turns }: Stands) => JSON.stringify([shape, [...at], [...turns]]);

export function createStage(engine: Engine) {
  const { count, use } = createUses();
  const { drew } = createDrawRate(engine, () => "3D", () => count() > 0);
  const room = createMemo(() => engine.picture()?.room ?? NO_ROOM);
  /** What the hand drags now: these fixtures, or a part of the room. */
  const [dragged, setDragged] = createSignal<{ ids: readonly number[]; act: HandAct }>();
  /** The room as the hand left it, until the engine shows it or refuses it. */
  const [sent, setSent] = createSignal<RoomPicture>();
  createEffect(on(room, () => setSent(undefined), { defer: true }));
  const shown = createMemo<RoomPicture>(() => {
    const now = dragged();
    if (!now) return sent() ?? room();
    const { ids, act } = now;
    if ("EditRoom" in act) return edited(room(), act.EditRoom);
    // On another surface the first one goes to the point, and the others keep their distance to it. The engine finds the free places after the drop.
    const first = typeof act.Place === "object" && "On" in act.Place && act.Place.On.at ? { at: act.Place.On.at, was: room().places.find((each) => each.fixture === ids[0])?.at } : undefined;
    const place: PlaceAct = first?.was ? { By: { by: sum(first.at, first.was, -1) } } : act.Place;
    return { ...room(), places: room().places.map((each) => (ids.includes(each.fixture) ? { ...each, ...shifted(each, place) } : each)) };
  });
  /** The number of the selected wall or booth. One that is gone, also by Undo, is selected no more. */
  const [chosen, selectThing] = createSignal<number>();
  const thing = createMemo(() => { const now = chosen(); return shown().things.some((each) => each.thing === now) ? now : undefined; });
  const places = createMemo(() => new Map(shown().places.map((each) => [each.fixture, each])));
  const shapes = createMemo(() => new Map(shown().shapes.map((each) => [each.fixture, each])));

  /** Sends the commands one after the other, as 1 step of Undo. It stops at the first one that the engine refuses, and says why. */
  const send = async (commands: readonly Command[], step = engine.newStep()): Promise<string | undefined> => {
    for (const command of commands) {
      const why = commandError(await engine.command(command, step));
      if (why !== undefined) return why;
    }
    return undefined;
  };
  const members = (ids: readonly number[]) => ids.map((fixture) => ({ Fixture: { fixture } }));
  const placing = (ids: readonly number[], act: PlaceAct): Command => ({ Place: { members: members(ids), act } });
  const shaping = (ids: readonly number[], act: StripAct): Command => ({ ShapeStrip: { members: members(ids), act } });
  const editing = (edit: RoomEdit): Command => ({ EditRoom: edit });

  /** What a press in the room does with the selected heads: all look at 1 point, or they look along a line. */
  const [how, setHow] = createSignal<"Point" | "Fan">("Point");
  /** How high over the floor the heads look when he presses the floor, in mm. */
  const [high, setHigh] = createSignal(0);
  /** Where these heads look since the last press. */
  const [aimed, setAimed] = createSignal<{ of: Heads; points: readonly Point[]; high: number }>();
  let next: { act: Act; step: number } | undefined;
  let sends = false;
  /** The heads look at a point, or along a line from the first to the second one. While a request is on its way, only the last one of the drag waits. It says how many heads cannot reach the point. */
  const aim = async (of: Heads, points: readonly [Point] | readonly [Point, Point], step: number): Promise<string | undefined> => {
    const [at, to = null] = points;
    next = { act: { Aim: { members: members(of.fixtures), groups: of.groups.map(({ name }) => name), at, to } }, step };
    setAimed({ of, points, high: high() });
    if (sends) return undefined;
    sends = true;
    let far: string | undefined;
    try {
      while (next) {
        const now = next;
        next = undefined;
        const reply = await engine.program(now.act, now.step);
        const why = commandError(reply);
        if (why !== undefined) return why;
        const count = typeof reply === "object" && "Aimed" in reply ? reply.Aimed.far : 0;
        far = count === 0 ? undefined : countOf(of) === 1 ? "The head cannot reach this point" : `${count} of ${countOf(of)} heads cannot reach this point`;
      }
    } finally {
      sends = false;
    }
    return far;
  };

  return {
    how, setHow, high, setHigh, aimed, aim,
    /** The heads look straight away from what carries them. */
    home: ({ fixtures, groups }: Heads) => {
      setAimed(undefined);
      const targets: Target[] = [...(fixtures.length > 0 ? [{ Members: { members: members(fixtures) } }] : []), ...groups.map(({ name }) => ({ Group: { group: name } }))];
      return send(targets.map((target) => ({ SetProperty: { target, value: { Position: { pan: HALF, tilt: HALF } } } })));
    },
    /** The place of the head that stands for a group with no fixture. */
    standInOf: (group: number) => room().stand_ins.find((each) => each.group === group),
    /** Moving heads that are on the stage. */
    headsOf: (ids: readonly number[]) => ids.filter((id) => { const place = places().get(id); return place?.own === true && place.sort === "Head"; }),
    /** The room of now. While the hand drags something, it is there already. */
    room: shown,
    thing, selectThing,
    /** The size that the engine has. */
    size: createMemo(() => room().size),
    placeOf: (id: number): Place | undefined => places().get(id),
    /** The operator gave it a place, so it is on the stage. */
    isPlaced: (id: number) => places().get(id)?.own === true,
    /** The places in the picture of the rig. While he drags there, `standsNow` has the fixture at the mouse. */
    stands: createMemo(() => standsIn(room(), []), undefined, { equals: (was, now) => textOf(was) === textOf(now) }),
    standsNow: () => standsIn(shown(), dragged()?.ids ?? []),
    /** What takes a fixture to a place in the picture of the rig: a truss or the floor when it is near, else the back wall. A panel and a bar always go to the back wall. */
    standing: (id: number, [across, up]: Stand, isFlat: boolean): HandAct => {
      const { size: { sides: [left, right, back], height }, trusses } = room();
      const [x, y] = [Math.round(left + across * (right - left)), Math.round(up * height)];
      const truss = trusses.reduce<(typeof trusses)[number] | undefined>((best, each) => (best && Math.abs(best.height - y) <= Math.abs(each.height - y) ? best : each), undefined);
      if (isFlat) return { Place: { On: { on: "Back", at: [x, y, back] } } };
      const isNear = (to: number) => Math.abs(to - y) < height * NEAR;
      if (truss && isNear(truss.height)) return { Place: { On: { on: { Truss: truss.truss }, at: [x, truss.height, truss.z] } } };
      return { Place: { On: isNear(0) ? { on: "Floor", at: [x, 0, places().get(id)?.at[2] ?? 0] } : { on: "Back", at: [x, y, back] } } };
    },
    shapeOf: (id: number): PanelForm | undefined => shapes().get(id),
    drag: (ids: readonly number[], act: HandAct | undefined) => { setDragged(act && { ids, act }); },
    drop: async (): Promise<string | undefined> => {
      const now = dragged();
      if (!now) return undefined;
      setSent(shown());
      setDragged(undefined);
      const why = await send(["Place" in now.act ? placing(now.ids, now.act.Place) : editing(now.act.EditRoom)]);
      if (why !== undefined) setSent(undefined);
      return why;
    },
    place: (ids: readonly number[], act: PlaceAct, step?: number) => send([placing(ids, act)], step),
    /** Each one goes where its kind belongs: heads on a truss, lamps on the floor, a panel on the wall. A room with no truss gets one for its heads. */
    add: (ids: readonly number[]) => {
      const needsTruss = room().trusses.length === 0 && ids.some((id) => places().get(id)?.sort === "Head");
      return send([...(needsTruss ? [editing("AddTruss")] : []), placing(ids, "ByKind")]);
    },
    /** They have no place of their own any more. */
    remove: (ids: readonly number[]) => send([placing(ids, "BackToRow")]),
    /** They go to a truss, a wall or the floor: with a point, the first one goes there. */
    put: (ids: readonly number[], { on: surface, at }: { on: Surface; at: Point | null }) => send([placing(ids, { On: { on: surface, at } })]),
    /** The same distance between them, from the first to the last. With `full`, all of this sort that are on the same surface go over its full length. */
    spaceEvenly: (ids: readonly number[], full = false) => send([placing(ids, { SpaceEvenly: { full } })]),
    shape: (ids: readonly number[], act: StripAct) => send([shaping(ids, act)]),
    edit: (edit: RoomEdit) => send([editing(edit)]),
    newStep: engine.newStep,
    /** For a widget with the 3D picture: what it gets hears the time of each draw in ms, for the load that the engine reports. All 3D pictures of the window count together. */
    draws: () => { use(); return drew; },
  };
}
export type Stage = ReturnType<typeof createStage>;
