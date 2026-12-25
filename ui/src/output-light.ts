// The light of each fixture as the outputs send it: the colour and the intensity, from the bytes of the frame (PROGRAMMER-LAYOUT).
import { createMemo, mapArray, type Accessor } from "solid-js";
import type { Engine } from "./engine";
import type { Band, Cell, ControlValue, Levels, Patched, RangeColour } from "./engine-api";
import { byteAt, cellsOf, coarseOf, createControls, firstChannel, partIn } from "./fixture-controls";
import { flat } from "./picture";

/** What a fixture shows now. */
export interface FixtureLight {
  /** The pixels as an image has them, 4 bytes for each. A pixel panel has all its pixels, row by row. Each other fixture has one. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
  /** The columns of a pixel panel. Each other fixture has none. */
  columns?: number;
  /** The intensity from 0 to 100. A fixture that gives no light has none. */
  percent?: number;
}

type Mix = readonly [red: number, green: number, blue: number];
/** A channel that changes the colour of a head: how much red, green and blue it adds, or takes from white. */
type Part = { at: number; mix: Mix };

const ADDS: Readonly<Record<string, Mix>> = { Red: [1, 0, 0], Green: [0, 1, 0], Blue: [0, 0, 1], White: [1, 1, 1], Amber: [1, 0.75, 0], Uv: [0.4, 0, 1], Indigo: [0.3, 0, 1], Lime: [0.75, 1, 0] };
const TAKES: Readonly<Record<string, Mix>> = { Cyan: [1, 0, 0], Magenta: [0, 1, 0], Yellow: [0, 0, 1] };

/** A dimmer: its channel, and its travel from no light to full light. */
type Dimmer = { at: number; travel: Band };

/** A head that gives light. Each channel counts from 0 at the first channel of the fixture. */
interface Head {
  dimmers: Dimmer[];
  adds: Part[];
  takes: Part[];
  /** The colour wheel: its channel, and each range that has a colour. */
  wheel?: { at: number; colours: Array<{ low: number; high: number; colour: RangeColour }> };
}

/** The head of the cell `cell` when its channels start `by` channels later. `from` is the first channel of the fixture. */
function headOf({ channels, controls }: Cell, from: number, by: number): Head {
  const at = (value: ControlValue) => flat(coarseOf(value)) - from + by;
  const ruleOf = (value: ControlValue) => channels.find((rule) => flat(rule.channel) === flat(coarseOf(value)));
  const parts = (mixes: Readonly<Record<string, Mix>>): Part[] =>
    controls.flatMap((control) => ("Colour" in control ? control.Colour.parts : [])).flatMap(({ role, value }) => {
      const mix = typeof role === "string" ? mixes[role] : undefined;
      return mix === undefined ? [] : [{ at: at(value), mix }];
    });
  const values = controls.flatMap((control) => ("Level" in control ? [control.Level.value] : "Choice" in control ? [control.Choice.value] : []));
  const wheels = controls.flatMap((control) => {
    if (!("Choice" in control)) return [];
    const colours = control.Choice.choices.flatMap(({ low, high, does }) => (typeof does === "object" && does !== null && "Colour" in does ? [{ low, high, colour: does.Colour.colour }] : []));
    return colours.length > 0 ? [{ at: at(control.Choice.value), colours }] : [];
  });
  return { dimmers: values.flatMap((value) => { const rule = ruleOf(value); return rule?.function === "Dimmer" ? [{ at: at(value), travel: rule.travel }] : []; }), adds: parts(ADDS), takes: parts(TAKES), wheel: wheels[0] };
}

/** The heads of a fixture type that give light, in their order, and the dimmers of the fixture that act on each of them. */
interface Heads {
  heads: Head[];
  masters: Dimmer[];
}

