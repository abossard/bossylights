// The lengths and the angles of the room as the operator reads and types them, and what the hand in the 3D picture asks for (VISUALIZER-ROOM).
// The engine has each length in whole mm and each angle in tenths of a degree. It gives each place: the only sum here is the preview, the place of the picture with the shift or the turn of the hand.
import { LIMITS, type PlaceAct, type RoomEdit, type RoomPicture, type Surface } from "./engine-api";
import { readNumber } from "./kit/number";

/** The mm of 1 of each unit that the operator can type. */
const UNITS = { mm: 1, cm: 10, m: 1000 } as const;

/** A length in m, for example `1.50 m`. It has 3 decimals when it is no whole cm. */
export const lengthText = (mm: number): string => `${(mm / UNITS.m).toFixed(mm % UNITS.cm === 0 ? 2 : 3)} m`;

/** The number and the unit of a text such as `1.5 m`. A text with no unit has the unit `none`. Undefined for another text. */
function numberIn(text: string, none: keyof typeof UNITS): { number: number; unit: keyof typeof UNITS } | undefined {
  const [, number, unit = none] = /^([+-]?(?:\d+[.,]?\d*|[.,]\d+))\s*(mm|cm|m)?$/i.exec(text.trim()) ?? [];
  return number === undefined ? undefined : { number: readNumber(number)!, unit: unit.toLowerCase() as keyof typeof UNITS };
}

/** The whole mm of a text such as `1.5`, `1.5 m`, `150 cm` or `-250mm`. No unit means m. Undefined for another text. */
export function lengthIn(text: string): number | undefined {
  const typed = numberIn(text, "m");
  // A sum with 0 gives 0 and not -0.
  return typed && Math.round(typed.number * UNITS[typed.unit]) + 0;
}

/** Says why a text is no length from `least` to `most`, or undefined when it is one. */
export const lengthBetween = (least: number, most: number) => (text: string): string | undefined => {
  const mm = lengthIn(text);
  return mm === undefined || mm < least || mm > most ? `Type a length from ${least / UNITS.m} m to ${most / UNITS.m} m` : undefined;
};
/** The coordinate of a place, the height of the room, and the width, the height or the depth of a wall or booth. */
export const coordinateFault = lengthBetween(...LIMITS.coordinate);
export const roomHeightFault = lengthBetween(...LIMITS.room_side);
export const thingLengthFault = lengthBetween(...LIMITS.thing_size);
/** The length or the width of a strip or a panel, and the way from one row to the next. */
export const stripLengthFault = lengthBetween(...LIMITS.strip_length);
export const hazeText = (percent: number): string => `${percent}%`;

/** The percent of a text such as `60` or `60 %`. Undefined for another text. */
export function hazeIn(text: string): number | undefined {
  const [, number] = /^(\d+)\s*%?$/.exec(text.trim()) ?? [];
  return number === undefined ? undefined : Number(number);
}

/** Why `text` is no haze, or undefined when it is one. */
export function hazeFault(text: string): string | undefined {
  const [least, most] = LIMITS.haze;
  const haze = hazeIn(text);
  return haze === undefined || haze < least || haze > most ? `Type a whole number from ${least} to ${most}` : undefined;
}

/** An angle in degrees, for example `-12.5°`. */
export const angleText = (tenths: number): string => `${tenths / 10}°`;

/** The tenths of a degree of a text such as `30`, `-12.5` or `15 °`. Undefined for another text. */
export function angleIn(text: string): number | undefined {
  const [, number] = /^([+-]?(?:\d+[.,]?\d*|[.,]\d+))\s*°?$/.exec(text.trim()) ?? [];
  return number === undefined ? undefined : Math.round(readNumber(number)! * 10) + 0;
}

/** Why `text` is no angle, or undefined when it is one. */
export function angleFault(text: string): string | undefined {
  const [least, most] = LIMITS.angle;
  const angle = angleIn(text);
  return angle === undefined || angle < least || angle > most ? `Type an angle from ${angleText(least)} to ${angleText(most)}` : undefined;
}

// ---- what the hand asks for

type Axis = Extract<PlaceAct, { To: unknown }>["To"]["axis"];

/** The place of a fixture, in the units of the engine. */
export type Placed = Pick<RoomPicture["places"][number], "at" | "turn">;

export const AXES: readonly Axis[] = ["X", "Y", "Z"];

const along = (axis: Axis, value: number): [number, number, number] => [axis === "X" ? value : 0, axis === "Y" ? value : 0, axis === "Z" ? value : 0];
const sum = (one: Placed["at"], other: Placed["at"]): Placed["at"] => [one[0] + other[0], one[1] + other[1], one[2] + other[2]];
const set = (values: Placed["at"], axis: Axis, value: number): Placed["at"] => [axis === "X" ? value : values[0], axis === "Y" ? value : values[1], axis === "Z" ? value : values[2]];

