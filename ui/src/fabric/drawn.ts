// The picture of the rig as data: where the body of each fixture stands, and the light that comes out of it. Calculations only, in pixels of the picture: x goes to the right and y down.
import type { Aim, Body, StageLight } from "../engine-api";
import { lookOf, type Look } from "./spot";

export interface Size {
  wide: number;
  high: number;
}
type Point = readonly [x: number, y: number];
type Rgb = readonly [number, number, number];

/** The body of a fixture in the picture, with its heads in columns and rows. */
export interface Place extends Size {
  body: Body;
  x: number;
  y: number;
  columns: number;
  rows: number;
  turn: Turn;
  /** Where its name has room, and how wide it can be. */
  name: { at: "below" | "left"; room: number } | undefined;
}
/** Where the operator put a fixture, seen from the front of the stage: from the left side to the right side, and from the floor to the top, each from 0 to 1. */
export type Stand = readonly [across: number, up: number];
/** The angles of a foot around X, Y and Z, in tenths of a degree, as the room has them. */
export type Turn = readonly [x: number, y: number, z: number];
/** What the picture needs of the room: its width as a part of its height, the places that the operator gave, and how the foot of each fixture turns. */
export interface Stands {
  shape: number;
  at: ReadonlyMap<number, Stand>;
  turns: ReadonlyMap<number, Turn>;
}
/** Where all fixtures stand. The truss is at the top, and the floor starts at `floor`. */
export interface Places extends Size {
  /** The middle of a body on the truss. */
  top: number;
  floor: number;
  /** How much wider than high the picture shows a length of the room. */
  stretch: number;
  /** The picture has no room for the names, for example on a button. Then a gobo and the path of a head are large in its middle. */
  isSmall: boolean;
  of: ReadonlyMap<number, Place>;
}

/** The height of a name, the smallest width that it needs, and the smallest room for it at the left of a body. */
const NAME = { high: 14, wide: 40, left: 112 };
/** The smallest height of a line of pixels, so that he can press it. */
const LINE = 8;
/** The part of the width that the fixtures use. */
const USED = 0.92;
const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));

/** The heads of a fixture that is no panel: a bar has 1 line of them, and each other one nearly a square. */
function gridOf({ form, heads, columns }: Body) {
  const across = Math.max(1, columns ?? (form === "Bar" ? heads : Math.ceil(Math.sqrt(heads * 1.4))));
  return { columns: across, rows: Math.max(1, Math.ceil(heads / across)) };
}

/** A place before the room says how its foot turns. */
type Bare = Omit<Place, "turn">;
/** Bodies of 1 size from the left to the right, in as many lines as they need. The first line is at `y`, and each next one `step` lower. */
function inLines(bodies: readonly Body[], { wide }: Size, unit: number, y: number, step: number, hasNames: boolean): Bare[] {
  const most = Math.max(1, Math.floor((wide * USED) / (unit * 1.3)));
  return bodies.map((body, at) => {
    const line = Math.floor(at / most);
    const room = (wide * USED) / Math.min(most, bodies.length - line * most);
    return { body, ...gridOf(body), wide: unit, high: unit, x: (wide * (1 - USED)) / 2 + room * ((at % most) + 0.5) - unit / 2, y: y + line * step, name: hasNames && room >= NAME.wide ? { at: "below", room } : undefined };
  });
}

