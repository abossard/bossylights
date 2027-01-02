// The actions of the page and of its cue stacks: 1 line for each widget that shows them. They work on the selected cues, else on the cue stack or the cell that the operator selected.
import { holdLetters } from "../fabric/ahead";
import type { ActionRow, FieldRow } from "../fabric/tables";
import { ALL } from "../fabric/things";
import type { Fabric } from "../fabric/store";
import { createCueLines } from "../fabric/cue-lines";
import { createCues } from "../fabric/today-cues";
import { createLibrary, keyOf } from "../fabric/today-library";
import { createShow, type Show } from "../fabric/today-show";
import { createUses, usedBy } from "../fabric/used";
import { EDIT_CUE, GO, nameOfCues, ORDER_ACTIONS, PLAY_ACTIONS } from "./cues-actions";
import { createCarried } from "./carried";
import { nameOfCue } from "./CueStack";
import { addItem, placeItem } from "./StackLibrary";

const NONE = "Right-click a button";
const of = (desk: Fabric) => desk.part(createShow);
const cuesOf = (desk: Fabric) => desk.part(createCues);
const linesOf = (desk: Fabric) => desk.part(createCueLines);
const played = (show: Show) => { const now = show.chosen(); return now !== undefined && "cell" in now && now.played === true; };

/** Remove takes the cue stack of the Library out of the show when neither cues nor a button are selected. */
const stackToRemove = (desk: Fabric) => (cuesOf(desk).picked().length === 0 && !of(desk).cell() ? of(desk).stack() : undefined);
/** It asks 1 time when the cue stack is on a page. */
function askStack(desk: Fabric, from = stackToRemove(desk)) {
  return !!from && of(desk).placesOf(from.id).length > 0;
}

export const fillPage = (desk: Fabric) => { void of(desk).fill(); };

/** What the actions work on. */
export const nameOfChosen = (desk: Fabric) => {
  const show = of(desk);
  const [cell, at, stack] = [show.cell(), show.free(), show.stack()];
  const name = cell ? show.nameOf(cell) : (stack?.name ?? (at ? `Column ${at[0]}, row ${at[1]}` : (show.page()?.name ?? "Page")));
  return [name, nameOfCues(desk)].filter(Boolean).join(", ");
};

