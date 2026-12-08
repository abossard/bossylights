import { createMemo, createSignal, onCleanup } from "solid-js";
import { garageUniverses } from "../data/garage.js";
import { listenToDesks } from "./desk-frames.js";
import { frameUniverses } from "./universes.js";

export const LAB_SOURCE = "lab";

// The bytes of every source: the Lab show from its own frame, each desk from its page.
export function createSources(show) {
  const lab = createMemo(() => frameUniverses(show.state().frame, garageUniverses));
  const [desks, setDesks] = createSignal(new Map(), { equals: false });
  onCleanup(listenToDesks((source, universes) => setDesks((all) => all.set(source, universes))));
  return {
    lab,
    desks,
    of: (source) => (source === LAB_SOURCE ? lab() : desks().get(source)),
  };
}
