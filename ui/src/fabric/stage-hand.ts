// The room of the layout Stage as a place where the operator puts fixtures.
import type { Place } from "./hand";
import type { Stage } from "./today-stage";
import { refsOf } from "./things";

/** A point of the room in mm as a text, so that 2 equal spots are the same. */
export const spotOfPoint = (point: readonly [number, number, number]) => point.map((m) => Math.round(m * 100) * 10).join();
export const pointOfSpot = (spot: string) => spot.split(",").map(Number) as [number, number, number];

/** The room of `stage` as a place. A press or a drop there puts the fixtures at the point under the pointer. */
export const placeIn = (stage: Stage): Place<string> => ({
  name: "stage",
  takes: "Fixture",
  first: "0,0,0",
  room: (_items, spot) => Promise.resolve({ at: spot }),
  edits: () => [],
  put: async (items, at) => ({ why: await stage.put((refsOf(items) ?? []).map(({ id }) => id), pointOfSpot(at)) }),
});
