/**
 * The take of a song (RECORD-LIVE): what the operator did, as the rows of the Timeline and the list Actions show it, and the edits of it. Only calculations.
 */
import type { Command, Member, Reply, Target, Value } from "./engine-api";

type RecordLive = Extract<Reply, { Picture: unknown }>["Picture"]["record_live"];
type Recorded = RecordLive["tail"][number];
export type Thing = Recorded["thing"];
type Did = Recorded["did"];
export type Take = NonNullable<RecordLive["take"]>;
/** The times in which a take has each of its things on. A thing is its place in the take. */
type Times = NonNullable<RecordLive["times"]>;
/** An edit of a take. An action has its place in the take, and a point its place in its line, both counted from 0. */
export type TakeEdit = Extract<Command, { EditTake: unknown }>["EditTake"]["edit"];

/** An action with its thing. `place`: its place in the take. `undefined` for an action of the pass that runs, which is in no take yet. `order`: when the operator triggered this thing first, before or after the others. */
export interface Shown {
  at: number;
  thing: Thing;
  order: number;
  did: Did;
  place: number | undefined;
  fresh: boolean;
}

/** A time in which a cue stack is on, or in which the take holds a value of the programmer. No `end`: it stays on. */
interface Run {
  start: number;
  end?: number;
  fresh: boolean;
}

/** The level of a fader that rests after a line, up to the next line. */
interface Hold extends Run {
  level: number;
}

/** The row of one thing: its actions, the times in which it is on, and the levels at which its fader rests. */
export interface Lane {
  thing: Thing;
  actions: Shown[];
  runs: Run[];
  holds: Hold[];
  /** The same thing in the take of Compare. */
  trace?: Lane;
}

/** Each action of `take` and of the pass that runs with the actions `tail`, in the order of their time. */
export function shownActions(take: Take | undefined, tail: Recorded[]): Shown[] {
  const kept = take?.actions.map(({ at, thing, did }, place) => ({ at, thing: take.things[thing], order: thing, did, place, fresh: false })) ?? [];
  const fresh = tail.map(({ at, thing, did, number }) => ({ at, thing, order: (take?.things.length ?? 0) + number, did, place: undefined, fresh: true }));
  return [...kept, ...fresh].sort((a, b) => a.at - b.at);
}

const same = (a: Thing, b: Thing): boolean => {
  if (typeof a === "string" || typeof b === "string") return a === b;
  if ("Stack" in a && "Stack" in b) return a.Stack.stack === b.Stack.stack && (a.Stack.stack !== undefined || a.Stack.name === b.Stack.name);
  return JSON.stringify(a) === JSON.stringify(b);
};

type Property = Extract<Thing, { Programmer: unknown }>["Programmer"]["property"];

/** The lights and the property that an action on `thing` holds in the programmer or lets go. An `undefined` stands for all of them. */
function heldBy(thing: Thing): { target?: Target; property?: Property } | undefined {
  if (typeof thing === "string") return thing === "All" ? {} : undefined;
  if ("Palette" in thing) return { target: thing.Palette.target, property: thing.Palette.kind };
  return "Programmer" in thing ? thing.Programmer : undefined;
}

/** Whether the action `other` takes over what `thing` holds in the programmer, or lets it go. */
function endsHold(other: Shown, thing: Thing): boolean {
  const [by, held] = [heldBy(other.thing), heldBy(thing)];
  if (!by || !held || same(other.thing, thing)) return false;
  const covers = (a: unknown, b: unknown) => a === undefined || JSON.stringify(a) === JSON.stringify(b);
  return covers(by.target, held.target) && covers(by.property, held.property);
}

type Line = Extract<Did, { Line: unknown }>["Line"];
type Point = Line[number];

/** The values of the programmer in an action. */
export const valuesOf = ({ did }: { did: Did }): [number, Value][] | undefined => (typeof did === "object" && "Values" in did ? did.Values : undefined);

/** The level of an intensity or of the amount of a control, of 255. */
function levelOf(value: Value): number | undefined {
  const word = "Intensity" in value ? value.Intensity : "Control" in value && typeof value.Control.setting === "object" && "Amount" in value.Control.setting ? value.Control.setting.Amount : undefined;
  return word === undefined ? undefined : Math.round(word / 257);
}