/** Panels and bars between `top` and `bottom`, each with its own form. They get the number of columns with the largest pixels. */
function inBlocks(bodies: readonly Body[], { wide }: Size, largest: number, top: number, bottom: number): Bare[] {
  const grids = bodies.map((body) => ({ body, ...gridOf(body) }));
  const blocksOf = (across: number) => {
    const slot = { wide: (wide * USED) / across, high: (bottom - top) / Math.ceil(bodies.length / across) };
    // The name stands at the left of the body, or below it when only this has room.
    const left = slot.wide >= 480 && slot.high >= NAME.high - 2 ? Math.max(NAME.left, slot.wide * 0.13) : 0;
    const below = left === 0 && slot.high >= 3 * NAME.high ? NAME.high : 0;
    const room = { wide: slot.wide * 0.97 - left, high: Math.max(2, slot.high - below - Math.min(6, slot.high / 4)) };
    const pixels = grids.map(({ columns, rows }) => Math.min(largest, room.wide / columns, room.high / rows));
    return { across, slot, left, below, room, pixels, least: Math.min(...pixels) };
  };
  const { across, slot, left, below, room, pixels } = bodies.map((_, at) => blocksOf(at + 1)).reduce((best, each) => (each.least > best.least ? each : best));
  return grids.map(({ body, columns, rows }, at) => {
    const own = { wide: pixels[at]! * columns, high: Math.max(pixels[at]! * rows, Math.min(LINE, room.high)) };
    const [column, line] = [at % across, Math.floor(at / across)];
    const [x, y] = [wide * (1 - USED) / 2 + column * slot.wide + left + (room.wide - own.wide) / 2, top + line * slot.high + (slot.high - below - own.high) / 2];
    return { body, columns, rows, ...own, x, y, name: left > 0 ? { at: "left", room: left } : below > 0 ? { at: "below", room: slot.wide } : undefined };
  });
}

/** A point of the picture as a place on the stage. */
export function standAt({ wide, top, floor }: Places, [x, y]: Point): Stand {
  return [clamp((x / wide - (1 - USED) / 2) / USED, 0, 1), clamp((floor - y) / (floor - top), 0, 1)];
}

/** Where each fixture stands: at its place on the stage, else by its form: heads on the truss, lamps and hazers on the floor, and panels and bars between them. */
export function placesOf(bodies: readonly Body[], size: Size, { shape, at: stands, turns }: Stands): Places {
  const { wide, high } = size;
  const [top, middle, low]: [Body[], Body[], Body[]] = [[], [], []];
  for (const body of bodies) (body.form === "Mover" ? top : body.form === "Panel" || body.form === "Bar" ? middle : low).push(body);
  // With many fixtures the bodies get smaller, so that 2 lines have room for them.
  const unit = Math.min(clamp(high * 0.11, 10, 26), (wide * USED * 2) / (1.3 * Math.max(1, top.length, low.length)));
  const hasNames = high >= 110;
  const step = unit + (hasNames ? NAME.high + 3 : unit * 0.3);
  const lines = (list: readonly Body[]) => Math.ceil(list.length / Math.max(1, Math.floor((wide * USED) / (unit * 1.3))));
  const first = Math.max(4, high * 0.05);
  const last = high - 1 - Math.max(1, lines(low)) * step;
  // Panels leave room for the beams over them.
  const above = Math.max(first + lines(top) * step, last - 2 - high * 0.42);
  const places = [...inLines(top, size, unit, first, step, hasNames), ...(middle.length > 0 ? inBlocks(middle, size, unit * 1.5, above, last - 2) : []), ...inLines(low, size, unit, last, step, hasNames)];
  const [trussAt, floor] = [first + unit / 2, last + unit * 0.6];
  const settled = places.map((bare): Place => {
    const place = { ...bare, turn: turns.get(bare.body.fixture) ?? [0, 0, bare.body.form === "Mover" ? 1800 : 0] as const };
    const stand = stands.get(place.body.fixture);
    if (!stand) return place;
    const [across, up] = stand;
    const [x, y] = [wide * ((1 - USED) / 2 + across * USED), floor - up * (floor - trussAt)];
    return { ...place, x: clamp(x - place.wide / 2, 0, wide - place.wide), y: clamp(y - place.high / 2, 0, high - place.high) };
  });
  return { ...size, isSmall: !hasNames, top: trussAt, floor, stretch: (wide * USED) / shape / Math.max(1, floor - trussAt), of: new Map(settled.map((place) => [place.body.fixture, place])) };
}

