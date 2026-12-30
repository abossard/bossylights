// The actions of the layout FX. Each one works on the cue whose FX the layout shows, or on its selected layer.
import { LIMITS } from "../engine-api";
import type { Fabric } from "../fabric/store";
import type { ActionRow } from "../fabric/tables";
import { createFx } from "../fabric/today-fx";

const fxOf = (desk: Fabric) => desk.part(createFx);
const noCue = (desk: Fabric) => (fxOf(desk).place() ? undefined : "Press a script or a shape first");

/** What the actions work on. */
export const whatFx = (desk: Fabric) => { const { nameOf, place } = fxOf(desk); const now = place(); return now ? `${nameOf(now.stack)}, cue ${now.cue}` : "FX"; };

export const FX_ACTIONS: readonly ActionRow[] = [
  { line: "fx", name: "On stage", key: "O", on: "own", does: (desk) => { const { isOnStage, toStage } = fxOf(desk); void toStage(!isOnStage()); }, off: noCue, isOn: (desk) => fxOf(desk).isOnStage() },
  { line: "fx", name: "Add layer", key: "L", on: "own", does: (desk) => { const { isAdding, setAdding } = fxOf(desk); desk.setOpen("fxLibrary", true); setAdding(!isAdding()); }, off: (desk) => noCue(desk) ?? (fxOf(desk).layers().length < LIMITS.fx_of_a_cue ? undefined : `A cue has at most ${LIMITS.fx_of_a_cue} FX`), isOn: (desk) => fxOf(desk).isAdding() },
  { line: "fx", name: "New", key: "N", on: "own", does: (desk) => void fxOf(desk).addStack(), off: () => undefined },
  { line: "fx", name: "New cue", key: "C", on: "own", does: (desk) => void fxOf(desk).addCue(), off: noCue },
  { line: "fx", name: "Remove layer", key: "⌫", on: "own", does: (desk) => void fxOf(desk).remove(), off: (desk) => (fxOf(desk).fx() ? undefined : "The cue has no FX"), last: true },
];