/** The line of an action of a fader, or of values of the programmer that are a level: such a value stays up to the next one. */
export function lineOf(action: { did: Did }): Line | undefined {
  const { did } = action;
  if (typeof did === "object" && "Line" in did) return did.Line;
  const line: Line = [];
  for (const [ms, value] of valuesOf(action) ?? []) {
    const level = levelOf(value);
    if (level === undefined) return undefined;
    const last = line.at(-1);
    if (last && ms - 1 > last[0]) line.push([ms - 1, last[1]]);
    line.push([ms, level]);
  }
  return line.length > 0 ? line : undefined;
}

const lastOf = <T>(points: T[]): T => points[points.length - 1];

export const endOf = ({ at, did }: { at: number; did: Did }): number => {
  if (typeof did === "string") return at;
  if ("Line" in did) return at + lastOf(did.Line)[0];
  if ("Values" in did) return at + lastOf(did.Values)[0];
  return "Held" in did ? at + did.Held.length : at;
};

/** The times at which an action turns its cue stack or Blackout on or off, when it is `on` before: a line turns it on where it leaves 0, and off at 0. */
function turnsOf(action: Shown, on: boolean): { at: number; on: boolean }[] {
  const { at, did } = action;
  // a value takes the place of the value before it
  if (typeof did === "object" && ("Apply" in did || "Values" in did)) return [{ at, on: true }];
  if (did === "Release") return [{ at, on: false }];
  const line = lineOf(action);
  if (line) {
    const turns: { at: number; on: boolean }[] = [];
    line.forEach(([ms, level], i) => {
      const now = turns.at(-1)?.on ?? on;
      if (level > 0 !== now) turns.push({ at: at + (level > 0 && i > 0 ? line[i - 1][0] : ms), on: level > 0 });
    });
    return turns;
  }
  if (typeof did === "string") return [];
  // a start takes the place of the start before it
  if ("On" in did) return [{ at, on: true }];
  if ("Held" in did) return [{ at, on: true }, { at: at + did.Held.length, on: false }];
  return "Off" in did ? [{ at, on: false }] : [];
}

/** The times `kept` in which a cue stack, a value or Blackout is on, with the actions `actions` over them. `stops` are the times at which another action stops it. */
function runsOf(kept: Run[], actions: Shown[], stops: number[]): Run[] {
  const runs = kept.map((run) => ({ ...run }));
  const at = (ms: number) => runs.find(({ start, end }) => start <= ms && ms < (end ?? Infinity));
  const stop = (ms: number) => {
    const run = at(ms);
    if (run) run.end = ms;
  };
  const changes = [...stops.map((ms) => ({ at: ms, action: undefined })), ...actions.map((action) => ({ at: action.at, action }))];
  for (const { at: ms, action } of changes.sort((a, b) => a.at - b.at)) {
    if (!action) stop(ms);
    else
      for (const turn of turnsOf(action, at(ms) !== undefined)) {
        stop(turn.at);
        if (turn.on) runs.push({ start: turn.at, fresh: action.fresh });
      }
  }
  return runs.sort((a, b) => a.start - b.start);
}

/** The level that the fader of `actions` has after each line, up to the next line. The one of a cue stack ends with its time `runs`, and the last one of a master stays. */
function holdsOf(actions: Shown[], runs: Run[] | undefined): Hold[] {
  const lines = actions.filter(lineOf);
  return lines.flatMap((action, i) => {
    const start = endOf(action);
    const [, level] = lastOf(lineOf(action)!);
    const next = lines.at(i + 1)?.at;
    if (!runs) return [{ start, end: next, level, fresh: action.fresh }];
    const run = runs.find((each) => each.start <= start && start < (each.end ?? Infinity));
    return run ? [{ start, end: next ?? run.end, level, fresh: action.fresh }] : [];
  });
}

/** Whether `action` can start a cue stack: a line does it when its level leaves 0. */
const starts = (action: Shown): boolean => {
  const { did } = action;
  return typeof did === "object" && ("On" in did || "Held" in did || turnsOf(action, false).length > 0);
};

