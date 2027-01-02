import { createEffect, createMemo, createSignal, For, Match, on, onCleanup, onMount, Show, Switch, createUniqueId } from "solid-js";
import { createDrag } from "../fabric/drag";
import { useInside } from "../fabric/store";
import { createCues } from "../fabric/today-cues";
import { type Cell, createShow, isAt, type Page as PageOf, type Stack } from "../fabric/today-show";
import { View } from "../fabric/View";
import type { ButtonFunction, GridCell } from "../engine-api";
import { Button, calm, type Colour, Empty, Fader, InPlace, named, Picker, selectAll } from "../kit/index";
import { nameFault } from "../refusals";
import { createCarried, createOpening } from "./carried";
import { fillPage } from "./show-actions";
import { StackPicture } from "./StackPicture";
import { Steps } from "./Steps";

const placeOf = ([column, row]: GridCell, columns = 1, rows = 1) => ({ "grid-area": `${row} / ${column} / span ${rows} / span ${columns}` });
const keyOf = (cell: GridCell) => cell.join(" ");

/** A capital is wider than a small letter. */
const widthOf = (word: string) => word.length + 0.35 * (word.match(/[A-ZMW]/g)?.length ?? 0);

/** The width in letters of the longest line, when a name stands on this number of lines at most. A line ends only between 2 words. */
function longestLine(words: readonly string[], lines: number) {
  for (let most = Math.max(...words.map(widthOf)); ; most++) {
    let [count, line] = [1, 0];
    for (const length of words.map(widthOf)) {
      if (line > 0 && line + 1 + length > most) [count, line] = [count + 1, length];
      else line += (line > 0 ? 1 : 0) + length;
    }
    if (count <= lines) return most;
  }
}

/** The longest line of a name on 1 to 4 lines. The style sheet takes the largest letters that fit into the button. */
const linesOf = (name: string) => { const words = name.trim().split(/\s+/); return { "--on-1": longestLine(words, 1), "--on-2": longestLine(words, 2), "--on-3": longestLine(words, 3), "--on-4": longestLine(words, 4) }; };

/** The name of a new cue stack, or the new name of one. Enter takes it. A name that is too long stays in the field with the reason. */
/** `onName`: it can answer why the engine refuses the name. */
function Name(props: { label: string; value: string; onName: (name: string) => void | Promise<string | undefined>; onEnd: (escaped?: boolean) => void }) {
  let box: HTMLInputElement | undefined;
  const [why, setWhy] = createSignal<string>();
  const reason = createUniqueId();
  onMount(() => { box!.focus(); selectAll(box); });
  /** At the right or lower edge of the page the reason moves in, so all of it shows. */
  const inPage = (line: HTMLElement) => queueMicrotask(() => {
    const [own, page] = [line.getBoundingClientRect(), line.closest(".s-grid")!.getBoundingClientRect()];
    line.style.translate = `${Math.min(0, page.right - own.right)}px`;
    if (own.bottom > page.bottom) Object.assign(line.style, { top: "auto", bottom: "calc(50% + 1rem)" });
  });
  const key = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.stopPropagation();
    if (event.key !== "Enter") return props.onEnd(true);
    const name = box!.value.trim();
    setWhy(nameFault(name));
    if (why() === undefined) void props.onName(name)?.then(setWhy);
  };
  return <><input ref={(element) => { box = element; }} class="s-name" aria-label={props.label} placeholder="Name" value={props.value} onKeyDown={key} onBlur={() => props.onEnd()} onPointerDown={(event) => event.stopPropagation()} onInput={() => setWhy(undefined)} aria-invalid={why() !== undefined} aria-describedby={why() === undefined ? undefined : reason} /><Show when={why()}><span class="k-reason s-name-why" id={reason} ref={inPage}>{why()}</span></Show></>;
}

/** What the button says under its name. */
function useSays() {
  const { runsOf } = useInside().part(createShow);
  return ({ id, cues }: Stack, { playback, press, start }: Cell) => {
    const now = runsOf(id);
    if (now?.waits) return `Next ${start === "Bar" ? "bar" : "beat"}`;
    if (now?.under !== undefined) return "Waiting";
    return [cues > 1 && (now?.cue === undefined ? `${cues} cues` : `Cue ${now.cue} of ${cues}`), playback === "Button" && press === "Flash" && "Flash"].filter(Boolean).join(" · ");
  };
}

