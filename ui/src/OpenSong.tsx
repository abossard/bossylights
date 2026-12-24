import { createEffect, createMemo, createSignal, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Reply } from "./engine-api";
import { type Load, loadPart, type Song } from "./picture";
import { Button, Field, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";
import { NO_SONG, PhaseList } from "./Phases";
import { Sound } from "./Sound";

/** The key line while PERFORM is on (SONG-PERFORM): why Play, Pause and Jump move nothing. */
const PERFORM_ON = "The Playhead follows VirtualDJ. Set PERFORM off to use Play, Pause and Jump.";

/** Why the engine did not take a press on Play, Pause or PERFORM, or a time for Jump: a text, or `undefined` when it did. */
function transportError(reply: Reply | undefined, name: "Play" | "Pause" | "Jump" | "PERFORM"): string | undefined {
  if (reply === "Accepted") return undefined;
  if (typeof reply === "object" && "Refused" in reply && reply.Refused.reason === "Perform") return PERFORM_ON;
  return reply === undefined ? "The engine disconnected before answering." : `The engine did not take ${name}. Try again.`;
}

/** Why a text is not a time for Jump, or `undefined` when it is `m:ss`: minutes, a colon, and seconds from 00 to 59. */
const timeFault = (text: string): string | undefined => (/^\d{1,4}:[0-5]\d$/.test(text) ? undefined : "Type a time as m:ss, for example 1:30.");

/** The time of a text that `timeFault` accepts, in ms. */
const timeOf = (text: string): number => {
  const [minutes, seconds] = text.split(":").map(Number);
  return (minutes * 60 + seconds) * 1000;
};

/** The length of a song, or the place of the Playhead, as `m:ss`, in whole seconds. `ms` is the time in ms. */
export function songLength(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The Load line: each part that has run, the Playhead first, then the Audio hash. `undefined` while no part has run. */
function loadLine(load: Load): string | undefined {
  const parts = [loadPart("Playhead", load.playhead), loadPart("Audio hash", load.audio_hash)].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : parts.join("; ");
}

/** The beats in a bar of the beat grid. */
const BEATS_IN_BAR = 4;

/**
 * The beat grid of a song: the one that the operator selects, and with no selection the first that is not `null` in the order VirtualDJ, the analysis, the BPM tag
 * (SONG-GRID-SHAPE, A 187). A grid of the song data goes before all of them (SONG-DATA). The selection comes with PHASE-GRID. `undefined` while the song has no beat grid.
 */
export function gridOf(song: Song) {
  if (typeof song.data === "object") return song.data.Read.grid;
  return song.grids.virtualdj ?? song.grids.analysis ?? song.grids.tag ?? undefined;
}

/** The decimal time from the picture as an integer and the number of its units per ms. */
function decimalTime(ms: number) {
  if (Number.isInteger(ms)) return { units: BigInt(ms), scale: 1n };
  const [digits, exponent = "0"] = ms.toString().split("e");
  const [whole, fraction = ""] = digits.split(".");
  return { units: BigInt(whole + fraction), scale: 10n ** BigInt(fraction.length - Number(exponent)) };
}

/** The last beat at or before the Playhead, counted from zero. The Playhead gives whole ms. */
function beatIndex(start: number, period: number, ms: number): number {
  const elapsed = ms - start;
  const position = elapsed / period;
  const nearest = Math.round(position) * period;
  // Only use the size of the rounding error to decide when to calculate with exact decimals, not to accept a later beat.
  const roundoff = Number.EPSILON * (Math.abs(start) + elapsed + nearest);
  if (Math.abs(nearest - elapsed) > roundoff) return Math.floor(position);

  const bar = decimalTime(start);
  const beat = decimalTime(period);
  const elapsedUnits = BigInt(ms) * bar.scale - bar.units;
  return Number((elapsedUnits * beat.scale) / (bar.scale * beat.units));
}

/**
 * The bar and the beat of the beat grid `grid` at the Playhead `ms`, as `bar.beat`: the beat that began last, at or before `ms`. Bar 1 begins at `bar_1_ms`, and a beat comes each `period_ms` after it.
 * `undefined` while the Playhead is before bar 1.
 */
function barBeat(grid: { bar_1_ms: number; period_ms: number }, ms: number): string | undefined {
  if (ms < grid.bar_1_ms) return undefined;
  const beat = beatIndex(grid.bar_1_ms, grid.period_ms, ms);
  return `${Math.floor(beat / BEATS_IN_BAR) + 1}.${(beat % BEATS_IN_BAR) + 1}`;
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
  const bars = Math.max(1, Math.ceil((phase.end - ms - 1) / (BEATS_IN_BAR * grid.period_ms)));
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
export function OpenSong(props: { engine: Engine; song: Song | undefined; say: (reason: string) => void }) {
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
  /** Whether a press on Play in this page started the Playhead. Only then this page sounds, so 2 pages do not play the song twice. */
  const [played, setPlayed] = createSignal(false);
  /** Whether Play runs the Playhead, and not a deck of VirtualDJ. */
  const playRuns = createMemo(() => runs() && !perform());
  createEffect(() => {
    if (!playRuns()) setPlayed(false);
  });
  const sounds = () => played() && playRuns() && props.engine.ready();
  /** The address of the file of the open song. */
  const address = () => (props.song === undefined ? undefined : props.engine.sound(props.song.hash));
  /** The Load line that the engine reports, or `undefined` until a part has run. */
  const load = () => {
    const report = props.engine.picture()?.load;
    return report === undefined ? undefined : loadLine(report);
  };
  async function transport(name: "Play" | "Pause") {
    const ran = playRuns();
    const reply = await (name === "Play" ? props.engine.playSong() : props.engine.pauseSong());
    props.say(transportError(reply, name) ?? "");
    // Play while the Playhead runs starts nothing: the page that sounds stays the one that sounds.
    if (reply === "Accepted") setPlayed(name === "Play" && (played() || !ran));
  }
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
            <span>{songLength(song().length)}</span>
            <span class="playhead">
              <small class="label" aria-hidden="true">Playhead</small>
              <span role="timer" aria-label="Playhead">{songLength(playhead())}</span>
              <Readout label="Bar . Beat" text={barBeatText()} />
            </span>
            <span class="playhead">
              <Readout label="Grid confidence" text={gridConfidence()} />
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
                  <small class="label">Waiting for the song</small>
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
      <Sound address={address()} playhead={playhead()} plays={sounds()} />
    </section>
  );
}
