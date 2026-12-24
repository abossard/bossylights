import { createMemo, createSignal, Show } from "solid-js";
import type { Engine } from "./engine";
import { type Load, loadPart, type OpenSong as OpenSongState, type Song } from "./picture";
import { Button, Field, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";
import { NO_SONG, PhaseList } from "./Phases";
import { barBeat, barsOfGrid, gridOf, songLength } from "./song-time";
import { Sound } from "./Sound";
import { type Transport, transportError } from "./transport";

/** Why a text is not a time for Jump, or `undefined` when it is `m:ss`: minutes, a colon, and seconds from 00 to 59. */
const timeFault = (text: string): string | undefined => (/^\d{1,4}:[0-5]\d$/.test(text) ? undefined : "Type a time as m:ss, for example 1:30.");

/** The time of a text that `timeFault` accepts, in ms. */
const timeOf = (text: string): number => {
  const [minutes, seconds] = text.split(":").map(Number);
  return (minutes * 60 + seconds) * 1000;
};

/** The state of the transport while PERFORM is on: the deck that plays the open song with its pitch, and `No link` while the Playhead runs on after the link to VirtualDJ ended. */
const followState = (follows: OpenSongState["follows"]): string =>
  follows === null ? "Waiting for the song" : follows.linked ? `Follows deck ${follows.deck}, ${(follows.pitch / 10_000).toFixed(1)} %` : "No link";

/** The Load line: each part that has run, the Playhead first, then the Playhead error and the Audio hash. `undefined` while no part has run. */
function loadLine(load: Load): string | undefined {
  const parts = [loadPart("Playhead", load.playhead), loadPart("Playhead error", load.playhead_error), loadPart("Audio hash", load.audio_hash)].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : parts.join("; ");
}

/**
 * The phase of `data` at the Playhead `ms`, with the bars to its end, where a bar that began counts as one. `undefined` while the song has no phase there.
 */
function phaseNow(data: Song["data"], ms: number): string | undefined {
  if (typeof data !== "object") return undefined;
  const { phases, grid } = data.Read;
  const phase = phases.find((each) => each.start <= ms && ms < each.end);
  if (phase === undefined) return undefined;
  // The times are whole ms: without 1 ms less, a bar line could count one bar more.
  const bars = Math.max(1, Math.ceil((phase.end - ms - 1) / barsOfGrid(grid).every));
  return `${phase.label}, ${bars} ${bars === 1 ? "bar" : "bars"} to its end`;
}

/** A value of the open song that changes while the desk runs, with its label before it: nothing while it has no text. */
function Readout(props: { label: string; text: string | undefined }) {
  return (
    <Show when={props.text}>
      {(text) => (
        <>
          <small class="label" aria-hidden="true">{props.label}</small>
          <span role="timer" aria-label={props.label}>{text()}</span>
        </>
      )}
    </Show>
  );
}

/**
 * The part Open song of the view Song list: the open song with its title, its length, its Playhead and its phases. Play runs the Playhead on the time of the desk,
 * and the show of the song plays its cue at the Playhead. Play shows pressed while the Playhead runs. Pause holds the Playhead (SONG-PLAY-RUN). Once a part has run,
 * the part shows the Load that the engine reports: for the Playhead and the Audio hash, each with its Count, Median, 95th percentile and Worst
 * (SONG-PLAYHEAD-LOAD, LOAD-SUMMARY). A time that you type as m:ss in the field Jump and Enter move the Playhead there at once, forward or back, and it keeps its
 * state (SONG-JUMP). The switch PERFORM turns the follow of VirtualDJ on or off (SONG-PERFORM). While it is on, the part shows Waiting for the song, Play shows
 * Automatic, and a press on Play, Pause or Jump moves nothing: the engine refuses it, and the reason shows. `say` shows the reason of a refusal.
 * While it is off, a press on Play that starts the Playhead also plays the sound of the song there, in the page that got the press (SONG-PLAY-AUDIO).
 */
export function OpenSong(props: { engine: Engine; transport: Transport; song: Song | undefined; say: (reason: string) => void }) {
  const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);
  const playhead = createMemo(() => props.engine.picture()?.open_song.playhead ?? 0);
  /** The Bar . Beat of the open song at the Playhead, or `undefined` while the song has no beat grid. */
  const barBeatText = createMemo(() => {
    const song = props.song;
    const grid = song === undefined ? undefined : gridOf(song);
    return grid === undefined ? undefined : barBeat(grid, playhead());
  });
  /** The confidence of the analysis in the beat grid. A grid that a person corrected has none. */
  const gridConfidence = () => {
    const data = props.song?.data;
    const percent = typeof data === "object" ? data.Read.grid_confidence : null;
    return percent === null ? undefined : `${percent} %`;
  };
  /** The tempo of the desk with its source. */
  const tempo = () => {
    const clock = props.engine.picture()?.state.clock;
    return clock === undefined ? undefined : `${Math.round(clock.bpm)}, ${clock.selected}`;
  };
  /** Whether the Playhead runs. */
  const runs = () => props.engine.picture()?.open_song.runs ?? false;
  /** Whether PERFORM is on. */
  const perform = () => props.engine.picture()?.open_song.perform ?? false;
  /** The deck of VirtualDJ that the Playhead follows. */
  const follows = () => props.engine.picture()?.open_song.follows ?? null;
  /** The address of the file of the open song. */
  const address = () => (props.song === undefined ? undefined : props.engine.sound(props.song.hash));
  /** The Load line that the engine reports, or `undefined` until a part has run. */
  const load = () => {
    const report = props.engine.picture()?.load;
    return report === undefined ? undefined : loadLine(report);
  };
  const transport = async (name: "Play" | "Pause") => props.say((await props.transport.press(name)) ?? "");
  async function setPerform(on: boolean) {
    props.say(transportError(await props.engine.performSong(on), "PERFORM") ?? "");
  }
  /** A new object puts a new, empty field Jump in place of the old one: after a jump that the engine took, no typed text stays that the field would call not saved. */
  const [jumpField, setJumpField] = createSignal({});
  async function jump(text: string) {
    const error = transportError(await props.engine.jumpSong(timeOf(text)), "Jump");
    props.say(error ?? "");
    if (error === undefined) setJumpField({});
  }
  return (
    <section aria-label="Open song" class="open-song">
      <small class="label">Open song</small>
      <Show when={props.song} fallback={<small class="label">{NO_SONG}</small>}>
        {(song) => (
          <>
            <strong>{song().title}</strong>
            <span class="playhead">
              <span>{songLength(song().length)}</span>
              <Readout label="Grid confidence" text={gridConfidence()} />
            </span>
            <span class="playhead">
              <small class="label" aria-hidden="true">Playhead</small>
              <span role="timer" aria-label="Playhead">{songLength(playhead())}</span>
              <Readout label="Bar . Beat" text={barBeatText()} />
            </span>
            <span class="playhead">
              <Readout label="Tempo" text={tempo()} />
            </span>
            <span class="song-phase">
              <Readout label="Phase" text={phaseNow(song().data, playhead())} />
            </span>
            <div class="song-body">
              <div class="song-controls">
                <Button kind="toggle" label={perform() ? "Automatic" : "Play"} holds={["Play", "Automatic"]} state={runs() ? "on" : "off"} {...offWith(off())} onPress={() => void transport("Play")} />
                <Button label="Pause" {...offWith(off())} onPress={() => void transport("Pause")} />
                <Button kind="toggle" label="PERFORM" state={perform() ? "on" : "off"} {...offWith(off())} onPress={() => void setPerform(!perform())} />
                <Show when={jumpField()} keyed>
                  {(_fresh) => <Field kind="text" label="Jump" value="" placeholder="0:00" saves="enter" refuse={timeFault} {...offWith(off())} onText={(text) => void jump(text)} />}
                </Show>
                <Show when={perform()}>
                  <small class="label">{followState(follows())}</small>
                </Show>
              </div>
              <PhaseList data={song().data} />
            </div>
            <div class="song-load">
              <Show when={load()}>
                {(report) => (
                  <>
                    <small class="label" aria-hidden="true">Load</small>
                    <span role="group" aria-label="Load">{report()}</span>
                  </>
                )}
              </Show>
            </div>
          </>
        )}
      </Show>
      <Sound address={address()} playhead={playhead()} plays={props.transport.sounds()} />
    </section>
  );
}
