// The actions of the layout Programmer: for the values and for the groups.
import type { Fabric } from "../fabric/store";
import type { ActionRow, FieldRow } from "../fabric/tables";
import { ALL } from "../fabric/things";
import { ValueField } from "../fabric/ValueField";

/** The 1 selected group. The group of all fixtures has no name to change, and it stays. */
const groupOf = ({ selected }: Fabric) => { const [group, ...more] = selected("Group"); return more.length > 0 || group?.id === ALL.id ? undefined : group; };
const offGroup = (desk: Fabric) => (groupOf(desk) ? undefined : "Select 1 group");

const askGroup = (desk: Fabric) => { const cues = desk.cuesOf(groupOf(desk)!); return cues > 0 ? `${cues === 1 ? "1 cue uses" : `${cues} cues use`} this group. Press Remove group again` : undefined; };
const hasFixtures = ({ selected }: Fabric) => selected("Fixture").length > 0;

export const PROGRAMMER_ACTIONS: readonly (ActionRow | FieldRow)[] = [
  { line: "values", field: ValueField },
  { line: "values", name: "Store group", key: "G", on: "own", called: (desk) => (hasFixtures(desk) ? "Store group" : "New group"), isOn: ({ groups }) => groups.storing(), off: () => undefined, does: (desk) => (hasFixtures(desk) ? desk.groups.store() : desk.groups.make()), hint: "Press a group, or New group" },
  { line: "values", name: "Rename", key: "W", on: "own", off: offGroup, does: (desk) => { desk.setOpen("selection", true); desk.setNaming(groupOf(desk)); } },
  { line: "values", name: "Remove group", key: "⌫", on: "own", off: offGroup, asks: askGroup, does: (desk) => void desk.change([{ Remove: groupOf(desk)! }]), last: true },
];
