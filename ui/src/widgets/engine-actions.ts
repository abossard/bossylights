// The actions of the layout Engine.
import { createEngineDesk } from "../fabric/engine";
import type { Fabric } from "../fabric/store";
import type { ActionRow } from "../fabric/tables";

export const whatEngine = (desk: Fabric) => desk.part(createEngineDesk).what();

export const ENGINE_ACTIONS: readonly ActionRow[] = [
  {
    line: "engine", name: "Show the fault", key: "F", on: "own", wide: 2.2, sub: (desk) => desk.part(createEngineDesk).faults()[0]?.name,
    // A repair changes the light, so this action only shows it. The button in Engine details does it.
    does: (desk) => { const { faults, show } = desk.part(createEngineDesk); const [first] = faults(); if (!first) return; if (first.repairs) show(first.at); else first.press(); },
    off: (desk) => (desk.part(createEngineDesk).faults().length > 0 ? undefined : "Nothing is wrong"),
  },
  { line: "engine", name: "Why it is built this way", key: "W", on: "own", wide: 2.2, isOn: (desk) => desk.part(createEngineDesk).isWhy(), does: (desk) => { const { isWhy, setWhy } = desk.part(createEngineDesk); desk.setOpen("engineDetails", true); setWhy(!isWhy()); }, off: () => undefined },
];