/** A new empty cue after the selected ones, else after the last one: it looks like the cue before it. With values in the programmer, it is Record. With no cue stack, it is a new cue stack. */
export async function addNew(desk: Fabric) {
  const [show, { addAfter, cues, holds, picked, record }] = [of(desk), cuesOf(desk)];
  const cue = picked().at(-1) ?? cues().at(-1);
  if (holds()) return record();
  if (cue) return addAfter(cue);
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

const pickedOf = (desk: Fabric) => desk.part(createLibrary).picked();
/** A cue stack of the Library is used by its buttons. */
const buttonsOf = (desk: Fabric, stack: number) => usedBy(of(desk).placesOf(stack).length, "button");
/** The button that Remove of the Library takes: the selected one, when the thing did not come beside it. */
const buttonOf = (desk: Fabric) => (desk.part(createLibrary).isBeside() ? undefined : of(desk).cell());
/** The name of the selected row of the Library. */
export const nameOfPicked = (desk: Fabric) => { const item = pickedOf(desk); return !item ? "Library" : "stack" in item.what ? of(desk).stack()?.name ?? item.name : item.name; };
/** The cue stack of the selected row of the Library, or the group of it that has a name. */
const ownStack = (desk: Fabric) => { const item = pickedOf(desk); return item && "stack" in item.what ? of(desk).stack() : undefined; };
const ownGroup = (desk: Fabric) => { const group = pickedOf(desk)?.group; return group && group.id !== ALL.id ? group : undefined; };
const ownPalette = (desk: Fabric) => { const item = pickedOf(desk); return item?.part === "Palettes" ? item : undefined; };
const renamed = (desk: Fabric) => { const [cue] = cuesOf(desk).picked(); return ownStack(desk) && cue ? nameOfCue(cue) : nameOfPicked(desk); };
const removed = (desk: Fabric) => { const button = buttonOf(desk); return button ? of(desk).nameOf(button) : nameOfPicked(desk); };
const NO_ITEM = "Select an item in the Library";
/** Only a cue stack, a palette and a group change their name and go away here. */
const offOwn = (desk: Fabric, why: string) => (!pickedOf(desk) ? NO_ITEM : ownStack(desk) || ownPalette(desk) || ownGroup(desk) ? undefined : why);
const offAdd = (desk: Fabric) => (!pickedOf(desk) ? NO_ITEM : desk.isOpen("page") || desk.part(createCarried).hasTaker() ? undefined : "No place on this screen");

/** The actions of the Library. */
const LIBRARY_ACTIONS: readonly ActionRow[] = [
  { ...GO, line: "library" },
  { line: "library", name: "Add", key: "⏎", wide: 1.4, on: "own", isMain: (desk) => !!pickedOf(desk), off: offAdd, does: (desk) => addItem(desk, pickedOf(desk)!) },
  { line: "library", name: "Place", key: "P", on: "own", off: offAdd, does: (desk) => placeItem(desk, pickedOf(desk)!), isOn: (desk) => desk.part(createCarried).held() !== undefined, hint: "Click a cell, or Return" },
  {
    line: "library", name: "Rename", key: "W", wide: 0.9, on: "own",
    off: (desk) => offOwn(desk, "Name: fixed"),
    acts: renamed,
    does: (desk) => { const [group, palette] = [ownGroup(desk), ownPalette(desk)]; if (group) desk.setNaming(group); else if (palette) desk.part(createLibrary).setNaming(keyOf(palette)); else rename(desk); },
  },
  { ...EDIT_CUE, line: "library", off: (desk) => (!pickedOf(desk) ? NO_ITEM : ownStack(desk) ? EDIT_CUE.off(desk) : "Select a cue stack") },
  {
    line: "library", name: "Remove", key: "⌫", wide: 1.1, last: true, on: "own",
    acts: removed,
    // A selected button goes first, as on the line of the page: Add leaves the new button selected.
    off: (desk) => (buttonOf(desk) && pickedOf(desk) ? undefined : offOwn(desk, "Stays in the Library")),
    sub: (desk) => {
      if (buttonOf(desk)) return undefined;
      const [group, palette, stack] = [ownGroup(desk), ownPalette(desk), ownStack(desk)];
      if (group) return desk.part(createUses).group(group.id);
      return palette ? desk.part(createLibrary).used(palette) : stack && buttonsOf(desk, stack.id);
    },
    asks: (desk) => { if (buttonOf(desk)) return false; const group = ownGroup(desk); return group ? desk.cuesOf(group) > 0 : askStack(desk, ownStack(desk)); },
    does: (desk) => { const [button, group, palette, stack] = [buttonOf(desk), ownGroup(desk), ownPalette(desk), ownStack(desk)]; if (button) void of(desk).remove(button); else if (group) void desk.change([{ Remove: group }]); else if (palette) desk.part(createLibrary).remove(palette); else if (stack) void of(desk).removeStack(stack.id); },
  },
];

export const SHOW_ACTIONS: readonly (ActionRow | FieldRow)[] = [
  ...LIBRARY_ACTIONS,
  ...PLAY_ACTIONS,
  { line: "show", name: "New cue", key: "N", wide: 1.3, on: "own", called: (desk) => (of(desk).stack() ? "New cue" : "New cue stack"), off: () => undefined, does: (desk) => void addNew(desk) },
  {
    line: "show", name: "Rename", key: "W", on: "own",
    off: (desk) => (cuesOf(desk).picked().length > 1 ? "Select 1 cue" : of(desk).cell()?.control !== undefined ? "Control: name is fixed" : of(desk).stack() || desk.isOpen("page") ? undefined : NONE), does: rename,
    sub: (desk) => { const [cue, ...more] = cuesOf(desk).picked(); return cue ? (more.length === 0 ? nameOfCue(cue) : undefined) : of(desk).stack() ? undefined : of(desk).page()?.name; },
  },
  ...ORDER_ACTIONS,
  { line: "show", name: "Move", key: "M", wide: 0.8, on: "own", off: (desk) => (of(desk).moving() || of(desk).cell() ? undefined : NONE), does: (desk) => { const { cell, moving, setMoving } = of(desk); setMoving(moving() ? undefined : cell()); }, isOn: (desk) => of(desk).moving() !== undefined },
  { line: "show", name: "End Move", key: "Esc", keyOnly: true, on: "own", off: (desk) => (of(desk).moving() ? undefined : NONE), does: (desk) => of(desk).setMoving(undefined) },
  { line: "show", name: "Next page", key: "Page Down", keyOnly: true, on: "own", off: () => undefined, does: (desk) => { const { number, showPage } = of(desk); showPage(number() + 1); } },
  { line: "show", name: "Previous page", key: "Page Up", keyOnly: true, on: "own", off: () => undefined, does: (desk) => { const { number, showPage } = of(desk); showPage(number() - 1); } },
  { line: "show", name: "Fill the page", key: "⌘F", wide: 1.1, on: "own", off: (desk) => of(desk).fillOff(), sub: (desk) => of(desk).fillSays(), does: fillPage },
  {
    line: "show", name: "Remove", key: "⌫", wide: 1.1, last: true, on: "own",
    called: (desk) => (linesOf(desk).inLines() ? (linesOf(desk).marked().length > 1 ? "Remove lines" : "Remove line") : cuesOf(desk).picked().length > 0 ? "Remove cue" : "Remove"),
    off: (desk) => { const show = of(desk); return linesOf(desk).inLines() ? (linesOf(desk).marked().length > 0 ? undefined : "Select a line of the cue") : cuesOf(desk).picked().length > 0 ? undefined : !show.chosen() || show.free() ? NONE : played(show) ? "Right-click the button, then Remove" : undefined; },
    sub: (desk) => { const from = linesOf(desk).inLines() ? undefined : stackToRemove(desk); return from && buttonsOf(desk, from.id); },
    asks: (desk) => !linesOf(desk).inLines() && askStack(desk), does: (desk) => (linesOf(desk).inLines() ? void linesOf(desk).remove() : removeChosen(desk)),
  },
];
