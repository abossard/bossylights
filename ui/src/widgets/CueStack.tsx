import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, untrack } from "solid-js";
import { createDrag } from "../fabric/drag";
import { createBodies, useLookOf } from "../fabric/light-of";
import { RigPicture } from "../fabric/RigPicture";
import { useInside } from "../fabric/store";
import { createCues, type Cue } from "../fabric/today-cues";
import { createShow } from "../fabric/today-show";
import { View } from "../fabric/View";
import { Button, InPlace, named, Picker, readNumber } from "../kit/index";
import { nameFault, secondsFault } from "../refusals";
import { addNew } from "./show-actions";
import "./cues.css";

const NEW = "New cue stack";
const AT_END = "end";
/** The name of a cue. With no name it has its number. */
export const nameOfCue = ({ name, number }: Cue) => name || `Cue ${number}`;

/** The light of 1 cue, small. */
function CuePicture(props: { stack: number; cue: number }) {
  const bodies = useInside().part(createBodies);
  const look = useLookOf(() => ({ Cue: { stack: props.stack, cue: props.cue } }), () => false);
  return <span class="c-picture" aria-hidden="true"><RigPicture label={`Preview of cue ${props.cue}`} bodies={bodies()} lights={look.lights()} path={look.path()} /></span>;
}

/** The cues of 1 cue stack as a table. A press selects a cue and shows its light in the Rig, a double press on its name opens it, and a drag changes the order. */
export function CueStack() {
  const inside = useInside();
  const { frame, part, guarded } = inside;
  const free = part(createShow).free;
  const desk = part(createCues);
  const { active, cues, nextIn, picked, pick, stack, stacks } = desk;
  let body: HTMLTableSectionElement | undefined;
  const ids = createMemo(() => cues().map(({ id }) => id), [], { equals: (was, now) => was.join() === now.join() });
  const isPicked = (id: number) => picked().some((cue) => cue.id === id);
  const unit = () => (stack()?.unit === "Beats" ? "beats" : "s");
  /** Scrolls a cue into view, but not while he drags a cue or types in the table. */
  const show = (id: number | undefined) => queueMicrotask(() => { if (id !== undefined && spot() === undefined && !body?.querySelector("input")) body?.querySelector(`[data-cue="${id}"]`)?.scrollIntoView({ block: "nearest" }); });
  createEffect(on(active, show));
  createEffect(on(() => picked()[0]?.id, show));

  const drag = createDrag(guarded);
  onCleanup(drag.cancel);
  /** Where the cue that he drags goes: before the cue with this id, or at the end. */
  const [spot, setSpot] = createSignal<number | typeof AT_END>();
  const spotAt = (y: number) => {
    const under = [...body!.querySelectorAll<HTMLElement>("[data-cue]")].find((row) => { const { top, height } = row.getBoundingClientRect(); return y < top + height / 2; });
    return under ? Number(under.dataset.cue) : AT_END;
  };
  const press = (id: number, event: PointerEvent) => {
    if (event.button !== 0 || (event.target as Element).closest("input, button")) return;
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
    /** The time to the next cue, while this cue shows. */
    const left = () => (active() === props.id ? nextIn() : undefined);
    return (
      <tr aria-selected={isPicked(props.id)} aria-current={active() === props.id ? "true" : undefined} tabindex={-1} data-cue={props.id} data-spot={spot() === props.id ? "before" : spot() === AT_END && ids().at(-1) === props.id ? "after" : undefined} onFocus={() => { if (frame.how() === "row" || !isPicked(props.id)) pick(props.id, frame.how()); }} onPointerDown={(event) => press(props.id, event)}>
        <td>{active() === props.id ? "▶ " : ""}{cue().number}</td>
        <td><div class="c-name"><Show when={stack()}>{(of) => <CuePicture stack={of().id} cue={cue().number} />}</Show><InPlace label={`Name of ${label()}`} value={nameOfCue(cue())} open={isNaming()} refuse={nameFault} onText={(name) => void desk.rename(cue(), name)} onDone={() => { if (isNaming()) desk.setNaming(undefined); }} /></div></td>
        <td><InPlace press label={`Fade in of ${label()}`} value={String(cue().fadeIn)} refuse={secondsFault} onText={(text) => void desk.setFadeIn(withOthers(cue()), readNumber(text)!)} /></td>
        <td>
          <div class="c-next">
            <button type="button" aria-label={`Go after ${label()}`} aria-pressed={cue().waits} title="The next cue waits for Go" onClick={() => void desk.setWaits(withOthers(cue()), true)}>Go</button>
            <Show when={!cue().waits} fallback={<button type="button" aria-label={`Wait time after ${label()}`} aria-pressed={false} title="The next cue starts after the wait time" onClick={() => void desk.setWaits(withOthers(cue()), false)}>Wait time</button>}>
              <span class="c-after">{left() === undefined ? "after" : "in"}</span><InPlace press label={`Wait time after ${label()}`} value={String(cue().hold)} says={left()?.toString()} refuse={secondsFault} onText={(text) => void desk.setHold(withOthers(cue()), readNumber(text)!)} />
            </Show>
          </div>
        </td>
      </tr>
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
        <div class="c-first"><Button label={desk.holds() ? "Record a new cue stack" : NEW} sub={free() ? `On column ${free()![0]}, row ${free()![1]}` : "In the next free cell of the page"} onPress={() => void addNew(inside)} /><p class="c-none">To select a button of the page and not play it, right-click it.</p></div>
      }>
        <table class="f-table c-cues" aria-label="Cues" data-waits={cues().some((cue) => cue.waits) ? "" : undefined}>
          <colgroup><col /><col /><col /><col /></colgroup>
          <thead><tr><th>Cue</th><th>Name</th><th>Fade in, {unit()}</th><th>Next cue, {unit()}</th></tr></thead>
          <tbody ref={(element) => { body = element; }}><For each={ids()}>{(id) => <Row id={id} />}</For></tbody>
        </table>
        <Show when={desk.holds()}><div class="c-record"><Button colour="manual" label={`Record as cue ${cues().length + 1}`} onPress={() => void desk.record()} /></div></Show>
      </Show>
    </View>
  );
}
