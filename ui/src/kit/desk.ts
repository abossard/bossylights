import { createContext, mergeProps, useContext } from "solid-js";
import type { Off, Pressable } from "./common.ts";

/** What the parts of a view ask the desk that they are in. So no view gives it to each of its parts. */
export interface Desk {
  /** Why no control can work now: the engine is gone. */
  off: () => Off | undefined;
  /** What the view `name` says while the desk cannot read a part that it shows. */
  unread: (name: string) => string | undefined;
  /** Whether a thing had the frame after the last press with the mouse. Without one, a field that ends gives the frame to no thing. */
  isFramed: () => boolean;
}

/** The desk around a part. With no desk, a control is off only with its own reason, and a view has no unread part. */
export const DeskContext = createContext<Desk>();

/** The props of a control as its desk makes them: off for its own reason, else for the reason of the desk. The desk does not put a `local` control off. */
export function inDesk<T extends Pressable>(props: T): T {
  const desk = useContext(DeskContext);
  return mergeProps({ get off() { return props.local ? undefined : desk?.off(); } }, props) as T;
}
