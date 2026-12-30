// What the start view and the guides ask the engine: whether the show is new and has nothing in it, and what the show keeps of the guides. Today the engine keeps nothing of them, so this window does, by the name of the show.
import { createEffect, createMemo, on, untrack } from "solid-js";
import type { Engine } from "../engine";
import { createKept } from "./kept";

/** `seen`: the start view was open in this show, and it does not open by itself again. `done`: the ways that he finished. */
interface StartRecord { seen: boolean; done: readonly string[] }
const NEW: StartRecord = { seen: false, done: [] };

export function createStartRecord(engine: Engine) {
  const { picture } = engine;
  const name = createMemo(() => picture()?.show_name ?? undefined);
  const [record, keep] = createKept(() => `bossylights-guides ${location.search} ${name()}`, NEW);
  const see = () => { const { seen, done } = untrack(record); if (!seen) keep({ seen: true, done }); };
  const isFresh = createMemo(() => {
    const now = picture();
    return now !== undefined && [now.patch, now.groups, now.cues, now.songs, now.mappings].every((list) => (list?.length ?? 0) === 0) && !now.project.outputs.some((output) => output && "Kind" in output && output.Kind.universes.length > 0);
  });
  // The first thing in the show ends the start view, also when Undo takes it away again.
  createEffect(on(isFresh, (fresh, before) => { if (before && !fresh && picture()) see(); }));
  return {
    isFresh, see,
    /** The start view opens by itself. */
    isOffered: createMemo(() => name() !== undefined && isFresh() && !record().seen),
    isDone: (way: string) => record().done.includes(way),
    finish: (way: string) => { const { seen, done } = untrack(record); if (!done.includes(way)) keep({ seen, done: [...done, way] }); },
  };
}
