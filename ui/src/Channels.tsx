// The values that the operator gives to channels by hand: the attribute Channels, and the strobes and speeds of Beam (PROGRAMMER-CHANNELS).
import { createMemo, createUniqueId, For, Index, Show, type Accessor } from "solid-js";
import type { Engine } from "./engine";
import type { Band, ChannelRule, Patched } from "./engine-api";
import { byteAt, byteIn, percentIn, type SpeedChannel } from "./fixture-controls";
import { flat, holdsChannel } from "./picture";
import { inputTarget, type ConnectedControl } from "./PlaybackControls";
import { ENGINE_GONE } from "./kit/situations";
import { Button, Fader, Field, offWith, type Off } from "./kit/index";
import { hasRing, membersOf, sendFor, type ProgrammerState } from "./selection";

/** The faders of a page of Channels: the first page has each channel of most small fixtures. */
const PER_PAGE = 12;

/** The page of `channel`, from 0. */
const pageOf = (channel: number): number => Math.floor((channel - 1) / PER_PAGE);

/** The channel numbers of `text`, for example "1 to 4, 7", in order. None when it is not a list of channels from 1 to `most`. */
export function channelsIn(text: string, most: number): number[] | undefined {
  const channels = new Set<number>();
  for (const part of text.split(",").map((each) => each.trim())) {
    const [, first, last = first] = /^(\d+)(?:\s*(?:to|-)\s*(\d+))?$/.exec(part) ?? [];
    const [from, to] = [Number(first), Number(last)];
    if (!(from >= 1 && to >= from && to <= most)) return undefined;
    for (let channel = from; channel <= to; channel += 1) channels.add(channel);
  }
  return [...channels].sort((a, b) => a - b);
}

/** `channels`, in order, as runs from the first number to the last one, as the engine takes them. */
export function runsOf(channels: readonly number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const channel of channels) {
    const last = runs.at(-1);
    if (last?.[1] === channel - 1) last[1] = channel;
    else runs.push([channel, channel]);
  }
  return runs;
}

/** `channels`, in order, as the field "Channels" shows them. */
const textOf = (channels: readonly number[]): string => runsOf(channels).map(([from, to]) => (from === to ? `${from}` : `${from} to ${to}`)).join(", ");

/** Why a text is not a DMX value from 0 to 255. */
export const valueFault = (text: string): string | undefined => (/^\d+$/.test(text.trim()) && Number(text) <= 255 ? undefined : "Type a value from 0 to 255");

/** The channels of the first selected fixture. A channel is its number, from 1 in the fixture. */
export interface ChannelValues {
  /** The value of the hand on the channel, else its value at the output. */
  valueOf: (channel: number) => number;
  /** Whether the programmer holds the channel. */
  holds: (channel: number) => boolean;
  /** Whether the last change on the MIDI controller set the channel, over the values of `band` when it has one. */
  ring: (channel: number, band?: Band) => boolean;
  /** Gives `value` to the channels, on each selected fixture with the type and the mode of the first one. */
  set: (channels: readonly number[], value: number) => void;
  /** Removes the values of the channels from the programmer, with its Fade, on the same fixtures. */
  release: (channels: readonly number[]) => void;
}

export function createChannelValues(props: ConnectedControl & { programmer: ProgrammerState; fixture: Accessor<Patched | undefined>; refused: (why: string) => void }): ChannelValues {
  const { engine, programmer, fixture, refused } = props;
  /** After a move, the faders show the value that they sent until the first picture after the reply, so a fast next move starts from it. */
  const moved = inputTarget<{ channels: ReadonlySet<number>; value: number } | undefined>(props);
  const at = (channel: number) => (fixture() === undefined ? -1 : flat(fixture()!) + channel - 1);
  const holds = (channel: number) => holdsChannel(engine.picture()?.held_channels ?? [], at(channel));
  const target = () => membersOf(programmer.selection[0]().alike);
  return {
    valueOf: (channel) => {
      const sent = moved.read(undefined);
      if (sent?.channels.has(channel)) return sent.value;
      const picture = engine.picture();
      return byteAt((holds(channel) ? picture?.universes : picture?.frame) ?? [], at(channel));
    },
    holds,
    ring: (channel, band) => hasRing(programmer, { channel, band }),
    set: (channels, value) => {
      const settle = moved.expect({ channels: new Set(channels), value });
      void sendFor(engine, programmer.selection, () => [{ SetChannels: { target: target(), channels: runsOf(channels), value } }]).then((why) => {
        settle(why === "");
        refused(why);
      });
    },
    release: (channels) => {
      void sendFor(engine, programmer.selection, () => [{ ReleaseFixtureChannels: { target: target(), channels: runsOf(channels), fade: programmer.fade[0]() } }]).then(refused);
    },
  };
}

/**
 * The attribute Channels: one fader for each channel of the first selected fixture, 12 on a page, with the name of the channel, its DMX value and the name of the capability at that value.
 * A press on the number of a channel selects it. A fader of a selected channel moves each selected channel, and the tools and Value change them. Another page keeps them.
 */
