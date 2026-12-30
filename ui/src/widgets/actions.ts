// The table of the actions. A new action is 1 row, and its place on the line is its place here.
import { closeGaps } from "../fabric/address";
import { Quantity } from "../fabric/Quantity";
import type { ActionRow, Change, FieldRow } from "../fabric/tables";

const remove: Change = {
  edits: (refs) => refs.map((of) => ({ Remove: of })),
  asks: (refs, { all }) => (refs.length > 1 && refs.length === all("Fixture").length ? "This removes all fixtures. Press Remove again" : undefined),
};

export const ACTIONS: readonly (ActionRow | FieldRow)[] = [
  { line: "patch", field: Quantity },
  { line: "patch", name: "Add", key: "⏎", on: "Type", does: "add" },
  { line: "patch", name: "Place", key: "P", on: "Type", does: "hold" },
  { line: "patch", name: "Change type", key: "Y", on: "Type", does: "change type" },
  { line: "patch", name: "Move", key: "M", on: "Fixture", does: "hold" },
  { line: "patch", name: "Copy", key: "C", on: "Fixture", does: "copy" },
  { line: "patch", name: "Close gaps", key: "G", on: "Fixture", least: 2, does: closeGaps(false) },
  { line: "patch", name: "Rename", key: "W", on: "Fixture", does: { goal: "name" } },
  { line: "patch", name: "Remove", key: "⌫", on: "Fixture", does: remove, last: true },
];
