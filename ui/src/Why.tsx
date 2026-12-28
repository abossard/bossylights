import { Index, Show } from "solid-js";
import type { Engine } from "./engine";
import { type ChannelNumbers, LIMITS, type Reply } from "./engine-api";
import { createLiveReply, createReply } from "./fixture-controls";
import { LAYERS, ONE_COLOUR, SCRIPT, SHAPES } from "./Execute";
import { LEVEL_TEXT } from "./Phases";
import { deckText } from "./Running";
import { Facts, List, ListRow, Note, Stack, View } from "./kit/index";
import { masterName } from "./mapping";
import { masterPercent } from "./PlaybackControls";
import { fixtureAt, flat, type Picture } from "./picture";
import { songLength } from "./song-time";

type Answer = Extract<Reply, { Why: unknown }>["Why"];
type Source = Answer["sources"][number];
type Origin = Source["origin"];
type SongOrigin = Extract<Origin, { Song: unknown }>["Song"];
type Master = Answer["masters"][number];
type History = Extract<Reply, { ChannelHistory: unknown }>["ChannelHistory"];

/** One line of the Why view: its label and its value. */
type Line = { label: string; value: string };

const sameChannel = (one: ChannelNumbers, other: ChannelNumbers): boolean => one.universe === other.universe && one.address === other.address;

const cueName = (cue: number): string => `Cue ${cue}`;

/** The name of the cue stack `stack`, or nothing when the show has it no more. */
const stackName = (picture: Picture, stack: number): string[] => picture.cues.filter((each) => each.stack === stack).slice(0, 1).map(({ name }) => name);

/** A cue stack and its cue in 1 text, for example "Cue stack 2, Cue 1". */
const cueText = (picture: Picture, stack: number | null, cue: number | null): string => [...(stack === null ? [] : stackName(picture, stack)), ...(cue === null ? [] : [cueName(cue)])].join(", ");

/**
 * The lines of the Why view: the channel, its fixture, the playback that plays, and the cue stack, the cue and the palette that give the channel its value (A 29).
 * When the cue of the playback refers to another cue stack, that cue stack gives the value (A 60).
 * A value of the show of a song has its song and a level, and no playback (SONG-SHOW, DECK-SHOWS).
 */
const linesOf = (picture: Picture, channel: ChannelNumbers, origin: Origin): Line[] => {
  const fixture = fixtureAt(picture.patch, flat(channel));
  const lines: Line[] = [{ label: "Channel", value: `${channel.universe}/${channel.address}` }, ...(fixture ? [{ label: "Fixture", value: fixture.name }] : [])];
  if (typeof origin !== "object") return lines;
  const { stack: shown, cue, palette } = "Song" in origin ? origin.Song : origin.CueStack;
  const button = "Song" in origin ? undefined : picture.buttons.find((each) => each.stack === origin.CueStack.playing_stack);
  return [
    ...lines,
    ...("Song" in origin && origin.Song.song !== null ? [{ label: "Song", value: origin.Song.song }] : []),
    ...("Song" in origin ? [{ label: "Level", value: LEVEL_TEXT[origin.Song.level] }] : []),
    ...(button ? [{ label: "Playback", value: `${button.playback} in column ${button.cell[0]}, row ${button.cell[1]}` }] : []),
    ...(shown === null ? [] : stackName(picture, shown).map((value) => ({ label: "Cue stack", value }))),
    ...(cue === null ? [] : [{ label: "Cue", value: cueName(cue) }]),
    ...(palette === null ? [] : [{ label: "Palette", value: palette }]),
  ];
};

/** What the Why view says when no cue stack gives the channel its value. */
const NOTES: Record<Exclude<Origin, object>, string> = {
  Doctor: "Doctor gives this channel its value.",
  Programmer: "The programmer gives this channel its value.",
  Home: "No cue stack and no programmer value controls this channel.",
};

/** The reason of an FX that acts on the value. */
const ACTS = "Changes the value";

