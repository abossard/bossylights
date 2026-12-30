import { createSignal, For, onCleanup, Show } from "solid-js";
import { Button } from "../kit/index";
import { useInside } from "./store";
import "./tours.css";

/** The ways to start, side by side over the layout. The line at the top, the dock and the keys work while it is open. */
export function Start() {
  const { tour } = useInside();
  return (
    <Show when={tour.isOpen()}>
      <section class="t-start" aria-label="Start">
        <span class="t-skip"><Button local filled label={tour.isFirst() ? "Skip" : "Back to the desk"} sub="Esc" onPress={tour.close} /></span>
        <div class="t-all">
          <header><h1>Where do you want to start?</h1><p>Each way is a short tour on the desk itself. You press the controls, and what you create stays in your show.</p></header>
          <div class="t-ways">
            <For each={tour.ways}>
              {({ id, name, text, gives, steps }) => (
                <button type="button" aria-label={name} onClick={() => tour.start(id)}>
                  <b>{name}</b><span>{text}</span>
                  <small><i>{tour.isDone(id) ? "✓ Done" : `${steps.length} steps`}</i>{gives}</small>
                </button>
              )}
            </For>
          </div>
        </div>
      </section>
    </Show>
  );
}

/** The line of the tour above the layout: the step of now, or what he has at the end. */
export function TourBar() {
  const { tour } = useInside();
  const step = () => { const now = tour.now(); return now?.is === "step" ? now : undefined; };
  const nameOf = (id: string) => tour.ways.find((way) => way.id === id)?.name ?? id;
  return (
    <Show when={tour.now()}>
      {(now) => (
        <section class="t-bar" aria-label="Tour">
          <b class="t-name">{now().way.name}</b>
          <Show when={step()} fallback={
            <>
              <p class="t-say" role="status"><b>{now().way.gives}.</b> {now().way.end}</p>
              <div class="t-next"><span>These ways use it too:</span><For each={now().way.next}>{(id) => <Button local label={nameOf(id)} onPress={() => tour.start(id)} />}</For></div>
              <Button local label="All ways" onPress={tour.open} />
              <Button local filled label="Close" onPress={tour.leave} />
            </>
          }>
            {(at) => (
              <>
                <span class="t-dots" aria-hidden="true"><For each={at().way.steps}>{(_, index) => <i data-on={index() <= at().step ? "" : undefined} />}</For></span>
                <span class="t-count">{at().step + 1} of {at().way.steps.length}</span>
                <p class="t-say" role="status"><Show when={at().waits}><small>The tour waits for you. To go on: </small></Show>{tour.says()}</p>
                <Show when={tour.isHidden()}><Button local label="Show me" onPress={tour.showWidget} /></Show>
                <Button local label="Skip this step" onPress={tour.skipStep} />
                <Button local label="All ways" onPress={tour.open} />
                <Button local filled label="Leave the tour" onPress={tour.leave} />
              </>
            )}
          </Show>
        </section>
      )}
    </Show>
  );
}

/** The marks around the controls of this step. A press goes through them. */
export function TourMarks() {
  const { tour } = useInside();
  const [high, setHigh] = createSignal(innerHeight);
  const resize = () => setHigh(innerHeight);
  window.addEventListener("resize", resize);
  onCleanup(() => window.removeEventListener("resize", resize));
  return (
    <For each={tour.marks()}>
      {({ word, box }) => (
        <div class="t-mark" data-low={box.bottom + 34 < high() ? "" : undefined} data-end={box.left > innerWidth * 0.8 ? "" : undefined} style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }}><span>{word}</span></div>
      )}
    </For>
  );
}
