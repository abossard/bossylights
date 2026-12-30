// The lengths and the angles of the room as the operator reads and types them, and what the hand in the 3D picture asks for (VISUALIZER-ROOM).
// The engine has each length in whole mm and each angle in tenths of a degree. It gives each place: the only sum here is the preview, the place of the picture with the shift or the turn of the hand.
import { LIMITS, type PlaceAct, type RoomEdit, type RoomPicture, type Surface } from "./engine-api";

/** The mm of 1 of each unit that the operator can type. */
const UNITS = { mm: 1, cm: 10, m: 1000 } as const;

/** A length in m, for example `1.50 m`. It has 3 decimals when it is no whole cm. */
export const lengthText = (mm: number): string => `${(mm / UNITS.m).toFixed(mm % UNITS.cm === 0 ? 2 : 3)} m`;

/** The number and the unit of a text such as `1.5 m`. A text with no unit has the unit `none`. Undefined for another text. */
function numberIn(text: string, none: keyof typeof UNITS): { number: number; unit: keyof typeof UNITS } | undefined {
  const [, number, unit = none] = /^([+-]?(?:\d+[.,]?\d*|[.,]\d+))\s*(mm|cm|m)?$/i.exec(text.trim()) ?? [];
  return number === undefined ? undefined : { number: Number(number.replace(",", ".")), unit: unit.toLowerCase() as keyof typeof UNITS };
}

/** The whole mm of a text such as `1.5`, `1.5 m`, `150 cm` or `-250mm`. No unit means m. Undefined for another text. */
export function lengthIn(text: string): number | undefined {
  const typed = numberIn(text, "m");
  // A sum with 0 gives 0 and not -0.
  return typed && Math.round(typed.number * UNITS[typed.unit]) + 0;
}

/** Why `text` is no length, or undefined when it is one. */
export const lengthFault = (text: string): string | undefined => (lengthIn(text) === undefined ? "Type a length, for example 1.5 m, 150 cm or 1500 mm" : undefined);

/** Says why a text is no length from `least` to `most`, or undefined when it is one. */
export const lengthBetween = (least: number, most: number) => (text: string): string | undefined => {
  const mm = lengthIn(text);
  if (mm === undefined) return lengthFault(text);
  return mm < least || mm > most ? `Type a length from ${least / UNITS.m} m to ${most / UNITS.m} m` : undefined;
};
/** The coordinate of a place, the height of the room, and the width, the height or the depth of a wall or booth. */
export const coordinateFault = lengthBetween(...LIMITS.coordinate);
export const roomHeightFault = lengthBetween(...LIMITS.room_side);
export const thingLengthFault = lengthBetween(...LIMITS.thing_size);
/** The length or the width of a strip or a panel, and the way from one row to the next. */
export const stripLengthFault = lengthBetween(...LIMITS.strip_length);
export const rowSpacingFault = lengthBetween(...LIMITS.strip_row_spacing);

/** The length of a segment, which the engine has in micrometres, for example `62.5 mm`. */
export const segmentLengthText = (um: number): string => `${um / 1000} mm`;

/** The whole micrometres of a text such as `62.5`, `62.5 mm` or `5 cm`. No unit means mm, as the field shows it. Undefined for another text. */
export function segmentLengthIn(text: string): number | undefined {
  const typed = numberIn(text, "mm");
  return typed && Math.round(typed.number * UNITS[typed.unit] * 1000) + 0;
}

/** Why `text` is no length of a segment, or undefined when it is one. One segment can be as long as the longest strip. */
export function segmentLengthFault(text: string): string | undefined {
  const [um, most] = [segmentLengthIn(text), LIMITS.strip_length[1]];
  if (um === undefined) return "Type a length, for example 62.5 mm";
  return um < 1 || um > most * 1000 ? `Type a length over 0 mm, to ${most} mm` : undefined;
}

