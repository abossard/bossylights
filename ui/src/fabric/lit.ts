// Find and Highlight: fixtures light over each cue stack, so that he sees where they are. The engine has the list, so each window shows the same, and Stop all ends both.
import { createEffect, createMemo, on, untrack } from "solid-js";
import type { Engine } from "../engine";
import { commandError } from "../refusals";
import type { Fabric } from "./store";

export function createLit(engine: Engine, desk: Fabric) {
  const found = createMemo(() => engine.picture()?.lit.find ?? []);
  /** "Strobe", "5 fixtures". */
  const names = () => { const ids = found(); return ids.length === 1 ? desk.get({ kind: "Fixture", id: ids[0]! })?.name ?? "1 fixture" : `${ids.length} fixtures`; };
  const send = async (fixtures: number[]) => desk.say(commandError(await engine.command({ Find: { fixtures } })));
  const lit = createMemo(() => engine.picture()?.lit.highlight ?? []);
  /** The fixtures that this window gave the light of Highlight. */
  let mine: readonly number[] = [];
  const highlight = async (fixtures: readonly number[]) => { mine = fixtures; desk.say(commandError(await engine.command({ Highlight: { fixtures: [...fixtures] } }))); };
  const endHighlight = () => { if (mine.length > 0) void highlight([]); };
  const selected = createMemo(() => desk.selected("Fixture").map(({ id }) => id), undefined, { equals: (was, now) => was.join() === now.join() });
  // A new selection ends Highlight. After Previous and Next it is already on the new fixture.
  createEffect(on(selected, (ids) => { if (ids.join() !== mine.join()) endHighlight(); }, { defer: true }));
  return {
    found, names,
    isHighlighted: () => lit().length > 0,
    /** Highlight of the selected fixtures, or its end when it is on. */
    toggleHighlight: () => void highlight(untrack(lit).length > 0 ? [] : untrack(selected)),
    /** Previous and Next: Highlight goes with the selection when it is on. */
    moveHighlight: (id: number) => { if (mine.length > 0 && untrack(lit).length > 0) void highlight([id]); },
    endHighlight,
    /** Find of these fixtures, or its end when it is on. */
    toggle: (fixtures: readonly number[]) => void send(found().length > 0 ? [] : [...fixtures]),
  };
}