/** A beam in the haze from the lens to its end, and the spot of its light there. */
export interface Beam {
  from: Point;
  to: Point;
  /** Half of its width at the lens and at its end. */
  lens: number;
  radius: number;
  /** It comes to the floor, and its spot is there. Else it ends in the air. */
  lands: boolean;
  /** The colour at full, and how strong the spot and the beam are, from 0 to 1. */
  rgb: Rgb;
  spot: number;
  shaft: number;
  look: Look;
  /** The height of the spot as a part of its width, and whether it is over the bodies. */
  flat: number;
  isOver: boolean;
}
/** What the picture shows of the rig now. */
export interface Drawn extends Places {
  beams: Beam[];
  /** The bodies with red, green and blue of each head, from 0 to 255. `smoke`: a hazer that makes haze. */
  bodies: Array<Place & { rgb: readonly number[]; smoke: boolean }>;
  /** How much haze is in the air, from 0 to 1. */
  haze: number;
  /** The picture changes with the time also while no light changes: a lit head flashes, or its gobo turns. */
  moves: boolean;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const LIGHTLESS: readonly number[] = [];
/** The height of a spot on the floor as a part of its width. */
export const FLAT = 0.3;
/** The light in the beams with no haze. */
const CLEAR_AIR = 0.45;

/** What acts on all beams: the haze in the air, how many share the picture, and the time in ms. */
interface Around {
  air: number;
  crowd: number;
  now: number;
  /** It shows how the heads move. */
  isPath: boolean;
}

/** `[x, y]` turned by `angle` tenths of a degree, from the first axis to the second one. */
function turned([x, y]: Point, angle: number): Point {
  const [sin, cos] = [Math.sin(radians(angle / 10)), Math.cos(radians(angle / 10))];
  return [x * cos - y * sin, x * sin + y * cos];
}
/** Where a head looks in the room: X to the right, Y up and Z to the viewer. Pan, then tilt, and the foot around Z, X and Y, as `rig::room::aim` and the 3D view have it. */
export function wayOf({ pan, tilt }: Pick<Aim, "pan" | "tilt">, [aroundX, aroundY, aroundZ]: Turn): readonly [x: number, y: number, z: number] {
  const [p, t] = [radians(pan), radians(tilt)];
  const [x1, y1] = turned([Math.sin(p) * Math.sin(t), Math.cos(t)], aroundZ);
  const [y, z1] = turned([y1, Math.cos(p) * Math.sin(t)], aroundX);
  const [z, x] = turned([z1, x1], aroundY);
  return [x, y, z];
}

/** On a button: the half of the width of a gobo, and how far a head goes at 90 degrees, as parts of the height of the picture. */
const ON_BUTTON = { radius: 0.2, middle: 0.44, way: 0.55, flat: 0.85 };

/** The beams of a head at `from`: one, or one for each facet of its prism. A beam goes down to the floor or up, as the head looks in the room. */
function beamsOf({ body, turn }: Place, from: Point, lens: number, rgb: Rgb, aim: Aim, { wide, high, floor, stretch, isSmall }: Places, { air, crowd, now, isPath }: Around): Beam[] {
  const level = Math.max(...rgb) / 255;
  if (level === 0) return [];
  const [side, up, near] = wayOf(aim, turn);
  const strip = high - floor;
  const away = Math.abs(up);
  const room = up < 0 ? Math.max(1, floor + strip / 2 - from[1]) : from[1];
  const isSteep = away > 1 / 3;
  const lands = up < 0 && isSteep;
  const length = isSteep ? room / away : 3 * room;
  const to: Point = [from[0] + side * length * stretch, from[1] - up * length + (lands ? near * strip * 0.3 : 0)];
  const width = radians(aim.width);
  const look = lookOf(body, aim, now);
  const { soft } = look;
  const strength = { rgb: [rgb[0] / level, rgb[1] / level, rgb[2] / level], spot: level * 0.95 * (1 - soft / 3) * crowd, shaft: level * air } as const;
  if (isSmall && body.form === "Mover" && (isPath || look.gobo !== undefined || aim.facets > 0)) {
    const { radius, middle, way, flat } = ON_BUTTON;
    const to: Point = [clamp(from[0] + (aim.pan / 90) * way * high, 0, wide), clamp((middle - (aim.tilt / 90) * way) * high, 0, high)];
    return [{ ...strength, from, to, lens, radius: radius * high * (isPath ? 0.5 : 1), lands: true, look, flat, isOver: true }];
  }
  // The picture is low: a narrow beam is wider in it than on the stage, and a wide one narrower.
  const radius = Math.max(lens, 0.5 * Math.sqrt(Math.tan(width / 2)) * (aim.facets === 0 ? 1 : 0.6) * length * (1 + soft / 2) * crowd);
  const beam: Beam = {
    ...strength, from, to, lens, radius, lands, look, flat: FLAT, isOver: false,
  };
  if (aim.facets === 0) return [beam];
  const out = 1.2 * radius;
  return Array.from({ length: aim.facets }, (_, facet) => {
    const angle = (facet / aim.facets) * 2 * Math.PI;
    return { ...beam, shaft: beam.shaft / Math.sqrt(aim.facets), to: [to[0] + Math.cos(angle) * out, to[1] + Math.sin(angle) * out * (lands ? FLAT : 1)] };
  });
}

/** Whether a head that flashes `flash` times in 1000 seconds shows its light at `now` ms. */
const flashes = (flash: number, now: number) => flash === 0 || ((now * flash) / 1e6) % 1 < 0.5;

/** The picture of `lights` at `now` ms. `isPath`: it shows how the heads move. A fixture with no light there is dark. The haze of a hazer makes all beams stronger. */
export function drawn(places: Places, lights: ReadonlyMap<number, { stage: StageLight }>, now: number, isPath = false): Drawn {
  const list = [...places.of.values()];
  const lightOf = ({ body }: Place) => lights.get(body.fixture)?.stage;
  const haze = Math.max(0, ...list.map((place) => lightOf(place)?.haze ?? 0)) / 255;
  // With many lit fixtures each beam is narrower and weaker, so that its colour stays.
  const lit = list.filter((place) => place.body.form !== "Panel" && lightOf(place)?.rgb.some((part) => part > 0)).length;
  const around: Around = { air: CLEAR_AIR + (1 - CLEAR_AIR) * haze, crowd: Math.min(1, 0.3 + 5 / Math.max(1, lit)), now, isPath };
  let moves = false;
  const all = list.map((place) => {
    const { body, columns, rows } = place;
    const stage = lightOf(place);
    if (!stage) return { ...place, rgb: LIGHTLESS, smoke: false, beams: [] };
    const aims = stage.heads;
    const aimOf = (head: number) => aims[head] ?? aims[0];
    const rgb = aims.some(({ flash }) => flash > 0) ? stage.rgb.map((part, at) => (flashes(aimOf(Math.floor(at / 3))!.flash, now) ? part : 0)) : stage.rgb;
    moves ||= aims.some(({ flash, gobo, spin }) => flash > 0 || (gobo !== null && spin !== 0)) && stage.rgb.some((part) => part > 0);
    // Each head of a moving fixture has its own beam, but 1 path stands for all of them. The heads of each other fixture make 1 beam together.
    const own = body.form === "Mover" && !(isPath && places.isSmall) ? body.heads : 1;
    const beams = body.form === "Panel" ? [] : Array.from({ length: own }, (_, head) => {
      const parts = own > 1 ? rgb.slice(head * 3, head * 3 + 3) : rgb;
      const mean = (part: number) => parts.reduce((sum, value, at) => (at % 3 === part ? sum + value : sum), 0) / Math.max(1, parts.length / 3);
      const from: Point = own > 1 ? [place.x + (((head % columns) + 0.5) / columns) * place.wide, place.y + ((Math.floor(head / columns) + 0.5) / rows) * place.high] : [place.x + place.wide / 2, place.y + place.high / 2];
      const aim = aimOf(head);
      return aim ? beamsOf(place, from, place.high / (own > 1 ? 4 * rows : 4), [mean(0), mean(1), mean(2)], aim, places, { ...around, air: around.air / Math.sqrt(own) }) : [];
    }).flat();
    return { ...place, rgb, smoke: (stage.haze ?? 0) > 0, beams };
  });
  return { ...places, bodies: all, beams: all.flatMap(({ beams }) => beams), haze, moves };
}
