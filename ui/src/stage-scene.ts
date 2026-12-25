// What stands in the 3D picture of the Visualizer and where its light goes, from the bodies and the lights of the engine (VISUALIZER-LIVE).
// Lengths are in m: x goes to the right, y up and z to the viewer. The floor is y = 0. Angles are in radians.
import type { Aim, Body, StageLight } from "./engine-api";

type Three = readonly [number, number, number];

/** The distance between two rows, and between two fixtures of a row. */
const ROW_M = 2.5;
const FIXTURE_M = 1.2;
/** The length of a beam in the picture. The light gets weaker to its end. */
const BEAM_M = 3.5;
/** A lamp that does not move leans to the viewer. A mover in the middle points up. */
const LEAN = Math.PI / 6;
/** The light in the beams with no haze. */
const CLEAR_AIR = 0.3;
/** The lens of a dark head. */
const DARK = 42;

/** The box of the desk's general model of a panel: its longer side, and the least of its shorter one. */
const PANEL_M = 1;
const LINE_M = 0.12;

/** A thing at `offset` from the pivot `at`. It turns around the pivot by `pan`, then by `tilt`. */
export interface Part {
  at: Three;
  pan: number;
  tilt: number;
  offset: Three;
  size: Three;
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
}

/** The lit side of a pixel panel. */
export interface Face extends Part {
  fixture: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
  columns: number;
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
  /** The pixels of a panel, row by row, 4 bytes for each. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
  /** The columns of a panel. Each other fixture has none. */
  columns?: number;
}

/** A fixture at its place. */
export interface Stand {
  body: Body;
  x: number;
  z: number;
}

