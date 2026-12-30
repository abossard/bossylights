// The keyboard: 1 rule for all widgets. Tab goes to the next widget, the arrows go through its things, and the thing with the frame is what Enter presses and what takes a typed number. Space is always Go.
// A widget does nothing for it. Its buttons and fields are in reach as they are. A thing that is no button, or that the arrows also select, has `item` from parts.jsx:
//   data-item="now": it is selected, so Tab and the first arrow go to it. "frame": the arrows came to it. "press": Enter. data-own: it uses the arrows itself. data-value: it takes a number, and "value" gives it.
import { s, set } from "./store.js";
import { bring } from "./parts.jsx";

const ZONES = ".b-menu, .t-bar, .t-start, .b-strip, .b-bench > .b-widget, .b-dock, footer > .b-over", THINGS = 'button, select, input, textarea, summary, [role="slider"], [role="application"], [data-press], [data-item]';
const DIR = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [1, -1], ArrowDown: [1, 1] }, FIELD = "input:not([type=range], [type=checkbox], [type=color]), textarea";
const box = (e) => e.getBoundingClientRect(), active = () => (document.activeElement === document.body ? null : document.activeElement);
const things = (zone) => [...zone.querySelectorAll(THINGS)].filter((e) => !e.disabled && e.type !== "file" && e.getClientRects().length && !e.closest('[aria-hidden="true"], [inert]') && (e.tabIndex >= 0 || e.dataset.item !== undefined));
/** The thing around a button that is inside of a thing, for example a time in the row of a cue. */
const around = (e) => e.parentElement?.closest("[data-item]"), last = new Map();
const zones = () => [...document.querySelectorAll(ZONES)].filter((z) => things(z).length).sort((a, b) => { const rank = (z) => (z.matches(".b-menu") ? 0 : z.matches(".t-bar") ? 1 : z.closest("footer") ? 3 : 2); return rank(a) - rank(b) || box(a).left - box(b).left || box(a).top - box(b).top; });
/** Where he is in a widget: the selected thing, else the one that had the frame last, else the first one. */
const at = (zone) => { const all = things(zone); return all.find((e) => e.dataset.item === "now") ?? all.find((e) => e === last.get(zone)) ?? all.find((e) => e.dataset.item !== undefined) ?? all.find((e) => e.closest(".b-body")) ?? all[0]; };
/** Gives the frame to a thing, and brings it into view. A box that stops only at the start of a line would move it away again, so it does that only for the mouse. `e`: the arrow that brought him there, so a thing that the arrows select is selected. */
export function frame(el, e) {
  if (!el) return; el.focus({ preventScroll: true }); last.set(el.closest(ZONES), el); for (let b = el.parentElement; b && b !== document.body; b = b.parentElement) { const css = getComputedStyle(b); if (b.scrollHeight <= b.clientHeight + 1 || !/auto|scroll/.test(css.overflowY)) continue; if (css.scrollSnapType !== "none") { b.style.scrollSnapType = "none"; b.addEventListener("wheel", () => { b.style.scrollSnapType = ""; }, { once: true }); } bring(b, el); }
  if (e) el.dispatchEvent(new CustomEvent("frame", { detail: e }));
}
/** The nearest thing in this direction. */
function nearest(from, list, [down, sign]) {
  const span = (e) => { const b = box(e), [lo, hi, x, y] = down ? [b.top, b.bottom, b.left, b.right] : [b.left, b.right, b.top, b.bottom]; return sign > 0 ? [lo, hi, x, y] : [-hi, -lo, x, y]; }, [lo, hi, x, y] = span(from);
  const far = (e) => { const [a, b, c, d] = span(e), side = Math.max(0, c - y, x - d); return a < hi - Math.min(hi - lo, b - a) / 2 || (!down && side > -2 && Math.min(y, d) - Math.max(x, c) < 3) ? Infinity : Math.max(0, a - hi) + side * 2 + Math.abs(c + d - x - y) / 40; };
  return list.map((e) => [far(e), e]).filter(([n]) => n < Infinity).sort((p, q) => p[0] - q[0])[0]?.[1];
}
/** A field for 2 values takes the arrows only after Enter, until Enter or Escape: else nobody could go past it. */
let inside = null; const PAD = '[role="application"]';
/** Is this an arrow that a slider does not use? One that stands up uses up and down, and one that lies uses left and right. */
export const crosses = (e) => { const el = active(), dir = DIR[e.key]; if (el !== inside) inside = null; return !!dir && !e.metaKey && !e.altKey && !!el && (el.matches(PAD) ? !inside : el.matches('input[type="range"], [role="slider"]') && (box(el).height > box(el).width) !== !!dir[0]); };
/** An arrow: to the next thing of the widget that he works in. True when it did something. */
export function arrow(e, own) {
  const page = s.record && document.querySelector(".b-page")?.closest(ZONES), el = active(), start = document.querySelector(".t-start"), zone = page || el?.closest(ZONES) || start || document.querySelector(`.b-bench > [data-widget="${s.used}"]`), dir = DIR[e.key]; if (!zone || !dir) return own();
  const from = el && zone.contains(el) && el.matches(THINGS) ? el : null;
  if (!from) { if (!start && own()) return true; const now = at(zone), all = things(zone); if (now?.dataset.item !== "now") { frame(now, e); return true; } return go(now, all, dir, e); }
  if (from.closest("[data-own]") && own()) return true;
  if (from.matches(`${PAD}, input[type="range"], [role="slider"]`) && !crosses(e)) return false;
  if (from.matches(FIELD)) { const { value, selectionStart: a, selectionEnd: b } = from; if (!dir[0] && value && (a !== b || a !== (dir[1] > 0 ? value.length : 0))) return false; if (from.matches(".b-search") && dir[0] && dir[1] > 0) { frame(at(zone) === from ? nearest(from, things(zone), dir) : at(zone), e); return true; } }
  return go(from, things(zone), dir, e);
}
function go(from, all, dir, e) {
  const outer = around(from), top = all.filter((x) => !around(x)), inner = (x) => all.filter((y) => around(y) === x); let to;
  if (outer && !dir[0]) to = nearest(from, inner(outer), dir) ?? (dir[1] < 0 ? outer : null);
  to ??= nearest(outer ?? from, top, dir); if (outer && dir[0] && to) to = inner(to).sort((a, b) => Math.abs(box(a).left - box(from).left) - Math.abs(box(b).left - box(from).left))[0] ?? to;
  // At the end of a line: what is inside of this thing, then the next line.
  if (!to && !dir[0]) to = (!outer && dir[1] > 0 && inner(from)[0]) || top[top.indexOf(outer ?? from) + dir[1]];
  if (to) frame(to, e); return true;
}
/** Tab: from a field to the next field of its widget, else to the next widget. */
export function tab(back) {
  const list = zones(), el = active(), here = list.findIndex((z) => z.contains(el)), by = back ? -1 : 1; if (!list.length) return;
  if (here >= 0 && el.matches(FIELD)) { const all = things(list[here]).filter((e) => e.matches(FIELD)), next = all[all.indexOf(el) + by]; if (next) return frame(next); }
  const used = list.findIndex((z) => z.dataset.widget === s.used); frame(at(list[here >= 0 ? (here + by + list.length) % list.length : Math.max(0, used)]));
}
/** Enter on the thing with the frame. False when Enter is for the action of the widget: that action works on the thing that he selected. */
export function enter(e) {
  const el = active(); if (!el || !el.closest(ZONES)) return false; if (e.repeat) return true;
  if (el.tagName === "SELECT") { el.showPicker?.(); return true; } if (el.matches(PAD)) { inside = inside ? null : el; set("say", inside ? "The arrows change it now. Press Enter to go on" : ""); return true; }
  if (el.dataset.item === "") el.dispatchEvent(new CustomEvent("frame", { detail: e })); if (!el.dispatchEvent(new CustomEvent("press", { cancelable: true, detail: e }))) return true;
  if (!el.matches("button, summary, input[type=checkbox], [data-press]")) return false; el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey })); return true;
}
/** A typed number on a slider or on a fader of the page: a field opens over it, and Enter gives the number. True when the thing with the frame takes numbers. */
export function number(text) {
  const el = active(); if (!el?.matches('input[type="range"], [data-value]')) return false;
  const b = box(el), w = document.body.clientWidth, h = document.body.clientHeight; set("typing", { text, el, left: `${(b.left / w) * 100}%`, top: `${(b.top / h) * 100}%`, name: el.getAttribute("aria-label") ?? el.closest("label")?.querySelector("span")?.textContent ?? el.title }); return true;
}
/** Gives the typed number to its slider. */
export function typed(text) {
  const { el } = s.typing, v = Number(text); set("typing", null); el.focus({ preventScroll: true }); if (text === null || Number.isNaN(v) || !`${text}`.trim()) return;
  if (el.dataset.value !== undefined) el.dispatchEvent(new CustomEvent("value", { detail: Math.max(0, Math.min(100, v)) })); else { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }
}
