// The messages of today for songs: what the widgets of a song show, from the picture, and the requests for what the operator does. No other file of the layout Song knows a message.
import { createMemo } from "solid-js";
import type { Engine } from "../engine";
import type { Command, Reply, SongLight, Waveform } from "../engine-api";
import { correctedSong, openSongData, openSongOf, type Song } from "../picture";
import { commandError } from "../refusals";
import type { SongCueEdit } from "../song-cues";
import { shownLength, type BeatGrid } from "../song-time";
import { endOf, lanesOf, shownActions, stackOf, thingName, type Lane, type Names, type TakeEdit } from "../take";
import { createTransport, deckHasSong, transportError } from "../transport";

export const LABELS = ["Intro", "Buildup", "Drop", "Breakdown", "Outro"] as const;
export type Label = (typeof LABELS)[number];
export const WHOLE = "Full song";
/** A row of Phases: the phases with a label, or the full song. */
export type PhaseRow = Label | typeof WHOLE;
export const ROWS: readonly PhaseRow[] = [WHOLE, ...LABELS];

/** A phase of a song. `name` has its number when the song has more than 1 phase with the label: "Drop 2". `bar` is its first bar, counted from 0. Each time is in ms. */
export interface SongPhase {
  label: Label;
  name: string;
  bar: number;
  endBar: number;
  start: number;
  end: number;
}
/** A song of the list. `place` is its place in the list, and `bpm` is there when the song has a beat grid. */
export interface SongRow {
  place: number;
  hash: string;
  title: string;
  /** Empty when the desk knows none. */
  artist: string;
  length: number;
  grid: BeatGrid | undefined;
  bpm: number | undefined;
  phases: readonly SongPhase[];
  cues: number;
  /** The name of the take that the song plays. */
  take: string | undefined;
  /** When he recorded its newest take, in ms after 1970. */
  recorded: number | undefined;
  isRecording: boolean;
}
/** What plays at a time of the song: a cue, or something that the operator recorded in the take. `parts` are the actions of the take that make it. `live`: he records it now. */
export interface Piece {
  id: string;
  cue: number | undefined;
  parts: readonly number[];
  live: boolean;
  name: string;
  stack: number | undefined;
  start: number;
  end: number;
  /** The Fade in in s with which the song starts a cue. A thing of the take has none here. */
  fade: number | undefined;
}
/** A cue stack in a row of Phases. `shared`: it comes from all songs. */
export interface PhaseStack {
  stack: number;
  name: string;
  shared: boolean;
}
export interface TakeRow {
  take: number;
  name: string;
  plays: boolean;
}

/** The light of a part of a song, from `from` to `to` in ms. The times of `at` have equal distances. */
export interface LightOfPart {
  hash: string;
  from: number;
  to: number;
  at: readonly SongLight[];
}

const BY_CONTENT = { equals: (was: unknown, now: unknown) => JSON.stringify(was) === JSON.stringify(now) };
const css = ({ red, green, blue }: { red: number; green: number; blue: number }) => `rgb(${[red, green, blue].map((part) => Math.round(part / 257)).join(" ")})`;

function phasesOf({ data }: Pick<Song, "data">): SongPhase[] {
  const phases = typeof data === "object" ? data.Read.phases : [];
  const count = (label: string) => phases.filter((each) => each.label === label).length;
  return phases.map(({ label, number, start_bar, end_bar, start, end }) => ({ label, name: count(label) > 1 ? `${label} ${number}` : label, bar: start_bar, endBar: end_bar, start, end }));
}

/** Why the desk did not add a file or a folder. Nothing when it did. */
function addError(reply: Reply | undefined): string | undefined {
  if (typeof reply === "object" && "AddFolderFailed" in reply) return "Some files: not read";
  return commandError(reply);
}