/** Why a source is at its place: `first` for the source in control, against the next one, and `other` for each other source, against the source in control. */
const REASONS: Record<Source["reason"], { first: string; other: string }> = {
  Doctor: { first: "Highest priority", other: "Below Doctor" },
  Hand: { first: "Highest priority", other: "Below the programmer" },
  Priority: { first: "Higher priority", other: "Lower priority" },
  SongLevel: { first: "Higher level", other: "Lower level" },
  Rank: { first: "Higher in the take", other: "Lower in the take" },
  Highest: { first: "Highest value", other: "Lower value" },
  Latest: { first: "Latest", other: "Started earlier" },
  Show: { first: "Upper show", other: "Lower show" },
  Only: { first: "Only source", other: "Only source" },
  Adds: { first: ACTS, other: ACTS },
  Home: { first: "No other source", other: "Lowest priority" },
};

/** The name of the value `now` in the list `of` of Execute. */
const nameIn = <T,>(of: Record<string, T>, now: T): string => Object.keys(of).find((name) => of[name] === now) ?? "";

/** An FX in the words of its controls in Execute, for example "FX 1, Circle" and "FX 3, Script, Layer Mask". */
const fxName = ({ number, kind }: NonNullable<Source["fx"]>): string => {
  if (kind === "Colour") return `FX ${number}, ${ONE_COLOUR}`;
  return `FX ${number}, ${"Move" in kind ? nameIn(SHAPES, kind.Move) : `${SCRIPT}, Layer ${nameIn(LAYERS, kind.Script)}`}`;
};

/** The cue stack, the cue and the palette of a source, for example "Cue stack 5, Cue 1, Palette Orange". */
const givenBy = (picture: Picture, { stack, cue, palette }: Pick<SongOrigin, "stack" | "cue" | "palette">): string =>
  [cueText(picture, stack, cue), ...(palette === null ? [] : [`Palette ${palette}`])].filter(Boolean).join(", ");

/** The name of a source in the list Sources. */
const sourceName = (picture: Picture, { origin, fx }: Source): string => {
  if (fx !== null) return fxName(fx);
  if (origin === "Programmer" || origin === "Doctor") return origin;
  if (origin === "Home") return "Home value";
  if ("CueStack" in origin) return givenBy(picture, origin.CueStack);
  const { level, deck, show_level: show } = origin.Song;
  return [...deckText(deck, show), LEVEL_TEXT[level], givenBy(picture, origin.Song)].filter(Boolean).join(", ");
};

/** Who started a source: "By hand", Doctor, the title of its song, or the cue that refers to its cue stack or has the FX. */
const startedBy = (picture: Picture, { by, origin }: Source): string[] => {
  if (by === null) return [];
  if (by === "Hand") return ["By hand"];
  if (by === "Doctor") return ["By Doctor"];
  if (by !== "Song") return [`By ${cueText(picture, by.Cue.stack, by.Cue.cue)}`];
  return typeof origin === "object" && "Song" in origin && origin.Song.song !== null ? [`By ${origin.Song.song}`] : [];
};

const sourceReadings = (picture: Picture, source: Source, first: boolean): string[] => [
  REASONS[source.reason][first ? "first" : "other"],
  ...(source.on_ms === null ? [] : [`On for ${songLength(source.on_ms)}`]),
  ...startedBy(picture, source),
];

/** The level of a master and the value before and after it, for example "50%: 255 to 128". Blackout has no level. */
const masterReading = ({ master, level, values }: Master): string =>
  [...(master === "Blackout" || master === "BlackoutOfLasers" ? [] : [`${masterPercent(level)}%`]), ...(values === null ? [] : [`${values[0]} to ${values[1]}`])].join(": ");

const MASTERS: Record<Exclude<Master["master"], object>, string> = { GrandMaster: "Grand Master", Blackout: "Blackout", BlackoutOfLasers: "Blackout turns off each laser" };

const masterText = (master: Master["master"]): string => {
  if (typeof master === "object") return masterName(master.Group);
  return MASTERS[master];
};

