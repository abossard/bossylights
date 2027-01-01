// The ranges of a control, for example the gobos of a wheel. Only calculations.
import type { Control, Range, What } from "./things";

/** The number of values from which on a range of a channel gets a slider, for example the speeds of a rotation. A name or a slot has fewer values. */
const LONG = 64;
/** Where a new amount starts, in percent. */
export const HALF = 50;

export const hasSlider = ({ values, colours, amount }: Range) => amount === true || (values !== undefined && !colours && Math.abs(values[1] - values[0]) >= LONG);
/** How much of the range the light has, in percent. */
export function amountIn({ values }: Range, now: Control["now"]) {
  if (now && "Raw" in now && values) return Math.round(((now.Raw.value - values[0]) * 100) / (values[1] - values[0] || 1));
  return now && "Choice" in now ? Math.round(now.Choice.amount ?? 0) : 0;
}
/** The value of a range at an amount in percent. A range with no slider goes to the engine as it came. */
export function valueAt({ what, values, amount }: Range, percent: number): What {
  if ("Choice" in what && amount) return { Choice: { ...what.Choice, amount: percent } };
  if ("Raw" in what && values) return { Raw: { ...what.Raw, value: Math.round(values[0] + ((values[1] - values[0]) * percent) / 100) } };
  return what;
}
/** Finds a range by its full name, by its number, for example 5 for "Gobo 5", or by the start of its name. */
export const rangeOf = (ranges: readonly Range[], text: string) => {
  const [typed, names] = [text.trim().toLowerCase(), ranges.map((range) => ({ range, name: range.name.toLowerCase() }))];
  return (names.find(({ name }) => name === typed) ?? names.find(({ name }) => name.endsWith(` ${typed}`)) ?? names.find(({ name }) => typed !== "" && name.startsWith(typed)))?.range;
};
