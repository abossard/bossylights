// The changes that wait until the operator accepts or rejects them. The engine says which ones, and these are their words.
import { createMemo } from "solid-js";
import type { Engine } from "../engine";
import type { WaitingChange } from "../engine-api";
import { commandError } from "../refusals";
import { textOf, channelOf } from "./channels";
import { typeText } from "./made";
import { wayOf, WAYS, type Way } from "./panel";
import type { Fabric } from "./store";
import { baseOf, namesOf } from "./things";

/** 1 setting as it was and as it is now. A colour is a value of CSS. */
export interface Row { what: string; was: string; now: string; colours?: boolean }
/** Changes that he decides about together: fixtures of 1 name with the same kind of change are 1 entry. */
export interface Entry { all: readonly WaitingChange[]; title: string; name: string; used: string; rows: readonly Row[]; lost: string }

const many = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
const kindOf = ({ of }: WaitingChange): string => Object.keys(of)[0] ?? "";
const KINDS: Record<string, string> = { Fixture: "fixture", Group: "group", ColourPalette: "palette", PositionPalette: "palette", CueStack: "cue stack", Output: "output", Controller: "MIDI controller" };
export const fixtureOf = ({ of }: WaitingChange) => ("Fixture" in of ? of.Fixture : undefined);

type Settings = Extract<WaitingChange["was"], { Fixture: unknown }>["Fixture"];
const SETTINGS: readonly (readonly [string, (of: Settings) => string])[] = [
  ["Address", ({ universe, address }) => textOf(channelOf({ universe, address }))],
  ["Type", ({ maker, model }) => typeText(maker, model)],
  ["Mode", ({ mode }) => mode],
  ["Size", ({ panel }) => (panel ? `${panel.columns} x ${panel.rows}` : "")],
  ...(Object.keys(WAYS) as Way[]).map((way) => [WAYS[way].name, ({ panel }: Settings) => (panel ? wayOf(panel, way) : "")] as const),
];
const cssOf = ({ red, green, blue }: { red: number; green: number; blue: number }) => `rgb(${[red, green, blue].map((level) => Math.round(level / 257)).join(" ")})`;
const listOf = (universes: readonly number[]) => (universes.length === 0 ? "none" : universes.join(", "));

/** What is different, setting by setting. */
export function rowsOf({ was, now }: WaitingChange): Row[] {
  if (!was || !now) return [];
  if ("Fixture" in was && "Fixture" in now) return SETTINGS.map(([what, say]) => ({ what, was: say(was.Fixture), now: say(now.Fixture) })).filter((row) => row.was !== row.now);
  if ("Colour" in was && "Colour" in now) return [{ what: "Colour", was: cssOf(was.Colour), now: cssOf(now.Colour), colours: true }];
  if ("Universes" in was && "Universes" in now) return [{ what: "Universes", was: listOf(was.Universes), now: listOf(now.Universes) }];
  return [];
}

function usedBy({ of, used, was, removed }: WaitingChange): string {
  if ("Output" in of) return was && "Universes" in was && was.Universes.length > 0 ? `used by universe ${listOf(was.Universes)}` : "";
  return [
    used.stacks > 0 && (removed || !("Fixture" in of)) ? `used in ${many(used.stacks, "cue stack")}` : "",
    used.all_songs ? "used in all songs" : used.songs > 0 ? `used in ${many(used.songs, "song")}` : "",
    used.controls > 0 ? `used by ${many(used.controls, "control")} of a MIDI controller` : "",
  ].filter((text) => text !== "").join(", ");
}

const range = (texts: readonly string[]) => (new Set(texts).size === 1 ? texts[0]! : `${texts[0]} to ${texts.at(-1)}`);

export function entriesOf(list: readonly WaitingChange[]): Entry[] {
  const entries = new Map<string, WaitingChange[]>();
  for (const change of list) {
    const isFixture = "Fixture" in change.of;
    const key = JSON.stringify([kindOf(change), change.removed, isFixture ? baseOf(change.name) : change.of, rowsOf(change).map(({ what }) => what)]);
    entries.set(key, [...(entries.get(key) ?? []), change]);
  }
  return [...entries.values()].map((all) => {
    const first = all[0]!;
    const kind = KINDS[kindOf(first)] ?? "";
    const names = all.map(({ name }) => name);
    const rows = all.map(rowsOf);
    const lost = new Map<string, number>();
    for (const { name, cues } of all.flatMap((change) => change.lost)) lost.set(name, Math.max(lost.get(name) ?? 0, cues));
    return {
      all,
      title: `${first.removed ? `Removed ${kind}` : `${kind.charAt(0).toUpperCase()}${kind.slice(1)}`}${all.length > 1 ? "s" : ""}`,
      name: namesOf(names, `${kind}s`),
      used: usedBy(first),
      rows: (rows[0] ?? []).map((row, at) => ({ ...row, was: range(rows.map((each) => each[at]!.was)), now: range(rows.map((each) => each[at]!.now)) })),
      lost: [...lost].map(([name, cues]) => `${many(cues, "cue")} ${cues === 1 ? "sets" : "set"} ${name}`).join(", "),
    };
  });
}

export function createWaiting(engine: Engine, desk: Fabric) {
  const list = createMemo<readonly WaitingChange[]>(() => engine.picture()?.waiting ?? []);
  const entries = createMemo(() => entriesOf(list()));
  const byFixture = createMemo(() => new Map(list().flatMap((change) => { const id = fixtureOf(change); return id === undefined ? [] : [[id, change] as const]; })));
  const decide = (how: "Accept" | "Reject") => async (all: readonly WaitingChange[]) => {
    const why = commandError(await engine.command({ [how]: { changes: all.map(({ of }) => of) } } as Parameters<Engine["command"]>[0]), undefined, { picture: engine.picture() });
    if (why !== undefined) desk.say(why);
  };
  return {
    list, entries,
    accept: decide("Accept"),
    reject: decide("Reject"),
    /** The change of a fixture that waits. A removed fixture is not in the rig. */
    of: (fixture: number) => byFixture().get(fixture),
    /** The address that he accepted, when it is another one now. */
    wasAt: (fixture: number) => { const change = byFixture().get(fixture); return change && rowsOf(change).find(({ what }) => what === "Address")?.was; },
  };
}
export type WaitingChanges = ReturnType<typeof createWaiting>;
