import { createMemo, createSignal, For, Show } from "solid-js";
import { Rate } from "../round/Round.jsx";
import { ratings } from "../round/ratings.js";
import { ELEMENTS, PATH } from "./path.js";
import "./guide.css";

const EDGE = "bossylights-round2-guide-edge";
const read = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, String(value)); } catch { /* The browser gives no storage. */ } };

const [edge, setEdge] = createSignal(read(EDGE, "bottom"));
export const guideEdge = edge;

function pan(direction) {
  const box = document.querySelector(".desk-pan");
  box?.scrollBy({ left: direction * box.clientWidth * 0.8, behavior: "smooth" });
}

// The guide of a desk: a bar that stays at the top or the bottom of the screen, and a panel with the step and its ratings.
// Each round makes its own guide from its path, its elements and the key of its step in the browser.
export function createGuide(PATH, ELEMENTS, STEP) {
  const [step, setStep] = createSignal(Math.min(Math.max(Number(read(STEP, 0)) || 0, 0), PATH.length - 1));
  const [open, setOpen] = createSignal(false);
  function goStep(n) {
    const next = Math.min(Math.max(n, 0), PATH.length - 1);
    setStep(next);
    write(STEP, next);
    setOpen(true);
  }
  function Guide() {
    const current = () => PATH[step()];
    const rated = createMemo(() => current()[2].filter((id) => ratings[id]?.score).length);
    const flip = () => { const next = edge() === "bottom" ? "top" : "bottom"; setEdge(next); write(EDGE, next); };
    return (
      <aside class="guide" data-edge={edge()} data-open={open() ? "" : undefined} aria-label="Guide">
        <Show when={open()}>
          <div class="guide-panel">
            <p class="guide-text">{current()[1]}</p>
            <For each={current()[2]}>
              {(id) => (
                <div class="guide-rate">
                  <h4>{ELEMENTS[id][0]}</h4>
                  <p>{ELEMENTS[id][1]}</p>
                  <Rate id={id} label={ELEMENTS[id][0]} />
                </div>
              )}
            </For>
          </div>
        </Show>
        <div class="guide-bar">
          <button type="button" class="guide-btn" disabled={step() === 0} onClick={() => goStep(step() - 1)} aria-label="Previous step">‹</button>
          <button type="button" class="guide-title" aria-expanded={open()} onClick={() => setOpen(!open())}>
            <small>{step() + 1}/{PATH.length} · rated {rated()}/{current()[2].length}</small>
            <b>{current()[0]}</b>
          </button>
          <button type="button" class="guide-btn" disabled={step() === PATH.length - 1} onClick={() => goStep(step() + 1)} aria-label="Next step">›</button>
          <span class="guide-pan">
            <button type="button" class="guide-btn" onClick={() => pan(-1)} aria-label="Move the desk to the left">◀</button>
            <button type="button" class="guide-btn" onClick={() => pan(1)} aria-label="Move the desk to the right">▶</button>
          </span>
          <button type="button" class="guide-btn" onClick={flip} aria-label={edge() === "bottom" ? "Move the guide to the top" : "Move the guide to the bottom"}>{edge() === "bottom" ? "⤒" : "⤓"}</button>
        </div>
      </aside>
    );
  }
  return { goStep, Guide };
}

export const { Guide, goStep } = createGuide(PATH, ELEMENTS, "bossylights-round2-step");
