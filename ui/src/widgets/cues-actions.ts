// The actions on the open cue stack and its cues. Page, Library, Running, Button settings and Cue stack have them in 1 line, `show-actions.ts`, and Programmer values has the 3 for its values.
import type { Fabric, Recording } from "../fabric/store";
import type { ActionRow, FieldRow } from "../fabric/tables";
import { createCues, type Cue } from "../fabric/today-cues";
import { WORDS } from "../refusals";
import { CueOnlySwitch } from "./CueOnlySwitch";

const of = (desk: Fabric) => desk.part(createCues);
type Cues = ReturnType<typeof of>;
const EMPTY = "Set a value";
const NO_STACK = "Select a cue stack";
/** An action on the open cue stack. */
const onStack = (off: (cues: Cues) => string | undefined, does: (cues: Cues) => unknown) => ({
  on: "own" as const,
  off: (desk: Fabric) => (of(desk).stack() ? off(of(desk)) : NO_STACK),
  does: (desk: Fabric) => void does(of(desk)),
});
/** An action on the cue stack that Go works on: the last one that he started or selected, here or on a controller. */
const onTarget = (does: (cues: Cues) => unknown) => ({
  on: "own" as const,
  off: (desk: Fabric) => (of(desk).target() ? undefined : WORDS.NothingToGo),
  does: (desk: Fabric) => void does(of(desk)),
});
const onRunning = (does: (cues: Cues) => unknown) => ({ ...onTarget(does), off: (desk: Fabric) => { const [now, runs] = [of(desk).target(), of(desk).runs()]; return !now ? WORDS.NothingToGo : runs ? undefined : `${now.name}: not playing`; } });
const ONE = "Select 1 cue";
/** An action on the 1 selected cue. */
const onCue = (off: (cue: Cue, cues: Cues) => string | undefined, does: (cue: Cue, cues: Cues) => unknown) => {
  const one = (cues: Cues) => { const [cue, ...more] = cues.picked(); return more.length > 0 ? undefined : cue; };
  return onStack((cues) => { const cue = one(cues); return cue ? off(cue, cues) : ONE; }, (cues) => { const cue = one(cues); if (cue) return does(cue, cues); });
};
const editWarns = (cue: Cue | undefined) => cue && `Edit cue ${cue.number}: shows on stage now`;
const move = (by: 1 | -1) => onCue((cue, { beside }) => (beside(cue, by) === undefined ? `${by < 0 ? "First" : "Last"} cue` : undefined), (cue, { beside, order }) => order(cue.id, beside(cue, by) ?? null));

/** The selected cues, for the line of actions. Undefined: none is selected. */
export const nameOfCues = (desk: Fabric) => {
  const [cue, ...more] = of(desk).picked();
  return cue && (more.length > 0 ? `${more.length + 1} cues` : `cue ${cue.number}`);
};

const oneCue = (desk: Fabric) => { const [cue, ...more] = of(desk).picked(); return more.length > 0 ? undefined : cue; };
/** The next press on a cell of the page records there. A second press ends it. */
const wait = (desk: Fabric, way: Recording) => desk.setRecording(desk.recording() === way ? undefined : way);
const offRecord = (desk: Fabric) => (of(desk).holds() ? undefined : EMPTY);
const onCell = (way: Recording) => ({ on: "own" as const, colour: "manual" as const, off: offRecord, does: (desk: Fabric) => wait(desk, way), isOn: (desk: Fabric) => desk.recording() === way, hint: way === "add" ? "Click a cell, or Return" : "Click a button, or Return" });
const RECORD = [
  { name: "Save as new cue", key: "⇧S", wide: 1.9, ...onCell("add"), isMain: (desk) => of(desk).holds() },
  { name: "Replace", key: "⇧R", ...onCell("replace"), does: (desk) => { const cue = oneCue(desk); if (cue) void of(desk).replace(cue); else wait(desk, "replace"); }, sub: (desk) => { const [cue, ...more] = of(desk).picked(); return cue && more.length === 0 ? `Cue ${cue.number}` : undefined; } },
  { name: "Save", key: "S", besideLead: "C", also: "⌘S", wide: 1.8, colour: "manual", on: "own", off: (desk) => offRecord(desk) ?? (of(desk).updateGoal() === undefined ? "No active cue" : undefined), sub: (desk) => of(desk).updateGoal(), warns: (desk) => of(desk).nextSays(), does: (desk) => void of(desk).update() },
] as const satisfies readonly Omit<Extract<ActionRow, { on: "own" }>, "line">[];

/** The rows before the value field. On the line of the cue stack they have only their keys, because the other actions need its room. */
export const RECORD_ACTIONS: readonly (ActionRow | FieldRow)[] = [...RECORD.map((row): ActionRow => ({ line: "values", ...row })), { line: "values", field: CueOnlySwitch }];
/** In the layout Stage he records what the heads look at. */
export const STAGE_RECORD: ActionRow = { line: "stage", ...RECORD[0] };
/** In the layout FX he records the FX that is live. */
export const FX_RECORD: ActionRow = { line: "fx", ...RECORD[0], isMain: () => false, off: (desk) => (of(desk).holds() ? undefined : "Click Play live") };

/** Go shows the name of the cue stack that it works on. */
export const GO = { name: "Go", key: "Space", besideLead: "G", wide: 1.3, ...onTarget((cues) => cues.go()), sub: (desk: Fabric) => of(desk).target()?.name };
/** What the operator does with the open cue stack. */
export const PLAY_ACTIONS: readonly (ActionRow | FieldRow)[] = [
  ...RECORD.map((row): ActionRow => ({ line: "show", keyOnly: true, ...row })),
  { ...GO, line: "show", isMain: () => true },
  { line: "show", name: "Back", key: "Z", wide: 0.8, ...onRunning((cues) => cues.back()) },
  { line: "show", name: "Stop", key: "X", wide: 0.8, ...onRunning((cues) => cues.stop()) },
  { line: "show", name: "Go to cue", key: "⏎", ...onCue(() => undefined, (cue, { goTo }) => goTo(cue)), sub: (desk) => { const cue = oneCue(desk); return cue && `Cue ${cue.number}`; } },
  { line: "show", field: CueOnlySwitch },
];
/** The Library has it too, `show-actions.ts`. */
export const EDIT_CUE: Extract<ActionRow, { on: "own" }> = { line: "show", name: "Edit cue", key: "E", ...onStack(({ cues }) => (cues().length > 0 ? undefined : "Cues: none"), ({ edit }) => void edit()), tip: (desk) => editWarns(of(desk).toEdit()), warns: (desk) => editWarns(of(desk).picked()[0]) };
export const ORDER_ACTIONS: readonly ActionRow[] = [
  EDIT_CUE,
  { line: "show", name: "Move up", key: "⌥↑", wide: 0.8, ...move(-1) },
  { line: "show", name: "Move down", key: "⌥↓", wide: 1.05, ...move(1) },
  { line: "show", name: "End the preview", key: "Esc", keyOnly: true, on: "own", off: (desk) => (of(desk).previewed() ? undefined : "Preview: none"), does: (desk) => of(desk).endPreview() },
];
