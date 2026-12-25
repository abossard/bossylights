// The checks over time (DESIGN 3.3): pure functions on the frames that the fake devices of a test recorded (`frames.ts`).
// A check names a fixture and a channel. The marks of the rig give the DMX address of each channel and the universes that each output sends.
// A channel name that the fixture has one time for each cell, for example "Red" of a strip, names the channel of each cell.
// A check reads each output that sends the universe of the channel, with the patch and the outputs of the mark at the start of its time span.
// It gives each failure: the time, the fixture, the channel, its DMX address, the output, the value that came and the value that the rule wants.
// A device that has no frame in the time span of a check gives a failure "no frame": a check cannot pass with no frames.
import type { Frame } from "./frames";

/** A channel of a fixture: its name in the fixture definition and its DMX address. */
export type Channel = { name: string; universe: number; address: number };

/**
 * The patch and the outputs of the engine from the time `t` on, until the next mark: each fixture with its channels, and for each output
 * the name of its device in the frame log, its universes and its frames a second.
 */
export type Rig = {
  t: number;
  fixtures: Array<{ name: string; channels: Channel[] }>;
  outputs: Array<{ output: number; device: string; first: number; count: number; rate: number }>;
};

/** What a test recorded: each frame of its devices, and each mark of its rig in the order of their time. */
export type Recording = { frames: Frame[]; rigs: Rig[] };

/** A place where the frames break a rule: the time of the frame, the channel at one output, the value that came and the value that the rule wants. */
export type Failure = { t: number; fixture: string; channel: string; address: string; output: number; got: number | string; want: number | string };

/** One check: its rule, what it names, its time span, and each failure. No failure: the check passes. */
export type Checked = { check: string; fixture: string; channel: string; from: number; to: number; failures: Failure[] };

/** The time of a frame in milliseconds: its engine time in virtual time, else the time that its device got it. */
export const timeOf = (frame: Frame): number => frame.t ?? frame.received;

export const seconds = (t: number): string => `${(t / 1000).toFixed(3)} s`;

/** One channel at one output: the byte of the channel in each frame of the device, and the time between 2 frames. */
type Place = { channel: string; address: string; output: number; device: string; at: number; period: number };

/** The places of `channel` of `fixture` in `rig`, at each output that sends its universe. */
function placesIn(rig: Rig, fixture: string, channel: string): Place[] {
  const own = rig.fixtures.find((each) => each.name === fixture);
  if (!own) throw new Error(`The rig at ${seconds(rig.t)} has no fixture ${fixture}.`);
  return own.channels
    .filter(({ name }) => name === channel)
    .flatMap(({ name, universe, address }) =>
      rig.outputs
        .filter(({ first, count }) => universe >= first && universe < first + count)
        .map(({ output, device, first, rate }) => ({ channel: name, address: `${universe}/${address}`, output, device, at: (universe - first) * 512 + address - 1, period: 1000 / rate })),
    );
}

/**
 * The places of `channel` of `fixture` by the mark of the rig at `from`.
 * A change of these places by a later mark before `to` stops the check: a patch change or an output change inside the time span.
 */
function placesOf(rigs: Rig[], fixture: string, channel: string, from: number, to: number): Place[] {
  const rig = rigs.filter(({ t }) => t <= from).at(-1);
  if (!rig) throw new Error(`The rig has no mark at or before ${seconds(from)}. Mark the rig before the time span of the check.`);
  const places = placesIn(rig, fixture, channel);
  if (places.length === 0) throw new Error(`No output sends ${channel} of ${fixture} at ${seconds(from)}.`);
  const changed = rigs.find((each) => each.t > from && each.t <= to && JSON.stringify(placesIn(each, fixture, channel)) !== JSON.stringify(places));
  if (changed) throw new Error(`The patch or the outputs of ${fixture} changed at ${seconds(changed.t)}, inside the time span from ${seconds(from)} to ${seconds(to)}. Make one check before the change and one after.`);
  return places;
}

/** The frames of `device` from `from` to `to`, both included. */
const during = (frames: Frame[], device: string, from: number, to: number): Frame[] =>
  frames.filter((frame) => frame.device === device && timeOf(frame) >= from && timeOf(frame) <= to);

