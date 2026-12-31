// The mappings of the MIDI controller, as the desk names them (Learn, Q37). Calculations.
import type { ExecuteControl } from "./picture";
import type { ButtonFunction, Mapping, MappingAction, Reply } from "./engine-api";

/** What the desk reads to name a function: the name of each cue stack and of each page. */
type Names = Pick<Extract<Reply, { Picture: unknown }>["Picture"], "cues" | "pages">;

/** What a control on the screen gives to Learn, as the text that the kit keeps on it. */
export const learnText = (action: MappingAction): string => JSON.stringify(action);

/** The function in a text of `learnText`. */
export const learnedOf = (text: string): MappingAction => JSON.parse(text) as MappingAction;

/** Whether only a fader of the controller can have the function: it sets a level, and it has no LED. */
export const isLevel = (action: MappingAction): boolean => typeof action === "object" && "Level" in action;

/** Whether a press on the function can be Hybrid, Toggle or Flash. A layout, a page and Tap do one thing at each press. */
export const hasPress = (action: MappingAction): boolean => action === "Blackout" || (typeof action === "object" && ("Stack" in action || "Cell" in action));

/** The control of a mapping, and whether it is the one with Shift. Two mappings never have the same. */
export const controlOf = (mapping: Mapping): string => JSON.stringify([mapping.input, mapping.control, mapping.shift]);

/** The name of the group master of `group`, in Masters, in a cell of Execute and in Learn (A 37, A 138). */
export const masterName = (group: string): string => `Group master of ${group}`;

/** The text that shows for a page of Execute with no name, for example "Page 2". */
export const pageNumber = (page: number): string => `Page ${page}`;

/** The text on the tab of each page of Execute: its name or its number (PAGE-NAMES). */
export const pageNames = (pages: Names["pages"]): string[] => pages.map(([, , , name], at) => name ?? pageNumber(at + 1));

/** The functions that a button of a page and a control of a MIDI controller can have, with their names. */
export const FUNCTION_NAMES = { Go: "Go", Back: "Back", Stop: "Stop", StopAll: "Stop all", Record: "Record", Release: "Release", ReleaseAll: "Release all", NextPage: "Next page", PreviousPage: "Previous page", Play: "Play", RecordLive: "Record live", Perform: "PERFORM" } as const satisfies Record<Extract<ButtonFunction, string>, string>;
export const functionName = (deed: ButtonFunction): string => (typeof deed === "string" ? FUNCTION_NAMES[deed] : deed.Group.group);

/** What a control of a page does on a control of a MIDI controller. The speed, an XY pad and palettes do nothing there. */
export function actionOf(control: ExecuteControl["control"]): MappingAction | undefined {
  if (control === "TapTempo") return control;
  if ("Do" in control) return control;
  return "GroupMaster" in control ? { Level: control } : undefined;
}

/** The name of the function, as its control on the screen has it. */
export function actionName(action: MappingAction, { cues, pages }: Names): string {
  if (action === "Blackout") return "Blackout";
  if (action === "TapTempo") return "Tap";
  if (action === "Nothing") return "No function";
  if ("Do" in action) return functionName(action.Do);
  if ("Layout" in action) return action.Layout.name;
  if ("Page" in action) return pageNames(pages)[action.Page.page - 1] ?? "";
  if ("Cell" in action) return `${pageNames(pages)[action.Cell.page - 1] ?? ""}, column ${action.Cell.cell[0]}, row ${action.Cell.cell[1]}`;
  const of = "Level" in action ? action.Level : action;
  if (of === "GrandMaster") return "Grand Master";
  if ("GroupMaster" in of) return masterName(of.GroupMaster.group);
  return cues.find((each) => each.stack === of.Stack.stack)?.name ?? "";
}

/** The name of a mapping, for example "Blackout on Shift and Below 1". */
export const mappingName = (mapping: Mapping, names: Names): string => `${actionName(mapping.action, names)} on ${mapping.shift ? "Shift and " : ""}${mapping.control}`;
