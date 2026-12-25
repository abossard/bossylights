// The questions of the desk about a fixture type, and what its Controls reply says: the colour, the travel, the zoom, the gobo wheels, the channels and their bytes at the output.
import { createEffect, createMemo, createResource, createSignal, on, type Accessor } from "solid-js";
import type { Engine } from "./engine";
import type { Band, Cell, ChannelNumbers, ChannelRule, ChoiceItem, ControlValue, Degrees, Levels, Patched, Reply } from "./engine-api";
import { CHANNELS, flat } from "./picture";

/**
 * The reply of the engine to the question `ask` about `about`. It asks again only when `keys` of `about` change: each picture brings new objects.
 * While it is `loading`, the reply is the one from before. A question that got no reply because the engine was gone goes to the engine again when it is back.
 */
export function createReply<T extends object>(engine: Engine, about: Accessor<T | undefined>, keys: readonly (keyof T)[], ask: (about: T) => Promise<Reply | undefined>) {
  const changed = createMemo(about, undefined, { equals: (was, now) => keys.every((key) => was?.[key] === now?.[key]) });
  const [reply, { refetch }] = createResource(changed, ask);
  createEffect(on(engine.ready, (ready) => void (ready && !reply.loading && reply() === undefined && refetch()), { defer: true }));
  return reply;
}

/**
 * The reply of the engine to the question `ask` about `about`, which follows the output: it asks at each new picture and for each new `about`, one question at a time.
 * When the answer comes after a new picture or a new `about`, it asks again at once, so it drops no change.
 */
export function createLiveReply<T extends object>(engine: Engine, about: Accessor<T | undefined>, ask: (about: T) => Promise<Reply | undefined>): Accessor<Reply | undefined> {
  const [reply, setReply] = createSignal<Reply>();
  const [again, askAgain] = createSignal(undefined, { equals: false });
  let asking = false;
  let missed = false;
  createEffect(() => {
    engine.picture();
    again();
    const now = about();
    if (now === undefined) return;
    if (asking) {
      missed = true;
      return;
    }
    asking = true;
    void ask(now).then((next) => {
      asking = false;
      setReply(() => next);
      if (missed) {
        missed = false;
        askAgain(undefined);
      }
    });
  });
  return reply;
}

/** The Controls reply of `fixture`. The engine answers again for another fixture, and for another type or mode of the same one. */
export const createControls = (engine: Engine, fixture: Accessor<Patched | undefined>) => createReply(engine, fixture, ["fixture", "maker", "model", "mode"], (each) => engine.controls(each.fixture));

/** The cells of a Controls reply: the own channels of the fixture, then its heads. */
export const cellsOf = (reply: Reply | undefined): Cell[] => (typeof reply === "object" && "Controls" in reply ? reply.Controls.cells : []);

/** Whether the faders of a colour do something on a fixture, from its Controls reply. */
export const mixesColour = (reply: Reply | undefined): boolean => typeof reply === "object" && "Controls" in reply && reply.Controls.mixes_colour;

/** The travel in degrees of a fixture with pan and tilt, from its Controls reply. A fixture type with no travel in degrees has none. */
export const travelOf = (reply: Reply | undefined): Degrees | undefined => {
  for (const control of cellsOf(reply).flatMap((cell) => cell.controls)) if ("Position" in control && control.Position.degrees) return control.Position.degrees;
};

/** The channel that sets the zoom of a fixture, from its Controls reply. */
export const zoomOf = (reply: Reply | undefined): ChannelRule | undefined =>
  typeof reply === "object" && "Controls" in reply && reply.Controls.zoom !== null ? channelsOf(reply)[reply.Controls.zoom - 1] : undefined;

/** A gobo wheel of a fixture: the name of its channel, the channel, and the gobos that the desk can set. */
export interface GoboWheel {
  label: string;
  channel: ChannelNumbers;
  gobos: Array<ChoiceItem & { name: string }>;
}

/** The gobo wheels of a fixture, from its Controls reply. Gobos with the same name on a wheel get their number after it. */
export const goboWheelsOf = (reply: Reply | undefined): GoboWheel[] =>
  cellsOf(reply).flatMap((cell) =>
    cell.controls.flatMap((control) => {
      const items = "Choice" in control ? control.Choice.choices.filter(({ gobo }) => gobo !== null) : [];
      if (!("Choice" in control) || items.length === 0) return [];
      const gobos = items.map((item) => ({ ...item, name: items.filter(({ label }) => label === item.label).length > 1 ? `${item.label} (${item.gobo?.slot})` : item.label }));
      return [{ label: control.Choice.label, channel: coarseOf(control.Choice.value), gobos }];
    }),
  );

/** Each channel of a fixture in the order of its addresses, from its Controls reply. A run of heads repeats its channels. */
export const channelsOf = (reply: Reply | undefined): ChannelRule[] =>
  cellsOf(reply)
    .flatMap((cell) => Array.from({ length: cell.count }, (_, at) => cell.channels.map((rule) => ({ ...rule, channel: { ...rule.channel, address: rule.channel.address + at * cell.stride } }))).flat())
    .sort((a, b) => a.channel.universe - b.channel.universe || a.channel.address - b.channel.address);

/** The part of the travel of a channel that `byte` gives, from 0 to 1. */
export const partIn = (byte: number, { low, high, sense }: Band): number => {
  const part = high > low ? Math.max(0, Math.min(1, (byte - low) / (high - low))) : 0;
  return sense === "Falling" ? 1 - part : part;
};

/** The percent of `byte` on the travel of a channel. */
export const percentIn = (byte: number, travel: Band): number => Math.round(100 * partIn(byte, travel));

/** The 16-bit word that the engine takes for a fader at `percent`. */
export const intensityOf = (percent: number): number => Math.round((percent * 65535) / 100);

/** A channel with strobes or speeds: its name, its number in the fixture, and for each of these capabilities its name and its values from slow to fast. */
export type SpeedChannel = Extract<Reply, { Controls: unknown }>["Controls"]["speeds"][number];

/** The strobes and the speeds of a fixture, from its Controls reply. */
export const speedsOf = (reply: Reply | undefined): SpeedChannel[] => (typeof reply === "object" && "Controls" in reply ? reply.Controls.speeds : []);

/** The first channel of the fixture in its Controls reply: each other address in the reply counts from it. */
export const firstChannel = (cells: readonly Cell[]): number => Math.min(...cells.flatMap((cell) => cell.channels.map((rule) => flat(rule.channel))));

/** The channel of a control, without its fine channel. */
export const coarseOf = (value: ControlValue): ChannelNumbers => ("Byte" in value ? value.Byte.channel : value.Word.coarse);

/** The byte that the outputs send for `channel` of a Controls reply, for `fixture` at the address that it has now. */
export function outputByte(frame: readonly Levels[], fixture: Patched, cells: readonly Cell[], channel: ChannelNumbers): number {
  return byteAt(frame, flat(fixture) + flat(channel) - firstChannel(cells));
}

/** The byte that the outputs send for the channel `at`, counted from 0 over all universes. */
export const byteAt = (frame: readonly Levels[], at: number): number => frame[Math.floor(at / CHANNELS)]?.[at % CHANNELS] ?? 0;
