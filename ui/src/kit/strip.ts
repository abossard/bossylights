// What scrolls so that the operator keeps a control: the picked button of a line, and a control that moves in its view. And how high the buttons of a group are that can scroll.
import { createEffect, onCleanup } from "solid-js";

/** How far a line scrolls until `low` to `high` is in its part `from` to `to` that shows: 0 when it is there. */
const past = (low: number, high: number, from: number, to: number): number => (low < from ? low - from : high > to ? high - to : 0);

/** The picked button is scrolled into the line around it, with the space that the line has around its buttons, when it is picked and when the line gets another size. The page around the line never moves. */
export function keepInStrip(button: HTMLElement) {
  const strip = button.parentElement;
  if (!strip) return;
  const sizes = new ResizeObserver(() => {
    const s = strip.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    const space = parseFloat(getComputedStyle(strip).paddingTop);
    strip.scrollBy(past(b.left - space, b.right + space, s.left, s.right), past(b.top - space, b.bottom + space, s.top, s.bottom));
  });
  sizes.observe(strip);
  onCleanup(() => sizes.disconnect());
}

/** `group` has `data-roomy` while all its buttons show with no scroll at the height of a target. It is measured at each new size of the group, and when `buttons` changes. */
export function keepRoomy(group: HTMLElement, buttons: () => unknown) {
  const measure = () => {
    group.toggleAttribute("data-roomy", true);
    group.toggleAttribute("data-roomy", group.scrollHeight <= group.clientHeight);
  };
  const sizes = new ResizeObserver(measure);
  sizes.observe(group);
  onCleanup(() => sizes.disconnect());
  createEffect(() => {
    buttons();
    measure();
  });
}

/** Keeps the place of `control` on the screen: the answer scrolls its view until `control` is there again, and gives the focus back to the control that had it. */
export function keepPlace(control: HTMLElement): () => void {
  const { top } = control.getBoundingClientRect();
  const focus = document.activeElement;
  return () => {
    control.closest(".k-view-body")?.scrollBy(0, control.getBoundingClientRect().top - top);
    if (focus instanceof HTMLElement) focus.focus({ preventScroll: true });
  };
}
