// The table of the actions. A new action is 1 row, and its place on the line is its place here.
import { closeGaps } from "../fabric/address";
import { createLit } from "../fabric/lit";
import { createRigView, turnRig } from "./DmxMap";
import { Quantity } from "../fabric/Quantity";
import type { Fabric } from "../fabric/store";
import type { Things } from "../fabric/things";
import { usedBy } from "../fabric/used";
import { SHOW_ACTIONS } from "./show-actions";
import { AUTO_ACTIONS } from "./auto-dj-actions";
import type { ActionRow, Change, FieldRow } from "../fabric/tables";
import { ENGINE_ACTIONS } from "./engine-actions";
import { RECORD_ACTIONS } from "./cues-actions";
import { FX_ACTIONS } from "./fx-actions";
import { IO_ACTIONS } from "./io-actions";
import { PROGRAMMER_ACTIONS } from "./programmer-actions";
import { SONG_ACTIONS } from "./song-actions";
import { STAGE_ACTIONS } from "./stage-actions";

/** The number of cue stacks with a value for one of these fixtures. */
const stacksOf = (fixtures: readonly Things["Fixture"][]) => new Set(fixtures.flatMap(({ stacks }) => stacks)).size;
const chosen = ({ named, selected }: Fabric) => named(selected("Fixture"));
const remove: Change = {
  edits: (refs) => refs.map((of) => ({ Remove: of })),
  sub: (refs, { get }) => usedBy(stacksOf(refs.flatMap((of) => get(of) ?? [])), "cue stack"),
  asks: (refs, { all }) => refs.length > 1 && refs.length === all("Fixture").length,
  did: (before) => {
    const used = stacksOf(before);
    const what = before.length === 1 ? before[0]!.name : `${before.length} fixtures`;
    return used === 0 ? undefined : `Removed: ${what} · ${usedBy(used, "cue stack")}`;
  },
};

export const ACTIONS: readonly (ActionRow | FieldRow)[] = [
  ...SHOW_ACTIONS,
  ...AUTO_ACTIONS,
  { line: "patch", field: Quantity },
  { line: "patch", name: "Add", key: "⏎", on: "Type", does: "add" },
  { line: "patch", name: "Place", key: "P", wide: 0.8, on: "Type", does: "hold" },
  { line: "patch", name: "Change type", key: "Y", wide: 1.15, on: "Type", does: "change type" },
  { line: "patch", name: "Move", key: "M", wide: 0.75, on: "Fixture", does: "hold" },
  { line: "patch", name: "Copy", key: "C", wide: 0.75, on: "Fixture", does: "copy" },
  { line: "patch", name: "Close gaps", key: "G", wide: 1.05, on: "Fixture", least: 2, does: closeGaps(false) },
  { line: "patch", name: "Rename", key: "W", wide: 0.85, on: "Fixture", does: { goal: "name" }, acts: chosen },
  { line: "patch", name: "List", key: "V", wide: 0.6, on: "own", called: (desk) => (desk.part(createRigView).view() === "Map" ? "List" : "Map"), off: () => undefined, does: turnRig },
  { line: "patch", name: "Find", key: "F", wide: 0.8, on: "own", isOn: (desk) => desk.part(createLit).found().length > 0, off: (desk) => (desk.selected("Fixture").length > 0 || desk.part(createLit).found().length > 0 ? undefined : "Select a fixture"), does: (desk) => desk.part(createLit).toggle(desk.selected("Fixture").map(({ id }) => id)) },
  { line: "patch", name: "Programmer", key: "L", wide: 1.15, on: "own", off: ({ selected }) => (selected("Fixture").length > 0 ? undefined : "Select a fixture"), does: ({ goTo }) => goTo("channels") },
  { line: "patch", name: "Remove", key: "⌫", on: "Fixture", does: remove, last: true, acts: chosen },
  ...IO_ACTIONS,
  ...STAGE_ACTIONS,
  ...SONG_ACTIONS,
  ...FX_ACTIONS,
  ...ENGINE_ACTIONS,
  ...RECORD_ACTIONS,
  ...PROGRAMMER_ACTIONS,
];
