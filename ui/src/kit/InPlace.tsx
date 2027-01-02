import { createEffect, createSignal, on, Show, useContext } from "solid-js";
import { cellBelow, OPEN } from "./cells.ts";
import { selectAll } from "./common.ts";
import { DeskContext } from "./desk.ts";
import { Field, type TextProps } from "./Field.tsx";
import { Name } from "./Name.tsx";

export interface InPlaceProps extends Pick<TextProps, "label" | "value" | "clears" | "refuse" | "onText" | "onRefused" | "onDone"> {
  /** It is a button: 1 press opens it. Else a double press opens it. In the row of a table, Tab and Return open it too (`cells.ts`). */
  press?: boolean;
  /** The button shows this in place of the value. The field has the value. */
  says?: string | undefined;
  /** Opens it with no press, for the name of a new thing. */
  open?: boolean;
}

/** A text that turns into a field in its place. Enter and leaving save the text and close the field, and Escape closes it. A text that does not fit keeps the field open with the reason under it. In the row of a table, Enter then opens the same cell of the next row, not for a field that the desk opened. */
export function InPlace(props: InPlaceProps) {
  const [isOpen, setOpen] = createSignal(props.open === true);
  const desk = useContext(DeskContext);
  let box: HTMLSpanElement | undefined;
  const open = () => setOpen(true);
  /** Tab or Return opened it, so the keys are in use also when he started with the mouse. */
  let byKeys = false;
  const opened = () => { byKeys = true; open(); };
  createEffect(() => props.open && open());
  createEffect(on(isOpen, () => {
    const field = box!.querySelector("input");
    field?.focus();
    selectAll(field);
  }));
  const done = (entered?: boolean) => {
    const hadKeys = box!.contains(document.activeElement);
    const below = entered && hadKeys && !props.open ? cellBelow(box!) : undefined;
    setOpen(false);
    // The thing around it, for example its row, takes the keys again.
    if (below) below();
    else if (hadKeys && (byKeys || (desk?.isFramed() ?? true))) box!.closest<HTMLElement>("[tabindex]")?.focus();
    byKeys = false;
    props.onDone?.();
  };
  return (
    <span class="k-in-place" ref={(element) => { box = element; element.addEventListener(OPEN, opened); }}>
      <Show when={isOpen()} fallback={
        <Show when={props.press} fallback={<span tabindex={-1} title={props.value} onFocus={(event) => event.currentTarget.matches(":focus-visible") && open()} onDblClick={open}><Name of={props.value} /></span>}>
          <button type="button" title={props.value} onClick={open}><Name of={props.says ?? props.value} /></button>
        </Show>
      }>
        <Field kind="text" saves="enter or leave" label={props.label} value={props.value} clears={props.clears} refuse={props.refuse} onText={props.onText} onRefused={props.onRefused} onDone={done} />
      </Show>
    </span>
  );
}
