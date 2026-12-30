import { createMemo } from "solid-js";
import { Entry } from "./Entry";
import { SAID } from "./Press";
import { useInside } from "./store";
import { lookOf } from "./values";

/** The value that he types, for the fader that he used last, or else for the first one of the selection. */
export function ValueField() {
  const { say, values } = useInside();
  const controls = values.controls();
  const dial = createMemo(() => { const first = controls().find((control) => lookOf(control) === "amount"); return values.last() ?? (first && values.dialOf(first)); });
  const type = (text: string) => {
    const now = dial();
    if (!now) return false;
    const fits = /^\d+(\.\d+)?$/.test(text) && Number(text) <= now.most;
    if (fits) now.set(Number(text));
    else say(`Type a number from 0 to ${now.most}`);
    return fits;
  };
  return (
    <div class="f-value" data-digits="">
      <span aria-hidden="true">{dial()?.name ?? "Value"}</span>
      <Entry label="Type a value" placeholder={dial() ? "50" : ""} off={dial() ? undefined : { by: SAID }} onText={type} />
    </div>
  );
}
