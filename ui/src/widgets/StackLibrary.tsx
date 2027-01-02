import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { createCueLines } from "../fabric/cue-lines";
import { createDrag } from "../fabric/drag";
import { Rows } from "../fabric/Rows";
import { hitOf } from "../fabric/search";
import type { GridCell } from "../engine-api";
import { useInside, type Fabric } from "../fabric/store";
import { createLibrary, keyOf, PARTS, type Item, type Part } from "../fabric/today-library";
import { createShow } from "../fabric/today-show";
import { ALL } from "../fabric/things";
import { View } from "../fabric/View";
import { ButtonsOrList } from "../fabric/SelectAll";
import { Button, Field, Gobo, HiddenSelected, InPlace, named, Picker } from "../kit/index";
import { nameFault } from "../refusals";
import { cellUnder, createCarried, createOpening, type Take } from "./carried";
import { StackPicture } from "./StackPicture";

const EVERY = "All";
/** It goes on a control of a controller. `isOnPage`: it also goes on a cell of the page. */
const isControl = ({ what }: Item) => "control" in what || "action" in what;
const isOnPage = ({ what }: Item) => !("action" in what);
const stackIn = ({ what }: Item) => ("stack" in what ? what.stack : undefined);

/** Gives a place what it takes: a control or a function as it is, else the cue stack of the thing. */
function give(desk: Fabric, take: Take, what: Item["what"]) {
  if ("control" in what || "action" in what) take(what);
  else if ("source" in what && take.itself) take.itself(what);
  else void desk.part(createShow).stackFor(what).then((id) => { if (id !== undefined) take({ stack: id }); });
}
/** A widget that takes each press can have no place for one now. Then the desk says why, and the thing goes nowhere. */
function hasNoPlace(desk: Fabric, item: Item) {
  const aim = desk.part(createCarried).aim();
  if (!aim || aim.mark || isControl(item)) return false;
  desk.say(aim.words);
  return true;
}
/** Puts the thing on the selected place of another widget, else on the selected free cell of the page or on the next free one. */
export function addItem(desk: Fabric, item: Item) {
  if (hasNoPlace(desk, item)) return;
  const show = desk.part(createShow);
  const what = desk.part(createLibrary).meant(item.what);
  const take = desk.part(createCarried).placeOf(isControl(item), true);
  if (take) give(desk, take, what);
  else if ("action" in what) desk.say("Select a free control");
  else void show.add(what, show.free()).then(() => desk.part(createLibrary).keep(item));
}
/** The line of actions is then the one of the page, as after each drop with the mouse. */
const toPage = (desk: Fabric) => { if (desk.isOpen("page")) desk.goTo("page"); };
/** He holds the thing until he clicks a cell of the page or another place for it. A second call ends it. */
export function placeItem(desk: Fabric, item: Item) {
  const { held, setHeld, land } = desk.part(createCarried);
  if (held()) return setHeld(undefined);
  const library = desk.part(createLibrary);
  const put = (at: PointerEvent | GridCell) => {
    const [to, take] = Array.isArray(at) ? [at, undefined] : [isOnPage(item) ? cellUnder(at) : undefined, land()];
    const what = library.meant(item.what);
    if (take) give(desk, take, what);
    else if (to && !("action" in what)) void desk.part(createShow).add(what, to).then(() => toPage(desk));
    return take !== undefined || to !== undefined;
  };
  setHeld({ thing: { name: library.saysOf(item), stack: stackIn(item) }, isControl: isControl(item), onPage: isOnPage(item), put });
}

