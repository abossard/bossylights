import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { createDrag } from "../fabric/drag";
import { useInside } from "../fabric/store";
import { createShow, type Stack } from "../fabric/today-show";
import { View } from "../fabric/View";
import { Field } from "../kit/index";
import { type Carried, cellUnder, createCarried } from "./carried";
import { StackPicture } from "./StackPicture";

/** All cue stacks of the show. A press selects one and does not play it, and a drag puts its button on a cell of the page. */
export function StackLibrary() {
  const { part, guarded } = useInside();
  const { chosen, choose, move, offered, pages, putControl, runsOf, stacks } = part(createShow);
  const { setCarried, takers } = part(createCarried);
  const drag = createDrag(guarded);
  onCleanup(drag.cancel);
  const [text, setText] = createSignal("");
  const words = createMemo(() => text().trim().toLowerCase().split(/\s+/));
  const fits = (name: string) => words().every((word) => name.toLowerCase().includes(word));
  const found = createMemo(() => stacks().filter(({ name }) => fits(name)));
  const isChosen = (id: number) => { const now = chosen(); return now !== undefined && "stack" in now && now.stack === id; };
  const down = (event: PointerEvent, { id }: Stack) => {
    choose({ stack: id });
    lift(event, { stack: id });
  };
  const lift = (event: PointerEvent, what: Pick<Carried, "stack" | "control">) => {
    const { stack, control } = what;
    let last: PointerEvent = event;
    const end = (isDrop = false) => { setCarried(undefined); return [...takers].map((taker) => taker.end(isDrop)).some(Boolean); };
    drag.start(event, {
      onMove: (now) => { last = now; setCarried({ ...what, x: now.clientX, y: now.clientY, to: cellUnder(now) }); if (stack !== undefined) for (const taker of takers) taker.over(stack, now); },
      onDrop: () => { const to = cellUnder(last); if (end(true) || !to) return; if (stack !== undefined) void move(stack, to); else if (control) void putControl(to, control.control); },
      onCancel: () => { end(); },
    });
  };
  const places = (stack: Stack) => `${stack.cues} ${stack.cues === 1 ? "cue" : "cues"}${pages().length > 1 && stack.button ? ` · ${pages()[stack.button.page - 1]?.name ?? ""}` : ""}`;
  return (
    <View name="Library" reading={text().trim() === "" ? "" : String(found().length)}>
      <div class="s-library">
        <div class="s-search" data-goal="search"><Field kind="search" label="Search the Library" placeholder="Search  ⌘K" value={text()} onText={setText} /></div>
        <h3>Cue stacks</h3>
        <div class="s-stacks" role="listbox" aria-label="Cue stacks and controls">
          <For each={found()} fallback={<p>{text().trim() === "" ? "This show has no cue stack. Press a free cell of the page to add one." : `No cue stack has "${text()}" in its name.`}</p>}>
            {(stack) => (
              <div role="option" aria-label={stack.name} aria-selected={isChosen(stack.id)} tabindex={-1} data-on={runsOf(stack.id) ? "" : undefined} title={`${stack.name}: drag it to a free cell of the page`} onFocus={() => isChosen(stack.id) || choose({ stack: stack.id })} onPointerDown={(event) => event.button === 0 && down(event, stack)}>
                <StackPicture stack={stack.id} />
                <span><b>{stack.name}</b><small>{places(stack)}</small></span>
                <Show when={runsOf(stack.id)}><i title="It plays">▶</i></Show>
              </div>
            )}
          </For>
          <h3 role="presentation">Controls</h3>
          <For each={offered().filter(({ name }) => fits(name))}>
            {(control) => <div role="option" aria-label={control.name} aria-selected={false} tabindex={-1} title={`${control.name}: drag it to a free cell of the page`} onPointerDown={(event) => lift(event, { control })}><span><b>{control.name}</b></span></div>}
          </For>
        </div>
      </div>
    </View>
  );
}