/** A drag that moves a cell of the page, or that changes its size at its corner. The others make room while he drags. */
function useLift() {
  const { part, guarded } = useInside();
  const show = part(createShow);
  const drag = createDrag(guarded);
  onCleanup(drag.cancel);
  return (event: PointerEvent & { currentTarget: HTMLElement }, { id, cell, columns, rows }: Cell, how: "move" | "size") => {
    const area = event.currentTarget.closest(".s-grid")!;
    const { columns: across, rows: down } = show.page() ?? { columns: 0, rows: 0 };
    /** The cell of the grid under the mouse, also when the page scrolls. The buttons move, so the element under the mouse does not say it. */
    const under = ({ clientX, clientY }: PointerEvent): GridCell => {
      const { left, top } = area.getBoundingClientRect();
      return [Math.max(1, Math.min(across, Math.ceil(((clientX - left) / area.clientWidth) * across))), Math.max(1, Math.min(down, Math.ceil(((clientY - top + area.scrollTop) / area.scrollHeight) * down)))];
    };
    const [from, [column, row]] = [under(event), cell];
    drag.start(event, {
      takesRight: true,
      within: area,
      onMove: (now) => {
        const [x, y] = under(now);
        show.tryPlace(how === "size" ? { id, cell, columns: Math.max(1, x - column + 1), rows: Math.max(1, y - row + 1) } : { id, columns, rows, cell: [Math.max(1, column + x - from[0]), Math.max(1, row + y - from[1])] });
      },
      onDrop: () => void show.settle(),
      onCancel: show.giveUp,
    });
  };
}
/** The corner of a button, a fader or a control. A drag at it changes the size. */
function Corner(props: { of: Cell }) {
  const { part } = useInside();
  const show = part(createShow);
  const lift = useLift();
  const down = (event: PointerEvent & { currentTarget: HTMLElement }) => {
    if (event.button !== 0 || show.moving()) return;
    event.stopPropagation();
    show.choose({ cell: props.of.id });
    lift(event, props.of, "size");
  };
  return <i class="s-corner" title="Drag: size" onPointerDown={down} />;
}

