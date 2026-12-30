// Names in a picture that do not cover each other. Only calculations.

/** A name with its middle at `x` and `y`, and its width, in px. */
export interface NameAt { x: number; y: number; wide: number }

/** How many lines a name can go away from its place, when the caller does not say it. */
const MOST = 6;

/** Each name at its place, or on the nearest free line below or above it, in a picture that is `room` px high. A name that finds no free line does not show. No name covers one of `taken`. */
export function apart<T extends NameAt>(names: readonly T[], line: number, room: number, most = MOST, taken: readonly NameAt[] = []): T[] {
  const placed: T[] = [];
  for (const name of names) {
    const near = [...taken, ...placed].filter((other) => Math.abs(other.x - name.x) < (other.wide + name.wide) / 2);
    const steps = Array.from({ length: 2 * most + 1 }, (_, at) => (at % 2 === 1 ? (at + 1) / 2 : -at / 2) * line);
    const isFree = (y: number) => y >= line / 2 && y <= room - line / 2 && near.every((other) => Math.abs(other.y - y) >= line);
    const step = steps.find((by) => isFree(name.y + by)) ?? (near.length === 0 ? 0 : undefined);
    if (step !== undefined) placed.push({ ...name, y: name.y + step });
  }
  return placed;
}
