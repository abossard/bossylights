import { For, Index, Show } from "solid-js";
import type { Engine } from "./engine";
import { LIMITS } from "./engine-api";
import { Field, Meter, named, Note, Picker, Row, Stack } from "./kit/index";
import { stacksOf, type Deck } from "./picture";
import { commandError } from "./refusals";
import { songLength } from "./song-time";

/** What `text` gives for a value of VirtualDJ. A value that did not come has no text. */
const textOf = <T,>(value: T | null, text: (value: T) => string) => (value === null ? undefined : text(value));

/** What the deck does. */
const stateOf = (deck: Deck) => (!deck.loaded ? "No song" : deck.playing ? "Plays" : "Stopped");

/** The option of Song link that takes the cue stack of a song away. */
const NO_STACK = "No cue stack";

/** The place in the Song list of the song of the deck, `undefined` while the list has none. */
const listedOf = (song: Deck["song"]) => (typeof song === "object" ? song?.InList.song : undefined);

/** What the desk found for the song file of the deck. `open` is the place of the open song in the Song list. */
function matchOf(song: Deck["song"], open: number | null | undefined) {
  if (song === null) return undefined;
  if (song === "Reading") return "Reading the song file";
  if (song === "Unread") return "The desk cannot read the song file";
  if (song === "NotInList") return "Not in the Song list";
  return song.InList.song === open ? "Open song" : "In the Song list";
}

/** The time that passed, and the length of the song when VirtualDJ sent it. */
const positionOf = (elapsed: number, length: number | null) => `${songLength(elapsed)}${textOf(length, (seconds) => ` / ${songLength(seconds * 1000)}`) ?? ""}`;

/** The tempo and the place in the song: each text that the deck has. */
const timesOf = (deck: Deck): string[] =>
  [
    textOf(deck.bpm, (bpm) => `${bpm.toFixed(2)} BPM`),
    textOf(deck.elapsed, (elapsed) => positionOf(elapsed, deck.length)),
    textOf(deck.remains, (remains) => `Remains ${songLength(remains)}`),
    textOf(deck.beat, (beat) => `Beat ${Math.max(0, Math.floor(beat))}`),
  ].filter((text) => text !== undefined);

/**
 * The decks of VirtualDJ at the bottom of the Song list (VDJ-DECKS): the Report period and the crossfader, then one part for each deck with its song, what the desk found for the song file, its tempo and its position.
 * The line of a song of the Song list has Song link (DECK-SHOWS): the cue stack that plays for the whole song. A line says why the show of its song has no room.
 * While the show of a deck gives light, its line says Show with the level that the crossfader gives it.
 * The engine mirrors VirtualDJ: a press here changes no deck. `say` tells the operator why the engine did not take the Report period or the Song link.
 */
export function Decks(props: { engine: Engine; say: (reason: string) => void }) {
  const virtualdj = () => props.engine.picture()?.virtualdj;
  const mixer = () => virtualdj()?.mixer ?? undefined;
  const crossfader = () => textOf(mixer()?.crossfader ?? null, (place) => String(Math.round(place * 100)));
  async function setReportPeriod(text: string) {
    props.say(commandError(await props.engine.command({ SetReportPeriod: { period: Number(text) } })) ?? "");
  }
  const stacks = () => stacksOf(props.engine.picture()?.cues ?? []);
  /** A cue stack as Song link gives it: its name, and its number too while another one has the same name. */
  const stackText = (stack: number) => {
    const name = stacks().find((each) => each.stack === stack)?.name ?? "";
    return stacks().filter((each) => each.name === name).length > 1 ? `${name} (${stack})` : name;
  };
  async function linkSong(song: number, text: string) {
    const stack = stacks().find((each) => stackText(each.stack) === text)?.stack ?? null;
    props.say(commandError(await props.engine.command({ LinkSong: { song, stack } })) ?? "");
  }
  return (
    <Stack label="Decks">
      <small>Decks</small>
      {/* Before the lines of the decks: a deck that comes moves no control. */}
      <Row>
        <Field kind="number" label="Report period" least={LIMITS.report_period[0]} most={LIMITS.report_period[1]} value={String(virtualdj()?.report_period ?? 10)} saves="enter or leave" onText={(text) => void setReportPeriod(text)} />
        <Show when={crossfader()}>
          {(percent) => (
            <Row>
              <small aria-hidden="true">Crossfader</small>
              <Meter label="Crossfader" percent={Number(percent())} />
              <span>{`${percent()} %`}</span>
            </Row>
          )}
        </Show>
      </Row>
      <Stack tall>
        <Show when={mixer()} fallback={<Note>VirtualDJ is not connected</Note>}>
          {(connected) => (
            /* Index and not For: a report keeps the line of its deck. */
            <Index each={connected().decks} fallback={<Note>VirtualDJ is connected and sent no deck</Note>}>
              {(deck, at) => (
                <Stack label={`Deck ${at + 1}`} group>
                  <Row>
                    <strong>{`Deck ${at + 1}`}</strong>
                    <span>{stateOf(deck())}</span>
                    <Show when={deck().master}>
                      <span>Master deck</span>
                    </Show>
                    <Show when={deck().show_level !== undefined}>
                      <span>{`Show ${deck().show_level} %`}</span>
                    </Show>
                  </Row>
                  <Row>
                    <strong>{deck().title}</strong>
                    <span>{deck().artist}</span>
                    <span>{matchOf(deck().song, props.engine.picture()?.open_song.song)}</span>
                    <Show when={listedOf(deck().song) !== undefined}>
                      <Picker
                        kind="list"
                        label="Song link"
                        options={named([NO_STACK, ...stacks().map((each) => stackText(each.stack))])}
                        picked={deck().link?.map(stackText).join(", ") ?? NO_STACK}
                        onPick={(text) => void linkSong(listedOf(deck().song)!, text)}
                      />
                    </Show>
                  </Row>
                  <Show when={deck().no_room}>{(reason) => <Note>{`The show of the song does not play. ${commandError({ Refused: { reason: reason() } })}`}</Note>}</Show>
                  <Row>
                    <For each={timesOf(deck())}>{(text) => <span>{text}</span>}</For>
                  </Row>
                </Stack>
              )}
            </Index>
          )}
        </Show>
      </Stack>
    </Stack>
  );
}
