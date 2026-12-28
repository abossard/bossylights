// The Visualizer in a window of its own (STRIPS): how it opens, which window draws, and full screen. The engine knows who holds the view: 1 connection, until it ends.
import { createEffect, createSignal, onCleanup, untrack, type Accessor } from "solid-js";
import { engineAddress, type Engine } from "./engine";

/**
 * What a window does with the Visualizer. Only `drawing` draws.
 *
 * | event                       | connecting       | waiting    | drawing    |
 * |-----------------------------|------------------|------------|------------|
 * | the engine connected        | asks for the view |           |            |
 * | the engine accepts          | drawing          | drawing    |            |
 * | another window has the view | waiting          | stays      |            |
 * | a picture says it is free   |                  | asks again | stays      |
 * | the connection ends         | stays            | connecting | connecting |
 */
export type Turn = "connecting" | "waiting" | "drawing";

/** The turn of the own window. An answer that a lost connection did not give changes nothing. */
export function createTurn(engine: Engine): Accessor<Turn> {
  const [turn, setTurn] = createSignal<Turn>("connecting");
  const ask = async () => {
    const reply = await engine.holdVisualizer();
    if (reply !== undefined) setTurn(reply === "Accepted" ? "drawing" : "waiting");
  };
  createEffect(() => {
    if (!engine.ready()) setTurn("connecting");
    else if (turn() === "connecting" || (turn() === "waiting" && engine.picture()?.visualizer_window === false)) void ask();
  });
  return turn;
}

/** Whether this page is the own window of the Visualizer, and not the desk. */
export const isOwnWindow = () => new URLSearchParams(location.search).get("view") === "Visualizer";

/** Opens the own window, or loads its page again. Gives the reason when the browser does not open it. Call it in the press itself, or the browser blocks it. */
export function openOwnWindow(): string {
  const address = engineAddress();
  if (!("url" in address)) return "";
  const opened = window.open(`${location.pathname}?${new URLSearchParams({ view: "Visualizer", engine: address.url.href })}`, "bossylights-visualizer", "popup");
  opened?.focus();
  // The app opens the window by itself, so its page gets none.
  return opened || "__TAURI__" in window ? "" : "The browser did not open the window. Allow pop-up windows for this page.";
}

/** Full screen of the element that `of` gives. The browser owns the state. It ends when `may` is false. `press` gives the reason when it does not start. */
export function createFullScreen(of: () => HTMLElement | undefined, may: Accessor<boolean>): { full: Accessor<boolean>; press: () => Promise<string> } {
  const now = () => document.fullscreenElement !== null;
  const [full, setFull] = createSignal(now());
  const changed = () => setFull(now());
  document.addEventListener("fullscreenchange", changed);
  onCleanup(() => document.removeEventListener("fullscreenchange", changed));
  // Escape can end it at the same time. Then there is nothing left to end.
  const end = () => document.exitFullscreen().catch(() => undefined);
  createEffect(() => {
    if (full() && !may()) void end();
  });
  const press = async () => {
    if (untrack(full)) await end();
    else {
      try {
        await of()?.requestFullscreen();
      } catch (fault) {
        console.error(fault);
        return "This window cannot show the Visualizer in full screen.";
      }
    }
    return "";
  };
  return { full, press };
}
