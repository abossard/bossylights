// The actions of the widgets Cue stack and Programmer values.
import type { Fabric } from "../fabric/store";
import type { ActionRow } from "../fabric/tables";
import { createCues, type Cue } from "../fabric/today-cues";
import { nameOfCue } from "./CueStack";

const of = (desk: Fabric) => desk.part(createCues);
type Cues = ReturnType<typeof of>;
const EMPTY = "The programmer holds no value";
const NO_STACK = "Select a cue stack first";
/** An action on the open cue stack. */
const onStack = (off: (cues: Cues) => string | undefined, does: (cues: Cues) => unknown) => ({
  on: "own" as const,
  off: (desk: Fabric) => (of(desk).stack() ? off(of(desk)) : NO_STACK),
  does: (desk: Fabric) => void does(of(desk)),
});
const ONE = "Select 1 cue";
/** An action on the 1 selected cue. */
const onCue = (off: (cue: Cue, cues: Cues) => string | undefined, does: (cue: Cue, cues: Cues) => unknown) => {
  const one = (cues: Cues) => { const [cue, ...more] = cues.picked(); return more.length > 0 ? undefined : cue; };
  return onStack((cues) => { const cue = one(cues); return cue ? off(cue, cues) : ONE; }, (cues) => { const cue = one(cues); if (cue) return does(cue, cues); });
};
const move = (by: 1 | -1) => onCue((cue, { beside }) => (beside(cue, by) === undefined ? `It is the ${by < 0 ? "first" : "last"} cue` : undefined), (cue, { beside, order }) => order(cue.id, beside(cue, by) ?? null));

/** What the actions of the widget Cue stack work on. */
export const nameOfCues = (desk: Fabric) => {
  const { stack, picked } = of(desk);
  const [cue, ...more] = picked();
  return [stack()?.name ?? "Cue stack", more.length > 0 ? `${more.length + 1} cues` : cue && `cue ${cue.number}`].filter(Boolean).join(", ");
};

const offRecord = (desk: Fabric) => (of(desk).holds() ? undefined : EMPTY);
const RECORD = [
  { name: "Record", key: "R", on: "own", off: offRecord, does: (desk) => void of(desk).record(), sub: (desk) => { const { cues, stack } = of(desk); return stack() ? `Cue ${cues().length + 1}` : undefined; } },
  { name: "Replace", key: "⇧R", ...onCue((_, { holds }) => (holds() ? undefined : EMPTY), (cue, { replace }) => replace(cue)), sub: (desk) => { const [cue, ...more] = of(desk).picked(); return cue && more.length === 0 ? `Cue ${cue.number}` : undefined; } },
  { name: "Update", key: "⌘U", on: "own", off: offRecord, does: (desk) => void of(desk).update() },
] as const satisfies readonly Omit<Extract<ActionRow, { on: "own" }>, "line">[];

/** The rows before the value field. On the line of the cue stack they have only their keys, because the cues need its room. */
export const RECORD_ACTIONS: readonly ActionRow[] = RECORD.map((row): ActionRow => ({ line: "values", ...row }));

export const CUE_ACTIONS: readonly ActionRow[] = [
  ...RECORD.map((row): ActionRow => ({ line: "cues", keyOnly: true, ...row })),
  { line: "cues", name: "Go", key: "Space", wide: 1.4, ...onStack(({ stack, runs }) => (stack()?.timing === "Chase" && runs() ? "It goes to the next cue by itself" : undefined), ({ go }) => go()) },
  { line: "cues", name: "Go to cue", key: "⏎", ...onCue(() => undefined, (cue, { goTo }) => goTo(cue)), sub: (desk) => { const [cue, ...more] = of(desk).picked(); return cue && more.length === 0 ? `Cue ${cue.number}` : undefined; } },
  { line: "cues", name: "Back", key: "Z", ...onStack(({ stack, runs }) => (stack()?.timing === "Chase" ? "Set Next cue of a cue to Go first" : runs() ? undefined : "It does not play"), ({ back }) => back()) },
  { line: "cues", name: "Stop", key: "X", ...onStack(({ runs }) => (runs() ? undefined : "It does not play"), ({ stop }) => stop()) },
  { line: "cues", name: "New cue", key: "N", ...onCue(() => undefined, (cue, { copy }) => copy(cue)) },
  { line: "cues", name: "Rename", key: "W", ...onStack(({ picked }) => (picked().length > 1 ? ONE : undefined), ({ picked, setNaming }) => setNaming(picked()[0]?.id ?? "stack")), sub: (desk) => { const [cue, ...more] = of(desk).picked(); return more.length > 0 ? undefined : cue ? nameOfCue(cue) : of(desk).stack()?.name; }, wide: 1.4 },
  { line: "cues", name: "Move up", key: "⌥↑", ...move(-1) },
  { line: "cues", name: "Move down", key: "⌥↓", ...move(1) },
  { line: "cues", name: "End the preview", key: "Esc", keyOnly: true, on: "own", off: (desk) => (of(desk).previewed() ? undefined : "The Rig shows the light of the output"), does: (desk) => of(desk).endPreview() },
  { line: "cues", name: "Remove cue", key: "⌫", last: true, ...onStack(({ picked }) => (picked().length > 0 ? undefined : "Select a cue"), ({ picked, remove }) => remove(picked())) },
];
