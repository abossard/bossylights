// The actions of the layout FX. Each one works on the FX that the layout shows, or on its selected layer.
import type { Fabric } from "../fabric/store";
import type { ActionRow } from "../fabric/tables";
import { createFx } from "../fabric/today-fx";

const fxOf = (desk: Fabric) => desk.part(createFx);
const always = () => undefined;
const drivesNothing = (desk: Fabric) => (fxOf(desk).fx().drives.length > 0 ? undefined : "The FX drives no channel");

/** What the actions work on. */
export const whatFx = (desk: Fabric) => fxOf(desk).name();

export const FX_ACTIONS: readonly ActionRow[] = [
  { line: "fx", name: "Store", key: "S", on: "own", sub: () => "New FX", does: (desk) => void fxOf(desk).store(), off: drivesNothing },
  { line: "fx", name: "Replace", key: "⇧S", wide: 1.4, on: "own", sub: (desk) => fxOf(desk).storedName(), does: (desk) => void fxOf(desk).replace(), off: (desk) => (fxOf(desk).isStored() ? undefined : "This FX is not stored") },
  { line: "fx", name: "Rename", key: "W", on: "own", does: (desk) => { desk.setOpen("fxPreview", true); desk.openField("name"); }, off: always },
  { line: "fx", name: "On stage", key: "O", on: "own", does: (desk) => { const { isLive, setLive } = fxOf(desk); void setLive(!isLive()); }, off: drivesNothing, isOn: (desk) => fxOf(desk).isLive() },
  { line: "fx", name: "Record", key: "R", on: "own", sub: () => "New cue stack", does: (desk) => void fxOf(desk).record(), off: (desk) => (fxOf(desk).isLive() ? undefined : "Press On stage first") },
  { line: "fx", name: "Add layer", key: "L", on: "own", does: (desk) => { const { isAdding, setAdding } = fxOf(desk); desk.setOpen("fxLibrary", true); setAdding(!isAdding()); }, off: always, isOn: (desk) => fxOf(desk).isAdding() },
  { line: "fx", name: "New", key: "N", on: "own", does: (desk) => fxOf(desk).fresh({ Script: "shapewave.js" }), off: always },
  { line: "fx", name: "Remove layer", key: "⌫", on: "own", does: (desk) => fxOf(desk).remove(), off: (desk) => (fxOf(desk).fx().layers.length > 1 ? undefined : "An FX has 1 layer or more"), last: true },
];
