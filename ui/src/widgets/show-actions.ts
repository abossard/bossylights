// The actions of the layout Show: they work on the cue stack or on the cell that the operator selected on the page.
import type { ActionRow } from "../fabric/tables";
import type { Fabric } from "../fabric/store";
import { createFx } from "../fabric/today-fx";
import { createShow, type Show, type Stack } from "../fabric/today-show";

const NONE = "Right-click a button first";
const of = (desk: Fabric) => desk.part(createShow);
/** An action of a cue stack. `off` says why the selected one cannot do it now. */
const onStack = (off: (stack: Stack, show: Show) => string | undefined, does: (stack: Stack, show: Show) => unknown) => ({
  on: "own" as const,
  off: (desk: Fabric) => { const show = of(desk); const stack = show.stack(); return stack ? off(stack, show) : NONE; },
  does: (desk: Fabric) => { const show = of(desk); const stack = show.stack(); if (stack) does(stack, show); },
});
const played = (show: Show) => { const now = show.chosen(); return now !== undefined && "cell" in now && now.played === true; };

/** The cue stack that Remove takes out of the show after 1 more press. */
let asked: number | undefined;
/** Removes a cue stack of the Library from the show. It asks 1 time when the cue stack is on a page. */
function removeStack(desk: Fabric, { id, name }: Stack) {
  const { placesOf, removeStack: remove } = of(desk);
  const count = placesOf(id).length;
  if (count > 0 && asked !== id) {
    asked = id;
    return desk.say(`${name} is on ${count} ${count === 1 ? "button" : "buttons"} of the pages. Press Remove again`);
  }
  asked = undefined;
  void remove(id);
}

/** The FX that Fill the page uses, by the names of their scripts. */
const FILLS = ["Hue Rainbow", "Hue Gradient", "Hue Random Flash"];
export const fillPage = (desk: Fabric) => { void of(desk).fill(desk.part(createFx).scripts().filter(({ name }) => FILLS.includes(name))); };

/** What the actions work on. */
export const nameOfChosen = (desk: Fabric) => { const show = of(desk); const [cell, at] = [show.cell(), show.free()]; return cell ? show.nameOf(cell) : (show.stack()?.name ?? (at ? `Column ${at[0]}, row ${at[1]}` : (show.page()?.name ?? "Page"))); };

export const SHOW_ACTIONS: readonly ActionRow[] = [
  { line: "show", name: "Go", key: "Space", ...onStack(({ id, timing }, { runsOf }) => (timing === "Chase" && runsOf(id) ? "It goes to the next cue by itself" : undefined), (stack, { go }) => go(stack)) },
  { line: "show", name: "Back", key: "Z", ...onStack(({ id, timing }, { runsOf }) => (timing === "Chase" ? "Set Next cue to Go in Button settings" : runsOf(id) ? undefined : "It does not play"), (stack, { back }) => back(stack)) },
  { line: "show", name: "Stop", key: "X", ...onStack(({ id }, { runsOf }) => (runsOf(id) ? undefined : "It does not play"), ({ id }, { stop }) => stop(id)) },
  { line: "show", name: "New cue stack", key: "N", on: "own", off: () => undefined, does: async (desk) => { const show = of(desk); show.setNaming(await show.addStack("", show.free())); } },
  { line: "show", name: "Rename", key: "W", ...onStack((_, show) => (show.cell() ? undefined : NONE), (_, { cell, setNaming }) => setNaming(cell()?.id)) },
  { line: "show", name: "Move", key: "M", on: "own", off: (desk) => (of(desk).cell() ? undefined : NONE), does: (desk) => { const { cell, moving, setMoving } = of(desk); setMoving(moving() ? undefined : cell()); }, isOn: (desk) => of(desk).moving() !== undefined },
  { line: "show", name: "Fill the page", key: "⌘F", on: "own", off: (desk) => (of(desk).isFull() ? "The page is full" : undefined), does: fillPage },
  {
    line: "show", name: "Remove", key: "⌫", last: true, on: "own",
    off: (desk) => { const show = of(desk); return !show.chosen() || show.free() ? NONE : played(show) ? "You played this button. Right-click it first" : undefined; },
    does: (desk) => { const show = of(desk); const [cell, stack] = [show.cell(), show.stack()]; if (cell) void show.remove(cell); else if (stack) removeStack(desk, stack); },
  },
];
