import { createEffect, createSignal, createUniqueId, Index, Show } from "solid-js";
import type { Engine } from "./engine";
import type { ChannelNumbers, Patched, Reply } from "./engine-api";
import { LEVEL_TEXT } from "./Phases";
import { Unread } from "./PlaybackControls";
import type { Picture } from "./picture";

type Answer = Extract<Reply, { Why: unknown }>["Why"];

/** One line of the Why view: its label and its text. */
type Line = { label: string; text: string };

const sameChannel = (one: ChannelNumbers, other: ChannelNumbers): boolean => one.universe === other.universe && one.address === other.address;

/** The fixture that uses `channel`. A free channel has none. */
const fixtureOn = (patch: Patched[], { universe, address }: ChannelNumbers): Patched | undefined =>
  patch.find((fixture) => fixture.universe === universe && address >= fixture.address && address < fixture.address + fixture.channels);

/**
 * The lines of the Why view: the channel, its fixture, the playback that plays, and the cue stack, the cue and the palette that give the channel its value (A 29).
 * When the cue of the playback refers to another cue stack, that cue stack gives the value (A 60).
 * A value of the show of a song has a level and no playback (SONG-SHOW).
 */
const linesOf = (picture: Picture, { channel, origin }: Answer): Line[] => {
  const fixture = fixtureOn(picture.patch, channel);
  const lines: Line[] = [{ label: "Channel", text: `${channel.universe}/${channel.address}` }, ...(fixture ? [{ label: "Fixture", text: fixture.name }] : [])];
  if (typeof origin !== "object") return lines;
  const { stack: shown, cue, palette } = "Song" in origin ? origin.Song : origin.CueStack;
  const button = "Song" in origin ? undefined : picture.buttons.find((each) => each.look === origin.CueStack.look);
  const stack = picture.looks.find((each) => each.look === shown);
  return [
    ...lines,
    ...("Song" in origin ? [{ label: "Level", text: LEVEL_TEXT[origin.Song.level] }] : []),
    ...(button ? [{ label: "Playback", text: `${button.playback} in column ${button.cell[0]}, row ${button.cell[1]}` }] : []),
    ...(stack ? [{ label: "Cue stack", text: stack.name }] : []),
    ...(cue === null ? [] : [{ label: "Cue", text: `Cue ${cue}` }]),
    ...(palette === null ? [] : [{ label: "Palette", text: palette }]),
  ];
};

/** What the Why view says when no cue stack gives the channel its value. */
const NOTES: Record<Exclude<Answer["origin"], object>, string> = {
  Programmer: "The programmer gives this channel its value.",
  Home: "No cue stack and no programmer value controls this channel.",
};

/**
 * The Why view of the selected channel (M1, A 28): the playback, the cue stack, the cue and the palette that give the channel its value at the output now.
 * It asks the engine again at each new picture, so it follows the output live. While it waits for an answer, a new picture or a new channel does not ask again.
 * When the answer comes after a new picture or a new channel, it asks again at once, so it drops no change.
 */
export function Why(props: { engine: Engine; channel: ChannelNumbers | undefined }) {
  const [answer, setAnswer] = createSignal<Answer>();
  const [again, askAgain] = createSignal(0);
  let asking = false;
  let missed = false;
  createEffect(() => {
    props.engine.picture();
    again();
    const channel = props.channel;
    if (channel === undefined) return;
    if (asking) {
      missed = true;
      return;
    }
    asking = true;
    void props.engine.why(channel).then((reply) => {
      asking = false;
      setAnswer(typeof reply === "object" && "Why" in reply ? reply.Why : undefined);
      if (missed) {
        missed = false;
        askAgain((count) => count + 1);
      }
    });
  });
  /** The lines and the note for the selected channel. An answer for the channel before is not shown. */
  const view = () => {
    const [picture, now, channel] = [props.engine.picture(), answer(), props.channel];
    if (!picture || !now || !channel || !sameChannel(now.channel, channel)) return undefined;
    return { lines: linesOf(picture, now), note: typeof now.origin === "object" ? undefined : NOTES[now.origin], programmer: now.origin === "Programmer" };
  };
  return (
    <section aria-label="Why" class="why">
      <Show when={props.channel} fallback={<p class="label">Select a channel on the universe grid.</p>}>
        <Show when={view()}>
          {(now) => (
            <>
              <dl class="why-lines">
                <Index each={now().lines}>
                  {(line) => {
                    const label = createUniqueId();
                    return (
                      <>
                        <dt id={label} class="label">
                          {line().label}
                        </dt>
                        <dd aria-labelledby={label}>{line().text}</dd>
                      </>
                    );
                  }}
                </Index>
              </dl>
              <Show when={now().note}>{(note) => <p class="label" classList={{ "why-programmer": now().programmer }}>{note()}</p>}</Show>
            </>
          )}
        </Show>
      </Show>
      <Unread engine={props.engine} place="Why" />
    </section>
  );
}
