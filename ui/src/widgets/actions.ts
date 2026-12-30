// The table of the actions. A new action is 1 row, and its place on the line is its place here.
import { closeGaps } from "../fabric/address";
import { createLit } from "../fabric/lit";
import { Quantity } from "../fabric/Quantity";
import { SHOW_ACTIONS } from "./show-actions";
import type { ActionRow, Change, FieldRow } from "../fabric/tables";
import { ENGINE_ACTIONS } from "./engine-actions";
import { RECORD_ACTIONS } from "./cues-actions";
import { FX_ACTIONS } from "./fx-actions";
import { IO_ACTIONS } from "./io-actions";
import { PROGRAMMER_ACTIONS } from "./programmer-actions";
import { SONG_ACTIONS } from "./song-actions";
import { STAGE_ACTIONS } from "./stage-actions";

const remove: Change = {
  edits: (refs) => refs.map((of) => ({ Remove: of })),
  asks: (refs, { all }) => (refs.length > 1 && refs.length === all("Fixture").length ? "This removes all fixtures. Click Remove again" : undefined),
  did: (before) => {
    const used = new Set(before.flatMap(({ stacks }) => stacks)).size;
    const [is, them] = before.length === 1 ? [`${before[0]!.name} is`, "it"] : [`${before.length} fixtures are`, "them"];
    return used === 0 ? undefined : `${is} removed. ${used} ${used === 1 ? "cue stack" : "cue stacks"} used ${them}`;
  },
};

export const ACTIONS: readonly (ActionRow | FieldRow)[] = [
  ...SHOW_ACTIONS,
  { line: "patch", field: Quantity },
  { line: "patch", name: "Add", key: "⏎", on: "Type", does: "add" },
  { line: "patch", name: "Place", key: "P", wide: 0.8, on: "Type", does: "hold" },
  { line: "patch", name: "Change type", key: "Y", wide: 1.15, on: "Type", does: "change type" },
  { line: "patch", name: "Move", key: "M", wide: 0.75, on: "Fixture", does: "hold" },
  { line: "patch", name: "Copy", key: "C", wide: 0.75, on: "Fixture", does: "copy" },
  { line: "patch", name: "Close gaps", key: "G", wide: 1.05, on: "Fixture", least: 2, does: closeGaps(false) },
  { line: "patch", name: "Rename", key: "W", wide: 0.85, on: "Fixture", does: { goal: "name" } },
  { line: "patch", name: "Find", key: "F", wide: 0.8, on: "own", isOn: (desk) => desk.part(createLit).found().length > 0, off: (desk) => (desk.selected("Fixture").length > 0 || desk.part(createLit).found().length > 0 ? undefined : "Select a fixture"), does: (desk) => desk.part(createLit).toggle(desk.selected("Fixture").map(({ id }) => id)) },
  { line: "patch", name: "Programmer", key: "L", wide: 1.15, on: "own", off: ({ selected }) => (selected("Fixture").length > 0 ? undefined : "Select a fixture"), does: ({ goTo }) => goTo("channels") },
  { line: "patch", name: "Remove", key: "⌫", on: "Fixture", does: remove, last: true },
  ...IO_ACTIONS,
  ...STAGE_ACTIONS,
  ...SONG_ACTIONS,
  ...FX_ACTIONS,
  ...ENGINE_ACTIONS,
  ...RECORD_ACTIONS,
  ...PROGRAMMER_ACTIONS,
];
