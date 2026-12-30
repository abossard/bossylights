// Which names a picture shows, and where they do not cover each other. Only calculations.

/** A name with its middle at `x` and `y`, and its width, in px. A thing that is higher than a line has its height. */
/** `stays`: the name stands at the side of its thing, so another line would put it beside another thing. */
export interface NameAt { x: number; y: number; wide: number; high?: number; stays?: boolean }

/** The width of a name with 1 letter of room, in px. */
export const wideOf = (text: string, letter: number) => (text.length + 1) * letter;
/** There are too many names for a picture that is `across` px wide. */
export const isFull = (names: readonly string[], letter: number, across: number) => names.reduce((sum, name) => sum + wideOf(name, letter), 0) > across * 1.2;
/** What a picture writes at a fixture. With too many names, only the fixture under the pointer has its name, and each selected one its number, so the light stays free. */
export const textOf = ({ name, number }: { name: string; number: number }, { full, isOver, chosen }: { full: boolean; isOver: boolean; chosen: boolean }) => (isOver || !full ? name : chosen ? String(number) : "");
/** The names get their places in this order: under the pointer, then selected. */
export const rankOf = ({ isOver, chosen }: { isOver: boolean; chosen: boolean }) => (isOver ? 0 : chosen ? 1 : 2);

/** How many lines a name can go away from its place, when the caller does not say it. */
const MOST = 6;

/** Each name at its place, or on the nearest free line below or above it, in a picture that is `room` px high. A name that finds no free line does not show. No name covers one of `taken`. */
export function apart<T extends NameAt>(names: readonly T[], line: number, room: number, most = MOST, taken: readonly NameAt[] = []): T[] {
  const placed: T[] = [];
  for (const name of names) {
    const near = [...taken, ...placed].filter((other) => Math.abs(other.x - name.x) < (other.wide + name.wide) / 2);
    const steps = name.stays ? [0] : Array.from({ length: 2 * most + 1 }, (_, at) => (at % 2 === 1 ? (at + 1) / 2 : -at / 2) * line);
    const isFree = (y: number) => y >= line / 2 && y <= room - line / 2 && near.every((other) => Math.abs(other.y - y) >= (line + (other.high ?? line)) / 2);
    const step = steps.find((by) => isFree(name.y + by)) ?? (near.length === 0 ? 0 : undefined);
    if (step !== undefined) placed.push({ ...name, y: name.y + step });
  }
  return placed;
}
