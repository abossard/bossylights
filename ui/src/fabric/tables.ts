// The 3 tables that `desk.tsx` gives to the fabric: the widgets, the actions, and the layouts with the dock. Only types.
import type { JSX } from "solid-js";
import type { Colour } from "../kit/index";
import type { Layout } from "./grid";
import type { Fabric } from "./store";
import type { Edit, Holdable, Ref, Things } from "./things";
import type { Way } from "./guide";

/** A field that a key goes to: the search, the name or the address of the selected things, or the name of what is selected in I/O. The widget marks the box of the field with `data-goal`. */
export type Goal = "search" | "name" | "address" | "device name";

/** What joins a widget with its actions. */
export type Line = "song" | "patch" | "io" | "stage" | "show" | "library" | "values" | "fx" | "engine" | "autodj";

/** A row of the table of widgets. */
export interface WidgetRow {
  name: string;
  view: () => JSX.Element;
  /** What Edit layout shows on it, to set for this layout. */
  setting?: () => JSX.Element;
  /** The smallest size that it needs: in the cells of a grid of 12 x 8, and in the dock in cells of 48 x 2. */
  least: readonly [columns: number, rows: number];
  /** Its actions are on the line of actions. */
  line?: Line;
  /** What its actions work on, when the line cannot find it: a name for the line. */
  what?: (desk: Fabric) => string;
  /** In a layout that also has a widget of this line, a press in it leaves the line of actions as it is. */
  joins?: Line;
  /** It leads its layout, as the Timeline does: the line starts with its actions, and Space and each key that no other action uses are for them. While `isBusy`, a press in a widget of `spares` leaves the line as it is. */
  leads?: { isBusy: (desk: Fabric) => boolean; spares: readonly string[] };
  /** Its place is in the dock, and not in a layout. */
  dock?: true;
  /** The operator cannot remove it from the dock. */
  stays?: true;
  /** The fields that it has for the keys. */
  goals?: readonly Goal[];
}

/** What an action works on: the selected things of the show of this kind, or the selected type of the library. */
export type Subject = Holdable | "Type";

/** What an action can ask: the things of the show. */
export type Shows = Pick<Fabric, "all" | "get">;
/** A change of the selected things. */
export interface Change {
  edits: (refs: readonly Ref<"Fixture">[], show: Shows) => Edit[];
  /** Why there is nothing to change, when `edits` gives none. */
  none?: string;
  /** What the window says after the change. `before` has the things as they were. */
  did?: (before: readonly Things["Fixture"][], show: Shows) => string | undefined;
  /** The second line of its button before the press: what uses the selected things. */
  sub?: (refs: readonly Ref<"Fixture">[], show: Shows) => string | undefined;
  /** It takes much away: the button then says Confirm, and the second press does it. */
  asks?: (refs: readonly Ref<"Fixture">[], show: Shows) => boolean;
}

/** A row of the table of actions. Its place on the line is its place in the table. */
export type ActionRow = {
  line: Line;
  name: string;
  /** As the desk shows it, for example "M" or "⌫". */
  key: string;
  /** Its key in a layout where the leading widget uses `key`. */
  besideLead?: string;
  /** A second key for the action: Command S saves. */
  also?: string;
  /** It takes much away: it is alone at the right end, with a red edge. */
  last?: true;
  /** Its width, where 1 is the width of the others. */
  wide?: number;
  /** The leading widget has it, and it also starts the line of the widgets in its `spares`. */
  beside?: true;
  acts?: (desk: Fabric) => string | undefined;
} & (
  // What it does: it changes the show, it goes to a field, it adds new things or changes the type of the selected ones, or the operator holds the things or copies of them until he presses a place. It is off while nothing of `on` is selected.
  | { on: "Fixture"; least?: number; does: Change | { goal: Goal } | "hold" | "copy"; hint?: string }
  | { on: "Type"; does: "add" | "hold" | "change type" }
  // An action on what a widget has selected in its own list. `off` says why it does nothing now. `isOn`: it waits for the next press, and `hint` says what he does then. `asks`: the button then says Confirm, and the second press does it.
  // `called`: its name, when it changes with the selection. `sub`: what it works on, after the key. `keyOnly`: it has no button on the line, because a widget has one.
  // `tip`: its tooltip. `warns`: what the line says before the press.
  // `colour`: the colour of its button. `isMain`: it is the next step now, so its button is filled.
  | { on: "own"; colour?: Colour; isMain?: (desk: Fabric) => boolean; called?: (desk: Fabric) => string; sub?: (desk: Fabric) => string | undefined; keyOnly?: true; does: (desk: Fabric) => void; off: (desk: Fabric) => string | undefined; asks?: (desk: Fabric) => boolean; isOn?: (desk: Fabric) => boolean; hint?: string; tip?: (desk: Fabric) => string | undefined; warns?: (desk: Fabric) => string | undefined }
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
  /** The ways to start with a new show. */
  guides: readonly Way[];
  /** What lies at the pointer, over all widgets, while he drags a thing. */
  dragLabel: () => JSX.Element;
}
