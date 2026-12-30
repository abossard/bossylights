// The 3 tables that `desk.tsx` gives to the fabric: the widgets, the actions, and the layouts with the dock. Only types.
import type { JSX } from "solid-js";
import type { Layout } from "./grid";
import type { Edit, Holdable, Ref } from "./things";

/** What joins a widget with its actions. */
export type Line = "patch";

/** A row of the table of widgets. */
export interface WidgetRow {
  name: string;
  view: () => JSX.Element;
  /** The smallest size that it needs: in the cells of a grid of 12 x 8, and in the dock in cells of 48 x 2. */
  least: readonly [columns: number, rows: number];
  /** Its actions are on the line of actions. */
  line?: Line;
  /** Its place is in the dock, and not in a layout. */
  dock?: true;
  /** The operator cannot remove it from the dock. */
  stays?: true;
  /** Command K goes to its search field. */
  search?: true;
}

/** What an action works on: the selected things of the show of this kind, or the selected type of the library. */
export type Subject = Holdable | "Type";

/** A row of the table of actions. Its place on the line is its place in the table. */
export type ActionRow = {
  line: Line;
  name: string;
  /** As the desk shows it, for example "M" or "⌫". */
  key: string;
  /** It takes much away: it is alone at the right end, with a red edge. */
  last?: true;
} & (
  // What it does: it changes the show, it adds new things, or the operator holds the things until he presses a place. It is off while nothing of `on` is selected.
  | { on: Holdable; does: { edits: (refs: readonly Ref[]) => Edit[] } | "hold" }
  | { on: "Type"; does: "add" | "hold" }
);
/** A field on the line of actions, between the actions. */
export interface FieldRow {
  line: Line;
  field: () => JSX.Element;
}

/** A layout that comes with the desk: `of` is its name. */
export type DeskLayout = Layout & { of: string };

export interface Tables {
  widgets: Record<string, WidgetRow>;
  actions: readonly (ActionRow | FieldRow)[];
  /** The first one shows at the start. */
  layouts: readonly [DeskLayout, ...DeskLayout[]];
  dock: Layout;
}
