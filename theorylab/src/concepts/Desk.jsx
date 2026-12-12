import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { Dynamic, render } from "solid-js/web";
import { createDesk } from "./engine.js";
import { CONCEPTS } from "./layouts.js";
import { R2_VIEWS } from "../round2/views.jsx";
import { VIEWS } from "./views.jsx";
import "./concepts.css";

const FRAME_MS = 66;

// The layout grammar: the desk is a grid, a region is a place on it, a view fills a region at a size.
function Region(props) {
  const ctx = props.ctx;
  const view = () => ctx.views[props.region.view];
  const name = () => (typeof view()?.name === "function" ? view().name(ctx) : view()?.name);
  const at = () => props.region.at;
  const movable = () => ctx.arrange() && !props.region.pin;
  return (
    <section
      class="region"
      data-view={props.region.view}
      data-size={props.region.size}
      data-pin={props.region.pin ? "" : undefined}
      data-movable={movable() ? "" : undefined}
      data-lifted={ctx.arrange()?.from === props.region.id ? "" : undefined}
      style={{ "grid-column": `${at()[0]} / span ${at()[2]}`, "grid-row": `${at()[1]} / span ${at()[3]}` }}
      aria-label={name()}
    >
      <Show when={name() && props.region.size !== "strip"}>
        <header class="view-head">
          <h2>{name()}</h2>
          <Show when={movable()}><button type="button" class="view-move" onClick={() => ctx.moveRegion(props.region.id)}>{ctx.arrange().from ? "Put it here" : "Move this view"}</button></Show>
        </header>
      </Show>
      <div class="view-body">
        <Show when={view()} fallback={<p class="v-fault">The desk has no view "{props.region.view}".</p>}>
          <Dynamic component={view().view} ctx={ctx} size={props.region.size} region={props.region} />
        </Show>
      </div>
    </section>
  );
}

export function Desk(props) {
  const concept = CONCEPTS[props.concept];
  const desk = createDesk({ show: concept.show });
  // Round 2 keeps each stored layout in this browser, as the stand-in for the show file.
  const stored = () => { try { return JSON.parse(localStorage.getItem(concept.store) ?? "[]"); } catch { return []; } };
  const [layouts, setLayouts] = createStore(JSON.parse(JSON.stringify([...concept.layouts, ...(concept.store ? stored() : [])])));
  const [cost, setCost] = createSignal(null);
  const [current, setCurrent] = createSignal(0);
  const [arrange, setArrange] = createSignal(null);
  const stages = new Set();
  const layout = () => layouts[current()];

  const ctx = {
    concept, desk, layouts, layout, current, stages, arrange, cost, setCost,
    views: concept.id === "r2" ? { ...VIEWS, ...R2_VIEWS } : VIEWS,
    storeLayout(name) {
      const named = name.trim();
      if (!named) return desk.refuse("Give the layout a name.");
      if (layouts.some((l) => l.name === named)) return desk.refuse(`A layout with the name ${named} is there.`);
      const copy = { ...JSON.parse(JSON.stringify(layout())), name: named };
      try {
        localStorage.setItem(concept.store, JSON.stringify([...stored(), copy]));
      } catch {
        desk.refuse("This browser does not keep the layout.");
      }
      setLayouts(layouts.length, copy);
      setArrange(null);
      setCurrent(layouts.length - 1);
      return true;
    },
    setCurrent: (index) => { setArrange(null); setCurrent(index); },
    setLayout: (next) => setLayouts(current(), reconcile(next)),
    toggleArrange: () => (desk.state.lock ? desk.refuse("The layout is locked.") : setArrange(arrange() ? null : { from: null })),
    // Move, as on a page of Execute: press Move, a view, then the view whose place it takes.
    moveRegion(id) {
      const from = arrange()?.from;
      if (!from) return void setArrange({ from: id });
      if (from !== id) {
        const a = layout().regions.find((r) => r.id === from);
        const b = layout().regions.find((r) => r.id === id);
        const [atA, atB] = [[...a.at], [...b.at]];
        setLayouts(current(), "regions", (r) => r.id === from, "at", atB);
        setLayouts(current(), "regions", (r) => r.id === id, "at", atA);
      }
      setArrange(null);
    },
  };

  // One loop: the engine makes the DMX values, each visualizer of this desk and the Lab get them.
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
        for (const [universe, data] of universes) window.parent.postMessage({ bossylightsFrame: { type: "frame", source: concept.source ?? `concept-${concept.id}`, universe, data: Array.from(data) } }, origin);
      }
      loop = requestAnimationFrame(tick);
    };
    loop = requestAnimationFrame(tick);
  });
  onCleanup(() => cancelAnimationFrame(loop));

  return (
    <div
      class="desk"
      data-concept={concept.id}
      data-density={concept.density}
      data-layout={layout().name}
      data-blackout={desk.state.blackout ? "" : undefined}
      data-tool={desk.state.tool ?? (arrange() ? "Move" : undefined)}
      style={{ "grid-template-columns": layout().columns, "grid-template-rows": layout().rows }}
    >
      <For each={layout().regions}>{(region) => <Region region={region} ctx={ctx} />}</For>
    </div>
  );
}

export function mountDesk(root) {
  render(() => <Desk concept={root.dataset.concept} />, root);
}