/** Whether the action `other` stops what `thing` has on. Release all stops each of them, and a start stops the other cue stacks of its solo group: `groupOf` gives the group of a cue stack. */
function stops(other: Shown, thing: Thing, groupOf: (stack: number | undefined) => string | undefined): boolean {
  if (!isStack(thing)) return endsHold(other, thing);
  const group = groupOf(stackOf(thing));
  return other.thing === "All" || (group !== undefined && starts(other) && groupOf(stackOf(other.thing)) === group && !same(other.thing, thing));
}

/** A row for each thing of `actions`, in the order in which the operator triggered them first: so a drag of an action moves no row. Release all is the last row. `times` are the times in which the take has each of its things on, as the engine plays it. The actions of the pass that runs go over them. */
export function lanesOf(actions: Shown[], times: Times, groupOf: (stack: number | undefined) => string | undefined): Lane[] {
  const lanes: Lane[] = [];
  for (const action of actions) {
    const lane = lanes.find(({ thing }) => same(thing, action.thing));
    if (lane) lane.actions.push(action);
    else lanes.push({ thing: action.thing, actions: [action], runs: [], holds: [] });
  }
  const pass = actions.filter(({ fresh }) => fresh);
  for (const lane of lanes) {
    if (lane.thing === "All") continue;
    const place = lane.actions.find(({ fresh }) => !fresh)?.order;
    const kept = times.filter(({ thing }) => thing === place).map(({ start, end }) => ({ start, end: end ?? undefined, fresh: false }));
    const hasRuns = isStack(lane.thing) || heldBy(lane.thing) !== undefined;
    if (hasRuns) lane.runs = runsOf(kept, lane.actions.filter(({ fresh }) => fresh), pass.filter((other) => stops(other, lane.thing, groupOf)).map(({ at }) => at));
    else if (lane.thing === "Blackout") lane.runs = runsOf([], lane.actions, []);
    lane.holds = holdsOf(lane.actions, hasRuns ? lane.runs : undefined);
  }
  const orderOf = ({ thing, actions }: Lane) => (thing === "All" ? Infinity : Math.min(...actions.map(({ order }) => order)));
  return lanes.sort((a, b) => (orderOf(a) < orderOf(b) ? -1 : 1));
}

export const percentText = (level: number): string => `${Math.round((level * 100) / 255)}%`;
const isStack = (thing: Thing): boolean => typeof thing === "object" && "Stack" in thing;

/** The number of the cue stack of `thing` in the show. */
export const stackOf = (thing: Thing): number | undefined => (typeof thing === "object" && "Stack" in thing ? thing.Stack.stack : undefined);

/** The names that things have now. */
export interface Names {
  stack: (stack: number) => string;
  /** The fixture of a member of a group, or of a list of lights. */
  fixture: (member: Member) => string;
}

function lightsName(target: Target, { fixture }: Names): string {
  if ("Group" in target) return target.Group.group;
  if (!("Members" in target)) return fixture(target);
  const { members } = target.Members;
  return members.length === 1 ? fixture(members[0]) : `${members.length} fixtures`;
}

const propertyName = (property: NonNullable<Property>): string => (typeof property === "string" ? property : "Gobo" in property ? `Gobo ${property.Gobo}` : `Control ${property.Control}`);

/** The name of `thing` in 2 parts: what it is, and the lights or the group that it is for. A cue stack has the name that it has now, or its last name when it is not in the show. `all` is the name of Release all. */
export function namesOf(thing: Thing, all: string, names: Names): [name: string, of?: string] {
  if (typeof thing === "string") return [thing === "All" ? all : thing];
  if ("GroupMaster" in thing) return ["Group master", thing.GroupMaster];
  if ("Palette" in thing) return [thing.Palette.name, lightsName(thing.Palette.target, names)];
  if ("Programmer" in thing) {
    const { target, property } = thing.Programmer;
    const name = property === undefined ? "Programmer" : propertyName(property);
    return target ? [name, lightsName(target, names)] : [name];
  }
  const { stack, name } = thing.Stack;
  return [stack === undefined ? name : names.stack(stack)];
}

