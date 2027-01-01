import { children, createEffect, createMemo, createSignal, For, on, onCleanup, untrack, type JSX } from "solid-js";
import { blocksIn, drawnRows, heightOf, type Drawn, type Heights } from "./drawn-rows";

const TIMES = 3;
/** The element that scrolls the rows. */
const scrollerOf = (row: HTMLElement): HTMLElement => {
  let at = row.parentElement;
  while (at && !/auto|scroll/.test(getComputedStyle(at).overflowY)) at = at.parentElement;
  return at ?? document.documentElement;
};

/**
 * The rows of a list, each with its key. A list of up to 200 rows has all of them. A longer one has only the rows near the view, and empty space of the same height for the others.
 * The first rows, the row with the keyboard and the row `keep` are always there, so the arrows and a search find them.
 */
export function Rows<Key extends string | number>(props: { of: readonly Key[]; as: "li" | "div"; keep?: Key | undefined; children: (key: Key) => JSX.Element }) {
  const elements = new Map<Key, HTMLElement>();
  const [drawn, setDrawn] = createSignal<Drawn<Key>>({ first: 0, last: 0, held: undefined, heights: { usual: 0, of: new Map() } });
  const blocks = createMemo(() => blocksIn(props.of.length));
  const list = createMemo(() => drawnRows(props.of, drawn(), props.keep));
  let scroller: HTMLElement | undefined;

  /** The height of each block that has its rows on the page now. The others keep the last one. */
  const measured = (): Heights => {
    const { heights, first, last } = drawn();
    const of = new Map(heights.of);
    let [sum, count] = [0, 0];
    for (const { block, from, to } of blocks()) {
      if (block !== 0 && (block < first || block > last)) continue;
      const [top, end] = [elements.get(props.of[from]!), elements.get(props.of[to - 1]!)];
      if (!top?.isConnected || !end?.isConnected) continue;
      // The space between 2 rows is part of the height.
      const next = end.nextElementSibling;
      const height = (next && !next.hasAttribute("data-space") ? next.getBoundingClientRect().top : end.getBoundingClientRect().bottom) - top.getBoundingClientRect().top;
      if (height <= 0) continue;
      of.set(block, height);
      sum += height;
      count += to - from;
    }
    return count === 0 ? heights : { usual: sum / count, of };
  };
  /** Draws the rows that are near the view now. The first row in the view stays at its place. It answers whether other rows are on the page now. */
  const draw = () => untrack((): boolean => {
    const top = elements.get(props.of[0]!);
    if (blocks().length === 0 || !top?.isConnected || !scroller) return false;
    const view = scroller.getBoundingClientRect();
    if (view.height === 0) return false;
    const now = drawn();
    const heights = measured();
    // The spaces still have the usual height from before.
    const onPage: Heights = { usual: now.heights.usual || heights.usual, of: heights.of };
    const start = top.getBoundingClientRect().top;
    const [from, to] = [view.top - view.height - start, view.bottom + view.height - start];
    let [at, first, last] = [0, blocks().length - 1, 0];
    for (const each of blocks()) {
      const next = at + heightOf(onPage, each);
      if (next > from && at < to) { first = Math.min(first, each.block); last = each.block; }
      at = next;
    }
    const held = [...elements].find(([, row]) => row.isConnected && row.contains(document.activeElement))?.[0];
    if (now.first === first && now.last === last && now.held === held && now.heights.usual !== 0) return false;
    const stays = [...elements].map(([, row]) => row).filter((row) => row.isConnected && row.getBoundingClientRect().bottom > view.top).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
    const was = stays?.getBoundingClientRect().top;
    setDrawn({ first, last, held, heights });
    if (stays?.isConnected && was !== undefined) scroller.scrollTop += stays.getBoundingClientRect().top - was;
    return true;
  });
  /** After a jump, the first drawing measures rows, so the second one can find other rows in the view. */
  const look = () => { for (let times = 0; times < TIMES && draw(); times++); };

  const isLong = createMemo(() => blocks().length > 0);
  createEffect(on(isLong, (now) => {
    const row = now ? elements.get(props.of[0]!) : undefined;
    if (!row) return;
    const at = scrollerOf(row);
    scroller = at;
    // The browser must not move the view too.
    at.style.overflowAnchor = "none";
    const size = new ResizeObserver(() => { untrack(() => setDrawn({ ...drawn(), heights: { ...drawn().heights, of: new Map() } })); look(); });
    size.observe(at);
    at.addEventListener("scroll", look, { passive: true });
    // The empty space has its height at once, so a caller can scroll to the row `keep` of a new list.
    look();
    onCleanup(() => { size.disconnect(); at.removeEventListener("scroll", look); at.style.overflowAnchor = ""; scroller = undefined; });
  }));
  createEffect(on(() => props.of, look, { defer: true }));

  return (
    <For each={list().rows}>
      {(row) => {
        if (typeof row === "object") {
          const height = () => `${list().spaces[row.space] ?? 0}px`;
          return props.as === "li" ? <li class="f-space" data-space role="presentation" style={{ height: height() }} /> : <div class="f-space" data-space role="presentation" style={{ height: height() }} />;
        }
        const key = row as Key;
        const element = children(() => props.children(key))();
        if (element instanceof HTMLElement) { elements.set(key, element); onCleanup(() => { if (elements.get(key) === element) elements.delete(key); }); }
        return element;
      }}
    </For>
  );
}
