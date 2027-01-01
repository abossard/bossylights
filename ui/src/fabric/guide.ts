// The guides: which way he goes, at which step he is, and where the control of this step is on the screen. The steps are data in `widgets/guides.ts`. A guide never presses for him.
import { createEffect, createMemo, createSignal, on, onCleanup, untrack } from "solid-js";
import type { Engine } from "../engine";
import type { Fact } from "../kit/index";
import type { Edit } from "./edit";
import type { Layouts } from "./layouts";
import type { Fabric } from "./store";
import type { Tables } from "./tables";
import { createStartRecord } from "./today-guides";

/** A tab and a radio button are `button` elements, and no `button` of a step: a pattern for any name does not match them. */
const ROLES = { button: ':is(button:not([role="radio"], [role="tab"]), [role="button"])', option: '[role="option"]', slider: '[role="slider"]', combobox: '[role="combobox"]', textbox: "input", radio: '[role="radio"]', img: '[role="img"]' } as const;

/** Where a control is: the button of the first layout that has a widget, the strip of a collapsed widget, an action of the line of a widget, a row of the menu File or its button, the button of a widget of the dock, or a thing in a widget with its role and its name, while he can use it. Without a name it is the first one. `within`: only in the part of the widget with this name. `on`: only a control that is on. `part`: only this part of the thing gets the mark, as [left, top, width, height] from 0 to 1. */
export type Place =
  | { opens: string }
  | { strip: string }
  | { widget: string; action: string }
  | { file: string }
  | { dock: string }
  | { widget: string; within?: string; role: keyof typeof ROLES; name?: string | RegExp; last?: true; on?: true; part?: readonly [number, number, number, number] };
/** What a step says or marks. A function reads it from the show and the desk as they are now. */
type Of<T> = T | ((desk: Fabric) => T);

/** What he made, selected or pressed in a step, by the ids. */
export interface Used { stacks?: readonly number[]; fixtures?: readonly number[] }
/** What a step can ask. `before` is what its `before` gave at its start, and `from` is what the `from` of its guide gave at the start of the guide. */
export interface Asks { desk: Fabric; before: unknown; from: unknown; shows: (place: Place) => boolean }
export interface Step {
  /** What the control does, in 1 sentence. */
  say: Of<string>;
  /** The control. A second list is the place where a drag ends. In each list, the first control that is on the screen gets the mark. */
  at: Of<readonly Place[]>;
  to?: Of<readonly Place[]>;
  /** The word at the mark. Left out: Type at a field, Drag this at the start of a drag, else Click. */
  word?: string;
  /** What he can do when the control is not there. */
  none?: Of<string>;
  /** What the guide does at the start of the step, so that he sees the control. */
  start?: (desk: Fabric) => void;
  before?: (desk: Fabric) => unknown;
  done: (asks: Asks) => boolean;
  /** What he made, selected or pressed in this step. The guide asks when he did it, and its end checks only that. */
  uses?: (asks: Pick<Asks, "desk" | "before">) => Used;
  /** It made a thing of the show: when Undo takes it away, the guide goes back to this step. */
  keep?: true;
  /** It can open another show: the guide goes on there. */
  leaves?: true;
  /** What this step needs before it. While it is not done, the window shows it in place of this step, for example Record again after Escape. */
  first?: Step;
}
/** What keeps a lamp dark at the end of a guide: the thing, what is wrong, its facts, the step that corrects it and the control of this step. */
export interface Missing { thing: string; wrong: string; facts: readonly Fact[]; say: string; at: readonly Place[]; to?: readonly Place[] }
/** A way to start. `gives` is its result, `end` is what he has then, `say` is what he does then, and `next` are other ways that use it. A way that says at its end that a lamp shows something asks `missing` first. An advanced way has its own group. `from` is data that stays when the guide goes on in another show. */
export interface Way { id: string; name: string; gives: string; steps: readonly Step[]; end?: readonly Fact[] | ((desk: Fabric, used: readonly Used[]) => readonly Fact[]); say?: string; missing?: (desk: Fabric, used: readonly Used[]) => Missing | undefined; next: readonly string[]; advanced?: true; from?: (desk: Fabric) => unknown }

