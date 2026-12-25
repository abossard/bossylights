import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, untrack, type Accessor } from "solid-js";
import { createForeground, type Engine } from "./engine";
import type { Body, Patched } from "./engine-api";
import type { Draws } from "./layouts";
import type { FixtureLight } from "./lights";
import { fixturesOf } from "./selection";
import { estimatedIn, rateOf, rateText, rowsOf, type DrawRate, type StageRow } from "./stage-rows";
import { Visualizer3D } from "./Visualizer3D";
import { LivePicture, LivePictures, Note, Stack, View } from "./kit/index";

/** The time over which the view counts its draws, in ms. */
const SPAN_MS = 1000;
const NO_DRAW: DrawRate = { frames_per_second: 0, frame_time: 0 };

/**
 * Counts the draws of the Visualizer while it shows: `drew` hears the time of each one in ms, and `rate` is that of the last second.
 * While the session log is on, the engine gets each rate, and it gets `null` when the view does not show.
 */
function createDrawRate(engine: Engine, draws: Accessor<Draws>, shows: Accessor<boolean>): { rate: Accessor<DrawRate>; drew: (time: number) => void } {
  const [rate, setRate] = createSignal({ draws: untrack(draws), ...NO_DRAW });
  let times: number[] = [];
  createEffect(() => {
    if (!shows()) return;
    let from = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      setRate((before) => ({ ...before, ...rateOf(times, now - from, before) }));
      [times, from] = [[], now];
    }, SPAN_MS);
    onCleanup(() => {
      clearInterval(timer);
      times = [];
      setRate((before) => ({ ...before, ...rateOf([], SPAN_MS, before) }));
    });
  });
  // The numbers of 2D say nothing about 3D.
  createEffect(on(draws, (now) => {
    times = [];
    setRate({ draws: now, ...NO_DRAW });
  }));
  const logs = createMemo(() => shows() && engine.ready() && (engine.picture()?.session_log.choice ?? "Off") !== "Off");
  createEffect(() => {
    if (!logs()) return;
    createEffect(() => void engine.visualizerDrew(rate()));
    onCleanup(() => void engine.visualizerDrew(null));
  });
  return { rate, drew: (time) => times.push(time) };
}

/** What the two pictures of the rig need. `drew` hears the time of each draw in ms. */
interface PictureProps {
  rows: Accessor<readonly StageRow[]>;
  lights: Accessor<ReadonlyMap<number, FixtureLight>>;
  shows: Accessor<boolean>;
  drew: (time: number) => void;
}

/** The rig in 2D: a disc or lines of pixels for each fixture. */
function Visualizer2D(props: PictureProps & { patch: Accessor<readonly Patched[]> }) {
  const names = createMemo(() => new Map(props.patch().map(({ fixture, name }) => [fixture, name])));
  const [lights, setLights] = createSignal<ReadonlyMap<number, FixtureLight>>(new Map());
  /** Puts the light on the pictures after the page has its new values, so the time is that of the draw alone. */
  const draw = () => {
    if (!untrack(props.shows)) return;
    const from = performance.now();
    setLights(() => untrack(props.lights));
    props.drew(performance.now() - from);
  };
  createEffect(on([props.lights, props.shows], () => queueMicrotask(draw)));
  return (
    <For each={props.rows().map(({ group }) => group)}>
      {(group) => (
        <Stack title={group ?? "No group"}>
          <LivePictures label={group ?? "No group"}>
            <For each={props.rows().find((row) => row.group === group)?.fixtures.map(({ fixture }) => fixture)}>
              {(fixture) => <Show when={lights().get(fixture)}>{(light) => <LivePicture pixels={light().pixels} columns={light().columns} fixture={names().get(fixture) ?? ""} named={light().percent === undefined} />}</Show>}
            </For>
          </LivePictures>
        </Stack>
      )}
    </For>
  );
}

/**
 * The view Visualizer: each patched fixture with its light at the output, in rows by group (VISUALIZER-LIVE). `draws` says if the layout has it in 2D or in 3D.
 * It draws only while it shows. A fixture that gives no light is dark, and in 2D its name stands beside it.
 */
export function Visualizer(props: { engine: Engine; shows: Accessor<boolean>; draws: Accessor<Draws>; lights: Accessor<ReadonlyMap<number, FixtureLight>>; bodies: Accessor<readonly Body[]> }) {
  const foreground = createForeground();
  const shows = createMemo(() => foreground() && props.shows());
  /** A layout without the view says nothing about it, so the picture stays for the next layout that has it. */
  const draws = createMemo<Draws>((was) => (props.shows() ? props.draws() : was), "2D");
  const { rate, drew } = createDrawRate(props.engine, draws, shows);
  const patch = createMemo(() => props.engine.picture()?.patch ?? []);
  const rows = createMemo(() => rowsOf((props.engine.picture()?.groups ?? []).map((group) => ({ name: group.name, fixtures: fixturesOf(group, patch()) })), patch()));
  const picture = { rows, shows, drew, lights: () => props.lights() };
  /** The fixtures with the estimate, as a sentence. In 2D a strobe is steady, so its flash is no estimate there. */
  const estimates = createMemo(() =>
    (draws() === "3D" ? (["Travel", "Flash"] as const) : (["Travel"] as const)).flatMap((estimate) => {
      const names = estimatedIn(estimate, props.bodies(), patch());
      return names.length > 0 ? [` ${estimate}: ${names.join(", ")}.`] : [];
    }),
  );
  return (
    <View name="Visualizer" reading={rateText(rate())}>
      <Show when={rows().length > 0} fallback={<Note>The show has no fixture.</Note>}>
        <Show when={draws() === "3D"} fallback={<Visualizer2D {...picture} patch={patch} />}>
          <Visualizer3D {...picture} bodies={() => props.bodies()} />
        </Show>
        <Stack tall>
          <Note>Estimates: size and beam of each fixture.{estimates()}</Note>
        </Stack>
      </Show>
    </View>
  );
}