const failureAt = (fixture: string, { channel, address, output }: Place, t: number, got: number | string, want: number | string): Failure => ({ t, fixture, channel, address, output, got, want });

/** The failures that `rule` finds in the frames of the device of `place` from `from` to `to`. No frame: one failure at `from`. */
function inFrames(frames: Frame[], fixture: string, place: Place, from: number, to: number, rule: (own: Frame[]) => Failure[]): Failure[] {
  const own = during(frames, place.device, from, to);
  return own.length === 0 ? [failureAt(fixture, place, from, "no frame", "a frame")] : rule(own);
}

const checked = (check: string, fixture: string, channel: string, from: number, to: number, failures: Failure[]): Checked => ({
  check,
  fixture,
  channel,
  from,
  to,
  failures: failures.sort((a, b) => a.t - b.t),
});

/** `channel` of `fixture` has `value` in each frame from `from` to `to`. */
export function expectValue({ frames, rigs }: Recording, { fixture, channel, from, to, value }: { fixture: string; channel: string; from: number; to: number; value: number }): Checked {
  const failures = placesOf(rigs, fixture, channel, from, to).flatMap((place) =>
    inFrames(frames, fixture, place, from, to, (own) =>
      own.filter((frame) => frame.channels[place.at] !== value).map((frame) => failureAt(fixture, place, timeOf(frame), frame.channels[place.at], value)),
    ),
  );
  return checked("value", fixture, channel, from, to, failures);
}

/** `channel` of `fixture` does not change from `from` to `to`: each frame has the value of the first frame. */
export function expectUnchanged({ frames, rigs }: Recording, { fixture, channel, from, to }: { fixture: string; channel: string; from: number; to: number }): Checked {
  const failures = placesOf(rigs, fixture, channel, from, to).flatMap((place) =>
    inFrames(frames, fixture, place, from, to, ([first, ...rest]) =>
      rest.filter((frame) => frame.channels[place.at] !== first.channels[place.at]).map((frame) => failureAt(fixture, place, timeOf(frame), frame.channels[place.at], first.channels[place.at])),
    ),
  );
  return checked("unchanged", fixture, channel, from, to, failures);
}

/**
 * `channel` of `fixture` fades in a straight line from `start` at `from` to `end` at `to`, and then stays at `end`.
 * With `intensity`, the channel is a colour of a light with no dimmer: the intensity of the light, from 0 to 1, goes in its own straight line
 * from `intensity.start` at `from` to `intensity.end` at `to`, and each frame has the colour of the line times the intensity of the line.
 * With `bend`, the line has one bend: it goes straight from `start` to `bend.value` at `bend.at`, and from there straight to `end`.
 * A frame passes when its value is in the values of the line from `frames` frames before it to `frames` frames after it, plus or minus `value`.
 * The check reads the frames until `frames` + 1 frames after `to`.
 */
export function expectFade(
  { frames, rigs }: Recording,
  { fixture, channel, from, to, start, end, bend, intensity, tolerance }: { fixture: string; channel: string; from: number; to: number; start: number; end: number; bend?: { at: number; value: number }; intensity?: { start: number; end: number }; tolerance: { frames: number; value: number } },
): Checked {
  const along = (t: number, first: number, last: number, [a, b] = [from, to]) => first + (last - first) * Math.min(1, Math.max(0, (t - a) / (b - a)));
  const value = (t: number) => (!bend ? along(t, start, end) : t < bend.at ? along(t, start, bend.value, [from, bend.at]) : along(t, bend.value, end, [bend.at, to]));
  const line = (t: number) => value(t) * (intensity ? along(t, intensity.start, intensity.end) : 1);
  const failures = placesOf(rigs, fixture, channel, from, to).flatMap((place) => {
    const slack = tolerance.frames * place.period;
    return inFrames(frames, fixture, place, from, to + slack + place.period, (own) =>
      own.flatMap((frame) => {
        const [a, b] = [line(timeOf(frame) - slack), line(timeOf(frame) + slack)];
        const [low, high] = [Math.max(0, Math.floor(Math.min(a, b)) - tolerance.value), Math.min(255, Math.ceil(Math.max(a, b)) + tolerance.value)];
        const got = frame.channels[place.at];
        return got < low || got > high ? [failureAt(fixture, place, timeOf(frame), got, `${low} to ${high}`)] : [];
      }),
    );
  });
  return checked("fade", fixture, channel, from, to, failures);
}

