import { Entry } from "./Entry";
import { readNumber } from "../kit/number";
import { SAID } from "./Press";
import { useInside } from "./store";

/** The value that he types, for the fader that he used last, or else for the first one of the selection. */
export function ValueField() {
  const { values } = useInside();
  const dial = values.typed();
  const type = (text: string) => {
    const now = dial();
    if (!now) return false;
    if (now.choose) return now.choose(text) || "Name, or 0 to 100";
    const numbers = text.split(/to|-/i).map(readNumber);
    const [from, to] = numbers;
    const fits = from !== undefined && numbers.length <= 2 && numbers.every((number) => number !== undefined && number <= now.most) && (to === undefined || now.spread !== undefined);
    if (!fits) return now.spread ? `0 to ${now.most} · 2 values: 20 to 80` : `0 to ${now.most}`;
    if (to === undefined) now.set(from);
    else now.spread!(from, to);
    return true;
  };
  return (
    <div class="f-value" data-digits="text">
      <span aria-hidden="true">{dial()?.name ?? "Value"}</span>
      <Entry label="Type a value" placeholder={dial()?.choose ? "name or number" : dial()?.spread ? "50 or 20 to 80" : dial() ? "50" : ""} off={dial() ? undefined : { by: SAID }} onText={type} />
    </div>
  );
}
