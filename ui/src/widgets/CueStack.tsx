import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, untrack, onMount } from "solid-js";
import { createCueLines } from "../fabric/cue-lines";
import { createDrag } from "../fabric/drag";
import { createBodies, useLookOf } from "../fabric/light-of";
import { RigPicture } from "../fabric/RigPicture";
import { useInside } from "../fabric/store";
import { createCues, type Cue } from "../fabric/today-cues";
import { createShow } from "../fabric/today-show";
import { View } from "../fabric/View";
import { Button, Empty, InPlace, named, Picker, readNumber } from "../kit/index";
import { nameFault, secondsFault } from "../refusals";
import { createCarried, type Dropped, type Take, type Taker } from "./carried";
import { CueContents } from "./CueContents";
import { addNew } from "./show-actions";
import "./cues.css";
import { counted } from "../counted.ts";

const NEW = "New cue stack";
const AT_END = "end";
/** The name of a cue. With no name it has its number. */
export const nameOfCue = ({ name, number }: Cue) => name || `Cue ${number}`;
/** The title of a picture of 1 cue: its cue stack, and the number and the name of the cue. */
export const titleOfCue = (stack: string, number: number, name: string | undefined) => `${stack} · ${name ? `${number} ${name}` : `Cue ${number}`}`;

/** The light of 1 cue, small. */
function CuePicture(props: { stack: number; cue: number }) {
  const bodies = useInside().part(createBodies);
  const look = useLookOf(() => ({ Cue: { stack: props.stack, cue: props.cue } }), () => false);
  return <span class="c-picture" aria-hidden="true"><RigPicture label={`Preview of cue ${props.cue}`} bodies={bodies()} lights={look.lights()} path={look.path()} /></span>;
}

