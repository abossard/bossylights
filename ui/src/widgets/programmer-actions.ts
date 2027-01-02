// The actions of the layout Programmer: for the values and for the groups.
import { createCueLines } from "../fabric/cue-lines";
import type { Fabric } from "../fabric/store";
import { createLit } from "../fabric/lit";
import type { ActionRow, FieldRow } from "../fabric/tables";
import { ALL } from "../fabric/things";
import { createUses } from "../fabric/used";
import { ValueField } from "../fabric/ValueField";

/** The 1 selected group. The group of all fixtures has no name to change, and it stays. */
const groupOf = ({ selected }: Fabric) => { const [group, ...more] = selected("Group"); return more.length > 0 || group?.id === ALL.id ? undefined : group; };
const offGroup = (desk: Fabric) => (groupOf(desk) ? undefined : "Select 1 group");

const askGroup = (desk: Fabric) => desk.cuesOf(groupOf(desk)!) > 0;
const hasFixtures = ({ selected }: Fabric) => selected("Fixture").length > 0;
/** The lines of a cue that are selected. */
const selectedLines = (desk: Fabric) => { const lines = desk.part(createCueLines); return lines.edited() ? lines.marked().length : 0; };

const HIGHLIGHT = {
  name: "Highlight", key: "H", on: "own", isOn: (desk) => desk.part(createLit).isHighlighted(), does: (desk) => desk.part(createLit).toggleHighlight(),
  off: (desk) => (hasFixtures(desk) || desk.part(createLit).isHighlighted() ? undefined : "Select fixtures"),
} as const satisfies Omit<Extract<ActionRow, { on: "own" }>, "line">;
export const STAGE_HIGHLIGHT: ActionRow = { line: "stage", ...HIGHLIGHT };

export const PROGRAMMER_ACTIONS: readonly (ActionRow | FieldRow)[] = [
  { line: "values", field: ValueField },
  { line: "values", ...HIGHLIGHT },
  { line: "values", name: "Store group", key: "G", on: "own", called: (desk) => (hasFixtures(desk) ? "Store group" : "New group"), isOn: ({ groups }) => groups.storing(), off: () => undefined, does: (desk) => (hasFixtures(desk) ? desk.groups.store() : desk.groups.make()), hint: "Click a group or New group, or Return" },
  { line: "values", name: "Rename", key: "W", on: "own", off: offGroup, does: (desk) => { desk.setOpen("selection", true); desk.setNaming(groupOf(desk)); } },
  // While a line of a cue is selected, Delete is for the line: the line made the selection, and a group of it stays.
  {
    line: "values", name: "Remove group", key: "⌫", on: "own", last: true,
    called: (desk) => (selectedLines(desk) > 1 ? "Remove lines" : selectedLines(desk) > 0 ? "Remove line" : "Remove group"),
    off: (desk) => (selectedLines(desk) > 0 ? undefined : offGroup(desk)),
    sub: (desk) => { const group = selectedLines(desk) === 0 ? groupOf(desk) : undefined; return group && desk.part(createUses).group(group.id); },
    asks: (desk) => selectedLines(desk) === 0 && askGroup(desk),
    does: (desk) => (selectedLines(desk) > 0 ? void desk.part(createCueLines).remove() : void desk.change([{ Remove: groupOf(desk)! }])),
  },
];