/** The songs of the show, the open one with its Playhead, its cues and its take, and each request for them. A request answers why the engine refused it. */
export function createSongs(engine: Engine) {
  const { picture } = engine;
  const memo = <T,>(make: () => T) => createMemo(make, undefined, BY_CONTENT);
  const transport = createTransport(engine);

  // Each list of the picture stays the same object until it changes.
  const songCues = createMemo(() => picture()?.song_cues ?? []);
  const showOf = createMemo(() => new Map(songCues().map(({ song, cues, take, recorded }) => [song, { cues: cues.length, take: take ?? undefined, recorded: recorded ?? undefined }])));
  const songs = createMemo(() => picture()?.songs);
  const corrected = createMemo(() => picture()?.song_phases);
  const list = memo<SongRow[]>(() => (songs() ?? []).map((song, place) => ({
    place, hash: song.hash, title: song.title, artist: song.artist, length: song.length, grid: song.grid ?? undefined, bpm: song.grid ? 60_000 / song.grid.period_ms : undefined,
    phases: phasesOf(correctedSong(corrected(), song)), cues: showOf().get(song.hash)?.cues ?? 0, take: showOf().get(song.hash)?.take, recorded: showOf().get(song.hash)?.recorded, isRecording: song.path === null,
  })));
  const openPlace = createMemo(() => picture()?.open_song.song ?? undefined);
  const open = createMemo(() => list().find(({ place }) => place === openPlace()));
  const grid = memo<BeatGrid | undefined>(() => openSongOf(picture())?.grid ?? undefined);
  /** Each beat grid of the open song, the one in use first. A song with no song data has only the grid of VirtualDJ. */
  const grids = memo(() => {
    const song = openSongOf(picture());
    const read = typeof song?.data === "object" ? song.data.Read.grids : [];
    return read.length > 0 ? read : song?.grid ? [{ from: "VirtualDj" as const, grid: song.grid }] : [];
  });
  /** Who gives the phases of the open song. */
  const phasesFrom = memo(() => { const data = openSongOf(picture())?.data; return typeof data === "object" ? [...new Set(data.Read.phases.map(({ from }) => from))] : []; });
  const phases = createMemo(() => open()?.phases ?? []);
  const reads = memo(() => openSongOf(picture())?.data === "Reading");
  /** The open song has a file, and the Musicky folder has no analysis of it. A recording has none. */
  const hasNoAnalysis = memo(() => { const song = openSongData(picture()); return !!song && song.path !== null && song.data === "None"; });
  /** The open song with its data, as a text: the waveform comes with the data, so it is another one when this is. Nothing while the engine is gone. */
  const waveOf = memo(() => { const song = openSongData(picture()); return engine.ready() && song && song.path !== null && song.data !== "Reading" ? { hash: song.hash, data: song.data } : undefined; });

  const playhead = createMemo(() => picture()?.open_song.playhead ?? 0);
  const runs = createMemo(() => picture()?.open_song.runs === true);
  /** The speed of the player of the desk: 1 is normal. */
  const speed = createMemo(() => picture()?.open_song.speed ?? 1);
  const perform = createMemo(() => picture()?.open_song.perform === true);
  const deckLeads = createMemo(() => deckHasSong(picture()?.open_song ?? {}));
  const follows = memo(() => picture()?.open_song.follows ?? undefined);
  /** The song that plays, with the number of its deck. */
  const plays = memo(() => { const now = picture()?.song_that_plays; const song = now && now.song !== null ? list()[now.song] : undefined; return song && { song, deck: now!.deck ?? undefined, runs: now!.runs }; });
  /** The deck with the song that plays while the desk does not know its song: the title that VirtualDJ gives, and why. */
  const unknown = memo(() => {
    const now = picture();
    const deck = now?.song_that_plays.song === null ? now.song_that_plays.deck : null;
    const on = deck === null ? undefined : now?.virtualdj.mixer?.decks[deck - 1];
    return deck !== null && on && typeof on.song === "string" ? { deck, title: on.title ?? "a new song", why: on.song } : undefined;
  });
  /** The song that plays while another one is open. */
  const other = memo(() => { const now = plays()?.song; return now && now.place !== openPlace() ? now : undefined; });
  /** Each deck with a song of the list. */
  const decks = memo(() => (picture()?.virtualdj.mixer?.decks ?? []).flatMap(({ song, no_cues }, at) => (typeof song === "object" && song ? [{ place: song.InList.song, deck: at + 1, noCues: no_cues }] : [])));

  const saved = createMemo(() => picture()?.cues);
  /** The name of each cue stack, in the order of the show. */
  const stacks = memo(() => [...new Map((saved() ?? []).map(({ stack, name }) => [stack, name]))].map(([id, name]) => ({ id, name })));
  const nameOf = (stack: number) => stacks().find(({ id }) => id === stack)?.name ?? `Cue stack ${stack}`;
  const coloured = createMemo(() => picture()?.colours);
  const colours = createMemo(() => new Map((coloured() ?? []).map(({ stack, colour }) => [stack, css(colour)])));

  // Record live and the take.
  const live = createMemo(() => picture()?.record_live);
  const take = createMemo(() => live()?.take ?? undefined);
  const takes = memo<TakeRow[]>(() => live()?.takes ?? []);
  const takeNumber = () => takes().find(({ plays }) => plays)?.take;
  const soloGroups = memo(() => picture()?.solo_groups ?? []);
  const patch = createMemo(() => picture()?.patch ?? []);
  const names: Names = {
    stack: nameOf,
    fixture: (member) => patch().find(({ first, lights, fixture }) => ("Fixture" in member ? member.Fixture.fixture === fixture : member.Light.light >= first && member.Light.light < first + lights))?.name ?? "Not in the show",
  };
  const lanes = createMemo(() => lanesOf(shownActions(take(), live()?.tail ?? []), live()?.times ?? [], (stack) => soloGroups().find((each) => each.stack === stack)?.group));

  const cues = createMemo(() => songCues().find(({ song }) => song === open()?.hash)?.cues ?? []);
  const lastAt = createMemo(() => Math.max(playhead(), ...cues().map(({ time, length }) => time + length), ...lanes().flatMap(({ actions }) => actions.map(endOf))));
  const length = createMemo(() => { const song = open(); return song ? shownLength({ path: song.isRecording ? null : "", length: song.length }, lastAt()) : 0; });

  const cuePieces = createMemo<Piece[]>(() => cues().map(({ cue, time, length: long, stack, fade_in: fade }) => ({
    id: `cue ${cue}`, cue, parts: [], live: false, name: nameOf(stack), stack, start: time, end: time + long, fade,
  })));
  /** Each time in which the take has a thing on is 1 piece. A thing with no such time, for example a master, has a piece for each action. */
  const lanePieces = ({ thing, actions, runs: on }: Lane, at: number): Piece[] => {
    const base = { cue: undefined, fade: undefined, name: thingName(thing, "Release all", names), stack: stackOf(thing) };
    const placesOf = (is: (at: number) => boolean) => actions.flatMap(({ at, place }) => (place !== undefined && is(at) ? place : []));
    if (on.length === 0) return actions.map(({ at: start, did, fresh, place }, number) => ({ ...base, id: `take ${at} ${number}`, parts: place === undefined ? [] : [place], live: fresh, start, end: endOf({ at: start, did }) }));
    return on.map(({ start, end = Infinity, fresh }, number) => {
      const isNext = on.some((other) => other.start === end);
      return { ...base, id: `take ${at} ${number}`, parts: placesOf((time) => time >= start && (time < end || (time === end && !isNext))), live: fresh, start, end: Math.min(end, fresh ? Math.max(playhead(), start) : length()) };
    });
  };
  const takePieces = createMemo(() => lanes().flatMap(lanePieces));
  const pieces = createMemo(() => [...cuePieces(), ...takePieces()].sort((a, b) => a.start - b.start), undefined, BY_CONTENT);

  // What plays in each phase.
  const phaseStacks = createMemo(() => picture()?.phase_stacks);
  const scopeOf = (row: PhaseRow) => (row === WHOLE ? ("Whole" as const) : { Each: { label: row } });
  const ownOf = (row: PhaseRow) => phaseStacks()?.song.find(({ of }) => JSON.stringify(of) === JSON.stringify(scopeOf(row)));
  /** The label of a row in all songs: the full song has none. */
  const labelOf = (row: PhaseRow) => (row === WHOLE ? null : row);
  const sharedOf = (row: PhaseRow) => phaseStacks()?.show.find(({ label }) => label === labelOf(row))?.cue_stacks ?? [];
  const cellOf = (row: PhaseRow, all: boolean) => (all ? { Show: { label: labelOf(row), hit: false } } : { Song: { of: scopeOf(row), hit: false } });

  const command = async (what: Command, step?: number) => commandError(await engine.command(what, step), "song");
  /** Sends commands that are 1 change for Undo. The first refusal ends it. */
  const inOneStep = async (all: readonly Command[], step = engine.newStep()) => {
    for (const each of all) {
      const why = await command(each, step);
      if (why !== undefined) return why;
    }
    return undefined;
  };
  const editCues = (edits: readonly SongCueEdit[], step?: number) => inOneStep(edits.map((edit) => ({ EditSongCues: { edit } })), step);
  const correct = (change: Extract<Command, { CorrectPhase: unknown }>["CorrectPhase"]["change"]) => command({ CorrectPhase: { change } });

  return {
    list, open, grid, grids, phasesFrom, phases, reads, hasNoAnalysis, length, pieces, takes, take, stacks, nameOf,
    playhead, runs, speed, setSpeed: async (next: number) => commandError(await engine.songSpeed(next), "song"), perform, deckLeads, follows, plays, unknown, other,
    /** Whether a song plays, by its row of the list. */
    isPlaying: ({ place }: SongRow) => { const now = plays(); return now !== undefined && now.runs && now.song.place === place; },
    /** The decks that have a song of the list. With no connection, the song that plays still has its deck. */
    decksOf: ({ place }: SongRow) => { const now = plays(); const own = decks().filter((deck) => deck.place === place).map(({ deck }) => deck); return own.length === 0 && now?.deck !== undefined && now.song.place === place ? [now.deck] : own; },
    /** Whether a song is on a deck and nothing plays at any time of it. */
    hasNoCues: ({ place }: SongRow) => decks().some((deck) => deck.place === place && deck.noCues),
    colourOf: (stack: number | undefined) => (stack === undefined ? undefined : colours().get(stack)),
    isRecording: createMemo(() => live()?.on === true),
    /** Why Record live stores nothing into the song that plays. */
    notStored: memo(() => picture()?.song_that_plays.not_stored ?? undefined),
    /** Whether VirtualDJ is connected. */
    hasDecks: createMemo(() => (picture()?.virtualdj.mixer ?? null) !== null),
    /** Why the song does not play what he recorded last. */
    unplayed: createMemo(() => { const reason = live()?.refused; return reason ? commandError({ Refused: { reason } }) : undefined; }),
    /** The address of the sound of the song that plays, its Playhead, how often an action set it, and whether this window plays it. */
    sound: createMemo(() => { const song = plays()?.song; return song && !song.isRecording ? engine.sound(song.hash) : undefined; }),
    soundAt: () => picture()?.song_that_plays.playhead ?? 0,
    placed: () => picture()?.song_that_plays.placed ?? 0,
    sounds: transport.sounds,
    /** The sound of this window is at `at` ms: the engine puts the Playhead there. */
    soundIsAt: (at: number) => void engine.songSound(picture()?.song_that_plays.placed ?? 0, at),
    waveOf,
    waveform: ({ hash }: { hash: string }): Promise<Waveform | undefined> => engine.waveform(hash).catch(() => undefined),

    /** Everything that the light of a song comes from. It is another object when one of them changes. */
    lightComesFrom: createMemo(() => { const now = picture(); return [now?.cues, now?.colours, now?.patch, now?.phase_stacks, now?.song_cues, now?.song_phases, now?.songs, take()]; }, undefined, { equals: (was, now) => was.every((each, at) => each === now[at]) }),
    lightOf: async (hash: string, from: number, to: number, count: number): Promise<LightOfPart | undefined> => {
      const at = await engine.songLight(hash, from, to, count).catch(() => undefined);
      return at && { hash, from, to, at };
    },

    /** Adds songs from paths of files and folders. */
    add: async (paths: readonly string[]) => {
      let why: string | undefined;
      for (const path of paths) why ??= addError(await engine.addFolder(path));
      return why;
    },
    show: async (place: number) => commandError(await engine.openSong(place)),
    play: () => transport.press("Play"),
    pause: () => transport.press("Pause"),
    jump: async (ms: number) => transportError(await engine.jumpSong(Math.round(ms)), "Jump"),
    setPerform: async (on: boolean) => transportError(await engine.performSong(on), "PERFORM"),
    recordLive: async (on: boolean) => commandError(await engine.recordLive(on)),

    /** The cue stacks of a row, in all songs or as this song has them: those of all songs, unless it has others in their place, then its own. */
    stacksOf: (row: PhaseRow, all: boolean): PhaseStack[] => {
      const own = all ? undefined : ownOf(row);
      const shared = own?.instead ? [] : sharedOf(row);
      return [...shared.map((stack) => ({ stack, name: nameOf(stack), shared: !all })), ...(own?.cue_stacks ?? []).map((stack) => ({ stack, name: nameOf(stack), shared: false }))];
    },
    /** This song has cue stacks of its own for these phases. */
    isOwn: (row: PhaseRow) => { const own = ownOf(row); return own !== undefined && (own.instead || own.cue_stacks.length > 0); },
    putOnPhase: (row: PhaseRow, all: boolean, ids: readonly number[]) => inOneStep(ids.map((stack) => ({ PutPhaseStack: { cell: cellOf(row, all), stack, alone: false } }))),
    /** Takes a cue stack out of a row. One of all songs goes only from this song: then this song keeps the others as its own. */
    takeFromPhase: (row: PhaseRow, all: boolean, { stack, shared }: PhaseStack) => {
      if (!shared) return command({ RemovePhaseStack: { cell: cellOf(row, all), stack } });
      const rest = sharedOf(row).filter((each) => each !== stack);
      return inOneStep([{ SetInstead: { of: scopeOf(row), on: true } }, ...rest.map((each) => ({ PutPhaseStack: { cell: cellOf(row, false), stack: each, alone: false } }))]);
    },
    /** This song has the cue stacks of all songs again. */
    resetPhase: (row: PhaseRow) => { const own = ownOf(row); return inOneStep([...(own?.instead ? [{ SetInstead: { of: scopeOf(row), on: false } }] : []), ...(own?.cue_stacks ?? []).map((stack) => ({ RemovePhaseStack: { cell: cellOf(row, false), stack } }))]); },

    movePhase: (from: number, to: number) => correct({ Move: { from, to } }),
    nameNewPhase: (label: Label) => command({ LabelPlayhead: { label } }),
    namePhase: (bar: number, label: Label) => correct({ Put: { at: bar, label } }),
    removePhase: (bar: number) => correct({ Delete: { at: bar } }),

    /** Whether no phase has a cue stack, in this song and in all songs. */
    isBare: () => LABELS.every((row) => sharedOf(row).length === 0 && (ownOf(row)?.cue_stacks.length ?? 0) === 0),
    /** Puts cue stacks of the page on the phases of this song, or of all songs. */
    fillPhases: (all: boolean) => command({ FillPhases: { all } }),

    /** Whether the light of this cue stack flashes: the engine says it. */
    flashes: (stack: number) => picture()?.flashes.includes(stack) === true,
    /** Adds a cue for each cue stack, at the bar nearest to the Playhead or to the time `at`. */
    addCues: (ids: readonly number[], at?: number) => editCues([{ Add: { stacks: ids.map((id) => [id, id]), ...(at === undefined ? {} : { at: Math.round(at) }) } }]),
    /** The Fade in of cues in s. */
    fadeCues: (all: readonly number[], seconds: number) => editCues(all.map((cue) => ({ FadeIn: { cue, seconds } }))),
    placeCues: (places: readonly { cue: number; start: number; end: number }[], step?: number) => editCues(places.map((place) => ({ Place: place })), step),
    newStep: engine.newStep,
    copyCue: (cue: number) => editCues([{ Copy: { cue } }]),
    /** The engine counts the cues again after each one that goes, so the last one goes first. */
    removeCues: (all: readonly number[]) => editCues([...all].sort((a, b) => b - a).map((cue) => ({ Delete: { cue } }))),
    editTake: (edit: TakeEdit, step?: number) => { const number = takeNumber(); return number === undefined ? Promise.resolve(undefined) : command({ EditTake: { take: number, edit } }, step); },
    playTake: (number: number | null) => command({ ChooseTake: { take: number } }),
  };
}
export type Songs = ReturnType<typeof createSongs>;
