// What the view Engine says of an answer of the engine: the names, the words and the lines of an incident.
import type { Reply } from "./engine-api";
import { counted } from "./counted.ts";

type Told = Extract<Reply, { Engine: unknown }>["Engine"];
export type EngineAnswer = Omit<Told, "lines"> & { lines: NonNullable<Told["lines"]> };
export type Incident = EngineAnswer["incidents"][number];
type Finding = Incident["findings"][number];
export type Part = Finding["part"];
/** What a question of the view Engine asks for besides the incidents: the values of a picked part, and the text of the rules. */
export type EngineAsks = { part?: Part; text: boolean };
type NameOf = (part: Part) => string;

/** The answer of the engine with each incident and line. The engine sends only what changed after the answer `before`. */
export function engineAnswer(reply: Reply | undefined, before: EngineAnswer | undefined): EngineAnswer | undefined {
  if (typeof reply !== "object" || !("Engine" in reply)) return undefined;
  const answer = reply.Engine;
  const known = new Map([...(before?.incidents ?? []), ...answer.incidents].map((incident) => [incident.id, incident]));
  return { ...answer, incidents: answer.ids.flatMap((id) => known.get(id) ?? []), lines: answer.lines ?? before?.lines ?? [] };
}

/** The words of a rule for more than one part. Other words are the same for one part and for more. */
const PLURAL: Record<string, string> = { "gets no DMX": "get no DMX", "changes between cue stacks": "change between cue stacks", "misses frames": "miss frames", "is overridden": "are overridden" };
const sayOf = (says: string, count: number): string => (count > 1 ? (PLURAL[says] ?? says) : says);

/** "Mover, Haze and Ball" */
export const listOf = (names: string[]): string => names.join(", ").replace(/, ([^,]*)$/, " and $1");

/** A time in ms: 0.128 shows as "128 µs". */
export function timeText(ms: number): string {
  const [value, unit] = ms >= 1000 ? [ms / 1000, "s"] : ms >= 1 ? [ms, "ms"] : [ms * 1000, "µs"];
  return `${value.toFixed(value < 100 ? 1 : 0)} ${unit}`;
}

export const samePart = (a: Part, b: Part): boolean => a.kind === b.kind && a.number === b.number;

/** What a sentence calls a part before its name. A name that starts with the word needs none. */
const WORD: Partial<Record<Part["kind"], string>> = { cuestack: "cue stack", light: "fixture", group: "group" };
/** The parts in a sentence: "the cue stack Arc", "the fixtures Mover, Haze and Ball". With more than `most` names, the first 3 show. */
export function calledOf(parts: readonly Part[], nameOf: NameOf, most = Infinity): string {
  const names = parts.map(nameOf);
  const word = parts.every(({ kind }) => kind === parts[0]?.kind) ? WORD[parts[0]?.kind ?? "engine"] : undefined;
  const list = listOf(shortened(names, most));
  return !word || names.every((name) => name.toLowerCase().startsWith(word)) ? list : `the ${word}${names.length > 1 ? "s" : ""} ${list}`;
}

/** The first finding of each part, in the order of their starts. */
const firstOf = (incident: Incident): Finding[] => incident.findings.filter((finding, at, all) => all.findIndex((each) => samePart(each.part, finding.part)) === at);

/** The parts with a finding that are not the cause. */
const othersOf = (incident: Incident): Part[] => firstOf(incident).map(({ part }) => part).filter((part) => !incident.cause.some((cause) => samePart(cause, part)));

/** The cause of an incident: "DMX USB Pro: not connected" */
export function titleOf(incident: Incident, nameOf: NameOf): string {
  const cause = listOf(incident.cause.map(nameOf));
  if (incident.held.length > 0) return `The ${cause} overrides ${calledOf(othersOf(incident), nameOf)}`;
  if (incident.cause.length > 1) return `${calledOf(incident.cause, nameOf)} ${incident.cause.length > 2 ? "all" : "both"} control ${calledOf(othersOf(incident), nameOf)}`.replace(/^t/, "T");
  return `${cause}: ${incident.says}`;
}

/** The short title when 2 or more cue stacks control the same fixtures: "3 cue stacks control Mover". The part of the map has no room for their names. */
export const sharedTitle = (incident: Incident, nameOf: NameOf): string => `${incident.cause.length} cue stacks control ${calledOf(othersOf(incident), nameOf, 3)}`;

/** Incidents with 1 cause and the same words, as 1 title: "Lamp 1, Lamp 2, Lamp 3 and 97 more: get no DMX" */
export const titleOfAll = (incidents: readonly Incident[], nameOf: NameOf): string => {
  const names = incidents.flatMap(({ cause }) => cause.map(nameOf));
  return incidents.length === 1 ? titleOf(incidents[0], nameOf) : `${listOf(shortened(names, 3))}: ${sayOf(incidents[0].says, names.length)}`;
};