/** The steps that he did, each with what he used in it. */
type Did = ReadonlyMap<number, Used>;
/** The guide of now. `waits`: he does something else. */
type Now = { from: unknown } & ({ is: "step"; way: Way; step: number; before: unknown; did: Did; waits: boolean } | { is: "end"; way: Way; did: Did });
interface Mark { word: string; box: DOMRect; isField: boolean }

/** A guide that opened another show. The window makes a new desk for each show. */
let carried: Now | undefined;

const read = <T extends string | readonly Place[]>(of: Of<T>, desk: Fabric): T => (typeof of === "function" ? of(desk) : of);
const nameOf = (element: Element) => (element.getAttribute("aria-label") ?? (element.getAttribute("aria-labelledby")?.split(" ").map((id) => document.getElementById(id)?.textContent).join(" ") || element.textContent) ?? "").trim();
/** The box of an element, or of a part of it. */
const boxOf = (element: Element, [left, top, width, height]: readonly [number, number, number, number] = [0, 0, 1, 1]) => { const box = element.getBoundingClientRect(); return new DOMRect(box.x + left * box.width, box.y + top * box.height, width * box.width, height * box.height); };
const isSame = (was: readonly Mark[], now: readonly Mark[]) => was.length === now.length && was.every(({ word, box }, at) => word === now[at]!.word && (["x", "y", "width", "height"] as const).every((side) => box[side] === now[at]!.box[side]));
const find = (selector: string, name?: string | RegExp, last = false) => {
  const all = [...document.querySelectorAll<HTMLElement>(selector)].filter((each) => each.checkVisibility() && (name === undefined || (typeof name === "string" ? nameOf(each) === name : name.test(nameOf(each)))));
  return all.at(last ? -1 : 0);
};

/** Whether the middle of an element is in view: a list that scrolled it away cuts it off, and then a mark on it would be on something else. */
function isSeen(element: Element) {
  const { x, y, width, height } = element.getBoundingClientRect();
  const [across, down] = [x + width / 2, y + height / 2];
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (getComputedStyle(box).overflowY === "visible") continue;
    const { left, right, top, bottom } = box.getBoundingClientRect();
    if (across < left || across > right || down < top || down > bottom) return false;
  }
  return true;
}

