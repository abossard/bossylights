import { children, createUniqueId, For, Index, onMount, Show, useContext, type Accessor, type JSX } from "solid-js";
import { Button } from "./Button.tsx";
import { offWith, ownLook, saidOnce, type Off, type OwnColour } from "./common.ts";
import { DeskContext } from "./desk.ts";
import { ViewHead } from "./ViewHead.tsx";

/**
 * The frame of each view. A view fills the slots and never places itself:
 *
 * | slot    | is                                                                                   |
 * |---------|--------------------------------------------------------------------------------------|
 * | head    | the name of the view, and a `reading` that changes while the operator looks at it    |
 * | tools   | the actions on the whole view. They stay while the body scrolls                      |
 * | body    | the content, the part that scrolls                                                   |
 * | side    | the picked thing. It is always there, so what comes in it moves no control of the body. It is beside the body, and under it in a narrow view. It scrolls on its own |
 * | foot    | the main action on the content. It stays under the body while the body scrolls       |
 * | refused | why the engine refused the last press. It lies over the foot of the body and takes no press, so it moves no control |
 *
 * The fault of data that the desk cannot read lies at the same place. In a region with 1 row the view is a strip: its slots are in one line, and it has no head.
 * A `wide` body has a drawing that needs the width of the view, for example each channel of a universe: the side is under it until the view has room for both.
 * The body of a `canvas` is a drawing with a CSS file of its own, and it goes to the edges of the view. The head, the empty text, the refusal and the other slots are those of each view.
 * A canvas that is too low for its slots scrolls as a whole under its head.
 */
export function View(props: { ref?: (view: HTMLElement) => void; name: string; reading?: string | undefined; tools?: JSX.Element; side?: JSX.Element; foot?: JSX.Element; wide?: boolean; canvas?: boolean; refused?: string | undefined; children: JSX.Element }) {
  const desk = useContext(DeskContext);
  const faults = () => saidOnce([props.refused, desk?.unread(props.name)]);
  return (
    <section ref={(view) => props.ref?.(view)} class="k-view" aria-label={props.name} data-wide={props.wide ? "" : undefined} data-canvas={props.canvas ? "" : undefined}>
      <ViewHead name={props.name} reading={props.reading} />
      <Show when={props.tools}>{(tools) => <div class="k-view-tools">{tools()}</div>}</Show>
      <div class="k-view-body">{props.children}</div>
      <Show when={props.side}>{(side) => <div class="k-view-side">{side()}</div>}</Show>
      <Show when={props.foot}>{(foot) => <div class="k-view-foot">{foot()}</div>}</Show>
      <Show when={faults().length > 0}>
        <div class="k-view-over">
          <For each={faults()}>{(why) => <Note colour="danger" role="alert">{why}</Note>}</For>
        </div>
      </Show>
    </section>
  );
}

/**
 * Parts beside each other. With a `label` they are a group with that name.
 *
 * | kind | is                                                            |
 * |------|---------------------------------------------------------------|
 * | wrap | on more lines when one is too short. A `Stack` in it takes the rest of the width. A `small` and then a `strong` is a label with its name, in one line |
 * | end  | as wrap, at the right edge                                    |
 * | line | one line that scrolls to the side, so each line under it keeps its place |
 * | fill | one line that is as high as the view at most, for faders  |
 * | slot | in another row: a warning with its button. It keeps its room while it is empty, so a warning that comes moves nothing |
 *
 * The parts of a row that is `away` are not there now: they keep their room, do not show and take no press.
 */
export function Row(props: { kind?: "wrap" | "end" | "line" | "fill" | "slot"; label?: string; away?: boolean; faders?: number; children: JSX.Element }) {
  // 6 faders or more have shorter tracks in a low view, and 8 or more also in a high one (layout.css).
  const many = () => (props.faders === undefined || props.faders < 6 ? undefined : props.faders < 8 ? "6" : "8");
  return (
    <div class="k-row" data-faders={many()} data-kind={props.kind ?? "wrap"} data-away={props.away ? "" : undefined} inert={props.away} role={props.label === undefined ? undefined : "group"} aria-label={props.label}>
      {props.children}
    </div>
  );
}

