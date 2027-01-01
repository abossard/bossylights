// The values of the Programmer in words: 1 line for each control. Only calculations.
import type { Control, Range, What } from "./things";

/** Whether the light has this range now. */
function isNow({ what, values }: Range, now: Control["now"]) {
  if (!now) return false;
  if ("Raw" in what) return "Raw" in now && values !== undefined && now.Raw.value >= Math.min(...values) && now.Raw.value <= Math.max(...values);
  return "Choice" in what && "Choice" in now && JSON.stringify(what.Choice.is) === JSON.stringify(now.Choice.is);
}
/** The range that the light has now. */
export const rangeNow = (ranges: readonly Range[], now: Control["now"]) => ranges.find((range) => isNow(range, now));

/** The value of a control in words. A colour shows as its picture. */
export const wordsOf = ({ name, unit, mixed, ranges }: Control, now: What | null) => {
  if (mixed) return `${name} mixed`;
  if (!now || "Colour" in now) return name;
  if ("Amount" in now) return `${name} ${Math.round(now.Amount.at)}${unit ?? ""}`;
  if ("Position" in now) return `Pan ${Math.round(now.Position.Angles.pan)}°, tilt ${Math.round(now.Position.Angles.tilt)}° from the end stop`;
  const range = rangeNow(ranges, now);
  if ("Raw" in now) return range ? `${name}: ${range.name}` : `${name} ${now.Raw.value}`;
  const { amount } = now.Choice;
  return `${name}: ${range?.name ?? "set"}${range?.amount && amount !== undefined ? ` ${Math.round(amount)}%` : ""}`;
};
