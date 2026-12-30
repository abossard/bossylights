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
    if (now.choose) return now.choose(text) || "Type a name, or a number from 0 to 100";
    const numbers = text.split(/to|-/i).map(readNumber);
    const [from, to] = numbers;
    const fits = from !== undefined && numbers.length <= 2 && numbers.every((number) => number !== undefined && number <= now.most) && (to === undefined || now.spread !== undefined);
    if (!fits) return now.spread ? `Type a number from 0 to ${now.most}, or 2 numbers, for example 20 to 80` : `Type a number from 0 to ${now.most}`;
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
