// The actions of the layout Stage. Each one works on the selected fixtures.
import type { Fabric } from "../fabric/store";
import type { ActionRow } from "../fabric/tables";
import type { Stage } from "../fabric/today-stage";

const chosen = ({ selected }: Fabric) => selected("Fixture").map(({ id }) => id);
const placed = (desk: Fabric) => chosen(desk).filter(desk.stage.isPlaced);
const waiting = (desk: Fabric) => chosen(desk).filter((id) => !desk.stage.isPlaced(id));

/** Why these fixtures get no equal distances. */
export const spacingOff = (ids: readonly number[], { isPlaced }: Stage) => (ids.filter(isPlaced).length < 3 ? "Select 3 or more fixtures that are on the stage" : undefined);

export const STAGE_ACTIONS: readonly ActionRow[] = [
  { line: "stage", name: "Place", key: "P", on: "Fixture", does: "hold", hint: "Press a point in the room" },
  { line: "stage", name: "Add to the stage", key: "⏎", on: "own", wide: 1.35, does: (desk) => void desk.stage.add(waiting(desk)).then(desk.say), off: (desk) => (waiting(desk).length > 0 ? undefined : chosen(desk).length > 0 ? "The fixtures are already on the stage" : "Select a fixture with no place") },
  { line: "stage", name: "Space evenly", key: "E", on: "own", wide: 1.1, does: (desk) => void desk.stage.spaceEvenly(placed(desk)).then(desk.say), off: (desk) => spacingOff(chosen(desk), desk.stage) },
  { line: "stage", name: "Remove from the stage", key: "⌫", on: "own", wide: 1.2, does: (desk) => void desk.stage.remove(placed(desk)).then(desk.say), off: (desk) => (placed(desk).length > 0 ? undefined : "Select a fixture that has a place"), last: true },
];
