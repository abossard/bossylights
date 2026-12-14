import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Dynamic, render } from "solid-js/web";
import { createDesk } from "../concepts/engine.js";
import "../concepts/concepts.css";
import "../round2/round2.css";
import { DESK_LAYOUTS, faultOf, freeCells, grid, hide, isDeskLayout, MOST_STORED, move, place, regionOf, sameLayout, size, sizeOf, swap, VIEW_NAMES } from "./layouts.js";
import { roundThreeShow } from "./show.js";
import { LayoutOptions, Layouts, Options, PageOptions, PINNED, R3_VIEWS, ToolLine } from "./views.jsx";

const FRAME_MS = 66;
const SOURCE = "round-3";
// The stored layouts stay in this browser, as the stand-in for the show file.
const STORE = "bossylights-desk-round-3-layouts";
const copy = (value) => JSON.parse(JSON.stringify(value));
function readStored() {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "[]").filter((l) => !faultOf(l) && !isDeskLayout(l.name));
  } catch {
    return [];
  }
}

// One region of the grid with its view. While Arrange is on, a cover takes each press: the view stays live, but a press only selects it.
function Region(props) {
  const ctx = props.ctx;
  const region = () => regionOf(ctx.shown(), props.view) ?? { view: props.view, at: [1, 1, 1, 1] };
  const at = () => region().at;
  const head = () => (props.view === "centre" ? `Programmer · ${ctx.desk.state.attribute ?? "Intensity"}` : VIEW_NAMES[props.view]);
  // The cost of the Visualizer: the frames a second and the time of one frame.
  const cost = () => (props.view === "visualizer" && ctx.cost() ? `${ctx.cost().fps} fps · ${ctx.cost().ms.toFixed(1)} ms a frame` : "");
  return (
    <section
      class="region"
      data-view={props.view}
      data-size={sizeOf(region())}
      data-picked={ctx.picked()?.view === props.view ? "" : undefined}
      style={{ "grid-column": `${at()[0]} / span ${at()[2]}`, "grid-row": `${at()[1]} / span ${at()[3]}` }}
      aria-label={VIEW_NAMES[props.view]}
    >
      <Show when={sizeOf(region()) !== "strip"}>
        <header class="view-head"><h2>{head()}<Show when={cost()}><small> {cost()}</small></Show></h2></header>
      </Show>
      <div class="view-body">
        <Dynamic component={R3_VIEWS[props.view]} ctx={ctx} size={sizeOf(region())} region={region()} />
      </div>
      <Show when={ctx.arrange()}>
        <button type="button" class="r3-cover" aria-label={`Arrange: ${VIEW_NAMES[props.view]}`} aria-pressed={ctx.picked()?.view === props.view ? "true" : "false"} onClick={() => ctx.pick({ view: props.view })}>
          <b>{VIEW_NAMES[props.view]}</b>
          <span>{at()[2]} by {at()[3]}</span>
        </button>
      </Show>
    </section>
  );
}

// A pinned view of the bar: it is in each layout, and Arrange does not take it.
function Pinned(props) {
  return (
    <section class="region" data-view={props.view} data-size="strip" data-pin="">
      <div class="view-body"><Dynamic component={PINNED[props.pin]} ctx={props.ctx} size="strip" /></div>
    </section>
  );
}

