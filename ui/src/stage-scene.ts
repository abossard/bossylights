// What stands in the 3D picture of the Visualizer and where its light goes, from the bodies and the lights of the engine (VISUALIZER-LIVE).
// Lengths are in m: x goes to the right, y up and z to the viewer. The floor is y = 0. Angles are in radians.
import type { Aim, Body, RoomPicture, StageLight } from "./engine-api";

type Three = readonly [number, number, number];

/** The length of a beam in the picture. The light gets weaker to its end. The material of the beam stops it at the first side, wall or booth. */
const BEAM_M = 15;
/** The light in the beams with no haze. */
const CLEAR_AIR = 0.3;
/** The part of the width of the room that a truss has, as in the engine. */
const TRUSS_LONG = 0.92;
/** The lens of a dark head. */
const DARK = 42;

/** Where a fixture is: its mounting point, and its angles there around X, Y and Z. It turns around Z first, then around X, then around Y. */
interface Foot {
  at: Three;
  turn: Three;
}

/** A thing at `offset` from its pivot `at`, which is over the mounting point. It turns around the pivot by `pan`, then by `tilt`. */
export interface Solid {
  stand: Foot;
  at: Three;
  pan: number;
  tilt: number;
  offset: Three;
  size: Three;
}

/** A strip or a panel: its form, the size of all its rows, and its boxes, each `offset` from the middle of the rows. */
export interface Surface {
  form: RoomPicture["shapes"][number];
  size: Three;
  boxes: ReadonlyArray<Pick<Solid, "offset" | "size">>;
}

/** A part of a fixture. */
export interface Part extends Solid {
  fixture: number;
}

/** A wall or a booth. */
export interface Thing extends Solid {
  thing: number;
}

/** The lens of a head, with the colour of its light from 0 to 1. */
export interface Lens extends Part {
  rgb: Three;
}

/** A cone of light from `offset`: `size` is its radius and its length. */
export interface Beam extends Lens {
  /** Around the middle of the light and out from it: a prism makes more beams. */
  around: number;
  out: number;
  /** The rays that the general gobo of a slot has, and how far it turned. 0: no gobo. */
  rays: number;
  turned: number;
  /** How soft the edge of a frost makes it, from 0 to 1. */
  soft: number;
}

/** The lit side of a strip or a panel. */
export interface Face extends Part {
  form: Surface["form"];
  light: StageLight;
  /** Whether a head shows its light now. Undefined while no head flashes. */
  shows: ((head: number) => boolean) | undefined;
}

export interface Scene {
  solids: Part[];
  lenses: Lens[];
  beams: Beam[];
  faces: Face[];
  /** The picture changes with the time also while no light changes: a lit head flashes, or its gobo turns. */
  moves: boolean;
}

/** What the picture needs of the light of a fixture. */
export interface Shining {
  stage: StageLight;
}

