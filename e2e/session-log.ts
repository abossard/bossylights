// The file of a session log (SESSION-LOG): the engine writes one JSON object on each line, in the folder of `--session-logs`.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import type { Collector } from "./collector";

/** The way from the arrival at the engine to the outputs. Each time is in ns of the engine clock. */
type Way = {
  at: number; read: number;
  frame: { at: number; work: number };
  /** For each output: the first frame with it. */
  outputs: Array<{ output: number; at: number }>;
  /** The outputs that did not take it. */
  waits: number[];
};
/** A press of a session log. `ago` is the time that the window had the press before it came to the engine, and `null` for another input. */
export type Logged = Way & { act: string; from: string | null; play: { kind: string; number: number } | null; ago: number | null };
/**
 * A line of a session log. `n` counts from 1, and each line has one of the other keys.
 * `session` comes at each choice that is not Off: `start` is the Unix time in ms of the engine time 0. `load` comes at each choice: what `GET /load` gives, and the count of the lost records and lines, and with a collector of the spans that wait for it and that are lost.
 * `press` comes when each output took the press, and at Off and after lost records also for a press that waits. `report` is the same for a song time of the followed deck: `off` is its Playhead error in ns, which can be more than 4.29 s.
 * `beat` is the same for a beat of the sound that the clock follows: `at` is its time in the sound, `came` and `found` are the ns from there until its block of the sound came and until the analysis found it, `step` is the next beat of the grid where an FX steps (the grid of the open song while it plays), and its frame and its outputs are the first ones with this step.
 * `midi` is a line of `GET /controller`. These 4 come only while the traces are on.
 */
export type LogLine = {
  n: number;
  session?: { id: string; start: number; version: string; choice: "Metrics" | "Traces" };
  load?: { at: number; records_lost: number; lines_lost: number; spans?: { waiting: number; lost: number }; playhead_error?: unknown };
  press?: Logged;
  report?: Way & { off: number };
  beat?: Way & { came: number; found: number; step: number };
  midi?: { MidiIn?: { at: number; message: number[]; control: string; commands: unknown[]; frame: number | null }; MidiOut?: { message: number[]; control: string } };
};

/** The files in the folder of the session logs. */
export const logsIn = (folder: string) => (existsSync(folder) ? readdirSync(folder).sort() : []);
export const linesOf = (text: string) => text.trimEnd().split("\n").map((line) => JSON.parse(line) as LogLine);
export const pressesOf = (lines: LogLine[]) => lines.flatMap(({ press }) => press ?? []);

/** The one file that the engine wrote in this session. */
export function onlyLog(folder: string) {
  const files = logsIn(folder);
  expect(files, "one file for the session").toEqual([expect.stringMatching(/^[0-9a-f]{16}\.jsonl$/)]);
  return { name: files[0], text: readFileSync(join(folder, files[0]), "utf8") };
}

/** A time in ms, and a time of a session log, in whole µs. */
export const us = (ms: number) => Math.round(ms * 1000);
export const logged = (ns: number) => Math.round(ns / 1000);

/** A span with its times in ns of the engine clock. The first span of a trace is the parent of the others. */
export type Step = { trace: string; name: string; parent: string | null; start: number; end: number };
export const inOrder = (steps: Step[]) => steps.sort((one, other) => `${one.trace} ${one.name}`.localeCompare(`${other.trace} ${other.name}`));
/** The spans of the press in the line `n` of the session log `id`: the press with the word for what it does, and below it each step of its way. The trace has the ID of the session and the number of the line, each with 16 digits of base 16. */
export function stepsOf(id: string, n: number, { act, at, ago, read, frame, outputs }: Logged): Step[] {
  const trace = id + n.toString(16).padStart(16, "0");
  const sent = frame.at + frame.work;
  return [
    { trace, name: act, parent: null, start: at - (ago ?? 0), end: Math.max(sent, ...outputs.map(({ at }) => at)) },
    { trace, name: "Read", parent: act, start: at, end: at + read },
    { trace, name: "Engine frame", parent: act, start: frame.at, end: sent },
    ...outputs.map(({ output, at }) => ({ trace, name: `Output ${output}`, parent: act, start: sent, end: at })),
  ];
}
/** The spans that the collector got. `start` is the Unix time in ms of the engine time 0. */
export function gotSteps(collector: Collector, start: number): Step[] {
  const spans = collector.spans();
  const time = (unix: bigint) => Number(unix - BigInt(start) * 1_000_000n);
  return spans.map(({ trace, name, parent, start, end }) => ({ trace, name, parent: parent === undefined ? null : (spans.find((other) => other.trace === trace && other.id === parent)?.name ?? "a span that is not there"), start: time(start), end: time(end) }));
}
