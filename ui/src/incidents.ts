// What the view Engine says of an answer of the engine: the names, the words and the lines of an incident.
import type { Reply } from "./engine-api";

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

/** The first finding of each part, in the order of their starts. */
const firstOf = (incident: Incident): Finding[] => incident.findings.filter((finding, at, all) => all.findIndex((each) => samePart(each.part, finding.part)) === at);

/** What a cause does that has no finding of its own: 2 cue stacks take control of a light from each other, or the programmer overrides the lights of a cue stack. */
export function causeOf({ cause, held }: Incident, nameOf: NameOf): string | undefined {
  if (held.length > 0) return `has values for the ${listOf(held.map(nameOf))}`;
  return cause.length > 1 ? "take control from each other" : undefined;
}

/** The parts with a finding that are not the cause. */
const othersOf = (incident: Incident): Part[] => firstOf(incident).map(({ part }) => part).filter((part) => !incident.cause.some((cause) => samePart(cause, part)));

/** The cause of an incident: "DMX USB Pro: not connected" */
export function titleOf(incident: Incident, nameOf: NameOf): string {
  const [cause, others] = [incident.cause, othersOf(incident)].map((parts) => listOf(parts.map(nameOf)));
  if (incident.held.length > 0) return `The ${cause} overrides ${others}`;
  if (incident.cause.length > 1) return `${cause} ${incident.cause.length > 2 ? "all" : "both"} control ${others}`;
  return `${cause}: ${incident.says}`;
}

/** The short title when 2 or more cue stacks control the same fixtures: "3 cue stacks control Mover". The part of the map has no room for their names. */
export const sharedTitle = (incident: Incident, nameOf: NameOf): string => `${incident.cause.length} cue stacks control ${listOf(shortened(othersOf(incident).map(nameOf), 3))}`;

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
  const unchanged = "The light does not change.";
  if (incident.reaches === "desk") return unchanged;
  if (incident.reaches === "show") {
    // With held values, the title already names the cue stacks.
    const others = incident.held.length > 0 ? [] : othersOf(incident);
    return others.length > 0 ? `This also affects ${listOf(others.map(nameOf))}. ${unchanged}` : unchanged;
  }
  const found = firstOf(incident);
  const lights = new Map<string, string[]>();
  for (const { part, says } of found) if (part.kind === "light") lights.set(says, [...(lights.get(says) ?? []), nameOf(part)]);
  return [...lights].map(([says, names]) => {
    const sentence = `${listOf(shortened(names, MANY))} ${sayOf(says, names.length)}.`;
    if (says !== "gets no DMX") return sentence;
    const kept = names.length > 1 ? "The fixtures hold the last values that they received." : "The fixture holds the last values that it received.";
    // The title of a light that is its own cause already has the sentence.
    return incident.cause.every(({ kind }) => kind === "light") ? kept : `${sentence} ${kept}`;
  }).join(" ");
}

/** Parts whose findings begin at most so many ms apart share a line. */
const TOGETHER_MS = 200;

/** One line of an open card: the time after the start of the incident, the parts, and what the rule says of them. */
export type Step = { after: string; names: string; says: string };

/** What came first, and what came from it. Parts with the same words at the same time share a line. */
export function stepsOf(incident: Incident, nameOf: NameOf): Step[] {
  const steps: Finding[][] = [];
  for (const finding of firstOf(incident)) {
    const same = steps.find(([first]) => first.says === finding.says && first.usual === null && finding.start - first.start < TOGETHER_MS);
    if (same) same.push(finding);
    else steps.push([finding]);
  }
  const cause = causeOf(incident, nameOf);
  const first = cause === undefined ? [] : [{ after: "+0.0 s", names: listOf(incident.cause.map(nameOf)), says: cause }];
  return first.concat(steps.map((found) => {
    const [{ start, says, worst, usual }] = found;
    return {
      after: `+${((start - incident.start) / 1000).toFixed(1)} s`,
      names: listOf(found.map(({ part }) => nameOf(part))),
      says: worst === null || usual === null ? sayOf(says, found.length) : `${says}: ${timeText(worst)}, usual ${timeText(usual)}`,
    };
  }));
}

const FAR: Record<Incident["reaches"], number> = { light: 2, show: 1, desk: 0 };

/** The open incident that goes farthest, and of these the newest. */
export const worstOf = (incidents: readonly Incident[]): Incident | undefined =>
  incidents.filter(({ open }) => open).sort((a, b) => FAR[b.reaches] - FAR[a.reaches] || b.start - a.start)[0];

