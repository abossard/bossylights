// Where the operator looks from in the 3D picture of the Visualizer, and what a gesture does with it. A calculation. Only this window has it, and no show keeps it.
// Lengths are in m and angles in radians, as in stage-scene.ts. A place in the picture is a part of its width and of its height: from 0 at the left and the top to 1.
import type { RoomPicture, Surface } from "./engine-api";

type Three = readonly [number, number, number];

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const sum = (one: Three, other: Three, times = 1): Three => [one[0] + other[0] * times, one[1] + other[1] * times, one[2] + other[2] * times];
const dot = (one: Three, other: Three) => one[0] * other[0] + one[1] * other[1] + one[2] * other[2];

/** From where the operator looks: `distance` from `target`, around it, and up from the level. The target is in the middle of the picture. */
export interface Look {
  target: Three;
  around: number;
  up: number;
  distance: number;
}

/** A side of the room from which the operator can look: its name and its angles. */
export const SIDES = {
  Front: { around: 0, up: 0 },
  Side: { around: Math.PI / 2, up: 0 },
  Top: { around: 0, up: Math.PI / 2 },
  Free: { around: radians(34), up: radians(24) },
} as const satisfies Record<string, Pick<Look, "around" | "up">>;

/** The angles before the operator moves the eye. */
export const FIRST_ANGLES = { around: 0, up: radians(14) };

/** The vertical angle of the picture, in degrees. */
export const ANGLE = 35;
/** Half of the height of the picture at 1 m from the eye, in m. */
const HALF = Math.tan(radians(ANGLE) / 2);

/** How far a drag of 1 px turns the room. */
const TURN = 0.004;
/** The least and the most from the eye to the target. */
const [NEAREST, FARTHEST] = [0.3, 400];

/** The directions of the picture in the room: to its right, to its top, and out of it to the operator. */
function axesOf({ around, up }: Pick<Look, "around" | "up">): { right: Three; top: Three; out: Three } {
  const [sin, cos, rise, level] = [Math.sin(around), Math.cos(around), Math.sin(up), Math.cos(up)];
  return { right: [cos, 0, -sin], top: [-sin * rise, level, -cos * rise], out: [sin * level, rise, cos * level] };
}

/** Where the eye is. */
export const eyeOf = (look: Look): Three => sum(look.target, axesOf(look).out, look.distance);

/** The length that 1 px shows at `depth` m from the eye, in a picture that is `height` px high. */
export const pixelAt = (depth: number, height: number): number => (2 * depth * HALF) / height;

/** How far `at` is in front of the eye. */
export const depthOf = (look: Look, at: Three): number => dot(sum(eyeOf(look), at, -1), axesOf(look).out);

/** A box in the room, from its least to its most X, Y and Z. */
export interface Extent {
  least: Three;
  most: Three;
}

export const roomExtent = ({ sides: [left, right, back, front], height }: RoomPicture["size"]): Extent => ({ least: [left / 1000, 0, back / 1000], most: [right / 1000, height / 1000, front / 1000] });

/** The cue stack with these angles in which `box` just fits in a picture that is `aspect` times as wide as it is high. */
export function framed({ least, most }: Extent, angles: Pick<Look, "around" | "up">, aspect: number): Look {
  const { right, top, out } = axesOf(angles);
  const target: Three = [(least[0] + most[0]) / 2, (least[1] + most[1]) / 2, (least[2] + most[2]) / 2];
  const corners = [least[0], most[0]].flatMap((x) => [least[1], most[1]].flatMap((y) => [least[2], most[2]].map((z) => sum([x, y, z], target, -1))));
  const distance = Math.max(NEAREST, ...corners.map((corner) => dot(corner, out) + Math.max(Math.abs(dot(corner, right)) / (HALF * aspect), Math.abs(dot(corner, top)) / HALF)));
  return { target, around: angles.around, up: angles.up, distance };
}

/** The place of the point `at` in the picture. Undefined behind the eye. */
export function seenAt(look: Look, at: Three, aspect: number): readonly [number, number] | undefined {
  const { right, top } = axesOf(look);
  const [away, depth] = [sum(at, eyeOf(look), -1), depthOf(look, at)];
  return depth > 0 ? [(1 + dot(away, right) / (depth * HALF * aspect)) / 2, (1 - dot(away, top) / (depth * HALF)) / 2] : undefined;
}

/** The direction from the eye through the place `x`, `y` of the picture. */
function rayOf(look: Look, [x, y]: readonly [number, number], aspect: number): Three {
  const { right, top, out } = axesOf(look);
  return sum(sum([-out[0], -out[1], -out[2]], right, (2 * x - 1) * HALF * aspect), top, (1 - 2 * y) * HALF);
}

/** The point of the floor at this place of the picture. Undefined where the floor is far or does not show. */
export function floorAt(look: Look, at: readonly [number, number], aspect: number): Three | undefined {
  const [eye, ray] = [eyeOf(look), rayOf(look, at, aspect)];
  const depth = -eye[1] / ray[1];
  return depth > 0 && depth < 3 * look.distance ? sum(eye, ray, depth) : undefined;
}

/** What carries a fixture, and the point on it in mm. */
export interface Spot {
  on: Surface;
  at: [number, number, number];
}
/**
 * The truss, the wall or the floor at this place of the picture, and the point there. A truss is at the place when it is at most `near` away, in parts of the height of the picture.
 * A wall shows only from the inside. Undefined beside the room.
 */
