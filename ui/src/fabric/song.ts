// The hand of the operator in the layout Song: the part of the song that shows, what is selected, and each action on it. What the engine knows is in `today-song.ts`.
import { batch, createEffect, createMemo, createSignal, on, onCleanup, untrack } from "solid-js";
import type { Engine } from "../engine";
import { LIMITS } from "../engine-api";
import type { Fact } from "../kit/index";
import { rangeFault } from "../kit/number";
import { cueMoved } from "../song-cues";
import { barsOfGrid, BEATS_IN_BAR, exactTime, shownBars, songLength, startBeat } from "../song-time";
import { edited, endEdit, fadersOf, moveEdit, newPoint, pointEdit, runsOfPlaces, startEdit, type PointPlace, type TakeEdit } from "../take";
import { barAt, followed, lineOf, scrolled, sizeOf, snapOf, spanAt, zoomed, type Span } from "../time-scale";
import { createCarried, type Dropped } from "../widgets/carried";
import { createDrag, listen } from "./drag";
import type { Fabric } from "./store";
import { createShow } from "./today-show";
import { createSongs, WHOLE, type Label, type PhaseRow, type PhaseStack, type Piece, type SongRow } from "./today-song";
import { counted } from "../counted.ts";

/** The 1 function that opens the selector of macOS for songs. The app gives it to its page. The answer has the paths, or it is null after Cancel. */
type Selector = (folder: boolean, title: string) => Promise<readonly string[] | null>;
export const selectorNow = () => (window as Window & { __BOSSYLIGHTS_PICK_SONGS__?: Selector }).__BOSSYLIGHTS_PICK_SONGS__;
export const NO_SELECTOR = "Files: only in the app, on the engine computer";
const NO_SONG = "Select a song";
const NO_STACK = "Right-click a button";
const NO_GRID = "Beat grid: none";
/** Who says something about a song, in words. */
const SOURCES = { VirtualDj: "VirtualDJ", Musicky: "Musicky", Analysis: "Analysis of Musicky", Bossylights: "Corrected here" } as const;
const VDJ = "Playhead: VirtualDJ";
/** So long after his last change the selected cue or phase is no longer an edit, in ms: a cue stays selected after he added it. */
const EDIT_MS = 10_000;
/** How often the window looks if he finished an edit, in ms. */
const LOOK_MS = 250;
export const NO_PHASES = "Phases: none · Select a name in Phase";
/** Why Record live stores nothing now, in words. */
const NOT_STORED = {
  NoSong: "Waiting: select a song", Holds: "Waiting: press Play", NoDeck: "Waiting: no deck plays",
  Unread: "Not recorded · Song file: not readable", NotMp3: "Not recorded · Song file: not MP3",
} as const;

/** What he selected: cues and recorded things by their ids, with the points of 1 handle of a fader, a phase by its place in the song, or a row of Phases. */
type Selected = { pieces: readonly string[]; point?: PointPlace } | { phase: number } | { row: PhaseRow } | undefined;
/** What a drag moves: the full piece, or one of its ends. */
export type Part = "all" | "start" | "end";
export type Time = { start: number; end: number };
/** Where a moved time goes: to a line of the bars or of the beats, or to exactly the ms of the move. */
export type Snaps = "bar" | "beat" | "ms";
/** The cue stack that he drags, and where it goes: a row of Phases, or a time of the song. */
interface Held {
  name: string;
  stack: number | undefined;
  row: PhaseRow | undefined;
  at: number | undefined;
}

/** A number of bars in words. */
const barWords = (bars: number) => counted(shownBars(bars), "bar");

