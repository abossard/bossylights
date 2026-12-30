// The actions of the layout Show: they work on the cue stack or on the cell that the operator selected on the page.
import type { ActionRow } from "../fabric/tables";
import type { Fabric } from "../fabric/store";
import { createShow, type Show, type Stack } from "../fabric/today-show";

const NONE = "Right-click a button first";
const of = (desk: Fabric) => desk.part(createShow);
/** An action of a cue stack. `off` says why the selected one cannot do it now. */
const onStack = (off: (stack: Stack, show: Show) => string | undefined, does: (stack: Stack, show: Show) => unknown) => ({
  on: "own" as const,
  off: (desk: Fabric) => { const show = of(desk); const stack = show.stack(); return stack ? off(stack, show) : NONE; },
  does: (desk: Fabric) => { const show = of(desk); const stack = show.stack(); if (stack) does(stack, show); },
});
const played = (show: Show) => { const now = show.chosen(); return now !== undefined && "stack" in now && now.played === true; };

/** What the actions work on. */
export const nameOfChosen = (desk: Fabric) => { const show = of(desk); const at = show.cell(); return show.stack()?.name ?? (at ? `Column ${at[0]}, row ${at[1]}` : (show.page()?.name ?? "Page")); };

export const SHOW_ACTIONS: readonly ActionRow[] = [
  { line: "show", name: "Go", key: "Space", ...onStack(({ id, timing }, { runsOf }) => (timing === "Chase" && runsOf(id) ? "It goes to the next cue by itself" : undefined), (stack, { go }) => go(stack)) },
  { line: "show", name: "Back", key: "Z", ...onStack(({ id, timing }, { runsOf }) => (timing === "Chase" ? "Set Next cue to Go in Button settings" : runsOf(id) ? undefined : "It does not play"), (stack, { back }) => back(stack)) },
  { line: "show", name: "Stop", key: "X", ...onStack(({ id }, { runsOf }) => (runsOf(id) ? undefined : "It does not play"), ({ id }, { stop }) => stop(id)) },
  { line: "show", name: "Rename", key: "W", ...onStack(() => undefined, ({ id }, { setNaming }) => setNaming(id)) },
  { line: "show", name: "Move", key: "M", ...onStack(() => undefined, ({ id }, { moving, setMoving }) => setMoving(moving() === undefined ? id : undefined)), isOn: (desk) => of(desk).moving() !== undefined },
  {
    line: "show", name: "Remove", key: "⌫", last: true, on: "own",
    off: (desk) => { const show = of(desk); const at = show.cell(); return at && show.controlAt(at) ? undefined : !show.stack() ? NONE : played(show) ? "You played this button. Right-click it first" : undefined; },
    does: (desk) => { const show = of(desk); const at = show.cell(); const stack = show.stack(); if (stack) void show.remove(stack.id); else if (at) void show.removeControl(at); },
  },
];