/** The cues of 1 cue stack. A press on a cue selects it, shows its light in the Rig and opens what it contains, a double press on its name renames it, and a drag changes the order. */
export function CueStack() {
  const inside = useInside();
  const { frame, part, guarded } = inside;
  const free = part(createShow).free;
  const desk = part(createCues);
  const { active, cues, nextIn, picked, pick, stack, stacks } = desk;
  let body: HTMLDivElement | undefined;
  const ids = createMemo(() => cues().map(({ id }) => id), [], { equals: (was, now) => was.join() === now.join() });
  const isPicked = (id: number) => picked().some((cue) => cue.id === id);
  const timeText = (value: number) => (stack()?.unit === "Beats" ? counted(value, "beat") : `${value} s`);
  const lines = part(createCueLines);
  /** Scrolls a cue into view, but not while he drags a cue or types in the table. */
  const show = (id: number | undefined) => queueMicrotask(() => { if (id !== undefined && spot() === undefined && !body?.querySelector("input")) body?.querySelector(`[data-cue="${id}"]`)?.scrollIntoView({ block: "nearest" }); });
  createEffect(on(active, show));
  createEffect(on(() => picked()[0]?.id, show));
  /** The selected line stays in view when the list gets less room, as when Palettes opens below it. */
  const room = new ResizeObserver(() => body?.querySelector('[data-line][aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
  onCleanup(() => room.disconnect());

  const drag = createDrag(guarded);
  onCleanup(drag.cancel);
  /** A cue takes a cue stack, a palette, a gobo or an FX of the Library. */
  const { takers } = part(createCarried);
  const into = (id: number, line?: string): Take => Object.assign((what: Dropped) => { if ("stack" in what) void lines.contain(id, what.stack); }, { itself: (what: Parameters<NonNullable<Take["itself"]>>[0]) => void lines.put(id, what, line) });
  /** The mouse while it has a thing. */
  let mouse: PointerEvent | undefined;
  const aim = () => {
    const under = mouse && document.elementFromPoint(mouse.clientX, mouse.clientY);
    const cue = under?.closest<HTMLElement>("[data-drop]");
    lines.setAimed(cue && body?.contains(cue) ? { cue: Number(cue.dataset.drop), line: under!.closest<HTMLElement>("[data-line]")?.dataset.line } : undefined);
  };
  // The rows can move under a mouse that does not: the mark stays under it.
  addEventListener("scroll", aim, true);
  onCleanup(() => removeEventListener("scroll", aim, true));
  createEffect(on(lines.open, () => queueMicrotask(aim)));
  const taker: Taker = {
    places: ["a cue"],
    over: (event) => { mouse = event; aim(); },
    end: () => {
      aim();
      mouse = undefined;
      const at = lines.aimed();
      lines.setAimed(undefined);
      return at && into(at.cue, at.line);
    },
    // Enter or a double press in the Library: while he works with the lines of a cue, and on a screen with no page.
    place: (orNext, isAdd) => { const id = lines.open(); return isAdd && (orNext || lines.inLines()) && id !== undefined ? into(id) : undefined; },
    isOpen: () => inside.isOpen("cues"),
  };
  takers.add(taker);
  onCleanup(() => takers.delete(taker));
  /** Where the cue that he drags goes: before the cue with this id, or at the end. */
  const [spot, setSpot] = createSignal<number | typeof AT_END>();
  const spotAt = (y: number) => {
    const under = [...body!.querySelectorAll<HTMLElement>("[data-cue]")].find((row) => { const { top, height } = row.getBoundingClientRect(); return y < top + height / 2; });
    return under ? Number(under.dataset.cue) : AT_END;
  };
  const press = (id: number, event: PointerEvent) => {
    if (event.button !== 0 || (event.target as Element).closest("input, button")) return;
    lines.leave();
    lines.hold();
    pick(id, event.shiftKey ? "row" : event.metaKey ? "more" : "only");
    drag.start(event, {
      within: body,
      onMove: (now) => setSpot(spotAt(now.clientY)),
      onDrop: () => {
        const to = spot();
        setSpot(undefined);
        if (to !== undefined && to !== id && to !== (ids()[ids().indexOf(id) + 1] ?? AT_END)) void desk.order(id, to === AT_END ? null : to);
      },
      onCancel: () => setSpot(undefined),
    });
  };
  /** A time goes to each selected cue when its own cue is 1 of them. */
  const withOthers = (cue: Cue) => (isPicked(cue.id) ? picked() : [cue]);

  const Row = (props: { id: number }) => {
    const cue = createMemo<Cue>((was) => cues().find(({ id }) => id === props.id) ?? was, untrack(() => cues().find(({ id }) => id === props.id)!));
    const label = () => `cue ${cue().number}`;
    const isNaming = () => desk.naming() === props.id;
    const isOpen = () => lines.open() === props.id;
    /** The time to the next cue, while this cue shows. */
    const left = () => (active() === props.id ? nextIn() : undefined);
    const times = () => {
      if (left() !== undefined && !cue().waits) return `Next in ${timeText(left()!)}`;
      return isOpen() ? "" : `Fade ${timeText(cue().fadeIn)}, ${cue().waits ? "then Go" : `then ${timeText(cue().hold)}`}`;
    };
    return (
      <div class="c-cue" data-row data-open={isOpen() ? "" : undefined} data-drop={props.id} data-over={lines.aimed()?.cue === props.id && lines.aimed()?.line === undefined ? "" : undefined}>
        <div role="option" class="c-row" aria-selected={isPicked(props.id)} aria-current={active() === props.id ? "true" : undefined} tabindex={-1} data-cue={props.id} data-spot={spot() === props.id ? "before" : spot() === AT_END && ids().at(-1) === props.id ? "after" : undefined} onFocus={() => { if (frame.how() === "row" || !isPicked(props.id)) pick(props.id, frame.how()); }} onPointerDown={(event) => press(props.id, event)}>
          <Show when={stack()}>{(of) => <CuePicture stack={of().id} cue={cue().number} />}</Show>
          <span class="c-words">
            <b>{active() === props.id ? "▶ " : ""}{cue().number} <InPlace label={`Name of ${label()}`} value={nameOfCue(cue())} open={isNaming()} refuse={nameFault} onText={(name) => void desk.rename(cue(), name)} onDone={() => { if (isNaming()) desk.setNaming(undefined); }} /></b>
            <small>{times()}</small>
          </span>
        </div>
        <Show when={isOpen()}>
          <div class="c-times" data-times role="group" aria-label={`Times of ${label()}`}>
            <span>Fade <InPlace press label={`Fade in of ${label()}`} value={String(cue().fadeIn)} says={timeText(cue().fadeIn)} refuse={secondsFault} onText={(text) => void desk.setFadeIn(withOthers(cue()), readNumber(text)!)} /></span>
            <button type="button" aria-label={`Go after ${label()}`} aria-pressed={cue().waits} onClick={() => void desk.setWaits(withOthers(cue()), true)}>Go</button>
            <Show when={!cue().waits} fallback={<button type="button" aria-label={`Wait time after ${label()}`} aria-pressed={false} onClick={() => void desk.setWaits(withOthers(cue()), false)}>Wait time</button>}>
              <span data-on>Wait <InPlace press label={`Wait time after ${label()}`} value={String(cue().hold)} says={timeText(cue().hold)} refuse={secondsFault} onText={(text) => void desk.setHold(withOthers(cue()), readNumber(text)!)} /></span>
            </Show>
          </div>
          <CueContents />
        </Show>
      </div>
    );
  };

  return (
    <View name="Cue stack" reading="" tools={
      <>
        <Show when={stack()} keyed>{(of) => <span class="c-stack-name"><InPlace label="Name of the cue stack" value={of.name} open={desk.naming() === "stack"} refuse={nameFault} onText={(name) => desk.renameStack(of.id, name)} onDone={() => { if (desk.naming() === "stack") desk.setNaming(undefined); }} /></span>}</Show>
        <Picker kind="list" label="Cue stacks" options={named([NEW, ...stacks().map(({ name }) => name)])} picked={stack()?.name ?? NEW} onPick={(name) => desk.open(stacks().find((each) => each.name === name)?.id)} />
      </>
    }>
      <Show when={stack()} fallback={
        <div class="c-first"><Empty words="Select a button: right-click"><Button label={desk.holds() ? "Record a new cue stack" : NEW} sub={free() ? `On column ${free()![0]}, row ${free()![1]}` : "Cell: next free"} onPress={() => void addNew(inside)} /></Empty></div>
      }>
        <Show when={lines.back()}>{(from) => <button type="button" class="c-back" onClick={lines.goBack}>‹ {from().name}</button>}</Show>
        <div class="c-list" role="listbox" aria-label="Cues" aria-multiselectable="true" ref={(element) => { body = element; onMount(() => room.observe(element.closest(".f-body")!)); }}><For each={ids()}>{(id) => <Row id={id} />}</For></div>
        <Show when={desk.holds()}><div class="c-record"><Button colour="manual" label={`Record as cue ${cues().length + 1}`} onPress={() => void desk.record()} /></div></Show>
      </Show>
    </View>
  );
}