/** `place` after a shift or a turn of the hand. Undefined for another act: only the engine knows its result. */
export function shifted({ at, turn }: Placed, act: PlaceAct): Placed | undefined {
  if (typeof act === "string") return undefined;
  if ("To" in act) return { at: set(at, act.To.axis, act.To.mm), turn };
  if ("By" in act) return { at: sum(at, act.By.by), turn };
  if ("AngleTo" in act) return { at, turn: set(turn, act.AngleTo.axis, act.AngleTo.angle) };
  if ("AngleBy" in act) return { at, turn: sum(turn, along(act.AngleBy.axis, act.AngleBy.angle)) };
  return undefined;
}

/** A drag moves in whole cm, and it turns by 1 degree for each 2 px. */
const CM = 10;
const DEGREE = 10;
const inCm = (m: number) => Math.round((m * UNITS.m) / CM) * CM + 0;

/** The act of a drag that moved the fixtures by `by`, in m. */
export const draggedBy = ([x, y, z]: readonly [number, number, number]): PlaceAct => {
  return { By: { by: [inCm(x), inCm(y), inCm(z)] } };
};

/** The act of a drag of `dx` px that turns the fixtures. With no axis they turn around the upright one. */
export const draggedTurn = (axis: Axis | undefined, dx: number): PlaceAct => ({ AngleBy: { axis: axis ?? "Y", angle: Math.round(dx / 2) * DEGREE + 0 } });

// ---- the room, its walls and its booths

type Sides = RoomPicture["size"]["sides"];

/** The sides in the order of the engine. */
export const ROOM_SIDES = ["Left", "Right", "Back", "Front"] as const satisfies ReadonlyArray<Extract<RoomEdit, { Side: unknown }>["Side"]["side"]>;
type Side = (typeof ROOM_SIDES)[number];

/** The edit of a drag from `room` that moved `part` by `by`, in m: a wall or a booth over the floor, the left and the right side along X, the other sides along Z, and a truss up and down when the drag is `upright`, else along Z. */
export function draggedPart(part: { readonly thing: number } | { readonly truss: number } | { readonly side: Side }, room: RoomPicture, [x, y, z]: readonly [number, number, number], upright = false): RoomEdit | undefined {
  if ("truss" in part) {
    const { truss } = part;
    const now = room.trusses.find((each) => each.truss === truss);
    const { sides: [, , back, front], height } = room.size;
    const inside = (mm: number, least: number, most: number) => Math.max(least, Math.min(most, mm));
    return now && { PutTruss: { truss, to: upright ? { Height: inside(now.height + inCm(y), LIMITS.truss_least, height) } : { Z: inside(now.z + inCm(z), back, front) } } };
  }
  if ("side" in part) {
    const at = ROOM_SIDES.indexOf(part.side);
    return { Side: { side: part.side, to: room.size.sides[at]! + inCm(at < 2 ? x : z) } };
  }
  const thing = room.things.find((each) => each.thing === part.thing);
  return thing && { Put: { thing: thing.thing, to: { At: [thing.at[0] + inCm(x), thing.at[1] + inCm(z)] } } };
}

/** `room` after a drag of a side, a truss, a wall or a booth. Each other edit shows when the engine has it. */
export function edited(room: RoomPicture, edit: RoomEdit): RoomPicture {
  if (typeof edit === "string") return room;
  if ("Side" in edit) return { ...room, size: { ...room.size, sides: room.size.sides.map((at, side) => (ROOM_SIDES[side] === edit.Side.side ? edit.Side.to : at)) as Sides } };
  if ("PutTruss" in edit) {
    const { truss, to } = edit.PutTruss;
    const was = room.trusses.find((each) => each.truss === truss);
    if (!was) return room;
    const now = "Height" in to ? { ...was, height: to.Height } : { ...was, z: to.Z };
    const hangs = ({ at, own }: RoomPicture["places"][number]) => own && at[1] === was.height && at[2] === was.z;
    return { ...room, trusses: room.trusses.map((each) => (each === was ? now : each)), places: room.places.map((each) => (hangs(each) ? { ...each, at: [each.at[0], now.height, now.z] } : each)) };
  }
  if (!("Put" in edit && "At" in edit.Put.to)) return room;
  const { thing, to: { At: at } } = edit.Put;
  return { ...room, things: room.things.map((each) => (each.thing === thing ? { ...each, at } : each)) };
}

/** The places for fixtures in the room, with their names: each truss, the floor and the walls. */
export const surfacesOf = ({ trusses }: Pick<RoomPicture, "trusses">): ReadonlyArray<readonly [Surface, string]> => [
  ...trusses.map(({ truss }) => [{ Truss: truss }, `Truss ${truss}`] as const),
  ["Floor", "Floor"], ["Back", "Back wall"], ["Left", "Left wall"], ["Right", "Right wall"],
];
/** A panel or a long strip: it has a width. */
export const isPanel = (sort: RoomPicture["places"][number]["sort"]): boolean => sort === "Panel" || sort === "Strip";
export const sameSurface = (one: Surface | null | undefined, other: Surface | null | undefined): boolean => JSON.stringify(one) === JSON.stringify(other);