export function createGuide(engine: Engine, desk: { fabric: Fabric; tables: Tables; layouts: Layouts; edit: Edit }) {
  const { edit, fabric, layouts, tables } = desk;
  const record = createStartRecord(engine);
  const [isAsked, setAsked] = createSignal(false);
  const [now, setNow] = createSignal<Now>();
  const [marks, setMarks] = createSignal<readonly Mark[]>([], { equals: isSame });
  /** A control of this step is not on the screen. */
  const [isLost, setLost] = createSignal(false);
  /** What the step says while a search or a filter hides its control. */
  const [covered, setCovered] = createSignal<string>();

  const isOpen = createMemo(() => !edit.editing() && (isAsked() || record.isOffered()));
  const close = () => { if (!untrack(isOpen)) return false; setAsked(false); record.see(); return true; };
  // He selects a layout: he works already.
  createEffect(on(layouts.chosen, close, { defer: true }));

  // A desk of a show that has no name yet goes again in a moment: the guide waits for the next one.
  if (engine.picture()?.show_name) {
    if (carried && !record.isFresh()) setNow(carried);
    carried = undefined;
    onCleanup(() => { const at = now(); carried = at?.is === "step" && at.way.steps[at.step]!.leaves ? at : undefined; });
  }

  const elementAt = (place: Place): HTMLElement | undefined => {
    if ("opens" in place) { const row = layouts.list().find(({ layout }) => layout.widgets.some(({ widget }) => widget === place.opens)); return row && find(".f-layouts button", row.name); }
    if ("strip" in place) return find(".f-collapsed button", `Expand ${edit.nameOf(place.strip)}`);
    if ("file" in place) return find(".f-file button:not([aria-disabled])", place.file);
    if ("dock" in place) return find(`[data-widget="${place.dock}"] button:not([aria-disabled])`);
    if ("action" in place) { const line = tables.widgets[place.widget]?.line; return line && find(`.f-actions [data-line="${line}"][data-action="${place.action}"] button`); }
    return find(`.f-layout [data-widget="${place.widget}"] ${place.within ? `[aria-label="${place.within}"] ` : ""}${ROLES[place.role]}:not([aria-disabled])${place.on ? '[aria-checked="true"]' : ""}`, place.name, place.last);
  };
  const first = (places: readonly Place[]) => { for (const place of places) { const element = elementAt(place); if (element) return { element, part: "part" in place ? place.part : undefined, isField: "role" in place && place.role === "textbox" }; } return undefined; };
  /** The search or the filter of the widget of a place that is not on the screen: it can hide the control. The fixture library keeps its Kind, because a guide asks to select it. */
  const hiding = (place: Place) => {
    if (!("role" in place)) return undefined;
    const [inWidget, name] = [`.f-layout [data-widget="${place.widget}"]`, edit.nameOf(place.widget)];
    const search = find(`${inWidget} input[type="search"]`);
    if (search instanceof HTMLInputElement && search.value.trim()) return { element: search, word: "Delete", say: `Delete the search text in ${name}.` };
    const filter = place.widget === "library" ? undefined : find(`${inWidget} .w-kinds-buttons [role="radio"][aria-checked="false"]`, "All") ?? find(`${inWidget} .w-kinds-list [role="combobox"]`, /(?<! All)$/);
    return filter && { element: filter, word: "Click", say: `Select All in ${name}.` };
  };
  const isDone = ({ done }: Step, before: unknown) => done({ desk: fabric, before, from: untrack(now)?.from, shows: (place) => elementAt(place) !== undefined });
  /** What the window shows at a step: the step, or what it needs first. */
  const shownOf = (step: Step) => (step.first && !isDone(step.first, undefined) ? step.first : step);

  /** Goes to a step, or after the last one to the end. */
  const go = (way: Way, step: number, did: Did = new Map(), from = untrack(now)?.from) => {
    setMarks([]);
    setLost(false);
    setCovered(undefined);
    const next = way.steps[step];
    untrack(() => next?.start?.(fabric));
    if (next) return setNow({ is: "step", way, step, before: next.before?.(fabric), did, from, waits: false });
    if (did.size === way.steps.length) record.finish(way.id);
    return setNow({ is: "end", way, did, from });
  };
  /** The controls that the window scrolled into view. It does this 1 time for each, so he can scroll away. */
  let scrolled: readonly Element[] = [];
  /** What is missing at the end of a guide, also when he skipped a step. */
  const missing = () => { const at = now(); return at?.is === "end" ? at.way.missing?.(fabric, [...at.did.values()]) : undefined; };
  /** Puts the marks on the controls of a step, or of what is missing at the end. */
  const mark = (shown: { at: Of<readonly Place[]>; to?: Of<readonly Place[]>; word?: string }) => {
    const lists = [read(shown.at, fabric), ...(shown.to ? [read(shown.to, fabric)] : [])];
    const found = lists.map(first);
    const cover = lists.flatMap((places, index) => (found[index] ? [] : places)).map(hiding).find((each) => each !== undefined);
    setLost(found.includes(undefined));
    setCovered(cover?.say);
    const wanted = cover ? [{ ...cover, part: undefined, isField: false }] : found.map((each) => each && { ...each, word: undefined });
    const all = wanted.filter((each) => each !== undefined);
    const isWhole = all.length === wanted.length;
    if (isWhole && all.some(({ element }, index) => scrolled[index] !== element)) { scrolled = all.map(({ element }) => element); for (const element of scrolled) element.scrollIntoView({ block: "nearest", inline: "nearest" }); }
    setMarks(!isWhole || !all.every(({ element }) => isSeen(element)) ? [] : all.map(({ element, part, isField, word }, index) => ({ word: word ?? (index > 0 ? "Drop here" : shown.word ?? (shown.to ? "Drag this" : isField ? "Type" : "Click")), box: boxOf(element, part), isField })));
  };
  const look = () => {
    const at = now();
    if (!at || isOpen() || !engine.ready()) { setMarks([]); return; }
    if (at.is === "end") { const fix = missing(); if (fix) mark(fix); else setMarks([]); return; }
    const { way, step, before, did } = at;
    const back = way.steps.findIndex((each, index) => index < step && each.keep && did.has(index) && !isDone(each, undefined));
    if (back >= 0) return void go(way, back, new Map([...did].filter(([each]) => each < back)));
    const here = way.steps[step]!;
    // What a step makes can come later than the sign that he did it, for example the new group after its open name.
    if (isDone(here, before) && (!here.keep || isDone(here, undefined))) return void go(way, step + 1, new Map(did).set(step, here.uses?.({ desk: fabric, before }) ?? {}));
    mark(shownOf(here));
  };
  createEffect(look);
  // The control of a step can come or move later, so the window looks again when the page changes. It does so only while a guide can have a mark.
  const runs = createMemo(() => { const at = now(); return at?.is === "step" || at?.way.missing !== undefined; });
  createEffect(() => {
    if (!runs()) return;
    const again = () => untrack(look);
    const changes = new MutationObserver(again);
    changes.observe(document.body, { subtree: true, childList: true, attributeFilter: ["style", "aria-disabled", "aria-expanded", "aria-label"] });
    window.addEventListener("scroll", again, true);
    window.addEventListener("resize", again);
    // A list can give its rows another height when it draws them, and no event says so: the window looks again after the next frame, until the marks stay.
    createEffect(on(marks, () => { requestAnimationFrame(() => requestAnimationFrame(again)); }));
    onCleanup(() => { changes.disconnect(); window.removeEventListener("scroll", again, true); window.removeEventListener("resize", again); });
  });
  /** A press beside the marks is his own work: the guide waits, and says so. A press in a text field or in an open list is not, he types or selects there what a step asks. */
  const pressed = ({ target, clientX: x, clientY: y }: PointerEvent) => {
    const at = now();
    if (at?.is !== "step" || isOpen() || !(target instanceof Element) || target.closest(".g-bar, .f-guides, input, .k-list-options")) return;
    const isOn = marks().some(({ box }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom);
    if (isOn === at.waits) setNow({ ...at, waits: !isOn });
  };
  window.addEventListener("pointerdown", pressed, true);
  onCleanup(() => window.removeEventListener("pointerdown", pressed, true));

  /** The widget with the control of this step, while the layout does not show it. */
  const hidden = () => {
    const at = now();
    if (at?.is !== "step" || !isLost()) return undefined;
    const { at: from, to = [] } = shownOf(at.way.steps[at.step]!);
    return [...read(from, fabric), ...read(to, fabric)].flatMap((place) => ("widget" in place && !fabric.isOpen(place.widget) ? [place.widget] : []))[0];
  };
  return {
    ways: tables.guides, isDone: record.isDone, now, marks, missing,
    /** He is at the end, and he skipped a step. */
    isSkipped: () => { const at = now(); return at?.is === "end" && at.did.size < at.way.steps.length; },
    isOpen, close,
    /** The start view closes for the first time in a new show. */
    isFirst: record.isOffered,
    /** The show has nothing in it. */
    isFresh: record.isFresh,
    open: () => { setAsked(true); if (now()?.is === "end") setNow(undefined); },
    start: (id: string) => { const way = tables.guides.find((each) => each.id === id); close(); if (way) go(way, 0, new Map(), way.from?.(fabric)); },
    leave: () => setNow(undefined),
    /** He goes on without this step. */
    skipStep: () => { const at = now(); if (at?.is === "step") go(at.way, at.step + 1, at.did); },
    /** What the step says. */
    says: () => {
      const at = now();
      if (at?.is !== "step") return "";
      const { say, none } = shownOf(at.way.steps[at.step]!);
      const widget = hidden();
      if (widget) return `Click Show me (${edit.nameOf(widget)}).`;
      return covered() ?? read(isLost() && none ? none : say, fabric);
    },
    /** What he has at the end. */
    ends: () => { const at = now(); if (at?.is !== "end") return []; const { end = [] } = at.way; return typeof end === "function" ? end(fabric, [...at.did.values()]) : end; },
    /** Shows the widget with the control of this step. */
    showWidget: () => { const widget = hidden(); if (widget) fabric.goTo(widget); },
    isHidden: () => hidden() !== undefined,
  };
}
export type Guide = ReturnType<typeof createGuide>;
