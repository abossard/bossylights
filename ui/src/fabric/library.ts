// The fixture library as the operator sees it: the kinds, the order of a person, and the search. Calculations only.
import { grouped } from "./grouped";
import type { FixtureType, Mode, TypeName } from "./things";

/** The kinds of the library, and the kinds of the fixture files in each one. A kind with no line here is a kind of the files with this name, or Other. */
const FILES_OF = { "Moving head": ["Moving Head", "Scanner"], Wash: ["Color Changer"], Bar: ["LED Bar (Beams)", "LED Bar (Pixels)"], Strobe: ["Strobe"], Effect: ["Effect", "Flower", "Fan"], Laser: ["Laser"], Haze: ["Hazer", "Smoke"], Dimmer: ["Dimmer"] } as const;
export type LibraryKind = keyof typeof FILES_OF | "Other";
const KIND_OF: ReadonlyMap<string, LibraryKind> = new Map(Object.entries(FILES_OF).flatMap(([kind, files]) => files.map((file) => [file as string, kind as LibraryKind])));
export const ALL = "All";
export const KINDS: readonly (LibraryKind | typeof ALL)[] = [ALL, ...(Object.keys(FILES_OF) as LibraryKind[]), "Other"];
export const kindOf = (file: string): LibraryKind => KIND_OF.get(file) ?? "Other";
/** What the desk calls a moving head: the types that the filter Moving head shows. */
export const isHead = ({ kind }: FixtureType) => kindOf(kind) === "Moving head";

export const PANEL = "Pixel panel";
const PANEL_WORDS = " pixel panel led strips stripes matrix matrices walls tiles video screens";
const SIZE = /^(\d+)x(\d+)$/;

/** A type of the library with the texts that the search reads. */
export interface Row {
  type: FixtureType;
  kind: LibraryKind;
  /** As in "4, 5, 7 ch". */
  sizes: string;
  maker: string;
  name: string;
  words: string;
  channels: ReadonlySet<string>;
}
export const isSame = (a: TypeName, b: TypeName) => a.maker === b.maker && a.model === b.model;

const { compare } = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
/** All types in the order of a person: beamZ is after Ayrton. Those that he made are first. */
export const rowsOf = (types: readonly FixtureType[]): Row[] =>
  types.map((type) => {
    const kind = kindOf(type.kind);
    const sizes = [...new Set(type.modes.map(({ channels }) => channels))].sort((a, b) => a - b);
    const [maker, name] = [` ${type.maker}`.toLowerCase(), ` ${type.model}`.toLowerCase()];
    return { type, kind, sizes: `${sizes.join(", ")} ch`, maker, name, words: `${maker}${name} ${kind} ${type.kind}`.toLowerCase(), channels: new Set(sizes.map((size) => `${size}ch`)) };
  }).sort((a, b) => Number(b.type.made !== undefined) - Number(a.type.made !== undefined) || compare(a.type.maker, b.type.maker) || compare(a.type.model, b.type.model));

/** The makers with their types. */
export interface Found {
  makers: readonly { maker: string; rows: readonly Row[] }[];
  /** How many types it has, without the pixel panel. */
  count: number;
  /** The text also finds the pixel panel, which is in no kind. */
  panel: boolean;
  /** How many results all kinds have. */
  inAll: number;
}
/**
 * The types that have each word of a text. "6ch" finds a mode of 6 channels, and the start of a word counts more than its inside.
 * A type with exactly this name is the first one, then the types whose maker starts with the words, then those whose name does.
 */
