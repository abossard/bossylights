// Each LED strip and pixel panel in the 3D picture of the Visualizer, from the form that the engine gives: its boxes, the lit side of each row, and the colour of each segment (STRIPS).
import type { RoomPicture, StageLight } from "./engine-api";

/** The form of a strip or a panel. */
type StripForm = RoomPicture["shapes"][number];

/** The width, the height and the depth of a box, or a point, in m. */
type Three = readonly [number, number, number];

/** How deep the box behind the segments is, in m. */
const DEEP_M = 0.05;
/** A segment with no head, as red, green and blue: no light has to show there. */
const NO_HEAD = [96, 96, 96] as const;

/** The height of all rows, in mm. */
const highOf = ({ width, rows, row_step }: StripForm) => (rows - 1) * row_step + width;

/** The box around all rows. */
const sizeOf = (form: StripForm): Three => [form.length / 1000, highOf(form) / 1000, DEEP_M];

/** The boxes behind the segments, and how far each one is from the middle of the strip: one box for each row, or one for all rows that touch. */
function boxesOf(form: StripForm): Array<{ offset: Three; size: Three }> {
  const [long, high, deep] = sizeOf(form);
  if (form.row_step === form.width) return [{ offset: [0, 0, 0], size: [long, high, deep] }];
  const width = form.width / 1000;
  return Array.from({ length: form.rows }, (_, row) => ({ offset: [0, (high - width) / 2 - (row * form.row_step) / 1000, 0], size: [long, width, deep] }));
}

/** The form, the size and the boxes of each strip and panel, by the number of its fixture. */
export const surfacesOf = (shapes: readonly StripForm[]) => new Map(shapes.map((form) => [form.fixture, { form, size: sizeOf(form), boxes: boxesOf(form) }]));

/** The lit side of each row, from the top, in a square from -0.5 to 0.5: 4 corners for each row, their places in the picture of the segments, and the middle of their row. */
export function sidesOf(form: StripForm): { corners: number[]; places: number[]; middles: number[]; triangles: number[] } {
  const high = highOf(form);
  const rows = Array.from({ length: form.rows }, (_, row) => {
    const top = 0.5 - (row * form.row_step) / high;
    return { row, top, bottom: top - form.width / high };
  });
  return {
    corners: rows.flatMap(({ top, bottom }) => [-0.5, top, 0, 0.5, top, 0, -0.5, bottom, 0, 0.5, bottom, 0]),
    places: rows.flatMap(({ row }) => [0, row, 1, row, 0, row + 1, 1, row + 1].map((part, at) => (at % 2 === 0 ? part : part / form.rows))),
    middles: rows.flatMap(({ top, bottom }) => Array<number>(4).fill((top + bottom) / 2)),
    triangles: rows.flatMap(({ row }) => [0, 2, 1, 2, 3, 1].map((corner) => 4 * row + corner)),
  };
}

/** Whether the lit sides of 2 forms are the same. The order of the heads changes only the colours. */
export const sameSides = (one: StripForm, other: StripForm): boolean => (["segments", "rows", "width", "row_step"] as const).every((part) => one[part] === other[part]);

/** Writes the colour of each segment into `texels`, row by row from the top left, 4 bytes for each. A head for which `shows` says no is dark now. */
export function paintSegments(texels: Uint8Array, { order }: StripForm, { rgb }: StageLight, shows: (head: number) => boolean): void {
  for (let segment = 0; segment < texels.length / 4; segment++) {
    const head = order ? order[segment] : segment;
    const lit = head !== null && head !== undefined && shows(head);
    for (const part of [0, 1, 2] as const) texels[4 * segment + part] = head === null ? NO_HEAD[part] : lit ? (rgb[3 * head + part] ?? 0) : 0;
    texels[4 * segment + 3] = 255;
  }
}
