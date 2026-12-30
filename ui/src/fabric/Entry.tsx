import { createSignal } from "solid-js";
import { Field, type Off } from "../kit/index";
import { useInside } from "./store";

/** A field that does something with a text and keeps nothing: Enter gives the text to `onText`, then the field is empty and the frame goes back to the widget. When `onText` answers false, the text stays there and is selected. */
export function Entry(props: { label: string; placeholder: string; off?: Off | undefined; onText: (text: string) => boolean }) {
  const { frame } = useInside();
  const [value, setValue] = createSignal("");
  let box: HTMLSpanElement | undefined;
  const take = (text: string) => {
    if (!props.onText(text)) return box!.querySelector("input")!.select();
    // The field shows only a new value, so it gets the text first.
    setValue(text);
    setValue("");
    frame.back();
  };
  return <span class="f-entry" ref={(element) => { box = element; }}><Field kind="text" saves="enter" label={props.label} placeholder={props.placeholder} value={value()} {...(props.off === undefined ? {} : { off: props.off })} onText={take} /></span>;
}
