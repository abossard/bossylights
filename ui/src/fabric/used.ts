// What uses a thing, for the second line of its Remove: he knows it before the press, and Undo takes a Remove back.
import type { Engine } from "../engine";
import type { SavedCue } from "../engine-api";
import { universeOf } from "./channels";
import type { Things } from "./things";
import type { PaletteKind } from "./today-cues";

/** "22 cue stacks use them". Nothing while nothing uses it. */
export const usedBy = (count: number, one: string, them = "it") => (count === 0 ? undefined : `${count} ${count === 1 ? `${one} uses` : `${one}s use`} ${them}`);

/** The fixtures with a channel in one of these universes. */
export const usedByFixtures = (fixtures: readonly Things["Fixture"][], universes: readonly number[]) =>
  usedBy(fixtures.filter(({ runs }) => runs.some(({ start, count }) => universes.some((universe) => universeOf(start) <= universe && universe <= universeOf(start + count - 1)))).length, "fixture");

/** The groups and the palettes that the cue stacks have, counted as the engine counts them for Accept and Reject. */
export function createUses(engine: Engine) {
  const stacks = (uses: (saved: SavedCue) => boolean) => usedBy(new Set((engine.picture()?.cues ?? []).filter(uses).map(({ stack }) => stack)).size, "cue stack");
  return {
    group: (id: number) => stacks(({ groups }) => groups.includes(id)),
    /** A cue names a colour or a position palette by its place in the list, from 1. */
    palette: (kind: PaletteKind, name: string) => {
      if (kind === "Beam") return undefined;
      const now = engine.picture();
      const number = ((kind === "Colour" ? now?.palettes : now?.position_palettes) ?? []).findIndex((each) => each.name === name) + 1;
      return stacks(({ cue }) => number > 0 && [...cue.entries, ...(cue.groups ?? [])].some(({ values }) => values[kind === "Colour" ? "colour_palette" : "position_palette"] === number));
    },
  };
}
