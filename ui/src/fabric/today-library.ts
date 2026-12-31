// The things of the Library that can go on a page and on a control of the controller: cue stacks, palettes, gobos, FX, groups and functions. No widget knows the messages behind them.
import { createMemo, createSignal } from "solid-js";
import type { Engine } from "../engine";
import type { MappingAction, Rgb } from "../engine-api";
import type { Fabric } from "./store";
import { ALL, type Ref } from "./things";
import { MOVEMENTS } from "./fx";
import { nameOfScript } from "./fx-words";
import { createPalettes, type PaletteKind } from "./today-cues";
import { createUses } from "./used";
import { createFx } from "./today-fx";
import { createShow, type Added } from "./today-show";

export const PARTS = ["Cue stacks", "Palettes", "Gobos", "FX", "Groups", "Functions"] as const;
export type Part = (typeof PARTS)[number];
/** A thing of the Library. `colour` is a colour of CSS, `picture` is the file of a gobo, and `group` is the group that a button selects. */
export interface Item {
  part: Part;
  name: string;
  what: Added | { action: MappingAction };
  text: string;
  colour?: string | undefined;
  picture?: string | undefined;
  group?: Ref<"Group"> | undefined;
}
/** What a row is, while its text changes. A palette keeps its row also with a new name. */
export const keyOf = ({ part, what, group }: Item) => (group ? `Group ${group.id}` : JSON.stringify(part === "Palettes" && "source" in what ? what.source : what));
/** The palette of a row, as the desk changes it. */
function paletteOf({ part, name, text, what }: Item) {
  if (part !== "Palettes" || !("source" in what)) return undefined;
  const { source } = what;
  return { kind: text as PaletteKind, palette: { name, ...(typeof source === "object" && "Palette" in source ? { id: source.Palette } : {}) } };
}

/** What a function does, below its name. */
const WHAT_IT_DOES: Readonly<Record<string, string>> = { "Tap tempo": "Tempo", Go: "Next cue of the selected cue stack", Back: "Cue before, in the selected cue stack", Stop: "Stops the selected cue stack", "Stop all": "Stops all cue stacks and songs", Release: "Empties the Programmer", "Release all": "Stops your cue stacks and empties the Programmer", "Next page": "For the page of buttons", "Previous page": "For the page of buttons", Play: "Plays or pauses the song", "Record live": "Records what you press while the song plays", PERFORM: "The shows of the songs follow the decks", Record: "Records the values of the Programmer", "Auto-DJ": "Turns Auto-DJ on or off" };
/** A list whose items stay the same objects while nothing in them is other, so a row and a drag on it stay. */
const list = (of: () => readonly Item[]) => createMemo<readonly Item[]>((was) => {
  const known = new Map(was.map((item) => [JSON.stringify(item), item]));
  return of().map((item) => known.get(JSON.stringify(item)) ?? item);
}, []);
const cssOf = ({ red, green, blue }: Rgb) => `rgb(${[red, green, blue].map((part) => (part * 100) / 65535).join("% ")}%)`;

