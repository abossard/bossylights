import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { createDrag } from "../fabric/drag";
import { useInside } from "../fabric/store";
import { createLibrary, PARTS, type Item, type Part } from "../fabric/today-library";
import { createShow } from "../fabric/today-show";
import { ALL } from "../fabric/things";
import { View } from "../fabric/View";
import { Field, Gobo, named, Picker } from "../kit/index";
import { cellUnder, createCarried } from "./carried";
import { StackPicture } from "./StackPicture";

const EVERY = "All";
const stackIn = ({ what }: Item) => ("stack" in what ? what.stack : undefined);

/** All that can go on a page: the cue stacks, palettes, gobos and FX, and the controls. A press selects a cue stack and does not play it. A drag puts a button for the thing on a cell of the page, and Enter or a double press puts it on the next free cell. */
export function StackLibrary() {
  const { all, guarded, part } = useInside();
  const { add, cell, chosen, choose, runsOf, stackFor } = part(createShow);
  const library = part(createLibrary);
  const { carry, drop, land } = part(createCarried);
  const drag = createDrag(guarded);
  onCleanup(drag.cancel);
  const [text, setText] = createSignal("");
  const [only, setOnly] = createSignal<string>(EVERY);
  const words = createMemo(() => text().trim().toLowerCase().split(/\s+/));
  const fitting = (items: () => readonly Item[]) => createMemo(() => items().filter((item) => words().every((word) => `${item.name} ${item.text}`.toLowerCase().includes(word))));
  const found: Record<Part, () => readonly Item[]> = { "Cue stacks": fitting(library.stacks), Palettes: fitting(library.palettes), Gobos: fitting(library.gobos()), FX: fitting(library.fx), Groups: fitting(library.groups), Functions: fitting(library.functions) };
  /** The parts that show. With no cue stack, its part says how to add one. */
  const parts = createMemo(() => PARTS.filter((name) => (only() === EVERY || only() === name) && (found[name]().length > 0 || (name === "Cue stacks" && text().trim() === ""))), [], { equals: (was, now) => was.join() === now.join() });
  const count = () => parts().reduce((sum, name) => sum + found[name]().length, 0);
  const isChosen = (item: Item) => { const id = stackIn(item); const now = chosen(); return id !== undefined && ((now !== undefined && "stack" in now && now.stack === id) || cell()?.stack === id); };
  const select = (item: Item) => { const id = stackIn(item); if (id !== undefined && !isChosen(item)) choose({ stack: id }); };
  let list: HTMLDivElement | undefined;
  /** From the search to the first result. The next Enter adds it. */
  const toFirst = (event: KeyboardEvent) => { event.preventDefault(); event.stopPropagation(); list?.querySelector<HTMLElement>('[role="option"]')?.focus(); };
  const down = (event: PointerEvent, item: Item) => {
    if (event.button !== 0) return;
    const { name, what } = item;
    const stack = stackIn(item);
    if (stack !== undefined) choose({ stack });
    let last = event;
    drag.start(event, {
      onMove: (now) => { last = now; carry(now, { name, stack, to: cellUnder(now) }, "control" in what); },
      onDrop: () => {
        const [to, take] = [cellUnder(last), drop({ isControl: "control" in what, onPage: true })];
        if (take && "control" in what) take(what);
        else if (take) void stackFor(what).then((id) => { if (id !== undefined) take({ stack: id }); });
        else if (to) void add(what, to);
      },
      onCancel: () => { land(); },
    });
  };
  const Look = (props: { of: Item }) => (
    <Show when={stackIn(props.of)} fallback={<Show when={props.of.colour} fallback={<Show when={props.of.part === "Gobos"}><span class="s-look"><Gobo picture={props.of.picture} name={props.of.name} /></span></Show>}>{(colour) => <span class="s-look" style={{ background: colour() }} />}</Show>}>
      {(stack) => <StackPicture stack={stack()} />}
    </Show>
  );
  return (
    <View name="Library" reading={text().trim() === "" ? "" : String(count())}>
      <div class="s-library">
        <div class="s-search" data-goal="search" onKeyDown={(event) => { if (event.key === "Enter" || event.key === "ArrowDown") toFirst(event); }}><Field kind="search" label="Search the Library" placeholder="Search  ⌘K" value={text()} onText={setText} /></div>
        <div class="s-parts-of">
          <Picker kind="segments" label="Show" options={named([EVERY, ...PARTS])} picked={only()} onPick={setOnly} />
          <Picker kind="list" label="For the group" options={named([EVERY, ...all("Group").map(({ name }) => name)])} picked={library.group()?.name ?? EVERY} onPick={(name) => library.setFor({ kind: "Group", id: all("Group").find((group) => group.name === name)?.id ?? ALL.id })} />
        </div>
        <div class="s-stacks" ref={(element) => { list = element; }} role="listbox" aria-label="Cue stacks and controls">
          <For each={parts()} fallback={<p>{`Nothing has "${text()}" in its name.`}</p>}>
            {(name) => (<>
              <h3 role="presentation">{name}</h3>
              <For each={found[name]()} fallback={<p>This show has no cue stack. Press a free cell of the page to add one.</p>}>
                {(item) => (
                  <div role="option" aria-label={item.name} aria-selected={isChosen(item)} tabindex={-1} data-on={runsOf(stackIn(item) ?? 0) ? "" : undefined} title={`${item.name}: drag it to a free cell of the page`} onFocus={() => select(item)} onPointerDown={(event) => down(event, item)} onDblClick={() => void add(item.what)} onKeyDown={(event) => event.key === "Enter" && !event.repeat && void add(item.what)}>
                    <Look of={item} />
                    <span><b>{item.name}</b><small>{item.text}</small></span>
                    <Show when={runsOf(stackIn(item) ?? 0)}><i title="It plays">▶</i></Show>
                  </div>
                )}
              </For>
            </>)}
          </For>
        </div>
      </div>
    </View>
  );
}