/** Why `text` is no number of segments or of rows, or undefined when it is one. The engine refuses too many segments of all rows. */
export function segmentsFault(text: string): string | undefined {
  const [least, most] = LIMITS.strip_segments;
  const count = /^\d+$/.test(text.trim()) ? Number(text) : 0;
  return count < least || count > most ? `Type a whole number from ${least} to ${most}` : undefined;
}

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

/** Why `text` is no distance between the cells of a grid, or undefined when it is one. */
export const distanceFault = (text: string): string | undefined => coordinateFault(text) ?? ((lengthIn(text) ?? 0) > 0 ? undefined : "Type a length over 0 m");

/** An angle in degrees, for example `-12.5°`. */
export const angleText = (tenths: number): string => `${tenths / 10}°`;

/** The tenths of a degree of a text such as `30`, `-12.5` or `15 °`. Undefined for another text. */
export function angleIn(text: string): number | undefined {
  const [, number] = /^([+-]?(?:\d+[.,]?\d*|[.,]\d+))\s*°?$/.exec(text.trim()) ?? [];
  return number === undefined ? undefined : Math.round(Number(number.replace(",", ".")) * 10) + 0;
}

/** Why `text` is no angle, or undefined when it is one. */
export function angleFault(text: string): string | undefined {
  const [least, most] = LIMITS.angle;
  const angle = angleIn(text);
  if (angle === undefined) return "Type an angle, for example 30 or -12.5";
  return angle < least || angle > most ? `Type an angle from ${angleText(least)} to ${angleText(most)}` : undefined;
}

/** Why `text` is no number of columns, or undefined when it is one. */
export const columnsFault = (text: string): string | undefined => (/^0*[1-9]\d{0,2}$/.test(text.trim()) ? undefined : "Type a number from 1 to 999");

// ---- what the hand asks for

type Axis = Extract<PlaceAct, { To: unknown }>["To"]["axis"];

/** What the desk asks for after M or R: the axis when the operator pressed one, and the text of the value. */
interface Asked {
  readonly act: "place" | "angle";
  readonly axis: Axis | undefined;
  readonly text: string;
}

/** The place of a fixture, in the units of the engine. */
export type Placed = Pick<RoomPicture["places"][number], "at" | "turn">;

export const AXES: readonly Axis[] = ["X", "Y", "Z"];

/** The name of each act that asks for an axis and a value. */
export const ASKS = { place: "Shift place", angle: "Shift angle" } as const satisfies Record<Asked["act"], string>;

/** What the desk asks for, as the operator typed it: for example `Shift place X -25cm`. */
export const askedText = ({ act, axis, text }: Asked): string => (axis === undefined ? `${ASKS[act]}: press X, Y or Z, then type a value` : `${ASKS[act]} ${axis} ${text}`.trimEnd());

/** Why Enter cannot take `asked`, or undefined when it can. */
export function askedFault({ act, axis, text }: Asked): string | undefined {
  if (axis === undefined) return "Press X, Y or Z first";
  if (act === "angle") return angleFault(text.replace(/^=/, ""));
  return text.startsWith("=") ? coordinateFault(text.slice(1)) : lengthFault(text);
}

/** The act of `asked`: to a value after `=`, else by it. Undefined while the text is not right. */
export function askedAct(asked: Asked): PlaceAct | undefined {
  const { act, axis, text } = asked;
  if (axis === undefined || askedFault(asked) !== undefined) return undefined;
  const to = text.startsWith("=");
  const value = (act === "angle" ? angleIn : lengthIn)(text.replace(/^=/, "")) ?? 0;
  if (act === "angle") return to ? { AngleTo: { axis, angle: value } } : { AngleBy: { axis, angle: value } };
  return to ? { To: { axis, mm: value } } : { By: { by: along(axis, value) } };
}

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

/** What Measure says: which point it waits for, or the distance between the 2 points in m. */
export function measureText([from, to]: ReadonlyArray<readonly [number, number, number]>): string {
  if (from === undefined) return "Measure: click the first point";
  if (to === undefined) return "Measure: click the second point";
  return `Distance: ${Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]).toFixed(2)} m`;
}