/** A button or a fader of a cue stack. A press plays it at once, and a right press only selects it. While he edits the page, no press plays, and a drag moves it. */
function StackCell(props: { of: Cell; stack: Stack }) {
  const { part, guarded, isOpen, recording, say } = useInside();
  const show = part(createShow);
  const says = useSays();
  const lift = useLift();
  const id = () => props.of.id;
  const spot = () => show.spotOf(props.of);
  const runs = () => show.runsOf(props.stack.id);
  const isUnder = () => runs()?.under !== undefined;
  const isOn = () => (runs() ? !isUnder() : show.inTake(props.stack.id));
  const isFader = () => props.of.playback === "Fader";
  /** The pointer is over the button, and its picture then moves. */
  const [isOver, setOver] = createSignal(false);
  const { carry, drop, hasTaker, land, putOn } = part(createCarried);
  const drag = createDrag(guarded);
  onCleanup(drag.cancel);
  const opening = createOpening(() => isOpen("cues"));
  const { recordOn, recordSays } = part(createCues);
  const release = () => show.release(id());
  onCleanup(release);
  /** The line below the name. */
  const under = calm(createMemo(() => (recording() ? recordSays(props.stack) : show.moving()?.id === id() || show.isMoving(id()) ? "Moving" : says(props.stack, props.of))));
  const down = guarded((event: PointerEvent & { currentTarget: HTMLElement }) => {
    if (recording() && event.button === 0) return void recordOn(props.of.cell, props.stack);
    const moved = show.moving();
    if (moved !== undefined && event.button === 0) return void show.move(moved, props.of.cell);
    if (event.button === 2 || show.isEditing()) {
      show.choose({ cell: id() });
      return lift(event, props.of, "move");
    }
    if (event.button !== 0 || isFader()) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const [was, { left, right, top, bottom }] = [runs(), event.currentTarget.getBoundingClientRect()];
    show.press(props.of, opening.press);
    /** It is out of the button: a place beside the page takes the cue stack, and the press does not count. */
    let isOut: "carried" | "says" | undefined;
    drag.start(event, {
      onMove: (now) => {
        if (!isOut) {
          if (now.clientX >= left && now.clientX <= right && now.clientY >= top && now.clientY <= bottom) return;
          isOut = hasTaker() ? "carried" : "says";
          if (isOut === "says") return say("Move: Edit page, or right-drag");
          show.takeBack(props.of, was);
        }
        if (isOut === "carried") carry(now, { name: props.stack.name, stack: props.stack.id });
      },
      onPress: opening.release,
      onDrop: () => { if (isOut === "carried") { opening.forget(); drop()?.({ stack: props.stack.id }); } else opening.release(); },
      onCancel: () => { if (isOut === "carried") opening.forget(); else opening.release(); land(); },
    });
  });
  // The keys: Enter goes down and comes up as the mouse does.
  const key = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.repeat || putOn(props.of.cell)) return;
    const moved = show.moving();
    if (recording()) void recordOn(props.of.cell, props.stack);
    else if (moved !== undefined) void show.move(moved, props.of.cell);
    else if (!show.isEditing() && !isFader()) show.press(props.of);
  };
  return (
    <div class="s-cell" role="option" aria-label={props.stack.name} aria-selected={show.cell()?.id === id()} aria-checked={isOn()} tabindex={isFader() ? undefined : -1} title={props.stack.name} data-low={spot().rows === 1 ? "" : undefined} data-cell={keyOf(spot().cell)} data-kind={isFader() ? "fader" : "button"} data-on={isOn() ? "" : undefined} data-waits={runs()?.waits || isUnder() ? "" : undefined} data-tall={isFader() && spot().rows > spot().columns ? "" : undefined}
      style={placeOf(spot().cell, spot().columns, spot().rows)} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} onPointerDown={down} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onFocus={() => { if (show.cell()?.id !== id()) show.choose({ cell: id() }); }} onKeyDown={key} onKeyUp={(event) => event.key === "Enter" && release()} onBlur={release}>
      <StackPicture stack={props.stack.id} moves={isOver()} />
      <Show when={isFader()} fallback={<Show when={show.naming() !== id()}><span class="s-label" style={linesOf(props.stack.name)}><b>{props.stack.name}</b><small style={{ "--said": under().length }}>{under()}</small></span></Show>}>
        <div class="s-fader" style={linesOf(props.stack.name)} inert={show.isEditing() || recording() !== undefined}><Fader across={spot().rows <= spot().columns} label={props.stack.name} most={100} value={show.levelOf(props.stack.id)} onChange={(percent) => void show.setLevel(props.stack.id, percent)} /></div>
      </Show>
      <Show when={show.naming() === id()}><Name label="Name of the cue stack" value={props.stack.name} onName={async (name) => { const why = await show.rename(props.stack.id, name); if (why === undefined) show.setNaming(undefined); return why; }} onEnd={() => show.setNaming(undefined)} /></Show>
      <Corner of={props.of} />
    </div>
  );
}

type FunctionNow = NonNullable<ReturnType<ReturnType<typeof createShow>["stateOf"]>>;
/** The colours that the engine gives the functions, as the kit has them. */
const COLOURS: Record<FunctionNow["colour"], Colour> = { White: "plain", Yellow: "autopilot", Red: "danger", Pink: "manual" };
/** The word for the state of a function, below its name. None while it is off. */
const wordOf = ({ function: deed, state }: FunctionNow) => (state === "Off" ? undefined : state === "Waits" ? "Waiting" : deed === "Play" ? "Playing" : deed === "RecordLive" ? "Recording" : "On");

/** The button of a function. While the function is on, the full button has its colour, and it blinks while the function waits. */
function FunctionButton(props: { label: string; does: ButtonFunction }) {
  const show = useInside().part(createShow);
  const state = () => show.stateOf(props.does);
  const press = () => void show.run(props.does);
  return (
    <Show when={state()} fallback={<Button label={props.label} sub={typeof props.does === "object" ? "Select" : undefined} onPress={press} />}>
      {(now) => <span class="s-switch" data-waits={now().state === "Waits" ? "" : undefined}><Button kind="toggle" colour={COLOURS[now().colour]} label={props.label} says={props.label} sub={wordOf(now())} state={now().state === "Off" ? "off" : "on"} onPress={press} /></span>}
    </Show>
  );
}

