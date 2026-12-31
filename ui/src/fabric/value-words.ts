// The values of the Programmer in words: 1 line for each control, and the name that a new cue gets from them. Only calculations.
import { baseOf, type Control, type PercentColour, type Range, type Ref, type What } from "./things";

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

/** The first hue, in degrees, that does not have the name any more. */
const HUES = [[14, "Red"], [38, "Orange"], [66, "Yellow"], [95, "Lime"], [150, "Green"], [178, "Turquoise"], [200, "Cyan"], [225, "Steel"], [256, "Blue"], [290, "Violet"], [326, "Magenta"], [346, "Pink"]] as const;
/** The name of a colour. A colour with little light in all its parts is dark. */
export function colourName({ red, green, blue }: PercentColour) {
  const [top, low] = [Math.max(red, green, blue), Math.min(red, green, blue)];
  if (top < 3) return "Dark";
  if ((top - low) / top < 0.18) return "White";
  const part = top === red ? ((green - blue) / (top - low) + 6) % 6 : top === green ? (blue - red) / (top - low) + 2 : (red - green) / (top - low) + 4;
  return HUES.find(([to]) => part * 60 < to)?.[1] ?? "Red";
}

/** A range that a cue is named after: a gobo, a prism or a frost, and not the rest position of a wheel or its turn. */
const isPicked = ({ what }: Range) => "Choice" in what && what.Choice.is !== "Open" && !(typeof what.Choice.is === "object" && ("Turn" in what.Choice.is || "Flash" in what.Choice.is));
/** What the values do, in 1 to 3 words: 1 or 2 colours by name and more as "Colours", the FX, then the position and the beam. With none of them it is the intensity. A colour has the name that `paletteOf` gives, the one of its palette. */
export function wordsOfAll(controls: readonly Control[], fx: readonly string[], paletteOf: (colour: PercentColour) => string | undefined) {
  const held = controls.filter((control) => control.held).map((control) => ({ ...control, range: control.mixed ? undefined : rangeNow(control.ranges, control.now) }));
  const colours = held.flatMap(({ now, mixed, range }) => (now && "Colour" in now ? (mixed ? [] : [paletteOf(now.Colour) ?? colourName(now.Colour)]) : range?.colours ? [range.name] : []));
  const position = held.some(({ now }) => now && "Position" in now) ? ["Position"] : [];
  const beam = held.flatMap(({ group, range }) => (group === "Beam" && range && !range.colours && isPicked(range) ? [range.name] : []));
  const named = [...new Set(colours)];
  const words = [...new Set([...(named.length > 2 ? ["Colours"] : named), ...fx, ...position, ...beam.slice(0, 2)])].slice(0, 3);
  if (words.length > 0) return words.join(" ");
  return held.some(({ range }) => range && "Choice" in range.what && typeof range.what.Choice.is === "object" && "Flash" in range.what.Choice.is) ? "Strobe" : "Intensity";
}

/** Whose values they are, in short: a group with exactly these fixtures, or fixtures with 1 name. Nothing for all fixtures and for different ones. */
export function ownerOf(refs: readonly Ref<"Fixture" | "Group">[], { groups, all, nameOf }: { groups: readonly { name: string; fixtures: readonly number[] }[]; all: readonly number[]; nameOf: (ref: Ref<"Fixture" | "Group">) => string }) {
  const ids = refs.flatMap(({ kind, id }) => (kind === "Fixture" ? [id] : []));
  const isExactly = (fixtures: readonly number[]) => ids.length === refs.length && fixtures.length === ids.length && ids.every((id) => fixtures.includes(id));
  if (ids.length > 1 && isExactly(all)) return "";
  const group = ids.length > 1 ? groups.find(({ fixtures }) => isExactly(fixtures)) : undefined;
  if (group) return group.name;
  const names = [...new Set(refs.map((ref) => baseOf(nameOf(ref))))];
  return refs.length === 1 ? nameOf(refs[0]!) : names.length === 1 ? names[0]! : "";
}
