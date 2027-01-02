// The frame: the control that has the keyboard of the browser. Where it is, and where a key takes it.
// This file knows only the page. A part is 1 stop of Tab: the line at the top, a widget of the layout, the dock, or a bar over them. Its things are its controls, and the options of its lists and tables.
import { nextCell, openName } from "../kit/cells.ts";
import type { How } from "./selection";

const LAYOUT_PART = ".f-layout > .f-widget";
/** The start view, which lies over the layout, and its cards. */
const START = ".g-start";
const CARDS = ".g-ways";
/** In the order of Tab. The parts of 1 row go from the left to the right. */
const PARTS = [".f-top:not([data-editing])", ".f-edit", ".g-bar", ".f-again", START, `.f-collapsed, ${LAYOUT_PART}`, ".f-dock", ".f-over"] as const;
const PART = PARTS.join();
/** A thing in a list or in a table that he can select. */
export const OPTION = '[role="option"], tr[aria-selected]';
const LIST = '[role="listbox"], table';
/** What the keys do not go to: a widget in Edit layout, and a control that is only for the mouse because another key does the same. */
const OFF = "[inert], [data-mouse]";
const THING = `button, input, textarea, [role="slider"], [role="application"], [data-own], ${OPTION}`;

/** A text field. A slider, a check box and a colour box are no such field. */
export const isField = (element: Element): element is HTMLInputElement => element.matches('input:not([type="range"], [type="checkbox"], [type="color"]), textarea');
export const isOption = (element: Element) => element.matches(OPTION);
const isSelected = (element: Element) => isOption(element) && element.matches('[aria-selected="true"]');
export const isSlider = (element: Element) => element.matches('[role="slider"]');

export const isSearch = (element: Element) => element.matches('[type="search"]');

const thingsIn = (part: Element) => [...part.querySelectorAll<HTMLElement>(THING)].filter((thing) => thing.checkVisibility() && !thing.closest(OFF));
/** The selected thing of a list, else its first one. */
const optionIn = (things: readonly HTMLElement[]) => { const options = things.filter(isOption); return options.find(isSelected) ?? options[0]; };

const parts = () => PARTS.flatMap((row) => {
  const box = new Map([...document.querySelectorAll<HTMLElement>(row)].filter((part) => thingsIn(part).length > 0).map((part) => [part, part.getBoundingClientRect()]));
  return [...box].sort(([, a], [, b]) => a.left - b.left || a.top - b.top).map(([part]) => part);
});

/** An arrow: on which axis, and to its end or to its start. */
export interface Way {
  axis: "across" | "down";
  sign: 1 | -1;
}
/** The box of a thing as an arrow sees it: from `start` to `end` in its direction, and from `low` to `high` beside it. */
interface Span {
  start: number;
  end: number;
  low: number;
  high: number;
}
function spanOf(thing: Element, { axis, sign }: Way): Span {
  const { left, right, top, bottom } = thing.getBoundingClientRect();
  const [from, to, low, high] = axis === "down" ? [top, bottom, left, right] : [left, right, top, bottom];
  return sign > 0 ? { start: from, end: to, low, high } : { start: -to, end: -from, low, high };
}
/** 2 things are in 1 line when they share the half of the smaller one. */
const isBeside = (a: Span, b: Span) => 2 * (Math.min(a.high, b.high) - Math.max(a.low, b.low)) > Math.min(a.high - a.low, b.high - b.low);
const isAfter = (a: Span, b: Span) => a.start >= b.end - Math.min(a.end - a.start, b.end - b.start) / 2;
const least = <T>(list: readonly T[], of: (each: T) => number): T | undefined => list.reduce<T | undefined>((best, each) => (best === undefined || of(each) < of(best) ? each : best), undefined);

