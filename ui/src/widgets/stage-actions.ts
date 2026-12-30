// The actions of the layout Stage. Each one works on the selected fixtures.
import type { Fabric } from "../fabric/store";
import type { ActionRow } from "../fabric/tables";
import { createStage, type Stage } from "../fabric/today-stage";
import { isPanel, sameSurface } from "../stage-text";
import { STAGE_RECORD } from "./cues-actions";

const chosen = ({ selected }: Fabric) => selected("Fixture").map(({ id }) => id);
const stageOf = ({ part }: Fabric) => part(createStage);
const placed = (desk: Fabric) => chosen(desk).filter(stageOf(desk).isPlaced);
const waiting = (desk: Fabric) => chosen(desk).filter((id) => !stageOf(desk).isPlaced(id));

/** Why these fixtures get no equal distances. */
export const spacingOff = (ids: readonly number[], { isPlaced, placeOf }: Stage) => {
  const [first, ...others] = ids.filter(isPlaced).map((id) => placeOf(id)!);
  const like = first?.on && others.every(({ on, sort }) => sameSurface(on, first.on) && isPanel(sort) === isPanel(first.sort));
  return like && others.length >= (isPanel(first.sort) ? 1 : 2) ? undefined : "Select 3 or more fixtures, or 2 panels, on 1 truss, wall or floor";
};

export const STAGE_ACTIONS: readonly ActionRow[] = [
  STAGE_RECORD,
  { line: "stage", name: "Place", key: "P", on: "Fixture", does: "hold", hint: "Press a point in the room" },
  { line: "stage", name: "Add to the stage", key: "⏎", on: "own", wide: 1.35, does: (desk) => void stageOf(desk).add(waiting(desk)).then(desk.say), off: (desk) => (waiting(desk).length > 0 ? undefined : chosen(desk).length > 0 ? "The fixtures are already on the stage" : "Select a fixture with no place") },
  { line: "stage", name: "Space evenly", key: "E", on: "own", wide: 1.1, does: (desk) => void stageOf(desk).spaceEvenly(placed(desk)).then(desk.say), off: (desk) => spacingOff(chosen(desk), stageOf(desk)) },
  { line: "stage", name: "Remove from the stage", key: "⌫", on: "own", wide: 1.2, does: (desk) => void stageOf(desk).remove(placed(desk)).then(desk.say), off: (desk) => (placed(desk).length > 0 ? undefined : "Select a fixture that has a place"), last: true },
];
