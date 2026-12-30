// The fixture types that the operator made. They are in the show, and the library shows them first. Calculations only.
import type { MadeChannel, MadeType, Work } from "../engine-api";
import type { FixtureType } from "./things";

/** The maker of each type that the operator made, as the engine names it. */
export const MADE_HERE = "User fixtures";

/** What a channel can do, in words. */
const WORDS: Record<Work, string> = {
  NotUsed: "Not used", Dimmer: "Dimmer", Strobe: "Strobe", Red: "Red", Green: "Green", Blue: "Blue", White: "White", Amber: "Amber", Uv: "UV", Lime: "Lime", Cyan: "Cyan", Magenta: "Magenta", Yellow: "Yellow",
  ColourWheel: "Colour wheel", Pan: "Pan", PanFine: "Pan fine", Tilt: "Tilt", TiltFine: "Tilt fine", Speed: "Speed", Gobo: "Gobo", Prism: "Prism", Focus: "Focus", Zoom: "Zoom", Iris: "Iris", Frost: "Frost",
  Program: "Program", Haze: "Haze", Control: "Control", Unknown: "Unknown",
};
/** The type of a fixture as the operator reads it. */
export const typeText = (maker: string, model: string) => (maker === MADE_HERE ? `${model} (user fixture)` : model.startsWith(`${maker} `) ? model : `${maker} ${model}`);
export const FUNCTIONS = Object.values(WORDS);
export const wordOf = ({ does }: MadeChannel) => WORDS[does];
export const channelOf = (word: string): MadeChannel => ({ does: (Object.keys(WORDS) as Work[]).find((work) => WORDS[work] === word)! });

export const typeOf = ({ id, name, kind, channels }: MadeType): FixtureType => ({ maker: MADE_HERE, model: name, kind, modes: [{ name: "Channels", channels: channels.length }], mode: 0, made: id });

/** The name of a new type: no other type has it, also not in other letters. */
export function freeName(types: readonly FixtureType[]): string {
  const used = new Set(types.map(({ model }) => model.toLowerCase()));
  let [name, at] = ["New type", 1];
  while (used.has(name.toLowerCase())) name = `New type ${++at}`;
  return name;
}
