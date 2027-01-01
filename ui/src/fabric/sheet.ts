// The patch as a table. In: the cells of its text, what each column is, and the fixture of each row. Out: the row of each fixture, and the text of the table. Calculations only.
import type { Panel } from "../engine-api";
import { startOf } from "./address";
import { channelIn, textOf } from "./channels";
import { PANEL } from "./library";
import { panelIn, panelText, sizeOf } from "./panel";
import type { FixtureType, NewFixtures, Things } from "./things";
import { counted } from "../counted.ts";

/** The titles that other programs use for each column. */
const TITLES = {
  Number: "number no unit id", Name: "name label", Address: "address start channel", Universe: "universe uni", Manufacturer: "maker manufacturer brand", Type: "type fixture instrument",
  Mode: "mode personality", Channels: "channels ch footprint", Groups: "groups group position",
} as const;
export type Field = keyof typeof TITLES;
export const FIELDS = Object.keys(TITLES) as Field[];
/** The place of the column for each field. */
export type Columns = Partial<Record<Field, number>>;

/** The rows of a text with a comma, a semicolon or a tab between its cells. A cell in quotation marks can have each of them, and a new line. */
export function cellsOf(text: string): string[][] {
  const plain = text.replace(/^\ufeff/, "");
  const title = plain.split(/\r?\n/, 1)[0]!;
  const between = [",", ";", "\t"].reduce((best, each) => (title.split(each).length > title.split(best).length ? each : best));
  const rows: string[][] = [[""]];
  let isQuoted = false;
  for (let at = 0; at < plain.length; at++) {
    const letter = plain[at]!;
    const row = rows.at(-1)!;
    if (letter === '"') {
      if (isQuoted && plain[at + 1] === '"') row[row.length - 1] += plain[++at];
      else isQuoted = !isQuoted;
    } else if (isQuoted) row[row.length - 1] += letter;
    else if (letter === between) row.push("");
    else if (letter === "\n") rows.push([""]);
    else if (letter !== "\r") row[row.length - 1] += letter;
  }
  return rows.map((row) => row.map((cell) => cell.trim())).filter((row) => row.some((cell) => cell !== ""));
}

/** Finds the column of each field by its title. The exact title wins over a title that has the word in it. */
export function columnsOf(titles: readonly string[]): Columns {
  const found: Columns = {};
  const low = titles.map((title) => title.toLowerCase());
  const isFree = (at: number) => !Object.values(found).includes(at);
  for (const fits of [(title: string, field: Field) => title === field.toLowerCase(), (title: string, field: Field) => title.split(/[^a-z]+/).some((word) => TITLES[field].split(" ").includes(word))]) {
    for (const field of FIELDS) {
      const at = low.findIndex((title, at) => isFree(at) && fits(title, field));
      if (found[field] === undefined && at >= 0) found[field] = at;
    }
  }
  return found;
}

/** A fixture from a row, or why the row gives none. `type`: the name of the type that the library does not have. */
export type Read = { fixtures: NewFixtures; at: number } | { why: string; type?: string };

/** The channel of an address with its universe, as "1/27" or "1.27", or with the universe in its own column. */
function placeIn(address: string, universe: string): number | undefined {
  // Without a universe, a number alone counts the channels over all universes.
  if (universe === "" && /^\d+$/.test(address)) return Number(address) > 0 ? Number(address) - 1 : undefined;
  return channelIn(address, Number(universe));
}

/** Reads a row. `uses` has the type that the operator selected for a name that the library does not have. */
export function readRow(row: readonly string[], columns: Columns, types: readonly FixtureType[], uses: ReadonlyMap<string, FixtureType>): Read {
  const cell = (field: Field) => { const at = columns[field]; return at === undefined ? "" : (row[at] ?? ""); };
  const isText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const at = placeIn(cell("Address"), cell("Universe"));
  if (at === undefined) return { why: cell("Address") === "" ? "There is no address in this row" : `${cell("Address")} is not an address. Type it as 3/100` };
  const name = `${cell("Manufacturer")} ${cell("Type")}`.trim();
  const number = Number(cell("Number"));
  const made = (of: NewFixtures["of"], channels: number, model: string): Read =>
    ({ at, fixtures: { ...(Number.isInteger(number) && number > 0 && { number }), kind: "Fixture", name: cell("Name") || model, naming: cell("Name") === "" ? "Number" : "Keep", of, channels, quantity: 1, into: cell("Groups").split(",").map((group) => group.trim()).filter(Boolean) } });
  if (isText(cell("Type"), PANEL)) {
    const panel: Panel | undefined = panelIn(cell("Mode"));
    return panel ? made({ panel }, sizeOf(panel), PANEL) : { why: "Type the mode of a pixel panel as 80 x 4 RGBW" };
  }
  if (name === "") return { why: "There is no type in this row" };
  const other = uses.get(name);
  const type = other ?? types.find(({ maker, model }) => (cell("Manufacturer") === "" || isText(maker, cell("Manufacturer"))) && [model, `${maker} ${model}`].some((each) => isText(each, cell("Type"))));
  if (!type) return { why: `The fixture library does not have this type: ${name}`, type: name };
  const [mode, channels] = [cell("Mode"), Number(cell("Channels"))];
  const found = type.modes.find((each) => isText(each.name, mode)) ?? type.modes.find((each) => each.channels === channels) ?? (other || (mode === "" && !channels) ? type.modes[type.mode] : undefined);
  if (!found) return { why: `The fixture type ${type.model} does not have ${mode ? `the mode "${mode}"` : `a mode with ${counted(channels, "channel")}`}` };
  return made({ maker: type.maker, model: type.model, mode: found.name }, found.channels, type.model);
}

/** The titles of the table that goes out. */
export const TITLES_OUT = ["Number", "Name", "Address", "Manufacturer", "Type", "Mode", "Channels", "Groups"] as const;
/** The row of each fixture below `TITLES_OUT`, in the order of the addresses. `readRow` reads it again. */
export const rowsOut = (fixtures: readonly Things["Fixture"][], groups: readonly Things["Group"][]) =>
  [...fixtures].sort((a, b) => startOf(a) - startOf(b)).map((of) => ({
    id: of.id,
    cells: [String(of.number), of.name, textOf(startOf(of)), of.panel ? "" : of.type.maker, of.panel ? PANEL : of.type.model, of.panel ? panelText(of.panel) : of.mode, String(of.channels), groups.filter(({ fixtures: inside }) => inside.includes(of.id)).map(({ name }) => name).join(", ")],
  }));
/** The text of a table with commas. `cellsOf` reads it again. The mark at the start tells Excel that the text is UTF-8. */
export const textOfCells = (rows: readonly (readonly string[])[]) => `\ufeff${rows.map((row) => row.map((cell) => (/[",;\t\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)).join(",")).join("\r\n")}`;
