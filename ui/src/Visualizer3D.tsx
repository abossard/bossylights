import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show, untrack, type Accessor } from "solid-js";
import type { Body, PlaceAct, RoomEdit, RoomPicture } from "./engine-api";
import { type Held, LiveRoom, type LiveRoomKeys, Note, type RoomAxis, type RoomPart, samePart, Stack } from "./kit/index";
import type { FixtureLight } from "./lights";
import { gobosHere } from "./fabric/spot";
import type { Hit, Marks, Rig, Stage } from "./stage-3d";
import { airAt, FIRST_ANGLES, floorAt, framed, lookedAround, movedTo, nearer, orbited, panned, roomExtent, seenAt, SIDES, type Look, type Spot, surfaceAt } from "./stage-camera";
import { standsOf } from "./stage-scene";
import { surfacesOf } from "./stage-strips";
import { AXES, draggedBy, draggedPart, draggedTurn } from "./stage-text";

/** The least time between two draws, in ms: at most 30 frames in 1 second. */
const FRAME_MS = 34;

/** How near to a truss a fixture goes on it: a part of the height of the picture, and at least some px. */
const [NEAR_TRUSS, NEAR_TRUSS_PX] = [0.045, 16];

/** The free room around the bodies that Frame shows, in m. */
const AROUND_M = 0.15;

/** What a drag moves in Edit room: the selected fixtures by `act`, or the selected wall, booth or side. */
export interface Drags {
  /** With "carry" they go to the truss, the wall or the floor under the pointer. */
  act: "place" | "angle" | "carry";
  axis: RoomAxis | undefined;
  marked: RoomPart | undefined;
  /** The fixtures move to the sides, up and down, and not over the floor. A truss moves up and down, else to the front and the back. */
  upright?: boolean;
}

/** What the hand does with the room: with the places of the selected fixtures, or with the room itself. */
export type HandAct = { Place: PlaceAct } | { EditRoom: RoomEdit };

/** What the tools of the view do with the picture. */
export interface Picture3D extends LiveRoomKeys {
  /** Shows the selected fixtures as large as they fit, or all fixtures. */
  frame: () => void;
  /** Shows the full room from a side. */
  from: (side: keyof typeof SIDES) => void;
  /** Shows the full room as at the start. */
  first: () => void;
  /** The place of a point of the room in the picture, in m and in parts of the picture. It changes with the eye. */
  seenAt: (point: Look["target"]) => readonly [number, number] | undefined;
  /** The point of the room at a place of the picture. */
  pointAt: (at: readonly [number, number]) => Look["target"];
  /** The truss, the wall or the floor at a place of the picture, and the point there. */
  spotAt: (at: readonly [number, number]) => Spot | undefined;
  /** The point of the floor or of a wall at a place of the picture, also behind a truss, in mm. */
  lightAt: (at: readonly [number, number]) => Spot["at"] | undefined;
  /** The fixture there. */
  fixtureAt: (at: readonly [number, number]) => number | undefined;
  /** Where each dark head of the selected fixtures looks: from the head to the side of the room, in parts of the picture. */
  darkWays: () => (readonly [from: readonly [number, number], to: readonly [number, number]])[];
}

interface Props {
  ref: (picture: Picture3D) => void;
  room: Accessor<RoomPicture>;
  /** The size that the engine has, for the eye. The size of `room` goes with a drag of a side, and an eye that goes with it too moves the side away from the pointer. */
  size: Accessor<RoomPicture["size"]>;
  selected: Accessor<readonly number[]>;
  /** The selected wall, booth or side. */
  marked: Accessor<RoomPart | undefined>;
  /** The points of Measure. */
  points: Accessor<Marks["points"]>;
  /** A press: what is there, and its point. Without a thing it is the point of the floor. Both are undefined where nothing is. */
  press: (on: Hit["on"] | undefined, point: Hit["point"] | undefined, at: readonly [number, number]) => void;
  /** The pointer goes down on this with no key, before `drags` says what the drag moves. */
  onGrab?: (on: Hit["on"]) => "through" | void;
  /** The operator moves the eye. */
  onEye?: () => void;
  /** When it gives something, a drag beside all things draws a frame between 2 places of the picture and does not move the eye. It hears each move, and nothing at the end. */
  sweeps?: (from: readonly [number, number]) => ((frame: readonly [from: readonly [number, number], to: readonly [number, number]] | undefined) => void) | undefined;
  onKey: (e: KeyboardEvent) => void;
  /** Undefined while Edit room is off: then each drag moves the eye. */
  drags: Accessor<Drags | undefined>;
  /** The act of the drag as it is now. Undefined when the drag went back. */
  onDrag: (act: HandAct | undefined) => void;
  onDrop: () => void;
  bodies: Accessor<readonly Body[]>;
  lights: Accessor<ReadonlyMap<number, FixtureLight>>;
  shows: Accessor<boolean>;
  drew: (time: number) => void;
  /** Hears whether the computer gives the 3D, at the start and at each change. */
  onWorks: (works: boolean) => void;
}

