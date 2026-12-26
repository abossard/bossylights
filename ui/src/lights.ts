// The light of each fixture as the outputs send it. The engine decodes it (crates/rig/src/stage.rs), and only this file asks for it (VISUALIZER-LIVE).
import { createEffect, createMemo, createSignal, untrack, type Accessor } from "solid-js";
import { createForeground, type Engine } from "./engine";
import type { Body, Levels, StageLight } from "./engine-api";
import type { Picture } from "./picture";

/** What a fixture shows now. */
export interface FixtureLight {
  /** The pixels as an image has them, 4 bytes for each. A pixel panel has all its pixels, row by row. Each other fixture has one. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
  /** The columns of a pixel panel. Each other fixture has none. */
  columns?: number;
  /** The intensity from 0 to 100. A fixture that gives no light has none. */
  percent?: number;
  /** What the engine says: each head with its colour and its beam, and the haze. */
  stage: StageLight;
}

/** The answer of the engine for one picture: its patch, its bytes and its frame. */
interface Answer {
  patch: Picture["patch"];
  bytes: readonly Levels[];
  frame: number;
  bodies: Body[];
  lights: ReadonlyMap<number, FixtureLight>;
}

/** After a quit all outputs are dark, so no fixture gives light. */
const NO_LIGHT: ReadonlyMap<number, FixtureLight> = new Map();

/** The light of a fixture as the 2D preview draws it. A fixture that is not a pixel panel shows the highest red, green and blue of its heads. */
function drawn(stage: StageLight, body: Body | undefined): FixtureLight {
  const { rgb, percent } = stage;
  const heads = Array.from({ length: rgb.length / 3 }, (_, head) => rgb.slice(head * 3, head * 3 + 3));
  // The patch can change between the two answers. The next ones agree.
  const columns = body?.form === "Panel" && body.heads === heads.length ? (body.columns ?? undefined) : undefined;
  const shown = columns === undefined ? [[0, 1, 2].map((part) => Math.max(0, ...heads.map((head) => head[part] ?? 0)))] : heads;
  return { pixels: new Uint8ClampedArray(shown.flatMap((head) => [...head, 255])), columns, percent: percent ?? undefined, stage };
}

const sameBytes = (one: readonly Levels[], other: readonly Levels[]): boolean =>
  one === other || (one.length === other.length && one.every((levels, at) => levels.every((value, channel) => value === other[at]?.[channel])));

/**
 * The light of each fixture of the patch, by the number of the fixture. It follows the output while `shows` is true and the page is not hidden: it asks when the bytes or the patch change, one question at a time.
 * `bodies` changes only with the patch.
 * `cells` gives the frame of the light that shows, for `shownFrame`: undefined while it waits for its first answer, and nothing while no view shows light.
 */
export function createLights(engine: Engine, shows: () => boolean): { lights: Accessor<ReadonlyMap<number, FixtureLight>>; bodies: Accessor<readonly Body[]>; cells: Accessor<ReadonlyArray<number | undefined>> } {
  const foreground = createForeground();
  const follows = createMemo(() => engine.ready() && foreground() && shows());
  const [answer, setAnswer] = createSignal<Answer>();
  const [again, askAgain] = createSignal(undefined, { equals: false });
  /** Whether the light is that of the picture that shows. */
  const current = createMemo(() => {
    const [picture, light] = [engine.picture(), answer()];
    return picture !== undefined && light !== undefined && light.patch === picture.patch && sameBytes(light.bytes, picture.frame);
  });
  /** The last frame with the bytes of the light. */
  const frame = createMemo<number | undefined>((was) => {
    const light = answer();
    return light && (current() ? engine.picture()?.state.frame : Math.max(was ?? 0, light.frame));
  });
  let asking = false;
  const ask = async (patch: Picture["patch"]) => {
    asking = true;
    const before = untrack(answer);
    const [body, light] = await Promise.all([before?.patch === patch ? before.bodies : engine.bodies(), engine.lights()]);
    asking = false;
    // The engine answers from the last picture that it sent, so this one has the bytes of the light. Another patch than that of the question asks again.
    const picture = untrack(engine.picture);
    const bodies = Array.isArray(body) ? body : typeof body === "object" && "Bodies" in body ? body.Bodies.bodies : undefined;
    // With no answer the engine is gone: it asks again when the engine is back.
    if (!untrack(follows) || picture === undefined || bodies === undefined || typeof light !== "object" || !("Lights" in light)) return;
    const of = new Map(bodies.map((each) => [each.fixture, each]));
    setAnswer({ patch, bytes: picture.frame, frame: picture.state.frame, bodies, lights: new Map(light.Lights.fixtures.map((each) => [each.fixture, drawn(each, of.get(each.fixture))])) });
    askAgain(undefined);
  };
  createEffect(() => {
    again();
    const picture = engine.picture();
    if (!follows()) setAnswer(undefined);
    else if (picture !== undefined && !current() && !asking) void ask(picture.patch);
  });
  return {
    lights: createMemo<ReadonlyMap<number, FixtureLight>>((was) => (engine.stopped() ? NO_LIGHT : (answer()?.lights ?? was)), NO_LIGHT),
    bodies: createMemo<readonly Body[]>((was) => answer()?.bodies ?? was, []),
    cells: () => (follows() ? [frame()] : []),
  };
}
