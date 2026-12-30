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

/** The light of `of` for each fixture. `moves`: it goes on with the time, else it is the light after the fades. */
export function useLightOf(of: Accessor<LightOf | undefined>, moves = false): Accessor<Lights> {
  const answer = useFabric().watch(() => { const light = of(); return light && { light, at: moves ? "Now" : { After: [STILL] } }; });
  return createMemo(() => {
    const now = answer();
    return now && "Light" in now ? new Map(now.Light.at[0]?.fixtures.map((stage) => [stage.fixture, { stage }] as const)) : DARK;
  });
}
