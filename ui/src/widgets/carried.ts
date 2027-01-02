// The button or the control that the operator drags over the page, and the cell under the mouse.
import { createEffect, createSignal, onCleanup } from "solid-js";
import type { Engine } from "../engine";
import type { GridCell, MappingAction } from "../engine-api";
import { listen } from "../fabric/drag";
import type { Fabric } from "../fabric/store";
import type { Added } from "../fabric/today-show";
import type { ExecuteControl } from "../picture";

/** `stack`: it is this cue stack. `detail`: a second line of the label. `x` and `y`: the mouse in the window. `to`: the free cell under it. */
export interface Carried {
  name: string;
  stack?: number | undefined;
  detail?: string | undefined;
  x: number;
  y: number;
  to: GridCell | undefined;
}

/** What a drop gives to another place: a cue stack, also the one that the engine makes for a palette, a gobo or an FX, a control such as Go, or a function that only a controller has. */
export type Dropped = { stack: number } | { control: ExecuteControl["control"] } | { action: MappingAction };
/** What a drop does at a place. A place with `itself`, a cue, takes a palette, a gobo or an FX as it is and not as the cue stack of it. */
export type Take = ((what: Dropped) => void) & { itself?: (what: Extract<Added, { source: unknown }>) => void };
/** Another place where a thing of the Library can go, for example a phase of a song. It hears where the mouse is, and then that the drag ends. When the mouse is over it, it gives what a drop does there. */
export interface Taker {
  /** Its places, as in "Put Red on a phase". */
  places: readonly string[];
  over: (event: PointerEvent) => void;
  end: () => Take | undefined;
  /** What the thing does at the free place that he selected. `orNext`: with no such place, at the next free one. `isAdd`: a double press or Enter. */
  place?: (orNext: boolean, isAdd: boolean) => Take | undefined;
  /** It also takes controls. */
  controls?: true;
  /** Whether it is on the screen now. */
  isOpen: () => boolean;
}

/** What the Library says while a widget takes each press: `words` above the list, and `mark` on each thing that goes there. `stack`: the thing is this cue stack. With no `mark`, a press puts the thing nowhere. */
export interface Aim {
  words: string;
  mark?: ((stack: number | undefined) => "+" | "✓") | undefined;
}

/** A thing that he holds after Place. `put` puts it where the mouse is, or on a cell of the page, and says whether a place there took it. */
export interface Held {
  thing: { name: string; stack?: number | undefined };
  isControl: boolean;
  onPage: boolean;
  put: (at: PointerEvent | GridCell) => boolean;
}

const oneOf = new Intl.ListFormat("en-GB", { type: "disjunction" });

export function createCarried(_engine: Engine, desk: Pick<Fabric, "say">) {
  const [carried, setCarried] = createSignal<Carried>();
  const takers = new Set<Taker>();
  /** The thing goes with the mouse, and each place that can take it hears where it is. */
  const carry = (event: PointerEvent, thing: { name: string; stack?: number | undefined; detail?: string; to?: GridCell | undefined }, isControl = false) => {
    setCarried({ to: undefined, ...thing, x: event.clientX, y: event.clientY });
    for (const taker of takers) if (!isControl || taker.controls) taker.over(event);
  };
  /** The drag ends. It gives what a drop does at the place under the mouse, when a place takes the thing. */
  const land = () => { setCarried(undefined); return [...takers].map((taker) => taker.end()).find((take) => take); };
  /** The same, and at a wrong place the desk says where the thing goes. `isControl`: as in `carry`. `onPage`: it also goes on a cell of the page. */
  const drop = ({ isControl = false, onPage = false } = {}) => {
    const now = carried();
    const take = land();
    if (take || !now || now.to) return take;
    const places = [...(onPage && document.querySelector("[data-cell]") ? ["a cell of the page"] : []), ...[...takers].filter((taker) => taker.isOpen() && (!isControl || taker.controls)).flatMap((taker) => taker.places)];
    desk.say(places.length > 0 ? `${now.name}: click ${oneOf.format(places)}` : "No place on this screen");
    return undefined;
  };
  /** What a press does with the thing: it goes to the free place that he selected. `isAdd`: a double press or Enter, which also takes the next free place when the layout has no page. */
  const placeOf = (isControl: boolean, isAdd: boolean) => [...takers].filter((taker) => taker.isOpen() && (!isControl || taker.controls)).map((taker) => taker.place?.(isAdd && !document.querySelector("[data-cell]"), isAdd)).find((take) => take);
  const [aimOf, setAimOf] = createSignal<() => Aim | undefined>();
  /** A widget sets it while it shows, and ends it with no argument. */
  const setAim = (next?: () => Aim | undefined) => void setAimOf(() => next);
  const aim = () => aimOf()?.();
  const [held, setHeld] = createSignal<Held>();
  /** Return on a cell of the page: what he holds goes there. False: he holds nothing for the page. */
  const putOn = (cell: GridCell) => {
    const now = held();
    if (!now?.onPage) return false;
    if (now.put(cell)) setHeld(undefined);
    return true;
  };
  createEffect(() => {
    const now = held();
    if (!now) return;
    const follow = (event: PointerEvent) => carry(event, { ...now.thing, to: now.onPage ? cellUnder(event) : undefined }, now.isControl);
    listen("pointermove", follow);
    // The click on a place puts the thing there, and does nothing else. A click beside each place leaves it with the mouse.
    listen("pointerdown", (event) => {
      if (event.button !== 0) return;
      follow(event);
      if (!now.put(event)) return;
      event.stopPropagation();
      setHeld(undefined);
    });
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setHeld(undefined); };
    window.addEventListener("keydown", escape, true);
    onCleanup(() => { window.removeEventListener("keydown", escape, true); land(); });
  });
  return { aim, setAim, held, setHeld, putOn, carried, takers, carry, land, drop, placeOf, hasTaker: () => [...takers].some((taker) => taker.isOpen()) };
}

/** A press on a cue stack opens it in the widget Cue stack. While that widget shows, it opens at the release with no drag away, so no row moves under a drag onto a cue. */
export function createOpening(isShown: () => boolean) {
  let waiting: (() => void) | undefined;
  return {
    press: (open: () => void) => { if (isShown()) waiting = open; else open(); },
    /** The press ends. */
    release: () => { waiting?.(); waiting = undefined; },
    /** He dragged it away: nothing opens. */
    forget: () => { waiting = undefined; },
    waits: () => waiting !== undefined,
  };
}

/** The cell of the page under the mouse. The page marks each cell with its column and its row. */
export function cellUnder({ clientX, clientY }: PointerEvent): GridCell | undefined {
  const cell = document.elementsFromPoint(clientX, clientY).flatMap((element) => (element instanceof HTMLElement && element.dataset.cell ? [element.dataset.cell] : []))[0];
  const [column, row] = cell?.split(" ").map(Number) ?? [];
  return column !== undefined && row !== undefined ? [column, row] : undefined;
}
