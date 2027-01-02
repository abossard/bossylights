import { createEffect, createSignal, on } from "solid-js";
import { Field, type Off } from "../kit/index";
import { useInside } from "./store";

/** A field that does something with a text and keeps nothing: Enter gives the text to `onText`, then the field is empty and the frame goes back to the widget. When `onText` answers false, the text stays there and is selected. When it answers why it does not take the text, the reason stands at the field too, until Escape or the next selection. */
export function Entry(props: { label: string; placeholder: string; off?: Off | undefined; onText: (text: string) => boolean | string }) {
  const { frame, selected } = useInside();
  const [value, setValue] = createSignal("");
  let box: HTMLSpanElement | undefined;
  // A refused text was about the selection before. Leaving the field empties it.
  createEffect(on(() => [selected("Fixture"), selected("Group")], () => box!.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.blur(), { defer: true }));
  const take = async (text: string) => {
    const answer = props.onText(text);
    if (answer !== true) {
      box!.querySelector("input")!.select();
      return answer || undefined;
    }
    // The field shows only a new value, so it gets the text first.
    setValue(text);
    setValue("");
    frame.back();
    return undefined;
  };
  return <span class="f-entry" ref={(element) => { box = element; }}><Field kind="text" saves="enter" label={props.label} placeholder={props.placeholder} value={value()} {...(props.off === undefined ? {} : { off: props.off })} onText={take} onRefused={() => undefined} /></span>;
}