/** The area between the highest and the lowest byte of each slot, from 0 at the bottom to 255 at the top. The newest slot is at the right. */
const areaOf = (slots: History["slots"]): string => {
  const left = LIMITS.history_slots - slots.length;
  /** The 2 ends of slot `n` at the byte that `side` selects. */
  const ends = (n: number, side: 0 | 1): string[] => [n, n + 1].map((x) => `${left + x} ${255 - (slots[n]?.[side] ?? 0)}`);
  const places = slots.map((_, n) => n);
  return `M${[...places.flatMap((n) => ends(n, 1)), ...places.reverse().flatMap((n) => ends(n, 0).reverse())].join("L")}Z`;
};

/** The title of the sources: the name of the channel in its fixture, and the name of its fader when the name of the channel does not have it, for example "Sources of Beam CTC, Colour temperature". */
const titleOf = ({ name, control }: Answer): string => {
  if (name === null) return "Sources";
  const known = control === null || name.toLowerCase().includes(control.toLowerCase());
  return `Sources of ${[name, ...(known ? [] : [control])].join(", ")}`;
};

const historyName = ({ slots, now }: History): string =>
  `The last 60 s, lowest ${Math.min(...slots.map(([lowest]) => lowest))}, highest ${Math.max(...slots.map(([, highest]) => highest))}, now ${now}`;

/**
 * The Why view of the selected channel (M1, A 28): the playback, the cue stack, the cue and the palette that give the channel its value at the output now. Below them, each source of the channel and each master that it follows, and a graph of its value in the last 60 s (WHY-SOURCES).
 */
export function Why(props: { engine: Engine; channel: ChannelNumbers | undefined }) {
  const reply = createLiveReply(props.engine, () => props.channel, props.engine.why);
  const answer = (): Answer | undefined => { const now = reply(); return typeof now === "object" && "Why" in now ? now.Why : undefined; };
  // The past changes only with a new slot, so the graph asks 4 times a second and not at each picture.
  const slotNow = () => { const now = answer(); return now && { ...now.channel, slot: now.slot }; };
  const past = createReply(props.engine, slotNow, ["universe", "address", "slot"], ({ universe, address }) => props.engine.channelHistory({ universe, address }));
  /** The past of the selected channel. An answer for the channel before is not shown. */
  const history = (): History | undefined => {
    const [now, channel] = [past(), props.channel];
    return typeof now === "object" && "ChannelHistory" in now && channel && sameChannel(now.ChannelHistory.channel, channel) ? now.ChannelHistory : undefined;
  };
  /** The lines and the note for the selected channel. An answer for the channel before is not shown. */
  const view = () => {
    const [picture, now, channel] = [props.engine.picture(), answer(), props.channel];
    if (!picture || !now || !channel || !sameChannel(now.channel, channel)) return undefined;
    const origin = now.sources[0]?.origin;
    if (origin === undefined) return undefined;
    return { lines: linesOf(picture, channel, origin), note: typeof origin === "object" ? undefined : NOTES[origin], programmer: origin === "Programmer", title: titleOf(now), picture, ...now };
  };
  return (
    <View name="Why">
      <Show when={props.channel} fallback={<Note>Select a channel on the universe grid.</Note>}>
        <Show when={view()}>
          {(now) => (
            <>
              <Facts items={now().lines} />
              <Show when={now().note}>{(note) => <Note {...(now().programmer && { colour: "manual" })}>{note()}</Note>}</Show>
              <Stack title={now().title} group>
                <List label={now().title}>
                  <Index each={now().sources}>{(source, at) => <ListRow name={sourceName(now().picture, source())} readings={sourceReadings(now().picture, source(), at === 0)} />}</Index>
                </List>
              </Stack>
              <Show when={now().masters.length > 0}>
                <Stack title="Masters" group>
                  <List label="Masters">
                    <Index each={now().masters}>{(master) => <ListRow name={masterText(master().master)} readings={[masterReading(master())]} />}</Index>
                  </List>
                </Stack>
              </Show>
              <Show when={history()}>
                {(past) => (
                  <Stack title="The last 60 s" group>
                    <svg class="graph" viewBox={`0 0 ${LIMITS.history_slots} 255`} preserveAspectRatio="none" role="img" aria-label={historyName(past())}>
                      <path d={areaOf(past().slots)} data-area />
                    </svg>
                  </Stack>
                )}
              </Show>
            </>
          )}
        </Show>
      </Show>
    </View>
  );
}