export function Channels(props: { engine: Engine; programmer: ProgrammerState; fixture: Patched | undefined; rules: ChannelRule[]; values: ChannelValues }) {
  const why = createUniqueId();
  const picks = () => props.programmer.picks[0]();
  const picked = createMemo(() => new Set(picks()));
  const most = () => props.rules.length;
  const pages = () => Math.ceil(most() / PER_PAGE);
  const pick = (channels: number[]) => props.programmer.picks[1](channels);
  /** The first channel that shows. Each window and the MIDI controller share the page. */
  const first = () => props.programmer.selection[0]().channel;
  const page = () => pageOf(first());
  const turnTo = (page: number) => props.programmer.selection[1]({ Channel: { channel: page * PER_PAGE + 1 } });
  const shown = () => Array.from({ length: Math.min(PER_PAGE, most() - first() + 1) }, (_, at) => first() + at);
  const press = (channel: number) => pick(picked().has(channel) ? picks().filter((each) => each !== channel) : [...picks(), channel].sort((a, b) => a - b));
  const typed = (text: string) => {
    const channels = text.trim() === "" ? [] : channelsIn(text, most());
    if (channels === undefined) return;
    pick(channels);
    if (channels[0] !== undefined && pageOf(channels[0]) !== page()) turnTo(pageOf(channels[0]));
  };
  const move = (channel: number, value: number) => props.values.set(picked().has(channel) ? picks() : [channel], value);
  /** The value that the programmer holds on each selected channel, when it is one value. */
  const value = (): string => {
    const [first] = picks();
    if (first === undefined || !picks().every(props.values.holds)) return "";
    const one = props.values.valueOf(first);
    return picks().every((channel) => props.values.valueOf(channel) === one) ? String(one) : "";
  };
  const gone = (): Off | undefined => (props.engine.ready() ? undefined : ENGINE_GONE);
  const off = (): Off | undefined => gone() ?? (picks().length === 0 ? { by: why } : undefined);
  return (
    <div class="programmer-channels">
      <div class="programmer-size">
        <Field kind="text" label="Channels" value={textOf(picks())} placeholder="1 to 4, 7" clears saves="enter or leave" refuse={(text) => (text.trim() === "" || channelsIn(text, most()) ? undefined : `Type channels from 1 to ${most()}, for example 1 to 4, 7`)} onText={typed} />
        <Field kind="text" label="Value" value={value()} placeholder="0 to 255" saves="enter or leave" {...offWith(off())} refuse={valueFault} onText={(text) => props.values.set(picks(), Number(text))} />
        <Button label="All" onPress={() => pick(props.rules.map((_, at) => at + 1))} />
        <Button label="None" onPress={() => pick([])} />
        <Button label="Full" {...offWith(off())} onPress={() => props.values.set(picks(), 255)} />
        <Button label="Zero" {...offWith(off())} onPress={() => props.values.set(picks(), 0)} />
        <Button colour="manual" label="Release channels" {...offWith(off())} onPress={() => props.values.release(picks())} />
        <Show when={pages() > 1}>
          <span class="programmer-pages">
            <Button glyph="‹" label="Channels before" {...offWith(gone() ?? (page() > 0 ? undefined : { by: why }))} onPress={() => turnTo(page() - 1)} />
            <Button glyph="›" label="Channels after" {...offWith(gone() ?? (page() < pages() - 1 ? undefined : { by: why }))} onPress={() => turnTo(page() + 1)} />
          </span>
        </Show>
      </div>
      <p class="label" id={why}>
        {picks().length === 0 ? "No channel is selected" : `${picks().length} of ${most()} channels selected`}
        <Show when={pages() > 1}>{`. Page ${page() + 1} of ${pages()}`}</Show>
      </p>
      <div class="programmer-channel-faders">
        <Index each={shown()}>
          {(channel) => {
            const rule = () => props.rules[channel() - 1];
            const now = () => props.values.valueOf(channel());
            const capability = () => rule()?.ranges.find(({ low, high }) => now() >= low && now() <= high)?.label ?? "";
            return (
              <div class="programmer-channel" role="group" aria-label={`Channel ${channel()}`}>
                <Button kind="toggle" size="small" label={String(channel())} says={`Select channel ${channel()}`} state={picked().has(channel()) ? "on" : "off"} onPress={() => press(channel())} />
                <Fader label={rule()?.name ?? ""} most={255} value={now()} held={props.values.holds(channel())} ring={props.values.ring(channel())} {...offWith(gone())} onChange={(value) => move(channel(), value)} />
                <span class="programmer-capability">
                  <span class="k-sub">{capability()}</span>
                  <For each={rule()?.ranges ?? []}>{({ label }) => <span class="k-ghost k-sub" data-line={label} aria-hidden="true" />}</For>
                </span>
              </div>
            );
          }}
        </Index>
      </div>
    </div>
  );
}

/** A fader in percent, from slow to fast, over the values of one capability of a channel. At another value of the channel it is at 0. */
function SpeedFader(props: { label: string; channel: number; band: Band; values: ChannelValues; off: Off | undefined }) {
  const value = () => props.values.valueOf(props.channel);
  const inBand = () => value() >= props.band.low && value() <= props.band.high;
  const percent = () => (inBand() ? percentIn(value(), props.band) : 0);
  return <Fader label={props.label} most={100} value={percent()} held={props.values.holds(props.channel) && inBand()} ring={props.values.ring(props.channel, props.band)} {...offWith(props.off)} onChange={(next) => props.values.set([props.channel], byteIn(next, props.band, value()))} />;
}

/** The strobes and the speeds of Beam: a fader for each capability with a speed, in a group with the name of its channel, because two wheels can have a capability with the same name. */
export function Speeds(props: { speeds: SpeedChannel[]; values: ChannelValues; off: Off | undefined }) {
  return (
    <For each={props.speeds}>
      {({ name, channel, faders }) => (
        <div class="programmer-speeds" role="group" aria-label={name}>
          <span class="k-field-label">{name}</span>
          <div>
            <For each={faders}>{({ label, band }) => <SpeedFader label={label} channel={channel} band={band} values={props.values} off={props.off} />}</For>
          </div>
        </div>
      )}
    </For>
  );
}