/**
 * The rig in 3D: each fixture as a general body with its beams, at its place in the room. A press on a fixture selects it, as in the Programmer, and each selected fixture has an edge.
 *
 * | Gesture                     | Moves the eye                                         |
 * |-----------------------------|-------------------------------------------------------|
 * | drag, swipe with 2 fingers  | around the middle of the picture                      |
 * | the same with Shift         | to the side: the picture goes with the pointer        |
 * | the same with Option        | not: the eye looks to another side                    |
 * | pinch, wheel with Control   | to the point under the pointer                        |
 *
 * While Edit room is on, a drag on a selected fixture with no key moves the selected fixtures, and one on the selected wall, booth or side moves it. What a drag moves is fixed when the pointer goes down.
 * The picture draws only while `shows` is true, and only when the light, the cue stack or the size changed, or while a light flashes or a gobo turns. `drew` hears the time of each draw in ms.
 */
export function Visualizer3D(props: Props) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { antialias: true });
  const [works, setWorks] = createSignal(context !== null);
  createEffect(() => props.onWorks(works()));
  const [stage, setStage] = createSignal<Stage>();
  const [resized, resize] = createSignal(undefined, { equals: false });
  /** The cue stack that the operator made. Before the first gesture there is none, and the picture shows the full room. */
  const [own, setOwn] = createSignal<Look>();
  const aspect = () => canvas.clientWidth / Math.max(1, canvas.clientHeight);
  const look = createMemo(() => {
    resized();
    return own() ?? framed(roomExtent(props.size()), FIRST_ANGLES, aspect());
  });
  const stands = createMemo(() => standsOf(props.room().places, props.bodies(), surfacesOf(props.room().shapes)));
  const darkWays = () => (stage()?.darkWays(rig(), new Set(props.selected())) ?? []).flatMap((way) => {
    const [from, to] = way.map((point) => seenAt(look(), point, aspect()));
    return from && to ? [[from, to] as const] : [];
  });
  const rig = (): Rig => ({ room: props.room(), stands: stands(), lights: props.lights() });

  let gone = false;
  const load = async (gl: WebGL2RenderingContext) => {
    try {
      const { createStage } = await import("./stage-3d");
      if (!gone) setStage(createStage(canvas, gl));
    } catch (fault) {
      console.error(fault);
      setWorks(false);
    }
  };
  // three.js builds its parts again when the computer gives the lost 3D back.
  const lost = () => setWorks(false);
  const back = () => setWorks(true);
  onMount(() => {
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", back);
    const sizes = new ResizeObserver(() => resize(undefined));
    sizes.observe(canvas);
    onCleanup(() => sizes.disconnect());
    if (context) void load(context);
  });
  onCleanup(() => {
    gone = true;
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", back);
    stage()?.dispose();
  });

  let last = -FRAME_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const plan = () => {
    timer = setTimeout(draw, Math.max(0, last + FRAME_MS - performance.now()));
  };
  const draw = () => {
    last = performance.now();
    const moves = untrack(() => stage()?.draw(rig(), { selected: new Set(props.selected()), marked: props.marked(), points: props.points() }, look(), last));
    props.drew(performance.now() - last);
    if (moves) plan();
  };
  createEffect(
    on([stage, works, props.shows, () => props.room(), stands, () => props.selected(), props.marked, props.points, props.lights, look, resized, gobosHere], ([shown, can, shows]) => {
      if (!shown || !can || !shows) return;
      // The first picture comes with the canvas, so a canvas that shows is not empty. The canvas has its size only now, and the cue stack needs it.
      if (last < 0) {
        resize(undefined);
        draw();
      } else plan();
      onCleanup(() => clearTimeout(timer));
    }),
  );

  type At = readonly [number, number];
  /** The point of the room under the pointer: on a thing or a side, else on the floor, else in the air. */
  const pointAt = (at: At, hit = stage()?.hitAt(look(), at)) => hit?.point ?? floorAt(look(), at, aspect()) ?? airAt(look(), at, aspect());
  const spotAt = (at: At, from = look(), trusses = props.room().trusses) => surfaceAt(from, at, aspect(), { size: props.room().size, trusses }, Math.max(NEAR_TRUSS, NEAR_TRUSS_PX / Math.max(1, canvas.clientHeight)));
  const moveEye = (from: Look, point: Look["target"], dx: number, dy: number, { shift, alt }: Held): Look => {
    if (shift) return panned(from, point, dx, dy, canvas.clientHeight);
    // Around the middle, the room stays in the picture, also when the drag starts beside it.
    return alt ? lookedAround(from, dx, dy, canvas.clientHeight) : orbited(from, from.target, dx, dy);
  };

  /** The operator moves the eye there. */
  const eye = (to: Look) => {
    setOwn(to);
    props.onEye?.();
  };

  /** What the drag moves, from the press to the release. */
  let drag: { move: (at: At, dx: number, dy: number) => void; drop: () => void; back: () => void } | undefined;
  const hold = (at: At, held: Held) => {
    const [from, before] = [look(), own()];
    stage()?.stand(rig());
    let hit = stage()?.hitAt(from, at);
    const isPlain = !held.shift && !held.alt;
    if (hit && isPlain && props.onGrab?.(hit.on) === "through") hit = undefined;
    const drags = isPlain ? props.drags() : undefined;
    const ends = { drop: () => props.onDrop(), back: () => props.onDrag(undefined) };
    if (hit && drags && "fixture" in hit.on && props.selected().includes(hit.on.fixture)) {
      const { act, axis, upright } = drags;
      const along = axis && (AXES.map((each) => (each === axis ? 1 : 0)) as unknown as Look["target"]);
      const { fixture } = hit.on;
      const foot = act === "carry" ? props.room().places.find((each) => each.fixture === fixture) : undefined;
      const start = foot && seenAt(from, [foot.at[0] / 1000, foot.at[1] / 1000, foot.at[2] / 1000], aspect());
      const move = (to: At, dx: number) => {
        if (act === "carry") {
          // The mounting point goes as far as the pointer, so the fixture does not jump at the start.
          const spot = start && spotAt([start[0] + to[0] - at[0], start[1] + to[1] - at[1]], from);
          if (spot) props.onDrag({ Place: { On: spot } });
          return;
        }
        const by = act === "angle" ? undefined : movedTo(from, hit.point, to, aspect(), upright ? "upright" : along);
        const change = act === "angle" ? draggedTurn(axis, dx) : by && draggedBy(by);
        if (change) props.onDrag({ Place: change });
      };
      drag = { move, ...ends };
      return true;
    }
    if (hit && drags && !("fixture" in hit.on) && samePart(hit.on, drags.marked)) {
      const { on, point } = hit;
      const room = props.room();
      const along: Look["target"] | undefined = "thing" in on ? undefined : "truss" in on ? (drags.upright ? [0, 1, 0] : [0, 0, 1]) : on.side === "Left" || on.side === "Right" ? [1, 0, 0] : [0, 0, 1];
      const move = (to: At) => {
        const by = movedTo(from, point, to, aspect(), along);
        const change = by && draggedPart(on, room, by, drags.upright);
        if (change) props.onDrag({ EditRoom: change });
      };
      drag = { move, ...ends };
      return true;
    }
    const sweep = held.alt || (hit && "fixture" in hit.on) ? undefined : props.sweeps?.(at);
    if (sweep) {
      drag = { move: (to) => sweep([at, to]), drop: () => sweep(undefined), back: () => sweep(undefined) };
      return false;
    }
    const point = pointAt(at, hit);
    drag = { move: (_, dx, dy) => eye(moveEye(from, point, dx, dy, held)), drop: () => undefined, back: () => setOwn(before) };
    return false;
  };
  const press = (at: At) => {
    const hit = stage()?.hitAt(look(), at);
    props.press(hit?.on, hit?.point ?? floorAt(look(), at, aspect()), at);
  };
  const frame = () => {
    const selected = props.selected();
    const extent = stage()?.extentOf(selected.length === 0 ? stands() : stands().filter(({ body }) => selected.includes(body.fixture)), props.lights());
    const add = (corner: Look["target"], by: number): Look["target"] => [corner[0] + by, corner[1] + by, corner[2] + by];
    setOwn(framed(extent ? { least: add(extent.least, -AROUND_M), most: add(extent.most, AROUND_M) } : roomExtent(props.size()), look(), aspect()));
  };
  const from = (side: keyof typeof SIDES) => setOwn(framed(roomExtent(props.size()), SIDES[side], aspect()));

  return (
    <Show when={works()} fallback={<Stack><Note role="status">3D does not work on this computer. Select 2D.</Note></Stack>}>
      <Show when={stage()}>
        <LiveRoom
          label="3D"
          canvas={canvas}
          ref={(room) => props.ref({ ...room, frame, from, first: () => setOwn(undefined), seenAt: (point) => seenAt(look(), point, aspect()), pointAt: (at) => pointAt(at), spotAt: (at) => spotAt(at), lightAt: (at) => spotAt(at, look(), [])?.at, fixtureAt: (at) => { const on = stage()?.hitAt(look(), at)?.on; return on && "fixture" in on ? on.fixture : undefined; }, darkWays })}
          onPress={press}
          onKey={(e) => props.onKey(e)}
          onHold={hold}
          onDrag={(at, dx, dy) => drag?.move(at, dx, dy)}
          onDrop={() => drag?.drop()}
          onCancel={() => drag?.back()}
          onSwipe={(at, dx, dy, held) => eye(moveEye(look(), pointAt(at), dx, dy, held))}
          onPinch={(at, scale) => eye(nearer(look(), pointAt(at), scale))}
        />
      </Show>
    </Show>
  );
}