export function Desk() {
  const desk = createDesk({ show: roundThreeShow });
  const [stored, setStored] = createSignal(readStored());
  // What shows: a copy of the layout of the last press on a layout button, with each change of Arrange.
  const [shown, setShown] = createSignal(copy(DESK_LAYOUTS[0]));
  const [past, setPast] = createSignal([]);
  const [arrange, setArrange] = createSignal(false);
  const [picked, setPicked] = createSignal(null);
  const [cost, setCost] = createSignal(null);
  const [note, setNote] = createSignal("");
  const [nameText, setNameText] = createSignal("");
  const stages = new Set();
  const all = () => [...DESK_LAYOUTS, ...stored()];
  const find = (name) => all().find((l) => l.name === name);
  const changed = createMemo(() => !sameLayout(shown(), find(shown().name) ?? shown()));
  const views = createMemo(() => shown().regions.map((r) => r.view), [], { equals: (a, b) => a.join() === b.join() });
  let noteTimer = 0;
  const say = (text) => { setNote(text); clearTimeout(noteTimer); noteTimer = setTimeout(() => setNote(""), 4000); };
  const keep = (list) => {
    setStored(list);
    try {
      localStorage.setItem(STORE, JSON.stringify(list));
    } catch {
      desk.refuse("This browser does not keep the layout.");
    }
  };
  const show = (next) => { setPast([...past().slice(-49), shown()]); setShown(next); };
  // One change of Arrange: a calculation gives the new layout or a refusal. Lock prevents each change.
  const change = (next) => {
    if (desk.state.lock) return desk.refuse("The layout is locked.");
    if (typeof next === "string") return desk.refuse(next);
    show(next);
    return true;
  };

  const ctx = {
    concept: { id: "r3", name: "Round 3", title: "The final layout" },
    desk, stages, cost, setCost, shown, changed, arrange, picked, note, nameText, setNameText,
    names: createMemo(() => all().map((l) => l.name), [], { equals: (a, b) => a.join() === b.join() }),
    canUndo: () => past().length > 0,
    // A press on a layout button shows the layout as the show file holds it. Undo gives a lost change back.
    recall(name) {
      if (shown().name === name && !changed()) return;
      if (changed()) show(copy(find(name)));
      else setShown(copy(find(name)));
      setPicked(null);
      setNameText(isDeskLayout(name) ? "" : name);
    },
    toggleArrange() {
      if (!arrange() && desk.state.lock) return desk.refuse("The layout is locked.");
      desk.set({ tool: null, moving: null });
      setPicked(null);
      setArrange(!arrange());
    },
    // A press on a free cell moves the selected view there. With no view selected, it selects the cell for a new view.
    pick(what) {
      const now = picked();
      if (what.view) return void setPicked(now?.view === what.view ? null : what);
      if (now?.view) { change(move(shown(), now.view, what.col, what.row)); return; }
      setPicked(now?.col === what.col && now.row === what.row ? null : what);
    },
    size: (view, axis, by) => change(size(shown(), view, axis, by)),
    grid: (axis, by) => change(grid(shown(), axis, by)),
    hide(view) { if (change(hide(shown(), view)) === true) setPicked(null); },
    place(view, col, row) { if (change(place(shown(), view, col, row)) === true) setPicked({ view }); },
    swap(view, other) { if (view !== other && change(swap(shown(), view, other)) === true) setPicked({ view: other }); },
    setOption(view, key, value) {
      const next = copy(shown());
      regionOf(next, view)[key] = value;
      change(next);
    },
    useLayout(next) {
      if (change({ ...copy(next), name: shown().name }) === true) setPicked(null);
    },
    undo() {
      if (!past().length) return;
      setShown(past()[past().length - 1]);
      setPast(past().slice(0, -1));
      setPicked(null);
      setNameText(isDeskLayout(shown().name) ? "" : shown().name);
    },
    // Store layout: the layout that shows gets the name of the field. The name of a stored layout stores it again.
    store() {
      const name = nameText().trim();
      if (desk.state.lock) return desk.refuse("The layout is locked.");
      if (!name) return desk.refuse("Type a layout name.");
      if (isDeskLayout(name)) return desk.refuse(`${name} is a layout of the desk. Type another name.`);
      const again = stored().some((l) => l.name === name);
      if (!again && stored().length >= MOST_STORED) return desk.refuse(`The desk has at most ${MOST_STORED} stored layouts.`);
      const layout = { ...copy(shown()), name };
      keep(again ? stored().map((l) => (l.name === name ? layout : l)) : [...stored(), layout]);
      setShown(layout);
      say(again ? `Stored the layout ${name} again.` : `Stored the layout ${name}. It has a layout button now.`);
    },
    removeLayout() {
      const name = shown().name;
      if (desk.state.lock) return desk.refuse("The layout is locked.");
      keep(stored().filter((l) => l.name !== name));
      setShown(copy(DESK_LAYOUTS[0]));
      setPicked(null);
      setNameText("");
      say(`Removed the layout ${name}.`);
    },
  };

  // One loop: the engine makes the DMX values, each Visualizer of this desk and the Lab get them.
  const inLab = window.parent !== window;
  const origin = window.location.origin === "null" ? "*" : window.location.origin;
  let sent = 0;
  let loop = 0;
  onMount(() => {
    const tick = (now) => {
      const universes = desk.resolve(now);
      for (const stage of stages) stage.input("desk", universes);
      if (inLab && now - sent > FRAME_MS) {
        sent = now;
        for (const [universe, data] of universes) window.parent.postMessage({ bossylightsFrame: { type: "frame", source: SOURCE, universe, data: Array.from(data) } }, origin);
      }
      loop = requestAnimationFrame(tick);
    };
    loop = requestAnimationFrame(tick);
  });
  onCleanup(() => cancelAnimationFrame(loop));

  const options = () => (arrange() ? "Layout options" : ["Cue stack options", "Page options"].includes(desk.state.tool) ? desk.state.tool : null);
  return (
    <div
      class="desk r3"
      data-concept="r3"
      data-density="sparse"
      data-layout={shown().name}
      data-blackout={desk.state.blackout ? "" : undefined}
      data-tool={desk.state.tool ?? (arrange() ? "Arrange" : undefined)}
    >
      <div class="r3-main">
        <div class="r3-grid" data-arrange={arrange() ? "" : undefined} style={{ "grid-template-columns": `repeat(${shown().columns}, minmax(0, 1fr))`, "grid-template-rows": `repeat(${shown().rows}, minmax(0, 1fr))` }}>
          <Show when={arrange()}>
            <For each={freeCells(shown())}>
              {(cell) => <button type="button" class="r3-free" aria-label={`Free cell at column ${cell.col}, row ${cell.row}`} aria-pressed={picked()?.col === cell.col && picked().row === cell.row ? "true" : "false"} style={{ "grid-column": cell.col, "grid-row": cell.row }} onClick={() => ctx.pick(cell)} />}
            </For>
          </Show>
          <For each={views()}>{(view) => <Region view={view} ctx={ctx} />}</For>
        </div>
        {/* Options never open on the grid: one fixed region at the right edge shows the options of the tool that is on. */}
        <Show when={options()}>
          <aside class="r3-options" aria-label={options()}>
            <header class="view-head"><h2>{options()}</h2></header>
            <div class="r3-options-body">
              <Show when={arrange()}><LayoutOptions ctx={ctx} /></Show>
              <Show when={!arrange() && desk.state.tool === "Cue stack options"}><Options ctx={ctx} /></Show>
              <Show when={!arrange() && desk.state.tool === "Page options"}><PageOptions ctx={ctx} /></Show>
            </div>
          </aside>
        </Show>
      </div>
      <div class="r3-bar">
        <Pinned view="blackout" pin="blackout" ctx={ctx} />
        <section class="region" data-view="layouts" data-pin=""><Layouts ctx={ctx} /></section>
        <Pinned view="programmer" pin="hand" ctx={ctx} />
        <Pinned view="masters" pin="grand" ctx={ctx} />
      </div>
      <section class="region r3-line-region" data-view="status" data-size="strip" data-pin=""><div class="view-body"><ToolLine ctx={ctx} /></div></section>
    </div>
  );
}

export function mountDesk(root) {
  render(() => <Desk />, root);
}