/** The name of `thing` as one text, for example "Red of Heads". */
export const thingName = (thing: Thing, all: string, names: Names): string => namesOf(thing, all, names).join(" of ");

/** The line of a fader or of a level of the programmer. `action`: its place in the take. Its points have their time in ms after `at`. `isFader`: the points can change. */
export interface Fader {
  action: number;
  at: number;
  points: Line;
  isFader: boolean;
}

/** The lines of the actions of `take` at `places`. */
export const fadersOf = (take: Take, places: readonly number[]): Fader[] =>
  places.flatMap((action) => {
    const now = take.actions[action];
    const points = now && lineOf(now);
    return points ? [{ action, at: now.at, points, isFader: typeof now.did === "object" && "Line" in now.did }] : [];
  });

/** The song times and the levels of `faders` as 1 line up to `end`: a level stays up to the next move. */
export function levelsOf(faders: readonly Fader[], end: number): Point[] {
  const all: Point[] = [];
  for (const { at, points } of faders) {
    const last = all.at(-1);
    if (last) all.push([at, last[1]]);
    all.push(...points.map(([ms, level]): Point => [at + ms, level]));
  }
  const last = all.at(-1);
  return last && last[0] < end ? [...all, [end, last[1]]] : all;
}

/** The level of `faders` in %: the first one, and the last one when it is another. Empty with no fader. */
export function levelText(faders: readonly Fader[]): string {
  const all = levelsOf(faders, 0).map(([, level]) => percentText(level));
  return all.length === 0 || all[0] === all.at(-1) ? all[0] ?? "" : `${all[0]} → ${all.at(-1)}`;
}

// The edits of a take

/** `take` after `edit`, as the engine makes it, and the place that each of its actions had before. */
export function edited(take: Take, edit: TakeEdit): { take: Take; was: number[] } {
  type Action = Take["actions"][number];
  const all = take.actions.map((action, place) => ({ action, place }));
  const line = (of: number, change: (line: Line) => Line) => changed(of, (action) => ({ ...action, did: { Line: change(lineOf(action) ?? []) } }));
  const changed = (of: number, change: (action: Action) => Action) => all.map((each) => (each.place === of ? { ...each, action: change(each.action) } : each));
  const next = () => {
    if ("Move" in edit) {
      const { actions, by } = edit.Move;
      return all.map((each) => (hasPlace(actions, each.place) ? { ...each, action: { ...each.action, at: each.action.at + by } } : each)).sort((a, b) => a.action.at - b.action.at);
    }
    if ("Delete" in edit) return all.filter(({ place }) => !hasPlace(edit.Delete.actions, place));
    if ("Length" in edit) return changed(edit.Length.action, (action) => (typeof action.did === "object" && "Held" in action.did ? { ...action, did: { Held: { ...action.did.Held, length: edit.Length.length } } } : action));
    if ("MovePoints" in edit) {
      const { action, first, last, by, up } = edit.MovePoints;
      return line(action, (points) => points.map(([ms, level], at): Point => (first <= at && at <= last ? [at === 0 ? 0 : ms + by, Math.max(0, Math.min(255, level + up))] : [ms, level])));
    }
    if ("AddPoint" in edit) return line(edit.AddPoint.action, (points) => withNewPoint(points, edit.AddPoint.ms));
    if ("RemovePoints" in edit) return line(edit.RemovePoints.action, (points) => points.filter((_, at) => at < edit.RemovePoints.first || edit.RemovePoints.last < at));
    return all;
  };
  const actions = next();
  return { take: { ...take, actions: actions.map(({ action }) => action) }, was: actions.map(({ place }) => place) };
}

const hasPlace = (runs: [number, number][], place: number): boolean => runs.some(([first, last]) => first <= place && place <= last);

/** `places` as runs, each from its first to its last place. */
export function runsOfPlaces(places: number[]): [number, number][] {
  const runs: [number, number][] = [];
  for (const place of [...places].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && place === last[1] + 1) last[1] = place;
    else if (last?.[1] !== place) runs.push([place, place]);
  }
  return runs;
}

