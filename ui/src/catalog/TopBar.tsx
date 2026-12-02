// The whole top bar on one page, as DESIGN.md lays it out: Row 1 the status, Row 2 the workspaces (#433).
// Every control is live, in the situation picked above the bar. The bar is as wide as a screen of 1,024 px.
// Row 1 is wider than that: it is not clipped, shrunk or wrapped, and its width is shown in px. #481 decides what fits.
import { createEffect, createSignal, createUniqueId, For, onCleanup, onMount, Show } from "solid-js";
import { ENGINE_GONE, SITUATIONS, type SituationId } from "../controls/situations.ts";
import type { Control } from "../controls/spec.ts";
import { named, Picker } from "../kit/index.ts";
import { act, type Act } from "./act.ts";
import { TOP_BAR } from "./compose.ts";
import { Live } from "./Live.tsx";
import { inSituation, type Look } from "./look.ts";
import { LEARN_BAR } from "./samples.ts";

/** The situations the bar is seen in: with the window closed it is not there. */
const SEEN = SITUATIONS.filter((s) => s.id !== "window-closed");

export function TopBar(props: { controls: readonly Control[] }) {
  const rows = TOP_BAR.map((ids) => ids.flatMap((id) => props.controls.find((c) => c.id === id) ?? []));
  const fresh = (situation: SituationId): Record<string, Look> => Object.fromEntries(rows.flat().map((c) => [c.id, inSituation(c, situation)]));
  const [situation, setSituation] = createSignal<SituationId>("live-off");
  const [looks, setLooks] = createSignal(fresh("live-off"));
  const pick = (name: string) => {
    const s = SEEN.find((x) => x.name === name)?.id ?? "live-off";
    setSituation(s);
    setLooks(fresh(s));
  };
  const play = (control: Control) => (gesture: Act) => setLooks({ ...looks(), [control.id]: act(control, looks()[control.id] ?? inSituation(control, situation()), gesture).look });
  const learnStep = () => LEARN_BAR[looks()["top.learn"]?.at ?? ""];

  // The banner says why every control is off while the engine is gone: they point to it and say it no more.
  const banner = createUniqueId();
  const said = { reason: ENGINE_GONE, by: banner };

  // How wide the content of Row 1 is, from the left edge of its first control to the right edge of its last: a measure of the page as drawn.
  const [width, setWidth] = createSignal(0);
  let first: HTMLDivElement | undefined;
  const measure = () => {
    const kids = [...(first?.children ?? [])];
    const [left, right] = [kids[0]?.getBoundingClientRect().left ?? 0, kids.at(-1)?.getBoundingClientRect().right ?? 0];
    setWidth(Math.round(right - left));
  };
  const watch = new ResizeObserver(measure);
  onMount(() => {
    for (const child of first?.children ?? []) watch.observe(child);
  });
  onCleanup(() => watch.disconnect());
  createEffect(() => {
    looks();
    measure();
  });

  const placed = (c: Control) => (
    <Show when={!looks()[c.id]?.gone}>
      <div class="c-bar-item" data-control={c.id}>
        <Live control={c} look={looks()[c.id] ?? inSituation(c, situation())} act={play(c)} said={said} />
      </div>
    </Show>
  );

  return (
    <article class="c-page" data-top-bar-page>
      <header class="c-page-head">
        <p class="c-crumb">Every screen</p>
        <h1>Top bar</h1>
        <p class="c-does">Row 1 is the status, Row 2 the workspaces. Pick a situation: each control is as wide in every one.</p>
      </header>
      <Picker kind="list" label="Situation" options={named(SEEN.map((s) => s.name))} picked={SEEN.find((s) => s.id === situation())?.name ?? ""} onPick={pick} />
      <p class="c-fact" data-row-width>
        Row 1 is {width().toLocaleString("en-US")} px wide. A screen of 1,024 px gives it 1,000 px.
      </p>
      <div class="c-bar" data-bar>
        <div class="c-bar-row" data-row="1" ref={(el) => (first = el)}>
          <For each={rows[0]}>{placed}</For>
        </div>
        <div class="c-bar-row" data-row="2">
          <For each={rows[1]?.filter((c) => c.id !== "top.trouble")}>{placed}</For>
          <div class="c-bar-end" id={banner}>
            <For each={rows[1]?.filter((c) => c.id === "top.trouble")}>{placed}</For>
          </div>
        </div>
        <Show when={learnStep()}>{(step) => <p class="c-bar-learn" role="status">{step()}</p>}</Show>
      </div>
    </article>
  );
}
