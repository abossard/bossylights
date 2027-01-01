// The actions of the layout I/O: they work on the output, the universes or the control that is selected there.
import { usedByFixtures } from "../fabric/used";
import { channelOf, universeOf } from "../fabric/channels";
import { createLit } from "../fabric/lit";
import type { Fabric } from "../fabric/store";
import type { ActionRow } from "../fabric/tables";

const isMapping = ({ isOpen }: Fabric) => isOpen("controller");
/** Opens the Controller and the Library beside each other, or collapses both: the operator drags from one to the other. */
export function mapControls(desk: Fabric) {
  const open = !isMapping(desk);
  desk.setOpen("things", open);
  desk.setOpen("controller", open);
  desk.io.choose({ is: "input", id: "controller" });
  if (!open) return;
  // The screen of the operator can be without one of the 2 widgets. Then there is nothing to drag from, or to.
  const missing = [["things", "Library"], ["controller", "Controller"]].find(([widget]) => !desk.isOpen(widget!))?.[1];
  desk.say(missing ? `To map controls, add the widget ${missing} with Edit screen` : "Drag a cue stack from the Library to a pad, a button or a fader");
}
/** A control of the controller is selected, so Remove works on its mapping and not on the controller. */
const hasControl = ({ io }: Pick<Fabric, "io">) => io.input()?.id === "controller" && io.controls().some(({ name }) => name === io.control());
const hasMapping = ({ io }: Fabric) => io.input()?.id === "controller" && io.mappings().some(({ control, shift }) => control === io.control() && shift === io.shift());

const hasController = ({ io }: Pick<Fabric, "io">) => io.input()?.id === "controller";

/** The fixtures of the selected universes, or of those that the selected output sends. */
const onLines = ({ all, io }: Fabric) => {
  const universes = new Set(io.output()?.universes ?? io.universes());
  return all("Fixture").filter(({ at, channels }) => { const first = channelOf(at); for (let universe = at.universe; universe <= universeOf(first + channels - 1); universe++) if (universes.has(universe)) return true; return false; }).map(({ id }) => id);
};

/** Why Find has no fixtures. */
const noLines = ({ io }: Fabric) => (io.output() ? "The selected output has no fixtures" : io.universes().length > 1 ? "The selected universes have no fixtures" : io.universes().length === 1 ? "The selected universe has no fixtures" : "Select a universe or an output");

export const IO_ACTIONS: readonly ActionRow[] = [
  { line: "io", name: "Connect", key: "⏎", on: "own", does: ({ io }) => io.pressConnect(), off: ({ io }) => (io.output() || io.universes().length > 0 ? undefined : "Select a universe or an output"), isOn: ({ io }) => io.wire() !== "none" },
  { line: "io", name: "Disconnect", key: "D", on: "own", does: ({ io }) => io.pressDisconnect(), off: ({ io }) => (io.output()?.universes.length || io.outputs().some(({ universes }) => universes.some((each) => io.universes().includes(each))) ? undefined : "Select a connected output or universe") },
  {
    line: "io", name: "Map controls", key: "M", on: "own", isOn: isMapping, off: ({ io }) => (io.controller() === undefined ? "Add a MIDI controller first" : undefined),
    does: mapControls,
  },
  { line: "io", name: "Find", key: "F", on: "own", isOn: (desk) => desk.part(createLit).found().length > 0, off: (desk) => (onLines(desk).length > 0 || desk.part(createLit).found().length > 0 ? undefined : noLines(desk)), does: (desk) => desk.part(createLit).toggle(onLines(desk)) },
  { line: "io", name: "Add network output", key: "N", on: "own", wide: 1.6, does: (desk) => { desk.setOpen("ioDetails", true); desk.io.choose({ is: "new" }); }, off: () => undefined },
  { line: "io", name: "Rename", key: "W", on: "own", does: ({ openField }) => openField("device name"), off: ({ io }) => (io.output()?.id !== undefined || hasController({ io }) ? undefined : "Select an output or a MIDI controller") },
  {
    line: "io", name: "Remove", key: "⌫", on: "own", last: true, called: (desk) => (hasControl(desk) ? "Remove mapping" : hasController(desk) ? "Remove controller" : "Remove output"),
    sub: (desk) => { const output = hasControl(desk) || hasController(desk) ? undefined : desk.io.output(); return output && usedByFixtures(desk.all("Fixture"), output.universes); },
    does: (desk) => { const { io } = desk; if (hasControl(desk)) io.learn(io.control()!, undefined); else if (hasController(desk)) io.removeController(); else io.remove(); },
    off: (desk) => {
      if (hasControl(desk)) return hasMapping(desk) ? undefined : "This control has no mapping";
      if (hasController(desk)) return undefined;
      const output = desk.io.output();
      if (!output) return "Select an output, a MIDI controller or a control";
      return output.plugged ? "A DMX USB Pro stays in the list while it is connected" : undefined;
    },
  },
];