export function createLibrary(engine: Engine, desk: Fabric) {
  const { picture } = engine;
  const show = desk.part(createShow);
  const { scripts, stored: storedFx } = desk.part(createFx);
  const stored = desk.part(createPalettes);
  /** The group that shows a palette, a gobo and an FX. */
  const [chosen, setFor] = createSignal<Ref<"Group">>(ALL);
  const group = createMemo(() => desk.all("Group").find(({ id }) => id === chosen().id));
  /** Whom a new palette, gobo or FX is for: the selected fixtures, else the group of the Library. `name`: none for all fixtures. */
  const whom = (): { on: string | null; fixtures: number[]; name?: string | undefined } => {
    const to = desk.targets();
    if (to.some(({ kind, id }) => kind === "Group" && id === ALL.id)) return { on: null, fixtures: [] };
    const only = to.length === 1 && to[0]!.kind === "Group" ? desk.all("Group").find(({ id }) => id === to[0]!.id) : to.length === 0 ? group() : undefined;
    if (only || to.length === 0) return { on: only?.name ?? null, fixtures: [], name: only?.name };
    const fixtures = [...new Set(to.flatMap(({ kind, id }) => (kind === "Group" ? desk.fixturesOf(id) : [id])))];
    return { on: null, fixtures, name: desk.named(to) };
  };
  /** A palette, a gobo or an FX with the fixtures that it is for now. */
  const meant = (what: Item["what"]): Item["what"] => {
    if (!("source" in what)) return what;
    const { on, fixtures, name } = whom();
    return { ...what, name: name ? `${what.name} ${name}` : what.name, on, fixtures };
  };
  /** What the thing under the mouse says: its name, and for whom it is. */
  const saysOf = ({ name, what }: Item) => ("source" in what ? `${name} on ${whom().name ?? "all fixtures"}` : name);
  /** For whom a new palette, gobo or FX is, while fixtures are selected. Then the group of the Library does nothing. */
  const onSelection = () => (desk.targets().length > 0 ? whom().name ?? "all fixtures" : undefined);
  const plain = { on: null, fixtures: [] };

  const colours = createMemo(() => picture()?.palettes ?? []);
  const stacks = list(() => show.stacks().map(({ id, name, cues }) => {
    const count = show.placesOf(id).length;
    return { part: "Cue stacks", name, what: { stack: id }, text: `${cues} ${cues === 1 ? "cue" : "cues"} · ${count === 0 ? "Not on a page" : count === 1 ? "1 button" : `${count} buttons`}` };
  }));
  const palettes = list(() => [
    ...colours().map(({ name, colour, light }, at): Item => ({ part: "Palettes", name, what: { source: { Colour: at + 1 }, name, ...plain }, text: "Colour", colour: cssOf(light ?? colour) })),
    ...stored.of("Position").map(({ name, colour }, at): Item => ({ part: "Palettes", name, what: { source: { Position: at + 1 }, name, ...plain }, text: "Position", colour })),
    ...stored.of("Beam").map(({ name, id, picture: file }): Item => ({ part: "Palettes", name, what: { source: { Palette: id! }, name, ...plain }, text: "Beam", picture: file })),
  ]);
  const fx = list(() => [
    ...storedFx().map(({ id, name }): Item => ({ part: "FX", name, what: { source: { Fx: id }, name, ...plain }, text: "Stored" })),
    ...Object.entries(MOVEMENTS).map(([name, shape]): Item => ({ part: "FX", name, what: { source: { Shape: shape }, name, ...plain }, text: "Movement" })),
    ...scripts().map((script) => ({ file: script.file, name: nameOfScript(script) })).map(({ file, name }): Item => ({ part: "FX", name, what: { source: { Script: file }, name, ...plain }, text: "Script" })),
  ]);
  const groups = list(() => [{ id: ALL.id, name: "All", fixtures: desk.all("Fixture") }, ...desk.all("Group")].map(({ id, name, fixtures }) => ({ part: "Groups", name, group: { kind: "Group", id }, what: { control: { Do: { Group: { group: name } } } }, text: `Button to select the group · ${fixtures.length} ${fixtures.length === 1 ? "fixture" : "fixtures"}` })));
  const functions = list(() => show.offered().map(({ name, control }) => ({ part: "Functions", name, what: { control }, text: WHAT_IT_DOES[name] ?? "Function" })));
  /** With the controller beside the Library, also what only its controls can have. */
  const functionsNow = list(() => [...functions(), ...(desk.isOpen("controller") ? desk.io.ownFunctions().map(({ name, action, text }): Item => ({ part: "Functions", name, what: { action }, text })) : [])]);

  const [selected, setSelected] = createSignal<{ item: Item; with: ReturnType<typeof show.chosen>; isBeside?: boolean }>();
  /** The row that he selected, as it is now, until he selects another thing of the show. */
  const picked = () => { const now = selected(); if (!now || now.with !== show.chosen()) return undefined; return now.item.part === "Palettes" ? palettes().find((each) => keyOf(each) === keyOf(now.item)) : now.item; };
  /** The row stays selected, also with the new button that it got. */
  const keep = (item: Item) => void setSelected({ item, with: show.chosen() });
  /** Selects a row. A cue stack is then also the selected one of the show. A button of this cue stack stays selected. */
  const pick = (item: Item) => {
    const stack = "stack" in item.what ? item.what.stack : undefined;
    const now = show.chosen();
    // While a cue stack shows its cues, it stays, so that he can drag the thing onto 1 of them.
    if (stack === undefined && desk.isOpen("cues")) return void setSelected({ item, with: now, isBeside: true });
    if (stack === undefined || !((now && "stack" in now && now.stack === stack) || show.cell()?.stack === stack)) show.choose(stack === undefined ? undefined : { stack });
    keep(item);
  };

  /** The row of a palette whose name is open. */
  const [naming, setNaming] = createSignal<string>();
  const rename = async (item: Item, name: string) => { const own = paletteOf(item); return own && stored.rename(own.kind, own.palette, name); };
  const remove = (item: Item) => {
    const own = paletteOf(item);
    if (!own) return;
    // The next colour palette gets the number of this one, and it must not become the selected row.
    setSelected(undefined);
    void stored.remove(own.kind, own.palette);
  };

  /** The second line of Remove for a palette. */
  const used = (item: Item) => { const own = paletteOf(item); return own && desk.part(createUses).palette(own.kind, own.palette.name); };

  return {
    naming, setNaming, rename, remove, used,
    picked, pick, keep,
    /** He pressed the thing beside a selected button, so that button is not what Remove takes. */
    isBeside: () => selected()?.isBeside === true,
    group, setFor, meant, saysOf, onSelection, stacks, palettes, fx, groups, functions: functionsNow,
    /** The gobos of the fixtures that one goes on: the selected ones, else the group of the Library. Each type has its own names for them. The engine tells them while a widget shows them. */
    gobos: () => {
      const answer = desk.watch(() => { const to = desk.targets(); return { choices: to.length > 0 ? to.map(({ kind, id }) => ({ kind, id })) : [group() ? chosen() : ALL] }; });
      return list(() => {
        const now = answer();
        const wheels = (now && "Choices" in now ? now.Choices.controls : []).filter(({ of }) => typeof of === "object" && "Gobo" in of);
        return wheels.flatMap(({ of, name: wheel, ranges }, at) => ranges.flatMap(({ what, name: inFile, picture: file }): Item[] => {
          const name = at === 0 ? inFile : `Wheel ${at + 1}, ${inFile.charAt(0).toLowerCase()}${inFile.slice(1)}`;
          if (typeof of !== "object" || !("Gobo" in of) || !("Choice" in what)) return [];
          const { is } = what.Choice;
          if (typeof is !== "object" || !("Gobo" in is)) return [];
          return [{ part: "Gobos", name, what: { source: { Gobo: { wheel: of.Gobo, picture: is.Gobo.picture ?? null, slot: is.Gobo.slot } }, name, ...plain }, text: wheel, picture: file }];
        }));
      });
    },
  };
}