/** The nearest thing in the direction of the arrow. An arrow to the side stays in the line, and at its end it goes to the next line. */
function nearest(from: Element, things: readonly HTMLElement[], way: Way): HTMLElement | undefined {
  const here = spanOf(from, way);
  const ahead = things.filter((thing) => thing !== from).map((thing) => ({ thing, span: spanOf(thing, way) })).filter(({ span }) => isAfter(span, here) && (way.axis === "down" || isBeside(span, here)));
  const far = ({ start, low, high }: Span) => Math.max(0, start - here.end) + 2 * Math.max(0, low - here.high, here.low - high) + Math.abs(low + high - here.low - here.high) / 40;
  const found = least(ahead, ({ span }) => far(span))?.thing;
  if (found || way.axis === "down") return found;
  const down: Way = { axis: "down", sign: way.sign };
  const line = spanOf(from, down);
  const beyond = things.filter((thing) => isAfter(spanOf(thing, down), line));
  const next = least(beyond, (thing) => spanOf(thing, down).start);
  return next && least(beyond.filter((thing) => isBeside(spanOf(thing, way), spanOf(next, way))), (thing) => spanOf(thing, way).start);
}

/** Whether an arrow to the side moves only the caret in the text of a field. */
function staysInText({ value, selectionStart, selectionEnd }: HTMLInputElement, { axis, sign }: Way) {
  if (axis === "down" || value === "") return false;
  return selectionStart !== selectionEnd || selectionStart !== (sign > 0 ? value.length : 0);
}

