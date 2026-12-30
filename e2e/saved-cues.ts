import { readFileSync } from "node:fs";

interface SavedStack { name: string }
interface SavedCue { stack: number; name: string; fade_in: number; hold: number; refers: number | null; light: object }
interface SavedThing { id: number; is: { Stack?: SavedStack; Cue?: SavedCue } }

/** The cues of the show file `file` in their order, each with the number and the name of its cue stack, as `cues` in the picture has them. */
export function savedCues(file: string) {
  const { things, order }: { things: SavedThing[]; order?: { Cue: number[] } } = JSON.parse(readFileSync(file, "utf8"));
  const stacks = new Map(things.flatMap(({ id, is }) => (is.Stack ? [[id, is.Stack] as const] : [])));
  const cues = new Map(things.flatMap(({ id, is }) => (is.Cue ? [[id, is.Cue] as const] : [])));
  return (order?.Cue ?? []).map((id) => {
    const { stack, name, fade_in, hold, refers, light } = cues.get(id)!;
    return { stack, name: stacks.get(stack)!.name, cue: { ...light, fade_in, hold, note: name, ...(refers === null ? {} : { refers_to: refers }) } };
  });
}