/** Parts under each other. With a `label` they are a region with that name, or with `group` a group. A `title` shows over them, and it is their label when they have no other one. A `tall` stack needs more height than one row: a strip does not show it. A button in it is as wide as the stack. A stack that `opens` comes with a press on another control, so its slot scrolls to it. */
export function Stack(props: { title?: string; label?: string; group?: boolean; tall?: boolean; opens?: boolean; children: JSX.Element }) {
  let stack: HTMLElement | undefined;
  onMount(() => props.opens && stack?.scrollIntoView({ block: "nearest" }));
  return (
    <section ref={(element) => (stack = element)} class="k-stack" role={props.group ? "group" : undefined} aria-label={props.label ?? props.title} data-tall={props.tall ? "" : undefined}>
      <Show when={props.title}>{(title) => <h3 class="k-stack-title">{title()}</h3>}</Show>
      {props.children}
    </section>
  );
}

/** The rows of `ListRow`, or the sentence `empty` when there is none. A list that has rows in each state has no such sentence. A test finds the list by `testid`. */
export function List(props: { label: string; empty?: string; testid?: string; children: JSX.Element }) {
  const rows = children(() => props.children);
  return (
    <div class="k-entries">
      <ul aria-label={props.label} data-testid={props.testid}>
        {rows()}
      </ul>
      <Show when={!rows.toArray().some(Boolean)}>
        <Note>{props.empty}</Note>
      </Show>
    </div>
  );
}

/**
 * One thing of a `List`: its name, and its actions beside the name. It has one height with and without its readings, so the actions of the other rows keep their places.
 * A row with `more` under its name has its whole name, on more lines when it must.
 */
export function ListRow(props: {
  name: string;
  /** The other texts that the name can have: the row keeps the room of the longest one, so a new name moves no control. */
  holds?: readonly string[];
  /** A mark before the name: filled with the colour of the thing, or with paper when it has none. With `blink` the thing waits: only the edge of the mark shows, and only while `blink` is true. */
  mark?: { own?: OwnColour | undefined; blink?: boolean | undefined };
  /** What stands before the name, for example a lamp. */
  lead?: JSX.Element;
  /** What the thing does now, in short texts under its name. */
  readings?: readonly string[];
  actions?: JSX.Element;
  /** What comes under the name and the actions. */
  more?: JSX.Element;
}) {
  const look = () => {
    if (props.mark?.own === undefined) return {};
    const { fill, edge } = ownLook(props.mark.own);
    return { "--mark": fill, "--mark-edge": edge };
  };
  return (
    <li class="k-entry" data-mark={props.mark === undefined ? undefined : ""} data-blink={props.mark?.blink} style={look()}>
      <Show when={props.lead}>{(lead) => <span class="k-entry-lead">{lead()}</span>}</Show>
      <span class="k-entry-text">
        <span class="k-entry-name">
          <span>{props.name}</span>
          <For each={props.holds}>{(text) => <span class="k-ghost" data-line={text} aria-hidden="true" />}</For>
        </span>
        <Index each={props.readings}>{(reading) => <span class="k-entry-reading">{reading()}</span>}</Index>
      </span>
      {props.actions}
      <Show when={props.more}>{(more) => <div class="k-entry-more">{more()}</div>}</Show>
    </li>
  );
}

/**
 * The names that a search found, in the order of the search, and the picked one. `onPick` gets the place of the pressed name.
 * In a side beside its body the names have a place of one height, so another search moves nothing under them.
 */
