import { createSignal, For, onCleanup, Show } from "solid-js";
import { Button } from "../kit/index";
import { useInside } from "./store";
import "./guides.css";

/** The ways to start, side by side over the layout. The line at the top, the dock and the keys work while it is open. */
export function Start() {
  const { guide } = useInside();
  return (
    <Show when={guide.isOpen()}>
      <section class="g-start" aria-label="Start">
        <span class="g-skip"><Button local filled label={guide.isFirst() ? "Skip" : "Back to the desk"} sub="Esc" onPress={guide.close} /></span>
        <div class="g-all">
          <header><h1>Where do you want to start?</h1><p>Short guides that use the real controls of the desk. Everything that you create stays in your show.</p></header>
          <div class="g-ways">
            <For each={guide.ways}>
              {({ id, name, text, gives, steps }) => (
                <button type="button" aria-label={name} onClick={() => guide.start(id)}>
                  <b>{name}</b><span>{text}</span>
                  <small><i>{guide.isDone(id) ? "✓ Done" : `${steps.length} steps`}</i>{gives}</small>
                </button>
              )}
            </For>
          </div>
        </div>
      </section>
    </Show>
  );
}

/** The line of the guide above the layout: the step of now, or what he has at the end. */
export function GuideBar() {
  const { guide } = useInside();
  const step = () => { const now = guide.now(); return now?.is === "step" ? now : undefined; };
  const nameOf = (id: string) => guide.ways.find((way) => way.id === id)?.name ?? id;
  return (
    <Show when={guide.now()}>
      {(now) => (
        <section class="g-bar" aria-label="Guide">
          <b class="g-name">{now().way.name}</b>
          <Show when={step()} fallback={
            <>
              <p class="g-say" role="status"><b>{now().way.gives}.</b> {now().way.end}</p>
              <div class="g-next"><span>Try these next:</span><For each={now().way.next}>{(id) => <Button local label={nameOf(id)} onPress={() => guide.start(id)} />}</For></div>
              <Button local label="All guides" onPress={guide.open} />
              <Button local filled label="Close" onPress={guide.leave} />
            </>
          }>
            {(at) => (
              <>
                <span class="g-dots" aria-hidden="true"><For each={at().way.steps}>{(_, index) => <i data-on={index() <= at().step ? "" : undefined} />}</For></span>
                <span class="g-count">{at().step + 1} of {at().way.steps.length}</span>
                <p class="g-say" role="status"><Show when={at().waits}><small>The guide is paused. To continue: </small></Show>{guide.says()}</p>
                <Show when={guide.isHidden()}><Button local label="Show me" onPress={guide.showWidget} /></Show>
                <Button local label="Skip this step" onPress={guide.skipStep} />
                <Button local label="All guides" onPress={guide.open} />
                <Button local filled label="End guide" onPress={guide.leave} />
              </>
            )}
          </Show>
        </section>
      )}
    </Show>
  );
}

/** The marks around the controls of this step. A press goes through them. */
export function GuideMarks() {
  const { guide } = useInside();
  const [high, setHigh] = createSignal(innerHeight);
  const resize = () => setHigh(innerHeight);
  window.addEventListener("resize", resize);
  onCleanup(() => window.removeEventListener("resize", resize));
  return (
    <For each={guide.marks()}>
      {({ word, box }) => (
        <div class="g-mark" data-low={box.bottom + 34 < high() ? "" : undefined} data-end={box.left > innerWidth * 0.8 ? "" : undefined} style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }}><span>{word}</span></div>
      )}
    </For>
  );
}
