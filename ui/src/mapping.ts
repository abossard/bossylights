// The mappings of the MIDI controller, as the desk names them (Learn, Q37). Calculations.
import type { Mapping, MappingAction, SavedLook } from "./engine-api";

/** What a control on the screen gives to Learn, as the text that the kit keeps on it. */
export const learnText = (action: MappingAction): string => JSON.stringify(action);

/** The function in a text of `learnText`. */
export const learnedOf = (text: string): MappingAction => JSON.parse(text) as MappingAction;

/** Whether only a fader of the controller can have the function: it sets a level, and it has no LED. */
export const isLevel = (action: MappingAction): boolean => typeof action === "object" && "Level" in action;

/** Whether a press on the function can be Hybrid, Toggle or Flash. A layout, a page and Tap do one thing at each press. */
export const hasPress = (action: MappingAction): boolean => action === "Blackout" || (typeof action === "object" && "Stack" in action);

/** The control of a mapping, and whether it is the one with Shift. Two mappings never have the same. */
export const controlOf = (mapping: Mapping): string => JSON.stringify([mapping.profile, mapping.control, mapping.shift]);

/** The name of the group master of `group`, in Masters, in a cell of Execute and in Learn (A 37, A 138). */
export const masterName = (group: string): string => `Group master of ${group}`;

/** The name of a page of Execute, for example "Page 2". */
export const pageName = (page: number): string => `Page ${page}`;

/** The name of the function, as its control on the screen has it. `looks` has the name of each cue stack. */
export function actionName(action: MappingAction, looks: readonly SavedLook[]): string {
  if (action === "Blackout") return "Blackout";
  if (action === "TapTempo") return "Tap";
  if ("Layout" in action) return action.Layout.name;
  if ("Page" in action) return pageName(action.Page.page);
  const of = "Level" in action ? action.Level : action;
  if (of === "GrandMaster") return "Grand Master";
  if ("GroupMaster" in of) return masterName(of.GroupMaster.group);
  return looks.find((each) => each.look === of.Stack.look)?.name ?? "";
}

/** The name of a mapping, for example "Blackout on Shift and Below 1". */
export const mappingName = (mapping: Mapping, looks: readonly SavedLook[]): string => `${actionName(mapping.action, looks)} on ${mapping.shift ? "Shift and " : ""}${mapping.control}`;