/** A fixture at its place. */
export interface Stand {
  body: Body;
  foot: Foot;
  /** Only a strip or a panel has it. */
  surface: Surface | undefined;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const three = (values: Three, each: (value: number) => number): Three => [each(values[0]), each(values[1]), each(values[2])];

/** Each fixture at the place that the engine gives it. A fixture whose body is not there yet draws nothing. */
export function standsOf(places: RoomPicture["places"], bodies: readonly Body[], surfaces: ReadonlyMap<number, Surface>): Stand[] {
  const of = new Map(bodies.map((body) => [body.fixture, body]));
  return places.flatMap(({ fixture, at, turn }) => {
    const body = of.get(fixture);
    return body ? [{ body, surface: surfaces.get(fixture), foot: { at: three(at, (mm) => mm / 1000), turn: three(turn, (tenths) => radians(tenths / 10)) } }] : [];
  });
}

/** The general model of a fixture whose heads shine out of its top: its pivot, its box and the place of the lenses on it. */
const MODELS = {
  Mover: { pivot: 0.44, box: [0.3, 0.32, 0.22], lenses: [0.28, 0.2] },
  Bar: { pivot: 0.16, box: [1, 0.14, 0.14], lenses: [0.96, 0.12] },
  Lamp: { pivot: 0.22, box: [0.26, 0.3, 0.26], lenses: [0.22, 0.22] },
} as const satisfies Record<string, { pivot: number; box: Three; lenses: readonly [number, number] }>;

/** Whether a head that flashes `flash` times in 1000 seconds shows its light at `now` ms. */
const flashes = (flash: number, now: number) => flash === 0 || ((now * flash) / 1e6) % 1 < 0.5;

/**
 * The beams of a head: one, or one for each facet of its prism. A closed iris leaves a quarter of the width. A frost makes the edge soft and spreads the light over it.
 * Each beam of a prism is narrower than the way to the next one, so the operator sees each of them.
 */
function beamsOf(lens: Lens, aim: Aim, strength: number, now: number): Beam[] {
  const width = radians(aim.width) * (0.25 + 0.75 * (aim.iris / 100));
  const soft = aim.soft / 100;
  const radius = Math.tan((aim.facets === 0 ? width : 0.6 * width) / 2) * BEAM_M * (1 + soft / 2);
  const at = (around: number, out: number): Beam => ({
    ...lens,
    size: [radius, BEAM_M, radius],
    rgb: [lens.rgb[0] * strength, lens.rgb[1] * strength, lens.rgb[2] * strength],
    around,
    out,
    rays: aim.gobo ? 3 + (aim.gobo.slot % 6) : 0,
    turned: (((aim.spin * now) / 1e6) % 1) * 2 * Math.PI,
    soft,
  });
  return aim.facets === 0 ? [at(0, 0)] : Array.from({ length: aim.facets }, (_, facet) => at((facet / aim.facets) * 2 * Math.PI, width));
}

/** The parts of one fixture. A fixture that can give light has none until its light is there. */
function partsOf({ body, foot, surface }: Stand, light: Shining | undefined, air: number, now: number): Scene {
  const none: Scene = { solids: [], lenses: [], beams: [], faces: [], moves: false };
  const part = (at: Three, size: Three): Part => ({ fixture: body.fixture, stand: foot, at, pan: 0, tilt: 0, offset: [0, 0, 0], size });
  if (body.form === "Hazer" || body.form === "Plain") {
    const size: Three = body.form === "Hazer" ? [0.5, 0.3, 0.35] : [0.3, 0.3, 0.3];
    return { ...none, solids: [part([0, size[1] / 2, 0], size)] };
  }
  const aims = light?.stage.heads ?? [];
  const [first] = aims;
  if (light === undefined || first === undefined) return none;
  // A bar has its beams until the operator gives it a form.
  if (body.form === "Panel" || surface?.form.own) {
    if (surface === undefined) return none;
    const { form, size, boxes } = surface;
    const at: Three = [0, size[1] / 2, 0];
    const flash = aims.some((aim) => aim.flash > 0);
    const shows = flash ? (head: number) => flashes((aims[head] ?? first).flash, now) : undefined;
    return {
      ...none,
      solids: boxes.map((box) => ({ ...part(at, size), ...box })),
      faces: [{ ...part(at, size), offset: [0, 0, size[2]], form, light: light.stage, shows }],
      moves: flash && light.stage.rgb.some((part) => part > 0),
    };
  }
  const columns = body.columns ?? body.heads;
  const lines = Math.max(1, Math.ceil(body.heads / Math.max(1, columns)));
  const { pivot, box, lenses: [across, deep] } = MODELS[body.form];
  const at: Three = [0, pivot, 0];
  const turnOf = (aim: Aim) => ({ pan: radians(aim.pan), tilt: radians(aim.tilt) });
  const turned = turnOf(first);
  const stand: Part[] = body.form === "Mover" ? [part([0, 0.07, 0], [0.36, 0.14, 0.36]), ...[-0.19, 0.19].map((side): Part => ({ ...part(at, [0.05, 0.36, 0.12]), pan: turned.pan, offset: [side, -0.13, 0] }))] : [];
  // The heads of a bar fill its front, so a bar with many small heads shows as one line of light.
  const [wide, high] = [(across / columns) * 0.85, (deep / lines) * 0.85];
  const lensSize: Three = body.form === "Bar" ? [wide, 0.02, high] : [Math.min(wide, high), 0.02, Math.min(wide, high)];
  const heads = aims.map((aim, head) => {
    const shows = flashes(aim.flash, now);
    const colour = [0, 1, 2].map((part) => (light.stage.rgb[head * 3 + part] ?? 0) / 255) as unknown as Three;
    const lit = colour.some((part) => part > 0);
    const { pan, tilt } = turnOf(aim);
    const lens: Lens = {
      fixture: body.fixture,
      stand: foot,
      at,
      pan,
      tilt,
      offset: [(((head % columns) + 0.5) / columns - 0.5) * across, box[1] / 2 + 0.01, ((Math.floor(head / columns) + 0.5) / lines - 0.5) * deep],
      size: lensSize,
      rgb: shows ? colour : [0, 0, 0],
    };
    return { lens, beams: lit && shows ? beamsOf(lens, aim, air / Math.sqrt(body.heads), now) : [], moves: lit && (aim.flash > 0 || (aim.gobo !== null && aim.spin !== 0)) };
  });
  return {
    solids: [...stand, { ...part(at, box), ...turned }],
    lenses: heads.map(({ lens }) => ({ ...lens, rgb: lens.rgb.map((part) => Math.max(DARK / 255, part)) as unknown as Three })),
    beams: heads.flatMap(({ beams }) => beams),
    faces: [],
    moves: heads.some(({ moves }) => moves),
  };
}

/** Each wall and booth of the room at its place. */
export const thingsOf = (things: RoomPicture["things"]): Thing[] =>
  things.map(({ thing, at: [x, z], turn, size: mm }) => {
    const size = three(mm, (each) => each / 1000);
    return { thing, stand: { at: [x / 1000, 0, z / 1000], turn: [0, radians(turn / 10), 0] }, at: [0, size[1] / 2, 0], pan: 0, tilt: 0, offset: [0, 0, 0], size };
  });

/** The tubes of a truss, and from one strut to the next, in m. A fixture hangs under its lower tube. */
const TUBE = 0.05;
const TRUSS_HIGH = 0.25;
const STRUT_M = 0.5;
/** A part of a truss. */
export interface Tube extends Solid {
  truss: number;
}
/** Each truss of the room: 2 tubes over its length, and the struts between them. */
export const trussesOf = ({ size: { sides: [left, right] }, trusses }: Pick<RoomPicture, "size" | "trusses">): Tube[] => {
  const [middle, long] = [(left + right) / 2000, ((right - left) / 1000) * TRUSS_LONG];
  const struts = Math.max(1, Math.round(long / STRUT_M));
  return trusses.flatMap(({ truss, height, z }) => {
    const tube = (x: number, up: number, size: Three): Tube => ({ truss, stand: { at: [middle, height / 1000, z / 1000], turn: [0, 0, 0] }, at: [x, up, 0], pan: 0, tilt: 0, offset: [0, 0, 0], size });
    return [
      ...[TUBE / 2, TRUSS_HIGH].map((up) => tube(0, up, [long, TUBE, TUBE])),
      ...Array.from({ length: struts + 1 }, (_, at) => tube((at / struts - 0.5) * (long - TUBE), TRUSS_HIGH / 2, [TUBE / 2, TRUSS_HIGH, TUBE / 2])),
    ];
  });
};

/** The scene at `now` ms. The haze makes all beams stronger: that of the room, in percent, or the haze that comes out of a real hazer when it is more. */
export function sceneOf(stands: readonly Stand[], lights: ReadonlyMap<number, Shining>, now: number, percent = 0): Scene {
  const haze = Math.max(percent / 100, ...stands.map(({ body }) => (lights.get(body.fixture)?.stage.haze ?? 0) / 255));
  const parts = stands.map((stand) => partsOf(stand, lights.get(stand.body.fixture), CLEAR_AIR + (1 - CLEAR_AIR) * haze, now));
  return {
    solids: parts.flatMap(({ solids }) => solids),
    lenses: parts.flatMap(({ lenses }) => lenses),
    beams: parts.flatMap(({ beams }) => beams),
    faces: parts.flatMap(({ faces }) => faces),
    moves: parts.some(({ moves }) => moves),
  };
}
