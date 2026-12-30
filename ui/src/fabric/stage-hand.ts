// The room of the layout Stage as a place where the operator puts fixtures.
import type { Spot } from "../stage-camera";
import type { Place } from "./hand";
import type { Stage } from "./today-stage";
import { refsOf } from "./things";

/** A spot of the room as a text, so that 2 equal spots are the same. */
export const textOfSpot = (spot: Spot) => JSON.stringify(spot);
export const spotOfText = (text: string) => JSON.parse(text) as Spot;
const MIDDLE = textOfSpot({ on: "Floor", at: [0, 0, 0] });

/** The room of `stage` as a place. A press or a drop there puts the fixtures on the truss, the wall or the floor under the pointer. */
export const placeIn = (stage: Stage): Place<string> => ({
  name: "stage",
  takes: "Fixture",
  room: (_items, spot = MIDDLE) => Promise.resolve({ at: spot }),
  edits: () => [],
  put: async (items, at) => ({ why: await stage.put((refsOf(items) ?? []).map(({ id }) => id), spotOfText(at)) }),
});
