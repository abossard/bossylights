// The table of the actions. A new action is 1 row, and its place on the line is its place here.
import { Quantity } from "../fabric/Quantity";
import type { ActionRow, FieldRow } from "../fabric/tables";

export const ACTIONS: readonly (ActionRow | FieldRow)[] = [
  { line: "patch", field: Quantity },
  { line: "patch", name: "Add", key: "⏎", on: "Type", does: "add" },
  { line: "patch", name: "Place", key: "P", on: "Type", does: "hold" },
  { line: "patch", name: "Move", key: "M", on: "Fixture", does: "hold" },
  { line: "patch", name: "Rename", key: "W", on: "Fixture", does: { goal: "name" } },
  { line: "patch", name: "Remove", key: "⌫", on: "Fixture", does: { edits: (refs) => refs.map((of) => ({ Remove: of })) }, last: true },
];
