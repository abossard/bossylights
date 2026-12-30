// The table of the actions. A new action is 1 row, and its place on the line is its place here.
import type { ActionRow } from "../fabric/tables";

export const ACTIONS: readonly ActionRow[] = [
  { line: "patch", name: "Move", key: "M", on: "Fixture", does: "hold" },
  { line: "patch", name: "Remove", key: "⌫", on: "Fixture", does: { edits: (refs) => refs.map((of) => ({ Remove: of })) }, last: true },
];