/** What a pad plays in place of its cell. While its function is on, the cell has the colour of the function. */
function PadMark(props: { of: ReturnType<ReturnType<typeof useInside>["io"]["padsOn"]>[number] }) {
  const show = useInside().part(createShow);
  const isOn = () => props.of.does.map(show.stateOf).find((now) => now !== undefined && now.state !== "Off");
  return <p class="s-pad" data-colour={isOn() && COLOURS[isOn()!.colour]} data-waits={isOn()?.state === "Waits" ? "" : undefined} style={{ "grid-area": `${props.of.cell[1]} / ${props.of.cell[0]}` }}><span>{[props.of.says, isOn() && wordOf(isOn()!)].filter(Boolean).join(" · ")}</span></p>;
}

/** A control of the page that is no cue stack. */
function ControlCell(props: { of: Cell }) {
  const { act, live, part } = useInside();
  const show = part(createShow);
  const lift = useLift();
  const isChosen = () => show.cell()?.id === props.of.id;
  const control = () => props.of.control;
  const deed = () => { const now = control(); return typeof now === "object" && "Do" in now ? now.Do : undefined; };
  const master = () => { const now = control(); return typeof now === "object" && "GroupMaster" in now ? now.GroupMaster.group : undefined; };
  const speedOf = () => { const now = control(); return typeof now === "object" && "Speed" in now ? show.stackOf(now.Speed.stack) : undefined; };
  const spot = () => show.spotOf(props.of);
  const select = (event: PointerEvent & { currentTarget: HTMLElement }) => {
    const moved = show.moving();
    if (moved !== undefined && event.button === 0) return void show.move(moved, props.of.cell);
    if (event.button !== 2 && !show.isEditing()) return;
    show.choose({ cell: props.of.id });
    lift(event, props.of, "move");
  };
  return (
    <div class="s-cell" role="group" aria-label="Control" data-cell={keyOf(spot().cell)} data-kind="control" data-chosen={isChosen() ? "" : undefined} style={placeOf(spot().cell, spot().columns, spot().rows)} onPointerDown={select}>
      <div class="s-control" style={{ ...linesOf(show.nameOf(props.of)), ...(control() === "TapTempo" && { "--tap": `"${live().taps > 0 ? `${live().taps} of 4` : live().tempo}"` }) }} inert={show.isEditing()}>
        <Switch fallback={<span class="s-label" style={linesOf(show.nameOf(props.of))}><b>{show.nameOf(props.of)}</b></span>}>
          <Match when={control() === "TapTempo"}><Button label="Tap" says="Tap" sub={live().taps > 0 ? `${live().taps} of 4` : `${live().tempo} BPM`} onPress={() => act("Tap")} /></Match>
          <Match when={deed()}>{(does) => <FunctionButton label={show.nameOf(props.of)} does={does()} />}</Match>
          <Match when={master()}>{(group) => <Fader across={spot().rows <= spot().columns} label={group()} sub="Group master" most={100} value={show.masterOf(group())} onChange={(percent) => void show.setMaster(group(), percent)} />}</Match>
          <Match when={speedOf()}>{(stack) => <Picker kind="segments" label={`Speed of ${stack().name}`} options={["Half", "Normal", "Double"].map((name) => ({ name }))} picked={stack().speed} onPick={(speed) => void show.set(stack(), { speed: speed as Stack["speed"] })} />}</Match>
        </Switch>
      </div>
      <Corner of={props.of} />
    </div>
  );
}

/** A free cell. A press on it opens the name of a new cue stack, or puts down what he moves. The cell stays selected when only the name loses the keyboard, so that the actions use this cell. */
function FreeCell(props: { cell: GridCell }) {
  const { part, recording } = useInside();
  const show = part(createShow);
  const { putOn } = part(createCarried);
  const { recordOn } = part(createCues);
  const isChosen = () => { const at = show.free(); return at !== undefined && isAt(at, props.cell); };
  /** With no engine there is no page yet, and nothing to select. */
  const select = (isNaming: boolean) => { const page = show.page()?.id; if (page !== undefined) show.choose({ page, at: props.cell, ...(isNaming && { isNaming }) }); };
  const choose = () => {
    const moved = show.moving();
    if (moved !== undefined) void show.move(moved, props.cell);
    else if (recording()) void recordOn(props.cell);
    else select(true);
  };
  const follow = () => { if (!isChosen()) select(false); };
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    choose();
  };
  return (
    <div class="s-cell" role="option" aria-label={`Free cell, column ${props.cell[0]}, row ${props.cell[1]}`} aria-selected={isChosen()} tabindex={-1} data-cell={keyOf(props.cell)} data-kind="free" style={placeOf(props.cell)} onPointerDown={down} onFocus={follow} onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) { event.preventDefault(); if (!putOn(props.cell)) choose(); } }}>
      <Show when={isChosen() && show.isNamingFree() && !show.isEditing()}><Name label="Name of a new cue stack" value="" onName={(name) => new Promise<string | undefined>((answer) => void show.addStack(name, props.cell, answer).then(() => answer(undefined)))} onEnd={(escaped) => isChosen() && (escaped ? show.choose(undefined) : select(false))} /></Show>
      <Show when={recording()}><span class="s-label"><small>Record here</small></span></Show>
    </div>
  );
}

