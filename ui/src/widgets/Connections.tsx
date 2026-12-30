import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, onMount, Show } from "solid-js";
import { UNIVERSE } from "../fabric/channels";
import { listen } from "../fabric/drag";
import { baseOf } from "../fabric/things";
import { useFabric } from "../fabric/store";
import { shortAddress } from "../fabric/today-io";
import { View } from "../fabric/View";
import { Button, offWith } from "../kit/index";

type Point = readonly [x: number, y: number];
const curve = ([a, b]: Point, [c, d]: Point) => { const middle = (a + c) / 2; return `M${a} ${b} C${middle} ${b} ${middle} ${d} ${c} ${d}`; };

/** A part of a universe with fixtures of 1 name and form one after the other, in channels from 0. */
interface Part { name: string; form: string | undefined; from: number; to: number }

/** The universes at the left and the outputs at the right, with a line for each connection. The lines go across it, so both are 1 widget. */
export function Connections() {
  const { all, io, live } = useFabric();
  let box!: HTMLDivElement;
  let scroll!: HTMLDivElement;
  const count = () => live().universes;
  const numbers = createMemo(() => Array.from({ length: count() }, (_, at) => at + 1));

  /** The fixtures of each universe. Neighbours with the same name are 1 part. */
  const parts = createMemo(() => {
    const found = new Map<number, Part[]>();
    const runs = all("Fixture").flatMap(({ name, form, runs }) => runs.map(({ start, count }) => ({ name: baseOf(name), form, start, end: start + count }))).sort((a, b) => a.start - b.start);
    for (const { name, form, start, end } of runs) {
      for (let at = start; at < end; ) {
        const universe = Math.floor(at / UNIVERSE);
        const to = Math.min(end, (universe + 1) * UNIVERSE);
        const list = found.get(universe + 1) ?? [];
        const last = list.at(-1);
        const from = at - universe * UNIVERSE;
        if (last && last.name === name && last.form === form && last.to === from) last.to = to - universe * UNIVERSE;
        else list.push({ name, form, from, to: to - universe * UNIVERSE });
        found.set(universe + 1, list);
        at = to;
      }
    }
    return found;
  });
  const used = (universe: number) => (parts().get(universe) ?? []).reduce((sum, { from, to }) => sum + to - from, 0);

  const [lines, setLines] = createSignal<readonly { path: string; lamp: string; picked: boolean }[]>([]);
  const [pull, setPull] = createSignal<{ to: Point; over: string | undefined }>();
  const portOf = (universe: number): Point | undefined => {
    const port = box.querySelector(`[data-port="${universe}"]`)?.getBoundingClientRect();
    const around = box.getBoundingClientRect();
    const view = scroll.getBoundingClientRect();
    // A universe that is scrolled out of view has its end at the edge of the list.
    return port && [port.right - around.left, Math.max(view.top, Math.min(view.bottom, port.top + port.height / 2)) - around.top];
  };
  const draw = () => {
    const around = box.getBoundingClientRect();
    setLines(io.outputs().flatMap(({ key, lamp, universes }) => {
      const card = [...box.querySelectorAll<HTMLElement>("[data-out]")].find(({ dataset }) => dataset.out === key)?.getBoundingClientRect();
      return card ? universes.flatMap((universe) => {
        const from = portOf(universe);
        return from ? [{ path: curve(from, [card.left - around.left, card.top + 26 - around.top]), lamp, picked: io.output()?.key === key || io.universes().includes(universe) }] : [];
      }) : [];
    }));
  };
  onMount(() => {
    const size = new ResizeObserver(draw);
    size.observe(box);
    onCleanup(() => size.disconnect());
    // The lines follow the cards, which are drawn first.
    createEffect(() => { io.outputs(); io.universes(); io.output(); io.found(); numbers(); draw(); });
  });

  const outAt = (event: PointerEvent) => document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-out]")?.dataset.out;
  listen("pointermove", (event) => {
    if (io.wire() !== "to an output") { if (pull()) setPull(undefined); return; }
    const around = box.getBoundingClientRect();
    setPull({ to: [event.clientX - around.left, event.clientY - around.top], over: outAt(event) });
  });
  // A drag from the end of a universe that stops on an output connects them. A press beside each end leaves the line.
  listen("pointerup", (event) => { const to = io.wire() === "to an output" ? outAt(event) : undefined; if (to !== undefined) io.connect(to); });
  listen("pointerdown", ({ target }) => { if (io.wire() !== "none" && !(target as Element).closest("[data-port], [data-out], [data-row], .f-action")) io.stop(); });
  createEffect(() => { if (io.wire() === "none") setPull(undefined); });
  // After Connect the frame is on the first end that fits, so the arrows and Enter can end the line.
  createEffect(on(io.starts, () => box.querySelector<HTMLElement>(io.wire() === "to a universe" ? "[data-row]" : "[data-out]")?.focus(), { defer: true }));

  /** The lamp of the output of a universe. With 2 outputs, the one with a fault. */
  const lampOf = (universe: number) => { const lamps = io.outputs().filter(({ universes }) => universes.includes(universe)).map(({ lamp }) => lamp); return lamps.find((lamp) => lamp !== "ok") ?? lamps[0]; };
  const how = (event: PointerEvent) => (event.shiftKey ? "row" : event.metaKey ? "more" : "only");
  const downRow = (universe: number, event: PointerEvent) => {
    if ((event.target as Element).closest("[data-port]")) return;
    if (io.wire() === "to a universe") return io.connect(universe);
    if (io.wire() === "none") io.chooseUniverse(universe, how(event), count());
  };
  const startAt = (universe: number) => {
    if (io.wire() === "to a universe") return io.connect(universe);
    if (!io.universes().includes(universe)) io.chooseUniverse(universe, "only", count());
    io.start();
  };
  const hint = (key: string) => {
    if (io.wire() === "to a universe") return io.output()?.key === key ? "Press a universe" : "";
    const gone = io.wire() === "to an output" ? io.replaced(key) : [];
    if (gone.length > 0) return `Replaces ${io.wordsOf(gone)}`;
    if (io.wire() === "to an output") return "Press to connect";
    return io.outputs().find((each) => each.key === key)?.universes.length === 0 ? "No universe" : "";
  };
  return (
    <div class="w-io" ref={(element) => { box = element; }}>
      <View name="Universes" reading="">
        <div class="w-universes" role="listbox" aria-label="Universes" aria-multiselectable="true" ref={(element) => { scroll = element; }} onScroll={draw}>
          <For each={numbers()}>
            {(universe) => (
              <div class="w-row" data-row={universe} role="option" tabindex={-1} aria-label={`Universe ${universe}`} aria-selected={io.universes().includes(universe)} onFocus={() => io.reach(universe, count())} onBlur={io.leave} onPointerDown={(event) => downRow(universe, event)}>
                <b>{universe}</b>
                <small>{used(universe) === 0 ? "free" : `${used(universe)} of ${UNIVERSE}`}</small>
                <div class="w-strip">
                  <Index each={parts().get(universe) ?? []}>
                    {(part) => <span class="w-block" data-form={part().form} title={part().name} style={{ left: `${(part().from / UNIVERSE) * 100}%`, width: `${((part().to - part().from) / UNIVERSE) * 100}%` }}><span>{part().name}</span></span>}
                  </Index>
                </div>
                <button type="button" class="w-end" data-mouse data-port={universe} data-lamp={lampOf(universe)} aria-label={`Connect universe ${universe}`} onPointerDown={(event) => { event.preventDefault(); startAt(universe); }} />
              </div>
            )}
          </For>
        </div>
      </View>
      <View name="Outputs" reading="">
        <div class="w-cards">
          <div class="w-cards" role="listbox" aria-label="Outputs">
            <For each={io.outputs().map(({ key }) => key)} fallback={<p class="w-none">No output. Connect a DMX USB Pro, or add a network output.</p>}>
              {(key) => {
                const now = () => io.outputs().find((each) => each.key === key);
                const where = () => { const network = now()?.network; if (!network) return [now()?.serial, now()?.state].filter(Boolean).join(" · "); return network.address === "" ? now()?.state : `DDP · ${shortAddress(network.address)}`; };
                return (
                  <div class="w-device" role="option" tabindex={-1} data-out={key} data-over={pull()?.over === key ? "" : undefined} aria-label={now()?.name} aria-selected={io.output()?.key === key} onFocus={() => io.reach(key, count())} onBlur={io.leave}
                    onPointerDown={(event) => { if ((event.target as Element).closest("button")) return; if (io.wire() === "none") io.choose({ is: "output", key }); }}>
                    <i data-lamp={now()?.lamp} title={now()?.state} />
                    <b>{now()?.name}</b>
                    <small>{where()}</small>
                    <div class="w-chips">
                      <em>{hint(key)}</em>
                      <For each={now()?.universes}>{(universe) => <span>{universe}<button type="button" aria-label={`Disconnect universe ${universe}`} onClick={() => io.take(universe, key)}>×</button></span>}</For>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
          <Found />
        </div>
      </View>
      <svg class="w-wires" aria-hidden="true">
        <For each={lines()}>{({ path, lamp, picked }) => <path d={path} data-lamp={lamp} data-picked={picked ? "" : undefined} />}</For>
        <Show when={pull()}>{(now) => <For each={io.universes()}>{(universe) => <path data-pull d={curve(portOf(universe) ?? now().to, now().to)} />}</For>}</Show>
      </svg>
    </div>
  );
}

/** The devices on the network that answer and that no output uses. The operator adds 1 of them, or the marked ones together. */
function Found() {
  const { io } = useFabric();
  const [marked, setMarked] = createSignal<readonly string[]>([]);
  const mine = createMemo(() => io.found().filter(({ address }) => marked().includes(address)).map(({ address }) => address));
  const add = (addresses: readonly string[]) => { setMarked([]); void io.add(addresses); };
  return (
    <section class="w-found" aria-label="Found on the network">
      <header>
        <h4>Found on the network</h4>
        <Show when={mine().length > 0}><Button label={`Add ${mine().length} selected`} onPress={() => add(mine())} /></Show>
        <Button label="Search again" {...offWith(io.isSearching() ? "Searching" : undefined)} onPress={() => void io.search()} />
      </header>
      <For each={io.found()} fallback={<p class="w-none">No other device answers</p>}>
        {({ address, name, leds }) => (
          <div>
            <label>
              <input type="checkbox" checked={marked().includes(address)} aria-label={`Select ${shortAddress(address)}`} onChange={({ currentTarget }) => setMarked((was) => (currentTarget.checked ? [...was, address] : was.filter((each) => each !== address)))} />
              <span><b>{name || "LED controller"}</b><small>{["DDP", shortAddress(address), ...(leds === null ? [] : [`${leds} LEDs`])].join(" · ")}</small></span>
            </label>
            <Button label="Add" says={`Add ${shortAddress(address)}`} onPress={() => add([address])} />
          </div>
        )}
      </For>
    </section>
  );
}
