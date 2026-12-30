// The button or the control that the operator drags over the page, and the cell under the mouse.
import { createSignal } from "solid-js";
import type { GridCell } from "../engine-api";
import type { ExecuteControl } from "../picture";

/** `stack`: it is this cue stack. `x` and `y`: the mouse in the window. `to`: the cell under it. */
export interface Carried {
  name: string;
  stack?: number | undefined;
  columns?: number;
  rows?: number;
  x: number;
  y: number;
  to: GridCell | undefined;
}

/** What a drop gives to another place: a cue stack, also the one that the engine makes for a palette, a gobo or an FX, or a control such as Go. */
export type Dropped = { stack: number } | { control: ExecuteControl["control"] };
/** Another place where a thing of the Library can go, for example a phase of a song. It hears where the mouse is, and then that the drag ends. When the mouse is over it, it gives what a drop does there. */
export interface Taker {
  over: (event: PointerEvent) => void;
  end: () => ((what: Dropped) => void) | undefined;
  /** It also takes controls. */
  controls?: true;
}

export function createCarried() {
  const [carried, setCarried] = createSignal<Carried>();
  const takers = new Set<Taker>();
  return { carried, setCarried, takers };
}

/** The cell of the page under the mouse. The page marks each cell with its column and its row. */
export function cellUnder({ clientX, clientY }: PointerEvent): GridCell | undefined {
  const cell = document.elementsFromPoint(clientX, clientY).flatMap((element) => (element instanceof HTMLElement && element.dataset.cell ? [element.dataset.cell] : []))[0];
  const [column, row] = cell?.split(" ").map(Number) ?? [];
  return column !== undefined && row !== undefined ? [column, row] : undefined;
}