export function search(all: readonly Row[], text: string, kind: LibraryKind | typeof ALL): Found {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const has = (row: Row, word: string) => (/^\d+ch$/.test(word) ? row.channels.has(word) : row.words.includes(word));
  const hits = words.length === 0 ? all : all.filter((row) => words.every((word) => has(row, word)));
  const inKind = kind === ALL ? hits : hits.filter((row) => row.kind === kind);
  const starts = (row: Row, text: string) => words.every((word) => row.channels.has(word) || text.includes(` ${word}`));
  const rank = (row: Row) => (row.name.trim() === words.join(" ") ? 0 : starts(row, row.maker) ? 1 : starts(row, row.maker + row.name) ? 2 : 3);
  const ranked = words.length === 0 ? [inKind] : [...grouped(inKind, rank)].sort(([a], [b]) => a - b).map(([, rows]) => rows);
  const isPanel = words.every((word) => SIZE.test(word) || PANEL_WORDS.includes(` ${word}`));
  return {
    makers: [...grouped(ranked.flat(), ({ type }) => type.maker)].map(([maker, rows]) => ({ maker, rows })),
    count: inKind.length,
    panel: isPanel && kind === ALL,
    inAll: hits.length + (isPanel ? 1 : 0),
  };
}

type Does = Mode["channels"][number]["does"];
/** The functions that mix a colour. */
const MIXES: readonly Does[] = ["Red", "Green", "Blue", "Cyan", "Magenta", "Yellow", "Hue"];
const hasOne = (of: readonly Does[]) => (has: ReadonlySet<Does>) => of.some((does) => has.has(does));
/** A fixture that mixes a colour needs no dimmer: the desk dims its colours. */
const dims = hasOne(["Dimmer", "Uv", ...MIXES]);
/** What a fixture does for the light. */
const WORK: readonly (readonly [string, (has: ReadonlySet<Does>) => boolean])[] = [
  ["dimmer", dims], ["colour", hasOne(["ColorWheel", ...MIXES])], ["colour mixing", hasOne(MIXES)], ["pan and tilt", (has) => has.has("Pan") && has.has("Tilt")], ["gobo", hasOne(["Gobo"])], ["strobe", hasOne(["Strobe", "Shutter"])], ["zoom", hasOne(["Zoom"])],
];
const doesIn = ({ channels }: Mode) => new Set(channels.map(({ does }) => does));
/** What a mode has not, so that he cannot aim its beam on the stage. */
export function missingToAim(mode: Mode): "intensity" | "pan or tilt" | undefined {
  const has = doesIn(mode);
  if (!dims(has) && !has.has("White")) return "intensity";
  return hasOne(["Pan", "Tilt"])(has) ? undefined : "pan or tilt";
}
/** What the mode `name` cannot do and the mode `usual` can, in words. `usual` is the mode that the engine selects for a new fixture. */
export function lessIn(modes: readonly Mode[], name: string | undefined, usual: string | undefined): string | undefined {
  const [mode, best] = [name, usual].map((wanted) => modes.find((each) => each.name === wanted));
  if (!mode || !best) return undefined;
  const [has, can] = [doesIn(mode), doesIn(best)];
  const less = WORK.filter(([word, does]) => does(can) && !does(has) && !(word === "colour mixing" && !hasOne(["ColorWheel"])(has))).map(([word]) => word);
  if (less.length === 0) return undefined;
  const one = less.length === 1;
  return `This mode has no ${one ? less[0] : `${less.slice(0, -1).join(", ")} and no ${less.at(-1)}`}. The mode ${best.name} (${best.channels.length}) has ${one ? "it" : "them"}.`;
}

/** The first letter of a maker. */
export const letterOf = (maker: string) => maker.charAt(0).toUpperCase();

/** The size in a text, for example "40x10". */
export function sizeIn(text: string): { columns: string; rows: string } | undefined {
  const [, columns, rows] = text.split(/\s+/).map((word) => SIZE.exec(word.toLowerCase())).find((found) => found !== null) ?? [];
  return columns !== undefined && rows !== undefined ? { columns, rows } : undefined;
}
/** The place of the mode that a text asks for, for example "1ch". */
export function modeIn(text: string, { modes }: FixtureType): number | undefined {
  const [, channels] = /(?:^|\s)(\d+)ch(?:\s|$)/i.exec(text) ?? [];
  const at = modes.findIndex((mode) => mode.channels === Number(channels));
  return at < 0 ? undefined : at;
}