/** The tab of a page. A double press opens its name. */
function Tab(props: { of: PageOf; at: number }) {
  const { namingPage, number, renamePage, setNamingPage, showPage } = useInside().part(createShow);
  const end = () => { if (namingPage() === props.of.id) setNamingPage(undefined); };
  /** The words of the name, and the number at its end. */
  const parts = () => /^(.*?)(\s*\d*)$/.exec(props.of.name)!;
  return (
    <Show when={namingPage() === props.of.id} fallback={
      <button type="button" role="tab" aria-label={props.of.name} aria-selected={number() === props.at} title={`${props.of.name}\nKeys: Page Up, Page Down`} onClick={() => showPage(props.at)} onDblClick={() => setNamingPage(props.of.id)}><Show when={parts()[1]}><span>{parts()[1]}</span></Show><Show when={parts()[2]}><span class="s-number">{parts()[2]}</span></Show></button>
    }><InPlace open label="Name of the page" value={props.of.name} refuse={nameFault} onText={async (name) => (name === props.of.name ? undefined : renamePage(props.at, name))} onDone={end} /></Show>
  );
}

/** In Edit layout: the page that this layout opens with. */
export function PageOfLayout() {
  const { edit, layouts, part } = useInside();
  const { pages } = part(createShow);
  const OPEN = "The open page";
  const picked = () => pages().find(({ id }) => id === layouts.now().layout.page)?.name ?? OPEN;
  return <Picker kind="list" label="Opens with" options={named([OPEN, ...pages().map(({ name }) => name)])} picked={picked()} onPick={(name) => edit.opensWith(pages().find((page) => page.name === name)?.id)} />;
}

