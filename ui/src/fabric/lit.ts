// Find and Highlight: fixtures light over each cue stack, so that he sees where they are. The engine has the list, so each window shows the same, and Stop all ends both.
import { createMemo } from "solid-js";
import type { Engine } from "../engine";
import { commandError } from "../refusals";
import type { Fabric } from "./store";

export function createLit(engine: Engine, desk: Fabric) {
  const found = createMemo(() => engine.picture()?.lit.find ?? []);
  /** "Strobe", "5 fixtures". */
  const names = () => { const ids = found(); return ids.length === 1 ? desk.get({ kind: "Fixture", id: ids[0]! })?.name ?? "1 fixture" : `${ids.length} fixtures`; };
  const send = async (fixtures: number[]) => desk.say(commandError(await engine.command({ Find: { fixtures } })));
  return {
    found, names,
    /** Find of these fixtures, or its end when it is on. */
    toggle: (fixtures: readonly number[]) => void send(found().length > 0 ? [] : [...fixtures]),
  };
}