/** The order of the cards: the open incidents first, and the newest of each kind first. */
export const cardsOf = (incidents: readonly Incident[]): Incident[] => [...incidents].reverse().sort((a, b) => Number(b.open) - Number(a.open));

type PartNow = EngineAnswer["parts"][number];
type Measure = EngineAnswer["readings"][number]["measure"];

const MEASURES: Record<string, string> = { late: "Late", load: "Load", time: "Time", gap: "Gap", jitter: "Not steady by", missed: "Missed", flips: "Changes", control: "Control" };

/** The name of a measure at a part. The time of an output is how late its device got the frame. */
export const measureName = (kind: Part["kind"], measure: Measure): string => (kind === "output" && measure === "time" ? "Late" : (MEASURES[measure] ?? measure));

/** A value of a measure with its unit, or "none". */
export function measureText(measure: Measure, value: number | null): string {
  if (value === null) return "none";
  if (measure === "missed") return `${value} ${value === 1 ? "frame" : "frames"}`;
  if (measure === "flips") return `${value} times`;
  if (measure === "load") return `${value.toFixed(value < 10 ? 1 : 0)}%`;
  if (measure === "control") return `${Math.round(value)}%`;
  return timeText(value);
}

/** A value of a picked part counts for so long, in ms: a part does not work in each reading. */
const COUNTS_MS = 1000;

/** What the timeline says of `part` at the time `at`: its name with its finding, and for a picked part the value of its first measure with the usual one. */
export function readoutOf(part: Part, at: number, { incidents, readings }: EngineAnswer, picked: Part | undefined, nameOf: NameOf): { says: string; value: string } {
  const found = incidents.flatMap(({ findings }) => findings).find((finding) => samePart(finding.part, part) && finding.start <= at && at <= finding.end);
  const first = picked && samePart(picked, part) ? readings[0] : undefined;
  const value = first?.values.filter(([time]) => time <= at && at < time + COUNTS_MS).at(-1)?.[1];
  const usual = first && first.usual !== null ? `, usual ${measureText(first.measure, first.usual)}` : "";
  return {
    says: `${nameOf(part)}${found ? `: ${found.says}` : ""}`,
    value: first && value !== undefined ? `${measureName(part.kind, first.measure)} ${measureText(first.measure, value)}${usual}` : "",
  };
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
  if (kind === "group") return `${lights} ${lights === 1 ? "light" : "lights"}`;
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
/** One step of the way of a press: its parts, what the picture marks them as, and the line under their names. */
type PressStep = { parts: Part[]; role?: "way" | "waits"; says: string };

/** The way of `press` for the picture: the input that gave it, Presses, the cue stack or the programmer that it changes, the engine frame, the last output that took it, and the lights that it has there. Each step has the time of its stage. While an output waits, the way ends there. */
export function pressSteps(press: Press, parts: readonly PartNow[], lines: EngineAnswer["lines"]): PressStep[] {
  const { from, play, output, waits } = press;
  const [read, wait, frame, sent, cable] = wayOf(press, parts).stages.map((time) => `+${timeText(time)}`);
  const outputs = output ? [output.part] : waits;
  const controls = parts.find((part) => play && samePart(part, play))?.controls ?? [];
  const lights = controls.filter((light) => lines.some((line) => samePart(line.to, light) && outputs.some((each) => samePart(each, line.from))));
  const way = (says: string, parts: Part[]): PressStep => ({ parts, role: "way", says });
  return [
    way("press", from ? [from] : []),
    way(read, [{ kind: "press", number: 1 }]),
    way(wait, play ? [play] : []),
    way(frame, [{ kind: "frame", number: 1 }]),
    ...(output ? [way(sent, outputs), way(cable, lights)] : [{ parts: outputs, role: "waits" as const, says: "still waits here" }, { parts: lights, says: "not there yet" }]),
  ];
}

/** The time of each step of a press, in the order of STAGES, and their sum. The cable is what follows the handoff of its output, as far as it is known. `total` is `null` while the press waits for an output. */
export function wayOf({ read, wait, frame, output }: Press, parts: readonly PartNow[]): { stages: number[]; total: number | null } {
  if (!output) return { stages: [read, wait, frame], total: null };
  const after = parts.find((part) => samePart(part, output.part))?.after_handoff ?? [];
  const cable = after.reduce((sum, { span }) => sum + (span === "NotKnown" ? 0 : span.Computed.low_us / 1000), 0);
  const stages = [read, wait, frame, output.after, cable];
  return { stages, total: stages.reduce((sum, each) => sum + each) };
}