/** The page of buttons, faders and controls. */
export function Page() {
  const desk = useInside();
  const { part } = desk;
  const show = part(createShow);
  const { carried } = part(createCarried);
  const { page, isEditing } = show;
  const size = () => ({ columns: page()?.columns ?? 8, rows: page()?.rows ?? 8 });
  /** A controller of the show does not play the page while this screen shows. */
  const padsSetValues = () => desk.layouts.now().layout.controller === "programmer" && desk.io.controllers().length > 0;
  // For the drawing only: where nothing is drawn, there is a free cell. The engine says whether something can go there.
  const free = createMemo<readonly GridCell[]>((was) => {
    const taken = new Set([...show.here().map(show.spotOf).flatMap(({ cell: [column, row], columns, rows }) => { return Array.from({ length: columns * rows }, (_, at) => keyOf([column + (at % columns), row + Math.floor(at / columns)])); })]);
    const known = new Map(was.map((cell) => [keyOf(cell), cell]));
    const { columns, rows } = size();
    return Array.from({ length: columns * rows }, (_, at): GridCell => [1 + (at % columns), 1 + Math.floor(at / columns)]).filter((cell) => !taken.has(keyOf(cell))).map((cell) => known.get(keyOf(cell)) ?? cell);
  }, []);
  let tabs: HTMLDivElement | undefined;
  // The names of many pages scroll, and the open page stays in view.
  createEffect(on(show.number, () => queueMicrotask(() => tabs?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }))));
  let grid: HTMLDivElement | undefined;
  // When the page scrolls, it opens at its first row with a button.
  createEffect(on([() => page()?.id, () => show.here().length > 0], () => queueMicrotask(() => {
    const tops = [...grid?.querySelectorAll('.s-cell:not([data-kind="free"])') ?? []].map((each) => each.getBoundingClientRect().top);
    if (tops.length > 0) grid!.scrollTop += Math.min(...tops) - grid!.getBoundingClientRect().top - parseFloat(getComputedStyle(grid!).paddingTop);
  })));
  // The arrows go through the cells, and Enter records.
  const toCell = () => (grid?.querySelector<HTMLElement>('[aria-selected="true"]') ?? grid?.querySelector<HTMLElement>('[data-kind="free"]'))?.focus();
  // While Record waits for a cell, the letters go to the name of the new cue, and Enter leaves it for the cells. Replace has no name to type.
  const { newName, setNewName } = part(createCues);
  let named: HTMLInputElement | undefined;
  let isTyped = false;
  createEffect(() => { if (desk.recording() === "replace") queueMicrotask(toCell); });
  // The engine says the name a moment after the field shows. A name that he has typed stays as it is.
  createEffect(() => { if (desk.recording() === "add" && newName() !== "" && !isTyped) queueMicrotask(() => named?.select()); });
  const nameKey = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") return desk.setRecording(undefined);
    const why = nameFault(newName().trim());
    if (why === undefined) toCell(); else desk.say(why);
  };
  return (
    <View name={show.moving() ? `Move ${show.nameOf(show.moving()!)}: click a cell, or Return` : desk.recording() === "replace" ? "Replace: click a button, or Return" : desk.recording() ? "Record: click a cell, or Return" : isEditing() ? "Edit page" : "Page"} reading={isEditing() ? "Click: select · Drag: move" : padsSetValues() ? "Pads: set values" : ""} tools={<Button local label={isEditing() ? "Done" : "Edit page"} filled={isEditing()} onPress={() => show.setEditing(!isEditing())} />}>
      <div class="s-page">
        <div class="s-pages">
          <div class="s-tabs">
            <div ref={(element) => { tabs = element; }} role="tablist" aria-label="Page"><For each={show.pages().map(({ id }) => id)}>{(_, at) => <Show when={show.pages()[at()]}>{(now) => <Tab of={now()} at={at() + 1} />}</Show>}</For></div>
            <Button local label="Add page" glyph="+" onPress={() => void show.addPage()} />
          </div>
          <Show when={desk.recording() === "add"}>
            <label class="s-new">Name<input ref={(element) => { named = element; isTyped = false; queueMicrotask(() => { element.focus(); element.select(); }); }} class="k-input" aria-label="Name of the new cue" value={newName()} onInput={(event) => { isTyped = true; setNewName(event.currentTarget.value); }} onKeyDown={nameKey} /></label>
          </Show>
          <Show when={isEditing() && page()}>
            {(now) => (
              <div class="s-page-set">
                <Steps label="Columns" value={now().columns} onStep={(columns) => void show.setPageSize(columns, now().rows)} />
                <Steps label="Rows" value={now().rows} onStep={(rows) => void show.setPageSize(now().columns, rows)} />
                <Button local label="Remove page" says="Remove page" sub={show.here().length === 0 ? undefined : `Buttons: ${show.here().length}`} off={show.pages().length < 2 ? "Only page" : undefined} onPress={() => void show.removePage()} />
              </div>
            )}
          </Show>
        </div>
        <div ref={(element) => { grid = element; }} class="s-grid" role="listbox" aria-label={page()?.name} data-editing={isEditing() ? "" : undefined} data-recording={desk.recording() ? "" : undefined} style={{ "--columns": size().columns, "--rows": size().rows }} onContextMenu={(event) => event.preventDefault()}>
          <For each={free()}>{(cell) => <FreeCell cell={cell} />}</For>
          <For each={show.here()}>{(cell) => <Show when={show.stackOf(cell.stack)} fallback={<ControlCell of={cell} />}>{(stack) => <StackCell of={cell} stack={stack()} />}</Show>}</For>
          <For each={desk.io.padsOn(show.number())}>{(pad) => <PadMark of={pad} />}</For>
          <Show when={page() && show.here().length === 0 && !carried() && !desk.recording() && !show.moving() && !show.free()}>
            <div class="s-first"><Empty words="or drag from the Library"><Button label="Fill the page" says="Fill the page" {...(show.fillSays() && { sub: show.fillSays()! })} onPress={() => fillPage(desk)} /></Empty></div>
          </Show>
          <Show when={carried()?.to}>{(to) => <div class="s-drop" style={placeOf(to())}>{carried()!.name}</div>}</Show>
        </div>
      </div>
    </View>
  );
}