export function Found(props: { label: string; names: readonly string[]; picked: string | undefined; onPick: (at: number) => void }) {
  return (
    <div class="k-found">
      <Show when={props.names.length > 0}>
        <div role="listbox" aria-label={props.label}>
          <For each={props.names}>
            {(name, at) => (
              <button type="button" class="k-list-opt" role="option" aria-selected={name === props.picked} onClick={() => props.onPick(at())}>
                <span class="k-label">{name}</span>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

/** A grid of `rows` of equal cells, 1 px apart. `children` gives the `Cell` of each item. A strip does not show it. */
export function Cells<T>(props: { label: string; rows: readonly (readonly T[])[]; children: (item: Accessor<T>) => JSX.Element }) {
  return (
    <div class="k-cells" role="grid" aria-label={props.label} style={{ "--columns": props.rows[0]?.length ?? 1 }}>
      <Index each={props.rows}>
        {(row) => (
          <div role="row">
            <Index each={row()}>{props.children}</Index>
          </div>
        )}
      </Index>
    </div>
  );
}

/** One cell of `Cells`. `name` is its place, for example "Column 2, row 1", and `text` is what is on it. A free cell has no text. */
export function Cell(props: { name: string; text: string | undefined; picked: boolean; onPress: () => void }) {
  return (
    <div class="k-cell" role="gridcell" aria-label={props.name} aria-selected={props.picked} data-free={props.text === undefined ? "" : undefined} onClick={props.onPress}>
      {props.text}
    </div>
  );
}

/** A reading that changes while the desk runs. It has one height, also while it is empty, and its text scrolls: a new value moves nothing. */
export function Reading(props: { children: JSX.Element }) {
  return <div class="k-reading">{props.children}</div>;
}

/** A percent as a mark on a line: 0 is at the left end. */
export function Meter(props: { label: string; percent: number }) {
  return <span class="k-meter" role="meter" aria-label={props.label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={props.percent} style={{ "--at": props.percent / 100 }} />;
}

/** Labels with their values. The values start at one edge. */
export function Facts(props: { items: readonly { label: string; value: string }[] }) {
  return (
    <dl class="k-facts">
      <Index each={props.items}>
        {(item) => {
          const label = createUniqueId();
          return (
            <>
              <dt id={label}>{item().label}</dt>
              <dd aria-labelledby={label}>{item().value}</dd>
            </>
          );
        }}
      </Index>
    </dl>
  );
}

/**
 * Fields with the button that sends them, and Cancel. Enter in a field is a press on that button, and Escape is a press on Cancel.
 * `hint` says what to type. The form opens with a press, so its first field gets the focus.
 */
export function Form(props: { send: string; hint: string; off?: Off | undefined; onSend: () => void; onCancel: () => void; children: JSX.Element }) {
  const hint = createUniqueId();
  let form: HTMLElement | undefined;
  onMount(() => form?.querySelector("input")?.focus());
  const key = (event: KeyboardEvent) => {
    const press = event.key === "Escape" ? props.onCancel : event.key === "Enter" && event.target instanceof HTMLInputElement ? props.onSend : undefined;
    if (press === undefined || props.off !== undefined) return;
    event.preventDefault();
    press();
  };
  return (
    <div class="k-form" role="group" aria-label={props.send} aria-describedby={hint} ref={(element) => (form = element)} onKeyDown={key}>
      {props.children}
      <Row>
        <Button filled label={props.send} {...offWith(props.off)} onPress={props.onSend} />
        <Button label="Cancel" {...offWith(props.off)} onPress={props.onCancel} />
        <Note id={hint}>{props.hint}</Note>
      </Row>
    </div>
  );
}

/** One sentence: a hint, or what to press when there is nothing to show. `colour` is for a fault, for what the desk stored, and for what the programmer holds. With a `role` a screen reader hears each new text. While `shows` is false the note keeps its place and does not show, so it moves nothing when it comes. */
export function Note(props: { colour?: "danger" | "ok" | "manual"; role?: "alert" | "status"; id?: string; shows?: boolean; children: JSX.Element }) {
  return (
    <p class="k-note" classList={{ "is-hidden": props.shows === false }} data-colour={props.colour ?? "mute"} role={props.role} id={props.id}>
      {props.children}
    </p>
  );
}
