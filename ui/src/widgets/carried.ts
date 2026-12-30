// The button or the control that the operator drags over the page, and the cell under the mouse.
import { createSignal } from "solid-js";
import type { GridCell } from "../engine-api";
import type { Offered } from "../fabric/today-show";

/** It is a cue stack or a control. `x` and `y`: the mouse in the window. `to`: the cell under it. */
export interface Carried {
  stack?: number;
  control?: Offered;
  x: number;
  y: number;
  to: GridCell | undefined;
}

/** Another place where a cue stack can go, for example a phase of a song. It hears where the mouse is, and then that the drag ends. True: the cue stack goes there. */
export interface Taker {
  over: (stack: number, event: PointerEvent) => void;
  end: (isDrop: boolean) => boolean;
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