/** The first 3 names and the number of the others, when there are more than `most`. */
const shortened = (names: string[], most: number): string[] => (names.length > most ? [...names.slice(0, 3), `${names.length - 3} more`] : names);

/** Nobody reads the names of more lights than this: the first 3 show, and the number of the others. */
const MANY = 10;
/** What else an incident affects: "Mover and Ball get no DMX." */
export function reachOf(incident: Incident, nameOf: NameOf): string {
  const unchanged = "The DMX output does not change.";
  if (incident.reaches === "desk") return unchanged;
  if (incident.reaches === "show") {
    // With held values, the title already names the cue stacks.
    const others = incident.held.length > 0 ? [] : othersOf(incident);
    return others.length > 0 ? `This also affects ${calledOf(others, nameOf)}.` : unchanged;
  }
  const found = firstOf(incident);
  const lights = new Map<string, Part[]>();
  for (const { part, says } of found) if (part.kind === "light") lights.set(says, [...(lights.get(says) ?? []), part]);
  // The title of a light that is its own cause already says that it gets no DMX.
  const isTitled = incident.cause.every(({ kind }) => kind === "light");
  return [...lights].filter(([says]) => says !== "gets no DMX" || !isTitled)
    .map(([says, parts]) => `${calledOf(parts, nameOf, MANY)} ${sayOf(says, parts.length)}.`.replace(/^t/, "T")).join(" ");
}

type PartNow = EngineAnswer["parts"][number];
type Measure = EngineAnswer["readings"][number]["measure"];

const MEASURES: Record<string, string> = { late: "Late", load: "Load", time: "Time", gap: "Gap", jitter: "Not steady by", missed: "Missed", flips: "Changes", control: "Control" };

/** The name of a measure at a part. The time of an output is how late its device got the frame. */
export const measureName = (kind: Part["kind"], measure: Measure): string => (kind === "output" && measure === "time" ? "Late" : (MEASURES[measure] ?? measure));

/** A value of a measure with its unit, or "none". */
export function measureText(measure: Measure, value: number | null): string {
  if (value === null) return "none";
  if (measure === "missed") return `${value} ${value === 1 ? "frame" : "frames"}`;
  if (measure === "flips") return counted(value, "time");
  if (measure === "load") return `${value.toFixed(value < 10 ? 1 : 0)}%`;
  if (measure === "control") return `${Math.round(value)}%`;
  return timeText(value);
}

/** What the engine measures at a part, in the words of its kind. */
const WORKS: Partial<Record<Part["kind"], (time: string) => string>> = {
  engine: (time) => `late by ${time}`,
  window: (time) => `draws in ${time}`,
  press: (time) => `waited ${time}`,
  output: (time) => `sent ${time} late`,
  tempo: (time) => `± ${time}`,
  audio: (time) => `every ${time}`,
  virtualdj: (time) => `every ${time}`,
};

/** What a part does while no finding names it: the line under its name in the view Signal. */
export function doesOf({ kind, state, runs, value, controls, lights }: PartNow): string {
  if (kind === "group") return counted(lights, "light");
  if (kind === "light") return "OK";
  if (!runs) return "stopped";
  if (kind === "controller") return state === "ok" ? "connected" : "not connected";
  if (kind === "programmer") return controls.length > 0 ? "has values" : "empty";
  if (state === "lost") return "not connected";
  if (value === null) return "";
  if (kind === "frame") return `load ${measureText("load", value)}`;
  return (WORKS[kind] ?? ((time: string) => `takes ${time}`))(timeText(value));
}

export const STAGES = ["Read", "Wait for the next frame", "Engine frame", "Wait for the output", "DMX cable"];

type Press = EngineAnswer["presses"][number];
/** The time of each step of a press, in the order of STAGES, and their sum. The cable is what follows the handoff of its output, as far as it is known. `total` is `null` while the press waits for an output. */
export function wayOf({ read, wait, frame, output }: Press, parts: readonly PartNow[]): { stages: number[]; total: number | null } {
  if (!output) return { stages: [read, wait, frame], total: null };
  const after = parts.find((part) => samePart(part, output.part))?.after_handoff ?? [];
  const cable = after.reduce((sum, { span }) => sum + (span === "NotKnown" ? 0 : span.Computed.low_us / 1000), 0);
  const stages = [read, wait, frame, output.after, cable];
  return { stages, total: stages.reduce((sum, each) => sum + each) };
}
