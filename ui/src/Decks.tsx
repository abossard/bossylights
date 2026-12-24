import { For, Index, Show } from "solid-js";
import type { Engine } from "./engine";
import { Field, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";
import type { Deck } from "./picture";
import { commandError } from "./PlaybackControls";
import { songLength } from "./song-time";

/** What `text` gives for a value of VirtualDJ. A value that did not come has no text. */
const textOf = <T,>(value: T | null, text: (value: T) => string) => (value === null ? undefined : text(value));

/** What the deck does. */
const stateOf = (deck: Deck) => (!deck.loaded ? "No song" : deck.playing ? "Plays" : "Stopped");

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
 * The decks of VirtualDJ at the bottom of the Song list (VDJ-DECKS): one line for each deck with its song, what the desk found for the song file, its tempo and its position, then the crossfader and the Report period.
 * The engine mirrors VirtualDJ: a press here changes no deck. `say` tells the operator why the engine did not take the Report period.
 */
export function Decks(props: { engine: Engine; say: (reason: string) => void }) {
  const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);
  const virtualdj = () => props.engine.picture()?.virtualdj;
  const mixer = () => virtualdj()?.mixer ?? undefined;
  const crossfader = () => textOf(mixer()?.crossfader ?? null, (place) => String(Math.round(place * 100)));
  async function setReportPeriod(text: string) {
    props.say(commandError(await props.engine.command({ SetReportPeriod: { period: Number(text) } })) ?? "");
  }
  return (
    <section aria-label="Decks" class="decks">
      <small class="label">Decks</small>
      <Show when={mixer()} fallback={<small class="label">VirtualDJ is not connected</small>}>
        {(connected) => (
          /* Index and not For: a report keeps the line of its deck. */
          <Index each={connected().decks} fallback={<small class="label">VirtualDJ is connected and sent no deck</small>}>
            {(deck, at) => (
              <div role="group" aria-label={`Deck ${at + 1}`} class="deck">
                <span class="deck-state">
                  <strong>{`Deck ${at + 1}`}</strong>
                  <span>{stateOf(deck())}</span>
                  <Show when={deck().master}>
                    <span>Master deck</span>
                  </Show>
                </span>
                <span class="deck-song">
                  <strong>{deck().title}</strong>
                  <span>{deck().artist}</span>
                  <span>{matchOf(deck().song, props.engine.picture()?.open_song.song)}</span>
                </span>
                <span class="deck-times">
                  <For each={timesOf(deck())}>{(text) => <span>{text}</span>}</For>
                </span>
              </div>
            )}
          </Index>
        )}
      </Show>
      <div class="deck-mixer">
        <Field kind="number" label="Report period" least={1} most={1000} value={String(virtualdj()?.report_period ?? 10)} saves="enter or leave" {...offWith(off())} onText={(text) => void setReportPeriod(text)} />
        <Show when={crossfader()}>
          {(percent) => (
            <span class="crossfader">
              <small class="label" aria-hidden="true">Crossfader</small>
              <span role="meter" aria-label="Crossfader" aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent()} class="crossfader-track" style={{ "--place": `${percent()}%` }} />
              <span>{`${percent()} %`}</span>
            </span>
          )}
        </Show>
      </div>
    </section>
  );
}
