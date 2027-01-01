// The words of the screen for the FX scripts: their names, and the names of their settings. The files of the scripts have the names of the QLC+ fork.
import { SCRIPTS } from "../engine-api";
import type { ScriptFile } from "./fx";

type Setting = ScriptFile["properties"][number];

/** The name of a script on the screen. A script of the operator has the name that its file says. */
export const nameOfScript = ({ file, name }: { file: string; name: string }) => (SCRIPTS as Record<string, string>)[file.replace(/\.js$/, "")] ?? name;

const SMALL = /\b(?!RGB|BPM|Bass|Mids|Highs|Lows)[A-Z](?=[a-z])/g;
const UNITS: Record<string, string> = { "cyc/beat": "cycles each beat", "px/tick": "lights each step", "px/s": "lights each second", "strips/s": "strips each second", "rows/beat": "rows each beat", "%/s": "% each second", "linear/s": "each second" };
/** Names of settings that do not say to the operator what the setting does. */
const WORDS: Record<string, string> = { "Palette Roll": "Colour shift", Aggregation: "Band level" };
/** A name of a script in the English of the desk, with no format of the value. */
function tidy(name: string) {
  const text = (WORDS[name] ?? name).replace(/\s*\((#|hex|[-\d.]+\.\.|x1e)[^)]*\)/g, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/Color/g, "Colour").replace(/Center/g, "Centre").replace(/\(([^)]*)\)/g, (_, unit: string) => `(${UNITS[unit] ?? unit})`).trim();
  return text.charAt(0).toUpperCase() + text.slice(1).replace(SMALL, (letter) => letter.toLowerCase());
}

/** The settings of a script that the window shows now, each with its name on the screen. A setting whose name starts with the name of a Response shows only while this Response is selected. `needs`: it changes nothing now, and this says what it needs. */
export function settingsOf(properties: readonly Setting[], valueOf: (setting: Setting) => string) {
  const response = properties.find(({ display }) => display === "Response");
  const choices = response && typeof response.kind === "object" && "List" in response.kind ? response.kind.List : [];
  const now = response ? valueOf(response).toLowerCase() : "";
  const partOf = (setting: Setting) => {
    const part = setting === response ? undefined : setting.display.match(/^(Reference|LedFx|Segment|Wled) /)?.[1];
    return part !== undefined && choices.some((choice) => choice.toLowerCase().includes(part.toLowerCase())) ? part : undefined;
  };
  const nameOf = (setting: Setting) => tidy(setting.display.slice(partOf(setting)?.length ?? 0));
  const unmet = (setting: Setting) => setting.needs.flatMap(({ name, values }) => {
    const other = properties.find((each) => each.name === name);
    if (!other) return [];
    const has = valueOf(other);
    return (values.length > 0 ? values.includes(has) : Number(has) > 0) ? [] : [[nameOf(other), values.join(" or ")].join(" ").trim()];
  });
  return properties.flatMap((setting) => {
    const part = partOf(setting);
    if (part && !now.includes(part.toLowerCase())) return [];
    const needs = unmet(setting);
    return [{ setting, name: nameOf(setting), needs: needs.length > 0 ? `Needs ${needs.join(" and ")}` : undefined }];
  });
}
