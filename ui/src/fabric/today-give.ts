// The FX that the Programmer has for the selected fixtures, by attribute: a shape for the intensity, a shape or a script for the colour, and a movement for the position.
import { batch, createMemo, createSignal } from "solid-js";
import type { Engine, ShowThings } from "../engine";
import { commandError } from "../refusals";
import { COLOURS, fileOf, keyOfPattern, type Layer, LAYER, moveOf, movement, newLayer, type Fx, type Pattern } from "./fx";
import type { Fabric } from "./store";
import { eachPart } from "./selection";
import { wireRefs } from "./today";
import { createFx } from "./today-fx";
import { createCueLines } from "./cue-lines";

type Row = NonNullable<Extract<ShowThings["things"][number]["is"], { Hand: unknown }>["Hand"]["fx"]>[number];
const HAND = { kind: "Hand", id: 1 } as const;
const shape = (name: string): Pattern => ({ Script: `shape${name}.js` });

export type Attribute = "Intensity" | "Colour" | "Position";
export const SHAPES: Record<Attribute, readonly Pattern[]> = {
  Intensity: ["chase", "wave", "pulse", "sparkle", "noise", "strobe"].map(shape),
  Colour: ["rainbow", "plasma"].map(shape),
  Position: [movement("Circle"), movement("Eight"), movement("Line")],
};
const INTENSITY = new Set(SHAPES.Intensity.map(keyOfPattern));
const attributeOf = (layer: Pick<Layer, "draws">): Attribute => (moveOf(layer) ? "Position" : INTENSITY.has(fileOf(layer) ?? "") ? "Intensity" : "Colour");
/** The colours of a new layer. The intensity is white, so that as a mask it leaves the colour below it as it is. */
export const coloursOf = (attribute: Attribute) => (attribute === "Intensity" ? COLOURS.map(() => COLOURS[3]) : [...COLOURS]);
export const layerOf = (fx: Fx | undefined, attribute: Attribute) => fx?.layers.find((layer) => attributeOf(layer) === attribute);

/** `fx` with this layer for its attribute, or with none. The layer of the intensity is a mask over the colour. Undefined: no layer is left. */
export function withLayer(fx: Fx | undefined, attribute: Attribute, layer: Layer | undefined): Fx | undefined {
  const others = (fx?.layers ?? []).filter((each) => attributeOf(each) !== attribute);
  const all = [...others, ...(layer ? [layer] : [])];
  const of = (which: Attribute) => all.filter((each) => attributeOf(each) === which);
  const colours = of("Colour");
  const layers = [...colours, ...of("Intensity").map((each): Layer => ({ ...each, join: colours.length > 0 ? "Mask" : "Normal" })), ...of("Position")];
  if (layers.length === 0) return undefined;
  return { white: "Rgbw", ...fx, layers, drives: [...(colours.length > 0 ? ["Colour" as const] : []), ...(of("Intensity").length > 0 ? ["Intensity" as const] : [])] };
}

export function createGive(engine: Engine, desk: Fabric) {
  const { nameOf, stored } = desk.part(createFx);
  const [rows, setRows] = createSignal<readonly Row[]>([]);
  engine.onThings(({ all, things, removed }) => batch(() => {
    if (all || removed.some(({ kind }) => kind === "Hand")) setRows([]);
    for (const { is } of things) if ("Hand" in is) setRows(is.Hand.fx ?? []);
  }));
  const on = createMemo(() => (wireRefs(desk.targets(), engine.picture()?.groups ?? []) ? eachPart(desk.targets()) : []));
  /** The cue whose FX he changes, while a line of it is selected. */
  const inCue = () => { const lines = desk.part(createCueLines); return lines.edited() ? lines : undefined; };
  const row = createMemo(() => {
    if (on().length === 0) return undefined;
    const lines = inCue();
    if (lines) { const fx = lines.fxOf(desk.targets()); return fx === undefined ? undefined : ({ on: on(), fx } as unknown as Row); }
    const now = JSON.stringify(on());
    return rows().find((each) => JSON.stringify(each.on) === now);
  });
  /** The FX of the selection. One of the show comes as a copy, so that a change here does not change the show. */
  const fx = createMemo((): Fx | undefined => {
    const now = row()?.fx;
    if (now === undefined || typeof now !== "object") return undefined;
    return "Own" in now ? (now.Own as Fx) : stored().find(({ id }) => id === now.Stored)?.fx;
  });
  const send = async (next: Fx | "Off" | undefined) => {
    const lines = inCue();
    if (lines) {
      const step = engine.gesture();
      return desk.say(await (next === undefined ? lines.takeOut(desk.targets(), step) : lines.give([], step, [{ on: on(), fx: next === "Off" ? next : { Own: next } }] as never)));
    }
    const take = { TakeFxOut: { from: HAND, on: on() } };
    const give = next && { Give: { to: HAND, values: { rows: [], fx: [{ on: on(), fx: next === "Off" ? next : { Own: next } }] } } };
    desk.say(commandError(await engine.change([{ Do: give ?? take }], engine.gesture())));
  };
  const put = (attribute: Attribute, layer: Layer | undefined) => send(withLayer(fx(), attribute, layer));
  return {
    /** The rows of the FX of the Programmer, as a cue takes them. */
    rows,
    /** Each FX of the Programmer: the names of what it draws, and the fixtures and the groups that have it. */
    given: createMemo(() => rows().map(({ on: places, fx: is }) => ({
      on: places,
      names: is === "Off" ? ["No FX"] : "Own" in is ? (is.Own as Fx).layers.map(({ draws }) => nameOf(draws)) : stored().filter(({ id }) => id === is.Stored).map(({ name }) => name),
    }))),
    fx,
    /** "No FX": it also stops the FX of the cue stacks on these fixtures. */
    isOff: () => row()?.fx === "Off",
    /** Gives the shape to the selection. A second press takes it away. */
    press: (attribute: Attribute, pattern: Pattern) => {
      const now = layerOf(fx(), attribute);
      const isNow = now !== undefined && keyOfPattern(now.draws) === keyOfPattern(pattern);
      void put(attribute, isNow ? undefined : { ...newLayer(pattern, fx()?.layers ?? []), join: LAYER.join, colours: coloursOf(attribute) });
    },
    pressOff: () => void send(row()?.fx === "Off" ? undefined : "Off"),
    /** Changes the layer of this attribute. */
    set: (attribute: Attribute, part: Partial<Layer>) => { const now = layerOf(fx(), attribute); if (now) void put(attribute, { ...now, ...part }); },
  };
}