/**
 * The time of the first frame of `device` after the time `after`. In virtual time each command runs one engine frame. So when `after` is `clock.now()`
 * directly before a press, it is the time of the frame of the press, also when no channel changes in that frame.
 */
export function frameAfter(frames: Frame[], device: string, after: number): number {
  const times = frames.filter((frame) => frame.device === device && timeOf(frame) > after).map(timeOf);
  if (times.length === 0) throw new Error(`The device ${device} got no frame after ${seconds(after)}.`);
  return Math.min(...times);
}

/**
 * Each output that sends `channel` of `fixture` sends each frame from `from` to `to`: no time between 2 frames is 2 frame times or more,
 * and the DDP sequence numbers (1 to 15, then 1 again) have no gap. The start and the end of the time span count as frames.
 * A failure is at the time of each lost frame.
 */
export function expectNoDroppedFrames({ frames, rigs }: Recording, { fixture, channel, from, to }: { fixture: string; channel: string; from: number; to: number }): Checked {
  const failures = placesOf(rigs, fixture, channel, from, to).flatMap((place) => {
    const own = during(frames, place.device, from, to);
    const times = [from, ...own.map(timeOf), to];
    return times.slice(1).flatMap((t, at) => {
      const [a, b] = [own[at - 1], own[at]];
      const bySequence = a?.seq !== undefined && b?.seq !== undefined ? ((b.seq - a.seq + 15) % 15) - 1 : 0;
      const lost = Math.max(0, Math.round((t - times[at]) / place.period) - 1, bySequence);
      return Array.from({ length: lost }, (_, k) => failureAt(fixture, place, times[at] + ((k + 1) * (t - times[at])) / (lost + 1), "no frame", "a frame"));
    });
  });
  return checked("frames", fixture, channel, from, to, failures);
}

/**
 * The light of `fixture` peaks on each beat: `channel` of all its cells together has its highest value until the next beat at most `late` ms after the beat. `beats` are the engine times of the beats,
 * and the last one only ends the time of the beat before it. A light with 1 value in the time of a beat has no peak there. A failure is at the time of the late peak, or of the beat with no peak.
 */
export function expectPeaksOnBeats({ frames, rigs }: Recording, { fixture, channel, beats, late }: { fixture: string; channel: string; beats: number[]; late: number }): Checked {
  const [from, to] = [beats[0], beats[beats.length - 1]];
  const places = placesOf(rigs, fixture, channel, from, to);
  const failures = [...new Set(places.map(({ output }) => output))].flatMap((output) => {
    const cells = places.filter((place) => place.output === output);
    const light = (frame: Frame) => cells.reduce((sum, { at }) => sum + frame.channels[at], 0);
    return beats.slice(1).flatMap((next, n) =>
      inFrames(frames, fixture, cells[0], beats[n], next, (own) => {
        const levels = own.map(light);
        const highest = Math.max(...levels);
        const peak = timeOf(own[levels.indexOf(highest)]);
        const want = `a peak at most ${late} ms after the beat`;
        if (highest === Math.min(...levels)) return [failureAt(fixture, cells[0], beats[n], "no peak", want)];
        return peak - beats[n] > late ? [failureAt(fixture, cells[0], peak, `a peak ${(peak - beats[n]).toFixed(1)} ms after the beat`, want)] : [];
      }),
    );
  });
  return checked("peaks", fixture, channel, from, to, failures);
}

/** The failures of `check` in words: how many, and the first. */
export function failureText({ check, fixture, channel, from, to, failures }: Checked): string {
  const [first] = failures;
  const what = `The check "${check}" of ${fixture}, ${channel}, from ${seconds(from)} to ${seconds(to)}`;
  return first ? `${what} has ${failures.length} failures. The first is at ${seconds(first.t)}, ${first.channel} at ${first.address}, output ${first.output}: got ${first.got}, want ${first.want}.` : `${what} has no failure.`;
}
