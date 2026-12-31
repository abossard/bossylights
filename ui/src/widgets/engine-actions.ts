// The actions of the layout Engine.
import { createEngineDesk } from "../fabric/engine";
import type { Fabric } from "../fabric/store";
import type { ActionRow } from "../fabric/tables";

export const whatEngine = (desk: Fabric) => desk.part(createEngineDesk).what();

export const ENGINE_ACTIONS: readonly ActionRow[] = [
  {
    line: "engine", name: "Show the error", key: "F", on: "own", wide: 3,
    called: (desk) => desk.part(createEngineDesk).shownError()?.button ?? "Show the error",
    sub: (desk) => desk.part(createEngineDesk).shownError()?.name,
    does: (desk) => desk.part(createEngineDesk).shownError()?.press(),
    off: (desk) => (desk.part(createEngineDesk).shownError() ? undefined : "Nothing is wrong"),
  },
  { line: "engine", name: "Why it is built this way", key: "W", on: "own", wide: 2.2, isOn: (desk) => desk.part(createEngineDesk).isWhy(), does: (desk) => { const { isWhy, setWhy } = desk.part(createEngineDesk); desk.setOpen("engineDetails", true); setWhy(!isWhy()); }, off: () => undefined },
];
