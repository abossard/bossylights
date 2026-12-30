import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { createDrag } from "../fabric/drag";
import { useInside } from "../fabric/store";
import { createLibrary, PARTS, type Item, type Part } from "../fabric/today-library";
import { createShow } from "../fabric/today-show";
import { ALL } from "../fabric/things";
import { View } from "../fabric/View";
import { Button, Field, Gobo, InPlace, named, Picker } from "../kit/index";
import { nameFault } from "../refusals";
import { cellUnder, createCarried, type Dropped } from "./carried";
import { StackPicture } from "./StackPicture";

const EVERY = "All";
/** What a row is, while its text changes. */
const keyOf = ({ what, group }: Item) => (group ? `Group ${group.id}` : JSON.stringify(what));
/** It goes on a control of a controller. `isOnPage`: it also goes on a cell of the page. */
const isControl = ({ what }: Item) => "control" in what || "action" in what;
const isOnPage = ({ what }: Item) => !("action" in what);
const stackIn = ({ what }: Item) => ("stack" in what ? what.stack : undefined);

/** All that can go on a page: the cue stacks, palettes, gobos and FX, and the controls. A press selects a cue stack and does not play it. A drag puts a button for the thing on a cell of the page, and Enter or a double press puts it on the next free cell. */
export function StackLibrary() {
  const { all, change, guarded, groups, naming, part, say, selected, setNaming } = useInside();
  const { add, cell, chosen, choose, runsOf, stackFor } = part(createShow);
  const library = part(createLibrary);
  const { carry, drop, land, placeOf } = part(createCarried);
  const drag = createDrag(guarded);
  onCleanup(drag.cancel);
  const [text, setText] = createSignal("");
  const [only, setOnly] = createSignal<string>(EVERY);
  const words = createMemo(() => text().trim().toLowerCase().split(/\s+/));
  const fitting = (items: () => readonly Item[]) => createMemo<ReadonlyMap<string, Item>>(() => new Map(items().filter((item) => words().every((word) => `${item.name} ${item.text}`.toLowerCase().includes(word))).map((item) => [keyOf(item), item])));
  const found: Record<Part, () => ReadonlyMap<string, Item>> = { "Cue stacks": fitting(library.stacks), Palettes: fitting(library.palettes), Gobos: fitting(library.gobos()), FX: fitting(library.fx), Groups: fitting(library.groups), Functions: fitting(library.functions) };
  /** The parts that show. With no cue stack, its part says how to add one. */
  const parts = createMemo(() => PARTS.filter((name) => (only() === EVERY || only() === name) && (found[name]().size > 0 || (name === "Cue stacks" && text().trim() === ""))), [], { equals: (was, now) => was.join() === now.join() });
  const count = () => parts().reduce((sum, name) => sum + found[name]().size, 0);
  const isChosen = (item: Item) => { const id = stackIn(item); const now = chosen(); return id !== undefined && ((now !== undefined && "stack" in now && now.stack === id) || cell()?.stack === id); };
  const select = (item: Item) => { const id = stackIn(item); if (id !== undefined && !isChosen(item)) choose({ stack: id }); };
  let list: HTMLDivElement | undefined;
  /** From the search to the first result. The next Enter adds it. */
  const toFirst = (event: KeyboardEvent) => { event.preventDefault(); event.stopPropagation(); list?.querySelector<HTMLElement>('[role="option"]')?.focus(); };
  const give = (take: (what: Dropped) => void, what: Item["what"]) => {
    if ("control" in what || "action" in what) take(what);
    else void stackFor(what).then((id) => { if (id !== undefined) take({ stack: id }); });
  };
  /** The last press put its thing on the selected place, so the second press of a double press does nothing. */
  let isPut = false;
  const press = (item: Item) => {
    const take = placeOf(isControl(item), false);
    isPut = take !== undefined;
    if (take) give(take, item.what);
  };
  const addNext = (item: Item) => {
    const { what } = item;
    const take = placeOf(isControl(item), true);
    if (take) give(take, what);
    else if ("action" in what) say("Select a free control of the controller first");
    else void add(what);
  };
  const down = (event: PointerEvent, item: Item) => {
    if (event.button !== 0) return;
    const { name, what } = item;
    const stack = stackIn(item);
    if (stack !== undefined) choose({ stack });
    let last = event;
    drag.start(event, {
      onMove: (now) => { last = now; carry(now, { name, stack, to: isOnPage(item) ? cellUnder(now) : undefined }, isControl(item)); },
      onDrop: () => {
        const [to, take] = [cellUnder(last), drop({ isControl: isControl(item), onPage: isOnPage(item) })];
        if (take) give(take, what);
        else if (to && !("action" in what)) void add(what, to);
      },
      onCancel: () => { land(); },
    });
  };
  const Look = (props: { of: Item }) => (
    <Show when={stackIn(props.of)} fallback={<Show when={props.of.colour} fallback={<Show when={props.of.part === "Gobos"}><span class="s-look"><Gobo picture={props.of.picture} name={props.of.name} /></span></Show>}>{(colour) => <span class="s-look" style={{ background: colour() }} />}</Show>}>
      {(stack) => <StackPicture stack={stack()} />}
    </Show>
  );
  const Row = (props: { of: () => Item | undefined }) => {
    // A row that goes away shows its last text.
    const item = createMemo<Item>((was) => props.of() ?? was!);
    const isNaming = () => { const [open, own] = [naming(), item().group]; return own !== undefined && open?.kind === "Group" && open.id === own.id; };
    return (
      <div role="option" aria-label={item().name} aria-selected={isChosen(item())} tabindex={-1} data-on={runsOf(stackIn(item()) ?? 0) ? "" : undefined} title={`${item().name}: drag it to a free cell of the page`} onFocus={() => select(item())} onPointerDown={(event) => !isNaming() && down(event, item())} onClick={(event) => !isNaming() && event.detail === 1 && press(item())} onDblClick={() => !isNaming() && !isPut && addNext(item())} onKeyDown={(event) => event.key === "Enter" && !event.repeat && event.target === event.currentTarget && addNext(item())}>
        <Look of={item()} />
        <span><b><Show when={isNaming()} fallback={item().name}><InPlace label="Name of the group" value={item().name} open refuse={nameFault} onText={async (name) => (await change([{ Set: { of: item().group!, to: { name } } }])).why} onDone={() => setNaming(undefined)} /></Show></b><small>{item().text}</small></span>
        <Show when={runsOf(stackIn(item()) ?? 0)}><i title="Running">▶</i></Show>
      </div>
    );
  };
  return (
    <View name="Library" reading={text().trim() === "" ? "" : String(count())}>
      <div class="s-library">
        <div class="s-search" data-goal="search" onKeyDown={(event) => { if (event.key === "Enter" || event.key === "ArrowDown") toFirst(event); }}><Field kind="search" label="Search the Library" placeholder="Search  ⌘K" value={text()} onText={setText} /></div>
        <div class="s-parts-of">
          <Picker kind="segments" label="Show" options={named([EVERY, ...PARTS])} picked={only()} onPick={setOnly} />
          <Picker kind="list" label="Group" options={named([EVERY, ...all("Group").map(({ name }) => name)])} picked={library.group()?.name ?? EVERY} onPick={(name) => library.setFor({ kind: "Group", id: all("Group").find((group) => group.name === name)?.id ?? ALL.id })} />
        </div>
        <div class="s-stacks" ref={(element) => { list = element; }} role="listbox" aria-label="Cue stacks and controls">
          <For each={parts()} fallback={<p>{text().trim() === "" ? "This list is empty." : `No results for "${text()}"`}</p>}>
            {(name) => (<>
              <h3 role="presentation">{name}<Show when={name === "Groups" && text().trim() === ""}><Button local label={selected("Fixture").length > 1 ? `New group of ${selected("Fixture").length}` : "New group"} onPress={groups.makeOfSelected} /></Show></h3>
              <For each={[...found[name]().keys()]} fallback={<Show when={name === "Cue stacks"}><p>This show has no cue stack. Click a free cell on the page to add one.</p></Show>}>
                {(key) => <Row of={() => found[name]().get(key)} />}
              </For>
            </>)}
          </For>
        </div>
      </div>
    </View>
  );
}