function headsOf(cells: readonly Cell[]): Heads {
  const from = firstChannel(cells);
  const mixes = (head: Head) => head.adds.length + head.takes.length > 0;
  const lit = (head: Head) => mixes(head) || head.dimmers.length > 0;
  const own = cells.filter((cell) => cell.cell === null).map((cell) => headOf(cell, from, 0)).filter(lit);
  const heads = cells.filter((cell) => cell.cell !== null).flatMap((cell) => Array.from({ length: cell.count }, (_, at) => headOf(cell, from, at * cell.stride))).filter(lit);
  if (heads.length === 0) return { heads: own, masters: [] };
  return { heads: [...own.filter(mixes).map((head) => ({ ...head, dimmers: [] })), ...heads], masters: own.flatMap((head) => head.dimmers) };
}

/** The colour of a head with its dimmers open, from 0 to 255 for each part. */
function colourOf({ adds, takes, wheel }: Head, byte: (at: number) => number): Mix {
  const sum = (parts: readonly Part[], part: 0 | 1 | 2) => parts.reduce((all, { at, mix }) => all + byte(at) * mix[part], 0);
  if (adds.length > 0) return [sum(adds, 0), sum(adds, 1), sum(adds, 2)];
  if (takes.length > 0) return [255 - sum(takes, 0), 255 - sum(takes, 1), 255 - sum(takes, 2)];
  const slot = wheel?.colours.find(({ low, high }) => byte(wheel.at) >= low && byte(wheel.at) <= high)?.colour;
  return slot === undefined ? [255, 255, 255] : [slot.red, slot.green, slot.blue];
}

/** The light of `fixture` in the bytes of `frame`. A fixture with more than one head that is not a pixel panel shows the highest red, green and blue of its heads. */
function lightOf(fixture: Patched, { heads, masters }: Heads, frame: readonly Levels[]): FixtureLight {
  const start = flat(fixture);
  const byte = (at: number) => byteAt(frame, start + at);
  const dim = (dimmers: readonly Dimmer[]) => dimmers.reduce((all, { at, travel }) => all * partIn(byte(at), travel), 1);
  const master = dim(masters);
  const colours = heads.map((head) => {
    const colour = colourOf(head, byte);
    const level = master * dim(head.dimmers);
    return { rgb: colour.map((part) => part * level), level: head.dimmers.length > 0 ? level : (level * Math.min(255, Math.max(...colour))) / 255 };
  });
  const grid = fixture.layout;
  const panel = grid !== null && heads.length > 1 && heads.length === fixture.lights && heads.length === grid.width * grid.height;
  const shown = panel ? colours.map(({ rgb }) => rgb) : [[0, 1, 2].map((part) => Math.max(0, ...colours.map(({ rgb }) => rgb[part] ?? 0)))];
  return {
    pixels: new Uint8ClampedArray(shown.flatMap((rgb) => [...rgb, 255])),
    columns: panel ? grid.width : undefined,
    percent: heads.length === 0 ? undefined : Math.round(100 * Math.max(...colours.map(({ level }) => level))),
  };
}

const typeOf = ({ maker, model, mode }: Patched): string => JSON.stringify([maker, model, mode]);

/**
 * The light of each fixture of the patch, by the number of the fixture. It follows the output while `shows` is true.
 * The desk asks the engine for the controls of one fixture of each type and mode, and counts the channels of the other ones from their addresses.
 */
export function createLights(engine: Engine, shows: () => boolean): Accessor<ReadonlyMap<number, FixtureLight>> {
  const asks = createMemo<boolean>((asked) => asked || shows(), false);
  const patch = createMemo(() => engine.picture()?.patch ?? []);
  const types = createMemo(() => (asks() ? [...new Set(patch().map(typeOf))] : []));
  const heads = createMemo(
    mapArray(types, (type) => {
      const controls = createControls(engine, () => patch().find((each) => typeOf(each) === type));
      return [type, createMemo(() => headsOf(cellsOf(controls())))] as const;
    }),
  );
  return createMemo<ReadonlyMap<number, FixtureLight>>((was) => {
    if (!shows()) return was;
    const frame = engine.picture()?.frame ?? [];
    const of = new Map(heads());
    return new Map(patch().map((fixture) => [fixture.fixture, lightOf(fixture, of.get(typeOf(fixture))?.() ?? { heads: [], masters: [] }, frame)]));
  }, new Map());
}
