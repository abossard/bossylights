// What the start view and the tours ask the engine: whether the show is new and has nothing in it, and what the show keeps of the tours. Today the engine keeps nothing of them, so this window does, by the name of the show.
import { createComputed, createEffect, createMemo, createSignal, on, untrack } from "solid-js";
import type { Engine } from "../engine";

/** `seen`: the start view was open in this show, and it does not open by itself again. `done`: the ways that he finished. */
interface Guide { seen: boolean; done: readonly string[] }
const NEW: Guide = { seen: false, done: [] };

export function createGuide(engine: Engine) {
  const { picture } = engine;
  const name = createMemo(() => picture()?.show_name ?? undefined);
  const key = () => `bossylights-tours ${location.search} ${name()}`;
  const read = (): Guide => { try { return (JSON.parse(localStorage.getItem(key()) ?? "null") as Guide | null) ?? NEW; } catch { return NEW; } };
  const [guide, setGuide] = createSignal(NEW);
  createComputed(on(name, () => setGuide(read())));
  const keep = (next: Guide) => {
    setGuide(next);
    // Without a storage, the window keeps it until it closes.
    try { localStorage.setItem(key(), JSON.stringify(next)); } catch (error) { console.warn(error); }
  };
  const see = () => { const { seen, done } = untrack(guide); if (!seen) keep({ seen: true, done }); };
  const isFresh = createMemo(() => {
    const now = picture();
    return now !== undefined && [now.patch, now.groups, now.cues, now.songs, now.mappings].every((list) => (list?.length ?? 0) === 0) && !now.project.outputs.some((output) => output && "Kind" in output && output.Kind.universes.length > 0);
  });
  // The first thing in the show ends the start view, also when Undo takes it away again.
  createEffect(on(isFresh, (fresh, before) => { if (before && !fresh && picture()) see(); }));
  return {
    isFresh, see,
    /** The start view opens by itself. */
    isOffered: createMemo(() => name() !== undefined && isFresh() && !guide().seen),
    isDone: (way: string) => guide().done.includes(way),
    finish: (way: string) => { const { seen, done } = untrack(guide); if (!done.includes(way)) keep({ seen, done: [...done, way] }); },
  };
}
