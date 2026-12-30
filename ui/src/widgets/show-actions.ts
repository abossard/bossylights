// The actions of the page and of its cue stacks: 1 line for each widget that shows them. They work on the selected cues, else on the cue stack or the cell that the operator selected.
import { holdLetters } from "../fabric/ahead";
import type { ActionRow } from "../fabric/tables";
import type { Fabric } from "../fabric/store";
import { createCues } from "../fabric/today-cues";
import { createShow, type Show } from "../fabric/today-show";
import { nameOfCues, ORDER_ACTIONS, PLAY_ACTIONS } from "./cues-actions";
import { nameOfCue } from "./CueStack";

const NONE = "Right-click a button first";
const of = (desk: Fabric) => desk.part(createShow);
const cuesOf = (desk: Fabric) => desk.part(createCues);
const played = (show: Show) => { const now = show.chosen(); return now !== undefined && "cell" in now && now.played === true; };

/** Remove takes the cue stack of the Library out of the show when neither cues nor a button are selected. */
const stackToRemove = (desk: Fabric) => (cuesOf(desk).picked().length === 0 && !of(desk).cell() ? of(desk).stack() : undefined);
/** It asks 1 time when the cue stack is on a page. */
function askStack(desk: Fabric) {
  const from = stackToRemove(desk);
  const count = from ? of(desk).placesOf(from.id).length : 0;
  return from && count > 0 ? `${from.name} is on ${count} ${count === 1 ? "button" : "buttons"} of the pages. Click Remove again` : undefined;
}

export const fillPage = (desk: Fabric) => { void of(desk).fill(); };

/** What the actions work on. */
export const nameOfChosen = (desk: Fabric) => {
  const show = of(desk);
  const [cell, at, stack] = [show.cell(), show.free(), show.stack()];
  const name = cell ? show.nameOf(cell) : (stack?.name ?? (at ? `Column ${at[0]}, row ${at[1]}` : (show.page()?.name ?? "Page")));
  return [name, nameOfCues(desk)].filter(Boolean).join(", ");
};

/** A new cue after the selected ones, else after the last one, with the light of the cue before it. With values in the programmer, it is Record. With no cue stack, it is a new cue stack. */
async function addNew(desk: Fabric) {
  const [show, { copy, cues, holds, picked, record }] = [of(desk), cuesOf(desk)];
  const cue = picked().at(-1) ?? cues().at(-1);
  if (holds()) return record();
  if (cue) return copy(cue);
  // The name opens on the new button, so only with the widget Page are the letters for it.
  const drop = desk.isOpen("page") ? holdLetters() : undefined;
  const id = await show.addStack("", show.free());
  show.setNaming(id);
  if (id === undefined) drop?.();
}
/** The name of the selected cue is open, else the one of the cue stack, on its button or in the widget Cue stack, else the one of the page. */
function rename(desk: Fabric) {
  const [{ cell, page, setNaming, setNamingPage, stack }, cues] = [of(desk), cuesOf(desk)];
  const [cue] = cues.picked();
  const button = cell();
  if (!cue && !stack()) return setNamingPage(page()?.id);
  if (!cue && button && desk.isOpen("page")) return setNaming(button.id);
  desk.goTo("cues");
  cues.setNaming(cue?.id ?? "stack");
}
function removeChosen(desk: Fabric) {
  const [{ cell, remove, removeStack }, { picked, remove: removeCues }, from] = [of(desk), cuesOf(desk), stackToRemove(desk)];
  const [button, cues] = [cell(), picked()];
  if (cues.length > 0) void removeCues(cues);
  else if (button) void remove(button);
  else if (from) void removeStack(from.id);
}

export const SHOW_ACTIONS: readonly ActionRow[] = [
  ...PLAY_ACTIONS,
  { line: "show", name: "New cue", key: "N", wide: 1.3, on: "own", called: (desk) => (of(desk).stack() ? "New cue" : "New cue stack"), off: () => undefined, does: (desk) => void addNew(desk) },
  {
    line: "show", name: "Rename", key: "W", on: "own",
    off: (desk) => (cuesOf(desk).picked().length > 1 ? "Select 1 cue" : of(desk).cell()?.control !== undefined ? "You cannot rename a control" : of(desk).stack() || desk.isOpen("page") ? undefined : NONE), does: rename,
    sub: (desk) => { const [cue, ...more] = cuesOf(desk).picked(); return cue ? (more.length === 0 ? nameOfCue(cue) : undefined) : of(desk).stack() ? undefined : of(desk).page()?.name; },
  },
  ...ORDER_ACTIONS,
  { line: "show", name: "Move", key: "M", wide: 0.8, on: "own", off: (desk) => (of(desk).cell() ? undefined : NONE), does: (desk) => { const { cell, moving, setMoving } = of(desk); setMoving(moving() ? undefined : cell()); }, isOn: (desk) => of(desk).moving() !== undefined },
  { line: "show", name: "Next page", key: "Page Down", keyOnly: true, on: "own", off: () => undefined, does: (desk) => { const { number, showPage } = of(desk); showPage(number() + 1); } },
  { line: "show", name: "Previous page", key: "Page Up", keyOnly: true, on: "own", off: () => undefined, does: (desk) => { const { number, showPage } = of(desk); showPage(number() - 1); } },
  { line: "show", name: "Fill the page", key: "⌘F", wide: 1.1, on: "own", off: (desk) => (of(desk).isFull() ? "The page is full" : undefined), does: fillPage },
  {
    line: "show", name: "Remove", key: "⌫", wide: 1.1, last: true, on: "own",
    called: (desk) => (cuesOf(desk).picked().length > 0 ? "Remove cue" : "Remove"),
    off: (desk) => { const show = of(desk); return cuesOf(desk).picked().length > 0 ? undefined : !show.chosen() || show.free() ? NONE : played(show) ? "Right-click the button to select it. Then click Remove." : undefined; },
    asks: askStack, does: removeChosen,
  },
];