export function createSongDesk(engine: Engine, desk: Fabric) {
  const songs = createSongs(engine);
  const { open, grid, phases, playhead, length, pieces } = songs;
  /** When he last selected or changed something in a song. */
  let worked = Number.NEGATIVE_INFINITY;
  /** Says why the engine refused a request. True when it did not. */
  const tell = async (request: Promise<string | undefined>): Promise<boolean> => { const why = await request; desk.say(why); return why === undefined; };
  /** The same for a request that changes a song. */
  const ask = (request: Promise<string | undefined>) => { worked = performance.now(); return tell(request); };
  const bars = createMemo(() => { const now = grid(); return now && barsOfGrid(now); });
  /** The source of the beat grid in use, and the facts of each grid and of the phases as names with values. */
  const gridFrom = () => { const now = songs.grids()[0]; return now ? SOURCES[now.from] : "No beat grid"; };
  const gridFacts = createMemo(() => {
    const all = songs.grids().map(({ from, grid }): Fact[] => [["Beat grid", SOURCES[from]], ["BPM", (60_000 / grid.period_ms).toFixed(2)], ["Bar 1", exactTime(grid.bar_1_ms, 3)]]);
    return all.length > 0 ? all : [[["Beat grid", "None"] as const]];
  });
  const phaseFacts = createMemo((): Fact[][] => { const from = songs.phasesFrom(); return from.length > 0 ? [[["Phases", from.map((each) => SOURCES[each]).join(", ")]]] : []; });
  /** Where a phase can start: on a bar. In a song with no beat grid `bar` of a phase is its time in ms. */
  const starts = () => bars() ?? { first: 0, every: 1 };
  /** Why the open song takes no phases. */
  const noPhases = () => (!open() ? NO_SONG : open()!.isRecording ? "Recording: no phases" : songs.reads() ? "Song data: loading" : undefined);
  const beats = createMemo(() => { const now = grid(); return now && { first: now.bar_1_ms, every: now.period_ms }; });

  // The part of the song that shows.
  const whole = (): Span => spanAt(0, length(), length());
  const [span, setSpan] = createSignal<Span>(whole());
  const [selected, putSelected] = createSignal<Selected>();
  const setSelected = (next: Selected | ((was: Selected) => Selected)) => { worked = performance.now(); putSelected(next); };
  const [isForAll, setForAll] = createSignal(false);
  /** Whether the Song list has the song that he recorded last at the top. */
  const [isLastFirst, setLastFirst] = createSignal(false);
  let before: Span | undefined;
  const hash = createMemo(() => open()?.hash);

  // From the moment that PERFORM goes on, the open song changes with the master song. When he then opens another song, it stays open until he opens the master song, or turns PERFORM off and on.
  const master = createMemo(() => { const now = songs.perform() ? songs.plays() : undefined; return now?.deck === undefined ? undefined : now.song; });
  /** The song that the window asked for last, because it became the master. */
  let asked: string | undefined;
  /** Whether PERFORM is on. Undefined before the first picture of the engine, so a window that opens later does not take it as a press. */
  const performs = createMemo(() => (engine.picture() ? songs.perform() : undefined));
  const following = createMemo<{ open: string | undefined; performs: boolean | undefined; on: boolean }>((was) => {
    const [now, lead, perform] = [hash(), master()?.hash, performs()];
    const isSame = now === was.open || now === asked;
    return { open: now, performs: perform, on: perform === true && (was.performs === false || (now !== undefined && now === lead) || (was.on && isSame)) };
  }, { open: undefined, performs: undefined, on: false });
  createEffect(on(hash, () => { asked = undefined; }));
  // What he selected before PERFORM went on is no longer an edit.
  createEffect(on(performs, () => { worked = Number.NEGATIVE_INFINITY; }));
  /** The open song is the master song, and the next master song opens too. */
  const isFollowing = createMemo(() => following().on && hash() !== undefined && hash() === master()?.hash);
  /** The place of the master song that is not open yet. */
  const due = createMemo(() => { const now = master(); return now && following().on && now.hash !== hash() ? now.place : undefined; });
  let isDown = false;
  listen("pointerdown", () => { isDown = true; });
  for (const type of ["pointerup", "pointercancel"] as const) listen(type, () => { isDown = false; });
  /** He drags something, types in a field, or works on the selected cue or phase. */
  const isBusy = () => isDown || (selected() !== undefined && performance.now() - worked < EDIT_MS) || document.activeElement?.matches('input:not([type]), input[type="text"], textarea') === true;
  createEffect(on(due, (place) => {
    if (place === undefined) return;
    const look = () => {
      if (isBusy()) return;
      clearInterval(timer);
      asked = master()?.hash;
      void songs.show(place).then((why) => { if (why !== undefined) desk.say(why); });
    };
    const timer = setInterval(look, LOOK_MS);
    onCleanup(() => clearInterval(timer));
    look();
  }));
  createEffect(on(hash, () => batch(() => { before = undefined; setSpan(untrack(whole)); setSelected(undefined); }), { defer: true }));
  const isWhole = () => sizeOf(span()) >= length();
  createEffect(on(length, (_now, was) => { if (was !== undefined && sizeOf(untrack(span)) >= was) setSpan(untrack(whole)); }));
  createEffect(on(playhead, (now, was) => { if (was !== undefined) setSpan((shown) => followed(shown, was, now, untrack(length))); }));
  const zoom = (factor: number, at = playhead()) => setSpan((now) => zoomed(now, at < now.from || at > now.to ? (now.from + now.to) / 2 : at, factor, length()));
  const slide = (by: number) => setSpan((now) => scrolled(now, by, length()));
  /** Moves the part that shows to `ms`, and not the song. */
  const reveal = (ms: number) => setSpan((now) => (ms >= now.from && ms < now.to ? now : spanAt(ms, sizeOf(now), length())));
  const toggleWhole = () => {
    if (!isWhole()) { before = span(); return setSpan(whole()); }
    const here = phaseNow();
    const more = 2 * (bars()?.every ?? 2000);
    return setSpan(before ?? (here ? spanAt(here.start - more, here.end - here.start + 2 * more, length()) : whole()));
  };

  // What he selected.
  const phaseNow = createMemo(() => phases().find(({ start, end }) => start <= playhead() && playhead() < end));
  const picked = createMemo(() => { const now = selected(); return now && "pieces" in now ? pieces().filter(({ id }) => now.pieces.includes(id)) : []; });
  const pickedPhase = createMemo(() => { const now = selected(); return now && "phase" in now ? phases()[now.phase] : undefined; });
  const pickedRow = createMemo(() => { const now = selected(); return now && "row" in now ? now.row : undefined; });
  /** The edit of the point that he drags. The Timeline shows it before the engine has it. */
  const [pulled, setPulled] = createSignal<TakeEdit>();
  const takeShown = createMemo(() => { const [take, edit] = [songs.take(), pulled()]; return take && edit ? edited(take, edit).take : take; });
  /** The lines of the faders in a recorded piece. */
  const fadersIn = ({ parts }: Piece) => { const take = takeShown(); return take ? fadersOf(take, parts) : []; };
  /** The selected point, with its song time and its level of 255. */
  const pickedPoint = createMemo(() => {
    const now = selected();
    const place = now && "pieces" in now ? now.point : undefined;
    const fader = place && picked().flatMap(fadersIn).find(({ action }) => action === place.action);
    const point = fader?.points[place!.first];
    return point && { ...place!, at: fader!.at + point[0], level: point[1] };
  });
  /** The next change of the number of cues comes from this window, which then selects the new cue. */
  let adds = false;
  const cueCount = createMemo(() => pieces().filter(({ cue }) => cue !== undefined).length);
  createEffect(on([hash, cueCount], ([song, now], was) => {
    if (!was || was[0] !== song || was[1] === now) return;
    // The engine counts the cues again, so the old ids are for other cues.
    setSelected((old) => (old && "pieces" in old ? undefined : old));
    if (adds && now > was[1]) setSelected({ pieces: [`cue ${Math.max(...untrack(pieces).map(({ cue }) => cue ?? -1))}`] });
    adds = false;
  }));
  /** The bar where Split makes a new phase. */
  let splitAt: number | undefined;
  // With more or fewer phases, the place of the selected one is that of another one. After Split the new one is selected.
  createEffect(on([hash, () => phases().length], ([song, now], was) => {
    if (!was || was[0] !== song || was[1] === now) return;
    const at = untrack(phases).findIndex(({ bar }) => bar === splitAt);
    setSelected((old) => (at >= 0 ? { phase: at } : old && "phase" in old ? undefined : old));
    splitAt = undefined;
  }));
  const adding = async (request: Promise<string | undefined>) => {
    adds = true;
    const done = await ask(request);
    if (!done) adds = false;
    // The new cue is selected, so the arrows and ⌫ work on it, also when he took its cue stack from the page.
    else { desk.goTo("timeline"); (document.activeElement as HTMLElement | null)?.blur(); }
    return done;
  };
  /** A press on a piece. Shift selects up to it, and Command 1 more. */
  const pick = (id: string, { shiftKey, metaKey }: Pick<MouseEvent, "shiftKey" | "metaKey">) => {
    const was = picked().map((each) => each.id);
    const all = pieces().map((each) => each.id);
    const [from, to] = [all.indexOf(was[0] ?? id), all.indexOf(id)];
    setSelected({ pieces: shiftKey ? all.slice(Math.min(from, to), Math.max(from, to) + 1) : metaKey ? (was.includes(id) ? was.filter((each) => each !== id) : [...was, id]) : [id] });
  };

  // The words for a time.
  const barText = (ms: number) => { const now = grid(); return (now ? startBeat(now, ms)?.replace(/\.1$/, "") : undefined) ?? songLength(ms); };
  const lengthText = (ms: number) => { const now = bars(); return now ? barWords(ms / now.every) : `${(ms / 1000).toFixed(1)} s`; };
  const placeText = (ms: number) => { const phase = phases().find(({ start }) => Math.abs(start - ms) < 2); return phase ? `Start of ${phase.name}` : `${bars() ? "Bar " : ""}${barText(ms)}`; };
  /** The time of a text: "41", "41.3" or "1:16". A comma is as a point. */
  const readPlace = (text: string): number | undefined => {
    const typed = text.trim().replace(",", ".");
    const clock = /^(\d+):([0-5]?\d(?:\.\d+)?)$/.exec(typed);
    const place = /^(\d+)(?:\.([1-4]))?$/.exec(typed);
    const now = bars();
    const ms = clock ? (Number(clock[1]) * 60 + Number(clock[2])) * 1000 : place && now ? now.first + (Number(place[1]) - 1 + (Number(place[2] ?? 1) - 1) / BEATS_IN_BAR) * now.every : undefined;
    return ms !== undefined && ms > -1 && ms < length() ? Math.max(0, Math.round(ms)) : undefined;
  };
  /** Why a text is no time of the song, with its first and its last place. */
  const placeFault = (text: string) => {
    if (readPlace(text) !== undefined) return undefined;
    const clock = `Time: 0:00 to ${songLength(length())}`;
    return bars() ? `Bar: 1 to ${barText(length() - 1)} · ${clock}` : clock;
  };
  /** Why a text is no length for this cue, in bars, or in s when the song has no bars. */
  const lengthFault = (text: string, { start }: Piece) => rangeFault(text, { least: 1 / BEATS_IN_BAR, most: Math.floor((LIMITS.song_time[1] - start) / (bars()?.every ?? 1000)) });

  // Changes of the pieces.
  /** How far the `part` of `piece` goes for a move by `by` ms: to a line of `snaps`, or with `ms` by exactly `by`. The other selected pieces go the same way, and none of them after the end of the song. */
  const wayOf = (piece: Piece, part: Part, by: number, snaps: Snaps) => {
    const to = cueMoved(piece, part, by, snapOf(snaps === "ms" ? undefined : snaps === "beat" ? beats() : bars(), false), length());
    if (part === "end") return to.end - piece.end;
    return part === "start" ? to.start - piece.start : Math.min(to.start - piece.start, length() - 10 - Math.max(...picked().map(({ start }) => start)));
  };
  /** Moves the selected pieces, with the same distance for each, or 1 end of `piece`. It is 1 step of Undo. */
  const shift = async (part: Part, by: number, snaps: Snaps, piece = picked()[0]) => {
    const way = piece ? wayOf(piece, part, by, snaps) : 0;
    if (!piece || way === 0) return;
    const step = songs.newStep();
    const all = part === "all" ? picked() : [piece];
    const cues = all.flatMap(({ cue, start, end }) => (cue === undefined ? [] : [{ cue, start: part === "end" ? start : start + way, end: part === "start" ? end : end + way }]));
    if (cues.length > 0 && !(await ask(songs.placeCues(cues, step)))) return;
    const [take, places] = [songs.take(), all.flatMap(({ cue, parts }) => (cue === undefined ? parts : []))];
    if (!take || places.length === 0) return;
    const edit = part === "all" ? moveEdit(take, places, way, length()) : part === "start" ? startEdit(take, places[0]!, way, length()) : endEdit(take, places, piece.end, way, length());
    if (edit) await ask(songs.editTake(edit, step));
  };
  /** The selected pieces get this time. */
  const setStart = (ms: number, piece: Piece) => void shift("all", ms - piece.start, "beat", piece);
  const setLength = (inBars: number, piece: Piece) => void shift("end", piece.start + inBars * (bars()?.every ?? 1000) - piece.end, "beat", piece);
  /** The edit that moves the selected point by `by` ms and by `up` of 255. It stays between the points beside it. */
  const pointTo = (by: number, up: number) => { const [take, now] = [songs.take(), pickedPoint()]; return take && now && pointEdit(take, now, by, up); };
  const pullPoint = (by: number, up: number) => setPulled(pointTo(by, up));
  const dropPoint = async () => { const edit = pulled(); if (edit) await ask(songs.editTake(edit)); setPulled(undefined); };
  const setLevel = (percent: number) => { const edit = pointTo(0, (percent * 255) / 100 - (pickedPoint()?.level ?? 0)); if (edit) void ask(songs.editTake(edit)); };
  /** Adds a point to the line of a fader at the song time `at`. False when no line is there. */
  const addPoint = async (piece: Piece, at: number) => {
    const take = songs.take();
    for (const { action } of fadersIn(piece)) {
      const now = take && newPoint(take, action, at);
      if (!now) continue;
      if (await ask(songs.editTake(now.edit))) setSelected({ pieces: [piece.id], point: { action, first: now.point, last: now.point } });
      return true;
    }
    return false;
  };
  /** The selected cues get this Fade in, in s. */
  const setFade = (seconds: number) => void ask(songs.fadeCues(picked().flatMap(({ cue }) => cue ?? []), seconds));
  const fill = async (all: boolean) => {
    if (!(await ask(songs.fillPhases(all)))) return;
    setForAll(all);
    desk.say(`Phases filled: ${all ? "all songs" : "this song"}`);
  };
  const remove = async () => {
    const point = pickedPoint();
    if (point) { if (await ask(songs.editTake({ RemovePoints: { action: point.action, first: point.first, last: point.last } }))) setSelected({ pieces: picked().map(({ id }) => id) }); return; }
    const phase = pickedPhase();
    if (phase) { if (await ask(songs.removePhase(phase.bar))) setSelected(undefined); return; }
    const all = picked();
    const cues = all.flatMap(({ cue }) => cue ?? []);
    const actions = all.flatMap(({ parts }) => parts);
    if (cues.length > 0 && !(await ask(songs.removeCues(cues)))) return;
    if (actions.length > 0 && !(await ask(songs.editTake({ Delete: { actions: runsOfPlaces(actions) } })))) return;
    setSelected(undefined);
  };

  /** The cue stack that he selected or played last on the page. */
  const stackNow = () => desk.part(createShow).stack();
  /** Adds a cue for each cue stack at the bar nearest to the Playhead, or at `at`. */
  const addCues = (ids: readonly number[], at?: number) => adding(songs.addCues(ids, at));
  /** Where the block of a cue stack shows while he drags it to `at`: to the end of the phase, with no phase 4 bars, and for a flash at most 2 bars. The engine gives the new cue its length. */
  const timeFor = (at: number, stack: number | undefined): Time => {
    const phase = phases().find(({ start, end }) => start <= at + 2 && at + 2 < end);
    const bar = bars()?.every ?? 2000;
    const end = phase?.end ?? Math.min(length(), at + 4 * bar);
    return { start: Math.round(at), end: Math.round(stack !== undefined && songs.flashes(stack) ? Math.min(end, at + 2 * bar) : end) };
  };
  const addToRow = (row: PhaseRow, ids: readonly number[]) => ask(songs.putOnPhase(row, isForAll(), ids));

  // The cue stack that he drags to a phase or into the song, from the Library or from another phase.
  const [held, setHeld] = createSignal<Held>();
  const { carried, carry, drop, land, takers } = desk.part(createCarried);
  /** Where the drag is. A place where a cue stack can go has `data-drop-row` with the row of Phases, or `data-drop-time`: then `timeAt` gives the time. */
  const over = ({ clientX: x, clientY: y }: PointerEvent) => {
    const under = document.elementsFromPoint(x, y).map((each) => each.closest<HTMLElement>("[data-drop-row], [data-drop-time]")).find((each) => each);
    const row = under?.dataset.dropRow as PhaseRow | undefined;
    const at = row === undefined && under ? timeAt?.(x) : undefined;
    setHeld(row === undefined && at === undefined ? undefined : { name: carried()?.name ?? "", stack: carried()?.stack, row, at: at === undefined ? undefined : startNear(at) });
  };
  const end = () => {
    const now = held();
    setHeld(undefined);
    return now && ((what: Dropped) => { if ("stack" in what) dropAt(now, what.stack); });
  };
  const dropAt = (now: NonNullable<ReturnType<typeof held>>, stack: number) => { void (now.row !== undefined ? addToRow(now.row, [stack]) : addCues([stack], now.at)); };
  /** Whether his last press on a place was on the Timeline, and not on a phase or on the page. */
  let isAtTime = false;
  listen("pointerdown", ({ target }) => { const at = (target as Element).closest<HTMLElement>("[data-drop-time], [data-drop-row], [data-cell]"); if (at) isAtTime = at.dataset.dropTime !== undefined; });
  /** A double press, Enter or a press in the Library: to the phase that he selected. A double press or Enter goes to the Playhead with no page, or after a press on the Timeline. A free cell of the page comes first. */
  const place = (orNext: boolean, isAdd: boolean) => {
    if (desk.part(createShow).free()) return undefined;
    const row = pickedRow();
    if (row === undefined && !((orNext || (isAdd && isAtTime)) && open())) return undefined;
    return (what: Dropped) => { if ("stack" in what) void (row === undefined ? addCues([what.stack]) : addToRow(row, [what.stack])); };
  };
  const taker = { places: ["a phase", "the Timeline"], over, end, place, isOpen: () => document.querySelector("[data-drop-row], [data-drop-time]") !== null };
  takers.add(taker);
  onCleanup(() => takers.delete(taker));
  const drag = createDrag((handle) => handle);
  /** A drag of a cue stack of a phase starts here. */
  const hold = (event: PointerEvent, stack: number, press: () => void) => {
    drag.start(event, {
      onPress: press,
      onMove: (now) => carry(now, { name: desk.part(createShow).stackOf(stack)?.name ?? "", stack }),
      onDrop: () => drop()?.({ stack }),
      onCancel: () => { land(); },
    });
  };
  /** The time at a place of the window. The Timeline that shows gives it. */
  let timeAt: ((x: number) => number) | undefined;
  /** The start of the bar nearest to a time. */
  const startNear = (ms: number) => { const now = bars(); return now ? Math.max(0, now.first + barAt(now, ms) * now.every) : ms; };

  // The Playhead.
  const jump = (ms: number) => ask(songs.jump(Math.max(0, Math.min(length() - 1, ms))));
  const play = async () => {
    if (!songs.runs() && !songs.deckLeads() && playhead() >= length() - 100 && !(await jump(0))) return;
    await ask(songs.runs() ? songs.pause() : songs.play());
  };
  /** Play, also while `runs` still says that the song before plays. */
  const startPlay = () => ask(songs.play());
  const playBefore = async () => {
    const from = pickedPhase()?.start ?? picked()[0]?.start ?? phaseNow()?.start ?? playhead();
    if ((await jump(from - (bars()?.every ?? 2000))) && !songs.runs()) await ask(songs.play());
  };
  /** Moves the selected cues, the start of the selected phase, or the Playhead by bars. With `exact` by beats, but a phase starts only on a bar. */
  const step = (by: 1 | -1, exact = false) => {
    const grid = exact ? beats() : bars();
    if (grid === undefined) return desk.say(NO_GRID);
    const { first, every } = grid;
    if (pickedPoint()) { const edit = pointTo(by * every, 0); return edit && void ask(songs.editTake(edit)); }
    // Before the first line of the grid there is only a part of a bar, so from there a cue goes later to that line.
    const [cue, line] = [picked()[0], first % every];
    if (cue) return void shift("all", by > 0 && cue.start < line ? line - cue.start : by * every, "ms");
    const phase = pickedPhase();
    if (phase) return exact ? undefined : void movePhase(phase.bar, phase.bar + by);
    const at = (playhead() - first) / every;
    return void jump(lineOf(grid, by > 0 ? Math.floor(at + 0.02) + 1 : Math.ceil(at - 0.02) - 1));
  };

  // The phases.
  /** The bar where the start of the phase that starts at `from` can go: each phase beside it keeps 1 bar, or 1 s in a song with no beat grid. */
  const borderAt = (from: number, ms: number) => {
    const at = phases().findIndex(({ bar }) => bar === from);
    const [last, here, least] = [phases()[at - 1], phases()[at], bars() ? 1 : 1000];
    return !last || !here ? from : Math.max(last.bar + least, Math.min(here.endBar - least, barAt(starts(), ms)));
  };
  const movePhase = async (from: number, to: number) => { if (from !== to) await ask(songs.movePhase(from, to)); };
  const nameOfBar = (label: Label) => { const phase = pickedPhase(); void ask(phase ? songs.namePhase(phase.bar, label) : songs.nameNewPhase(label)); };
  const split = async () => {
    const here = phaseNow();
    if (!here) return;
    const bar = barAt(starts(), playhead());
    if (bar <= here.bar || bar >= here.endBar) return desk.say("Playhead: on a phase edge · Move it into the phase");
    splitAt = bar;
    if (await ask(songs.namePhase(bar, here.label))) desk.say(`New phase: ${bars() ? `bar ${bar + 1}` : barText(bar)} · Select its name in Phase`);
    else splitAt = undefined;
  };

  /** What the header of the Timeline says: into which song the desk records, else which take plays, or why nothing does. `song`: a press opens it. `beside`: what `text` says about that song before its title. */
  const says = createMemo((): { text: string; song?: SongRow; beside?: string } => {
    const about = (beside: string | undefined, song: SongRow) => ({ text: beside === undefined ? song.title : `${beside}: ${song.title}`, song, ...(beside !== undefined && { beside }) });
    const [plays, unknown, why] = [songs.plays(), songs.unknown(), songs.notStored()];
    if (songs.isRecording()) return why ? { text: NOT_STORED[why] } : unknown ? { text: `Deck ${unknown.deck}: ${unknown.title}` } : plays ? about(plays.deck === undefined ? undefined : `Deck ${plays.deck}`, plays.song) : { text: "" };
    const unplayed = songs.unplayed();
    if (unplayed) return { text: unplayed };
    const other = songs.deckLeads() ? undefined : songs.other();
    if (other) return about(songs.isPlaying(other) ? "Playing" : "Paused", other);
    if (!songs.perform()) return { text: "" };
    // The title is last: a narrow Timeline cuts the end of the text.
    if (plays && !why && songs.deckLeads()) return about(songs.hasNoCues(plays.song) ? "No cues" : plays.song.take ?? "No recording", plays.song);
    if (!songs.hasDecks()) return { text: "Waiting for VirtualDJ" };
    if (!why && unknown) return { text: unknown.why === "NotInList" ? "Master song: not in the Song list" : "Waiting for the song file" };
    return { text: why ? NOT_STORED[why].replace("Not recorded · ", "") : NOT_STORED.NoDeck };
  });

  /** The songs of the list before he added some. The first new one opens, so he sees it. */
  let had: ReadonlySet<string> | undefined;
  createEffect(on(songs.list, (list) => {
    const added = had && !songs.isRecording() ? list.filter(({ hash }) => !had!.has(hash)) : [];
    if (added.length === 0) return;
    had = undefined;
    desk.say(`Added ${counted(added.length, "song")}`);
    void ask(songs.show(added[0]!.place));
  }));
  const addPaths = (paths: readonly string[]) => { had = new Set(songs.list().map(({ hash }) => hash)); return ask(songs.add(paths)); };
  const select = async (folder: boolean) => {
    const paths = await selectorNow()!(folder, folder ? "Select a folder with songs" : "Select songs");
    if (paths && paths.length > 0) await addPaths(paths);
  };

  /** Where Copy to next phase puts the selected cue: the name of the phase, or why it has no place. The engine copies by the same rule. */
  const copyTo = (): { phase: string } | { why: string } => {
    const [cue] = picked();
    if (cue?.cue === undefined) return { why: "Select a cue" };
    const here = phases().find(({ start, end }) => start <= cue.start + 2 && cue.start + 2 < end);
    if (!here) return { why: "Cue: no phase" };
    const next = phases().find(({ label, start }) => label === here.label && start > here.start);
    if (!next) return { why: `No later ${here.label}` };
    return next.start + cue.start - here.start < next.end ? { phase: next.name } : { why: `${next.name}: too short` };
  };

  return {
    ...songs, says, isFollowing, bars, starts, beats, ask, gridFrom, gridFacts, phaseFacts,
    span, zoom, slide, reveal, isWhole, toggleWhole,
    selected, setSelected, pick, picked, pickedPhase, pickedRow, phaseNow, isForAll, setForAll, isLastFirst, setLastFirst,
    fadersIn, pickedPoint, pullPoint, dropPoint, setLevel, addPoint, isPulling: () => pulled() !== undefined, letPoint: () => setPulled(undefined),
    barText, lengthText, placeText, readPlace, placeFault, lengthFault,
    wayOf, shift, setStart, setLength, setFade, fill, remove, addCues, addToRow, timeFor, stackNow, held, hold,
    setTimeAt: (now: typeof timeAt) => { timeAt = now; },
    jump, play, startPlay, playBefore, step, borderAt, movePhase, nameOfBar, split,
    takeOut: (row: PhaseRow, stack: PhaseStack) => void ask(songs.takeFromPhase(row, isForAll(), stack)),
    reset: (row: PhaseRow) => void ask(songs.resetPhase(row)),
    copyTo,
    copyNext: () => { const [cue] = picked(); if (cue?.cue !== undefined) void adding(songs.copyCue(cue.cue)); },
    // With Record live, the desk adds the song of the master deck to the list. That alone does not open it.
    toggleRecord: () => { had = undefined; void tell(songs.recordLive(!songs.isRecording())); },
    togglePerform: () => void tell(songs.setPerform(!songs.perform())),
    openSong: (place: number) => { had = undefined; if (place !== open()?.place) void ask(songs.show(place)); },
    /** Why the selector of macOS does not open. */
    noSelector: () => (selectorNow() ? undefined : NO_SELECTOR),
    select: (folder: boolean) => { select(folder).catch((error: unknown) => { console.error(error); desk.say("File selector: did not open"); }); },
    addPaths: (paths: readonly string[]) => void addPaths(paths),
    /** What the actions work on. */
    what: () => (pickedPoint() ? `Point of ${picked()[0]?.name}` : picked().length > 1 ? `${picked().length} cues` : picked()[0]?.name ?? pickedPhase()?.name ?? pickedRow() ?? open()?.title ?? "Song"),
    /** Why the Playhead does not move, and why an action on bars, a cue, a stack or a phase does nothing. */
    off: {
      /** With VirtualDJ, the desk records into the song of the master deck, and no song must be open. */
      record: () => (open() || songs.isRecording() || songs.perform() || songs.hasDecks() ? undefined : NO_SONG),
      /** While a deck plays another song, the engine says why Play does nothing. */
      play: () => (!open() ? NO_SONG : songs.deckLeads() && songs.runs() ? VDJ : undefined),
      move: () => (open() ? (songs.deckLeads() ? VDJ : undefined) : NO_SONG),
      bar: () => (!open() ? NO_SONG : !bars() ? NO_GRID : pickedPhase() === phases()[0] && pickedPhase() ? "First phase: starts with the song" : picked().length === 0 && !pickedPhase() && songs.deckLeads() ? VDJ : undefined),
      add: () => (pickedRow() || open() ? (stackNow() ? undefined : NO_STACK) : NO_SONG),
      copy: () => { const to = copyTo(); return "why" in to ? to.why : undefined; },
      phases: noPhases,
      split: () => noPhases() ?? (phaseNow() ? undefined : phases().length === 0 ? NO_PHASES : "Playhead: no phase"),
      remove: () => { const all = picked(); if (pickedPoint()?.first === 0) return "First point: fixed · Remove all: click the block, press ⌫"; return all.length > 0 ? (all.some(({ live }) => live) ? "Record live: on" : undefined) : pickedPhase() ? undefined : "Select a cue or a phase"; },
      /** A label goes to the selected phase. In a song with no phase it makes the first one. */
      label: () => noPhases() ?? (pickedPhase() || phases().length === 0 ? undefined : "Select a phase"),
    },
    isRowOf: (row: PhaseRow) => row === WHOLE || phases().some(({ label }) => label === row),
  };
}
export type SongDesk = ReturnType<typeof createSongDesk>;
