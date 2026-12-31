// The settings of a place that plays a cue stack.
import { Show } from "solid-js";
import { Choice } from "../parts.jsx";
import { ADVANCE, ENDS, ORDERS } from "./model.js";

/** How a button, or a cue, plays a cue stack. `of`: { advance, order, end }, `set(part)`. */
export const How = (p) => (<>
  <Choice short label="Advance" options={ADVANCE} picked={p.of.advance ?? ADVANCE[0]} onPick={(advance) => p.set({ advance })} />
  <Choice short label="Order" options={ORDERS} picked={p.of.order ?? ORDERS[0]} onPick={(order) => p.set({ order })} />
  <Show when={p.of.order === "Once"}><Choice short label="At the end" options={ENDS} picked={p.of.end ?? ENDS[0]} onPick={(end) => p.set({ end })} /></Show>
</>);