/** `main`: the widget whose actions show. The frame starts there until he works in another one. */
export function createFrame(main: () => string | undefined) {
  /** The thing of each part that had the frame last. */
  const last = new WeakMap<Element, HTMLElement>();
  /** The widget of the layout where he worked last, with the keys or with the mouse. */
  let used: Element | undefined;
  const partOf = (thing: Element) => thing.closest(PART) ?? undefined;
  const usedPart = () => document.querySelector(START) ?? (used?.isConnected ? used : document.querySelector(`${LAYOUT_PART}[data-widget="${main()}"]`) ?? parts()[0]);
  const use = (at: Element) => { used = at.closest(LAYOUT_PART) ?? used; };
  /** The choice that he pressed last with the mouse, for example 1 speed of a group, or a thing with the attribute `data-choice`. The next arrow goes on from there. */
  let pressed: HTMLElement | undefined;
  /** A thing had the frame after the last press with the mouse. A field is no such thing: a press gives it the keyboard too. */
  let isFramed = false;

  /** The control with the frame. A control that got the keyboard with the mouse has none. */
  const at = () => { const { activeElement } = document; return activeElement instanceof HTMLElement && activeElement.matches(":focus-visible") ? activeElement : undefined; };
  /** Gives the frame to a thing. The text of a field is selected, so the next letter replaces it. */
  const go = (thing: HTMLElement | undefined) => {
    if (!thing) return;
    pressed = undefined;
    thing.focus();
    if (isField(thing)) thing.select();
    else isFramed = true;
    const part = partOf(thing);
    if (part) last.set(part, thing);
    use(thing);
  };
  /** Where the frame starts in a part: at the selected thing, else at the one that had it last, else at the first one of its list, else at the first one under the heading. */
  const startOf = (part: Element) => {
    const things = thingsIn(part);
    const before = last.get(part);
    return things.find(isSelected) ?? things.find((thing) => thing === before) ?? things.find(isOption) ?? things.find((thing) => thing.closest(`.f-body, ${CARDS}`)) ?? things[0];
  };

  /** Goes to the nearest thing. In a list it goes through the list first. False: the field with the frame uses the arrow. */
  const move = (way: Way): boolean => {
    const from = at() ?? (pressed?.checkVisibility() ? pressed : undefined);
    const part = (from && partOf(from)) ?? usedPart();
    if (!part) return false;
    if (from && isField(from) && staysInText(from, way)) return false;
    // In the empty name field of a cell, an arrow goes on from the cell.
    const cell = from && isField(from) && from.value === "" ? from.closest<HTMLElement>('[role="option"]') : null;
    const start = cell ?? from ?? startOf(part);
    if (!start || (!from && !isSelected(start))) { go(start); return true; }
    const things = thingsIn(part);
    // From a search, an arrow down goes into its list, which is under it.
    const found = isSearch(start) && way.axis === "down" && way.sign > 0 ? optionIn(things.filter((thing) => isAfter(spanOf(thing, way), spanOf(start, way)))) : undefined;
    if (found) { go(found); return true; }
    const list = start.closest(LIST);
    const inList = list ? nearest(start, things.filter((thing) => list.contains(thing) && isOption(thing) === isOption(start)), way) : undefined;
    // To the side, an option of another list in the same line comes before the next line of this list.
    const here = spanOf(start, way);
    const beside = list && way.axis === "across" && isOption(start) && !(inList && isBeside(spanOf(inList, way), here))
      ? things.filter((thing) => isOption(thing) && !list.contains(thing) && isBeside(spanOf(thing, way), here) && isAfter(spanOf(thing, way), here))
      : [];
    if (beside.length === 0 && (inList || (list && way.axis === "across"))) { go(inList); return true; }
    const to = nearest(start, beside.length > 0 ? beside : things, way);
    // From outside, a list starts at its selected thing. It can be out of view.
    const toList = to && isOption(to) && !list?.contains(to) ? to.closest(LIST) : null;
    go(toList ? optionIn(things.filter((thing) => toList.contains(thing))) : to);
    return true;
  };
  let how: How = "only";

  return {
    at, go,
    isFramed: () => isFramed,
    press: (on: Element) => { use(on); isFramed = false; pressed = on.closest<HTMLElement>('[role="radio"], [data-choice]') ?? undefined; },
    /** He works in the widget with this element now, also when a control of another one has the frame. */
    workIn: (element: Element | undefined) => { if (element) use(element); },
    /** The part where he worked last has this element. */
    isUsed: (element: Element | undefined) => element !== undefined && usedPart()?.contains(element) === true,
    /** Gives the frame to the widget where he worked last, when a thing had it. Never to a text field: there ⌘Z and the keys of the desk would not work. */
    back: () => { if (!isFramed) return; const part = usedPart(); const to = part && startOf(part); if (to && (!isField(to) || isSearch(to))) go(to); },
    /** The list beside a search field: the hit of its text, else its selected thing, else its first one. */
    optionBeside: (field: Element) => { const things = thingsIn(partOf(field) ?? field); return things.find((thing) => thing.matches("[data-hit]")) ?? optionIn(things); },
    /** From a cell of a table, to the next cell (`cells.ts`). Else to the next field or card of this part, else to the next part. */
    tab: (by: 1 | -1) => {
      const from = at();
      if (from && nextCell(from, by)) return;
      const list = parts();
      const here = list.findIndex((part) => from && part.contains(from));
      const cards = from?.closest(CARDS);
      const fields = cards ? thingsIn(cards) : !from || !isField(from) || here < 0 ? [] : thingsIn(list[here]!).filter(isField);
      const field = fields[fields.findIndex((each) => each === from) + by];
      if (field) return go(field);
      const next = here >= 0 ? list[(here + by + list.length) % list.length] : usedPart();
      if (next) go(startOf(next));
    },
    /** Opens the name of the row that has the frame. With no frame, that of the selected row of the part where he worked last. */
    openName: () => {
      const from = at();
      const row = from ?? usedPart()?.querySelector('tr[aria-selected="true"]');
      return row?.tagName === "TR" && openName(row);
    },
    arrow: (way: Way, shift: boolean): boolean => {
      how = shift ? "row" : "only";
      const isUsed = move(way);
      how = "only";
      return isUsed;
    },
    /** How a thing that gets the frame now is selected: Shift with an arrow selects the row from the last press to it. */
    how: () => how,
  };
}
