import { createMemo } from "solid-js";
import { Entry } from "./Entry";
import { SAID } from "./Press";
import { useInside } from "./store";

/** The value that he types, for the control that he used last, or else for the first one of the selection. */
export function ValueField() {
  const { say, values } = useInside();
  const controls = values.controls();
  const control = createMemo(() => { const list = controls().filter(values.takesAmount); return list.find(values.isLast) ?? list[0]; });
  const type = (text: string) => {
    const now = control();
    if (!now) return false;
    const [at, most] = [Number(text), now.most ?? 100];
    const fits = /^\d+(\.\d+)?$/.test(text) && at <= most;
    if (fits) values.give(now, { Amount: { of: now.of, at } });
    else say(`Type a number from 0 to ${most}`);
    return fits;
  };
  return (
    <div class="f-value" data-digits="">
      <span aria-hidden="true">{control()?.name ?? "Value"}</span>
      <Entry label="Type a value" placeholder={control() ? "50" : ""} off={control() ? undefined : { by: SAID }} onText={type} />
    </div>
  );
}
