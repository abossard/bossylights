// The room of the layout Stage: the place of each fixture, the size of the room, and its walls and booths, with the requests of today that change them.
// Lengths are in mm and angles in tenths of a degree, as the engine has them. X goes to the right, Y up and Z to the viewer.
import { createEffect, createMemo, createSignal, on } from "solid-js";
import type { Engine } from "../engine";
import type { Command, PlaceAct, RoomEdit, RoomPicture, StripAct, Surface } from "../engine-api";
import { createDrawRate } from "../draw-rate";
import { NO_ROOM } from "../picture";
import { commandError } from "../refusals";
import { edited, shifted } from "../stage-text";
import type { HandAct } from "../Visualizer3D";
import type { Stand } from "./drawn";
import { createUses } from "./uses";

type Place = RoomPicture["places"][number];
type Point = Place["at"];
export type PanelForm = RoomPicture["shapes"][number];
/** The sum or the difference of 2 points. */
const sum = (one: Point, other: Point, times = 1): Point => [one[0] + other[0] * times, one[1] + other[1] * times, one[2] + other[2] * times];

/** The height of all rows of a panel. */
export const heightOf = ({ rows, row_step, width }: PanelForm) => (rows - 1) * row_step + width;

/** So near to a truss or to the floor, as a part of the height of the room, a fixture goes to it. */
const NEAR = 0.15;
/** The places that the operator gave, and those of `also`, seen from the front. */
const standsIn = ({ size: { sides: [left, right], height }, places }: RoomPicture, also: readonly number[]): ReadonlyMap<number, Stand> =>
  new Map(places.filter(({ fixture, own }) => own || also.includes(fixture)).map(({ fixture, at: [x, y] }) => [fixture, [(x - left) / (right - left), y / height]]));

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

  return {
    /** The room of now. While the hand drags something, it is there already. */
    room: shown,
    thing, selectThing,
    /** The size that the engine has. */
    size: createMemo(() => room().size),
    placeOf: (id: number): Place | undefined => places().get(id),
    /** The operator gave it a place, so it is on the stage. */
    isPlaced: (id: number) => places().get(id)?.own === true,
    /** The places in the picture of the rig. While he drags there, `standsNow` has the fixture at the mouse. */
    stands: createMemo(() => standsIn(room(), []), undefined, { equals: (was, now) => JSON.stringify([...was]) === JSON.stringify([...now]) }),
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
    /** The fixtures get the place that the picture has for them now as their own. */
    add: (ids: readonly number[]) => send([placing(ids, { By: { by: [0, 0, 0] } })]),
    /** They have no place of their own any more. */
    remove: (ids: readonly number[]) => send([placing(ids, "BackToRow")]),
    /** They go to a truss, a wall or the floor: with a point, the first one goes there. */
    put: (ids: readonly number[], { on: surface, at }: { on: Surface; at: Point | null }) => send([placing(ids, { On: { on: surface, at } })]),
    /** The same distance between them, from the first to the last, along the axis where they are the farthest from each other. */
    spaceEvenly: (ids: readonly number[]) => {
      const all = ids.flatMap((id) => places().get(id) ?? []);
      const reach = ([0, 1, 2] as const).map((axis) => { const line = all.map(({ at }) => at[axis]); return Math.max(...line) - Math.min(...line); });
      const axis = reach.indexOf(Math.max(...reach)) as 0 | 1 | 2;
      if (reach[axis] === 0) return Promise.resolve("The fixtures are all at the same point");
      const line = [...all].sort((one, other) => one.at[axis] - other.at[axis]);
      const from = line[0]!.at[axis];
      return send(line.slice(1, -1).map(({ fixture }, at) => placing([fixture], { To: { axis: (["X", "Y", "Z"] as const)[axis], mm: Math.round(from + (reach[axis]! * (at + 1)) / (line.length - 1)) } })));
    },
    shape: (ids: readonly number[], act: StripAct) => send([shaping(ids, act)]),
    /** All rows of each panel together get this height: the width of a row and the way to the next one change by the same part. */
    setHeight: (ids: readonly number[], mm: number) =>
      send(ids.flatMap((id) => {
        const form = shapes().get(id);
        if (!form) return [];
        const part = mm / heightOf(form);
        return [shaping([id], { Width: Math.max(1, Math.round(form.width * part)) }), shaping([id], { RowSpacing: Math.round(form.row_step * part) })];
      })),
    edit: (edit: RoomEdit) => send([editing(edit)]),
    newStep: engine.newStep,
    /** For a widget with the 3D picture: what it gets hears the time of each draw in ms, for the load that the engine reports. All 3D pictures of the window count together. */
    draws: () => { use(); return drew; },
  };
}
export type Stage = ReturnType<typeof createStage>;
