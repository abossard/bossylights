import { For, onMount, Show } from "solid-js";
import { Button, Facts, Notice } from "../kit/index";
import { useInside } from "./store";
import "./guides.css";

/** The ways to start, side by side over the layout. The line at the top, the dock and the keys work while it is open. */
export function Start() {
  const { guide } = useInside();
  const Ways = (props: { advanced: boolean }) => (
    <div class="g-ways">
      <For each={guide.ways.filter(({ advanced = false }) => advanced === props.advanced)}>
        {({ id, name, gives, steps }) => (
          <button type="button" aria-label={name} onClick={() => guide.start(id)}>
            <b>{name}</b>
            <small><i>{guide.isDone(id) ? "✓ Done" : `${steps.length} steps`}</i>{gives}</small>
          </button>
        )}
      </For>
    </div>
  );
  return (
    <Show when={guide.isOpen()}>
      <section class="g-start" aria-label="Start">
        <span class="g-skip"><Button local filled label={guide.isFirst() ? "Skip" : "Back to the desk"} sub="Esc" onPress={guide.close} /></span>
        <div class="g-all">
          <header><h1>Guides</h1></header>
          <Ways advanced={false} />
          <h2>Advanced</h2>
          <Ways advanced />
        </div>
      </section>
    </Show>
  );
}

/** The line of the guide above the layout: the step of now, or what he has at the end. */
export function GuideBar() {
  const { guide } = useInside();
  const step = () => { const now = guide.now(); return now?.is === "step" ? now : undefined; };
  const isSkipped = () => { const now = guide.now(); return now?.is === "end" && now.skipped; };
  const nameOf = (id: string) => guide.ways.find((way) => way.id === id)?.name ?? id;
  return (
    <Show when={guide.now()}>
      {(now) => (
        <section class="g-bar" aria-label="Guide">
          <b class="g-name">{now().way.name}</b>
          <Show when={step()} fallback={
            <>
              <div class="g-say" role="status">
                <Show when={guide.missing()} fallback={
                  <Show when={!isSkipped()} fallback={<Facts of={[[["Steps", "skipped"]]]} />}>
                    <b>{now().way.gives}</b><Facts of={[guide.ends()]} /><span>{now().way.say}</span>
                  </Show>
                }>
                  {(missing) => <Notice thing={missing().thing} wrong={missing().wrong} facts={missing().facts}>{missing().say}</Notice>}
                </Show>
              </div>
              <div class="g-next"><span>Next</span><For each={now().way.next}>{(id) => <Button local label={nameOf(id)} onPress={() => guide.start(id)} />}</For></div>
              <Button local label="All guides" onPress={guide.open} />
              <Button local filled label="Close" onPress={guide.leave} />
            </>
          }>
            {(at) => (
              <>
                <span class="g-dots" aria-hidden="true"><For each={at().way.steps}>{(_, index) => <i data-on={index() <= at().step ? "" : undefined} />}</For></span>
                <span class="g-count">{at().step + 1} of {at().way.steps.length}</span>
                <p class="g-say" role="status"><Show when={at().waits}><small>Paused </small></Show>{guide.says()}</p>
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

const GAP = 4;
const overlap = (a: DOMRect, b: DOMRect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** Where the word at a mark goes: under the control, over it or beside it. It is the first place in the window that covers no text, or else the one that covers the least. */
function placeOfWord(mark: DOMRect, { width, height }: DOMRect, texts: readonly DOMRect[]) {
  const [start, center, end] = [mark.left, mark.left + (mark.width - width) / 2, mark.right - width];
  const [below, middle, above] = [mark.bottom + GAP, mark.top + (mark.height - height) / 2, mark.top - GAP - height];
  const places = [[start, below], [end, below], [start, above], [end, above], [mark.right + GAP, middle], [mark.left - GAP - width, middle], [center, below], [center, above]]
    .map(([x, y]) => new DOMRect(x, y, width, height))
    .filter(({ left, top, right, bottom }) => left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight)
    .map((place) => ({ place, covers: texts.reduce((sum, text) => sum + overlap(place, text), 0) }));
  return places.sort((a, b) => a.covers - b.covers)[0]?.place;
}

/** The text that he can read now, the fields, and the other marks. */
function textBoxes(own: Element) {
  const boxes = [...document.querySelectorAll("input, select, .g-mark")].filter((each) => each !== own).map((each) => each.getBoundingClientRect());
  const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const parent = node.parentElement;
    if (!parent || !node.textContent?.trim() || parent.closest(".g-mark") || !parent.checkVisibility({ visibilityProperty: true })) continue;
    range.selectNodeContents(node);
    // Text behind a menu or the start view is not on the screen.
    for (const box of range.getClientRects()) if (parent.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) boxes.push(box);
  }
  return boxes;
}

function Mark(props: { word: string; box: DOMRect; isField: boolean }) {
  let mark!: HTMLDivElement;
  let word!: HTMLSpanElement;
  onMount(() => {
    // A field says under itself why it refuses a text, after the mark is there: the word stays off this area.
    const { left, bottom, width, height } = mark.getBoundingClientRect();
    const under = props.isField ? [new DOMRect(left, bottom, width, 3 * height)] : [];
    const place = placeOfWord(mark.getBoundingClientRect(), word.getBoundingClientRect(), [...textBoxes(mark), ...under]);
    if (place) Object.assign(word.style, { left: `${place.x}px`, top: `${place.y}px` });
  });
  return <div ref={mark} class="g-mark" style={{ left: `${props.box.left}px`, top: `${props.box.top}px`, width: `${props.box.width}px`, height: `${props.box.height}px` }}><span ref={word}>{props.word}</span></div>;
}

/** The marks around the controls of this step. A press goes through them. */
export function GuideMarks() {
  const { guide } = useInside();
  return <For each={guide.marks()}>{(mark) => <Mark word={mark.word} box={mark.box} isField={mark.isField} />}</For>;
}
