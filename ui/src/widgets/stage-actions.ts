// The actions of the layout Stage. Each one works on the selected fixtures.
import type { Fabric } from "../fabric/store";
import type { ActionRow } from "../fabric/tables";
import { countOf, createStage, type Heads, type Stage } from "../fabric/today-stage";
import { isPanel, sameSurface } from "../stage-text";
import { STAGE_RECORD } from "./cues-actions";
import { STAGE_HIGHLIGHT } from "./programmer-actions";

const chosen = ({ selected }: Fabric) => selected("Fixture").map(({ id }) => id);
const stageOf = ({ part }: Fabric) => part(createStage);
const placed = (desk: Fabric) => chosen(desk).filter(stageOf(desk).isPlaced);
/** What a press in the room aims: the selected moving heads that are on the stage, and the selected groups with no fixture. */
export const headsIn = (desk: Fabric): Heads => ({
  fixtures: stageOf(desk).headsOf(chosen(desk)),
  groups: desk.selected("Group").flatMap(({ id }) => (stageOf(desk).standInOf(id) ? [{ id, name: desk.get({ kind: "Group", id })?.name ?? "" }] : [])),
});
const waiting = (desk: Fabric) => chosen(desk).filter((id) => !stageOf(desk).isPlaced(id));

/** Why these fixtures get no equal distances. */
export const spacingOff = (ids: readonly number[], { isPlaced, placeOf }: Stage) => {
  const [first, ...others] = ids.filter(isPlaced).map((id) => placeOf(id)!);
  const like = first?.on && others.every(({ on, sort }) => sameSurface(on, first.on) && isPanel(sort) === isPanel(first.sort));
  return like && others.length >= (isPanel(first.sort) ? 1 : 2) ? undefined : "Select 3 fixtures or 2 panels on 1 truss, wall or floor";
};

export const STAGE_ACTIONS: readonly ActionRow[] = [
  STAGE_RECORD,
  STAGE_HIGHLIGHT,
  { line: "stage", name: "Point", sub: () => "all to 1 point", key: "A", on: "own", wide: 1.25, isOn: (desk) => stageOf(desk).how() === "Point", off: () => undefined, does: (desk) => { stageOf(desk).setHow("Point"); } },
  { line: "stage", name: "Fan", sub: () => "along a line", key: "F", on: "own", wide: 1.35, isOn: (desk) => stageOf(desk).how() === "Fan", off: () => undefined, does: (desk) => { stageOf(desk).setHow("Fan"); } },
  { line: "stage", name: "Home", key: "O", on: "own", wide: 0.8, does: (desk) => void stageOf(desk).home(headsIn(desk)).then(desk.say), off: (desk) => (countOf(headsIn(desk)) > 0 ? undefined : "Select moving heads that are on the stage") },
  { line: "stage", name: "Place", key: "P", on: "Fixture", does: "hold", hint: "Click a truss, a wall or the floor" },
  { line: "stage", name: "Add to the stage", key: "⏎", on: "own", wide: 1.35, does: (desk) => void stageOf(desk).add(waiting(desk)).then(desk.say), off: (desk) => (waiting(desk).length > 0 ? undefined : chosen(desk).length > 0 ? "Already on the stage" : "Select a fixture that is not on the stage") },
  { line: "stage", name: "Space evenly", key: "E", on: "own", wide: 1.1, does: (desk) => void stageOf(desk).spaceEvenly(placed(desk)).then(desk.say), off: (desk) => spacingOff(chosen(desk), stageOf(desk)) },
  { line: "stage", name: "Remove from the stage", key: "⌫", on: "own", wide: 1.2, does: (desk) => void stageOf(desk).remove(placed(desk)).then(desk.say), off: (desk) => (placed(desk).length > 0 ? undefined : "Select a fixture that is on the stage"), last: true, acts: (desk) => desk.named(placed(desk).map((id) => ({ kind: "Fixture", id }))) },
];