export function surfaceAt(look: Look, [x, y]: readonly [number, number], aspect: number, { size, trusses }: Pick<RoomPicture, "size" | "trusses">, near: number): Spot | undefined {
  const { least: [left, , back], most: [right, high, front] } = roomExtent(size);
  const inMm = (at: Three): Spot["at"] => [Math.round(at[0] * 100) * 10, Math.round(at[1] * 100) * 10, Math.round(at[2] * 100) * 10];
  for (const { truss, height, z } of trusses) {
    const ends = [left, right].map((end): Three => [end, height / 1000, z / 1000]);
    const [one, other] = ends.map((end) => seenAt(look, end, aspect));
    if (!one || !other) continue;
    const [across, down] = [(other[0] - one[0]) * aspect, other[1] - one[1]];
    const part = Math.max(0, Math.min(1, ((x - one[0]) * aspect * across + (y - one[1]) * down) / (across * across + down * down || 1)));
    if (Math.hypot((one[0] - x) * aspect + across * part, one[1] - y + down * part) > near) continue;
    // The nearer end of the truss shows larger.
    const [depth, far] = ends.map((end) => depthOf(look, end)) as [number, number];
    const along = part / far / ((1 - part) / depth + part / far);
    return { on: { Truss: truss }, at: [Math.round((left + (right - left) * along) * 100) * 10, height, z] };
  }
  const [eye, ray] = [eyeOf(look), rayOf(look, [x, y], aspect)];
  const sides = [["Floor", 1, 0, 1], ["Back", 2, back, 1], ["Left", 0, left, 1], ["Right", 0, right, -1]] as const;
  const inside = (at: Three) => at[0] > left - 0.01 && at[0] < right + 0.01 && at[1] > -0.01 && at[1] < high + 0.01 && at[2] > back - 0.01 && at[2] < front + 0.01;
  const found = sides.flatMap(([on, axis, to, normal]) => {
    const depth = (to - eye[axis]) / ray[axis];
    const at = sum(eye, ray, depth);
    return ray[axis] * normal < 0 && depth > 0 && inside(at) ? [{ on, at: inMm(at), depth }] : [];
  });
  const first = found.sort((one, other) => one.depth - other.depth)[0];
  return first && { on: first.on, at: first.at };
}

/** The point at this place of the picture that is as far away as the target. */
export const airAt = (look: Look, at: readonly [number, number], aspect: number): Three => sum(eyeOf(look), rayOf(look, at, aspect), look.distance);

// ---- the gestures. `dx` and `dy` are in px, and `at` is the point of the room under the pointer.

/** The room turns around `at`, which keeps its place in the picture. The eye does not go under the level. */
export function orbited(look: Look, at: Three, dx: number, dy: number): Look {
  const angles = { around: look.around - dx * TURN, up: Math.min(Math.PI / 2, Math.max(Math.min(0, look.up), look.up + dy * TURN)) };
  const [from, to] = [axesOf(look), axesOf(angles)];
  const away = sum(at, eyeOf(look), -1);
  const seen = (["right", "top", "out"] as const).reduce<Three>((all, axis) => sum(all, to[axis], dot(away, from[axis])), [0, 0, 0]);
  const eye = sum(at, seen, -1);
  return { ...look, ...angles, target: sum(eye, to.out, -look.distance) };
}

/** The picture goes with the pointer, so `at` stays under it. */
export function panned(look: Look, at: Three, dx: number, dy: number, height: number): Look {
  const { right, top } = axesOf(look);
  const pixel = pixelAt(Math.max(NEAREST, depthOf(look, at)), height);
  return { ...look, target: sum(sum(look.target, right, -dx * pixel), top, dy * pixel) };
}

/** The eye stays at its place and looks to another side. */
export function lookedAround(look: Look, dx: number, dy: number, height: number): Look {
  const turn = radians(ANGLE) / height;
  const angles = { around: look.around + dx * turn, up: Math.min(Math.PI / 2, Math.max(-Math.PI / 2, look.up - dy * turn)) };
  return { ...look, ...angles, target: sum(eyeOf(look), axesOf(angles).out, -look.distance) };
}

/** The eye goes to `at`, which keeps its place in the picture: at `scale` 2 it is 2 times as large. */
export function nearer(look: Look, at: Three, scale: number): Look {
  const distance = Math.min(FARTHEST, Math.max(NEAREST, look.distance / scale));
  return { ...look, distance, target: sum(at, sum(look.target, at, -1), distance / look.distance) };
}

/**
 * How far a drag moves a thing whose point `at` was under the pointer, when the pointer is at `to`: over the floor at its height, along `axis`, or with "upright" to the sides, up and down.
 * From a side the floor shows as a line, so there the thing only goes to the sides of the picture. Undefined where the pointer shows no such place.
 */
export function movedTo(look: Look, at: Three, to: readonly [number, number], aspect: number, axis: Three | "upright" | undefined): Three | undefined {
  const { out } = axesOf(look);
  const steep = Math.abs(out[1]) > Math.sin(radians(10));
  const plane: Three = axis && axis !== "upright" ? sum(out, axis, -dot(out, axis)) : steep && !axis ? [0, 1, 0] : [out[0], 0, out[2]];
  const [eye, ray] = [eyeOf(look), rayOf(look, to, aspect)];
  const depth = dot(sum(at, eye, -1), plane) / dot(ray, plane);
  // The eye looks along the axis, or the pointer is over the horizon.
  if (dot(plane, plane) < 0.01 || !(depth > 0) || depth > 3 * FARTHEST) return undefined;
  const by = sum(sum(eye, ray, depth), at, -1);
  if (axis === "upright") return by;
  return axis ? sum([0, 0, 0], axis, dot(by, axis)) : [by[0], 0, by[2]];
}
