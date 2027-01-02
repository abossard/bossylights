// The light of a cue or of a cue stack that he does not play, and the bodies to draw it with.
import { createEffect, createMemo, createSignal, type Accessor } from "solid-js";
import type { Engine } from "../engine";
import type { Body, StageLight } from "../engine-api";
import { useFabric } from "./store";
import type { Topic } from "./today";

/** What gives the light: 1 cue alone, or a press on the button of a cue stack. */
export type LightOf = Extract<Topic, { light: unknown }>["light"];
type Lights = ReadonlyMap<number, { stage: StageLight }>;

const DARK: Lights = new Map();
/** A still picture shows the light this long after the press, in ms: then a cue with a Fade in has its values. */
const STILL = 20_000;

/** The bodies of the fixtures. The engine tells them again after a change of the patch. */
export function createBodies(engine: Engine): Accessor<readonly Body[]> {
  const [bodies, setBodies] = createSignal<readonly Body[]>([]);
  const patch = createMemo(() => engine.picture()?.patch);
  createEffect(() => {
    if (engine.ready() && patch()) void engine.bodies().then((reply) => typeof reply === "object" && "Bodies" in reply && setBodies(reply.Bodies.bodies));
  });
  return bodies;
}

const lightsOf = ({ fixtures }: { fixtures: readonly StageLight[] }): Lights => new Map(fixtures.map((stage) => [stage.fixture, { stage }] as const));

/** The light of `of` for each fixture. `moves`: it goes on with the time, else it is the light after the fades. */
export function useLightOf(of: Accessor<LightOf | undefined>, moves = false): Accessor<Lights> {
  const answer = useFabric().watch(() => { const light = of(); return light && { light, at: moves ? "Now" : { After: [STILL] } }; });
  return createMemo(() => {
    const now = answer();
    return now && "Light" in now && now.Light.at[0] ? lightsOf(now.Light.at[0]) : DARK;
  });
}

/** So long a path is, in ms, and the time between 2 of its points. */
const PATH = { long: 4000, step: 125 };
const TIMES = Array.from({ length: PATH.long / PATH.step + 1 }, (_, at) => STILL + at * PATH.step);
const givesNone = (lights: Lights) => [...lights.values()].every(({ stage }) => !stage.percent && !stage.haze);
/** The angles of the heads, to compare them. */
const anglesOf = ({ heads }: StageLight) => heads.map(({ pan, tilt }) => [Math.round(pan), Math.round(tilt)].join()).join(" ");
const WHITE = 235;

/**
 * The picture of a cue that he does not play. A cue that sets no intensity, for example only a movement, shows its heads in white, with the path of each one.
 * `moves`: the picture goes on with the time.
 */
export function useLookOf(of: Accessor<LightOf | undefined>, moves: Accessor<boolean>) {
  const { watch } = useFabric();
  const answerAt = (times: Accessor<"Now" | { After: number[] } | undefined>) => watch(() => { const [light, now] = [of(), times()]; return light && now && { light, at: now }; });
  const lightsAt = (answer: ReturnType<typeof answerAt>) => createMemo(() => { const now = answer(); return now && "Light" in now ? now.Light.at.map(lightsOf) : []; });
  const first = answerAt(() => ({ After: [STILL] }));
  const still = lightsAt(first);
  /** The engine did not answer yet, or a script has no picture yet. */
  const waits = (answer: typeof first) => { const now = answer(); return !(now && "Light" in now) || now.Light.at.some(({ scripts }) => scripts.some(({ shows }) => shows === "Waits")); };
  const comes = createMemo(() => waits(first));
  const isOut = createMemo(() => !comes() && still()[0] !== undefined && givesNone(still()[0]!));
  const path = answerAt(() => (isOut() ? { After: TIMES } : undefined));
  const series = lightsAt(path);
  const now = lightsAt(answerAt(() => (moves() ? "Now" : undefined)));
  /** A cue that flashes can be dark at the first time. */
  const lit = createMemo(() => (isOut() ? series().find((lights) => !givesNone(lights)) : still()[0]));
  const isDark = createMemo(() => isOut() && !waits(path) && series().length > 0 && lit() === undefined);
  /** It sets no intensity at all, so its colours and movements show in white. With an intensity of 0 it is dark. */
  const isWhite = createMemo(() => { const now = first(); return isDark() && now !== undefined && "Light" in now && !now.Light.sets_intensity; });
  /** The fixtures that the cue moves. */
  const moved = createMemo(() => new Set(isWhite() ? [...series()[0]!.keys()].filter((id) => new Set(series().map((lights) => { const light = lights.get(id); return light && anglesOf(light.stage); })).size > 1 || !/^(0,0 ?)*$/.test(anglesOf(series()[0]!.get(id)!.stage).replaceAll("-0", "0"))) : []));
  const inWhite = (lights: Lights): Lights => new Map([...lights].map(([id, { stage }]) => [id, { stage: moved().has(id) ? { ...stage, rgb: stage.rgb.map(() => WHITE), percent: 100 } : stage }]));
  return {
    comes,
    isDark,
    isWhite,
    lights: createMemo(() => { const shown = (moves() && now()[0]) || lit() || series()[0] || DARK; return isWhite() ? inWhite(shown) : shown; }),
    path: createMemo(() => (isWhite() && moved().size > 0 ? series().map(inWhite) : undefined)),
  };
}