/** Each fixture at its place: the first row is the nearest one, and each row is in the middle. */
export function standsOf(rows: readonly { fixtures: readonly { fixture: number }[] }[], bodies: readonly Body[]): Stand[] {
  const of = new Map(bodies.map((body) => [body.fixture, body]));
  return rows.flatMap(({ fixtures }, row) =>
    fixtures.flatMap(({ fixture }, at) => {
      const body = of.get(fixture);
      return body ? [{ body, x: (at - (fixtures.length - 1) / 2) * FIXTURE_M, z: ((rows.length - 1) / 2 - row) * ROW_M }] : [];
    }),
  );
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const still = (at: Three, size: Three): Part => ({ at, pan: 0, tilt: 0, offset: [0, 0, 0], size });

/** The general model of a fixture whose heads shine out of its top: its pivot, its lean, its box and the place of the lenses on it. */
const MODELS = {
  Mover: { pivot: 0.44, lean: 0, box: [0.3, 0.32, 0.22], lenses: [0.28, 0.2] },
  Bar: { pivot: 0.16, lean: LEAN, box: [1, 0.14, 0.14], lenses: [0.96, 0.12] },
  Lamp: { pivot: 0.22, lean: LEAN, box: [0.26, 0.3, 0.26], lenses: [0.22, 0.22] },
} as const satisfies Record<string, { pivot: number; lean: number; box: Three; lenses: readonly [number, number] }>;

/** The size of a panel with this grid. */
function panelSize(columns: number, rows: number): Three {
  const pixel = PANEL_M / Math.max(columns, rows);
  return [Math.max(LINE_M, columns * pixel), Math.max(LINE_M, rows * pixel), 0.05];
}

/** Whether a head that flashes `flash` times in 1000 seconds shows its light at `now` ms. */
const flashes = (flash: number, now: number) => flash === 0 || ((now * flash) / 1e6) % 1 < 0.5;

/** The beams of a head: one, or one for each facet of its prism. */
function beamsOf(lens: Lens, aim: Aim, strength: number, now: number): Beam[] {
  const width = radians(aim.width);
  const radius = Math.tan(width / 2) * BEAM_M;
  const at = (around: number, out: number): Beam => ({
    ...lens,
    size: [radius, BEAM_M, radius],
    rgb: [lens.rgb[0] * strength, lens.rgb[1] * strength, lens.rgb[2] * strength],
    around,
    out,
    rays: aim.gobo ? 3 + (aim.gobo.slot % 6) : 0,
    turned: (((aim.spin * now) / 1e6) % 1) * 2 * Math.PI,
  });
  return aim.facets === 0 ? [at(0, 0)] : Array.from({ length: aim.facets }, (_, facet) => at((facet / aim.facets) * 2 * Math.PI, width / 2));
}

/** The parts of one fixture. A fixture that can give light has none until its light is there. */
function partsOf({ body, x, z }: Stand, light: Shining | undefined, air: number, now: number): Scene {
  const none: Scene = { solids: [], lenses: [], beams: [], faces: [], moves: false };
  if (body.form === "Hazer" || body.form === "Plain") {
    const size: Three = body.form === "Hazer" ? [0.5, 0.3, 0.35] : [0.3, 0.3, 0.3];
    return { ...none, solids: [still([x, size[1] / 2, z], size)] };
  }
  const aims = light?.stage.heads ?? [];
  const [first] = aims;
  if (light === undefined || first === undefined) return none;
  const columns = body.columns ?? body.heads;
  const lines = Math.max(1, Math.ceil(body.heads / Math.max(1, columns)));
  if (body.form === "Panel") {
    const size = panelSize(columns, lines);
    const box = still([x, 0.1 + size[1] / 2, z], size);
    if (light.columns === undefined) return { ...none, solids: [box] };
    const pixels = flashes(first.flash, now) ? light.pixels : light.pixels.map((part, at) => (at % 4 === 3 ? part : 0));
    return { ...none, solids: [box], faces: [{ ...box, offset: [0, 0, size[2]], fixture: body.fixture, pixels, columns: light.columns }], moves: first.flash > 0 && light.stage.rgb.some((part) => part > 0) };
  }
  const { pivot, lean, box, lenses: [across, deep] } = MODELS[body.form];
  const at: Three = [x, pivot, z];
  const turnOf = (aim: Aim) => ({ pan: radians(aim.pan), tilt: lean + radians(aim.tilt) });
  const turned = turnOf(first);
  const stand: Part[] = body.form === "Mover" ? [still([x, 0.07, z], [0.36, 0.14, 0.36]), ...[-0.19, 0.19].map((side): Part => ({ at, pan: turned.pan, tilt: 0, offset: [side, -0.13, 0], size: [0.05, 0.36, 0.12] }))] : [];
  // The heads of a bar fill its front, so a bar with many small heads shows as one line of light.
  const [wide, high] = [(across / columns) * 0.85, (deep / lines) * 0.85];
  const lensSize: Three = body.form === "Bar" ? [wide, 0.02, high] : [Math.min(wide, high), 0.02, Math.min(wide, high)];
  const heads = aims.map((aim, head) => {
    const shows = flashes(aim.flash, now);
    const colour = [0, 1, 2].map((part) => (light.stage.rgb[head * 3 + part] ?? 0) / 255) as unknown as Three;
    const lit = colour.some((part) => part > 0);
    const { pan, tilt } = turnOf(aim);
    const lens: Lens = {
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
    solids: [...stand, { at, ...turned, offset: [0, 0, 0], size: box }],
    lenses: heads.map(({ lens }) => ({ ...lens, rgb: lens.rgb.map((part) => Math.max(DARK / 255, part)) as unknown as Three })),
    beams: heads.flatMap(({ beams }) => beams),
    faces: [],
    moves: heads.some(({ moves }) => moves),
  };
}

/** The scene at `now` ms. The haze that comes out makes all beams stronger. */
export function sceneOf(stands: readonly Stand[], lights: ReadonlyMap<number, Shining>, now: number): Scene {
  const haze = Math.max(0, ...stands.map(({ body }) => lights.get(body.fixture)?.stage.haze ?? 0)) / 255;
  const parts = stands.map((stand) => partsOf(stand, lights.get(stand.body.fixture), CLEAR_AIR + (1 - CLEAR_AIR) * haze, now));
  return {
    solids: parts.flatMap(({ solids }) => solids),
    lenses: parts.flatMap(({ lenses }) => lenses),
    beams: parts.flatMap(({ beams }) => beams),
    faces: parts.flatMap(({ faces }) => faces),
    moves: parts.some(({ moves }) => moves),
  };
}

/** From where the operator looks: around the rig, up from the floor, and how near. At 1 all rows fit. */
export interface Look {
  around: number;
  up: number;
  near: number;
}

export const FIRST_LOOK: Look = { around: 0, up: radians(14), near: 1 };

/** How far a drag of 1 px turns the picture. */
const TURN = 0.004;

/** The look after a drag of `dx` and `dy` px. It never goes under the floor. */
export const turnedBy = (look: Look, dx: number, dy: number): Look => ({ ...look, around: look.around - dx * TURN, up: Math.min(radians(88), Math.max(radians(3), look.up + dy * TURN)) });

/** The look after the wheel moved by `dy` px. */
export const nearerBy = (look: Look, dy: number): Look => ({ ...look, near: Math.min(10, Math.max(0.5, look.near * Math.exp(-dy * 0.001))) });

/** The vertical angle of the picture, in degrees. */
export const ANGLE = 35;

/** How far the rig goes from its middle, to the side and to the front, with room for a fixture. */
const reachOf = (stands: readonly Stand[]) => ({ wide: Math.max(0, ...stands.map(({ x }) => Math.abs(x))) + FIXTURE_M / 2, deep: Math.max(0, ...stands.map(({ z }) => Math.abs(z))) + FIXTURE_M / 2 });

/** The side of the square floor under the rig, in whole m. */
export function floorOf(stands: readonly Stand[]): number {
  const { wide, deep } = reachOf(stands);
  return 2 * Math.ceil(Math.max(wide, deep) + 1);
}

/** Where the eye is and what is in the middle of the picture. At `near` 1 all fixtures with the light over them fit in a picture that is `aspect` times as wide as it is high. */
export function eyeOf(stands: readonly Stand[], look: Look, aspect: number): { eye: Three; middle: Three; far: number } {
  const { wide, deep } = reachOf(stands);
  const high = 0.75 * BEAM_M;
  const [sin, cos, rise, level] = [Math.sin(look.around), Math.cos(look.around), Math.sin(look.up), Math.cos(look.up)];
  const upright = Math.tan(radians(ANGLE) / 2);
  const corners = [-wide, wide].flatMap((x) => [-high / 2, high / 2].flatMap((y) => [-deep, deep].map((z): Three => [x, y, z])));
  const distance = Math.max(
    ...corners.map(([x, y, z]) => {
      const out = x * sin + z * cos;
      const right = Math.abs(x * cos - z * sin);
      return out * level + y * rise + Math.max(right / (upright * aspect), Math.abs(y * level - out * rise) / upright);
    }),
  );
  const from = distance / look.near;
  return { eye: [from * level * sin, high / 2 + from * rise, from * level * cos], middle: [0, high / 2, 0], far: 2 * (distance + from) + 40 };
}
