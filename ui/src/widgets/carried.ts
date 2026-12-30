// The button or the control that the operator drags over the page, and the cell under the mouse.
import { createSignal } from "solid-js";
import type { Engine } from "../engine";
import type { GridCell, MappingAction } from "../engine-api";
import type { Fabric } from "../fabric/store";
import type { ExecuteControl } from "../picture";

/** `stack`: it is this cue stack. `x` and `y`: the mouse in the window. `to`: the free cell under it. */
export interface Carried {
  name: string;
  stack?: number | undefined;
  x: number;
  y: number;
  to: GridCell | undefined;
}

/** What a drop gives to another place: a cue stack, also the one that the engine makes for a palette, a gobo or an FX, a control such as Go, or a function that only a controller has. */
export type Dropped = { stack: number } | { control: ExecuteControl["control"] } | { action: MappingAction };
/** Another place where a thing of the Library can go, for example a phase of a song. It hears where the mouse is, and then that the drag ends. When the mouse is over it, it gives what a drop does there. */
export interface Taker {
  /** Its places, as in "Put Red on a phase". */
  places: readonly string[];
  over: (event: PointerEvent) => void;
  end: () => ((what: Dropped) => void) | undefined;
  /** What the thing does at the free place that he selected. `orNext`: with no such place, at the next free one. */
  place?: (orNext: boolean) => ((what: Dropped) => void) | undefined;
  /** It also takes controls. */
  controls?: true;
  /** Whether it is on the screen now. */
  isOpen: () => boolean;
}

const oneOf = new Intl.ListFormat("en-GB", { type: "disjunction" });

export function createCarried(_engine: Engine, desk: Pick<Fabric, "say">) {
  const [carried, setCarried] = createSignal<Carried>();
  const takers = new Set<Taker>();
  /** The thing goes with the mouse, and each place that can take it hears where it is. */
  const carry = (event: PointerEvent, thing: { name: string; stack?: number | undefined; to?: GridCell | undefined }, isControl = false) => {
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
    desk.say(places.length > 0 ? `Put ${now.name} on ${oneOf.format(places)}` : `This layout has no place for ${now.name}`);
    return undefined;
  };
  /** What a press does with the thing: it goes to the free place that he selected. `isAdd`: a double press or Enter, which also takes the next free place when the layout has no page. */
  const placeOf = (isControl: boolean, isAdd: boolean) => [...takers].filter((taker) => taker.isOpen() && (!isControl || taker.controls)).map((taker) => taker.place?.(isAdd && !document.querySelector("[data-cell]"))).find((take) => take);
  return { carried, takers, carry, land, drop, placeOf, hasTaker: () => [...takers].some((taker) => taker.isOpen()) };
}

/** The cell of the page under the mouse. The page marks each cell with its column and its row. */
export function cellUnder({ clientX, clientY }: PointerEvent): GridCell | undefined {
  const cell = document.elementsFromPoint(clientX, clientY).flatMap((element) => (element instanceof HTMLElement && element.dataset.cell ? [element.dataset.cell] : []))[0];
  const [column, row] = cell?.split(" ").map(Number) ?? [];
  return column !== undefined && row !== undefined ? [column, row] : undefined;
}