/** The level of `line` at `ms`, as the engine rounds it. */
function levelAt(line: Line, ms: number): number {
  const next = line.findIndex(([at]) => at > ms);
  if (next < 0) return lastOf(line)[1];
  const [[from, start], [to, end]] = [line[Math.max(0, next - 1)], line[next]];
  return Math.floor(start + ((end - start) * (ms - from)) / (to - from) + 0.5);
}

const withNewPoint = (line: Line, ms: number): Line => [...line, [ms, levelAt(line, ms)] as Point].sort(([a], [b]) => a - b);

/** The edit that moves the actions at `places` by `by` ms, or as far as they can go in a song of `length` ms. `undefined` when they stay. */
export function moveEdit(take: Take, places: number[], by: number, length: number): TakeEdit | undefined {
  const times = places.map((place) => take.actions[place].at);
  const way = Math.max(-Math.min(...times), Math.min(Math.max(0, length - Math.max(...times)), Math.round(by)));
  return way === 0 ? undefined : { Move: { actions: runsOfPlaces(places), by: way } };
}

/** The shortest held press that a drag makes, in ms. */
const SHORTEST = 10;

/** The edit that makes the held press at `place` longer by `by` ms. */
export function lengthEdit(take: Take, place: number, by: number): TakeEdit | undefined {
  const { did } = take.actions[place];
  if (typeof did === "string" || !("Held" in did)) return undefined;
  return { Length: { action: place, length: Math.max(SHORTEST, Math.round(did.Held.length + by)) } };
}

/** The edit that ends what the actions at `places` have on `by` ms later than at the song time `end`: a held press gets another length, and an Off another time. With no Off, the thing gets one. */
export function endEdit(take: Take, places: readonly number[], end: number, by: number, length: number): TakeEdit | undefined {
  const [first, last] = [places[0]!, places.at(-1)!];
  const held = lengthEdit(take, last, by);
  if (held) return held;
  if (last !== first && endOf(take.actions[last]) === end) return moveEdit(take, [last], by, length);
  const { did, at } = take.actions[first];
  return typeof did === "object" && "On" in did ? { Off: { action: first, at: Math.max(at + SHORTEST, Math.round(end + by)) } } : undefined;
}

/** The edit that starts what the action at `place` turns on by `by` ms later. The release of a held press stays. */
export function startEdit(take: Take, place: number, by: number, length: number): TakeEdit | undefined {
  const { did, at } = take.actions[place];
  if (typeof did === "string" || !("Held" in did)) return moveEdit(take, [place], by, length);
  return { Start: { action: place, at: Math.max(0, Math.min(at + did.Held.length - SHORTEST, Math.round(at + by))) } };
}

/** The points of a fader that 1 handle moves: the place of its action in the take, and the places of the first and the last one in the line. */
export interface PointPlace {
  action: number;
  first: number;
  last: number;
}

/** The edit that moves the points at `place` by `by` ms and by `up` of 255. They stay between the points beside them, and the first one of the line keeps its time. */
export function pointEdit(take: Take, { action, first, last }: PointPlace, by: number, up: number): TakeEdit | undefined {
  const line = lineOf(take.actions[action]);
  if (!line?.[first] || !line[last]) return undefined;
  const [least, most] = [(line[first - 1]?.[0] ?? 0) + 1 - line[first][0], (line[last + 1]?.[0] ?? Infinity) - 1 - line[last][0]];
  const way = first === 0 ? 0 : Math.max(least, Math.min(most, Math.round(by)));
  return { MovePoints: { action, first, last, by: way, up: Math.round(up) } };
}

/** The edit that gives the line at `place` a point at the song time `at`, and the place of this point. `undefined` beside the line and on a point. */
export function newPoint(take: Take, place: number, at: number): { edit: TakeEdit; point: number } | undefined {
  const { did, at: start } = take.actions[place];
  if (typeof did === "string" || !("Line" in did)) return undefined;
  const ms = Math.round(at - start);
  const point = did.Line.findIndex(([each]) => each >= ms);
  return point > 0 && did.Line[point][0] !== ms ? { edit: { AddPoint: { action: place, ms } }, point } : undefined;
}
