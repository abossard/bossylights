// The actions of the layout Stage. Each one works on the selected fixtures.
import type { Fabric } from "../fabric/store";
import type { ActionRow } from "../fabric/tables";
import { createStage, type Stage } from "../fabric/today-stage";
import { isPanel, sameSurface } from "../stage-text";
import { STAGE_RECORD } from "./cues-actions";
import { STAGE_HIGHLIGHT } from "./programmer-actions";

const chosen = ({ selected }: Fabric) => selected("Fixture").map(({ id }) => id);
const stageOf = ({ part }: Fabric) => part(createStage);
const placed = (desk: Fabric) => chosen(desk).filter(stageOf(desk).isPlaced);
const heads = (desk: Fabric) => stageOf(desk).headsOf(chosen(desk));
const waiting = (desk: Fabric) => chosen(desk).filter((id) => !stageOf(desk).isPlaced(id));

/** Why these fixtures get no equal distances. */
export const spacingOff = (ids: readonly number[], { isPlaced, placeOf }: Stage) => {
  const [first, ...others] = ids.filter(isPlaced).map((id) => placeOf(id)!);
  const like = first?.on && others.every(({ on, sort }) => sameSurface(on, first.on) && isPanel(sort) === isPanel(first.sort));
  return like && others.length >= (isPanel(first.sort) ? 1 : 2) ? undefined : "Select 3 or more fixtures, or 2 panels, on 1 truss, wall or floor";
};

export const STAGE_ACTIONS: readonly ActionRow[] = [
  STAGE_RECORD,
  { line: "stage", name: "Point", key: "A", on: "own", sub: () => "all to 1 point", isOn: (desk) => stageOf(desk).how() === "Point", off: () => undefined, does: (desk) => { stageOf(desk).setHow("Point"); } },
  { line: "stage", name: "Fan", key: "F", on: "own", sub: () => "along a line", isOn: (desk) => stageOf(desk).how() === "Fan", off: () => undefined, does: (desk) => { stageOf(desk).setHow("Fan"); } },
  { line: "stage", name: "Home", key: "O", on: "own", wide: 0.8, does: (desk) => void stageOf(desk).home(heads(desk)).then(desk.say), off: (desk) => (heads(desk).length > 0 ? undefined : "Select moving heads that are on the stage") },
  STAGE_HIGHLIGHT,
  { line: "stage", name: "Place", key: "P", on: "Fixture", does: "hold", hint: "Press a point in the room" },
  { line: "stage", name: "Add to the stage", key: "⏎", on: "own", wide: 1.35, does: (desk) => void stageOf(desk).add(waiting(desk)).then(desk.say), off: (desk) => (waiting(desk).length > 0 ? undefined : chosen(desk).length > 0 ? "The fixtures are already on the stage" : "Select a fixture with no place") },
  { line: "stage", name: "Space evenly", key: "E", on: "own", wide: 1.1, does: (desk) => void stageOf(desk).spaceEvenly(placed(desk)).then(desk.say), off: (desk) => spacingOff(chosen(desk), stageOf(desk)) },
  { line: "stage", name: "Remove from the stage", key: "⌫", on: "own", wide: 1.2, does: (desk) => void stageOf(desk).remove(placed(desk)).then(desk.say), off: (desk) => (placed(desk).length > 0 ? undefined : "Select a fixture that has a place"), last: true },
];
