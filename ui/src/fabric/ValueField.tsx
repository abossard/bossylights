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
    if (now.choose) {
      const isFound = now.choose(text);
      if (!isFound) say(`${now.name}: type a name or a number`);
      return isFound;
    }
    const numbers = /^\d+(\.\d+)?(\s*(to|-)\s*\d+(\.\d+)?)?$/i.test(text.trim()) ? text.split(/to|-/i).map(Number) : [];
    const [from, to] = numbers;
    const fits = from !== undefined && numbers.every((number) => number <= now.most) && (to === undefined || now.spread !== undefined);
    if (!fits) say(now.spread ? `Type a number from 0 to ${now.most}, or 2 numbers, for example 20 to 80` : `Type a number from 0 to ${now.most}`);
    else if (to === undefined) now.set(from);
    else now.spread!(from, to);
    return fits;
  };
  return (
    <div class="f-value" data-digits="text">
      <span aria-hidden="true">{dial()?.name ?? "Value"}</span>
      <Entry label="Type a value" placeholder={dial()?.choose ? "name or number" : dial()?.spread ? "50 or 20 to 80" : dial() ? "50" : ""} off={dial() ? undefined : { by: SAID }} onText={type} />
    </div>
  );
}