/** All that can go on a page: the cue stacks, palettes, gobos and FX, and the controls. A press selects a cue stack and does not play it. A drag puts a button for the thing on a cell of the page, and Enter or a double press puts it on the next free cell. */
export function StackLibrary() {
  const desk = useInside();
  const { all, change, guarded, groups, naming, part, selected, setNaming } = desk;
  const { add, cell, chosen, choose, free, runsOf } = part(createShow);
  /** While a line of a cue is selected, the arrows pass over a cue stack and the widget keeps the cue. Enter puts it in. */
  const lines = part(createCueLines);
  const library = part(createLibrary);
  const { aim, carry, drop, land, placeOf } = part(createCarried);
  const drag = createDrag(guarded);
  onCleanup(drag.cancel);
  const [text, setText] = createSignal("");
  const [only, setOnly] = createSignal<string>(EVERY);
  const words = createMemo(() => text().trim().toLowerCase().split(/\s+/));
  const fitting = (items: () => readonly Item[]) => createMemo<ReadonlyMap<string, Item>>(() => new Map(items().filter((item) => words().every((word) => `${item.name} ${item.text}`.toLowerCase().includes(word))).map((item) => [keyOf(item), item])));
  const every: Record<Part, () => readonly Item[]> = { "Cue stacks": library.stacks, Palettes: library.palettes, Gobos: library.gobos(), FX: library.fx, Groups: library.groups, Functions: library.functions };
  const found: Record<Part, () => ReadonlyMap<string, Item>> = { "Cue stacks": fitting(every["Cue stacks"]), Palettes: fitting(every.Palettes), Gobos: fitting(every.Gobos), FX: fitting(every.FX), Groups: fitting(every.Groups), Functions: fitting(every.Functions) };
  /** The parts that show. With no cue stack, its part says how to add one. */
  const parts = createMemo(() => PARTS.filter((name) => (only() === EVERY || only() === name) && (found[name]().size > 0 || (name === "Cue stacks" && text().trim() === ""))), [], { equals: (was, now) => was.join() === now.join() });
  const count = () => parts().reduce((sum, name) => sum + found[name]().size, 0);
  const hit = createMemo(() => { const item = hitOf(text(), parts().flatMap((name) => [...found[name]().values()]), ({ name }) => name); return item && keyOf(item); });
  const isChosen = (item: Item) => { const id = stackIn(item); const now = chosen(); return id !== undefined && ((now !== undefined && "stack" in now && now.stack === id) || cell()?.stack === id); };
  const isPicked = (item: Item) => { const now = library.picked(); return isChosen(item) || (now !== undefined && keyOf(now) === keyOf(item)); };
  const keysOf = (name: Part) => createMemo(() => [...found[name]().keys()]);
  const keys: Record<Part, () => readonly string[]> = { "Cue stacks": keysOf("Cue stacks"), Palettes: keysOf("Palettes"), Gobos: keysOf("Gobos"), FX: keysOf("FX"), Groups: keysOf("Groups"), Functions: keysOf("Functions") };
  /** The key of the selected cue stack. Its row stays in the list, so the arrows start there. */
  const kept = createMemo(() => { const now = chosen(); const stack = now && "stack" in now ? now.stack : cell()?.stack; return stack === undefined ? undefined : JSON.stringify({ stack }); });
  const selectedKeys = createMemo(() => { const picked = library.picked(); return [...new Set([kept(), picked && keyOf(picked)])].filter((key): key is string => key !== undefined && PARTS.some((name) => every[name]().some((item) => keyOf(item) === key))); });
  const shows = (key: string) => parts().some((name) => found[name]().has(key));
  const showSelected = () => { setText(""); if (!selectedKeys().every(shows)) setOnly(EVERY); };
  let list: HTMLDivElement | undefined;
  /** From the search into the results: Enter goes to the hit, and an arrow down to the first one. The next Enter adds it. */
  const toResult = (event: KeyboardEvent) => { event.preventDefault(); event.stopPropagation(); ((event.key === "Enter" && list?.querySelector<HTMLElement>("[data-hit]")) || list?.querySelector<HTMLElement>('[role="option"]'))?.focus(); };
  /** The free cell that was selected when the mouse went down. */
  let spot: ReturnType<typeof free>;
  /** The last press put its thing on the selected place, so the second press of a double press does nothing. */
  let isPut = false;
  /** The last press became a drag, so the click at its end is no press. */
  let isDragged = false;
  const opening = createOpening(() => desk.isOpen("cues"));
  const select = (item: Item) => {
    const stack = stackIn(item);
    if (stack !== undefined) choose({ stack });
    library.pick(item);
  };
  const press = (item: Item) => {
    isPut = hasNoPlace(desk, item);
    if (isPut) return;
    const what = library.meant(item.what);
    const take = placeOf(isControl(item), false);
    isPut = take !== undefined || (spot !== undefined && !("action" in what));
    if (take) give(desk, take, what);
    else if (spot && !("action" in what)) void add(what, spot).then(() => toPage(desk));
  };
  const down = (event: PointerEvent, item: Item) => {
    if (event.button !== 0) return;
    const [name, what] = [library.saysOf(item), library.meant(item.what)];
    const stack = stackIn(item);
    spot = free();
    if (stack === undefined) select(item);
    else opening.press(() => select(item));
    isDragged = false;
    let last = event;
    drag.start(event, {
      onMove: (now) => {
        isDragged = true; last = now;
        // On a line of a cue it is for the fixtures of that line.
        carry(now, { name: lines.aimed()?.line === undefined ? name : item.name, stack, to: isOnPage(item) ? cellUnder(now) : undefined }, isControl(item)); },
      onPress: opening.release,
      onDrop: () => {
        opening.forget();
        const [to, take] = [cellUnder(last), drop({ isControl: isControl(item), onPage: isOnPage(item) })];
        if (take) give(desk, take, what);
        else if (to && !("action" in what)) void add(what, to).then(() => toPage(desk));
      },
      onCancel: () => { opening.forget(); land(); },
    });
  };
  const Look = (props: { of: Item }) => (
    <Show when={stackIn(props.of)} fallback={<Show when={props.of.colour} fallback={<Show when={props.of.part === "Gobos" || props.of.picture}><span class="s-look"><Gobo picture={props.of.picture} name={props.of.name} /></span></Show>}>{(colour) => <span class="s-look" style={{ background: colour() }} />}</Show>}>
      {(stack) => <StackPicture stack={stack()} />}
    </Show>
  );
  const Row = (props: { of: () => Item | undefined }) => {
    // A row that goes away shows its last text.
    const item = createMemo<Item>((was) => props.of() ?? was!);
    const isNaming = () => { const [open, own] = [naming(), item().group]; return own !== undefined ? open?.kind === "Group" && open.id === own.id : library.naming() === keyOf(item()); };
    const mark = () => (isControl(item()) || item().part === "Groups" ? undefined : aim()?.mark?.(stackIn(item())));
    const rename = async (name: string) => { const own = item().group; if (own) return (await change([{ Set: { of: own, to: { name } } }])).why; return library.rename(item(), name); };
    const done = () => { if (item().group) setNaming(undefined); else library.setNaming(undefined); };
    return (
      <div role="option" aria-label={item().name} aria-selected={isPicked(item())} data-hit={hit() === keyOf(item()) ? "" : undefined} tabindex={-1} data-on={runsOf(stackIn(item()) ?? 0) ? "" : undefined} title={mark() ? aim()!.words : undefined} onFocus={() => { if (opening.waits()) return; const now = library.picked(); if (!now || keyOf(now) !== keyOf(item())) { if (!(lines.inLines() && stackIn(item()) !== undefined)) library.pick(item()); } }} onPointerDown={(event) => !isNaming() && down(event, item())} onClick={(event) => !isNaming() && event.detail === 1 && !isDragged && press(item())} onDblClick={() => !isNaming() && !isPut && (addItem(desk, item()), toPage(desk))} onKeyDown={(event) => event.key === "Enter" && !event.repeat && event.target === event.currentTarget && addItem(desk, item())}>
        <Show when={mark()}>{(sign) => <em class="s-mark" data-in={sign() === "✓" ? "" : undefined}>{sign()}</em>}</Show>
        <Look of={item()} />
        <span><b><Show when={isNaming()} fallback={item().name}><InPlace label={item().group ? "Name of the group" : "Name of the palette"} value={item().name} open refuse={nameFault} onText={rename} onDone={done} /></Show></b><small>{item().text}</small></span>
        <Show when={runsOf(stackIn(item()) ?? 0)}><i title="Running">▶</i></Show>
      </div>
    );
  };
  return (
    <View name="Library" reading={text().trim() === "" ? "" : count().toLocaleString("en")}>
      <div class="s-library">
        <Show when={aim()}>{(now) => <p class="s-aim">{now().words}</p>}</Show>
        <div class="s-search" data-goal="search" onKeyDown={(event) => { if (event.key === "Enter" || event.key === "ArrowDown") toResult(event); }}><Field kind="search" label="Search the Library" placeholder="Search  ⌘K" value={text()} onText={setText} /></div>
        <div class="s-parts-of">
          <ButtonsOrList name="w-kinds" kind="segments" label="Show" of={[EVERY, ...PARTS]} picked={only()} onPick={setOnly} />
          <Show when={library.onSelection()} fallback={<Picker kind="list" label="For" options={named([EVERY, ...all("Group").map(({ name }) => name)])} picked={library.group()?.name ?? EVERY} onPick={(name) => library.setFor({ kind: "Group", id: all("Group").find((group) => group.name === name)?.id ?? ALL.id })} />}>
            {(name) => <p class="s-whom">For: {name()}</p>}
          </Show>
        </div>
        <HiddenSelected search={text()} selected={selectedKeys()} shows={shows} onClear={showSelected} />
        <div class="s-stacks" ref={(element) => { list = element; }} role="listbox" aria-label="Cue stacks and controls">
          <For each={parts()} fallback={<p>{text().trim() === "" ? "Empty" : `No results: ${text()}`}</p>}>
            {(name) => (<>
              <h3 role="presentation">{name}<Show when={name === "Groups" && text().trim() === ""}><Button local label={selected("Fixture").length > 1 ? `New group of ${selected("Fixture").length}` : "New group"} onPress={groups.makeOfSelected} /></Show></h3>
              <Show when={keys[name]().length === 0 && name === "Cue stacks"}>
                <p>{desk.isOpen("page") ? "Cue stacks: none · Click a free cell" : "Cue stacks: none"}</p>
                <Show when={!desk.isOpen("page") && !desk.isOpen("channels")}><Button local label="Open Programmer" onPress={() => desk.goTo("channels")} /></Show>
              </Show>
              <Rows of={keys[name]()} as="div" keep={keys[name]().includes(hit()!) ? hit() : selectedKeys().find((key) => keys[name]().includes(key))}>{(key) => <Row of={() => found[name]().get(key)} />}</Rows>
            </>)}
          </For>
        </div>
      </div>
    </View>
  );
}
