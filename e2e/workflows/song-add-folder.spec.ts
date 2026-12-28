import { expect, GARAGE, test, type Clock } from "../engine";
import type { Locator, Page, TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { chmodSync, constants, copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { open, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { PlayId, Request } from "../../ui/src/engine-api.ts";
import { query, request, send, sent } from "../api";
import { expectNoDroppedFrames, expectPeaksOnBeats, timeOf } from "../checks";
import { clickAt, clickTrack, giveSamples, listInputs, pickInput } from "../click-track";
import { faderTo, playAgain } from "../cue-stacks";
import type { Network } from "../ddp";
import { canvasOf3D, editRoom, pressKeys } from "../draws-3d";
import type { Frame } from "../frames";
import { arranging, barControls, barOf, checkLayout, openTempo, pressUndo, programmerOf, selectFixture, setChannels, showAttribute, showFader, showLayout, showMasters, tempoControlsOf, useLayout } from "../layout";
import { doctorIn, keepThis, press } from "../person";
import { linesOf, logged, logsIn, onlyLog, us } from "../session-log";
import { afterEngine, afterFile, afterFrames, afterPicture, afterRequests, fitted, settled } from "../settled";
import { crossfadersOf, type DeckRecording, giveOs2l, linkClosesOf, readBytes, type RecordedBytes, recordingOf, reports, type SongTime, songTimesOf, withPaths } from "../virtualdj";
import { expectSources, FX_ACTS, HOME_ALONE, HOME_BELOW, pressChannel, REASON, type Source, starting } from "../why";

// SONG-ADD-FOLDER (owner, 2026-12-17; FSM.md Q1; AUDIO-HASH): the operator opens the layout Song (SONG mode) and sees the Song list.
// Add folder adds each audio file of a folder. A file that has the same audio hash as a song of the list is not added again.
// The show file keeps the list, and an old show file with no list still opens.
//
// The debug route stands in for the folder dialog of macOS (open choice D3 until the owner reads the first build):
// `POST /test/add-folder` has the path of a folder as its body. The engine adds each audio file of the folder to the Song list, as Add folder does,
// and it answers with a status of 200 when it has read all files. A status that is not 200 has the reason as its body. The route is in a debug build, with each clock.
//
// The Song list is the region "Song list" of the layout Song, with one list item for each song and the button Add folder. A list item shows the title of its song.
// The bar has the layout button Song after Stage (A 158).
// The songs come from the gitignored folder `.music/` (the 3 songs of `harness/out/phase-lab/TAGS.md`, section 1, as the test of AUDIO-HASH takes them).
// The copies go into the output folder of the test. A copy with other tags has a tag ID3v1 at its end: its audio, and so its audio hash, stay the same.
// SONG-TITLE-LENGTH (owner, 2026-12-17; FSM.md Q1): a list item of the Song list reads the title of its song, then its length in minutes and seconds as `m:ss`, in whole seconds.
// The title is the title in the ID3v2 tag of the file, or the name of the file (with its extension) when the file has no title (A 164). The engine reads the title and the length
// in the same read as the audio hash: the same folder again makes no new hash, and a show file that opens makes none.
// The test asserts no absolute number for time or speed: it compares the length of a song with the length of its copy with other tags, and with the length of a file with the audio twice.
// The test asserts no number for time or speed. It counts only the hashes that the engine made (the count of `load.audio_hash` of the picture, a `Summary`; LOAD-SUMMARY).
// SONG-DROP (owner, 2026-12-17; FSM.md Q2; A 166): a drop of audio files on the Song list adds them, as Add folder does. A file that the list has already is not added again.
// A browser gives no file path for a drop, so the shell passes the paths of its window drop to the page as the event `bossylights-drop` on `window` (`detail.paths`).
// The Song list takes the event while it shows, and sends each path to the engine with the request of Add folder. The test makes the event in the page, as the shell does.
// The test drops 2 files in the last step: a copy of a song of the list with other tags, and a song that the list has not. It reads one new song at the end of the list, also after Save as and open,
// and a second drop of the same 2 files adds no song to the engine that opened the show file.
// The output sends universe 1 of the garage rig by DDP, and the operator sets the Mover to full in the programmer: the output keeps this value while the engine reads the songs.
// SONG-OPEN (owner, 2026-12-17; FSM.md Q3; A 167): a press on a song of the Song list opens it in the layout Song. The layout Song shows the open song in a part with the label "Open song":
// its title, its length as `m:ss` (as the Song list shows it) and the Playhead, a text with the role `timer` and the name "Playhead", as a time. It reads `0:00`, the start, until a press on Play.
// The engine holds the open song, so the page shows it again after a reload. A song that opens replaces the open song before it. Opening a song plays nothing: the output keeps the Mover at full.
// The test asserts no number for time or speed. The SONG-OPEN step presses songs of the fourth engine.
// SONG-PLAY-RUN (owner, 2026-12-17; FEEDBACK-2 w4, w5, d2; decision B of the song mode rules; A 168): while PERFORM is off, Play in the part Open song runs the Playhead of the open song
// on the engine time, Pause holds it, and the cue of the show of the song at the Playhead plays. The show of a song is a list of cues, each with a song time in ms. The show file keeps it
// in the key `song_shows` under the audio hash of the song, so a copy with other tags has the same show. Only the time moves the Playhead: no beat and no bar.
// No UI makes the cues of a song before SONG-SHOW-CUES, so the test writes the show of Purple Hat into the show file of the fourth engine: 3 cues on other channels.
// The desk opens it in a fifth engine with an output to a fake DDP device, and the test reads each frame in virtual time. Purple Hat two times has other audio: Play runs it, and the output stays at rest.
// The copy of Purple Hat with other tags plays the cues in order. Pause holds the Playhead and the output, and Play runs on from there. Save as keeps the show, and a sixth engine plays the same output.
// The test asserts no absolute number for time or speed: it advances the engine time by spans that the song times of the cues give, and it compares the Playhead with these song times.
// SONG-JUMP (owner, 2026-12-17; decision D of the song mode rules, agreed in owner answer s3; A 170): the part Open song has the text field "Jump". The operator types a time as `m:ss` and presses Enter.
// The Playhead takes this time at once, forward or back, and it keeps its state: it runs on when Play runs it, and it holds when Pause holds it. The show plays from its state at the new place:
// the output is the cue at the new Playhead (A 169), and the cues between the old place and the new place do not play. No UI makes a jump before this item, so the field Jump is the open choice D3
// (the ruler of the timeline in SONG-SHOW-CUES can take the same request later). The test reads each frame of the fake DDP device: it looks for the output of the cue at the new place, and for a frame with the output of a cue between.
// The test asserts no absolute number for time or speed: the places that it types come from the song times of the cues.
// SONG-BAR-BEAT (owner answer w5; FR9 playback display, DP9.1 layouts; A 172): the part Open song shows the Bar . Beat of the beat grid beside the Playhead, in the element with the label "Bar . Beat".
// It is outside the Playhead timer and after it: the timer keeps only the time as `m:ss`. The text is the bar, a dot and the beat, for example `2.1`: the beat of the grid that began last, at or before the Playhead.
// The first beat of the grid is bar 1, beat 1, and a bar has 4 beats. A song with no grid shows no bar and no beat. No UI stores a grid before the song analysis, so the test writes the grids
// into the show file of the copy of Purple Hat, in a seventh engine. The analysis grid has bar 1 at the start and a beat every 640 ms: not the period of the tempo of the desk, and no song time of a cue is on a beat.
// The grid only reads. The output of each cue is the same as in the sixth engine with no beat grid, and the Playhead moves only by the time.
// SONG-GRID-SHAPE (owner answers q3a and q3b of the song time review, 2026-12-19; A 187): a song keeps one beat grid for each source that has one: VirtualDJ, the analysis and the BPM tag. A grid is the time of bar 1
// and the beat period, both in ms (A 187: `grids` of the song, with the keys `virtualdj`, `analysis` and `tag`, each `{ bar_1_ms, period_ms }`). It replaces the list `beats`, in the picture and in the show file.
// The grid of the song is the first grid in the order VirtualDJ, the analysis, the BPM tag (no UI selects a grid before PHASE-GRID). Bar and beat come from bar 1 and the period of that grid only.
// The seventh engine opens the song with an analysis grid and a BPM tag grid: the element Bar . Beat reads the analysis grid at the start, at typed places and after Play. Save as keeps both grids and no list of beats,
// and an eighth engine that opens the saved file holds the same grids and reads the same Bar . Beat. A ninth engine opens a show file with all 3 grids on one song, 2 grids on a second, the BPM tag grid alone on a third,
// and the old list `beats` on a fourth (D3: it opens with no grid): the element reads the first grid in the order and none for the fourth. The BPM tag grid has a period with a fraction (128 BPM, 468.75 ms).
// SONG-PLAYHEAD-LOAD (FR10 monitoring, DP10 load report; standing rule on load; A 173): the engine reports the load of the Playhead, as each running part does, and the part Open song shows it
// in the element "Load". The picture has `load.playhead`, a `Summary` of the crate `measure` with the `count` of the frames in which the Playhead ran, and it is `null`
// until the Playhead has run. The test reads the report from the picture and the count from the page, and it compares the 2: the page shows the count of the engine, also after the page opens again.
// It compares the report with the report before (a delta), never with a number: Play adds to the count, a Playhead that holds adds none and keeps the report, and the output of each cue stays as the other steps read it.
// The test asserts no absolute number for time or speed.
// LOAD-SUMMARY (owner, 2026-12-20: "Typed field per part", "also make it available in the API as well"; A 184, A 185): the Playhead and the audio hash each report a `Summary` (`load.playhead`, `load.audio_hash`),
// and the element "Load" of the part Open song shows, for each part that has run, its name, then Count, Median, 95th percentile and Worst. The test reads the counts of the line, never a time:
// in the fourth engine, with a song open, the line shows the count of the audio hashes that the engine made and no Playhead, and a folder that adds 1 hash adds 1 to the line. The request `Load` on `/api`
// and `GET /load` answer the same `Summary` of each part, and the row of each output has its lateness and its press latency. A part that has not run is `null`, and an engine that hashed nothing shows no Audio hash.
// SONG-PERFORM (owner, 2026-12-17; FEEDBACK-2 w4; FSM.md T4 and T5, Q3 and Q16; A 175): the transport of the part Open song has the switch PERFORM, a button with the label "PERFORM" that shows pressed while it is on.
// While it is on, the part shows "Waiting for the song" (no deck of VirtualDJ plays the song), Play shows "Automatic", and a press on Play, Pause or the field Jump moves no Playhead and changes no output.
// A text with the words "The Playhead follows VirtualDJ" gives the reason (the key line). A second press sets PERFORM off, and Play runs the open song again from the place of the Playhead.
// No UI has Home, Loop, the arrow keys or the ruler before SONG-SHOW-CUES, so the test presses Play, Pause and Jump. The test turns PERFORM on while Pause holds the Playhead.
// It compares each output and each Playhead with the one before the presses (a delta), and the engine time runs between the presses: a Playhead that moved would pass Cue 2 and Cue 3.

const MUSIC = resolve(".music");
const PURPLE_HAT = "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3";
const COLA = "CamelPhat, Elderbrook, ARTBAT - Cola (ARTBAT Extended Remix) 2025 [125 F Minor].mp3";
const DEEP_CONTROL = "Ugo Banchi - Deep Control (Original Mix) 2025 [127 D Major].mp3";
/** The words that name each song in its title. */
const TITLES = ["Purple Hat", "Cola", "Deep Control"];
/** The title in the ID3v2 tag of each song (`ffprobe -show_entries format_tags=title`). It is not the name of the file. */
const TAG_TITLES = ["Purple Hat (Adam Sellouk & Doriann Extended Remix)", "Cola (ARTBAT Extended Remix)", "Deep Control (Original Mix)"];

const OUTPUT = 12;
/** The Mover of the garage rig (Q58) at 1/1 to 1/23: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. Its colour macro at 1/21 stays at 5. */
const SPOT = 6;
const WASH = 14;

/** The debug mode of the output (Q50): the dimmer channels of the Mover, 1/21, and the number of channels of universe 1 that are not 0. */
async function levels(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, spot: bytes[SPOT - 1], wash: bytes[WASH - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
}

/** What `levels` gives for the Mover at the intensity `mover`: the colour macro stays at 5, and each other channel that is not 0 adds to `lit`. */
const levelsOf = (mover: number) => ({ first: 1, full: true, spot: mover, wash: mover, at21: 5, lit: mover === 0 ? 1 : 3 });

/** The operator selects the Mover and sets its intensity to full in Programmer. The output has 255 on its two dimmer channels. */
async function moverToFull(page: Page, engine: string) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  await selectFixture(programmer.getByRole("button", { name: "Mover", exact: true }));
  const intensity = programmer.getByRole("slider", { name: "Intensity" });
  await intensity.focus();
  await intensity.press("End");
  await expect(intensity).toHaveAttribute("aria-valuenow", "100");
  await afterEngine(() => levels(engine), { message: "The Mover at full in the programmer" }).toEqual(levelsOf(255));
}

/** The output keeps the Mover at full: 255 on its two dimmer channels. */
const moverAtFull = async (engine: string, where: string) => expect(await levels(engine), `the output keeps the Mover at full ${where}`).toEqual(levelsOf(255));

/** A tag ID3v1: 128 bytes with a title. At the end of a file it changes the tags of the file and not its audio. */
function id3v1(title: string) {
  const tag = Buffer.alloc(128);
  tag.write("TAG", 0, "latin1");
  tag.write(title, 3, 30, "latin1");
  return tag;
}

/** Writes a copy of the song `name` of `.music/` with another tag at the end into `folder`. */
function copyWithOtherTags(name: string, folder: string, file: string) {
  writeFileSync(join(folder, file), Buffer.concat([readFileSync(join(MUSIC, name)), id3v1(file.slice(0, 30))]));
}

/** The debug route in place of the folder dialog: the engine adds each audio file of `folder`, and answers when it has read them all. */
async function addFolder(engine: string, folder: string) {
  const reply = await fetch(`http://${engine}/test/add-folder`, { method: "POST", body: folder });
  expect(reply.ok, `the debug route /test/add-folder answered ${reply.status}: ${await reply.text()}`).toBe(true);
}

/** A time as the engine sends it: `{ secs, nanos }`. */
type Span = { secs: number; nanos: number };

/** What a running part reports as its load (LOAD-SUMMARY, A 184): the `Summary` of the crate `measure`. The test reads its count and the shape of its times, and no time value. Only the worst Playhead error has a value to compare: it is a distance in the song. */
type Summary = { count: number; mean: Span; median: Span; p95: Span; p99: Span; worst: Span };

const isSpan = (span: unknown) => typeof span === "object" && span !== null && Number.isInteger((span as Span).secs) && Number.isInteger((span as Span).nanos);

/** `report` as a `Summary`, or `null` for a part that has not run. A report of another shape fails the test at once, with `name` in its message. */
function summaryOf(report: unknown, name: string): Summary | null {
  if (report === null || report === undefined) return null;
  const found = report as Partial<Summary>;
  expect(
    Number.isInteger(found.count) && [found.mean, found.median, found.p95, found.p99, found.worst].every(isSpan),
    `${name} is null or a Summary: a count, and the mean, the median, p95, p99 and the worst as { secs, nanos } (the engine sent ${JSON.stringify(report)})`,
  ).toBe(true);
  return found as Summary;
}

/** The load that the picture of the engine holds: the `Summary` of each part, `null` for a part that has not run. */
async function loadPartsOf(engine: string) {
  const load = (await query(engine)).load as unknown as { playhead?: unknown; playhead_error?: unknown; audio_hash?: unknown } | undefined;
  return { playhead: summaryOf(load?.playhead, "load.playhead"), playhead_error: summaryOf(load?.playhead_error, "load.playhead_error"), audio_hash: summaryOf(load?.audio_hash, "load.audio_hash") };
}

/** How many audio hashes the engine made until now. A hash from its cache is not one of them. */
async function hashesOf(engine: string) {
  return (await loadPartsOf(engine)).audio_hash?.count ?? 0;
}

/** The size of an ID3v2 tag in 4 bytes of 7 bits. */
const syncsafe = (size: number) => Buffer.from([(size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);

/** The audio of the song `name` of `.music/`: its file without the ID3v2 tag at its start. */
function audioOf(name: string) {
  const file = readFileSync(join(MUSIC, name));
  const tag = (file[6] << 21) | (file[7] << 14) | (file[8] << 7) | file[9];
  return file.subarray(10 + tag + (file[5] & 0x10 ? 10 : 0));
}

/** An ID3v2.4 tag with one text frame (UTF-8) for each entry of `frames`: the frame id and its text. */
function id3v2(frames: Record<string, string>) {
  const body = Buffer.concat(Object.entries(frames).map(([id, text]) => {
    const data = Buffer.concat([Buffer.from([3]), Buffer.from(text, "utf8")]);
    return Buffer.concat([Buffer.from(id, "latin1"), syncsafe(data.length), Buffer.alloc(2), data]);
  }));
  return Buffer.concat([Buffer.from("ID3"), Buffer.from([4, 0, 0]), syncsafe(body.length), body]);
}

const songListOf = (page: Page) => page.getByRole("region", { name: "Song list", exact: true });
const songsOf = (page: Page) => songListOf(page).getByRole("listitem");

/** The title and the length in seconds of each list item of the Song list. An item reads its title, then its length as `m:ss`. */
async function readSongs(page: Page) {
  return (await songsOf(page).allInnerTexts()).map((text) => {
    const found = /^(.*?)[\s·|,–-]*(\d+):([0-5]\d)$/.exec(text.trim());
    expect(found, `the list item "${text}" reads its title, then its length as m:ss`).not.toBeNull();
    return { title: found![1], seconds: Number(found![2]) * 60 + Number(found![3]) };
  });
}

/** The length in seconds of each song of `songs`, by its title. */
const lengthsOf = (songs: { title: string; seconds: number }[]) => Object.fromEntries(songs.map(({ title, seconds }) => [title, seconds]));

/** The drop of files on the window: the shell gives the page the event `bossylights-drop` with the paths in `detail.paths` (A 166). The Song list takes the event: it stops it. */
async function dropFiles(page: Page, paths: string[]) {
  const taken = await page.evaluate((paths) => !window.dispatchEvent(new CustomEvent("bossylights-drop", { detail: { paths }, cancelable: true })), paths);
  expect(taken, "the Song list takes the drop of the shell: it stops the event bossylights-drop").toBe(true);
}

/** The length of a song as the Song list shows it: `m:ss`, in whole seconds. */
const lengthText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

const openSongOf = (page: Page) => page.getByLabel("Open song", { exact: true });
const playheadOf = (page: Page) => openSongOf(page).getByRole("timer", { name: "Playhead", exact: true });

/**
 * The layout Song shows the song at `open` of `songs` as the open song: its title, its length as the Song list shows it, no other title, and the Playhead at the start.
 * The Playhead is a time, `0:00` or with a fraction of 0.
 */
async function checkOpenSong(page: Page, songs: { title: string; seconds: number }[], open: number, where: string) {
  const part = openSongOf(page);
  await expect(part, `the layout Song shows the open song in one part with the label Open song ${where}`).toHaveCount(1);
  await expect(part, `the open song shows its title ${where}`).toContainText(songs[open].title);
  const text = await part.innerText();
  for (const [index, other] of songs.entries()) if (index !== open) expect(text, `the open song shows no title of another song ${where}`).not.toContain(other.title);
  const length = lengthText(songs[open].seconds);
  expect(text, `the open song shows its length, ${length}, as the Song list shows it ${where}`).toMatch(new RegExp(`(?<![\\d:])${length}(?![\\d:])`));
  await expect(playheadOf(page), `the open song has one Playhead ${where}`).toHaveCount(1);
  expect((await playheadOf(page).innerText()).trim(), `the Playhead of the open song is at the start ${where}`).toMatch(/^0+:00(?:[.,]0+)?$/);
}

/** The operator saves the show with "Save as…" in Show file, and the file at `saved` holds `title`. */
async function saveShowAs(page: Page, saved: string, title: string) {
  await useLayout(page, "Outputs");
  const showFile = page.getByRole("region", { name: "Show file", exact: true });
  await showFile.getByRole("button", { name: "Save as…", exact: true }).click();
  await showFile.getByRole("textbox", { name: "New file on the engine", exact: true }).fill(saved);
  await showFile.getByRole("button", { name: "Save here", exact: true }).click();
  await expect(showFile.getByRole("textbox", { name: "New file on the engine", exact: true })).toHaveCount(0);
  await expect(showFile.getByRole("alert")).toHaveCount(0);
  await expect(showFile.getByRole("status")).toHaveText("Autosave on");
  await afterFile(saved, () => existsSync(saved) && readFileSync(saved, "utf8").includes(title)).toBe(true);
}

/** Opens the desk page again at `engine` and shows the layout Song. The page then reads the songs that the engine holds now. */
async function openSongs(page: Page, engine: string) {
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await expect(barOf(page).getByRole("button", { name: "Show", exact: true })).toBeVisible();
  expect(await barOf(page).getByRole("button", { name: "Song", exact: true }).count(), "the bar has the layout button Song").toBe(1);
  const song = barOf(page).getByRole("button", { name: "Song", exact: true });
  await song.click();
  await expect(song).toHaveAttribute("aria-pressed", "true");
  await checkLayout(page);
  await expect(songListOf(page)).toBeVisible();
}

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };

/** The debug mode of the output: the channels of universe 1 that are not 0. */
const litAt = async (engine: string): Promise<Lit> => litOf((await sent(engine, OUTPUT)).bytes);

/** The output with the rate 60 sends 60 frames each second: the time between 2 frames, in ms. */
const PERIOD = 1000 / 60;

type SongCue = { time: number; light: number; count: number; intensity: number };

/**
 * The 3 cues of the show of Purple Hat, each on other channels of universe 1. `time` is the song time of the cue in ms, and `light` and `count` are the lights of its fixture.
 * Cue 1 sets the Mover to 100%: 255 at its dimmers 1/6 and 1/14. Cue 2 sets the UV wash to 40%: 102 at 1/27. Cue 3 sets the Ball to 50%: 128 at its master dimmer 1/36.
 * `lit` is the output while the cue plays: a cue does not track (Q20), so each channel of the cue before it goes to the value below.
 */
const SONG_CUES: (SongCue & { lit: Lit })[] = [
  { time: 1000, light: 1, count: 3, intensity: 100, lit: { "1/6": 255, "1/14": 255, "1/21": 5 } },
  { time: 3000, light: 5, count: 1, intensity: 40, lit: { "1/21": 5, "1/27": 102 } },
  { time: 5000, light: 6, count: 1, intensity: 50, lit: { "1/21": 5, "1/36": 128 } },
];
const [CUE_1, CUE_2, CUE_3] = SONG_CUES;
/** The span from the time of Cue 2 to the time of Cue 3. A Playhead that runs for this span from a place after Cue 2 passes Cue 3. */
const CUE_2_TO_3 = CUE_3.time - CUE_2.time;
/** A place between the song times of Cue 1 and Cue 2, a place after the song time of Cue 3, and a place between the song times of Cue 2 and Cue 3. A time in the field Jump has whole seconds. */
const BETWEEN_1_AND_2 = (CUE_1.time + CUE_2.time) / 2;
const AFTER_CUE_3 = CUE_3.time + CUE_2_TO_3 / 2;
const BETWEEN_2_AND_3 = (CUE_2.time + CUE_3.time) / 2;
/** A span of the engine time that does not take a Playhead at the place BETWEEN_1_AND_2 to the song time of Cue 2. */
const NEAR_CUE_1 = (CUE_2.time - CUE_1.time) / 4;

/** The show of the song with the audio hash `song`, as the show file keeps it (A 168): each cue with its song time, and the cue as a row of `looks` holds it. */
const songShowOf = (song: string, cues: SongCue[] = SONG_CUES) => ({
  song,
  cues: cues.map(({ time, light, count, intensity }) => ({
    time,
    cue: { entries: [{ light, count, values: { intensity, colour: null, colour_palette: null, position: null, position_palette: null, gobos: [null, null, null] } }], fade_in: 0, hold: 0, note: "" },
  })),
});

/** Each new output of the fake DDP device `device` after the time `after`, in order, with the time of its first frame. A frame that does not change the output adds nothing. */
function changesAfter(frames: Frame[], device: string, after: number): { t: number; lit: Lit }[] {
  const changes: { t: number; lit: Lit }[] = [];
  for (const frame of frames) {
    if (frame.device !== device || timeOf(frame) <= after) continue;
    const lit = litOf(frame.channels);
    if (!isDeepStrictEqual(lit, changes.at(-1)?.lit)) changes.push({ t: timeOf(frame), lit });
  }
  return changes;
}

/** The Playhead of the open song in the picture of the engine, in ms. */
const playheadAt = async (engine: string) => (await query(engine)).open_song.playhead;

/** The time that the Playhead of the layout Song shows, in seconds: `m:ss`, with a fraction or none. */
async function shownSeconds(page: Page) {
  const text = (await playheadOf(page).innerText()).trim();
  const found = /^(\d+):([0-5]\d(?:[.,]\d+)?)$/.exec(text);
  expect(found, `the Playhead "${text}" is a time in minutes and seconds`).not.toBeNull();
  return Number(found![1]) * 60 + Number(found![2].replace(",", "."));
}

/**
 * Presses the button Play or Pause of the part Open song (A 168). The test fails at once when the part does not have both buttons.
 * Then Play shows the state of the Playhead: pressed while it runs, not pressed while it holds. So the engine has the press before the clock advances.
 */
async function pressTransport(page: Page, name: "Play" | "Pause") {
  const part = openSongOf(page);
  for (const each of ["Play", "Pause"]) expect(await part.getByRole("button", { name: each, exact: true }).count(), `the part Open song has the button ${each}`).toBe(1);
  await part.getByRole("button", { name, exact: true }).click();
  await expect(part.getByRole("button", { name: "Play", exact: true }), `after ${name}, Play shows that the Playhead ${name === "Play" ? "runs" : "holds"}`).toHaveAttribute("aria-pressed", String(name === "Play"));
}

/** The layout Song shows the Playhead at `ms` to a second: its text has whole seconds. */
const showsPlayheadNear = (page: Page, ms: number, where: string) =>
  afterEngine(async () => Math.abs((await shownSeconds(page)) - ms / 1000), { message: `the layout Song shows the Playhead at ${where}` }).toBeLessThanOrEqual(1);

/**
 * The operator types the time `ms` as `m:ss` in the field Jump of the part Open song and presses Enter (A 170). The test fails at once when the part does not have the field.
 */
async function jumpTo(page: Page, ms: number) {
  const field = openSongOf(page).getByRole("textbox", { name: "Jump", exact: true });
  expect(await field.count(), "the part Open song has the field Jump").toBe(1);
  await field.fill(lengthText(ms / 1000));
  await field.press("Enter");
}

/**
 * The outputs of the fake DDP device `device` in the frames after the time `after`, in order, where a frame that does not change the output adds nothing.
 * The first frame can still show `before`, the output of the place before the jump: it is not part of the jump, so it is left out.
 */
function outputsAfterJump(frames: Frame[], device: string, after: number, before: Lit): Lit[] {
  const outputs = changesAfter(frames, device, after).map(({ lit }) => lit);
  return isDeepStrictEqual(outputs[0], before) ? outputs.slice(1) : outputs;
}

/** A beat grid of a song as the picture and the show file hold it (SONG-GRID-SHAPE, A 187): the time of bar 1 and the beat period, both in ms from the start of the song. The period can have a fraction. */
type Grid = { bar_1_ms: number; period_ms: number };

/** The grids of a song by source (A 187). `null` is a source with no grid. */
type Grids = { virtualdj: Grid | null; analysis: Grid | null; tag: Grid | null };

/** The grid of the analysis of the test: bar 1 at the start, and a beat every 640 ms. A bar has 4 beats (A 172). */
const ANALYSIS: Grid = { bar_1_ms: 0, period_ms: 640 };
/** The grid of the BPM tag of the test, 128 BPM: its bar 1 and its beats are never at the place of the analysis grid. */
const TAG: Grid = { bar_1_ms: 100, period_ms: 468.75 };
/** The grid of VirtualDJ of the test: bar 1 is not at the start. */
const VIRTUALDJ: Grid = { bar_1_ms: 1100, period_ms: 500 };
const BAR_PERIOD = 4 * ANALYSIS.period_ms;

/** The time of each beat of `grid` in a song of `length` ms: bar 1, then a beat each period to the end of the song. */
const beatTimes = (grid: Grid, length: number) => Array.from({ length: Math.floor((length - grid.bar_1_ms) / grid.period_ms) + 1 }, (_, beat) => grid.bar_1_ms + beat * grid.period_ms);

/** The bar and the beat at the Playhead `ms`, as `bar.beat`: the beat of `grid` that began last, at or before `ms`. The first beat is bar 1, beat 1 (A 172). `ms` is not before bar 1. */
function barBeatAt(grid: Grid, ms: number) {
  expect(ms, "the place is not before bar 1 of the grid").toBeGreaterThanOrEqual(grid.bar_1_ms);
  const beat = Math.floor((ms - grid.bar_1_ms) / grid.period_ms);
  return `${Math.floor(beat / 4) + 1}.${(beat % 4) + 1}`;
}

/** No beat of `grid` is within one frame of the song time of a cue: a cue that snapped to a beat would start in another frame. */
function expectNoBeatAtCue(grid: Grid, length: number, source: string) {
  for (const { time } of SONG_CUES) expect(beatTimes(grid, length).every((beat) => Math.abs(beat - time) > PERIOD), `no beat of the ${source} grid is within one frame of the song time ${time} of a cue`).toBe(true);
}

/** The grids of each song of the engine in its picture, in the order of the Song list. A source with no grid is `null`. The picture holds no list `beats`. */
async function gridsOf(engine: string): Promise<Grids[]> {
  return (await query(engine)).songs.map((song) => {
    expect("beats" in song, "a song in the picture has no list of beats: the grids replace it").toBe(false);
    const found = (song as unknown as { grids?: Partial<Grids> }).grids;
    return { virtualdj: found?.virtualdj ?? null, analysis: found?.analysis ?? null, tag: found?.tag ?? null };
  });
}

/** The grids of a song of a show file, without the sources that have none. */
const fileGridsOf = (song: { grids?: Record<string, Grid | null> }) => Object.fromEntries(Object.entries(song.grids ?? {}).filter(([, grid]) => grid !== null));

/** A song with no grid in the picture. */
const NO_GRIDS: Grids = { virtualdj: null, analysis: null, tag: null };

const barBeatOf = (page: Page) => openSongOf(page).getByLabel("Bar . Beat", { exact: true });

/** The bar and the beat that the layout Song shows, as `bar.beat`. A text with no bar and no beat comes back as it is, so that the failure shows it. */
async function shownBarBeat(page: Page) {
  const text = (await barBeatOf(page).innerText()).trim();
  const found = /(?<![\d:.])(\d+)\.([1-4])(?![\d:.])/.exec(text);
  return found === null ? `no bar and beat in "${text}"` : `${found[1]}.${found[2]}`;
}

/**
 * The part Open song shows the bar and the beat `expected` while the Playhead is at `ms`, in its element "Bar . Beat". The element is not the Playhead timer, it is not in the timer,
 * and it comes after the timer: the time stays first, and the timer has only the time as `m:ss`. The test fails at once when the part does not have the element.
 */
async function checkBarBeat(page: Page, expected: string, ms: number, where: string) {
  expect(await barBeatOf(page).count(), `the part Open song has one element Bar . Beat ${where}`).toBe(1);
  await afterEngine(() => shownBarBeat(page), { message: `the layout Song shows the bar and the beat ${where}` }).toBe(expected);
  await showsPlayheadNear(page, ms, where);
  expect((await playheadOf(page).innerText()).trim(), `the Playhead timer has only the time ${where}`).toMatch(/^\d+:[0-5]\d$/);
  const order = await playheadOf(page).evaluate((timer) => {
    const readout = timer.closest("[aria-label='Open song']")?.querySelector("[aria-label='Bar . Beat']");
    if (!readout) return "none";
    return timer.contains(readout) ? "inside the timer" : timer.compareDocumentPosition(readout) & Node.DOCUMENT_POSITION_FOLLOWING ? "after the timer" : "before the timer";
  });
  expect(order, `the element Bar . Beat stands outside the Playhead timer, after it ${where}`).toBe("after the timer");
}

/**
 * For each place `[ms, barBeat, lit]`: a jump while Pause holds the Playhead holds it exactly at the typed place, the element Bar . Beat reads `barBeat`, the beat that began last there (not the nearest beat),
 * and the debug mode of the output shows `lit`, the cue at that place, as with no beat grid.
 */
async function checkPlaces(page: Page, rig: { engine: string; clock: Clock }, places: [number, string, Lit][], where: string) {
  for (const [ms, barBeat, lit] of places) {
    const place = lengthText(ms / 1000);
    await jumpTo(page, ms);
    await rig.clock.advance(NEAR_CUE_1);
    expect(await playheadAt(rig.engine), `Pause holds the Playhead at the typed place ${place} ${where}`).toBe(ms);
    await checkBarBeat(page, barBeat, ms, `at the typed place ${place} ${where}`);
    expect(await litAt(rig.engine), `the output at ${place} is the cue at that place ${where}`).toEqual(lit);
  }
}

/** The part Open song shows no bar and no beat: its element Bar . Beat is not there, or it has no bar and beat. */
async function expectNoBarBeat(page: Page, where: string) {
  // One read: an element that goes between two reads would stop the test.
  const shown = await barBeatOf(page).allInnerTexts();
  expect(shown.every((text) => !/\d\.\d/.test(text)), `the part Open song shows no bar and no beat ${where}`).toBe(true);
}

/** The load that the engine reports for the Playhead (A 173, A 184): the count of the frames in which the Playhead ran, from its `Summary`. */
type PlayheadLoad = { count: number };

/** The load report of the engine for the Playhead in its picture: `null` while the Playhead has not run. */
async function playheadLoadOf(engine: string): Promise<PlayheadLoad | null> {
  const playhead = (await loadPartsOf(engine)).playhead;
  return playhead === null ? null : { count: playhead.count };
}

const loadOf = (page: Page) => openSongOf(page).getByLabel("Load", { exact: true });

/** The count of each part of the Load line, `null` for a part that the line does not show. */
type LoadCounts = { playhead: number | null; playhead_error: number | null; audio_hash: number | null };

/**
 * The Load that the layout Song shows (A 184): for each part that has run, its name ("Playhead", "Playhead error", "Audio hash"), then Count, Median, 95th percentile and Worst in this order, each time as `<n> ns`.
 * It gives the count of each part and reads no time. A part with no such text comes back as a text, so that the failure shows it.
 */
async function shownLoad(page: Page): Promise<LoadCounts | string> {
  const text = (await loadOf(page).innerText()).trim();
  const parts = [
    { key: "playhead", name: "Playhead" },
    { key: "playhead_error", name: "Playhead error" },
    { key: "audio_hash", name: "Audio hash" },
  ] as const;
  const places = parts.map((part) => ({ ...part, at: text.search(new RegExp(`(?<!\\w)${part.name}(?! error|\\w)`)) })).filter(({ at }) => at >= 0).sort((a, b) => a.at - b.at);
  const shown: LoadCounts = { playhead: null, playhead_error: null, audio_hash: null };
  for (const [index, { key, name, at }] of places.entries()) {
    const part = text.slice(at, places[index + 1]?.at);
    const found = /Count\D*?(\d+)[^]*?Median\D*?\d+\s*ns(?![a-z])[^]*?95th percentile\D*?\d+\s*ns(?![a-z])[^]*?Worst\D*?\d+\s*ns(?![a-z])/i.exec(part);
    if (found === null) return `the part ${name} has no Count, Median, 95th percentile and Worst, each time in ns, in "${part}"`;
    shown[key] = Number(found[1]);
  }
  return shown;
}

/**
 * The element "Load" stands in the part Open song, outside the Playhead timer and outside the element Bar . Beat, and it shows `expected` (A 184): the count of each part, `null` for a part that it does not show.
 * The engine reports it: the page shows the count of the engine, and no time is read.
 */
async function checkLoadLine(page: Page, expected: LoadCounts, where: string) {
  await afterEngine(() => loadOf(page).count(), { message: `the part Open song shows one element Load ${where}` }).toBe(1);
  await afterEngine(() => shownLoad(page), { message: `the layout Song shows the load that the engine reports ${where}` }).toEqual(expected);
  expect((await playheadOf(page).innerText()).trim(), `the Playhead timer has only the time ${where}`).toMatch(/^\d+:[0-5]\d$/);
  const place = await loadOf(page).evaluate((load) => {
    if (load.closest("[role='timer']")) return "inside the timer";
    if (load.closest("[aria-label='Bar . Beat']")) return "inside the element Bar . Beat";
    return load.closest("[aria-label='Open song']") ? "in the part Open song" : "outside the part Open song";
  });
  expect(place, `the element Load stands in the part Open song, outside the Playhead timer and the element Bar . Beat ${where}`).toBe("in the part Open song");
}

/**
 * The engine reports a load for the Playhead, and the part Open song shows the same count in its element "Load" (A 173, A 184), with the count of the audio hashes and of the errors of the Playhead when the engine has some.
 * The test fails at once when the engine reports none. It gives back the report. It reads no number of time or speed.
 */
async function checkLoad(page: Page, engine: string, where: string): Promise<PlayheadLoad> {
  const report = await playheadLoadOf(engine);
  expect(report, `the engine reports a load for the Playhead ${where}`).not.toBeNull();
  const { count } = report!;
  expect(Number.isInteger(count) && count >= 0, `the report has a whole number for the count of the frames ${where}`).toBe(true);
  const { playhead_error, audio_hash } = await loadPartsOf(engine);
  await checkLoadLine(page, { playhead: count, playhead_error: playhead_error?.count ?? null, audio_hash: audio_hash?.count ?? null }, where);
  return { count };
}

/**
 * The request `Load` on `/api` and `GET /load` answer the same JSON (A 185): `{ "Load": { outputs, playhead, playhead_error, audio_hash } }`. The Summary of the Playhead, of its error and of the audio hash have the counts of `expected`,
 * `null` for a part that has not run. The row of the output `OUTPUT` has its lateness and its press, each `null` or a Summary, and its lateness is a Summary when `running`: the output has sent frames.
 * The test reads counts and the shape of the times, and no time.
 */
async function checkApiLoad(engine: string, expected: LoadCounts, running: boolean, where: string) {
  const answered = await fetch(`http://${engine}/load`);
  expect(answered.status, `GET /load answers 200 ${where}`).toBe(200);
  const answers = { "the request Load": (await request(engine, "Load" as unknown as Request)) as unknown, "GET /load": (await answered.json()) as unknown };
  for (const [name, answer] of Object.entries(answers)) {
    const load = (answer as { Load?: { playhead?: unknown; playhead_error?: unknown; audio_hash?: unknown; outputs?: Array<{ output?: number; lateness?: unknown; press?: unknown }> } } | null)?.Load;
    expect(load, `${name} answers with the key Load ${where}: ${JSON.stringify(answer)}`).toBeDefined();
    expect(summaryOf(load!.playhead, `${name}: playhead`)?.count ?? null, `the count of the Playhead in ${name} ${where}`).toBe(expected.playhead);
    expect(summaryOf(load!.playhead_error, `${name}: playhead_error`)?.count ?? null, `the count of the error of the Playhead in ${name} ${where}`).toBe(expected.playhead_error);
    expect(summaryOf(load!.audio_hash, `${name}: audio_hash`)?.count ?? null, `the count of the audio hash in ${name} ${where}`).toBe(expected.audio_hash);
    const row = load!.outputs?.find(({ output }) => output === OUTPUT);
    expect(row, `${name} has a row for the output ${OUTPUT} ${where}`).toBeDefined();
    expect(["lateness", "press"].every((key) => key in row!), `the row of the output has its lateness and its press ${where}`).toBe(true);
    const lateness = summaryOf(row!.lateness, `${name}: the lateness of the output`);
    summaryOf(row!.press, `${name}: the press latency of the output`);
    if (running) expect(lateness, `the output sent frames, so ${name} has its lateness ${where}`).not.toBeNull();
  }
}

/** The switch PERFORM in the transport of the part Open song: a button that shows pressed, or a switch that shows checked. */
const performOf = (page: Page) => openSongOf(page).getByRole("button", { name: "PERFORM", exact: true }).or(openSongOf(page).getByRole("switch", { name: "PERFORM", exact: true }));

/** Whether PERFORM is on, as the switch shows it: `true` or `false`. A switch with no state comes back as it is, so that the failure shows it. */
async function performState(page: Page) {
  const state = (await performOf(page).getAttribute("aria-pressed")) ?? (await performOf(page).getAttribute("aria-checked"));
  return state ?? "no state: the switch PERFORM has no aria-pressed and no aria-checked";
}

/** The state "Waiting for the song" in the part Open song. */
const waitingOf = (page: Page) => openSongOf(page).getByText("Waiting for the song");

/** Play shows "Play" while PERFORM is off and "Automatic" while it is on: the button of the transport with the name of one of the 2 texts. */
const playOf = (page: Page) => openSongOf(page).getByRole("button", { name: /^(Play|Automatic)$/ });

/** The reason that the key line gives for a press that PERFORM stops (A 175). */
const reasonOf = (page: Page) => page.getByText(/The Playhead follows VirtualDJ/i);

/** The operator presses PERFORM and the engine has the new state: the switch shows `on`. The test fails at once when the part has no such switch. */
async function pressPerform(page: Page, on: boolean) {
  expect(await performOf(page).count(), "the part Open song has the switch PERFORM in its transport").toBe(1);
  await performOf(page).click();
  await afterEngine(() => performState(page), { message: `after a press on PERFORM, the switch shows PERFORM ${on ? "on" : "off"}` }).toBe(String(on));
}

/**
 * The operator presses Play, Pause or the field Jump while PERFORM is on: a press on the button, or a time in the field with Enter. The control is there, and it may be off (aria-disabled,
 * with its reason under it): the press is a real press that the control takes or ignores, so it does not wait for the control to be enabled. The test fails at once when a control is not there.
 */
async function pressWhilePerform(page: Page, name: "Play" | "Pause" | "Jump", place: number) {
  const part = openSongOf(page);
  const control = name === "Jump" ? part.getByRole("textbox", { name: "Jump", exact: true }) : name === "Play" ? playOf(page) : part.getByRole("button", { name: "Pause", exact: true });
  expect(await control.count(), `the part Open song has the ${name === "Jump" ? "field" : "button"} ${name} while PERFORM is on`).toBe(1);
  if (name === "Jump") {
    await control.fill(lengthText(place / 1000), { force: true });
    await control.press("Enter");
  } else {
    await control.click({ force: true });
  }
}

test("The operator opens the layout Song and sees the Song list. A folder adds each audio file once: a file of a folder with the same audio hash as a song of the list is not added again, also from another folder and after the show file opens again. The show file keeps the list. A drop of 2 files on the Song list adds the new song and not the copy of a song of the list, also after save and open. A press on a song opens it in the layout Song, with its title, its length and its playhead at the start, and the output does not change. A show file with the show of Purple Hat under its audio hash opens: Play runs the playhead of a copy with other tags on the engine time, and the output plays each cue of the show at its song time in order; Pause holds the playhead and the output, and Play runs on from there; a song with other audio has no show; the show file keeps the show after Save as, and the desk that opens it plays the same output. A time that the operator types in the field Jump moves the playhead there at once, back over Cue 3 and Cue 2 to a place after Cue 1, and forward over Cue 2 to a place after Cue 3: the output is the cue at the new place in each frame, no frame shows Cue 2, the playhead runs on while Play runs it, and a jump while Pause holds it keeps the playhead at the new place with the output of its cue. A show file with the grids of the copy of Purple Hat opens, an analysis grid and a BPM tag grid: the part Open song shows the bar and the beat of the analysis grid in an element outside and after the Playhead timer, as the beat that began last at the Playhead, at the start, at typed places while Pause holds the playhead, and after Play ran it on a bar; a song with no grid shows none; the output of each cue and its frame are the same as with no beat grid, and the grids move no playhead. Save as keeps both grids and no list of beats, and the desk that opens the saved file holds the same grids and reads the same bar and beat at the same places. A show file with all 3 grids on one song, 2 grids on a second, the BPM tag grid alone on a third, and the old list of beats on a fourth opens: each song with grids shows the bar and the beat of the first grid in the order VirtualDJ, the analysis, the BPM tag, from bar 1 and the period of that grid, and the song with the old list of beats has no grid and shows none. The engine reports the load of the playhead: it has none before Play, Play adds frames to it, a playhead that Pause holds adds none and keeps the report, a song that opens resets nothing, and the part Open song shows the numbers of the engine in its element Load, also after the page opens again; the output of each cue is the same as without the report. The switch PERFORM is off at first. A press on it turns it on while Pause holds the playhead: the part Open song shows Waiting for the song and Play shows Automatic, and a press on Play, Pause or Jump, while the engine time runs, moves no playhead and changes no output, and the reason shows; the engine holds the state, so a page that opens again shows it; a second press turns PERFORM off, and the state and the reason go, the playhead holds at its place, and Play runs it on again: the output plays Cue 2 and Cue 3 in order. The load of the engine is a Summary for each part: the part Open song shows the count of the audio hashes in its element Load while a song is open and the playhead has not run, a folder that adds a hash adds 1 to the count, the request Load and GET /load answer the Summary of the playhead, of the audio hash and of each output", { tag: ["@SONG-ADD-FOLDER", "@SONG-TITLE-LENGTH", "@SONG-DROP", "@SONG-OPEN", "@SONG-PLAY-RUN", "@SONG-JUMP", "@SONG-BAR-BEAT", "@SONG-PLAYHEAD-LOAD", "@SONG-PERFORM", "@LOAD-SUMMARY", "@SONG-GRID-SHAPE"] }, async ({ page, engine, openShow, reopen, network }, testInfo) => {
  test.slow();
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    // The test folder: the 3 songs, a copy of Purple Hat with other tags, and a file that is not audio. A second folder: a copy of Cola with other tags.
    const folder = testInfo.outputPath("songs");
    const other = testInfo.outputPath("more-songs");
    mkdirSync(folder, { recursive: true });
    mkdirSync(other, { recursive: true });
    for (const name of [PURPLE_HAT, COLA, DEEP_CONTROL]) copyFileSync(join(MUSIC, name), join(folder, name));
    copyWithOtherTags(PURPLE_HAT, folder, "Sofi Tukker - Purple Hat (copy with other tags).mp3");
    writeFileSync(join(folder, "notes.txt"), "This file is not audio.\n");
    copyWithOtherTags(COLA, other, "CamelPhat - Cola (second copy with other tags).mp3");

    // The output sends universe 1 of the garage rig, and the operator sets the Mover to full in Programmer.
    expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    await openSongs(page, engine);
    await moverToFull(page, engine);

    /** Each message in which the desk says that it did not read the data of a song yet. */
    const stillReads: string[] = [];
    page.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => String(payload).includes('"data":"Reading"') && stillReads.push(String(payload).slice(0, 100))));

    // The layout Song has its button in the bar, after Stage. Its Song list has the button Add folder, and no song: the garage rig is an old show file with no list.
    await openSongs(page, engine);
    const addFolderButton = songListOf(page).getByRole("button", { name: "Add folder", exact: true });
    expect(await addFolderButton.count(), "the Song list has the button Add folder").toBe(1);
    await expect(addFolderButton).toBeEnabled();
    await expect(songsOf(page)).toHaveCount(0);

    // Add the test folder: 3 songs show in the Song list, each one once. The copy with other tags and the file that is not audio are not songs.
    // The engine reads each of the 4 audio files once.
    const hashesBefore = await hashesOf(engine);
    await addFolder(engine, folder);
    await moverAtFull(engine, "after Add folder of the test folder");
    await expect(songsOf(page)).toHaveCount(3);
    expect(stillReads, "a desk with no folder of song data never says that it still reads a song").toEqual([]);
    for (const title of TITLES) await expect(songsOf(page).filter({ hasText: title }), `the Song list has ${title} one time`).toHaveCount(1);
    expect((await hashesOf(engine)) - hashesBefore, "the engine hashed each of the 4 audio files").toBe(4);
    const listed = await songsOf(page).allInnerTexts();

    // Each list item reads the title of the tag of its song, not the name of its file, and the length of the song. The 3 songs have 3 different lengths.
    const songs = await readSongs(page);
    const lengths = lengthsOf(songs);
    expect(Object.keys(lengths).sort(), "the Song list shows the title in the tag of each song").toEqual([...TAG_TITLES].sort());
    for (const text of listed) expect(text, "the title is not the name of the file").not.toContain(".mp3");
    for (const title of TAG_TITLES) expect(lengths[title], `the length of ${title}`).toBeGreaterThan(0);
    expect(new Set(Object.values(lengths)).size, "the 3 songs have 3 different lengths").toBe(3);

    // The same folder again: the list stays as it is, and the engine reads no file: it has the hash of each file in its cache.
    await addFolder(engine, folder);
    await moverAtFull(engine, "after Add folder of the same folder");
    await openSongs(page, engine);
    await expect(songsOf(page), "the same folder adds no song").toHaveText(listed);
    expect((await hashesOf(engine)) - hashesBefore, "the same folder makes no new hash").toBe(4);

    // Another folder with a copy of Cola with other tags: the engine hashes the new file, and the list stays as it is.
    await addFolder(engine, other);
    await moverAtFull(engine, "after Add folder of the other folder");
    await openSongs(page, engine);
    await expect(songsOf(page), "a copy with other tags from another folder adds no song").toHaveText(listed);
    expect((await hashesOf(engine)) - hashesBefore, "the copy in the other folder has a hash of its own").toBe(5);

    // The operator saves the show with "Save as…" in Show file. The show file holds the 3 titles.
    await useLayout(page, "Outputs");
    const showFile = page.getByRole("region", { name: "Show file", exact: true });
    const saved = testInfo.outputPath("songs.bossylights");
    await showFile.getByRole("button", { name: "Save as…", exact: true }).click();
    await showFile.getByRole("textbox", { name: "New file on the engine", exact: true }).fill(saved);
    await showFile.getByRole("button", { name: "Save here", exact: true }).click();
    await expect(showFile.getByRole("textbox", { name: "New file on the engine", exact: true })).toHaveCount(0);
    await expect(showFile.getByRole("alert")).toHaveCount(0);
    await expect(showFile.getByRole("status")).toHaveText("Autosave on");
    await afterFile(saved, () => existsSync(saved) && TITLES.every((title) => readFileSync(saved, "utf8").includes(title))).toBe(true);
    await moverAtFull(engine, "after Save as");

    // The desk opens a copy of the saved show file in a new engine: the Song list has the same songs in the same order.
    // The show file keeps the output and no value of the programmer: the Mover is at rest, and the operator sets it to full again.
    const copy = testInfo.outputPath("songs-opened.bossylights");
    copyFileSync(saved, copy);
    const again = await openShow(copy);
    await afterEngine(() => levels(again), { message: "The new engine sends the output of the show file, with the Mover at rest" }).toEqual(levelsOf(0));
    await openSongs(page, again);
    await expect(songsOf(page), "the Song list after the show file opens again").toHaveText(listed);
    expect(await readSongs(page), "the titles and the lengths after the show file opens again").toEqual(songs);
    expect(await hashesOf(again), "the new engine reads no audio file to show the titles and the lengths").toBe(0);
    await moverToFull(page, again);

    // The show file keeps the audio hash of each song: the same folders add no song to the new engine, which has no hash in its cache.
    await addFolder(again, folder);
    await moverAtFull(again, "in the new engine after Add folder of the test folder");
    await addFolder(again, other);
    await moverAtFull(again, "in the new engine after Add folder of the other folder");
    await openSongs(page, again);
    await expect(songsOf(page), "the folders add no song after the show file opens again").toHaveText(listed);
    expect(await readSongs(page), "the folders change no title and no length after the show file opens again").toEqual(songs);

    // A new show file has no song. The folder `copies` has 3 files with the audio of the songs and other tags: a copy of Purple Hat with another title,
    // a copy of Cola with a tag that has no title, and a file with the audio of Purple Hat two times. The Song list reads the title of the tag, the name of the file when the tag has no title,
    // and for each copy the length of its original. The file with the audio two times is twice as long: the engine reads the length from the audio of the file.
    const copies = testInfo.outputPath("copies");
    mkdirSync(copies, { recursive: true });
    const OTHER_TITLE = "Purple Hat with other tags";
    const NO_TITLE_FILE = "2 Cola with no title.mp3";
    const TWICE_TITLE = "Purple Hat two times";
    writeFileSync(join(copies, "1 Purple Hat with other tags.mp3"), Buffer.concat([id3v2({ TIT2: OTHER_TITLE, TPE1: "Other artist" }), audioOf(PURPLE_HAT)]));
    writeFileSync(join(copies, NO_TITLE_FILE), Buffer.concat([id3v2({ TPE1: "Other artist" }), audioOf(COLA)]));
    writeFileSync(join(copies, "3 Purple Hat two times.mp3"), Buffer.concat([id3v2({ TIT2: TWICE_TITLE }), audioOf(PURPLE_HAT), audioOf(PURPLE_HAT)]));
    const fresh = testInfo.outputPath("fresh.bossylights");
    copyFileSync(GARAGE, fresh);
    const third = await openShow(fresh);
    expect(await send(third, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    await openSongs(page, third);
    await moverToFull(page, third);
    await openSongs(page, third);
    await expect(songsOf(page), "a new show file has no song").toHaveCount(0);
    const hashesThird = await hashesOf(third);
    await addFolder(third, copies);
    await moverAtFull(third, "in the third engine after Add folder of the copies");
    await expect(songsOf(page)).toHaveCount(3);
    expect((await hashesOf(third)) - hashesThird, "the engine hashed each of the 3 files once, and read its title and its length in the same read").toBe(3);
    const [changed, noTitle, twice] = await readSongs(page);
    expect(changed.title, "the title of the tag of the copy").toBe(OTHER_TITLE);
    expect(noTitle.title, "a file with no title shows the name of its file").toBe(NO_TITLE_FILE);
    expect(twice.title).toBe(TWICE_TITLE);
    expect(changed.seconds, "the copy of Purple Hat with other tags has the length of its original").toBe(lengths[TAG_TITLES[0]]);
    expect(noTitle.seconds, "the copy of Cola with no title has the length of its original").toBe(lengths[TAG_TITLES[1]]);
    expect(Math.abs(twice.seconds - 2 * lengths[TAG_TITLES[0]]), "the file with the audio two times is twice as long, to 2 seconds").toBeLessThanOrEqual(2);

    // The operator drops 2 files on the Song list of the third engine, which has 3 songs: a copy of Cola with other tags, and Deep Control, which the list has not.
    // The copy is not added again. Deep Control is one new song at the end of the list, with its title and its length. The engine hashes each of the 2 files once.
    await openSongs(page, third);
    const droppedFolder = testInfo.outputPath("dropped");
    mkdirSync(droppedFolder, { recursive: true });
    const COLA_DROPPED = "CamelPhat - Cola (dropped copy with other tags).mp3";
    copyWithOtherTags(COLA, droppedFolder, COLA_DROPPED);
    const dropped = [join(droppedFolder, COLA_DROPPED), join(MUSIC, DEEP_CONTROL)];
    const before = await readSongs(page);
    expect(before.map(({ title }) => title), "the Song list of the third engine before the drop").toEqual([OTHER_TITLE, NO_TITLE_FILE, TWICE_TITLE]);
    const hashesDrop = await hashesOf(third);
    await dropFiles(page, dropped);
    await afterPicture(third, ({ load }) => ((load as unknown as { audio_hash?: { count?: number } | null } | null)?.audio_hash?.count ?? 0) - hashesDrop, { message: "the engine hashed each of the 2 dropped files once" }).toBe(2);
    await expect(songsOf(page), "the drop adds one new song").toHaveCount(4);
    await moverAtFull(third, "after the drop");
    const after = [...before, { title: TAG_TITLES[2], seconds: lengths[TAG_TITLES[2]] }];
    expect(await readSongs(page), "the new song is at the end of the list, with its title and its length, and the copy of Cola is not added").toEqual(after);
    await openSongs(page, third);
    expect(await readSongs(page), "the drop adds nothing more").toEqual(after);

    // The operator saves the show and the desk opens a copy of it in a new engine: the Song list has the same 4 songs, and the engine reads no audio file to show them.
    const savedDrop = testInfo.outputPath("dropped.bossylights");
    await saveShowAs(page, savedDrop, TAG_TITLES[2]);
    await moverAtFull(third, "after Save as of the drop");
    const copyDrop = testInfo.outputPath("dropped-opened.bossylights");
    copyFileSync(savedDrop, copyDrop);
    const fourth = await openShow(copyDrop);
    await afterEngine(() => levels(fourth), { message: "The fourth engine sends the output of the show file, with the Mover at rest" }).toEqual(levelsOf(0));
    await openSongs(page, fourth);
    expect(await readSongs(page), "the Song list after the show file with the drop opens again").toEqual(after);
    expect(await hashesOf(fourth), "the fourth engine reads no audio file to show the titles and the lengths").toBe(0);
    await moverToFull(page, fourth);

    // The same drop on the fourth engine: the engine hashes the copy of Cola, and the list keeps its 4 songs. The show file keeps the audio hash of each song.
    await openSongs(page, fourth);
    const hashesFourth = await hashesOf(fourth);
    await dropFiles(page, dropped);
    await afterEngine(async () => (await hashesOf(fourth)) - hashesFourth, { message: "the engine hashed the dropped copy of Cola" }).toBeGreaterThanOrEqual(1);
    await moverAtFull(fourth, "in the fourth engine after the drop");
    await openSongs(page, fourth);
    expect(await readSongs(page), "the same drop adds no song after the show file opens again").toEqual(after);

    // SONG-OPEN: no song is open at first. A press on a song opens it: the layout Song shows its title, its length and its Playhead at the start, and the Song list stays as it is.
    // A press on another song replaces the open song, and a press on the open song keeps it. Opening a song plays nothing: the output keeps the Mover at full.
    await openSongs(page, fourth);
    await expect(playheadOf(page), "no song is open at first: the layout Song shows no Playhead").toHaveCount(0);
    for (const [press, index] of [1, 3, 0, 0].entries()) {
      await songsOf(page).nth(index).click();
      await checkOpenSong(page, after, index, `after press ${press + 1} on the song ${after[index].title}`);
      await expect(barOf(page).getByRole("button", { name: "Song", exact: true }), "a press on a song keeps the layout Song").toHaveAttribute("aria-pressed", "true");
      await checkLayout(page);
      await moverAtFull(fourth, `after press ${press + 1} on the song ${after[index].title}`);
      expect(await readSongs(page), "a press on a song changes no title and no length of the Song list").toEqual(after);
    }

    // LOAD-SUMMARY: the song at place 0 is open, and the Playhead has not run in the fourth engine. The element Load shows the Audio hash with the count of the hashes that the engine made
    // (the 2 dropped files), and no Playhead. A folder with 1 new file adds 1 hash to the engine and 1 to the count in the line, with no new load of the page, and it adds no song.
    const hashesOpen = await hashesOf(fourth);
    expect(hashesOpen - hashesFourth, "the engine made the hashes of the dropped files").toBeGreaterThanOrEqual(1);
    expect(await playheadLoadOf(fourth), "the Playhead has not run in the fourth engine").toBeNull();
    await checkLoadLine(page, { playhead: null, playhead_error: null, audio_hash: hashesOpen }, "in the fourth engine with a song open, before the Playhead ran");
    await addFolder(fourth, other);
    await moverAtFull(fourth, "after Add folder of the other folder with a song open");
    expect((await hashesOf(fourth)) - hashesOpen, "the file of the other folder has a hash of its own").toBe(1);
    await checkLoadLine(page, { playhead: null, playhead_error: null, audio_hash: hashesOpen + 1 }, "after Add folder of the other folder with a song open");
    expect(await readSongs(page), "the copy of Cola with other tags adds no song").toEqual(after);
    // The request Load and GET /load answer the count of the Audio hash, no Playhead, and a row for the output of the show file.
    await checkApiLoad(fourth, { playhead: null, playhead_error: null, audio_hash: hashesOpen + 1 }, false, "in the fourth engine");

    // The engine holds the open song: the desk page opens again and shows the same open song, with the Playhead at the start.
    await openSongs(page, fourth);
    await checkOpenSong(page, after, 0, "after the desk page opens again");
    await moverAtFull(fourth, "after the desk page opens again with an open song");
    expect(await readSongs(page), "the Song list after the desk page opens again with an open song").toEqual(after);

    // SONG-PLAY-RUN: the show file of the fourth engine gets the show of Purple Hat under the audio hash of Purple Hat with its first tags, which the first engine read.
    // The desk opens it in a fifth engine, with the output to a fake DDP device. Place 0 of its Song list is the copy of Purple Hat with another title: the same audio hash.
    // Purple Hat two times at place 2 has other audio.
    const purpleHat = (await query(engine)).songs.find(({ title }) => title === TAG_TITLES[0])?.hash ?? "";
    expect(purpleHat, "the audio hash of Purple Hat with its first tags").toMatch(/^[0-9a-f]{64}$/);
    const withShow = testInfo.outputPath("song-show.bossylights");
    writeFileSync(withShow, JSON.stringify({ ...JSON.parse(readFileSync(copyDrop, "utf8")), song_shows: [songShowOf(purpleHat)] }));
    const fifth = await reopen(withShow);
    expect((await query(fifth.engine)).show, "the fifth engine opens the show file with the show of Purple Hat").toBe("Kept");
    const device = await network.plug("Strip");
    await openSongs(page, fifth.engine);
    expect(await readSongs(page), "the Song list of the show file with the show of Purple Hat").toEqual(after);
    const fifthSongs = (await query(fifth.engine)).songs;
    expect({ title: fifthSongs[0].title, hash: fifthSongs[0].hash }, "the song at place 0 has other tags and the audio hash of Purple Hat").toEqual({ title: OTHER_TITLE, hash: purpleHat });
    expect(fifthSongs[2].hash, "Purple Hat two times has other audio").not.toBe(purpleHat);
    expect(await send(fifth.engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
    await afterEngine(() => litAt(fifth.engine), { message: "The fifth engine sends the output at rest" }).toEqual(REST);

    // Purple Hat two times has no show. Play runs its Playhead past the song time of Cue 3 of the show of Purple Hat, and each frame of the output stays at rest. Pause holds it.
    await songsOf(page).nth(2).click();
    await checkOpenSong(page, after, 2, "before Play of Purple Hat two times");
    const play = openSongOf(page).getByRole("button", { name: "Play", exact: true });
    expect(await play.count(), "the part Open song has the button Play").toBe(1);
    await expect(play, "a song that opens does not run").toHaveAttribute("aria-pressed", "false");
    // SONG-PLAYHEAD-LOAD: the Playhead has not run yet, so the engine reports no load for it and the part Open song shows no Load.
    expect(await playheadLoadOf(fifth.engine), "the engine reports no load for a Playhead that has not run").toBeNull();
    await expect(loadOf(page), "the part Open song shows no Load before the Playhead has run").toHaveCount(0);
    const noShow = await fifth.clock.now();
    await pressTransport(page, "Play");
    await checkLayout(page);
    await fifth.clock.advance(CUE_3.time + CUE_2_TO_3 / 2);
    expect(changesAfter(fifth.recording.read().frames, device.name, noShow).map(({ lit }) => lit), "the output stays at rest in each frame: Purple Hat two times has no show").toEqual([REST]);
    expect(await playheadAt(fifth.engine), "Play runs the Playhead of Purple Hat two times past the song time of Cue 3").toBeGreaterThan(CUE_3.time);
    // SONG-PLAYHEAD-LOAD: the Playhead ran, so the engine reports its load and the part Open song shows the same numbers, in a song with no show too.
    const ranNoShow = await checkLoad(page, fifth.engine, "after Play of Purple Hat two times");
    expect(ranNoShow.count, "the Playhead ran in at least 1 frame").toBeGreaterThan(0);
    await pressTransport(page, "Pause");
    expect(await litAt(fifth.engine), "the debug mode of the output after Pause of Purple Hat two times").toEqual(REST);
    const noShowLoad = await checkLoad(page, fifth.engine, "after Pause of Purple Hat two times");

    // Open the copy of Purple Hat with other tags: its Playhead is at the start, and the output is at rest. Play runs the Playhead to the middle between Cue 2 and Cue 3.
    // The output plays the cue at the Playhead, in order: at rest before Cue 1, then Cue 1, then Cue 2. A cue has no Fade in, so each change takes one frame.
    await songsOf(page).nth(0).click();
    await checkOpenSong(page, after, 0, "before Play of the copy of Purple Hat with other tags");
    expect(await litAt(fifth.engine), "opening the song with a show changes no output").toEqual(REST);
    // SONG-PLAYHEAD-LOAD: the load counts for the engine and not for a song: a song that opens neither adds a frame nor resets the report, and the part Open song shows it.
    expect(await checkLoad(page, fifth.engine, "after another song opens"), "opening a song changes no load of the Playhead").toEqual(noShowLoad);
    const played = await fifth.clock.now();
    await pressTransport(page, "Play");
    await fifth.clock.advance((CUE_2.time + CUE_3.time) / 2);
    expect(changesAfter(fifth.recording.read().frames, device.name, played).map(({ lit }) => lit), "the output plays each cue at the Playhead, in order").toEqual([REST, CUE_1.lit, CUE_2.lit]);
    expect(await litAt(fifth.engine), "the debug mode of the output shows Cue 2").toEqual(CUE_2.lit);
    // SONG-PLAYHEAD-LOAD: Play added frames to the load of the Playhead, and the page shows the report. The output of each cue is as the other steps read it: the load changes none.
    const ranLoad = await checkLoad(page, fifth.engine, "after Play of the copy of Purple Hat");
    expect(ranLoad.count, "Play adds to the count of the load of the Playhead").toBeGreaterThan(noShowLoad.count);

    // Pause: the Playhead holds between the song times of Cue 2 and Cue 3, and the layout Song shows it. The engine time then runs past the place of Cue 3:
    // the Playhead, its text in the layout Song and each frame of the output hold at Cue 2.
    await pressTransport(page, "Pause");
    const pausedLoad = await playheadLoadOf(fifth.engine);
    const held = await playheadAt(fifth.engine);
    expect(held, "Pause holds the Playhead at or after the song time of Cue 2, the cue that plays").toBeGreaterThanOrEqual(CUE_2.time);
    expect(held, "Pause holds the Playhead before the song time of Cue 3").toBeLessThan(CUE_3.time);
    await afterEngine(async () => Math.abs((await shownSeconds(page)) - held / 1000), { message: "the layout Song shows the Playhead in whole seconds" }).toBeLessThanOrEqual(1);
    const heldText = await playheadOf(page).innerText();
    const paused = await fifth.clock.now();
    await fifth.clock.advance(CUE_2_TO_3);
    expect(changesAfter(fifth.recording.read().frames, device.name, paused).map(({ lit }) => lit), "Pause holds the output at Cue 2 in each frame").toEqual([CUE_2.lit]);
    expect(await playheadAt(fifth.engine), "Pause holds the Playhead while the engine time runs").toBe(held);
    expect(await playheadOf(page).innerText(), "the layout Song shows the Playhead that holds").toBe(heldText);
    expect(await litAt(fifth.engine), "the debug mode of the output holds Cue 2").toEqual(CUE_2.lit);
    // SONG-PLAYHEAD-LOAD: while Pause holds the Playhead the engine time ran, and the Playhead ran in no frame: the report is the one that Pause left, in the engine and on the page.
    // The engine holds the report: the desk page opens again and shows the same numbers.
    const heldLoad = await checkLoad(page, fifth.engine, "while Pause holds the Playhead");
    expect(heldLoad, "the engine time ran while Pause held the Playhead, and the report is the one that Pause left").toEqual(pausedLoad);
    await openSongs(page, fifth.engine);
    expect(await checkLoad(page, fifth.engine, "after the desk page opens again"), "the page that opens again shows the report that the engine holds").toEqual(heldLoad);
    await fifth.clock.advance(CUE_2_TO_3);
    expect(await checkLoad(page, fifth.engine, "after the engine time ran again while Pause holds the Playhead"), "a Playhead that holds adds no frame to its load").toEqual(heldLoad);
    // LOAD-SUMMARY: the request Load and GET /load answer the Summary of the Playhead with the count that the picture has, no Audio hash (the fifth engine opened a show file and made no hash),
    // and the lateness of the output that sent frames.
    await checkApiLoad(fifth.engine, { playhead: heldLoad.count, playhead_error: null, audio_hash: null }, true, "in the fifth engine while Pause holds the Playhead");

    // Play again: the Playhead runs on from its place, so Cue 3 follows Cue 2. Pause holds it again.
    const resumed = await fifth.clock.now();
    await pressTransport(page, "Play");
    await fifth.clock.advance(CUE_2_TO_3);
    expect(changesAfter(fifth.recording.read().frames, device.name, resumed).map(({ lit }) => lit), "Play runs the Playhead on from its place: Cue 3 follows Cue 2").toEqual([CUE_2.lit, CUE_3.lit]);
    expect(await playheadAt(fifth.engine), "the Playhead runs on from its place past the song time of Cue 3").toBeGreaterThanOrEqual(CUE_3.time);
    expect(await litAt(fifth.engine), "the debug mode of the output shows Cue 3").toEqual(CUE_3.lit);
    // SONG-PLAYHEAD-LOAD: Play runs the Playhead on, so its load grows from the report that Pause held.
    const resumedLoad = await checkLoad(page, fifth.engine, "after Play ran the Playhead on");
    expect(resumedLoad.count, "Play again adds to the count of the load of the Playhead").toBeGreaterThan(heldLoad.count);
    await pressTransport(page, "Pause");

    // Save as: the show file keeps the show of Purple Hat under its audio hash, with the song time of each cue. The desk opens a copy in a sixth engine, with the output of the show file.
    const savedShow = testInfo.outputPath("song-show-saved.bossylights");
    await saveShowAs(page, savedShow, OTHER_TITLE);
    const kept = (JSON.parse(readFileSync(savedShow, "utf8")).song_shows ?? []) as Array<{ song: string; cues: Array<{ time: number }> }>;
    expect(kept.map(({ song, cues }) => ({ song, times: cues.map(({ time }) => time) })), "the show file keeps the show of Purple Hat under its audio hash").toEqual([{ song: purpleHat, times: SONG_CUES.map(({ time }) => time) }]);
    const savedCopy = testInfo.outputPath("song-show-opened.bossylights");
    copyFileSync(savedShow, savedCopy);
    const sixth = await reopen(savedCopy);
    expect((await query(sixth.engine)).show, "the sixth engine opens the saved show file").toBe("Kept");
    await afterEngine(() => litAt(sixth.engine), { message: "The sixth engine sends the output of the show file at rest" }).toEqual(REST);
    await openSongs(page, sixth.engine);
    expect(await readSongs(page), "the Song list after the show file with the show opens again").toEqual(after);

    // Open the copy of Purple Hat with other tags and press Play: the same output as in the fifth engine. Each cue starts in the frame where the Playhead reaches its song time:
    // the engine time from the start of Cue 1 to the start of each later cue is the span between their song times, to one frame. The tempo of the desk is 124 BPM at first,
    // and these spans are not whole beats or bars: a Playhead that moves by beats or bars starts Cue 2 and Cue 3 in other frames.
    await songsOf(page).nth(0).click();
    await checkOpenSong(page, after, 0, "in the sixth engine");
    const replayed = await sixth.clock.now();
    await pressTransport(page, "Play");
    await sixth.clock.advance(CUE_3.time + CUE_2_TO_3 / 2);
    const changes = changesAfter(sixth.recording.read().frames, device.name, replayed);
    expect(changes.map(({ lit }) => lit), "the show file keeps the show: the same output, each cue in order").toEqual([REST, CUE_1.lit, CUE_2.lit, CUE_3.lit]);
    for (const [at, cue] of [CUE_2, CUE_3].entries()) {
      const late = changes[at + 2].t - changes[1].t - (cue.time - CUE_1.time);
      expect(Math.abs(late), `Cue ${at + 2} starts where the Playhead reaches its song time, to one frame and 1 ms`).toBeLessThanOrEqual(PERIOD + 1);
    }
    expect(await litAt(sixth.engine), "the debug mode of the output in the sixth engine shows Cue 3").toEqual(CUE_3.lit);

    // SONG-JUMP: the Playhead of the sixth engine still runs, past the song time of Cue 3, and the output shows Cue 3.
    // First a jump back: the operator types a place between Cue 1 and Cue 2. The output goes from Cue 3 to Cue 1 and no frame shows Cue 2, the cue between the 2 places.
    // The Playhead takes the place at once and runs on from there, and the layout Song shows it.
    await expect(play, "the Playhead runs before the jump").toHaveAttribute("aria-pressed", "true");
    expect(await playheadAt(sixth.engine), "the Playhead runs past the song time of Cue 3 before the jump").toBeGreaterThan(CUE_3.time);
    const jumpedBack = await sixth.clock.now();
    await jumpTo(page, BETWEEN_1_AND_2);
    await checkLayout(page);
    await sixth.clock.advance(NEAR_CUE_1);
    expect(outputsAfterJump(sixth.recording.read().frames, device.name, jumpedBack, CUE_3.lit), "a jump back over Cue 3 and Cue 2 gives Cue 1 in each frame").toEqual([CUE_1.lit]);
    expect(await litAt(sixth.engine), "the debug mode of the output shows Cue 1 after the jump back").toEqual(CUE_1.lit);
    const backAt = await playheadAt(sixth.engine);
    expect(backAt, "the Playhead took the place of the jump back and ran on from there").toBeGreaterThanOrEqual(BETWEEN_1_AND_2);
    expect(backAt, "the Playhead is before the song time of Cue 2").toBeLessThan(CUE_2.time);
    await expect(play, "a jump keeps the Playhead running").toHaveAttribute("aria-pressed", "true");
    await showsPlayheadNear(page, backAt, "the place of the jump back");

    // Then a jump forward over Cue 2: the operator types a place after Cue 3. The output goes from Cue 1 to Cue 3, and Cue 2, the cue between the 2 places, does not play in any frame of the 2 jumps.
    const jumpedForward = await sixth.clock.now();
    await jumpTo(page, AFTER_CUE_3);
    await sixth.clock.advance(CUE_2_TO_3 / 2);
    const jumps = sixth.recording.read().frames;
    expect(outputsAfterJump(jumps, device.name, jumpedForward, CUE_1.lit), "a jump forward over Cue 2 gives Cue 3 in each frame").toEqual([CUE_3.lit]);
    expect(changesAfter(jumps, device.name, jumpedBack).map(({ lit }) => lit), "no frame of the 2 jumps shows Cue 2").not.toContainEqual(CUE_2.lit);
    expect(await litAt(sixth.engine), "the debug mode of the output shows Cue 3 after the jump forward").toEqual(CUE_3.lit);
    const forwardAt = await playheadAt(sixth.engine);
    expect(forwardAt, "the Playhead took the place of the jump forward and ran on from there").toBeGreaterThan(AFTER_CUE_3);
    await expect(play, "a jump forward keeps the Playhead running").toHaveAttribute("aria-pressed", "true");
    await showsPlayheadNear(page, forwardAt, "the place of the jump forward");

    // A jump while Pause holds the Playhead: the operator types a place between Cue 2 and Cue 3. The Playhead holds exactly there while the engine time runs,
    // and the output is Cue 2, the cue at that place. The Playhead and the output stay as they are.
    await pressTransport(page, "Pause");
    const jumpedPaused = await sixth.clock.now();
    await jumpTo(page, BETWEEN_2_AND_3);
    await sixth.clock.advance(CUE_2_TO_3);
    expect(outputsAfterJump(sixth.recording.read().frames, device.name, jumpedPaused, CUE_3.lit), "a jump while Pause holds the Playhead gives Cue 2 in each frame").toEqual([CUE_2.lit]);
    expect(await litAt(sixth.engine), "the debug mode of the output shows Cue 2 after the jump while Pause holds the Playhead").toEqual(CUE_2.lit);
    expect(await playheadAt(sixth.engine), "the Playhead holds at the typed place while the engine time runs").toBe(BETWEEN_2_AND_3);
    await expect(play, "a jump keeps the Playhead held").toHaveAttribute("aria-pressed", "false");
    await showsPlayheadNear(page, BETWEEN_2_AND_3, "the typed place");

    // SONG-BAR-BEAT, SONG-GRID-SHAPE: the show file gets the grids of the copy of Purple Hat with other tags (place 0 of the Song list): the grid of the analysis, with bar 1 at the start and a beat every 640 ms,
    // and the grid of the BPM tag, with another bar 1 and another period. The grids replace the list `beats`: the file has no list of beats. A song with no grid has no key `grids` or no grid in it.
    // No song time of a cue is on a beat of one of the grids, so a cue that snapped to a beat or to a bar would start in another frame. A seventh engine opens the show file, with the output of the show file.
    const beatShow = JSON.parse(readFileSync(savedCopy, "utf8"));
    expect(beatShow.songs[0].title, "the song at place 0 of the show file is the copy of Purple Hat with other tags").toBe(OTHER_TITLE);
    expectNoBeatAtCue(ANALYSIS, beatShow.songs[0].length, "analysis");
    expectNoBeatAtCue(TAG, beatShow.songs[0].length, "BPM tag");
    for (const song of beatShow.songs) delete song.beats;
    beatShow.songs[0].grids = { analysis: ANALYSIS, tag: TAG };
    const withGrids = testInfo.outputPath("song-grids.bossylights");
    writeFileSync(withGrids, JSON.stringify(beatShow));
    const seventh = await reopen(withGrids);
    expect((await query(seventh.engine)).show, "the seventh engine opens the show file with the grids").toBe("Kept");
    expect(await gridsOf(seventh.engine), "the engine holds the grids of the show file: only the copy of Purple Hat has grids, the analysis and the BPM tag, and none from VirtualDJ").toEqual([{ virtualdj: null, analysis: ANALYSIS, tag: TAG }, NO_GRIDS, NO_GRIDS, NO_GRIDS]);
    await afterEngine(() => litAt(seventh.engine), { message: "The seventh engine sends the output of the show file at rest" }).toEqual(REST);
    await openSongs(page, seventh.engine);
    expect(await readSongs(page), "the Song list after the show file with the grids opens").toEqual(after);

    // A song with no grid (place 1) shows no bar and no beat: the element is not there, or it has no bar and beat.
    await songsOf(page).nth(1).click();
    await checkOpenSong(page, after, 1, "in the seventh engine, for a song with no grid");
    await expectNoBarBeat(page, "for a song with no grid");

    // The copy of Purple Hat with its beats opens at the start: the Playhead reads 0:00, and the element Bar . Beat reads bar 1, beat 1. Opening plays nothing.
    await songsOf(page).nth(0).click();
    await checkOpenSong(page, after, 0, "before Play of the song with the beats");
    await checkBarBeat(page, "1.1", 0, "at the start of the song with the beats");
    expect(await litAt(seventh.engine), "opening the song with the beats changes no output").toEqual(REST);

    // Play runs the Playhead as in the sixth engine: the same output, each cue in order, and each cue starts in the frame where the Playhead reaches its song time, to one frame:
    // the beat grid moves no cue.
    const replayedGrid = await seventh.clock.now();
    await pressTransport(page, "Play");
    await checkLayout(page);
    await seventh.clock.advance(CUE_3.time + CUE_2_TO_3 / 2);
    const gridChanges = changesAfter(seventh.recording.read().frames, device.name, replayedGrid);
    expect(gridChanges.map(({ lit }) => lit), "with a beat grid the output plays the same cues in the same order as with no beat grid").toEqual(changes.map(({ lit }) => lit));
    for (const [at, cue] of [CUE_2, CUE_3].entries()) {
      const late = gridChanges[at + 2].t - gridChanges[1].t - (cue.time - CUE_1.time);
      expect(Math.abs(late), `with a beat grid Cue ${at + 2} starts where the Playhead reaches its song time, to one frame and 1 ms`).toBeLessThanOrEqual(PERIOD + 1);
    }
    expect(await litAt(seventh.engine), "the debug mode of the output in the seventh engine shows Cue 3").toEqual(CUE_3.lit);

    // Pause holds the Playhead past the song time of Cue 3: the layout Song shows the bar and the beat of that place, and the time first.
    await pressTransport(page, "Pause");
    const heldGrid = await playheadAt(seventh.engine);
    expect(heldGrid, "Play ran the Playhead past the song time of Cue 3").toBeGreaterThan(CUE_3.time);
    await checkBarBeat(page, barBeatAt(ANALYSIS, heldGrid), heldGrid, "after Play ran the Playhead past the song time of Cue 3");
    await checkLayout(page);

    // A jump while Pause holds the Playhead: the Playhead holds exactly at the typed place, the element reads the beat that began last there (not the nearest beat),
    // and the output is the cue at that place, as with no beat grid. The last place is the start of bar 126, on a beat.
    const PLACES: [number, string, Lit][] = [
      [2000, "1.4", CUE_1.lit],
      [4000, "2.3", CUE_2.lit],
      [7000, "3.3", CUE_3.lit],
      [60000, "24.2", CUE_3.lit],
      [320000, "126.1", CUE_3.lit],
      [150000, "59.3", CUE_3.lit],
    ];
    await checkPlaces(page, seventh, PLACES, "in the seventh engine");

    // Play runs the Playhead from 2:30 for one bar: the element follows the time to the next bar, 60.3, and the Playhead moves only by the time: it is not on a beat or a bar.
    await pressTransport(page, "Play");
    await seventh.clock.advance(BAR_PERIOD);
    await pressTransport(page, "Pause");
    const ranTo = await playheadAt(seventh.engine);
    expect(ranTo, "Play ran the Playhead on by the time that the engine ran").toBeGreaterThanOrEqual(150000 + BAR_PERIOD);
    expect(ranTo, "the Playhead is in the beat that began at 152320 ms").toBeLessThan(152960);
    await checkBarBeat(page, "60.3", ranTo, "after Play ran the Playhead from 2:30 for one bar");
    expect(await litAt(seventh.engine), "the debug mode of the output shows Cue 3 after the run").toEqual(CUE_3.lit);

    // SONG-PERFORM: Pause holds the Playhead at the typed place between Cue 1 and Cue 2, and the output is Cue 1. PERFORM is off: the transport has the switch, no state of PERFORM, Play, and no reason.
    await jumpTo(page, BETWEEN_1_AND_2);
    await seventh.clock.advance(NEAR_CUE_1);
    expect(await playheadAt(seventh.engine), "Pause holds the Playhead at the place between Cue 1 and Cue 2").toBe(BETWEEN_1_AND_2);
    expect(await litAt(seventh.engine), "the debug mode of the output shows Cue 1 at that place").toEqual(CUE_1.lit);
    expect(await performOf(page).count(), "the part Open song has the switch PERFORM in its transport").toBe(1);
    expect(await performState(page), "PERFORM is off at first").toBe("false");
    expect(await waitingOf(page).count(), "the part Open song does not show Waiting for the song while PERFORM is off").toBe(0);
    expect(await reasonOf(page).count(), "the page gives no reason while PERFORM is off").toBe(0);
    await expect(playOf(page), "Play shows Play while PERFORM is off").toContainText("Play");
    await expect(playOf(page), "Play does not show Automatic while PERFORM is off").not.toContainText("Automatic");

    // A press on PERFORM turns it on. The engine time runs on, and the Playhead and the output stay as they are: no deck plays the song. The transport shows Waiting for the song, and Play shows Automatic.
    await pressPerform(page, true);
    await afterEngine(() => waitingOf(page).count(), { message: "the part Open song shows Waiting for the song while PERFORM is on" }).toBe(1);
    await expect(playOf(page), "Play shows Automatic while PERFORM is on").toContainText("Automatic");
    await checkLayout(page);
    await seventh.clock.advance(NEAR_CUE_1);
    const performAt = await playheadAt(seventh.engine);
    expect(performAt, "PERFORM on moves no Playhead: Pause held it").toBe(BETWEEN_1_AND_2);
    const performLit = await litAt(seventh.engine);
    const performText = await playheadOf(page).innerText();

    // A press on Play: the engine time runs past the song times of Cue 2 and Cue 3, and the Playhead, its text and each frame of the output stay as they are. The page gives the reason.
    const performPlayed = await seventh.clock.now();
    await pressWhilePerform(page, "Play", 0);
    await seventh.clock.advance(CUE_3.time);
    await expect(reasonOf(page).first(), "a press on Play while PERFORM is on gives the reason").toBeVisible();
    await checkLayout(page);
    expect(await playheadAt(seventh.engine), "a press on Play while PERFORM is on moves no Playhead").toBe(performAt);
    expect(await playheadOf(page).innerText(), "the layout Song shows the Playhead that Play did not move").toBe(performText);
    expect(changesAfter(seventh.recording.read().frames, device.name, performPlayed).map(({ lit }) => lit), "a press on Play while PERFORM is on changes the output in no frame").toEqual([performLit]);
    expect(await playOf(page).getAttribute("aria-pressed"), "Play does not show that the Playhead runs").not.toBe("true");

    // A press on Pause: nothing moves, and the page gives the reason.
    const performPaused = await seventh.clock.now();
    await pressWhilePerform(page, "Pause", 0);
    await seventh.clock.advance(NEAR_CUE_1);
    await expect(reasonOf(page).first(), "a press on Pause while PERFORM is on gives the reason").toBeVisible();
    expect(await playheadAt(seventh.engine), "a press on Pause while PERFORM is on moves no Playhead").toBe(performAt);
    expect(changesAfter(seventh.recording.read().frames, device.name, performPaused).map(({ lit }) => lit), "a press on Pause while PERFORM is on changes the output in no frame").toEqual([performLit]);

    // A time in the field Jump, a place after Cue 3: the Playhead does not take it, the output shows no cue of that place, and the page gives the reason.
    const performJumped = await seventh.clock.now();
    await pressWhilePerform(page, "Jump", AFTER_CUE_3);
    await seventh.clock.advance(CUE_2_TO_3);
    await expect(reasonOf(page).first(), "a press on Jump while PERFORM is on gives the reason").toBeVisible();
    await checkLayout(page);
    expect(await playheadAt(seventh.engine), "a press on Jump while PERFORM is on moves no Playhead").toBe(performAt);
    expect(await playheadOf(page).innerText(), "the layout Song shows the Playhead that Jump did not move").toBe(performText);
    expect(changesAfter(seventh.recording.read().frames, device.name, performJumped).map(({ lit }) => lit), "a press on Jump while PERFORM is on changes the output in no frame").toEqual([performLit]);
    expect(await litAt(seventh.engine), "the debug mode of the output keeps its value after the 3 presses").toEqual(performLit);

    // The engine holds PERFORM: the desk page opens again and shows PERFORM on, Waiting for the song and Automatic, with the Playhead at the same place.
    await openSongs(page, seventh.engine);
    await afterEngine(() => performState(page), { message: "the page that opens again shows PERFORM on" }).toBe("true");
    await afterEngine(() => waitingOf(page).count(), { message: "the page that opens again shows Waiting for the song" }).toBe(1);
    await expect(playOf(page), "the page that opens again shows Play as Automatic").toContainText("Automatic");
    await expect(playheadOf(page), "the page that opens again shows the Playhead at the same place").toHaveText(performText);

    // A second press on PERFORM turns it off: the state and the reason are gone, Play shows Play again, and the Playhead holds at its place with the cue of the song there at the output.
    await pressPerform(page, false);
    await afterEngine(() => waitingOf(page).count(), { message: "the part Open song does not show Waiting for the song after the second press" }).toBe(0);
    await expect(playOf(page), "Play shows Play again after the second press").toContainText("Play");
    await expect(playOf(page), "Play does not show Automatic after the second press").not.toContainText("Automatic");
    await afterEngine(() => reasonOf(page).count(), { message: "the page gives no reason after the second press" }).toBe(0);
    await seventh.clock.advance(NEAR_CUE_1);
    expect(await playheadAt(seventh.engine), "PERFORM off holds the Playhead at its place while the engine time runs").toBe(performAt);
    await expect(playOf(page), "PERFORM off does not run the Playhead: Play is not pressed").toHaveAttribute("aria-pressed", "false");
    expect(await litAt(seventh.engine), "the debug mode of the output shows Cue 1, the cue at the Playhead").toEqual(CUE_1.lit);

    // Play runs the open song again from that place: the output plays Cue 2 and Cue 3 in order, and Cue 3 starts where the Playhead reaches its song time, to one frame.
    const performRan = await seventh.clock.now();
    await pressTransport(page, "Play");
    await seventh.clock.advance(CUE_3.time);
    const ran = changesAfter(seventh.recording.read().frames, device.name, performRan);
    expect(ran.map(({ lit }) => lit), "Play after PERFORM off plays the cues at the Playhead in order").toEqual([CUE_1.lit, CUE_2.lit, CUE_3.lit]);
    expect(Math.abs(ran[2].t - ran[1].t - CUE_2_TO_3), "Cue 3 starts where the Playhead reaches its song time after Cue 2, to one frame and 1 ms").toBeLessThanOrEqual(PERIOD + 1);
    expect(await playheadAt(seventh.engine), "Play runs the Playhead past the song time of Cue 3").toBeGreaterThan(CUE_3.time);
    expect(await litAt(seventh.engine), "the debug mode of the output shows Cue 3 after Play").toEqual(CUE_3.lit);
    await pressTransport(page, "Pause");

    // SONG-GRID-SHAPE: Save as keeps both grids of the copy of Purple Hat and no list of beats, and no grid for the other songs.
    const savedGrids = testInfo.outputPath("song-grids-saved.bossylights");
    await saveShowAs(page, savedGrids, OTHER_TITLE);
    const keptShow = JSON.parse(readFileSync(savedGrids, "utf8"));
    const keptSongs = keptShow.songs as Array<{ grids?: Record<string, Grid | null> }>;
    expect(keptSongs.map((song) => fileGridsOf(song)), "the show file keeps the analysis grid and the BPM tag grid of the copy of Purple Hat, and no grid of another song").toEqual([{ analysis: ANALYSIS, tag: TAG }, {}, {}, {}]);
    expect(keptSongs.map((song) => "beats" in song), "the show file keeps no list of beats").toEqual([false, false, false, false]);
    const gridsCopy = testInfo.outputPath("song-grids-opened.bossylights");
    copyFileSync(savedGrids, gridsCopy);

    // An eighth engine opens the saved file: it holds the same grids, the element Bar . Beat reads the analysis grid at the start, at the same typed places, and after Play ran one bar, and the output is the cue at each place.
    const eighth = await reopen(gridsCopy);
    expect((await query(eighth.engine)).show, "the eighth engine opens the saved show file").toBe("Kept");
    expect(await gridsOf(eighth.engine), "the engine that opens the saved file holds the same grids").toEqual([{ virtualdj: null, analysis: ANALYSIS, tag: TAG }, NO_GRIDS, NO_GRIDS, NO_GRIDS]);
    await afterEngine(() => litAt(eighth.engine), { message: "The eighth engine sends the output of the saved show file at rest" }).toEqual(REST);
    await openSongs(page, eighth.engine);
    expect(await readSongs(page), "the Song list after the saved show file opens").toEqual(after);
    await songsOf(page).nth(0).click();
    await checkOpenSong(page, after, 0, "in the eighth engine");
    await checkBarBeat(page, "1.1", 0, "at the start of the song with the saved grids");
    expect(await litAt(eighth.engine), "opening the song with the saved grids changes no output").toEqual(REST);
    // The show of a song starts with the first press on Play: Play and Pause start it, then each jump reads the cue at its place.
    await pressTransport(page, "Play");
    await pressTransport(page, "Pause");
    await checkPlaces(page, eighth, PLACES, "in the eighth engine");
    await pressTransport(page, "Play");
    await eighth.clock.advance(BAR_PERIOD);
    await pressTransport(page, "Pause");
    const ranEighth = await playheadAt(eighth.engine);
    expect(ranEighth, "Play ran the Playhead on by the time that the engine ran").toBeGreaterThanOrEqual(150000 + BAR_PERIOD);
    expect(ranEighth, "the Playhead is in the beat that began at 152320 ms").toBeLessThan(152960);
    await checkBarBeat(page, "60.3", ranEighth, "after Play ran the Playhead from 2:30 for one bar in the eighth engine");
    expect(await litAt(eighth.engine), "the debug mode of the output shows Cue 3 after the run in the eighth engine").toEqual(CUE_3.lit);

    // A ninth engine opens a show file with the first grid of each song in the order VirtualDJ, the analysis, the BPM tag (no UI selects a grid before PHASE-GRID). Song 0 has all 3 grids: its bar 1 is 1100 ms, not the start.
    // Song 1 has the analysis grid and the BPM tag grid, song 2 only the BPM tag grid (with a fraction in its period), and song 3 the old list `beats` (D3: it opens with no grid). Each place reads another bar and beat in each grid of a song.
    const SECOND_ANALYSIS: Grid = { bar_1_ms: 120, period_ms: 480 };
    const SECOND_TAG: Grid = { bar_1_ms: 40, period_ms: 500 };
    expectNoBeatAtCue(VIRTUALDJ, keptShow.songs[0].length, "VirtualDJ");
    const orderShow = JSON.parse(JSON.stringify(keptShow));
    orderShow.songs[0].grids = { virtualdj: VIRTUALDJ, analysis: ANALYSIS, tag: TAG };
    orderShow.songs[1].grids = { analysis: SECOND_ANALYSIS, tag: SECOND_TAG };
    orderShow.songs[2].grids = { tag: TAG };
    delete orderShow.songs[3].grids;
    orderShow.songs[3].beats = Array.from({ length: 500 }, (_, beat) => beat * ANALYSIS.period_ms);
    const withOrder = testInfo.outputPath("song-grids-order.bossylights");
    writeFileSync(withOrder, JSON.stringify(orderShow));
    const ninth = await reopen(withOrder);
    expect((await query(ninth.engine)).show, "the ninth engine opens the show file with grids of each source and the old list of beats").toBe("Kept");
    expect(await gridsOf(ninth.engine), "the engine holds the grids of each song, and no grid for the song with the old list of beats").toEqual([
      { virtualdj: VIRTUALDJ, analysis: ANALYSIS, tag: TAG },
      { virtualdj: null, analysis: SECOND_ANALYSIS, tag: SECOND_TAG },
      { virtualdj: null, analysis: null, tag: TAG },
      NO_GRIDS,
    ]);
    await afterEngine(() => litAt(ninth.engine), { message: "The ninth engine sends the output of the show file at rest" }).toEqual(REST);
    await openSongs(page, ninth.engine);
    expect(await readSongs(page), "the Song list after the show file with the grids of each source opens").toEqual(after);

    await songsOf(page).nth(1).click();
    await checkOpenSong(page, after, 1, "in the ninth engine, for the song with the analysis grid and the BPM tag grid");
    await checkPlaces(page, ninth, [[9000, "5.3", REST], [30000, "16.3", REST]], "of the analysis grid, the first of the 2 grids");
    await songsOf(page).nth(2).click();
    await checkOpenSong(page, after, 2, "in the ninth engine, for the song with only the BPM tag grid");
    await checkPlaces(page, ninth, [[12000, "7.2", REST], [20000, "11.3", REST]], "of the BPM tag grid, the only grid");
    await songsOf(page).nth(3).click();
    await checkOpenSong(page, after, 3, "in the ninth engine, for the song with the old list of beats");
    await jumpTo(page, 12000);
    await ninth.clock.advance(NEAR_CUE_1);
    expect(await playheadAt(ninth.engine), "Pause holds the Playhead at the typed place 0:12 in the song with the old list of beats").toBe(12000);
    await expectNoBarBeat(page, "for the song with the old list of beats: it has no grid");
    expect(await litAt(ninth.engine), "the output of a song with no show stays at rest").toEqual(REST);

    // Song 0 comes last: the songs before it have no show, so no cue of another song plays at the open.
    await songsOf(page).nth(0).click();
    await checkOpenSong(page, after, 0, "in the ninth engine, for the song with 3 grids");
    await pressTransport(page, "Play");
    await pressTransport(page, "Pause");
    await checkPlaces(page, ninth, [[2000, "1.2", CUE_1.lit], [7000, "3.4", CUE_3.lit], [61000, "30.4", CUE_3.lit]], "of the grid of VirtualDJ, the first in the order");
    // PHASE-GRID: a song with no song data takes the grid that is selected too.
    expect(await send(ninth.engine, { SelectGrid: { grid: "Tag" } }), "the engine selects a grid of the open song").toBe("Accepted");
    await checkPlaces(page, ninth, [[2000, "2.1", CUE_1.lit], [61000, "33.2", CUE_3.lit]], "of the BPM tag grid, which is selected");
  } finally {
    udp.close();
  }
});

// SONG-DATA (owner, 2026-12-23; harness/out/waves/PLAN.md): the desk makes no song analysis. It reads the analysis of the song and the corrections of Musicky and of
// Bossylights from the folder of its flag `--song-data`, again after each change. It writes one file there: Save writes the corrections of Bossylights (PHASE-SAVE). The test has its own folder.
// Each item of the Song list has a strip (role "img") with one span for each phase, whose word is in `data-word`. Open song has the group "Phases" with one text for each phase.
// The grid of the song data counts for Bar . Beat. The desk takes 12 ms off the beats of the analysis.

/** The audio hash of Purple Hat (`crates/song-fingerprint/tests/audio_hash.rs`, the same as `audioHash` of Musicky). */
const PURPLE_HASH = "7c6bb9dba129cd05698a70d600d8cb02fc2c45ae28458cbab12536f5267005fc";

/** Writes a file new beside its place and renames it there, as each program that writes the song data does. */
function writeNew(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.new`, text);
  renameSync(`${path}.new`, path);
}

/** The phases of an analysis, in the order of the song: the label, the bar where it starts, counted from 0, the confidence, and the first bar after it. With no such bar a phase ends where the next one starts. */
type Sections = [label: string, start_bar: number, confidence: number, end_bar?: number][];

/**
 * An analysis of a song of `length` seconds (`qlcplus-edm-final/3`): bar 1 at 1 s after the 12 ms, a bar of 2 s, and `sections`. By default Intro in bar 1, Drop in bar 2, Breakdown from bar 3 to the end.
 * `events` has each event with the bar at whose start it is, counted from 0. `energy` has the energy of the first bars: each other bar has 0.5.
 * With another `period` of a beat, in s, the grid has other bars from the same bar 1, and each time stays. `confidence` is the confidence in the grid.
 */
function analysisOf(length: number, schema = "qlcplus-edm-final/3", sections: Sections = [["intro", 0, 91], ["drop", 1, 50], ["breakdown", 2, 88]], events: [kind: string, bar: number][] = [], energy: number[] = [], period = 0.5, confidence = 93) {
  const bars = Math.floor((length - 1) / 2);
  /** How many bars of the grid a bar of 2 s has. */
  const bar = 0.5 / period;
  const section = (label: string, start: number, end: number, sure: number) => ({ label, start_bar: start * bar, end_bar: end * bar, start: 1.012 + 2 * start, end: 1.012 + 2 * end, confidence: sure });
  return JSON.stringify({
    schema,
    grid: { bpm: 60 / period, period, beats_per_bar: 4, first_downbeat: 1.012, confidence },
    sections: sections.map(([label, start_bar, sure, end_bar], at) => section(label, start_bar, end_bar ?? sections[at + 1]?.[1] ?? bars, sure)),
    events: events.map(([kind, bar]) => ({ kind, bar, time: 1.012 + 2 * bar })),
    bars: { energy: Array.from({ length: bars }, (_, bar) => energy[bar] ?? 0.5) },
  });
}

/** The corrections of `program` for Purple Hat: the part from 3 s to 5 s as `label`, and a grid when `first_downbeat` is given. */
const correctionsOf = (program: "musicky" | "bossylights", label: string, first_downbeat?: number) =>
  JSON.stringify({
    schema: "song-corrections/1",
    program,
    saved: "2026-12-23T07:31:00.000Z",
    song: { id: "0000000000000001", audio: PURPLE_HASH },
    ...(first_downbeat === undefined ? {} : { grid: { bpm: 120, period: 0.5, first_downbeat } }),
    sections: [{ start: 3, end: 5, label }],
  });

/** The raw analysis of the song data below `support` with the id `id`. */
const rawFile = (support: string, id: string) => join(support, "QLC+", "edm-analysis", `${id}.json`);

/** The analysis of a song of the Song list, and corrections with no part that name its audio: so the desk finds the analysis with no index. */
function writeData(support: string, id: string, song: { hash: string; length: number }) {
  writeNew(join(support, "QLC+", "edm-analysis", "final", `${id}.json`), analysisOf(song.length / 1000));
  writeNew(join(support, "Musicky", "corrections", id, "musicky.json"), JSON.stringify({ ...JSON.parse(correctionsOf("musicky", "drop")), song: { id, audio: song.hash }, sections: [] }));
}

/** What the picture holds as the song data of the song at `at` of the Song list: "None", "NewForm", "Unread", or `Read` with its phases. */
type SongData = string | { Read: { phases: unknown[] } };
const dataIn = (picture: unknown, at: number) => (picture as { songs: { data?: SongData }[] }).songs[at].data;
const phaseCountIn = (picture: unknown, at: number) => {
  const data = dataIn(picture, at);
  return typeof data === "object" ? data.Read.phases.length : data;
};

/** How many times the engine has read the song data: `load.song_data` counts each reading, also one that changes no song of the Song list. */
const readingsIn = (picture: unknown) => summaryOf((picture as { load: { song_data?: unknown } }).load.song_data, "load.song_data")?.count ?? 0;

/** Where the operator presses in the layout Song: the button Add folder, then Play, Pause, PERFORM and the field Jump of the open song, then each song of the Song list. A scroll does not count: each place is the one with each part that scrolls at its start. */
const pressPlacesOf = (page: Page) =>
  Promise.all(
    [
      songListOf(page).getByRole("button", { name: "Add folder", exact: true }),
      ...["Play", "Pause", "PERFORM"].map((name) => openSongOf(page).getByRole("button", { name, exact: true })),
      openSongOf(page).getByRole("textbox", { name: "Jump", exact: true }),
      ...TAG_TITLES.map((_, at) => songsOf(page).nth(at)),
    ].map((control) =>
      control.evaluate((element) => {
        let { top } = element.getBoundingClientRect();
        for (let part = element.parentElement; part; part = part.parentElement) top += part.scrollTop;
        return top;
      }),
    ),
  );

/**
 * The sound of the page (SONG-PLAY-AUDIO): the `audio` of the part Open song. It has no controls, so the operator only hears it. Its place is a time of the browser: the test
 * compares it with the Playhead or with the place before it, and never with a number.
 */
const soundOf = (page: Page) => page.locator("audio");

/**
 * The operator hears the song at a place from `from` to before `to`, in ms: the sound is not paused, not silent, and its place goes up from one event `timeupdate` to the next.
 * In virtual time the Playhead stands while the sound runs, so the page can set the sound back to the Playhead between 2 events.
 */
async function hearsSong(page: Page, where: string, from: number, to = Infinity) {
  for (const [property, value] of [["paused", false], ["muted", false], ["volume", 1]] as const) await expect(soundOf(page), `${where}, the page plays the sound`).toHaveJSProperty(property, value);
  await soundOf(page).evaluate(
    (audio: HTMLAudioElement, [from, to]) =>
      new Promise<void>((done, fail) => {
        let before = Infinity;
        const failed = () => fail(new Error(`the sound failed: ${audio.error?.message}`));
        const read = () => {
          const place = Math.round(audio.currentTime * 1000);
          if (!audio.paused && place >= from && place < to && place > before) {
            audio.removeEventListener("timeupdate", read);
            audio.removeEventListener("error", failed);
            done();
          }
          before = place;
        };
        if (audio.error) return failed();
        audio.addEventListener("error", failed);
        audio.addEventListener("timeupdate", read);
      }),
    [from, to] as const,
  );
}

/** The time that `speedAt` runs the Playhead, in whole ms: one frame, or two. */
const STEP = Math.ceil(PERIOD);

/**
 * The speed of the sound after the Playhead ran for `STEP`, when the sound is then `ahead` ms after the Playhead, or before it with a value below 0. The sound itself runs in the time of
 * the browser, so the page reads its place from the test here. The page can only read this place: a step to the Playhead is a fault of the page.
 */
async function speedAt(page: Page, engine: string, clock: Clock, ahead: number) {
  const place = (await playheadAt(engine)) + STEP + ahead;
  await soundOf(page).evaluate((audio: HTMLAudioElement, seconds) => void Object.defineProperty(audio, "currentTime", { configurable: true, get: () => seconds }), place / 1000);
  await clock.advance(STEP);
  await settled(page);
  return soundOf(page).evaluate((audio: HTMLAudioElement) => audio.playbackRate);
}

/** The operator hears nothing, and the sound of the page holds at the Playhead of the engine. */
async function soundHolds(page: Page, engine: string, where: string) {
  await expect(soundOf(page), `${where}, the page plays no sound`).toHaveJSProperty("paused", true);
  await expect(soundOf(page), `${where}, the sound holds at the Playhead`).toHaveJSProperty("currentTime", (await playheadAt(engine)) / 1000);
}

const timelineOf = (page: Page) => page.getByRole("region", { name: "Timeline", exact: true });
/** A row of the Timeline: a group with the name of the row. */
const rowOf = (page: Page, name: "Whole song" | "Time and Bar" | "Waveform" | "Phases" | "Cues" | "Analysis" | "Musicky" | "Events" | "Energy" | "Stems" | "Grids" | `Cue stack ${number}` | `${"Red" | "Blue" | "Side" | "Intensity" | "Colour" | "Group master"} of Heads` | `${"Red" | "Rose"} of Pair` | "Red of Mover" | "Grand Master" | "Blackout" | "Release all") => timelineOf(page).getByRole("group", { name, exact: true });
/** A phase or a cue on its row: a button that starts with its name. */
const blockOf = (row: Locator, name: string) => row.getByRole("button", { name: new RegExp(`^${name}\\b`) });
const boxOf = async (part: Locator) => (await part.boundingBox())!;
const middleOf = async (part: Locator) => {
  const { y, height } = await boxOf(part);
  return y + height / 2;
};
/** The time area of the rows while the whole song shows: from the start of the block `first` to the end of the block `last`. */
const laneOf = async (first: Locator, last: Locator) => {
  const [{ x }, end] = [await boxOf(first), await boxOf(last)];
  return { x, width: end.x + end.width - x };
};
/** The x of the line of the Playhead. It has no role: a screen reader hears the Playhead of Open song. */
const playheadX = async (page: Page) => {
  const { x, width } = await boxOf(timelineOf(page).locator(".timeline-playhead"));
  return x + width / 2;
};
/** Turns the wheel, or moves two fingers, at the point `x`, `y`. The page has the turn when this returns. */
async function wheelAt(page: Page, x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y);
  await page.mouse.wheel(dx, dy);
}
/** One turn of the wheel to zoom in, with Control down. */
async function zoomAt(page: Page, x: number, y: number) {
  await page.keyboard.down("Control");
  await wheelAt(page, x, y, 0, -60);
  await page.keyboard.up("Control");
}
/**
 * A pinch on the touchpad at `x`, as the app window gives it: WebKit has no wheel for it but a gesture, and each change has the whole scale since the start of the gesture.
 * The browser of this test has no gestures, so the test sends the events to the row.
 */
const pinchAt = (row: Locator, x: number, ...scales: number[]) =>
  row.evaluate(
    (lane, { x, scales }) => {
      const gesture = (type: string, scale: number) => lane.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x }), { scale }));
      gesture("gesturestart", 1);
      for (const scale of scales) gesture("gesturechange", scale);
      gesture("gestureend", scales.at(-1)!);
    },
    { x, scales },
  );
const near = (value: number, expected: number, by: number, message: string) => expect(Math.abs(value - expected), `${message}: ${value} is near ${expected}`).toBeLessThanOrEqual(by);
const waveformOf = (page: Page) => rowOf(page, "Waveform").getByRole("img", { name: "Waveform", exact: true });
/** The stems of a song, as the legend of the row Waveform names them. */
const STEMS = ["Kick", "Bass", "Instruments", "Vocal", "Hihat"] as const;
type Stem = (typeof STEMS)[number];
type Rgb = number[];

/**
 * The raw analysis (`qlcplus-edm-analysis/1`) of a song of `length` seconds, with the bars of `analysisOf`: each bar has the level 1 of the one stem that `stemOf` gives, or `NaN`
 * in each level when it gives none. Each peak is 1 and the last one is 2, so a column is half as high as the waveform.
 */
function rawOf(length: number, stemOf: (bar: number, bars: number) => Stem | undefined) {
  const count = Math.floor((length - 1) / 2);
  const stems = Array.from({ length: count }, (_, bar) => stemOf(bar, count));
  const level = (name: Stem) => stems.map((stem) => (stem === undefined ? "NaN" : Number(stem === name)));
  const levels = Object.fromEntries([...STEMS.map((name) => [name.toLowerCase(), level(name)]), ["loud", stems.map(() => 1)]]);
  const values = Array.from({ length: Math.floor(length * 20) }, () => 1).fill(2, -1);
  return JSON.stringify({ schema: "qlcplus-edm-analysis/1", title: "BaNaNa", bars: { start: stems.map((_, bar) => 1.012 + 2 * bar), levels }, peaks: { rate: 20, values } }).replaceAll('"NaN"', "NaN");
}

/** The pixels of `part` as the operator sees it, one for each CSS pixel: the page decodes the picture that the browser takes of it. */
async function pixelsOf(part: Locator) {
  const png = (await part.screenshot({ scale: "css" })).toString("base64");
  const { width, height, data } = await part.page().evaluate(async (png) => {
    const bytes = Uint8Array.from(atob(png), (byte) => byte.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    context.drawImage(image, 0, 0);
    return { width: image.width, height: image.height, data: Array.from(context.getImageData(0, 0, image.width, image.height).data) };
  }, png);
  return { width, height, at: (x: number, y: number): Rgb => data.slice(4 * (y * width + x), 4 * (y * width + x) + 3) };
}

const sameColour = (a: Rgb, b: Rgb) => a.every((value, channel) => Math.abs(value - b[channel]) <= 12);

/** The colour of each stem in the legend: the colour that most of its pixels with a colour have. The text and the ground of the desk are grey. */
async function legendOf(page: Page) {
  const colours: [Stem, Rgb][] = [];
  for (const name of STEMS) {
    const item = timelineOf(page).getByRole("listitem").filter({ hasText: new RegExp(`^${name}$`) });
    await expect(item, "the legend of the stems is in view").toBeInViewport({ ratio: 1 });
    const { width, height, at } = await pixelsOf(item);
    const counts = new Map<string, number>();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const rgb = at(x, y);
        if (Math.max(...rgb) - Math.min(...rgb) > 40) counts.set(rgb.join(), (counts.get(rgb.join()) ?? 0) + 1);
      }
    }
    const [most] = [...counts].sort((a, b) => b[1] - a[1]);
    expect(most, `the legend shows a colour for ${name}`).toBeDefined();
    const colour = most[0].split(",").map(Number);
    for (const [other, taken] of colours) expect(sameColour(colour, taken), `${name} and ${other} have 2 colours`).toBe(false);
    colours.push([name, colour]);
  }
  return colours;
}

/**
 * What the waveform shows on its middle line from the song time `from` to the song time `to`, where `xOf` gives the x of a song time on the page: the stems whose colour it has,
 * and whether it draws there at all, so that the middle line differs from the ground at the top.
 */
async function waveAt(page: Page, legend: [Stem, Rgb][], xOf: (ms: number) => number, from: number, to: number) {
  const { x } = await boxOf(waveformOf(page));
  const { width, height, at } = await pixelsOf(waveformOf(page));
  const [first, last] = [Math.ceil(xOf(from) - x - 0.5), Math.floor(xOf(to) - x - 0.5)];
  expect(first >= 0 && last < width && first <= last, `the song time ${from} ms to ${to} ms is in the waveform`).toBe(true);
  const columns = Array.from({ length: last - first + 1 }, (_, column) => first + column);
  const middle = columns.map((column) => at(column, Math.floor(height / 2)));
  return {
    stems: legend.filter(([, colour]) => middle.some((rgb) => sameColour(rgb, colour))).map(([name]) => name),
    drawn: columns.some((column, index) => !sameColour(middle[index], at(column, 0))),
  };
}
/** The right part of the bar of 2 s that starts at `start`, with no line of its start. */
const waveOfBar = (page: Page, legend: [Stem, Rgb][], xOf: (ms: number) => number, start: number) => waveAt(page, legend, xOf, start + 1200, start + 1900);

/** The x on the page of each song time, from the block or the strip of the Drop: it starts at 3 s and is `long` ms long. */
const scaleOf = async (drop: Locator, long = 2000) => {
  const { x, width } = await boxOf(drop);
  return (ms: number) => x + ((ms - 3000) / long) * width;
};

/** The waveform of Purple Hat: bar 1 has only a kick, bar 2 has no value, and bar 3 has only a vocal. */
async function checkStems(page: Page, legend: [Stem, Rgb][], drop: Locator, where: string) {
  const xOf = await scaleOf(drop);
  for (const [start, stems] of [[1000, ["Kick"]], [3000, []], [5000, ["Vocal"]]] as const) {
    expect(await waveOfBar(page, legend, xOf, start), `the waveform in the bar at ${start} ms ${where}`).toEqual({ stems, drawn: true });
  }
}

/**
 * What a drawing of the Timeline shows in the right part of the bar of 2 s that starts at `start`, where `xOf` gives the x of a song time on the page: for each stem whose colour it has,
 * the first and the last pixel row with that colour, and `height`, the most pixels of one column that differ from the pixel at its top, the ground.
 */
async function barIn(drawing: Locator, legend: [Stem, Rgb][], xOf: (ms: number) => number, start: number) {
  const { x } = await boxOf(drawing);
  const { width, height, at } = await pixelsOf(drawing);
  const [first, last] = [Math.ceil(xOf(start + 1200) - x - 0.5), Math.floor(xOf(start + 1900) - x - 0.5)];
  expect(first >= 0 && last < width && first <= last, `the bar at ${start} ms is in the drawing`).toBe(true);
  const stems: Partial<Record<Stem, { top: number; bottom: number }>> = {};
  let most = 0;
  for (let column = first; column <= last; column++) {
    let differ = 0;
    for (let y = 0; y < height; y++) {
      const rgb = at(column, y);
      if (!sameColour(rgb, at(column, 0))) differ++;
      const stem = legend.find(([, colour]) => sameColour(rgb, colour))?.[0];
      if (stem) stems[stem] = { top: Math.min(y, stems[stem]?.top ?? y), bottom: Math.max(y, stems[stem]?.bottom ?? y) };
    }
    most = Math.max(most, differ);
  }
  return { stems, height: most };
}

/**
 * The page draws `drawing` in an animation frame: its time runs only when the test advances the clock. The page asks for this frame when its observer of the size gives the size of the drawing.
 * The browser calls the observers in the order in which they came, so the page has the size when the observer of the test is called.
 */
async function drawn(page: Page, clock: Clock, drawing = waveformOf(page)) {
  await expect(drawing).toBeVisible();
  await drawing.evaluate((canvas) => new Promise<void>((sized) => new ResizeObserver((_, observer) => (observer.disconnect(), sized())).observe(canvas)));
  await clock.advance(STEP);
}

/** The line Load of the Timeline: the drawing of the waveform, as `loadPart` writes each part. */
const drawingOf = (page: Page) => timelineOf(page).getByRole("group", { name: "Load", exact: true });
const DRAWING = /^Drawing: Count (\d+), Median \d+ ns, 95th percentile \d+ ns, Worst \d+ ns$/;
const drawingsOf = async (page: Page) => Number(DRAWING.exec((await drawingOf(page).innerText()).trim())?.[1]);

/** The checkout of the branch main, also from the checkout of a batch: the log of the Load stays there. */
const mainCheckout = () => dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" }).trim());

const stripOf = (page: Page, at: number) => songsOf(page).nth(at).getByRole("img");
const wordsOf = (page: Page, at: number) => stripOf(page, at).locator("span").evaluateAll((spans) => spans.map((span) => span.getAttribute("data-word")));
const phasesOf = (page: Page) => openSongOf(page).getByRole("group", { name: "Phases", exact: true }).locator("span");
const NEW_FORM = "No phases. The song data has a new form. Update Bossylights.";
const UNREAD = "No phases. The desk cannot read the song data.";

// VDJ-DECKS (owner, 2026-12-23): the desk finds the song of a deck of VirtualDJ by the audio hash of the file of the deck, and the deck line in the Song list says what it found.
// A deck that has a song of the list gives the song its VirtualDJ grid, which wins over the grid of the song data. The test writes the song files, and `withPaths` puts their paths into the recording `eject`.

/** What a deck line says about its song. */
const ON_DECK = ["Open song", "In the Song list", "Not in the Song list", "The desk cannot read the song file", "Reading the song file", "No song"];

/** The line of the deck `deck` says `says` about its song, and no other text of ON_DECK. */
async function deckSays(page: Page, deck: number, says: string, where: string) {
  const line = songListOf(page).getByRole("group", { name: `Deck ${deck}`, exact: true });
  await expect(line.getByText(says, { exact: true }), `${where}, Deck ${deck} says ${says}`).toBeVisible();
  for (const other of ON_DECK.filter((text) => text !== says)) await expect(line.getByText(other, { exact: true }), `${where}, Deck ${deck} does not say ${other}`).toHaveCount(0);
}

// DECK-SHOWS (owner, 2026-12-17): the operator links a cue stack to the song of each deck, and the crossfader mixes the 2 shows while PERFORM is on.
const deckLineOf = (page: Page, deck: number) => songListOf(page).getByRole("group", { name: `Deck ${deck}`, exact: true });
const songLinkOf = (page: Page, deck: number) => deckLineOf(page, deck).getByRole("combobox", { name: /^Song link\b/ });
const numbered = (look: number) => new RegExp(`\\b${look}\\b`);

/** The operator picks `option` in the list Song link of the deck `deck`. */
async function pickSongLink(page: Page, deck: number, option: RegExp | "No cue stack") {
  await songLinkOf(page, deck).click();
  await deckLineOf(page, deck).getByRole("option", { name: option, exact: true }).click();
}

/** The line of each deck says "Show" with the level of its show in %, from deck 1 on. With `null` it says no level: the deck has no show that gives light. */
async function decksSayLevels(page: Page, levels: (number | null)[], where: string) {
  for (const [at, level] of levels.entries()) await expect(deckLineOf(page, at + 1).getByText(/^Show \d+ %$/), `the level on the line of deck ${at + 1} ${where}`).toHaveText(level === null ? [] : [`Show ${level} %`]);
}

/** Running has the cue stack of each of `shows` and no other. Each one says its deck, or none with `null`, and its level in % where the test gives one. */
async function runningHas(page: Page, shows: { look: number; deck: number | null; level?: number }[], where: string) {
  const rows = page.getByRole("region", { name: "Running", exact: true }).getByRole("listitem");
  await expect(rows, `the cue stacks in Running ${where}`).toHaveCount(shows.length);
  for (const { look, deck, level } of shows) {
    const row = rows.filter({ hasText: new RegExp(`Cue stack ${look}(?!\\d)`) });
    if (deck === null) await expect(row, `Cue stack ${look} in Running has no deck ${where}`).not.toHaveText(/Deck \d/);
    else await expect(row, `the deck of Cue stack ${look} in Running ${where}`).toHaveText(new RegExp(`Deck ${deck}(?!\\d)`));
    if (level !== undefined) await expect(row, `the level of Cue stack ${look} in Running ${where}`).toHaveText(new RegExp(`Show ${level} %`));
  }
}

/** The line of Why for a part of the show of `song`: its level and its cue stack and cue as `part`, on for `on` ms in the time of the song. */
const partLine = (song: string, part: string, reason: string, on: number): Source => ({ source: part, reason, on, by: song });

/** The operator reads the shows of deck 1 and deck 2 in Decks and in Running, where the cue stack 1 is on deck 1 and the cue stack 2 on deck 2. A show at the level 0 is not in Running. */
async function deskReads(page: Page, levels: (number | null)[], where: string) {
  await decksSayLevels(page, levels, where);
  await runningHas(page, levels.flatMap((level, at) => (level ? [{ look: at + 1, deck: at + 1, level }] : [])), where);
}

/**
 * The operator selects `channel` of universe 1 in the layout Patch. Why then names the song of the show that gives the channel its value, its cue stack and its cue.
 * With `null` no show gives the value.
 */
async function whyNames(page: Page, channel: string, fixture: string, show: { song: string; look: number; cue: number } | null, where: string) {
  await useLayout(page, "Patch");
  await page.getByRole("region", { name: "Patch" }).getByRole("grid", { name: "Universe 1", exact: true }).getByRole("gridcell", { name: channel, exact: true }).click();
  const why = page.getByRole("region", { name: "Why", exact: true });
  const lines = { Channel: channel, Fixture: fixture, ...(show && { Song: show.song, Level: "This song, Whole song", "Cue stack": `Cue stack ${show.look}`, Cue: `Cue ${show.cue}` }) };
  for (const [label, text] of Object.entries(lines)) await expect(why.getByLabel(label, { exact: true }), `the line ${label} of Why for ${channel} ${where}`).toHaveText(text);
  await expect(why.getByRole("term"), `the lines of Why for ${channel} ${where}`).toHaveText(Object.keys(lines));
  if (show === null) await expect(why.getByText("No cue stack and no programmer value controls this channel.", { exact: true }), `Why for ${channel} ${where}`).toHaveCount(1);
}

/** The open song of a picture: its place in the Song list, its Playhead, and the deck that it follows. */
type OpenSong = { song: number | null; playhead: number; runs: boolean; follows: { deck: number } | null };

/** The open song of each picture that the page gets from now on, in order (STATE-DESIGN). Call it before the page connects. */
function openSongsSeen(page: Page): OpenSong[] {
  const seen: OpenSong[] = [];
  page.on("websocket", (socket) =>
    socket.on("framereceived", ({ payload }) => {
      if (!String(payload).startsWith('{"Changed"')) return;
      const { open_song } = (JSON.parse(String(payload)) as { Changed: { open_song?: OpenSong } }).Changed;
      if (open_song) seen.push(open_song);
    }),
  );
  return seen;
}

/** How often a test opens another song. The engine can send a picture between the press and its next frame, but it does not do so each time. */
const OFTEN = 8;

async function showSongLayout(page: Page) {
  const song = barOf(page).getByRole("button", { name: "Song", exact: true });
  await song.click();
  await expect(song).toHaveAttribute("aria-pressed", "true");
}

/** VirtualDJ sends the recording `lines` one frame after now. The result has the lines at the engine time, and `sendTo` sends them up to the line `line`. */
async function playRecording(engine: string, clock: Clock, lines: RecordedBytes[]) {
  const shift = (await clock.now()) + STEP - lines[0].time;
  const placed = lines.map((line) => ({ ...line, time: line.time + shift }));
  let given = 0;
  const sendTo = async (line: number) => {
    for (const { time, bytes } of placed.slice(given, line)) await giveOs2l(engine, bytes, time);
    given = line;
    await clock.advance(Math.ceil(placed[line - 1].time + STEP - (await clock.now())));
  };
  return { lines: placed, sendTo };
}

/** The controls of the transport of the open song: Play, Pause, PERFORM and Jump. */
const transportOf = (page: Page) => [playOf(page), openSongOf(page).getByRole("button", { name: "Pause", exact: true }), performOf(page), openSongOf(page).getByRole("textbox", { name: "Jump", exact: true })];
const transportPlaces = (page: Page) => Promise.all(transportOf(page).map(boxOf));

/** VirtualDJ sends the values `values` of its decks, and the desk has them after 2 frames. */
const deckReports = (engine: string, clock: Clock) => async (values: Record<string, string | number>) => {
  await giveOs2l(engine, reports(values), (await clock.now()) + STEP);
  await clock.advance(2 * STEP);
};

// SONG-PLAY-AUDIO (owner answer orch19-p11, 2026-12-19): while PERFORM is off, Play also plays the file of the open song, so the operator edits by ear. The page plays it, from
// `GET /song/<audio hash>` of the engine, with one `audio` that stays in each layout. The Playhead of the engine leads. Only the page whose press on Play started the Playhead sounds, until the Playhead holds.

/** The reason in the Song list when the page cannot play the file of the open song. */
const NO_SOUND = "The desk cannot play the file of the song, so you hear no sound.";

// SONG-SHOW-PLAYS (owner; harness/out/waves/PLAN.md, SONG-SHOW): the show file has cue stacks and a hit for each phase label in the key `phases`, and a row of `song_shows` has the cue stacks of This song
// in `stacks`. A song with phases plays them from the first press on Play. A cue stack in a song has no clock of its own: its time is the time from the start of its phase to the Playhead,
// so a jump into a phase gives the same light as a run into it. A hit plays one pass from the start of its phase and wins over the cue stacks. Execute wins over the show of the song, also on Low.

/** The phases of the 3 songs: Intro to 0:03, Drop to 0:07, Breakdown to 0:09, Drop to 0:13 with a confidence of 50, which plays as each other, and Outro to the end. */
const PHASES: Sections = [["intro", 0, 91], ["drop", 1, 93], ["breakdown", 3, 88], ["drop", 4, 50], ["outro", 6, 90]];

/** The start of the first Drop in ms: bar 1 is at 1 s, and a bar has 2 s. */
const DROP_START = 1000 + 2000 * PHASES[1][1];
/** The Hold of each of the 2 cues of the hit, in ms. */
const HIT_HOLD = 500;

/** The Mover, and each other value and time of a cue as the show file has them. */
const moverCue = (values: object, times: { fade_in?: number; hold: number }, more: { entries?: object[]; channels?: object[] } = {}) => ({
  ...more,
  entries: [{ light: 1, count: 3, values }, ...(more.entries ?? [])],
  fade_in: 0,
  note: "",
  ...times,
});
/** The Strobe has no dimmer. Its cue has an intensity and a channel value for its Red (1/81), and an intensity does not change a channel value. */
const STROBE = { entries: [{ light: 17, count: 1, values: { intensity: 40 } }], channels: [{ fixture: 5, channel: 1, count: 1, value: 200 }] };

/** The cue stacks of the show file, by number, each with its cues. */
const PHASE_LOOKS = [
  // Cue stack 1, for each Drop: the Mover at 100% in 2 positions, and the Strobe. Cue 2 starts 2 s after Cue 1 and goes to its position in a Fade in of 2 s.
  { look: 1, cue: moverCue({ intensity: 100, position: { pan: 50, tilt: 30 } }, { hold: 2 }, STROBE) },
  { look: 1, cue: moverCue({ intensity: 100, position: { pan: 100, tilt: 60 } }, { fade_in: 2, hold: 2 }, STROBE) },
  // Cue stack 2 has only the colour red.
  { look: 2, cue: moverCue({ colour: { red: 100, green: 0, blue: 0 } }, { hold: 1 }) },
  // Cue stack 3, the hit: the Mover at 40% for half a second, then at 20% for half a second.
  { look: 3, cue: moverCue({ intensity: 40 }, { hold: HIT_HOLD / 1000 }) },
  { look: 3, cue: moverCue({ intensity: 20 }, { hold: HIT_HOLD / 1000 }) },
  // Cue stack 4 has a button in Execute and the priority level Low: the Mover at 20%.
  { look: 4, cue: moverCue({ intensity: 20 }, { hold: 1 }) },
  // Cue stack 5, for each Buildup, has 2 cues in a loop and a Fade out: the Mover at 100%, then at 40%, each for 1 s.
  { look: 5, cue: moverCue({ intensity: 100 }, { hold: 1 }) },
  { look: 5, cue: moverCue({ intensity: 40 }, { hold: 1 }) },
].map((row) => ({ ...row, name: `Cue stack ${row.look}` }));

const mover = (level: number, [pan, panFine, tilt, tiltFine]: number[]): Lit => ({ "1/1": pan, "1/2": panFine, "1/3": tilt, "1/4": tiltFine, "1/6": level, "1/14": level, "1/21": 5, "1/81": 200 });
/** The channel of Pan and of Tilt, each with its fine channel. */
const FINE: Record<string, string> = { "1/1": "1/2", "1/3": "1/4" };
/** Cue stack 1 in Cue 1, and 3 s after its start, when its Cue 2 is in the middle of its Fade in. */
const MIDDLE = DROP_START + 3000;
const DROP_CUE_1 = mover(255, [23, 180, 40, 108]);
const DROP_MIDDLE = mover(255, [35, 142, 60, 162]);
/** Cue stack 1 after the Fade in of its Cue 2. */
const DROP_CUE_2 = mover(255, [47, 104, 80, 215]);
/** Cue stack 2 adds red: the colour wheel of the Spot at 1/8 and Red of the Wash at 1/16. */
const RED: Lit = { "1/8": 18, "1/16": 255 };
/** The Mover of `lit` at `level`: a hit, or Execute, wins over its intensity and over nothing else. */
const dimmed = (lit: Lit, level: number): Lit => ({ ...lit, "1/6": level, "1/14": level });

/** Two frames. The press on Pause takes one more, so the Playhead then holds 50 ms, 3 full frames, after a whole second. Two runs hold at the same place, to less than a ms. */
const TO_PAUSE = Math.ceil(2 * PERIOD);

/** The audio hash of Deep Control, as `PURPLE_HASH`. */
const DEEP_HASH = "23f12d8cdcb96f669281fcfd95d9410836d2f907c741c6dbab1956b81fa30764";
/** What the show file has for the phases: for each Buildup, Cue stack 5, and for each Drop, Cue stack 1 and the hit Cue stack 3. */
const PHASE_ROWS = [{ label: "Buildup", cue_stacks: [5], hit: [] as number[] }, { label: "Drop", cue_stacks: [1], hit: [3] }];
/** The Fade out of Cue stack 5 in seconds. */
const FADE_OUT = 2;
/** What the songs have for This phase only, for the second Drop. Purple Hat adds Cue stack 2 and has no hit there. Deep Control has Cue stack 2 instead of the show file. Cola has nothing. */
const SECOND_DROP = { One: { label: "Drop", number: 2 } };
const SONG_STACKS = [
  { song: PURPLE_HASH, cues: [], stacks: [{ of: SECOND_DROP, cue_stacks: [2], hit: [] as number[], instead: false }], grid: "Analysis" },
  { song: DEEP_HASH, cues: [], stacks: [{ of: SECOND_DROP, cue_stacks: [2], hit: null, instead: true }] },
];

/** The button of the cue stack `look` in the first row of Execute, at `column`, as the show file has it. `more` has its other settings. */
const buttonAt = (look: number, column: number, more: object = {}) => ({ look, page: 1, cell: [column, 1], columns: 1, rows: 1, press: "Toggle", held: "AtOnce", playback: "Button", start: "Now", ...more });

/**
 * A show file of the garage rig at `path` with the cue stacks `PHASE_LOOKS`, a button in Execute for each cue stack of `buttons`, from the left of the first row, and `parts`.
 * A button of `flash` plays its cue stack only while the operator holds it, and each other button starts or stops it.
 */
function phaseShow(path: string, buttons: number[], parts: object = {}, flash: number[] = []) {
  const execute = buttons.map((look, at) => buttonAt(look, at + 1, flash.includes(look) ? { press: "Flash" } : {}));
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(GARAGE, "utf8")), looks: PHASE_LOOKS, execute, ...parts }));
  return path;
}

/** The cues of Purple Hat in the show file of SONG-SHOW-CUES, in the order of their time: a cue of the first Drop that plays Cue stack 1, a cue with no phase, and a pinned cue of the Breakdown. */
const HEADS = [{ name: "Heads", members: [{ Fixture: { fixture: 1 } }] }];
/** An FX of a cue, at its full size: `kind` for the group `HEADS`, which is the Mover. */
const headsFx = (kind: object, speed: number) => ({ group: "Heads", kind, speed, size: 100 });
const TIMED_CUES = [
  { time: 3500, length: 1000, phase: { label: "Drop", number: 1, offset: 500 }, cue: { entries: [], refers_to: 1 } },
  { time: 4000, length: 300, cue: { ...moverCue({ intensity: 20 }, { hold: 1 }), note: "Mover low" } },
  { time: 8000, length: 500, phase: { label: "Breakdown", number: 1, offset: 1000 }, pinned: true, cue: { ...moverCue({ colour: { red: 100, green: 0, blue: 0 } }, { hold: 1 }), note: "Red" } },
  { time: 20_000, length: 3000, cue: { ...moverCue({ intensity: 100, position: { pan: 50, tilt: 30 } }, { hold: 1 }), fx: [headsFx({ Move: { shape: "Circle", width: 90, height: 50, turn: 0, spread: 0 } }, 25)], note: "Circle" } },
];
/** `PHASES` with the first Drop from 0:05 and the Breakdown from 0:09. */
const MOVED_PHASES: Sections = [["intro", 0, 91], ["drop", 2, 93], ["breakdown", 4, 88], ["drop", 5, 50], ["outro", 6, 90]];

const stackButtonOf = (page: Page, look: number) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^Cue stack ${look}\\b`) });

/** The buttons of the tool line of the Timeline that are there with each selected phase or cue, and that no new take moves. */
const NEW_CUES = ["Add a cue", "Record as cue"];
const LABELS = ["Intro", "Buildup", "Drop", "Breakdown", "Outro"].map((label, at) => `${label} Key ${at + 1}`);
const VIEW_TOOLS = ["Record live", "Actions", "Whole song", "Detail"];
/** The places of the buttons `names` of `timeline`. */
const placesOf = (timeline: Locator, names: string[]) => Promise.all(names.map((name) => boxOf(timeline.getByRole("button", { name: new RegExp(`^${name}\\b`) }))));

/** One pass of the hit: the place in Holds of its cues from the start of the Drop, the output there, and where that is. */
const HIT_PASS = [
  [0.5, dimmed(DROP_CUE_1, 102), "in Cue 1 of the hit"],
  [1.5, dimmed(DROP_CUE_1, 51), "in Cue 2 of the hit"],
  [2.5, DROP_CUE_1, "after the pass of the hit"],
] as const;

/** The 3 songs in the Song list of the layout Song, each with the analysis `PHASES`, and the output at a fake DDP device. It gives what a workflow of the show of the phases does with them. */
async function phaseSongs({ engine, page, clock, network, songData }: { engine: string; page: Page; clock: Clock; network: Network; songData: string | undefined }, testInfo: TestInfo) {
  const folder = testInfo.outputPath("songs");
  mkdirSync(folder, { recursive: true });
  for (const name of [PURPLE_HAT, COLA, DEEP_CONTROL]) copyFileSync(join(MUSIC, name), join(folder, name));
  expect((await query(engine)).show, "the engine opens the show file with cue stacks for the phases").toBe("Kept");

  const device = await network.plug("Strip");
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  await openSongs(page, engine);
  await addFolder(engine, folder);
  await expect(songsOf(page)).toHaveCount(3);
  const songs = (await query(engine)).songs as unknown as { title: string; hash: string; length: number }[];
  const [purple, cola, deep] = TAG_TITLES.map((title) => songs.findIndex((song) => song.title === title));
  expect([songs[purple].hash, songs[deep].hash], "the audio hashes of the songs that the show file names").toEqual([PURPLE_HASH, DEEP_HASH]);

  const analysisFolder = join(songData!, "QLC+", "edm-analysis");
  const analysed = [{ at: purple, name: PURPLE_HAT }, { at: cola, name: COLA }, { at: deep, name: DEEP_CONTROL }].map(({ at, name }, index) => ({ at, id: `000000000000000${index + 1}`, path: join(MUSIC, name) }));
  /** A program writes the analysis of the song at `at` of the Song list with `sections`, a beat of `period` s, and `confidence` in the grid. */
  const analyse = (at: number, sections: Sections, period?: number, confidence?: number) => writeNew(join(analysisFolder, "final", `${analysed.find((each) => each.at === at)!.id}.json`), analysisOf(songs[at].length / 1000, undefined, sections, [], [], period, confidence));
  for (const { at } of analysed) analyse(at, PHASES);
  writeNew(join(analysisFolder, "index.json"), JSON.stringify(Object.fromEntries(analysed.map(({ id, at, path }) => [id, { path, title: songs[at].title, duration: songs[at].length / 1000 }]))));
  await afterPicture(engine, (picture) => [purple, cola, deep].map((at) => phaseCountIn(picture, at))).toEqual([PHASES.length, PHASES.length, PHASES.length]);

  const outputIs = (lit: Lit, where: string) => afterEngine(() => litAt(engine), { message: `the output ${where}` }).toEqual(lit);
  /** The operator types the place `seconds` in Jump: the output there is `lit`. */
  const jumpGives = async (seconds: number, lit: Lit, where: string) => {
    await jumpTo(page, seconds * 1000);
    await afterEngine(() => playheadAt(engine)).toBe(seconds * 1000);
    await outputIs(lit, `after a jump to 0:${String(seconds).padStart(2, "0")}, ${where}`);
  };
  /** The operator opens the song at `at`. Its show plays from the first press on Play (A 168), and Pause holds the Playhead. */
  const openHeld = async (at: number) => {
    await songsOf(page).nth(at).click();
    await expect(openSongOf(page).locator("strong")).toHaveText(songs[at].title);
    await outputIs(REST, `after ${songs[at].title} opens`);
    await pressTransport(page, "Play");
    await pressTransport(page, "Pause");
  };
  /** The operator presses Play with the Playhead at `from` ms. The result runs the Playhead on to the place `to`. */
  const playFrom = async (from: number) => {
    await pressTransport(page, "Play");
    let reached = from;
    return async (to: number) => {
      await clock.advance(to - reached);
      reached = to;
    };
  };
    /** A run from 0:03, where no cue of `TIMED_CUES` plays: the output at each place of `places`, in ms. The Playhead holds after it. */
    const plays = async (places: [at: number, lit: Lit, where: string][]) => {
      await jumpGives(3, REST, "before the first cue");
      let from = 3000;
      for (const [at, lit, where] of places) {
        await (await playFrom(from))(at);
        await outputIs(lit, `at ${at} ms, ${where}`);
        await pressTransport(page, "Pause");
        from = at;
      }
    };
  /** The Playhead runs: the engine goes on until the Playhead is at `ms`, to a frame. */
  const runTo = async (ms: number) => clock.advance(ms - (await playheadAt(engine)));
  return { device, songs, purple, cola, deep, analyse, outputIs, jumpGives, openHeld, playFrom, plays, runTo };
}

/** The page gets no picture from `hold` to `free`, as on a slow connection. Then it gets one picture with all the changes. Each answer to a request of the page goes on. */
async function slowPictures(page: Page, engine: string) {
  let held = false;
  let toDesk = (_text: string) => {};
  await page.routeWebSocket(`ws://${engine}/api`, (desk) => {
    toDesk = (text) => desk.send(text);
    desk.connectToServer().onMessage((message) => {
      if (!held || !String(message).startsWith('{"Changed"')) desk.send(message);
    });
  });
  return {
    hold: () => { held = true; },
    free: async () => {
      held = false;
      toDesk(JSON.stringify({ Picture: await query(engine) }));
    },
  };
}

/** The LED Matrix line 1, in universe 2, and an FX of the script "Steps" on it. The script goes 1 of its 8 steps in a beat, and each step has its own level at the first pixel. */
const LINE_1 = 6;
const SCRIPT_FX = {
  group: "Line",
  kind: { Script: { file: "steps.js", colours: [[100, 0, 0], [0, 100, 0], [0, 0, 100], [0, 0, 0], [0, 0, 0]].map(([red, green, blue]) => ({ red, green, blue })), settings: {}, turn: "None", mirror: { horizontal: false, vertical: false, blend: "Flip" }, on_beat: null, white: "Rgb" } },
  speed: 100,
  size: 100,
};
const STEP_LEVELS = [56, 64, 72, 120, 128, 136, 184, 192];
/** A beat of Purple Hat in ms, at the BPM and the pitch that deck 1 tells in each recording. */
const PURPLE_BEAT = (60_000 * 0.98435921) / 126.00013;

/**
 * The script of `SCRIPT_FX` goes with the song in the output of `device`, and it plays from the song times `played` on. Its step belongs to the place in the song: the first step that starts gives the steps of all other places, also after each of `jumps`.
 * At a jump the last picture stays until the first one of the new place, so no frame is dark. A frame near the start of a step or at a jump can have one of 2 steps.
 */
function checkSteps(frames: Frame[], device: string, played: SongTime[], jumps: { time: number }[]) {
  const late = 4 * PERIOD;
  const drawn = frames
    .filter((frame) => frame.device === device && timeOf(frame) > played[0].time + late)
    .map((frame) => {
      const time = timeOf(frame);
      const last = played.filter((each) => each.time <= time).at(-1)!;
      return { time, place: last.ms + time - last.time, step: STEP_LEVELS.indexOf(Math.max(...frame.channels.slice(0, 4))) };
    });
  expect(drawn.filter(({ step }) => step < 0), "the frames with no step of the script").toEqual([]);
  const first = drawn.find(({ step }) => step !== drawn[0].step)!;
  const compared = drawn.flatMap(({ time, place, step }) => {
    const beats = (place - first.place) / PURPLE_BEAT;
    const near = Math.abs(beats - Math.round(beats)) < 0.1 || jumps.some((jump) => jump.time <= time && time < jump.time + late);
    return near ? [] : [{ time, place, step, wanted: (((first.step + Math.floor(beats)) % 8) + 8) % 8 }];
  });
  for (const [at, { time }] of jumps.entries()) {
    const next = jumps[at + 1]?.time ?? Infinity;
    expect(compared.filter((each) => each.time > time && each.time < next).length, `frames after the jump ${at + 1}`).toBeGreaterThan(0);
  }
  expect(compared.filter(({ step, wanted }) => step !== wanted), "the frames that do not show the step of their place in the song").toEqual([]);
}

/** The show of Purple Hat for SONG-FOLLOW: 100 cues of `CUE_SPAN` ms, the first at `FIRST_CUE` ms. Cue k sets the Mover to k %, so the output tells the cue. */
const FIRST_CUE = 29_300;
const CUE_SPAN = 500;
const FOLLOW_CUES = Array.from({ length: 100 }, (_, at) => ({ time: FIRST_CUE + at * CUE_SPAN, light: 1, count: 3, intensity: at + 1 }));

/** The place of the Playhead before PERFORM, in a cue: a show that gives light too early shows it. And a place in a later cue, where deck 1 plays after a recording. */
const HELD_AT = 35_000;
const PLAYS_AT = 60_000;

/** The place of deck 2 in Cola, in ms: each recording of 2 decks loads it there and does not play it. */
const COLA_AT = 30_718;

/** The number of the cue at the song time `ms`: 0 before the first cue. */
const cueAt = (ms: number) => Math.max(0, Math.floor((ms - FIRST_CUE) / CUE_SPAN) + 1);

/** The output with the Mover at the level `level`: the 2 dimmers have it. The level 0 is the output at rest. */
const moverAt = (level: number): Lit => (level === 0 ? REST : { ...REST, "1/6": level, "1/14": level });

/** The number of the cue that the output `lit` shows, which is the level of the Mover in %: 0 at rest, and -1 for an output that no cue gives. */
function cueIn(lit: Lit) {
  const level = lit["1/6"] ?? 0;
  return isDeepStrictEqual(lit, moverAt(level)) ? Math.round((100 * level) / 255) : -1;
}

/** `cues` with each run of one cue as one cue. */
const runsOf = (cues: number[]) => cues.filter((cue, at) => cue !== cues[at - 1]);

/** The cues that the output of `device` shows after the time `after`, in order. */
const cuesAfter = (frames: Frame[], device: string, after: number) => changesAfter(frames, device, after).map(({ lit }) => cueIn(lit));

/**
 * From rest, the output of `device` after the time `from` shows the cues of the song times `reported`, in their order: no cue comes twice, and no cue between 2 places of a jump plays.
 * A song time from before the deck plays gives no light: the show starts with the first run of the Playhead.
 * And each frame shows the cue of the song times that the deck reported in the last 2 frames. A frame near the start or the end of a cue, and a frame at a jump, has more than one cue there: only the order counts.
 */
function checkCues(frames: Frame[], device: string, from: number, reported: SongTime[]) {
  const cueOf = ({ ms, started }: SongTime, off = 0) => (started ? cueAt(ms + off) : 0);
  expect(cuesAfter(frames, device, from), "the output shows the cues of the reported song times, each one time and in their order").toEqual(runsOf([0, ...reported.map((each) => cueOf(each))]));
  const compared = frames
    .filter((frame) => frame.device === device && timeOf(frame) > from)
    .flatMap((frame) => {
      const last = reported.filter(({ time }) => time <= timeOf(frame) && time > timeOf(frame) - 2 * PERIOD);
      const cues = new Set(last.flatMap((each) => [cueOf(each, -CUE_SPAN / 5), cueOf(each, CUE_SPAN / 5)]));
      return cues.size === 1 ? [{ line: last[0].line, cue: [...cues][0], shown: cueIn(litOf(frame.channels)) }] : [];
    });
  expect(compared.length, "frames inside a cue").toBeGreaterThan(0);
  expect(compared.filter(({ cue, shown }) => cue !== shown), "the frames that do not show the cue of the reported song time").toEqual([]);
}

/** The cues from `first` to `last`, one by one. */
const cuesFrom = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, at) => first + at);

/** A loop of deck 1 of 1 bar, as the recording loop-in-out has it first: it starts in cue 6 and ends in cue 9. */
const LOOP = { "deck 1 loop": "on", "deck 1 get_loop_in_time": 31_882, "deck 1 get_loop_out_time": 33_757 };
const LOOP_CUES = cuesFrom(6, 9);

/** `cues` go round the cues of `LOOP`, one cue at a time, for 2 passes or more: `step` is 1 forward and -1 in reverse. */
function goesRound(cues: number[], step: 1 | -1) {
  const first = LOOP_CUES.indexOf(cues[0]);
  const round = (at: number) => LOOP_CUES[(((first + step * at) % LOOP_CUES.length) + LOOP_CUES.length) % LOOP_CUES.length];
  expect(cues, `the output goes round the cues of the loop with the step ${step}`).toEqual(cues.map((_, at) => round(at)));
  expect(cues.length, "the cues of 2 passes").toBeGreaterThan(2 * LOOP_CUES.length);
}

/** The state of the transport of the open song while PERFORM is on: one of 3 texts. */
const WAITING = "Waiting for the song";
const followOf = (page: Page) => openSongOf(page).getByText(/^(Waiting for the song|Follows deck \d+, [\d.]+ %|No link)$/);
const followSays = (page: Page, says: string, where: string) => expect(followOf(page), `the state of the transport ${where}`).toHaveText(says);

/**
 * The layout Engine while PERFORM is on: the show plays with VirtualDJ, which is there or not (`linked`). It leads the Playhead and not the Tempo, which is a number, and the cues of the song control the Mover.
 * Then the layout Song shows again.
 */
async function engineShowsFollow(page: Page, linked: boolean) {
  await showLayout(page, "Engine");
  const view = page.getByRole("region", { name: "Engine", exact: true });
  await expect(view.getByRole("list", { name: "Needs of the show", exact: true }).getByRole("listitem").filter({ hasText: "VirtualDJ" }), "the show plays with VirtualDJ").toHaveText(linked ? /^VirtualDJ\W*optional$/ : /^VirtualDJ\W*optional\W*not connected$/);
  const lines = view.locator('path[data-from="VirtualDJ"]');
  await expect(lines, "VirtualDJ leads one part").toHaveCount(1);
  await expect(lines).toHaveAttribute("data-to", "Playhead");
  const findings = view.getByRole("complementary", { name: "Findings", exact: true });
  await expect(findings.getByRole("button", { name: /^VirtualDJ: not connected/ }), "the end of the link is a finding").toHaveCount(linked ? 0 : 1);
  await view.getByRole("button", { name: "Control", exact: true }).click();
  const mover = view.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Mover", exact: true }) });
  await expect(mover.getByRole("cell"), "the cues of the song control the Mover").toHaveText(["Song", "", ""]);
  await view.getByRole("button", { name: "Signal", exact: true }).click();
  const song = barOf(page).getByRole("button", { name: "Song", exact: true });
  await song.click();
  await expect(song).toHaveAttribute("aria-pressed", "true");
}

type FollowRig = { engine: string; page: Page; clock: Clock; network: Network };

/**
 * Purple Hat is the open song, at `purple` in the Song list beside Cola. PERFORM is off, and the Playhead holds at `HELD_AT`.
 * `lines` is the recording `name`, in which deck 1 has the file of Purple Hat with other tags, and deck 2 has Cola, or with `sameSong` a second such file.
 */
async function openFollowed({ engine, page, network }: Omit<FollowRig, "clock">, testInfo: TestInfo, name: DeckRecording, sameSong = false) {
  const [folder, decks] = ["songs", "decks"].map((each) => testInfo.outputPath(each));
  for (const each of [folder, decks]) mkdirSync(each, { recursive: true });
  for (const song of [PURPLE_HAT, COLA]) copyFileSync(join(MUSIC, song), join(folder, song));
  copyWithOtherTags(PURPLE_HAT, decks, "one.mp3");
  if (sameSong) copyWithOtherTags(PURPLE_HAT, decks, "two.mp3");
  const device = await network.plug("Strip");
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  await openSongs(page, engine);
  await addFolder(engine, folder);
  await expect(songsOf(page)).toHaveCount(2);
  const songs = (await query(engine)).songs as unknown as { hash: string }[];
  const purple = songs.findIndex((song) => song.hash === PURPLE_HASH);
  await songsOf(page).nth(purple).click();
  await expect(playOf(page)).toBeVisible();
  await jumpTo(page, HELD_AT);
  await afterEngine(() => playheadAt(engine)).toBe(HELD_AT);
  return { device: device.name, purple, lines: withPaths(readBytes(recordingOf(name)), { 1: join(decks, "one.mp3"), 2: sameSong ? join(decks, "two.mp3") : join(folder, COLA) }) };
}

/** PERFORM is on, and VirtualDJ sent the first line of the recording `name`: deck 1 has the open song and does not play it. `from` is a time before both. */
async function followRecording(rig: FollowRig, testInfo: TestInfo, name: DeckRecording, sameSong = false) {
  const opened = await openFollowed(rig, testInfo, name, sameSong);
  const from = await rig.clock.now();
  await pressPerform(rig.page, true);
  const deck = await playRecording(rig.engine, rig.clock, opened.lines);
  await deck.sendTo(1);
  await deckSays(rig.page, 1, "Open song", "at line 1");
  return { ...opened, from, deck };
}

/** The intensity in % of each cue of the 2 shows of DECK-SHOWS: a loop with a cue each `CUE_SPAN` ms. The cues of the show A go up on the UV wash, and the cues of the show B go down on the Ball. */
const A_CUES = Array.from({ length: 20 }, (_, at) => 5 * (at + 1));
const B_CUES = [...A_CUES].reverse();
/** Each cue also holds 2 lights that both shows have: the Mover, and the Strobe, which has no dimmer. The show A has them red at 40 %, and the show B blue at 60 %. */
const [A_BOTH, B_BOTH] = [40, 60];
const BLUE_MOVER: Lit = { "1/8": 72, "1/18": 255 };

/** A row of the cue stack `look` for each intensity of `cues` on the lights `light`, with the lights of both shows at `both` in `colour`. */
const showRows = (look: number, cues: number[], light: object, both: number, colour: object) =>
  cues.map((intensity) => ({
    look,
    name: `Cue stack ${look}`,
    cue: moverCue({ intensity: both, colour }, { hold: CUE_SPAN / 1000 }, { entries: [{ light: 17, count: 1, values: { intensity: both, colour } }, { ...light, values: { intensity } }] }),
  }));
/** 31 cue stacks with a light that no show has. The engine plays 32 at most, so with these and the open song no show of a deck has room. */
const FILLERS = Array.from({ length: 31 }, (_, at) => at + 3);
const DECK_LOOKS = [
  ...showRows(1, A_CUES, { light: 5, count: 1 }, A_BOTH, { red: 100, green: 0, blue: 0 }),
  ...showRows(2, B_CUES, { light: 6, count: 1 }, B_BOTH, { red: 0, green: 0, blue: 100 }),
  ...FILLERS.map((look) => ({ look, name: `Cue stack ${look}`, cue: { entries: [{ light: 7, count: 1, values: { intensity: 100 } }], fade_in: 0, hold: 1, note: "" } })),
];
/** The cue stack with Cue timing of a take of Purple Hat. The take starts it, and then presses Go 2 times: each Go has a Fade in of 20 s. */
const GO_STACK = 34;
const GO_CUES = [100, 20, 100];
const GO_PRESSES = [50_200, 65_200];
/** Each cue has its intensity on the UV wash, on the Strobe, which has no dimmer, and as a channel value on the dimmer of the Ball. */
const goCue = (percent: number, at: number) => ({
  entries: [5, 17].map((light) => ({ light, count: 1, values: { intensity: percent } })),
  channels: [{ fixture: 4, channel: 6, count: 1, value: Math.round(2.55 * percent) }],
  fade_in: at === 0 ? 0 : 20,
  hold: 1,
  note: "",
});
const GO_PARTS = {
  looks: [...DECK_LOOKS, ...GO_CUES.map((percent, at) => ({ look: GO_STACK, name: `Cue stack ${GO_STACK}`, cue: goCue(percent, at) }))],
  timings: [{ look: GO_STACK, timing: "Cue" }],
  takes: [{ take: 1, name: "Take 1", things: [{ Stack: { look: GO_STACK, name: `Cue stack ${GO_STACK}` } }], actions: [{ at: 40_200, thing: 0, did: { On: {} } }, ...GO_PRESSES.map((at) => ({ at, thing: 0, did: { Go: {} } }))] }],
  song_shows: [{ song: PURPLE_HASH, cues: [], takes: [1] }],
};

/** The levels of the shows of deck 1 and of deck 2 at each place of the crossfader in the recording. */
const LEVELS: Record<number, { a: number; b: number }> = { 0: { a: 1, b: 0 }, 0.25: { a: 1, b: 0.5 }, 0.5: { a: 1, b: 1 }, 0.75: { a: 0.5, b: 1 }, 1: { a: 0, b: 1 } };

/**
 * The output while the show A is at the song time `a` and the show B at the song time `b`, in ms, at the place `crossfader`. `null` is a show that gives no light.
 * The higher intensity wins, and the show B has the colour, because its deck played later. A show at the level 0 gives also no colour.
 */
function showsAt(crossfader: number, a: number | null, b: number | null): Lit {
  const { a: levelA, b: levelB } = LEVELS[crossfader];
  const [aGives, bGives] = [a !== null && levelA > 0, b !== null && levelB > 0];
  if (!aGives && !bGives) return REST;
  const byteOf = (percent: number, level: number) => Math.round((255 * percent * level) / 100);
  const cueOf = (cues: number[], ms: number) => cues[Math.floor(ms / CUE_SPAN) % cues.length];
  const both = Math.max(aGives ? byteOf(A_BOTH, levelA) : 0, bGives ? byteOf(B_BOTH, levelB) : 0);
  return {
    ...moverAt(both),
    ...(bGives ? { ...BLUE_MOVER, "1/83": both } : { ...RED, "1/81": both }),
    ...(aGives ? { "1/27": byteOf(cueOf(A_CUES, a!), levelA) } : {}),
    ...(bGives ? { "1/36": byteOf(cueOf(B_CUES, b!), levelB) } : {}),
  };
}

/** The channels of `out` that are not as in `wanted`, to 1 step: the level of a show is a byte. */
const channelsApart = (out: Lit, wanted: Lit) =>
  Object.keys({ ...out, ...wanted })
    .filter((channel) => Math.abs((out[channel] ?? 0) - (wanted[channel] ?? 0)) > 1)
    .map((channel) => `${channel} is ${out[channel] ?? 0}, wanted ${wanted[channel] ?? 0}`);

/** The 2 lights that only one show has: the UV wash of the show A and the Ball of the show B. */
const ownLights = (lit: Lit): Lit => ({ "1/27": lit["1/27"] ?? 0, "1/36": lit["1/36"] ?? 0 });

/**
 * Each frame after the time `from` shows the 2 shows as `showsAt` gives them for the crossfader and for the song time that each deck reported in the last 2 frames.
 * A frame near the start or the end of a cue, and a frame at a change of the crossfader or of Play, is not compared. The result has the places of the crossfader that the compared frames had, in their order.
 */
function checkShows(frames: Frame[], device: string, from: number, lines: RecordedBytes[]) {
  const crossfaders = crossfadersOf(lines);
  const decks = [1, 2].map((deck) => songTimesOf(lines, deck));
  const compared = frames
    .filter((frame) => frame.device === device && timeOf(frame) > from)
    .flatMap((frame) => {
      const now = timeOf(frame);
      const before = now - 2 * PERIOD;
      const crossfader = crossfaders.filter(({ time }) => time <= now).at(-1);
      if (crossfader === undefined || crossfader.time > before) return [];
      const times = decks.map((reported) => {
        const started = reported.find((each) => each.started);
        if (started === undefined || started.time > now) return null;
        const last = reported.filter(({ time }) => time > before && time <= now).map(({ ms }) => ms);
        const cues = new Set(last.flatMap((ms) => [ms - CUE_SPAN / 5, ms + CUE_SPAN / 5].map((each) => Math.floor(each / CUE_SPAN))));
        return started.time <= before && cues.size === 1 ? last[0] : undefined;
      });
      const [a, b] = times;
      if (a === undefined || b === undefined) return [];
      return [{ crossfader: crossfader.value, bothPlay: a !== null && b !== null, at: now - from, apart: channelsApart(litOf(frame.channels), showsAt(crossfader.value, a, b)) }];
    });
  expect(compared.filter(({ apart }) => apart.length > 0), "the frames that do not show the 2 shows at the crossfader and at the song times of their decks").toEqual([]);
  return runsOf(compared.filter(({ bothPlay }) => bothPlay).map(({ crossfader }) => crossfader));
}

/** The 2 cue stacks 1 and 2, as a cell of the view Phases reads them. */
const CUE_STACKS_1_AND_2 = /^Cue stack (1\D+Cue stack 2|2\D+Cue stack 1)$/;

/** What the strip of a song says until the desk read its data. */
const STILL_READS = "The desk still reads the song data.";

test.describe("the song data", () => {
  test.use({
    songData: async ({}, use, testInfo) => use(testInfo.outputPath("support")),
    show: async ({}, use, testInfo) => {
      const show = testInfo.outputPath("garage.bossylights");
      writeFileSync(show, JSON.stringify({ ...JSON.parse(readFileSync(GARAGE, "utf8")), song_shows: [songShowOf(PURPLE_HASH)] }));
      await use(show);
    },
  });

  test("@SONG-DATA The operator sees the phases of a song, or 'No phases' with the reason, and that the desk still reads a song that it did not read yet, also after a start with a show that has songs. A file that a program writes shows with no reload, and the beat grid of the song data gives Bar . Beat", { tag: ["@SMALL-REST", "@SONG-READING"] }, async ({ engine, page, clock, network, songData, show, openShow }, testInfo) => {
    test.slow();
    const support = songData!;
    const analysisFolderOf = (support: string) => join(support, "QLC+", "edm-analysis");
    const analysisFolder = analysisFolderOf(support);
    const correction = (program: string) => join(support, "Musicky", "corrections", "0000000000000001", `${program}.json`);
    const folder = testInfo.outputPath("songs");
    const elsewhere = testInfo.outputPath("elsewhere");
    mkdirSync(folder, { recursive: true });
    mkdirSync(elsewhere, { recursive: true });
    for (const name of [PURPLE_HAT, COLA, DEEP_CONTROL]) copyFileSync(join(MUSIC, name), join(folder, name));
    // A file with the name of Deep Control and the audio of Cola.
    copyFileSync(join(MUSIC, COLA), join(elsewhere, DEEP_CONTROL));

    /** Makes the index of the analysis in `support` a named pipe: the desk reads it until its bytes are there, as from a slow disk. The returned function gives the bytes, and the index names no song. */
    const slowIndexIn = (support: string) => {
      const index = join(analysisFolderOf(support), "index.json");
      mkdirSync(analysisFolderOf(support), { recursive: true });
      execFileSync("mkfifo", [index]);
      return async () => {
        // The pipe gets the bytes after a file is at its place, so each later reading of the desk gets the file.
        const pipe = await open(index, "w");
        writeNew(index, "{}");
        await pipe.writeFile("{}");
        await pipe.close();
      };
    };
    const indexComes = slowIndexIn(support);
    await openSongs(page, engine);
    await addFolder(engine, folder);
    await expect(songsOf(page)).toHaveCount(3);
    const songs = (await query(engine)).songs as unknown as { title: string; hash: string; length: number }[];
    const [purple, cola, deep] = TAG_TITLES.map((title) => songs.findIndex((song) => song.title === title));
    expect(songs[purple].hash, "the audio hash of Purple Hat").toBe(PURPLE_HASH);

    // SONG-READING: the desk did not read a song yet. No song is open, because an open song makes the window read the index too.
    const stripsSay = async (says: string, message: string) => {
      for (const at of [purple, cola, deep]) await expect(stripOf(page, at), message).toHaveAccessibleName(says);
    };
    await stripsSay(STILL_READS, "songs that come while the desk reads");

    // The desk starts with a copy of the show, which has the 3 songs, and its first reading waits too. No output is in the show yet, so the second engine sends no frame.
    await afterFile(show, () => songs.every(({ title }) => readFileSync(show, "utf8").includes(title))).toBe(true);
    const copy = testInfo.outputPath("start.bossylights");
    copyFileSync(show, copy);
    const slow = testInfo.outputPath("slow");
    const startIndexComes = slowIndexIn(slow);
    await openSongs(page, await openShow(copy, { songData: slow }));
    await expect(songsOf(page)).toHaveCount(3);
    await stripsSay(STILL_READS, "after a start with songs in the show");
    // The row Grids of the open song says it too. The window asks for no part of the song here: only the first reading waits for the index.
    const partOfSong = /\/song\/[^/]+\/(waveform|detail)$/;
    await page.route(partOfSong, (route) => route.abort());
    await songsOf(page).nth(purple).click();
    await timelineOf(page).getByRole("button", { name: /^All grids\b/ }).click();
    const grids = timelineOf(page).locator(".timeline-grids");
    await expect(grids, "the row Grids of a song that the desk did not read yet").toHaveText(STILL_READS);
    await startIndexComes();
    await stripsSay("No phases", "after the first reading of the start");
    await expect(grids, "the row Grids after the first reading").toHaveText("No beat grid");
    await page.unroute(partOfSong);

    await openSongs(page, engine);
    const device = await network.plug("Strip");
    expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
    await indexComes();
    await songsOf(page).nth(purple).click();

    // Before the files: no song has phases.
    await stripsSay("No phases", "after the reading of the index");
    await expect(openSongOf(page).getByText("No phases", { exact: true })).toBeVisible();
    const places = await pressPlacesOf(page);

    // The analysis of the 3 songs comes. The index names Purple Hat and Cola in another folder than the Song list has them, and Deep Control as a file with other audio.
    const entries = [
      { id: "0000000000000001", at: purple, path: join(MUSIC, PURPLE_HAT) },
      { id: "0000000000000002", at: cola, path: join(MUSIC, COLA) },
      { id: "0000000000000003", at: deep, path: join(elsewhere, DEEP_CONTROL) },
    ];
    for (const { id, at } of entries) writeNew(join(analysisFolder, "final", `${id}.json`), analysisOf(songs[at].length / 1000, id.endsWith("2") ? "qlcplus-edm-final/4" : undefined));
    writeNew(join(analysisFolder, "index.json"), JSON.stringify(Object.fromEntries(entries.map(({ id, at, path }) => [id, { path, title: songs[at].title, duration: songs[at].length / 1000 }]))));
    await afterPicture(engine, (picture) => [phaseCountIn(picture, purple), phaseCountIn(picture, cola), phaseCountIn(picture, deep)]).toEqual([3, "NewForm", "None"]);
    const { song_data } = (await query(engine)).load as unknown as { song_data?: unknown };
    expect(summaryOf(song_data, "load.song_data"), "the engine reports the load of its reading of the song data").not.toBeNull();

    await expect(stripOf(page, purple).locator("span")).toHaveCount(3);
    expect(await wordsOf(page, purple)).toEqual(["Intro", "Drop", "Breakdown"]);
    const [intro, drop] = await stripOf(page, purple).locator("span").evaluateAll((spans) => spans.map((span) => Number(getComputedStyle(span).flexGrow)));
    expect(intro / drop, "each part of the strip is as long as its phase: the Intro is 3 s from the start of the song, the Drop 2 s").toBeCloseTo(1.5, 1);
    const fromAnalysis = ["Intro, bar 1, confidence 91 %", "Drop, bar 2, confidence unknown", "Breakdown, bar 3, confidence 88 %"];
    await expect(phasesOf(page)).toHaveText(fromAnalysis);
    await expect(stripOf(page, cola)).toHaveAccessibleName(NEW_FORM);
    await expect(stripOf(page, deep)).toHaveAccessibleName("No phases");
    expect(await pressPlacesOf(page), "the phases come, and nothing that the operator presses moves").toEqual(places);
    expect((await readSongs(page)).map(({ title }) => title), "a list item still reads its title, then its length").toEqual(songs.map(({ title }) => title));

    // Search all says the same as the Song list about each song, and its Tempo comes from the grid of the song data.
    await page.keyboard.press("Shift");
    await page.keyboard.press("Shift");
    await page.keyboard.type("mix");
    const found = page.getByRole("dialog", { name: "Search all", exact: true }).getByRole("listitem");
    await expect(found.locator(".k-label")).toHaveText(songs.map(({ title }) => title));
    for (const at of [purple, cola, deep]) await expect(found.nth(at).getByRole("img")).toHaveAccessibleName((await stripOf(page, at).getAttribute("aria-label"))!);
    await expect(found.nth(purple).locator(".k-status"), "the Tempo of the song data").toHaveText("Tempo120");
    await page.keyboard.press("Escape");

    // Bar . Beat from the grid of the analysis. A cue at the time of bar 2 gives its DMX values when Bar . Beat reads 2.1.
    // The show of the song plays from the first press on Play (A 168).
    await pressTransport(page, "Play");
    await pressTransport(page, "Pause");
    await jumpTo(page, BETWEEN_1_AND_2);
    await expect(barBeatOf(page)).toHaveText("1.3");
    await afterEngine(() => litAt(engine), { message: "Cue 1 at 0:02" }).toEqual(CUE_1.lit);
    await pressTransport(page, "Play");
    await clock.advance(CUE_2.time - BETWEEN_1_AND_2);
    await pressTransport(page, "Pause");
    await expect(barBeatOf(page)).toHaveText("2.1");
    await afterEngine(() => litAt(engine), { message: "Cue 2 at bar 2" }).toEqual(CUE_2.lit);
    // Exactly at the time of bar 2: without the 12 ms it reads 1.4.
    await jumpTo(page, CUE_2.time);
    await afterEngine(() => playheadAt(engine)).toBe(CUE_2.time);
    await expect(barBeatOf(page)).toHaveText("2.1");

    // A correction in the middle of a phase makes 3 phases of it, and nothing that the operator presses moves.
    const held = await pressPlacesOf(page);
    writeNew(correction("musicky"), correctionsOf("musicky", "buildup").replace('"start":3,"end":5', '"start":9,"end":11'));
    await expect(phasesOf(page)).toHaveText([...fromAnalysis, "Buildup, bar 5, corrected in Musicky", "Breakdown, bar 6"]);
    expect(await pressPlacesOf(page), "a correction comes, and nothing that the operator presses moves").toEqual(held);

    // Musicky corrects the part and the grid. Bossylights then corrects the same part, and it comes before Musicky.
    writeNew(correction("musicky"), correctionsOf("musicky", "buildup", 1.5));
    await expect(phasesOf(page)).toHaveText([fromAnalysis[0], "Buildup, bar 2, corrected in Musicky", fromAnalysis[2]]);
    expect(await wordsOf(page, purple)).toEqual(["Intro", "Buildup", "Breakdown"]);
    await expect(barBeatOf(page)).toHaveText("1.4");
    expect(await litAt(engine), "another grid changes no output").toEqual(CUE_2.lit);
    writeNew(correction("bossylights"), correctionsOf("bossylights", "outro"));
    await expect(phasesOf(page)).toHaveText([fromAnalysis[0], "Outro, bar 2, corrected in Bossylights", fromAnalysis[2]]);
    await expect(barBeatOf(page)).toHaveText("1.4");
    rmSync(correction("bossylights"));
    rmSync(correction("musicky"));
    await expect(phasesOf(page)).toHaveText(fromAnalysis);
    await expect(barBeatOf(page)).toHaveText("2.1");

    // Corrections in a new form, then corrections that are not JSON: the phases of the analysis stay, and Open song says why it does not show the corrections.
    for (const [program, text, reason] of [
      ["musicky", correctionsOf("musicky", "buildup").replace("song-corrections/1", "song-corrections/2"), "The corrections of Musicky have a new form. Update Bossylights."],
      ["bossylights", "{", "The desk cannot read the corrections of Bossylights."],
    ]) {
      const why = openSongOf(page).getByText(reason, { exact: true });
      writeNew(correction(program), text);
      await expect(why).toBeVisible();
      await expect(phasesOf(page)).toHaveText(fromAnalysis);
      expect(await pressPlacesOf(page), "the reason comes, and nothing that the operator presses moves").toEqual(held);
      rmSync(correction(program));
      await expect(why).toHaveCount(0);
    }

    // The analysis of a song that is not in the Song list comes while the operator presses Cola: the press still opens Cola. The new Playhead shows that the page has the picture after this reading.
    await songsOf(page).nth(cola).getByRole("button").hover();
    await page.mouse.down();
    const readings = readingsIn(await query(engine));
    writeNew(join(analysisFolder, "final", "0000000000000009.json"), analysisOf(100));
    await afterPicture(engine, readingsIn, { message: "the engine reads the song data again" }).toBeGreaterThan(readings);
    expect(await request(engine, { JumpSong: { at: 0 } })).toBe("Accepted");
    await expect(playheadOf(page)).toHaveText("0:00");
    await page.mouse.up();
    await expect(openSongOf(page).locator("strong"), "the press opens Cola").toHaveText(TAG_TITLES[1]);

    // Cola: a new form, then a file that is not JSON, then a good file.
    await expect(openSongOf(page).getByText(NEW_FORM, { exact: true })).toBeVisible();
    writeNew(join(analysisFolder, "final", "0000000000000002.json"), "{");
    await expect(openSongOf(page).getByText(UNREAD, { exact: true })).toBeVisible();
    await expect(stripOf(page, cola)).toHaveAccessibleName(UNREAD);
    writeNew(join(analysisFolder, "final", "0000000000000002.json"), analysisOf(songs[cola].length / 1000));
    await expect(phasesOf(page)).toHaveText(fromAnalysis);
    await expect(stripOf(page, cola).locator("span")).toHaveCount(3);
    const opened = await pressPlacesOf(page);
    await songsOf(page).nth(deep).click();
    await expect(openSongOf(page).getByText("No phases", { exact: true })).toBeVisible();
    expect(await pressPlacesOf(page), "a song with no phases opens, and nothing that the operator presses moves").toEqual(opened);

    // The show file keeps no song data.
    const saved = testInfo.outputPath("with-data.bossylights");
    await saveShowAs(page, saved, TAG_TITLES[0]);
    const kept = (JSON.parse(readFileSync(saved, "utf8")).songs ?? []) as object[];
    expect(kept.length, "the saved show file keeps the 3 songs").toBe(3);
    expect(kept.filter((song) => "data" in song), "the saved show file holds no song data").toEqual([]);
  });

  test.describe("the show of the phases", () => {
    test.use({
      clockMode: "virtual",
      show: async ({}, use, testInfo) => use(phaseShow(testInfo.outputPath("phases.bossylights"), [4], { priorities: [{ look: 4, priority: "Low" }], fade_outs: [{ look: 5, seconds: FADE_OUT }], phases: PHASE_ROWS, song_shows: SONG_STACKS })),
    });

    test("@SONG-SHOW-LOOKS @UNDO @SONG-SHOW-PLAYS A song with phases plays the cue stacks and the hits of the show file, and what This song has for a phase: a jump into a phase gives the same light as a run into it, and Execute wins on Low", async ({ engine, page, clock, network, songData, frames }, testInfo) => {
      test.slow();
      const { device, purple, cola, deep, analyse, outputIs, jumpGives, openHeld, playFrom } = await phaseSongs({ engine, page, clock, network, songData }, testInfo);

      // Purple Hat and Deep Control have cue stacks for their phases and no cues of their own.
      expect((await query(engine)).song_cues, "a song with no cues has no row of cues in the picture").toEqual([]);

      // Cola has nothing of its own. A run from the Intro into the Drop: the hit plays its 2 cues one time, and it wins over the intensity of Cue stack 1. Cue stack 1 runs below it from the start of the Drop.
      await openHeld(cola);
      const before = DROP_START - 1000;
      await jumpGives(before / 1000, REST, "in the Intro, which has no cue stack");
      const runTo = await playFrom(before);
      for (const [holds, lit, where] of HIT_PASS) {
        await runTo(DROP_START + holds * HIT_HOLD);
        await outputIs(lit, `of a run into the Drop, ${where}`);
      }
      await runTo(MIDDLE + TO_PAUSE);
      await pressTransport(page, "Pause");
      const ran = { playhead: await playheadAt(engine), lit: await litAt(engine) };

      await jumpGives(before / 1000, REST, "in the Intro again");
      await jumpGives(MIDDLE / 1000, DROP_MIDDLE, "in the middle of the Fade in of Cue 2 of Cue stack 1, with no hit");
      await pressTransport(page, "Play");
      await clock.advance(TO_PAUSE);
      await pressTransport(page, "Pause");
      expect({ playhead: await playheadAt(engine), lit: await litAt(engine) }, "a jump into the Drop gives the same light as the run into it").toEqual(ran);
      await jumpGives(DROP_START / 1000, dimmed(DROP_CUE_1, 102), "at the start of the Drop, where the hit starts");
      await jumpGives(8, REST, "in the Breakdown, which has no cue stack");
      await jumpGives(9, dimmed(DROP_CUE_1, 102), "at the start of the second Drop, where Cue stack 1 and the hit start again");
      await jumpGives(10, DROP_CUE_1, "in the second Drop");

      // VDJ-DECKS: a deck gives Cola a VirtualDJ grid with 2 bars for each bar of the analysis, while the show of the song plays. The operator selected the Outro on the Timeline.
      const outro = blockOf(rowOf(page, "Phases"), "Outro");
      await outro.click();
      const report = deckReports(engine, clock);
      const phasesIn = (picture: unknown) => (dataIn(picture, cola) as { Read: { phases: { start: number; start_bar: number }[] } }).Read.phases.map(({ start, start_bar }) => [start, start_bar]);
      const onGrid = (starts: number[]) => PHASES.map(([, bar], at) => [starts[at], 2 * bar]);
      /** The deck gives the grid with its first beat at `first_beat` ms: then each phase starts at its time of `starts`, on its bar, and the Outro stays selected. */
      const deckGives = async (first_beat: number, starts: number[], facts: string[]) => {
        await report({ "deck 1 get_filepath": testInfo.outputPath("songs", COLA), "deck 1 loaded": "on", "deck 1 get_firstbeat": first_beat, "deck 1 get_bpm": 240, "deck 1 get_pitch_value": 100 });
        await afterPicture(engine, phasesIn).toEqual(onGrid(starts));
        await expect(outro, "the Outro stays selected with the grid of the deck").toHaveAttribute("aria-current", "true");
        for (const text of facts) await expect(timelineOf(page).getByText(text, { exact: true }), `the Timeline shows ${text} for the Outro`).toBeVisible();
      };
      // Each phase keeps its time, so the show goes on: Cue 2 of Cue stack 1 still starts 2 s after the start of the Drop, and the hit does not play again.
      const second = 9000 + MIDDLE - DROP_START;
      expect(await send(engine, { PutPhaseStack: { cell: { Show: { label: "Drop", hit: false } }, stack: 2, alone: false } })).toBe("Accepted");
      await outputIs({ ...DROP_CUE_1, ...RED }, "with Cue stack 2 in each Drop too");
      const runThrough = await playFrom(10_000);
      await runThrough(10_500);
      const plays = await clock.now();
      const starts = [0, 3000, 7000, 9000, 13_000];
      await deckGives(1000, starts, ["Time 0:13.00", "Bar . Beat 13.1"]);
      // UNDO: the grid is no change of the operator. Undo takes Cue stack 2 out of the Drop again, the grid of the deck stays, and Cue stack 1 and the hit do not start again.
      await pressUndo(page);
      await outputIs(DROP_CUE_1, "after Undo, while the song plays");
      expect(phasesIn(await query(engine)), "Undo keeps the grid of the deck").toEqual(onGrid(starts));
      await clock.now(); // Each frame is in the log.
      expect(changesAfter(frames(), device.name, plays).map(({ lit }) => lit), "the deck and Undo change only the red of Cue stack 2").toEqual([{ ...DROP_CUE_1, ...RED }, DROP_CUE_1]);
      await runThrough(second + TO_PAUSE - 2 * STEP - Math.floor(PERIOD)); // The press on Undo took one frame of the run too.
      await pressTransport(page, "Pause");
      const went = { playhead: await playheadAt(engine), lit: await litAt(engine) };
      await jumpGives(second / 1000, DROP_MIDDLE, "in the middle of the Fade in of Cue 2, with the grid of the deck");
      await pressTransport(page, "Play");
      // The new phases took one engine frame of the run, as a press does.
      await clock.advance(TO_PAUSE + STEP);
      await pressTransport(page, "Pause");
      expect({ playhead: await playheadAt(engine), lit: await litAt(engine) }, "the run with the new grid gives the same light").toEqual(went);
      // Bar 1 moves by a quarter of a second, and each phase with it. The light, the phases, the bars and Bar . Beat follow, and the output changes one time: the place is now in Cue 2 of the hit.
      await jumpGives(10, DROP_CUE_1, "in the second Drop again");
      const holds = await clock.now();
      await deckGives(1250, [0, 3250, 7250, 9250, 13_250], ["Time 0:13.25", "Bar . Beat 13.1"]);
      await outputIs(dimmed(DROP_CUE_1, 51), "after bar 1 moves");
      await clock.now(); // Each frame is in the log.
      expect(changesAfter(frames(), device.name, holds).map(({ lit }) => lit), "the output follows the grid in one step").toEqual([DROP_CUE_1, dimmed(DROP_CUE_1, 51)]);
      await expect(barBeatOf(page)).toHaveText("9.4");
      await expect(openSongOf(page).getByRole("timer", { name: "Phase", exact: true })).toHaveText("Drop, 4 bars to its end");

      // Deep Control has Cue stack 2 instead of the show file, for the second Drop only.
      await openHeld(deep);
      await jumpGives(4, DROP_CUE_1, "in the first Drop of Deep Control, as the show file has it");
      await jumpGives(10, { ...REST, ...RED }, "in the second Drop of Deep Control, with nothing of the show file");

      // Purple Hat adds Cue stack 2 to the show file, for the second Drop only, and it has no hit there.
      await openHeld(purple);
      await jumpGives(DROP_START / 1000, dimmed(DROP_CUE_1, 102), "at the start of the first Drop of Purple Hat, with the hit and no red");
      await jumpGives(9, { ...DROP_CUE_1, ...RED }, "at the start of the second Drop of Purple Hat, with red and no hit");

      // The analysis changes while the Playhead holds in the second Drop: the output follows it with no press. The Breakdown has no cue stack.
      // No request gives the new phases: a picture has them when the output plays them.
      const phasesGive = async (sections: Sections, lit: Lit, where: string) => {
        analyse(purple, sections);
        await afterPicture(engine, (picture) => (dataIn(picture, purple) as { Read: { phases: { start_bar: number }[] } }).Read.phases.map((phase) => phase.start_bar)).toEqual(sections.map(([, start_bar]) => start_bar));
        await outputIs(lit, where);
      };
      await phasesGive([["intro", 0, 91], ["breakdown", 1, 88]], REST, "after an analysis in which the place is a Breakdown");
      // A Buildup from 0:03 to 0:07 has 2 full rounds of Cue stack 5, so it ends in Cue 2. Its Fade out then goes down from Cue 2, and not from Cue 1 of a next round.
      await phasesGive([["intro", 0, 91], ["buildup", 1, 90], ["breakdown", 3, 88]], REST, "after an analysis with a Buildup, 2 s after its end");
      for (const [seconds, level, where] of [[6, 102, "in Cue 2 of Cue stack 5"], [7 + FADE_OUT / 2, 51, "in the middle of the Fade out of Cue 2"], [7 + FADE_OUT, 0, "after the Fade out"]] as const) {
        await jumpGives(seconds, level === 0 ? REST : dimmed(REST, level), where);
      }
      // The Drop ends 2 s before the place, and the bars after it have no phase: the Timeline has no phase there, and no cue stack of a phase plays there.
      await phasesGive([["intro", 0, 91], ["drop", 1, 93, 3], ["outro", 6, 90]], REST, "after an analysis with no phase at the place");
      await jumpGives(6, DROP_MIDDLE, "in the last bar of the Drop");
      await jumpGives(9, REST, "2 s after the end of the Drop, where the song has no phase");
      await expect(openSongOf(page).getByRole("timer", { name: "Phase", exact: true })).toHaveCount(0);
      const [ended, next] = [await boxOf(blockOf(rowOf(page, "Phases"), "Drop")), await boxOf(blockOf(rowOf(page, "Phases"), "Outro"))];
      expect(ended.x + ended.width, "the Drop on the Timeline ends before the Playhead").toBeLessThan(await playheadX(page));
      expect(await playheadX(page), "the Outro on the Timeline starts after the Playhead").toBeLessThan(next.x);
      await phasesGive(PHASES, { ...DROP_CUE_1, ...RED }, "after the first analysis comes back");
      expect(await playheadAt(engine), "the analysis does not move the Playhead").toBe(9000);

      // Execute wins over the show of the song, also on the priority level Low. After Stop the show of the song has the Mover again.
      await useLayout(page, "Show");
      const button = stackButtonOf(page, 4);
      for (const [runs, level] of [[true, 51], [false, 255]] as const) {
        await button.click();
        await expect(button).toHaveAttribute("aria-pressed", String(runs));
        await outputIs(dimmed({ ...DROP_CUE_1, ...RED }, level), `${runs ? "while" : "after"} Cue stack 4 runs from Execute on Low`);
      }

      // Save as keeps what the show file has for the phases and for the songs, and the selected grid of a song.
      const saved = testInfo.outputPath("phases-saved.bossylights");
      await saveShowAs(page, saved, TAG_TITLES[0]);
      type Kept = { phases: { label: string; cue_stacks: number[]; hit?: number[] }[]; song_shows: { song: string; grid?: string; stacks?: { of: unknown; cue_stacks: number[]; hit?: number[] | null; instead?: boolean }[] }[] };
      /** The rows with each value that a file can leave out. */
      const full = ({ phases, song_shows }: Kept) => ({
        phases: phases.map((row) => ({ hit: [], ...row })),
        songs: song_shows.map(({ song, grid, stacks }) => ({ song, grid: grid ?? null, stacks: (stacks ?? []).map((row) => ({ hit: null, instead: false, ...row })) })).sort((a, b) => a.song.localeCompare(b.song)),
      });
      expect(full(JSON.parse(readFileSync(saved, "utf8")) as Kept)).toEqual(full({ phases: PHASE_ROWS, song_shows: SONG_STACKS }));

      // The operator changes a light that the show of the song plays. Update names the cue below the programmer, Confirm stores the value into it, and Undo gives the cue back, all while the song shows it.
      const inDrop = { ...DROP_CUE_1, ...RED };
      await useLayout(page, "Programmer");
      const programmer = programmerOf(page);
      await selectFixture(programmer.getByRole("button", { name: "Mover", exact: true }));
      await faderTo(programmer.getByRole("slider", { name: "Intensity", exact: true }), 40);
      await outputIs(dimmed(inDrop, 102), "with the Mover at 40% in the programmer");
      await programmer.getByRole("button", { name: "Update", exact: true }).click();
      const updates = programmer.getByRole("region", { name: "Update", exact: true });
      await expect(updates.getByRole("listitem")).toHaveText(["Cue stack 1, Cue 1"]);
      await updates.getByRole("button", { name: "Confirm", exact: true }).click();
      await expect(updates).toHaveCount(0);
      await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
      await outputIs(dimmed(inDrop, 102), "after Update and Release");
      await pressUndo(page);
      await outputIs(inDrop, "after Undo");

      // Release all ends the show of the song, and the next press on Play starts it again.
      await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
      await page.getByRole("region", { name: "Running", exact: true }).getByRole("button", { name: "Release all", exact: true }).click();
      await outputIs(REST, "after Release all");
      await pressTransport(page, "Play");
      await pressTransport(page, "Pause");
      await outputIs(inDrop, "after Release all and Play");

      // The operator removes Cue stack 1: the show of the song goes on without it at once.
      expect(await send(engine, { RemoveStack: { stack: 1 } })).toBe("Accepted");
      await outputIs({ ...REST, ...RED }, "after Cue stack 1 is removed");
    });

    // PHASE-EDIT (owner, 2026-12-23): the operator corrects the phase map on the one Timeline, and the show of the song follows at once. A border is always on a bar, and each phase keeps 1 bar.
    // The data of the song stays as it is: a correction wins in its range. The show file keeps the corrections.
    test("@PHASE-EDIT @UNDO The operator drags the start of a Drop by 1 bar on the Timeline while the Playhead holds. The light follows with no other press, the hit starts at the new border, and one Undo gives the old light back. The tool line under the facts gives the selected phase another label, accepts it, deletes it and takes it back to the analysis, by button and by key, a label with no selected phase adds a phase at the Playhead, and P plays the selected phase from 1 bar before, with the sound in this page. A second engine plays the corrected phases of the show file", async ({ engine, openShow, show, page, clock, network, songData, frames }, testInfo) => {
      test.slow();
      expect(await send(engine, { CorrectPhase: { change: { Delete: { at: 1 } } } }), "with no open song there is no phase to correct").toEqual({ Refused: { reason: "NotACommand" } });
      const pictures = await slowPictures(page, engine);
      const { device, songs, purple, cola, outputIs, jumpGives, openHeld } = await phaseSongs({ engine, page, clock, network, songData }, testInfo);
      const timeline = timelineOf(page);
      const row = rowOf(page, "Phases");
      const drop = blockOf(row, "Drop").first();
      const borders = row.getByRole("separator");
      const border = row.getByRole("separator", { name: /^Border at the start of Drop 1\b/ });
      const target = timeline.getByText("Bar 3", { exact: true });
      const stripSays = (at: number, labels: string, where: string) => expect(stripOf(page, at), `the strip in the Song list ${where}`).toHaveAccessibleName(`Phases: ${labels}`);
      const noCorrection = (where: string) => afterEngine(async () => (await query(engine)).song_phases, { message: `no song has a correction ${where}` }).toEqual([]);
      const dropSays = async (facts: string[], where: string) => {
        await expect(drop, `the first Drop is selected ${where}`).toHaveAttribute("aria-current", "true");
        for (const text of facts) await expect(timeline.getByText(text, { exact: true }), `the Timeline shows ${text} ${where}`).toBeVisible();
      };

      await openHeld(cola);
      await jumpGives(4, DROP_CUE_1, "in the first Drop");
      // In the whole song each phase is some px wide: there a press selects it, and it has no border to drag. After a zoom each phase but the first has one.
      await expect(blockOf(row, "Outro")).toBeVisible();
      await expect(borders).toHaveCount(0);
      const [left, time] = [(await boxOf(blockOf(row, "Intro"))).x, await middleOf(rowOf(page, "Time and Bar"))];
      while ((await boxOf(drop)).width < 120) await zoomAt(page, left + 1, time);
      await expect(borders).toHaveCount(PHASES.length - 1);
      await checkLayout(page, "the Timeline with borders");
      await drop.click();
      const OLD = ["Time 0:03.00", "Bar . Beat 2.1", "Length 4.0 s, 2 bars", "Confidence 93 %"];
      await dropSays(OLD, "before the drag");
      const before = await boxOf(drop);
      const bar = before.width / 2;

      /** The operator holds the border at the start of the first Drop and moves it by `bars` bars. `held` looks at the Timeline before the operator lets go. */
      const dragBorder = async (bars: number, held: () => Promise<void>) => {
        const { x, y, width, height } = await boxOf(border);
        const [from, middle] = [x + width / 2, y + height / 2];
        await page.mouse.move(from, middle);
        await page.mouse.down();
        await page.mouse.move(from + bars * bar, middle, { steps: 4 });
        await held();
        await page.mouse.up();
      };
      // Escape gives the border back while the operator holds it, and a drag of less than half a bar moves it to no other bar. Both change nothing.
      await dragBorder(3, async () => {
        await expect(target, "the border goes to bar 3 and no more, because the Drop keeps 1 bar").toBeVisible();
        await page.keyboard.press("Escape");
        await expect(target).toHaveCount(0);
      });
      await noCorrection("after Escape");
      await dragBorder(0.3, () => expect(target).toHaveCount(0));
      await noCorrection("after a drag of less than half a bar");
      expect(await boxOf(drop), "the first Drop stays in its place").toEqual(before);
      await outputIs(DROP_CUE_1, "after the 2 drags that change nothing");

      // The drag of the border by 1 bar: the place of the Playhead is now in the Intro. The output changes one time, with no other press.
      const holds = await clock.now();
      await clock.advance(2 * STEP);
      await dragBorder(1, () => expect(target).toBeVisible());
      await outputIs(REST, "after the drag");
      await clock.now(); // Each frame is in the log.
      expect(changesAfter(frames(), device.name, holds).map(({ lit }) => lit), "the output follows the drag in one step").toEqual([DROP_CUE_1, REST]);
      expect(await playheadAt(engine), "the drag does not move the Playhead").toBe(4000);
      await dropSays(["Time 0:05.00", "Bar . Beat 3.1", "Length 2.0 s, 1 bar", "Corrected in Bossylights"], "after the drag");
      const after = await boxOf(drop);
      near(after.x, before.x + bar, 1, "the first Drop starts 1 bar later");
      near(after.x + after.width, before.x + before.width, 1, "the first Drop ends where it ended");
      for (const [at, text] of ["Intro, bar 1, corrected in Bossylights", "Drop, bar 3, corrected in Bossylights", "Breakdown, bar 4, confidence 88 %"].entries()) await expect(phasesOf(page).nth(at), "Open song has the corrected phases").toHaveText(text);
      await jumpGives(5, dimmed(DROP_CUE_1, 102), "at the new start of the Drop, where the hit starts");
      await expect(openSongOf(page).getByRole("timer", { name: "Phase", exact: true })).toHaveText("Drop, 1 bar to its end");
      await jumpGives(6, DROP_CUE_1, "in the Drop, after the pass of the hit");
      await jumpGives(4, REST, "in the Intro, which is 1 bar longer");

      // One Undo takes the full drag back.
      await pressUndo(page);
      await outputIs(DROP_CUE_1, "after one Undo");
      await noCorrection("after one Undo");
      await dropSays(OLD, "after one Undo");
      expect(await boxOf(drop), "the first Drop has its old place").toEqual(before);

      // Another client makes the first Drop a Breakdown, so the second Drop is now the first one. The phase at the selected place stays selected, and only the strip of this song changes.
      const LABELS = "Intro, Drop, Breakdown, Drop, Outro";
      await stripSays(cola, LABELS, "before the new label");
      expect(await send(engine, { CorrectPhase: { change: { Put: { at: 1, label: "Breakdown" } } } })).toBe("Accepted");
      await outputIs(REST, "in the new Breakdown");
      await expect(blockOf(row, "Breakdown").first(), "the new Breakdown is selected").toHaveAttribute("aria-current", "true");
      await expect(drop, "the Drop at another place is not selected").not.toHaveAttribute("aria-current", "true");
      await stripSays(cola, "Intro, Breakdown, Breakdown, Drop, Outro", "after the new label");
      await stripSays(purple, LABELS, "of another song");
      await pressUndo(page);
      await outputIs(DROP_CUE_1, "after Undo of the new label");
      await dropSays(OLD, "after Undo of the new label");

      // The tool line under the facts has a button for each action, with its key. A label goes to the start of the selected phase.
      const toolOf = (label: string, key: string) => timeline.getByRole("button", { name: new RegExp(`^${label}\\b.*\\b${key}$`) });
      const labelTools = ["Intro", "Buildup", "Drop", "Breakdown", "Outro"].map((label, at) => toolOf(label, String(at + 1)));
      const [accept, playBefore, backTo, deletePhase] = [["Accept", "Y"], ["Play from 1 bar before", "P"], ["Back to analysis", "B"], ["Delete phase", "Backspace"]].map(([label, key]) => toolOf(label, key));
      const tools = [...labelTools, accept, playBefore, backTo, deletePhase];
      const toolsSay = async (off: Locator[], where: string) => {
        for (const tool of tools) {
          await expect(tool, `the tool line has each button ${where}`).toBeVisible();
          if (off.includes(tool)) await expect(tool, `the button is off ${where}`).toHaveAttribute("aria-disabled", "true");
          else await expect(tool, `the button is on ${where}`).not.toHaveAttribute("aria-disabled", "true");
        }
      };
      const fact = (text: string) => timeline.getByText(text, { exact: true });
      const selectedIs = (block: Locator, where: string) => expect(block, `the phase is selected ${where}`).toHaveAttribute("aria-current", "true");
      const [intro, breakdown] = ["Intro", "Breakdown"].map((label) => blockOf(row, label).first());

      await toolsSay([backTo], "for a phase of the data");
      await checkLayout(page, "the Timeline with a selected phase");
      // A press on a border selects the phase under the pointer, also when the hand slips by 2 px. It moves no border and no Playhead.
      const grip = await boxOf(border);
      for (const [block, x, side] of [[intro, grip.x + 4, "left"], [drop, grip.x + grip.width - 4, "right"]] as const) {
        await page.mouse.move(x, grip.y + grip.height / 2);
        await page.mouse.down();
        await page.mouse.move(x - 2, grip.y + grip.height / 2);
        await page.mouse.up();
        await selectedIs(block, `after a press on the ${side} part of its border`);
      }
      await noCorrection("after 2 presses on a border");
      expect(await playheadAt(engine), "a press on a border moves no Playhead").toBe(4000);
      await page.keyboard.press("4");
      await outputIs(REST, "after the key 4: the first Drop is a Breakdown");
      await selectedIs(breakdown, "with its new label");
      await expect(fact("Corrected in Bossylights")).toBeVisible();
      await expect(backTo, "Back to analysis is on for a corrected phase").not.toHaveAttribute("aria-disabled", "true");
      await labelTools[2].click();
      await outputIs(DROP_CUE_1, "after the button Drop");
      await selectedIs(drop, "with its new label");

      // The view Engine knows a correction as a press on the Song. The keys of the Timeline are not for the text of its rules, and not for its timeline while the Timeline does not show.
      const engineView = page.getByRole("region", { name: "Engine", exact: true });
      const both = "Engine and Timeline";
      expect(await send(engine, { StoreLayout: { name: both, columns: 12, rows: 8, regions: [{ view: "Engine", at: [1, 1, 12, 5] }, { view: "Timeline", at: [1, 6, 12, 3] }] } })).toBe("Accepted");
      for (const [layout, tab, target] of [
        [both, "Rules", engineView.getByRole("textbox", { name: "Rules and views", exact: true })],
        ["Engine", "Timeline", engineView.getByRole("slider", { name: "Time", exact: true })],
      ] as const) {
        const shows = barOf(page).getByRole("button", { name: layout, exact: true });
        await shows.click();
        await expect(shows).toHaveAttribute("aria-pressed", "true");
        await engineView.getByRole("button", { name: "Delay", exact: true }).click();
        await expect(engineView.locator('button[data-role="way"]'), "the way of the last correction").toHaveText([/^Desk window/, /^Presses/, /^Song/, /^Engine frame/, /^DDP to /]);
        await engineView.getByRole("button", { name: tab, exact: true }).click();
        await target.focus();
        for (const key of ["4", "y", "p", "b", "e", "Backspace", "Delete", "Escape"]) await page.keyboard.press(key);
        await outputIs(DROP_CUE_1, `after the keys in the tab ${tab} of the view Engine`);
      }
      expect(await send(engine, { RemoveLayout: { name: both } })).toBe("Accepted");
      await showLayout(page, "Song");
      await selectedIs(drop, "after the keys in the view Engine");
      await expect(timeline.getByRole("button", { name: /^Detail\b/ })).toHaveAttribute("aria-pressed", "false");

      // Delete phase needs no second press, with each of its 2 keys and with its button. The phase before it goes on over its time, and one Undo takes it back.
      const removals = [["Backspace", () => page.keyboard.press("Backspace")], ["Delete", () => page.keyboard.press("Delete")], ["the button", () => deletePhase.click()]] as const;
      for (const [by, remove] of removals) {
        await drop.click();
        await remove();
        await outputIs(REST, `after Delete phase with ${by}: the Intro goes on`);
        await selectedIs(intro, `after Delete phase with ${by}`);
        await pressUndo(page);
        await outputIs(DROP_CUE_1, `after Undo of Delete phase with ${by}`);
        await expect(borders, "the page has the phase again").toHaveCount(PHASES.length - 1);
      }
      // While Arrange is on, the keys are not for the Timeline: Delete removes a view there, and R, E, G, F and L change no toggle, so Record live stays off.
      await drop.click();
      const toggles = () => timeline.getByRole("button", { name: /^(Record live|Actions|Whole song|All grids|Detail)\b/ }).evaluateAll((all) => all.map((each) => [each.textContent, each.ariaPressed]));
      const togglesBefore = await toggles();
      expect(togglesBefore).toHaveLength(5);
      await arranging(page, async () => {
        for (const key of ["Backspace", "Delete", "4", "r", "e", "g", "f", "l"]) await page.keyboard.press(key);
      });
      await outputIs(DROP_CUE_1, "after the keys with Arrange on");
      expect((await query(engine)).record_live.on, "the key R starts no recording while Arrange is on").toBe(false);
      expect(await toggles(), "the toggles of the Timeline after the keys with Arrange on").toEqual(togglesBefore);

      // The operator types a shift and an angle in the 3D picture beside the Timeline (VISUALIZER-ROOM). The digits, Y, Backspace and Escape of the hand change no phase and end no selection of the Timeline.
      const room = "Room and Timeline";
      expect(await send(engine, { StoreLayout: { name: room, columns: 12, rows: 8, regions: [{ view: "Visualizer", at: [1, 1, 12, 5], draws: "3D" }, { view: "Timeline", at: [1, 6, 12, 3] }] } })).toBe("Accepted");
      await barOf(page).getByRole("button", { name: room, exact: true }).click();
      const { patch, room: roomBefore, song_phases: phasesBefore } = await query(engine);
      const [{ fixture }] = patch;
      expect(await request(engine, { Select: { press: { Fixture: { fixture } } } })).toBe("Accepted");
      const visualizer = page.getByRole("region", { name: "Visualizer", exact: true });
      await editRoom(visualizer);
      await selectedIs(drop, "beside the Visualizer");
      await canvasOf3D(visualizer).focus();
      await pressKeys(page, "M X 1 Enter R Y 15 Backspace Enter M 4 Escape");
      const typed = roomBefore.places.map((each) => (each.fixture === fixture ? { ...each, at: [each.at[0] + 1000, each.at[1], each.at[2]], turn: [each.turn[0], each.turn[1] + 10, each.turn[2]], own: true } : each));
      expect((await query(engine)).room.places, "the fixture has the typed shift and the typed angle").toEqual(typed);
      await afterEngine(async () => (await query(engine)).song_phases, { message: "the phases after the keys in the 3D picture" }).toEqual(phasesBefore);
      await outputIs(DROP_CUE_1, "after the keys in the 3D picture");
      await selectedIs(drop, "after the keys in the 3D picture");
      for (const _ of ["the angle", "the shift"]) await pressUndo(page);
      expect((await query(engine)).room, "the room after 2 Undo").toEqual(roomBefore);
      expect(await send(engine, { RemoveLayout: { name: room } })).toBe("Accepted");
      await showLayout(page, "Song");

      // Accept keeps a phase of the data as it is, as a correction: the light stays. Back to analysis takes the correction away.
      await breakdown.click();
      await expect(fact("Confidence 88 %")).toBeVisible();
      await page.keyboard.press("y");
      await expect(fact("Corrected in Bossylights")).toBeVisible();
      await selectedIs(breakdown, "after Accept");
      await outputIs(DROP_CUE_1, "after Accept");
      await backTo.click();
      await expect(fact("Confidence 88 %")).toBeVisible();
      await toolsSay([backTo], "after Back to analysis");
      await expect(fact("No correction of Bossylights"), "the Timeline says with no scroll why Back to analysis is off").toBeInViewport({ ratio: 1 });

      // B gives the border of the data back after a drag.
      await drop.click();
      await dragBorder(1, () => expect(target).toBeVisible());
      await outputIs(REST, "after the second drag");
      await expect(fact("Time 0:05.00")).toBeVisible();
      await page.keyboard.press("b");
      await outputIs(DROP_CUE_1, "after B: the border of the data");
      await dropSays(["Time 0:03.00", "Confidence 93 %"], "after B");
      expect(await boxOf(drop), "the first Drop has its old place").toEqual(before);

      // Escape ends the selection. Then a label adds a phase at the bar nearest to the Playhead, here in the Outro.
      const sizes = async () => (await Promise.all(tools.map(boxOf))).map(({ width, height }) => [width, height]);
      const sizesBefore = await sizes();
      await page.keyboard.press("Escape");
      await expect(drop, "Escape ends the selection").not.toHaveAttribute("aria-current", "true");
      await toolsSay([accept, playBefore, backTo, deletePhase], "with no selected phase");
      expect(await sizes(), "no button of the tool line changes its size").toEqual(sizesBefore);
      /** The place in ms where the new Drop starts, at bar 8, and the place 1 bar before it. */
      const [added, barBefore] = [15_000, 13_000];
      await jumpGives(added / 1000, REST, "in the Outro");
      await expect(timeline.getByText(/^New phase at bar 8\b/), "the Timeline says with no scroll what a label does").toBeInViewport({ ratio: 1 });
      for (const tool of [accept, playBefore, backTo, deletePhase]) await expect(tool, "a button that needs a phase says so").toHaveAccessibleDescription(/\bPress a phase first\b/);
      await page.keyboard.press("3");
      await outputIs(dimmed(DROP_CUE_1, 102), "after the key 3 with no selected phase: a Drop starts at the Playhead, with its hit");

      // P runs the Playhead from 1 bar before the selected phase, and this page has the sound. While PERFORM is on, it shows the reason and moves nothing.
      await expect(blockOf(row, "Drop")).toHaveCount(3);
      await blockOf(row, "Drop").last().click();
      await pressPerform(page, true);
      await page.keyboard.press("p");
      await expect(timeline.getByRole("alert"), "the reason of PERFORM").toHaveText(/The Playhead follows VirtualDJ/);
      expect(await playheadAt(engine), "P moves no Playhead while PERFORM is on").toBe(added);
      await pressPerform(page, false);
      await soundHolds(page, engine, "before P");
      await page.keyboard.press("p");
      // P sends Jump, and Play after the answer: the button Play shows the end of both.
      await expect(openSongOf(page).getByRole("button", { name: "Play", exact: true }), "Play shows that the Playhead runs after P").toHaveAttribute("aria-pressed", "true");
      await afterEngine(async () => (await query(engine)).open_song.runs, { message: "the Playhead runs after P" }).toBe(true);
      expect(await playheadAt(engine), "the Playhead runs from 1 bar before the Drop").toBe(barBefore);
      await hearsSong(page, "after P", barBefore);
      await outputIs(REST, "1 bar before the new Drop");
      await clock.advance(added - barBefore + STEP);
      await outputIs(dimmed(DROP_CUE_1, 102), "after the Playhead ran 1 bar, into the Drop");
      await pressTransport(page, "Pause");

      // Each action is 1 step of Undo: the 7 that are left give the phases of the data back.
      for (let step = 0; step < 7; step++) await pressUndo(page);
      await noCorrection("after 7 Undo");
      await jumpGives(4, DROP_CUE_1, "in the first Drop");

      // While the operator holds a border, the Playhead that runs out of the view turns no page: the border stays under the pointer. Escape gives the border back.
      await pressTransport(page, "Play");
      await dragBorder(1, async () => {
        const places = () => Promise.all([drop, timeline.locator(".timeline-target")].map(boxOf));
        const heldAt = await places();
        await clock.advance(Math.round(((await boxOf(row)).width / bar) * 2000));
        await expect(timeline.locator(".timeline-playhead"), "the Playhead is out of the view, and the view stays").toHaveCount(0);
        expect(await places(), "the Drop and the line of the border stay in their places").toEqual(heldAt);
        await page.keyboard.press("Escape");
      });
      await pressTransport(page, "Pause");
      await noCorrection("after Escape while the Playhead runs");
      await jumpGives(4, DROP_CUE_1, "in the first Drop, after the run");

      // The arrow keys move the border by 1 bar, and the border keeps the keys.
      await border.focus();
      for (const [key, lit] of [["ArrowRight", REST], ["ArrowLeft", DROP_CUE_1], ["ArrowRight", REST]] as const) {
        await page.keyboard.press(key);
        await outputIs(lit, `after ${key} on the border`);
      }
      // On a slow connection the page gets 2 changes in one picture, here a border that goes away and comes back. After an Undo, the next arrow key starts from the bar that the page shows.
      pictures.hold();
      for (const [key, lit] of [["ArrowLeft", DROP_CUE_1], ["ArrowRight", REST]] as const) {
        await page.keyboard.press(key);
        await afterRequests(() => litAt(engine), { message: `the output after ${key} on the border, while the page gets no picture` }).toEqual(lit);
      }
      await pictures.free();
      await pressUndo(page);
      await expect(phasesOf(page).nth(1), "the border is back after one Undo").toHaveText(/^Drop, bar 2\b/);
      await border.press("ArrowRight");
      await outputIs(REST, "after ArrowRight on the border that Undo moved");
      // The correction is only for this song.
      await openHeld(purple);
      await jumpGives(4, DROP_CUE_1, "in the first Drop of Purple Hat");
      await openHeld(cola);
      await jumpGives(4, REST, "in the Intro of Cola");

      // The show file keeps the corrections, and a second engine on it plays them.
      type Kept = { song_shows: { song: string; corrections?: object[] }[] };
      const keptOf = () => (JSON.parse(readFileSync(show, "utf8")) as Kept).song_shows.find(({ song }) => song === songs[cola].hash)?.corrections;
      await afterFile(show, keptOf).toEqual([{ start: 0, end: 5000, label: "Intro" }, { start: 5000, end: 7000, label: "Drop" }]);
      const copy = testInfo.outputPath("phases-corrected.bossylights");
      copyFileSync(show, copy);
      const again = await openShow(copy);
      await afterPicture(again, (picture) => phaseCountIn(picture, cola)).toBe(PHASES.length);
      await openSongs(page, again);
      await songsOf(page).nth(cola).click();
      await expect(phasesOf(page).nth(1)).toHaveText("Drop, bar 3, corrected in Bossylights");
      for (const name of ["Play", "Pause"] as const) await pressTransport(page, name);
      for (const [seconds, lit] of [[6, DROP_CUE_1], [4, REST], [5, dimmed(DROP_CUE_1, 102)]] as const) {
        await jumpTo(page, seconds * 1000);
        await afterEngine(() => litAt(again), { message: `the second engine at 0:0${seconds}` }).toEqual(lit);
      }
    });

    // FIRST-PHASE (owner, 2026-12-26): Bossylights has no phase of its own until the operator edits one, and each bar of a song with phases has one. So the first label of a song with only bars is a phase over the full song.
    // Each Drop has Cue stack 1, whose Cue 1 starts again after each 12 s of the phase, and its hit is over 1 s after its start. The Outro has no cue stack.
    test("@FIRST-PHASE @PHASE-EDIT @PHASE-SAVE @UNDO In a song with bars and no phase, the first label of the operator makes 1 phase over the full song, and the output has the light of its cue stack from the start to the end. A second label starts its phase at its bar, Undo, Discard and Back to analysis give the song with no phase back, and a new show has the light after Save. A song with only the beat grid of a deck gets phases too, its Save is off with the reason, and a recording has no bars and takes no label", { tag: ["@SMALL-REST", "@TAKE-REST"] }, async ({ engine, openShow, show, page, clock, network, songData }, testInfo) => {
      test.slow();
      const newShow = testInfo.outputPath("first-phase-new.bossylights");
      copyFileSync(show, newShow);
      const { songs, purple, cola, deep, analyse, outputIs, jumpGives, openHeld } = await phaseSongs({ engine, page, clock, network, songData }, testInfo);
      const own = join(songData!, "Musicky", "corrections", "0000000000000002", "bossylights.json");
      const timeline = timelineOf(page);
      const row = rowOf(page, "Phases");
      const button = (name: string) => timeline.getByRole("button", { name: new RegExp(`^${name}\\b`) });
      type Kept = { song_shows?: { song: string; corrections?: object[] }[] };
      const keptOf = (at: number) => () => (JSON.parse(readFileSync(show, "utf8")) as Kept).song_shows?.find(({ song }) => song === songs[at].hash)?.corrections;
      const labelsAre = async (on: boolean, where: string) => {
        for (const label of LABELS) {
          const check = expect(button(label), `the label ${label} is ${on ? "on" : "off"} ${where}`);
          await (on ? check.not : check).toHaveAttribute("aria-disabled", "true");
        }
      };
      /** The song at `at` has the phases `phases` from the operator, as Open song and the Song list say it. With none, it has no phase and no fault. */
      const phasesAre = async (at: number, phases: [label: string, bar: number][], saved: boolean, where: string) => {
        await expect(phasesOf(page), `Open song ${where}`).toHaveText(phases.map(([label, bar]) => `${label}, bar ${bar}, corrected in Bossylights`));
        await expect(stripOf(page, at), `the strip ${where}`).toHaveAccessibleName(phases.length ? `Phases: ${phases.map(([label]) => label).join(", ")}` : "No phases");
        await expect(openSongOf(page).getByText("No phases", { exact: true }), `No phases ${where}`).toHaveCount(phases.length ? 0 : 1);
        await expect(songsOf(page).nth(at).getByText("Not saved", { exact: true }), `Not saved ${where}`).toHaveCount(saved ? 0 : 1);
        expect((await query(engine)).song_phases.length, `the songs with a draft ${where}`).toBe(saved ? 0 : 1);
        await labelsAre(true, where);
      };
      /** The last place in s where Cue 1 of a Drop over the full song at `at` starts again and 1 s of it is over. */
      const lastOf = (at: number) => 12 * Math.floor((songs[at].length / 1000 - 2) / 12) + 1;

      analyse(cola, []);
      await afterPicture(engine, (picture) => phaseCountIn(picture, cola)).toBe(0);
      await openHeld(cola);
      await jumpGives(13, REST, "in the song with no phase");
      await phasesAre(cola, [], true, "with no edit");
      await expect(timeline.getByText(/\bNew phase over the full song\b/), "the Timeline says what the first label does").toBeVisible();
      await expect(timeline.getByText(/New phase at bar|Press a phase first/), "with no phase there is none to press").toHaveCount(0);
      expect(existsSync(own), "with no edit there is no file of Bossylights").toBe(false);

      // The first label, with the Playhead far from the start.
      await page.keyboard.press("3");
      await outputIs(DROP_CUE_1, "after the key 3");
      await phasesAre(cola, [["Drop", 1]], false, "after the first label");
      await expect(blockOf(row, "Drop")).toHaveCount(1);
      await checkLayout(page, "the Timeline with the first phase");
      await jumpGives(0, dimmed(DROP_CUE_1, 102), "at the start of the song, in the hit");
      await jumpGives(1, DROP_CUE_1, "after the hit");
      expect(lastOf(cola), "the song is longer than the first places").toBeGreaterThan(15);
      await jumpGives(lastOf(cola), DROP_CUE_1, "near the end of the song");
      await afterFile(show, keptOf(cola)).toEqual([{ start: 0, end: songs[cola].length, label: "Drop" }]);
      expect(existsSync(own), "without Save the desk writes nothing").toBe(false);

      // The second label starts its phase at its bar.
      await jumpGives(15, DROP_MIDDLE, "in the Fade in of Cue 2");
      await expect(timeline.getByText(/\bNew phase at bar 8\b/)).toBeVisible();
      await button("Outro Key 5").click();
      await outputIs(REST, "after the label Outro");
      await phasesAre(cola, [["Drop", 1], ["Outro", 8]], false, "after the second label");
      await jumpGives(13, DROP_CUE_1, "in the last bar of the Drop");
      await jumpGives(lastOf(cola), REST, "near the end of the song, in the Outro");

      // Each label is 1 step of Undo.
      await pressUndo(page);
      await outputIs(DROP_CUE_1, "after one Undo");
      await phasesAre(cola, [["Drop", 1]], false, "after one Undo");
      await pressUndo(page);
      await outputIs(REST, "after 2 Undo");
      await phasesAre(cola, [], true, "after 2 Undo");
      await afterFile(show, keptOf(cola)).toBeUndefined();

      // REPAIR-RECORDING: the operator makes a cue with Record as cue before the first phase. The cue belongs to the phase that a label makes around it, so its light goes with the border of the phase. Undo takes each of it back.
      const CUE = moverAt(255);
      await jumpGives(5, REST, "before the new cue");
      await useLayout(page, "Programmer");
      await showFader(page, "Intensity");
      await moverToFull(page, engine);
      await showLayout(page, "Song");
      await page.keyboard.press("Shift+R");
      await expect(rowOf(page, "Cues").getByRole("button", { name: /^Cue \d/ })).toHaveCount(1);
      await outputIs(CUE, "after Record as cue");
      await page.keyboard.press("Escape");
      await jumpGives(4, REST, "before the start of the cue");
      await page.keyboard.press("1");
      await expect(blockOf(row, "Intro")).toHaveCount(1);
      await jumpGives(3, REST, "at the start of bar 2");
      await page.keyboard.press("5");
      await expect(blockOf(row, "Outro")).toHaveCount(1);
      await jumpGives(6, CUE, "in the cue, in the new phases");
      const start = row.getByRole("separator", { name: /^Border at the start of Outro 1\b/ });
      /** The Intro lasts 3 s, and a bar lasts 2 s. */
      const bar = async () => ((await boxOf(blockOf(row, "Intro"))).width * 2) / 3;
      while ((await start.count()) === 0 || (await bar()) < 60) await zoomAt(page, (await boxOf(blockOf(row, "Intro"))).x + 1, await middleOf(rowOf(page, "Time and Bar")));
      const grip = await boxOf(start);
      const [from, middle] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
      const later = from + (await bar());
      await page.mouse.move(from, middle);
      await page.mouse.down();
      await page.mouse.move(later, middle, { steps: 4 });
      await page.mouse.up();
      await expect(phasesOf(page)).toHaveText(["Intro, bar 1, corrected in Bossylights", "Outro, bar 3, corrected in Bossylights"]);
      await outputIs(REST, "after the drag of the border");
      await jumpGives(7, CUE, "at the new start of the cue");
      await pressUndo(page);
      await jumpGives(5, CUE, "after Undo of the drag");
      for (let undo = 0; undo < 2; undo++) await pressUndo(page);
      await phasesAre(cola, [], true, "after Undo of the 2 labels");
      await outputIs(CUE, "after Undo of the 2 labels");
      // Undo of Record as cue gives the values back to the hand.
      await pressUndo(page);
      await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
      await outputIs(REST, "after Undo of the cue and Release");
      await jumpGives(lastOf(cola), REST, "near the end of the song, with no phase again");

      // Discard with no Save before, and Back to analysis, take the phase away too.
      await page.keyboard.press("3");
      await outputIs(DROP_CUE_1, "after the key 3 again");
      await button("Discard").click();
      await outputIs(REST, "after Discard");
      await phasesAre(cola, [], true, "after Discard");
      await page.keyboard.press("3");
      await outputIs(DROP_CUE_1, "after the key 3, before Back to analysis");
      await blockOf(row, "Drop").click();
      await page.keyboard.press("b");
      await outputIs(REST, "after Back to analysis");
      await phasesAre(cola, [], true, "after Back to analysis");
      await page.keyboard.press("Escape");

      // Save and open keep the light.
      await page.keyboard.press("3");
      await outputIs(DROP_CUE_1, "after the key 3, before Save");
      await jumpGives(15, DROP_MIDDLE, "before the Outro");
      await page.keyboard.press("5");
      await outputIs(REST, "after the key 5");
      await button("Save").click();
      await phasesAre(cola, [["Drop", 1], ["Outro", 8]], true, "after Save");
      await jumpGives(13, DROP_CUE_1, "after Save, in the Drop");
      await jumpGives(lastOf(cola), REST, "after Save, in the Outro");
      expect(JSON.parse(readFileSync(own, "utf8"))).toMatchObject({
        schema: "song-corrections/1",
        program: "bossylights",
        song: { id: "0000000000000002", audio: songs[cola].hash },
        sections: [{ start: 0, end: 15, label: "drop" }, { start: 15, end: songs[cola].length / 1000, label: "outro" }],
      });
      await afterFile(show, keptOf(cola)).toBeUndefined();
      const again = await openShow(newShow);
      const { address } = await network.plug("New show");
      expect(await send(again, { SetOutput: { output: OUTPUT, kind: { Ddp: { address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
      await openSongs(page, again);
      await addFolder(again, testInfo.outputPath("songs"));
      await expect(songsOf(page)).toHaveCount(3);
      const place = ((await query(again)).songs as unknown as { hash: string }[]).findIndex(({ hash }) => hash === songs[cola].hash);
      await songsOf(page).nth(place).click();
      await expect(phasesOf(page), "the new show has the phases of the song").toHaveText(["Drop, bar 1, corrected in Bossylights", "Outro, bar 8, corrected in Bossylights"]);
      for (const name of ["Play", "Pause"] as const) await pressTransport(page, name);
      for (const [seconds, lit] of [[1, DROP_CUE_1], [15, REST], [13, DROP_CUE_1], [lastOf(cola), REST]] as const) {
        await jumpTo(page, seconds * 1000);
        await afterEngine(() => litAt(again), { message: `the second engine at ${seconds} s` }).toEqual(lit);
      }
      await openSongs(page, engine);

      // Deep Control has no song data, and a deck gives it its beat grid. A label makes a phase there too. The corrections have no place in the song data, so Save is off with the reason, and the show file keeps the edit.
      const NO_DATA = "This song has no song data. The show file keeps the changes.";
      const songDataIs = (id: string, at: number) => writeNew(join(songData!, "QLC+", "edm-analysis", "index.json"), JSON.stringify({ [id]: { path: join(MUSIC, DEEP_CONTROL), title: songs[at].title, duration: songs[at].length / 1000 } }));
      writeNew(join(songData!, "QLC+", "edm-analysis", "index.json"), JSON.stringify(Object.fromEntries([purple, cola].map((at, index) => [`000000000000000${index + 1}`, { path: join(MUSIC, [PURPLE_HAT, COLA][index]), title: songs[at].title, duration: songs[at].length / 1000 }]))));
      await afterPicture(engine, (picture) => dataIn(picture, deep)).toBe("None");
      await openHeld(deep);
      await labelsAre(false, "for a song with no bars");
      await expect(timeline.getByText(NO_DATA), "a song with nothing to save needs no reason").toHaveCount(0);
      await deckReports(engine, clock)({ "deck 1 get_filepath": testInfo.outputPath("songs", DEEP_CONTROL), "deck 1 loaded": "on", "deck 1 get_firstbeat": 1000, "deck 1 get_bpm": 120, "deck 1 get_pitch_value": 100 });
      await phasesAre(deep, [], true, "with the beat grid of the deck");
      await jumpGives(13, REST, "in the song of the deck");
      await page.keyboard.press("3");
      await outputIs(DROP_CUE_1, "after the key 3 in the song of the deck");
      await phasesAre(deep, [["Drop", 1]], false, "for the song of the deck");
      await expect(blockOf(row, "Drop")).toHaveCount(1);
      // The song has no song data, then data in a new form, then data that is not JSON.
      const deepData = join(songData!, "QLC+", "edm-analysis", "final", "0000000000000003.json");
      const reasons: [data: SongData, reason: string, write: () => void][] = [
        ["None", NO_DATA, () => {}],
        ["NewForm", "The song data has a new form. Update Bossylights.", () => { writeNew(deepData, analysisOf(songs[deep].length / 1000, "qlcplus-edm-final/4")); songDataIs("0000000000000003", deep); }],
        ["Unread", "The desk cannot read the song data.", () => writeNew(deepData, "{")],
      ];
      for (const [data, reason, write] of reasons) {
        write();
        await afterPicture(engine, (picture) => dataIn(picture, deep)).toBe(data);
        await expect(button("Save"), `Save is off with the data ${data}`).toHaveAttribute("aria-disabled", "true");
        await expect(button("Save"), `why Save is off with the data ${data}`).toHaveAccessibleDescription(reason);
        await expect(timeline.getByText(reason, { exact: true }), `the reason with the data ${data}`).toBeVisible();
        await expect(button("Discard"), `Discard is on with the data ${data}`).not.toHaveAttribute("aria-disabled", "true");
        await phasesAre(deep, [["Drop", 1]], false, `with the data ${data}`);
        await outputIs(DROP_CUE_1, `with the data ${data}`);
      }
      await checkLayout(page, "the Timeline with the reason why Save is off");
      await afterFile(show, keptOf(deep)).toEqual([{ start: 0, end: songs[deep].length, label: "Drop" }]);

      // A recording has no bars.
      await songListOf(page).getByRole("button", { name: "New recording", exact: true }).click();
      await songsOf(page).nth(3).click();
      await expect(openSongOf(page).getByText("No phases", { exact: true })).toBeVisible();
      await labelsAre(false, "for a recording");
      expect(await send(engine, { LabelPlayhead: { label: "Drop" } })).toEqual({ Refused: { reason: "NotACommand" } });
    });

    // PHASE-SAVE, PHASE-PROJECT (owner, 2026-12-25): Save writes the corrections of the open song into the shared folder, in the form that Musicky reads, and never into the song file. The corrections then belong to the song:
    // each show has them. Until Save the show file keeps them as a draft, and the song says Not saved. A Save and a Discard are in the last line of the foot of the Timeline.
    // PHASE-PROJECT: each section of the file has in its own field `analysis` what the analysis said in its range. When the analysis says another thing there, the correction stays: its block on the Timeline has `data-changed`, and its facts say Analysis changed.
    test("@PHASE-SAVE @PHASE-PROJECT @UNDO The operator corrects 2 phases and presses Save: the light stays, the file of Bossylights has the corrections, and a new show with the same song gives the same light. Undo and Discard work after a Save, a Save with no correction takes the file away, and the song file and the file of Musicky keep their bytes. A new analysis keeps the corrections: each one whose range it changed says Analysis changed, the other phases follow it, and Accept and Save end the mark of one correction only", async ({ engine, openShow, show, page, clock, network, songData, frames }, testInfo) => {
      test.slow();
      const newShow = testInfo.outputPath("phases-new.bossylights");
      copyFileSync(show, newShow);
      const { device, songs, cola, analyse, outputIs, jumpGives, openHeld } = await phaseSongs({ engine, page, clock, network, songData }, testInfo);
      const folder = testInfo.outputPath("songs");
      const fileOf = (program: string) => join(songData!, "Musicky", "corrections", "0000000000000002", `${program}.json`);
      const own = fileOf("bossylights");
      const songFile = join(folder, COLA);
      const songBytes = readFileSync(songFile);
      const timeline = timelineOf(page);
      const row = rowOf(page, "Phases");
      const drops = blockOf(row, "Drop");
      const [save, discard, backTo] = ["Save", "Discard", "Back to analysis"].map((name) => timeline.getByRole("button", { name: new RegExp(`^${name}\\b`) }));
      const notSaved = songsOf(page).nth(cola).getByText("Not saved", { exact: true });
      type Kept = { song_shows: { song: string; corrections?: object[] }[] };
      const keptOf = () => (JSON.parse(readFileSync(show, "utf8")) as Kept).song_shows.find(({ song }) => song === songs[cola].hash)?.corrections;
      const isOff = async (button: Locator, off: boolean, where: string) => {
        if (off) await expect(button, `the button is off ${where}`).toHaveAttribute("aria-disabled", "true");
        else await expect(button, `the button is on ${where}`).not.toHaveAttribute("aria-disabled", "true");
      };
      /** Whether the song has a draft, as the Song list, Save, Discard and the picture say it. */
      const draftIs = async (draft: boolean, where: string) => {
        await expect(notSaved, `the Song list ${where}`).toHaveCount(draft ? 1 : 0);
        await expect(songListOf(page).getByText("Not saved", { exact: true }), `no other song is Not saved ${where}`).toHaveCount(draft ? 1 : 0);
        await expect(save, `Save ${where}`).toContainText(draft ? "Not saved" : "No changes");
        await isOff(save, !draft, where);
        await isOff(discard, !draft, where);
        expect((await query(engine)).song_phases.length, `the songs with a draft ${where}`).toBe(draft ? 1 : 0);
      };
      /** Zooms in until the first Drop is wide enough to have a border to drag. */
      const zoomIn = async () => {
        await expect(blockOf(row, "Outro")).toBeVisible();
        const [left, time] = [(await boxOf(blockOf(row, "Intro").first())).x, await middleOf(rowOf(page, "Time and Bar"))];
        while ((await boxOf(drops.first())).width < 120) await zoomAt(page, left + 1, time);
      };
      const border = row.getByRole("separator", { name: /^Border at the start of Drop 1\b/ });

      await openHeld(cola);
      await jumpGives(4, DROP_CUE_1, "in the first Drop");
      await zoomIn();
      await draftIs(false, "before the first correction");
      const places = await pressPlacesOf(page);

      // Between the write of Save and the next reading of the desk, the last press of the operator counts. A file that gives its text only when the test closes it holds the reader. The first open engine is the only one.
      // The file is the analysis of another song. No other thread opens it, but the waveform of the page also reads each file of corrections, and on macOS only one of 2 readers of a pipe sees its end.
      const uncorrected = ["Intro, bar 1, confidence 91 %", "Drop, bar 2, confidence 93 %", "Breakdown, bar 4, confidence 88 %", "Drop, bar 5, confidence unknown", "Outro, bar 7, confidence 90 %"];
      const holdReader = async () => {
        const gate = join(songData!, "QLC+", "edm-analysis", "final", "0000000000000003.json");
        const text = readFileSync(gate, "utf8");
        const pipe = testInfo.outputPath("held-reader");
        execFileSync("mkfifo", [pipe]);
        const held = await open(pipe, "r+"); // Before the reader can find it: macOS can lose the end of a pipe that both open at the same time.
        linkSync(pipe, `${gate}.new`);
        renameSync(`${gate}.new`, gate);
        await held.writeFile(" ".repeat(1 << 20)); // More than a pipe holds, so this ends only when the reader reads. JSON can start with spaces.
        const endAgain = () => open(pipe, constants.O_WRONLY | constants.O_NONBLOCK).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENXIO") throw error; // No reader has the pipe.
        });
        /** The reader goes on: the corrections of Bossylights that it reads start at `starts`, in ms. */
        return async (starts: number[]) => {
          writeNew(gate, text);
          await held.writeFile(text);
          await held.close();
          // A reader can miss the end, also when it is the only one. So the pipe ends again until the reader has closed it.
          for (let end = await endAgain(); end; end = await endAgain()) await end.close();
          rmSync(pipe);
          await afterPicture(engine, (picture) => (dataIn(picture, cola) as { Read: { phases: { from: string; start: number }[] } }).Read.phases.filter(({ from }) => from === "Bossylights").map(({ start }) => start), { message: "the desk has read the file of Bossylights" }).toEqual(starts);
        };
      };
      await border.press("ArrowRight");
      await outputIs(REST, "with the first Drop from 0:05");
      await draftIs(true, "before the Save that the desk has not read");
      let readOn = await holdReader();
      const heldAt = await clock.now();
      await clock.advance(2 * STEP);
      expect(await request(engine, "SaveCorrections")).toBe("Accepted");
      expect(existsSync(own), "the file is there, and the reader has not read it").toBe(true);
      expect(await send(engine, "DiscardCorrections")).toBe("Accepted");
      await clock.advance(2 * STEP);
      await outputIs(REST, "after Discard directly after Save: the saved corrections count");
      await readOn([0, 5000]);
      await draftIs(false, "after Save, Discard and the reading");
      await clock.advance(2 * STEP);
      await outputIs(REST, "after the reading");
      await clock.now(); // Each frame is in the log.
      expect(changesAfter(frames(), device.name, heldAt).map(({ lit }) => lit), "Save and Discard change no output").toEqual([REST]);

      // The last edit takes the first Drop back to the state before the Save. It is another state than the file, so it is a draft.
      await border.press("ArrowLeft");
      await outputIs(DROP_CUE_1, "with the first Drop from 0:03 again");
      await draftIs(true, "before the second Save that the desk has not read");
      readOn = await holdReader();
      expect(await request(engine, "SaveCorrections")).toBe("Accepted");
      await border.press("ArrowRight");
      await outputIs(REST, "after an edit directly after Save");
      await readOn([0, 3000]);
      await outputIs(REST, "after the reading: the last edit counts, and not the file");
      await draftIs(true, "after Save, an edit and the reading");
      rmSync(dirname(own), { recursive: true });
      await discard.click();
      await expect(phasesOf(page)).toHaveText(uncorrected);
      await draftIs(false, "with no file");
      await outputIs(DROP_CUE_1, "with no file");

      // The first Drop starts 1 bar later, and the second Drop is a Breakdown. Both are a draft: no file has them but the show file.
      const { x, y, width, height } = await boxOf(border);
      const [from, middle, bar] = [x + width / 2, y + height / 2, (await boxOf(drops.first())).width / 2];
      await page.mouse.move(from, middle);
      await page.mouse.down();
      await page.mouse.move(from + bar, middle, { steps: 4 });
      await page.mouse.up();
      await outputIs(REST, "after the drag");
      await drops.nth(1).click();
      await page.keyboard.press("4");
      const corrected = ["Intro, bar 1, corrected in Bossylights", "Drop, bar 3, corrected in Bossylights", "Breakdown, bar 4, confidence 88 %", "Breakdown, bar 5, corrected in Bossylights", "Outro, bar 7, confidence 90 %"];
      await expect(phasesOf(page), "Open song has both corrections").toHaveText(corrected);
      await draftIs(true, "after 2 corrections");
      expect(await pressPlacesOf(page), "Not saved comes, and nothing that the operator presses moves").toEqual(places);
      await checkLayout(page, "the Timeline with Save and Discard");
      expect(existsSync(dirname(own)), "without Save the desk writes nothing").toBe(false);
      await afterFile(show, keptOf).toEqual([{ start: 0, end: 5000, label: "Intro" }, { start: 5000, end: 7000, label: "Drop" }, { start: 9000, end: 13_000, label: "Breakdown" }]);

      // Save changes no light, and the strip of the song never shows other phases while the desk reads its own file.
      const strip = stripOf(page, cola);
      await strip.evaluate((element) => {
        const seen = [element.getAttribute("aria-label")];
        Object.assign(window, { seenPhases: seen });
        new MutationObserver(() => seen.push(element.getAttribute("aria-label"))).observe(element, { attributes: true });
      });
      const holds = await clock.now();
      await clock.advance(2 * STEP);
      await save.click();
      await draftIs(false, "after Save");
      await clock.advance(2 * STEP);
      await outputIs(REST, "after Save");
      await clock.now(); // Each frame is in the log.
      expect(changesAfter(frames(), device.name, holds).map(({ lit }) => lit), "Save changes no output").toEqual([REST]);
      await expect(phasesOf(page), "Open song has the same phases after Save").toHaveText(corrected);
      const seen = await page.evaluate(() => (window as unknown as { seenPhases: string[] }).seenPhases);
      expect([...new Set(seen)], "each picture during Save has the corrected phases").toEqual(["Phases: Intro, Drop, Breakdown, Breakdown, Outro"]);
      const written = JSON.parse(readFileSync(own, "utf8"));
      expect(written).toMatchObject({
        schema: "song-corrections/1",
        program: "bossylights",
        song: { id: "0000000000000002", audio: songs[cola].hash, path: songFile, seconds: songs[cola].length / 1000 },
        sections: [{ start: 0, end: 5, label: "intro" }, { start: 5, end: 7, label: "drop" }, { start: 9, end: 13, label: "breakdown" }],
      });
      expect(written.saved).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
      await afterFile(show, keptOf, { message: "the show file has no draft after Save" }).toBeUndefined();
      const savedBytes = readFileSync(own);

      // Musicky then corrects another part, 13 s to 15 s. Both corrections show, and each program keeps its own file.
      writeNew(fileOf("musicky"), JSON.stringify({ ...JSON.parse(correctionsOf("musicky", "buildup")), song: { id: "0000000000000002", audio: songs[cola].hash }, sections: [{ start: 13, end: 15, label: "buildup" }] }));
      const musickyBytes = readFileSync(fileOf("musicky"));
      const withMusicky = [...corrected.slice(0, 4), "Buildup, bar 7, corrected in Musicky", "Outro, bar 8"];
      await expect(phasesOf(page), "the corrections of both programs").toHaveText(withMusicky);
      expect(readFileSync(own)).toEqual(savedBytes);
      await draftIs(false, "after the file of Musicky");

      // The corrections belong to the song: a second engine with a new show, which has the same song, gives the same light.
      const again = await openShow(newShow);
      const { address } = await network.plug("New show");
      expect(await send(again, { SetOutput: { output: OUTPUT, kind: { Ddp: { address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
      await openSongs(page, again);
      await addFolder(again, folder);
      await expect(songsOf(page)).toHaveCount(3);
      const place = ((await query(again)).songs as unknown as { hash: string }[]).findIndex(({ hash }) => hash === songs[cola].hash);
      await songsOf(page).nth(place).click();
      await expect(phasesOf(page), "the new show has the phases of the song").toHaveText(withMusicky);
      for (const name of ["Play", "Pause"] as const) await pressTransport(page, name);
      for (const [seconds, lit] of [[4, REST], [5, dimmed(DROP_CUE_1, 102)], [6, DROP_CUE_1], [10, REST]] as const) {
        await jumpTo(page, seconds * 1000);
        await afterEngine(() => litAt(again), { message: `the second engine at 0:${String(seconds).padStart(2, "0")}` }).toEqual(lit);
      }
      await openSongs(page, engine);
      await zoomIn();

      // Undo after a Save gives the old phases back, also with the new file. The song has a draft again, and the file stays.
      await pressUndo(page);
      await outputIs(REST, "after one Undo: only the Breakdown is a Drop again");
      await expect(phasesOf(page).nth(3)).toHaveText("Drop, bar 5, confidence unknown");
      await pressUndo(page);
      await outputIs(DROP_CUE_1, "after 2 Undo");
      await draftIs(true, "after 2 Undo");
      expect(readFileSync(own), "Undo writes no file").toEqual(savedBytes);
      // The show file knows this draft with no correction from a song with no draft.
      await afterFile(show, keptOf).toEqual([]);
      const copy = testInfo.outputPath("phases-draft.bossylights");
      copyFileSync(show, copy);
      const kept = await openShow(copy);
      await afterPicture(kept, (picture) => phaseCountIn(picture, cola)).toBe(withMusicky.length);
      expect((await query(kept)).song_phases.length, "a second engine opens the draft").toBe(1);

      // Discard takes the saved corrections again. It is one step of Undo.
      await discard.click();
      await outputIs(REST, "after Discard");
      await draftIs(false, "after Discard");
      await pressUndo(page);
      await outputIs(DROP_CUE_1, "after Undo of Discard");
      await draftIs(true, "after Undo of Discard");
      await discard.click();
      await outputIs(REST, "after the second Discard");
      await expect(phasesOf(page)).toHaveText(withMusicky);
      expect(readFileSync(own), "Discard writes no file").toEqual(savedBytes);

      // Back to analysis on each correction, then Save. A folder that takes no file gives the reason, and the draft stays. The next Save takes the file of Bossylights away.
      for (const block of [drops.first(), blockOf(row, "Breakdown").nth(1), blockOf(row, "Intro")]) {
        await block.click();
        await isOff(backTo, false, "for a correction");
        await backTo.click();
        await isOff(backTo, true, "after Back to analysis");
      }
      await outputIs(DROP_CUE_1, "after Back to analysis");
      await draftIs(true, "after Back to analysis");
      chmodSync(dirname(own), 0o555);
      try {
        await save.click();
        await expect(timeline.getByText("The desk did not save the corrections. Try again.", { exact: true })).toBeVisible();
        await draftIs(true, "after a Save that failed");
        expect(readFileSync(own), "a Save that failed keeps the file").toEqual(savedBytes);
      } finally {
        chmodSync(dirname(own), 0o755);
      }
      await save.click();
      await draftIs(false, "after a Save with no correction");
      await outputIs(DROP_CUE_1, "after a Save with no correction");
      expect(existsSync(own), "no correction is left, so the file is gone").toBe(false);

      // Another program, or a newer desk, wrote the file of Bossylights in a form that this desk does not know: Save is off with the reason, and no request writes over the file.
      await border.press("ArrowRight");
      await outputIs(REST, "after the border moved again");
      await draftIs(true, "after the border moved again");
      writeNew(own, savedBytes.toString().replace("song-corrections/1", "song-corrections/2"));
      const newerBytes = readFileSync(own);
      expect(newerBytes).not.toEqual(savedBytes);
      await expect(timeline, "why Save is off").toContainText("The corrections of Bossylights have a new form. Update Bossylights.");
      await isOff(save, true, "for a new form");
      await isOff(discard, false, "for a new form");
      expect(await request(engine, "SaveCorrections")).toBe("Failed");
      expect(readFileSync(own), "the file in the new form stays").toEqual(newerBytes);

      expect(readFileSync(fileOf("musicky")).equals(musickyBytes), "the file of Musicky keeps its bytes").toBe(true);

      // PHASE-PROJECT. The 2 files of the corrections go, and Discard takes the draft: the song has its analysis alone. The Outro gets Cue stack 2, which is red.
      rmSync(own);
      rmSync(fileOf("musicky"));
      await discard.click();
      await draftIs(false, "with no correction");
      await expect(phasesOf(page)).toHaveText(uncorrected);
      expect(await send(engine, { PutPhaseStack: { cell: { Show: { label: "Outro", hit: false } }, stack: 2, alone: false } })).toBe("Accepted");
      const redOutro = { ...REST, ...RED };
      await jumpGives(14, redOutro, "in the Outro");
      await jumpGives(4, DROP_CUE_1, "in the first Drop");

      // The operator accepts the first Drop, starts the second Drop 1 bar later and saves. Each section of the file keeps what the analysis says in its range.
      type Said = { start: number; end: number; label: string; analysis?: Said[] };
      /** The sections of the file of Bossylights, each as its times in ms, its label and what the analysis said there. */
      const inFile = () => {
        const inMs = (parts: Said[]): unknown[] => parts.map(({ start, end, label, analysis }) => [Math.round(1000 * start), Math.round(1000 * end), label, ...(analysis ? [inMs(analysis)] : [])]);
        return inMs((JSON.parse(readFileSync(own, "utf8")) as { sections: Said[] }).sections);
      };
      const savedBreakdown = [7000, 11_000, "breakdown", [[7000, 9000, "breakdown"], [9000, 11_000, "drop"]]];
      const savedDrop = [11_000, 13_000, "drop", [[11_000, 13_000, "drop"]]];
      await drops.first().click();
      await page.keyboard.press("y");
      await draftIs(true, "after Accept");
      await row.getByRole("separator", { name: /^Border at the start of Drop 2\b/ }).press("ArrowRight");
      await expect(phasesOf(page)).toHaveText(["Intro, bar 1, confidence 91 %", "Drop, bar 2, corrected in Bossylights", "Breakdown, bar 4, corrected in Bossylights", "Drop, bar 6, corrected in Bossylights", "Outro, bar 7, confidence 90 %"]);
      // An edit that is no correction comes before the Save. Its Undo after the Save brings no draft back, so the marks come with the next analysis.
      expect(await send(engine, { PutPhaseStack: { cell: { Show: { label: "Drop", hit: false } }, stack: 2, alone: false } })).toBe("Accepted");
      await outputIs({ ...DROP_CUE_1, ...RED }, "with Cue stack 2 for each Drop");
      await save.click();
      await draftIs(false, "after the Save of 3 corrections");
      await pressUndo(page);
      await outputIs(DROP_CUE_1, "after Undo of Cue stack 2");
      await draftIs(false, "after Undo of an edit that is no correction");
      expect(inFile()).toEqual([[3000, 7000, "drop", [[3000, 7000, "drop"]]], savedBreakdown, savedDrop]);

      // Before a new analysis, no correction has the mark.
      const marked = row.locator("[data-changed]");
      const fact = (text: string) => timeline.getByText(text, { exact: true });
      await drops.first().click();
      await expect(fact("Corrected in Bossylights")).toBeVisible();
      await expect(fact("Analysis changed")).toHaveCount(0);
      await expect(marked, "no mark before a new analysis").toHaveCount(0);
      /** The place and the size of the block of the first Drop. The height of its row in the view does not count. */
      const firstDropBox = async () => {
        const { x, width, height } = await boxOf(drops.first());
        return { x, width, height };
      };
      const unmarked = await firstDropBox();

      // A new analysis comes, with each phase after the Intro 6 bars later: so each correction is in its Intro. The corrections keep their times and have the mark, and the phases with no correction follow the analysis.
      analyse(cola, PHASES.map(([label, bar, confidence]): Sections[number] => [label, bar && bar + 6, confidence]));
      await expect(phasesOf(page), "the phases of the new analysis around the corrections").toHaveText(["Intro, bar 1, confidence 91 %", "Drop, bar 2, corrected in Bossylights", "Breakdown, bar 4, corrected in Bossylights", "Drop, bar 6, corrected in Bossylights", "Intro, bar 7", "Drop, bar 8, confidence 93 %", "Breakdown, bar 10, confidence 88 %", "Drop, bar 11, confidence unknown", "Outro, bar 13, confidence 90 %"]);
      await expect(marked, "each correction has the mark").toHaveText([/^Drop/, /^Breakdown/, /^Drop/]);
      await draftIs(false, "after a new analysis with no edit");
      await expect(fact("Analysis changed"), "the facts of the selected Drop").toBeVisible();
      await expect(fact("Corrected in Bossylights")).toBeVisible();
      await blockOf(row, "Intro").first().click();
      await expect(fact("Confidence 91 %")).toBeVisible();
      await expect(fact("Analysis changed"), "a phase with no correction").toHaveCount(0);
      expect(await firstDropBox(), "the correction keeps its time, and the mark changes no size").toEqual(unmarked);
      for (const [seconds, lit, where] of [
        [12, DROP_CUE_1, "in the second Drop, at the bar of the correction"],
        [14, REST, "at the old place of the Outro"],
        [26, redOutro, "in the Outro at its new place"],
        // The last one is at the start again, so the Timeline shows the first Drop.
        [4, DROP_CUE_1, "in the accepted Drop, where the new analysis has its Intro"],
      ] as const) await jumpGives(seconds, lit, where);

      // Accept on the first Drop ends its mark, so it is a draft. The show file keeps the 2 other marks, and an engine that opens it has them.
      await drops.first().click();
      await page.keyboard.press("y");
      await draftIs(true, "after Accept of a marked correction");
      await expect(marked).toHaveText([/^Breakdown/, /^Drop/]);
      await afterFile(show, keptOf).toEqual([{ start: 3000, end: 7000, label: "Drop" }, { start: 7000, end: 11_000, label: "Breakdown", changed: true }, { start: 11_000, end: 13_000, label: "Drop", changed: true }]);
      const withMarks = testInfo.outputPath("phases-marks.bossylights");
      copyFileSync(show, withMarks);
      const third = await openShow(withMarks);
      await afterPicture(third, (picture) => phaseCountIn(picture, cola)).toBe(9);
      expect((await query(third)).song_phases[0].phases.filter(({ changed }) => changed).map(({ label }) => label), "the draft of the show file keeps the marks").toEqual(["Breakdown", "Drop"]);

      // Save writes what the analysis says now for the accepted Drop, and keeps what it said for each part with the mark: so this Save ends no other mark.
      await save.click();
      await draftIs(false, "after the Save of the accepted Drop");
      await expect(marked).toHaveText([/^Breakdown/, /^Drop/]);
      expect(inFile()).toEqual([[3000, 7000, "drop", [[3000, 7000, "intro"]]], savedBreakdown, savedDrop]);

      // The marks belong to the song: the engine with the new show has them too.
      await openSongs(page, again);
      await songsOf(page).nth(place).click();
      await expect(marked, "the marks in the second engine").toHaveText([/^Breakdown/, /^Drop/]);
      await openSongs(page, engine);
      await zoomIn();

      // The first analysis comes back while the song has a draft: the draft stays, and nothing asks.
      await drops.first().click();
      await page.keyboard.press("4");
      await draftIs(true, "with a new label for the first Drop");
      analyse(cola, PHASES);
      await expect(phasesOf(page), "the first analysis around the draft").toHaveText(["Intro, bar 1, confidence 91 %", "Breakdown, bar 2, corrected in Bossylights", "Breakdown, bar 4, corrected in Bossylights", "Drop, bar 6, corrected in Bossylights", "Outro, bar 7, confidence 90 %"]);
      await draftIs(true, "after a new analysis");
      await jumpGives(4, REST, "in the Breakdown of the draft, where the analysis has a Drop");
      await jumpGives(14, redOutro, "in the Outro of the first analysis");
      await afterFile(show, keptOf).toMatchObject([{ start: 3000, end: 7000, label: "Breakdown" }, { start: 7000, end: 11_000, label: "Breakdown" }, { start: 11_000, end: 13_000, label: "Drop" }]);

      // PHASE-GRID. Musicky gives the song a grid that is half a bar before the grid of the analysis: each bar starts at an even second. This grid counts, so each phase starts 1 s later. A correction that the operator saves there has no mark on the grid of the analysis.
      rmSync(own);
      await discard.click();
      await expect(phasesOf(page)).toHaveText(uncorrected);
      await draftIs(false, "before the grid of Musicky");
      writeNew(fileOf("musicky"), JSON.stringify({ ...JSON.parse(correctionsOf("musicky", "drop", 0)), song: { id: "0000000000000002", audio: songs[cola].hash }, sections: [] }));
      await expect(phasesOf(page), "the phases on the grid of Musicky").toHaveText([/^Intro, bar 1\b/, /^Drop, bar 3\b/, /^Breakdown, bar 5\b/, /^Drop, bar 6\b/, /^Outro, bar 8\b/]);
      const gridOf = (name: "Musicky" | "Analysis") => rowOf(page, "Grids").getByRole("button", { name, exact: true });
      await timeline.getByRole("button", { name: /^All grids\b/ }).click();
      await border.press("ArrowRight");
      await expect(phasesOf(page)).toHaveText([/^Intro, bar 1, corrected/, /^Drop, bar 4, corrected/, /^Breakdown, bar 5\b/, /^Drop, bar 6\b/, /^Outro, bar 8\b/]);
      await save.click();
      await draftIs(false, "after a Save on the grid of Musicky");
      await expect(marked, "no mark on the grid of the Save").toHaveCount(0);
      await gridOf("Analysis").click();
      await expect(phasesOf(page), "the corrections on the grid of the analysis").toHaveText([/^Intro, bar 1, corrected/, /^Drop, bar 4, corrected/, /^Drop, bar 5\b/, /^Outro, bar 7\b/]);
      await draftIs(false, "on another grid with no edit");
      await expect(marked, "no analysis changed, so the other grid gives no mark").toHaveCount(0);

      // A correction keeps its time when the operator edits another phase on another grid.
      await border.press("ArrowLeft");
      await expect(phasesOf(page)).toHaveText([/^Intro, bar 1, corrected/, /^Drop, bar 3, corrected/, /^Drop, bar 5\b/, /^Outro, bar 7\b/]);
      await save.click();
      await draftIs(false, "after a Save on the grid of the analysis");
      await gridOf("Musicky").click();
      await expect(phasesOf(page)).toHaveText([/^Intro, bar 1, corrected/, /^Drop, bar 4, corrected/, /^Drop, bar 6\b/, /^Outro, bar 8\b/]);
      await drops.nth(1).click();
      await page.keyboard.press("4");
      await expect(phasesOf(page)).toHaveText([/^Intro, bar 1, corrected/, /^Drop, bar 4, corrected/, /^Breakdown, bar 6, corrected/, /^Outro, bar 8\b/]);
      await gridOf("Analysis").click();
      await expect(phasesOf(page), "the first Drop starts where the operator saved it").toHaveText([/^Intro, bar 1, corrected/, /^Drop, bar 3, corrected/, /^Drop, bar 5\b/, /^Breakdown, bar 6, corrected/, /^Outro, bar 8\b/]);
      await jumpGives(6, DROP_CUE_1, "in the first Drop, which starts at 0:05");

      expect(readFileSync(songFile).equals(songBytes), "the song file keeps its bytes").toBe(true);
    });

    // DESIGN-DEBT: a label with no selected phase goes to the bar at the Playhead of the engine. The picture of the window is late: it shows the Playhead in the first Drop, and another hand moved it into the Breakdown.
    // The label Drop makes a Drop from its bar at 7 s. Cue stack 1 plays on from the first Drop, now in its Cue 2, and the hit starts again: at 7.75 s it is in its Cue 2.
    test("@DESIGN-DEBT While the picture is late, a label goes to the bar at the Playhead of the engine", async ({ engine, page, clock, network, songData }, testInfo) => {
      test.slow();
      const pictures = await slowPictures(page, engine);
      const { cola, jumpGives, openHeld } = await phaseSongs({ engine, page, clock, network, songData }, testInfo);
      await openHeld(cola);
      await jumpGives(4, DROP_CUE_1, "in the first Drop");
      pictures.hold();
      expect(await request(engine, { JumpSong: { at: 7750 } })).toBe("Accepted");
      await afterRequests(() => litAt(engine), "in the Breakdown").toEqual(REST);
      await timelineOf(page).getByRole("button", { name: /^Drop\b.*\b3$/ }).click();
      await afterRequests(async () => litAt(engine), "the Breakdown at the Playhead is a Drop").toEqual(dimmed(DROP_CUE_2, 51));
      await pictures.free();
    });

    test.describe("set from the desk", () => {
      test.use({ show: async ({}, use, testInfo) => use(phaseShow(testInfo.outputPath("phases-empty.bossylights"), [1, 2, 3])) });

      test("@SONG-SHOW-LOOKS @UNDO @SONG-SHOW-PHASES @SONG-SHOW-WHY @WHY-SOURCES @UI-EXECUTE The operator gives a phase its cue stacks and its hit with 2 presses, a cell of Phases and then a cue stack of Execute, for the show file and for This song. Why, Running and Open song then say what gives the light, and they follow a press and a jump", async ({ engine, page, clock, network, songData, frames, openShow }, testInfo) => {
        test.slow();
        const { device, songs, purple, cola, outputIs, jumpGives, openHeld, playFrom } = await phaseSongs({ engine, page, clock, network, songData }, testInfo);
        const phases = page.getByRole("region", { name: "Phases", exact: true });
        const cell = (name: string) => phases.getByRole("button", { name, exact: true });
        const stack = (look: number) => stackButtonOf(page, look);
        const selects = (text: string) => expect(phases.getByRole("status")).toHaveText(`${text}. Press a cue stack in Execute.`);
        const noCell = () => expect(phases.getByText("Press a cue stack in Execute.")).toHaveCount(0);
        const pressed = (name: string, on: boolean) => expect(cell(name)).toHaveAttribute("aria-pressed", String(on));
        /** The operator presses the cue stack `look` while a cell is selected: the cell `name` then reads `text`, and the cue stack does not start in Execute. */
        const give = async (look: number, name: string, text: string | RegExp) => {
          await stack(look).click();
          await expect(cell(name)).toHaveText(text);
          await expect(stack(look), `Cue stack ${look} goes to the cell and does not start`).toHaveAttribute("aria-pressed", "false");
        };
        const showSong = async () => {
          const button = barOf(page).getByRole("button", { name: "Song", exact: true });
          await button.click();
          await expect(button).toHaveAttribute("aria-pressed", "true");
        };
        const RED_DROP = { ...DROP_CUE_1, ...RED };

        await openHeld(purple);
        for (const view of ["Song list", "Phases", "Running", "Execute"]) await expect(page.getByRole("region", { name: view, exact: true })).toBeVisible();
        for (const view of ["Phases", "Timeline"]) await expect(page.locator(`[data-view="${view}"] > .k-view[data-canvas]`), `${view} is a canvas in the frame of each view`).toHaveCount(1);
        await checkLayout(page);
        for (const name of ["Show file, Drop", "Show file, Hit of Drop", "This song, Drop", "This song, Hit of Drop", "This song, Whole song"]) await expect(cell(name)).toHaveText("No cue stack");

        // The show file of each Drop: a cell, then a cue stack.
        await jumpGives(4, REST, "in the first Drop, which has no cue stack");
        await cell("Show file, Drop").click();
        await pressed("Show file, Drop", true);
        await give(1, "Show file, Drop", "Cue stack 1");
        await outputIs(DROP_CUE_1, "in the first Drop, after Cue stack 1 went to the show file");
        // A press on the time in the Timeline gives the light of the phase at that time.
        const time = rowOf(page, "Time and Bar");
        const { width } = await boxOf(time);
        for (const [seconds, lit, where] of [[1.5, REST, "in the Intro"], [5, DROP_CUE_1, "in the first Drop"]] as const) {
          await time.click({ position: { x: (width * seconds * 1000) / songs[purple].length, y: 6 } });
          await outputIs(lit, `after a press on the time ${where}`);
        }
        await jumpGives(1, REST, "in the Intro, where Cue stack 1 does not run from Execute");
        await jumpGives(4, DROP_CUE_1, "in the first Drop again");
        // A later press adds a cue stack, or takes it out. The cell again ends the tool.
        await give(2, "Show file, Drop", CUE_STACKS_1_AND_2);
        await outputIs(RED_DROP, "with Cue stack 2 added");
        await give(2, "Show file, Drop", "Cue stack 1");
        await outputIs(DROP_CUE_1, "with Cue stack 2 taken out");
        await cell("Show file, Drop").click();
        await pressed("Show file, Drop", false);
        await noCell();
        /** With no cell selected, a press on Cue stack 2 starts it in Execute, and the next one stops it. */
        const pressesRun = async () => {
          for (const [runs, lit] of [[true, RED_DROP], [false, DROP_CUE_1]] as const) {
            await stack(2).click();
            await expect(stack(2), "with no cell selected, a press starts and stops the cue stack").toHaveAttribute("aria-pressed", String(runs));
            await outputIs(lit, `${runs ? "while" : "after"} Cue stack 2 runs from Execute`);
          }
        };
        await pressesRun();
        // A layout with no view Phases ends the tool: there nothing shows the cell, so a press starts the cue stack.
        await cell("Show file, Drop").click();
        await pressed("Show file, Drop", true);
        await useLayout(page, "Show");
        await expect(phases).toHaveCount(0);
        await pressesRun();
        await showSong();
        await pressed("Show file, Drop", false);
        await expect(cell("Show file, Drop")).toHaveText("Cue stack 1");
        await noCell();
        // The first press on a cell that the operator selects again sets the cue stack in place of the list. Escape ends the tool.
        await cell("Show file, Drop").click();
        await give(2, "Show file, Drop", "Cue stack 2");
        await outputIs({ ...REST, ...RED }, "with Cue stack 2 in place of Cue stack 1");
        await give(1, "Show file, Drop", CUE_STACKS_1_AND_2);
        await give(2, "Show file, Drop", "Cue stack 1");
        await page.keyboard.press("Escape");
        await noCell();
        await outputIs(DROP_CUE_1, "with Cue stack 1 alone again");
        // UNDO: a change of Phases is a change of the show, and Undo takes the last 3 back in their order while the song holds in the Drop.
        for (const [text, lit] of [[CUE_STACKS_1_AND_2, RED_DROP], ["Cue stack 2", { ...REST, ...RED }], ["Cue stack 1", DROP_CUE_1]] as const) {
          await pressUndo(page);
          await expect(cell("Show file, Drop")).toHaveText(text);
          await outputIs(lit, `after Undo gave the Drop of the show file its cue stacks from before: ${text}`);
        }

        // UNDO with SONG-FOLLOW: Release all ends the show, and PERFORM starts it with no light. A change of Phases and its Undo then give no light too. While the show follows deck 1, both change the output, and no frame between them is dark.
        await page.getByRole("region", { name: "Running", exact: true }).getByRole("button", { name: "Release all", exact: true }).click();
        await outputIs(REST, "after Release all");
        const silent = await clock.now();
        await pressPerform(page, true);
        const report = deckReports(engine, clock);
        const inDrop = { "deck 1 get_filepath": testInfo.outputPath("songs", PURPLE_HAT), "deck 1 loaded": "on", "deck 1 get_pitch_value": 100, "deck 1 get_time elapsed absolute": DROP_START + 200 };
        for (const [play, says, before, after] of [["off", WAITING, REST, REST], ["on", "Follows deck 1, 100.0 %", DROP_CUE_1, { ...REST, ...RED }]] as const) {
          await report({ ...inDrop, "deck 1 play": play });
          // The desk finds the song of the deck in real time, and the Playhead follows the deck from the next frame on. No frame comes after the report with play on, so the song is known before it.
          await deckSays(page, 1, "Open song", `with play ${play} on deck 1`);
          await followSays(page, says, `with play ${play} on deck 1`);
          await outputIs(before, `with play ${play} on deck 1`);
          await cell("Show file, Drop").click();
          await give(2, "Show file, Drop", "Cue stack 2");
          await outputIs(after, `with play ${play} on deck 1 and Cue stack 2 in the Drop`);
          await page.keyboard.press("Escape");
          await pressUndo(page);
          await expect(cell("Show file, Drop")).toHaveText("Cue stack 1");
          await outputIs(before, `with play ${play} on deck 1, after Undo`);
        }
        await clock.now(); // Each frame is in the log.
        expect(changesAfter(frames(), device.name, silent).map(({ lit }) => lit), "the output while PERFORM is on").toEqual([REST, DROP_CUE_1, { ...REST, ...RED }, DROP_CUE_1]);
        await report({ "deck 1 play": "off" });
        await pressPerform(page, false);

        // The second Drop of this song only: the colour of Cue stack 2 over the intensity and the position of Cue stack 1.
        await jumpGives(10, DROP_CUE_1, "in the second Drop, as the show file has it");
        await cell("Drop 2").click();
        await selects("This song, each Drop");
        await page.keyboard.press("Shift+O");
        await selects("This song, Drop 2 only");
        await pressed("This phase only", true);
        await page.keyboard.press("o");
        await selects("This song, each Drop");
        await pressed("This phase only", false);
        // A phase on the Timeline is only a selection of the Timeline: the cell stays selected, and the Playhead and the output stay. The keys F, O and Shift+O each change their own view.
        const outro = blockOf(rowOf(page, "Phases"), "Outro");
        const whole = timelineOf(page).getByRole("button", { name: /^Whole song/ });
        await outro.click();
        await expect(outro).toHaveAttribute("aria-current", "true");
        await selects("This song, each Drop");
        for (const shown of ["false", "true"]) {
          await page.keyboard.press("f");
          await expect(whole).toHaveAttribute("aria-pressed", shown);
          await selects("This song, each Drop");
        }
        // Delete phase is an action of the Timeline: the cell stays selected, and Undo gives the phase back.
        await page.keyboard.press("Delete");
        await expect(outro, "Delete removes the phase").toHaveCount(0);
        await selects("This song, each Drop");
        await pressUndo(page);
        await outro.click();
        await page.keyboard.press("Shift+O");
        await selects("This song, Drop 2 only");
        await expect(outro, "the keys of Phases leave the selection of the Timeline").toHaveAttribute("aria-current", "true");
        await outputIs(DROP_CUE_1, "in the second Drop, with a phase selected on the Timeline");
        await openSongOf(page).getByRole("textbox", { name: "Jump", exact: true }).press("o");
        await selects("This song, Drop 2 only");
        await give(2, "This song, Drop", "Drop 2 only: Cue stack 2");
        await outputIs(RED_DROP, "in the second Drop, with This phase only");
        await page.keyboard.press("Escape");
        // The cue stacks of This phase only stay with their phase: without the first Drop, the second Drop is Drop 1 and gives the same light at the same time of the song. They go with their own phase. Undo gives each one back.
        const drops = blockOf(rowOf(page, "Phases"), "Drop");
        for (const [drop, text, lit, where, first] of [
          [drops.first(), "Drop 1 only: Cue stack 2", RED_DROP, "in the old second Drop, after Delete of the first Drop", "the room"],
          [drops.last(), "No cue stack", REST, "after Delete of the second Drop, where the Breakdown is now", "the phase"],
        ] as const) {
          // An edit of the room comes before or after the Delete, and each Undo takes only the last one back.
          const { room } = await query(engine);
          const roomIs = async (haze: number, when: string) => expect((await query(engine)).room, `the room ${when}`).toEqual({ ...room, haze });
          const editHaze = async () => expect(await send(engine, { EditRoom: { Haze: 60 } })).toBe("Accepted");
          if (first === "the room") await editHaze();
          await drop.click();
          await page.keyboard.press("Delete");
          await expect(drops).toHaveCount(1);
          await outputIs(lit, where);
          await expect(cell("This song, Drop")).toHaveText(text);
          if (first === "the phase") {
            await editHaze();
            await roomIs(60, "after its edit");
            await pressUndo(page);
            await roomIs(room.haze, "after 1 Undo");
            await expect(cell("This song, Drop"), "Undo of the room leaves the phases").toHaveText(text);
            await expect(drops).toHaveCount(1);
          }
          await pressUndo(page);
          await expect(cell("This song, Drop")).toHaveText("Drop 2 only: Cue stack 2");
          await outputIs(RED_DROP, `in the second Drop, after Undo gave back what went ${where}`);
          if (first === "the room") {
            await roomIs(60, "after Undo of the Delete");
            await pressUndo(page);
            await expect(cell("This song, Drop"), "Undo of the room leaves the cue stacks").toHaveText("Drop 2 only: Cue stack 2");
            await outputIs(RED_DROP, "in the second Drop, after Undo of the room");
          }
          await roomIs(room.haze, "after each Undo");
        }
        // REPAIR-RECORDING: Discard gives the phase back with its cue stacks, also after a move past its old end and in a show that the desk opens again.
        await page.keyboard.press("Escape");
        const discard = timelineOf(page).getByRole("button", { name: /^Discard\b/ });
        const move = async (border: string, bars: number) => {
          for (let bar = 0; bar < bars; bar++) await rowOf(page, "Phases").getByRole("separator", { name: new RegExp(`^Border at the start of ${border}\\b`) }).press("ArrowRight");
        };
        const { y: top, height: rowHeight } = await boxOf(rowOf(page, "Time and Bar"));
        while ((await boxOf(drops.first())).width < 120) await zoomAt(page, (await boxOf(rowOf(page, "Phases"))).x + 1, top + rowHeight / 2);
        for (const [edit, how, where] of [
          [async () => { await move("Outro 1", 3); await move("Drop 2", 3); }, "a move of both borders past the old end", "the Breakdown"],
          [async () => { await drops.last().click(); await page.keyboard.press("Delete"); }, "Delete phase", "the Breakdown"],
        ] as const) {
          await edit();
          await outputIs(REST, `after ${how}, where ${where} is now`);
          await expect(discard, `Discard is on after ${how}`).not.toHaveAttribute("aria-disabled", "true");
          const [kept, draft] = ["kept", "draft"].map((name) => testInfo.outputPath(`${how.replaceAll(" ", "-")}-${name}.bossylights`));
          await saveShowAs(page, kept, TAG_TITLES[0]);
          copyFileSync(kept, draft); // The desk keeps its next edits in the first file.
          await showSong();
          await discard.click();
          await outputIs(RED_DROP, `in the second Drop, after Discard of ${how}`);
          await cell("This song, Drop").click();
          await expect(cell("This song, Drop")).toHaveText("Drop 2 only: Cue stack 2");
          await page.keyboard.press("Escape");
          const again = await openShow(draft);
          await afterPicture(again, (picture) => phaseCountIn(picture, purple)).toBeGreaterThan(0);
          await openSongs(page, again);
          await songsOf(page).nth(purple).click();
          await expect(openSongOf(page).locator("strong")).toHaveText(TAG_TITLES[0]);
          for (const name of ["Play", "Pause"] as const) await pressTransport(page, name);
          await discard.click();
          await jumpTo(page, 10_000);
          await afterEngine(() => litAt(again), { message: `the second Drop after ${how}, a start of the desk and Discard` }).toEqual(RED_DROP);
          await openSongs(page, engine);
        }
        await jumpGives(4, DROP_CUE_1, "in the first Drop, with no red");
        await openHeld(cola);
        await expect(cell("This song, Drop")).toHaveText("No cue stack");
        await jumpGives(4, DROP_CUE_1, "in the first Drop of Cola");
        await jumpGives(10, DROP_CUE_1, "in the second Drop of Cola, with no red of Purple Hat");

        // The hit of each Drop, from 1 bar before the first one.
        await openHeld(purple);
        await cell("Show file, Hit of Drop").click();
        await give(3, "Show file, Hit of Drop", "Cue stack 3");
        await page.keyboard.press("Escape");
        await jumpGives(1, REST, "1 bar before the first Drop");
        const runTo = await playFrom(1000);
        for (const [holds, lit, where] of HIT_PASS) {
          await runTo(DROP_START + holds * HIT_HOLD);
          await outputIs(lit, `of a run into the first Drop, ${where}`);
        }
        // The song plays, so a new picture comes between the down and the up of a press on a phase. The press still selects the phase.
        const playhead = openSongOf(page).getByRole("timer", { name: "Playhead", exact: true });
        await cell("Drop 2").hover();
        await page.mouse.down();
        const shown = await playhead.innerText();
        await runTo(DROP_START + 3000);
        await expect(playhead).not.toHaveText(shown);
        await page.mouse.up();
        await selects("This song, each Drop");
        await page.keyboard.press("Escape");
        await pressTransport(page, "Pause");

        // Instead of the show file, for the second Drop: with no phase selected, This phase only takes the one at the Playhead.
        await jumpGives(10, RED_DROP, "in the second Drop, before Instead of the show file");
        await cell("This song, Drop").click();
        await cell("This phase only").click();
        await selects("This song, Drop 2 only");
        for (const [on, lit, text] of [[true, { ...REST, ...RED }, "Drop 2 only: Instead of the show file, Cue stack 2"], [false, RED_DROP, "Drop 2 only: Cue stack 2"]] as const) {
          await cell("Instead of the show file").click();
          await pressed("Instead of the show file", on);
          await expect(cell("This song, Drop"), "the table says which phase does not play the show file").toHaveText(text);
          await outputIs(lit, `in the second Drop with Instead of the show file ${on ? "on" : "off"}`);
        }
        await page.keyboard.press("Escape");

        // No hit in this song, for each Drop.
        await jumpGives(9, dimmed(RED_DROP, 102), "at the start of the second Drop, with the hit of the show file");
        await cell("This song, Hit of Drop").click();
        await cell("No hit in this song").click();
        await pressed("No hit in this song", true);
        await outputIs(RED_DROP, "at the start of the second Drop, with No hit in this song");
        await page.keyboard.press("Escape");
        await jumpGives(8, REST, "in the Breakdown");
        const runOn = await playFrom(8000);
        await runOn(9000 + HIT_HOLD / 2);
        await outputIs(RED_DROP, "of a run into the second Drop, where no hit plays");
        await pressTransport(page, "Pause");
        await jumpGives(3, DROP_CUE_1, "at the start of the first Drop, with no hit");
        await openHeld(cola);
        await jumpGives(3, dimmed(DROP_CUE_1, 102), "at the start of the first Drop of Cola, which keeps the hit of the show file");

        // A hit of This song takes the place of the hit of the show file, and Remove gives that one back.
        await openHeld(purple);
        await cell("This song, Hit of Drop").click();
        await cell("No hit in this song").click();
        await pressed("No hit in this song", false);
        await give(2, "This song, Hit of Drop", "Cue stack 2");
        await jumpGives(3, RED_DROP, "at the start of the first Drop, with the hit of This song");
        await cell("Remove Cue stack 2").click();
        await expect(cell("This song, Hit of Drop")).toHaveText("No cue stack");
        await outputIs(dimmed(DROP_CUE_1, 102), "after Remove of the hit of This song");
        await page.keyboard.press("Escape");

        // With no phase at the Playhead, This phase only takes the first one. A cue stack of the Whole song plays in each phase.
        await jumpGives(1, REST, "in the Intro");
        await cell("This song, Drop").click();
        await page.keyboard.press("Shift+O");
        await selects("This song, Drop 1 only");
        await cell("This song, Whole song").click();
        await give(2, "This song, Whole song", "Cue stack 2");
        await outputIs({ ...REST, ...RED }, "in the Intro, with Cue stack 2 for the Whole song");
        await cell("Remove Cue stack 2").click();
        await expect(cell("This song, Whole song")).toHaveText("No cue stack");
        await outputIs(REST, "in the Intro, after Remove");

        // SONG-SHOW-WHY. Now each Drop has Cue stack 1 and the hit Cue stack 3 of the show file, and the second Drop of Purple Hat also has Cue stack 2.
        await page.keyboard.press("Escape");
        await noCell();
        const running = page.getByRole("region", { name: "Running", exact: true });
        const why = page.getByRole("region", { name: "Why", exact: true });
        const channelCell = (channel: string) => page.getByRole("region", { name: "Patch" }).getByRole("grid", { name: "Universe 1", exact: true }).getByRole("gridcell", { name: channel, exact: true });
        const readout = (name: string) => openSongOf(page).getByRole("timer", { name, exact: true });
        const phaseIs = (text: string) => expect(readout("Phase"), "Open song shows the phase now and the bars to its end").toHaveText(text);
        /** Why, in the layout Patch, gives the level, the cue stack and the cue for `channel`: a value of the show of a song has its song and a level, and no playback. The channel has the name `name` and exactly `sources`. */
        const whyGives = async (channel: string, level: string, look: number, cue: number, name: string, sources: Source[]) => {
          await useLayout(page, "Patch");
          await channelCell(channel).click();
          for (const [label, text] of Object.entries({ Channel: channel, Song: songs[purple].title, Level: level, "Cue stack": `Cue stack ${look}`, Cue: `Cue ${cue}` })) await expect(why.getByLabel(label, { exact: true }), `the line ${label} of Why for ${channel}`).toHaveText(text);
          await expect(why.getByRole("term")).toHaveText(["Channel", "Fixture", "Song", "Level", "Cue stack", "Cue"]);
          await expectSources(page, clock, name, [...sources, HOME_BELOW]);
          await showSong();
        };
        const part = (level: string, look: number, cue: number, reason: string, on: number) => partLine(songs[purple].title, `${level}, Cue stack ${look}, Cue ${cue}`, reason, on);
        /**
         * Running lists the cue stacks `stacks` of the show of the song and no other, each with its level and its load, and with no Stop.
         * It gives the control of each one, in percent of the channels that have a source.
         */
        const runsStacks = async (stacks: [look: number, level: string, load: number][]) => {
          await expect(running.getByRole("listitem")).toHaveCount(stacks.length);
          const controls: number[] = [];
          for (const [look, level, load] of stacks) {
            const item = running.getByRole("listitem").filter({ hasText: `Cue stack ${look}` });
            await expect(item).toHaveText(new RegExp(`^\\s*Cue stack ${look}\\s*${level}\\s*Control \\d+ %\\s*Load ${load} values\\s*$`));
            await expect(item.getByRole("button"), `Cue stack ${look} of the show of the song has no Stop`).toHaveCount(0);
            controls.push(Number(/Control (\d+) %/.exec(await item.innerText())![1]));
          }
          return controls;
        };
        /** The cue stacks share each channel that has a source: each one has a part, and the parts give 100 %. */
        const share = (controls: number[]) => {
          for (const control of controls) expect(control > 0 && control < 100, `the control of each of ${controls} is a part`).toBe(true);
          expect(Math.abs(controls.reduce((sum, control) => sum + control, 0) - 100), `the controls ${controls} give 100 %, to their rounding`).toBeLessThanOrEqual(1);
        };

        // Open song: the grid confidence, the tempo with its source, and the phase now with the bars to its end.
        await expect(readout("Grid confidence")).toHaveText("93 %");
        await expect(readout("Tempo")).toHaveText("124, Number");
        await phaseIs("Intro, 1 bar to its end");
        await runsStacks([]);

        // At the start of the second Drop the hit plays over 2 cue stacks: each one has its level.
        await jumpGives(9, dimmed(RED_DROP, 102), "at the start of the second Drop, with the hit again");
        await phaseIs("Drop, 2 bars to its end");
        share(await runsStacks([[1, "Show file", 5], [2, "This song, This phase only", 3], [3, "Hit", 3]]));
        await whyGives("1/6", "Hit", 3, 1, "Spot: Dimmer", [part("Hit", 3, 1, REASON.songLevel.wins, 0), part("Show file", 1, 1, REASON.songLevel.loses, 0)]);

        // After the pass of the hit: Cue stack 2 has the red of This song, so Cue stack 1 does not have the control of each channel.
        await jumpGives(10, RED_DROP, "in the second Drop, after the pass of the hit");
        share(await runsStacks([[1, "Show file", 5], [2, "This song, This phase only", 3]]));
        await whyGives("1/16", "This song, This phase only", 2, 1, "Red", [part("This song, This phase only", 2, 1, REASON.only.wins, 1000)]);
        await whyGives("1/6", "Show file", 1, 1, "Spot: Dimmer", [part("Show file", 1, 1, REASON.only.wins, 1000)]);
        // The operator also starts Cue stack 2 in Execute: it has priority over the show of the song, whose cue stack stays in the list.
        const byHand = await starting(clock, () => stack(2).click());
        await outputIs(RED_DROP, "in the second Drop, with Cue stack 2 also in Execute");
        await pressChannel(page, "1/16");
        await expectSources(page, clock, "Red", [{ source: "Cue stack 2, Cue 1", reason: REASON.priority.wins, started: byHand, by: "hand" }, part("This song, This phase only", 2, 1, REASON.priority.loses, 1000), HOME_BELOW]);
        await showSong();
        await stack(2).click();
        await expect(stack(2)).toHaveAttribute("aria-pressed", "false");
        await outputIs(RED_DROP, "in the second Drop, after Cue stack 2 stops in Execute");

        // A press changes what plays: with Instead of the show file, Cue stack 2 plays alone.
        await cell("This song, Drop").click();
        await cell("This phase only").click();
        await selects("This song, Drop 2 only");
        await cell("Instead of the show file").click();
        await outputIs({ ...REST, ...RED }, "in the second Drop, with Instead of the show file");
        expect(await runsStacks([[2, "This song, This phase only", 3]])).toEqual([100]);
        // Without Cue stack 2 this Drop is dark, and the table says why.
        await cell("Remove Cue stack 2").click();
        await expect(cell("This song, Drop")).toHaveText("Drop 2 only: Instead of the show file");
        await outputIs(REST, "in the second Drop, with Instead of the show file and no cue stack");
        await give(2, "This song, Drop", "Drop 2 only: Instead of the show file, Cue stack 2");
        await cell("Instead of the show file").click();
        await outputIs(RED_DROP, "in the second Drop, with the show file again");
        await page.keyboard.press("Escape");

        // A jump changes the phase, the cue and what plays. The first Drop has no red.
        await jumpGives(4, DROP_CUE_1, "in the first Drop, with no red and no hit");
        expect(await runsStacks([[1, "Show file", 5]])).toEqual([100]);
        await whyGives("1/6", "Show file", 1, 1, "Spot: Dimmer", [part("Show file", 1, 1, REASON.only.wins, 1000)]);
        await useLayout(page, "Patch");
        await channelCell("1/16").click();
        await expect(why.getByText("No cue stack and no programmer value controls this channel.", { exact: true })).toHaveCount(1);
        await showSong();
        await jumpGives(6, DROP_MIDDLE, "in Cue 2 of Cue stack 1");
        await whyGives("1/6", "Show file", 1, 2, "Spot: Dimmer", [part("Show file", 1, 2, REASON.only.wins, 3000)]);
        await jumpGives(5, DROP_CUE_1, "1 bar before the end of the first Drop");
        await phaseIs("Drop, 1 bar to its end");
        await jumpGives(7, REST, "in the Breakdown");
        await phaseIs("Breakdown, 1 bar to its end");
        await runsStacks([]);

        // REPAIR-RECORDING: Undo goes back past a Save, to a draft and to the corrections of before. Discard then gives the phases of the last Save, each with its own cue stacks, and no phase gets the one of a Drop that Save took away.
        await jumpGives(4, DROP_CUE_1, "in the first Drop, before its own cue stack");
        await cell("This song, Drop").click();
        await cell("This phase only").click();
        await selects("This song, Drop 1 only");
        await give(3, "This song, Drop", /Drop 1 only: Cue stack 3/);
        await page.keyboard.press("Escape");
        while ((await boxOf(drops.first())).width < 120) await zoomAt(page, (await boxOf(rowOf(page, "Phases"))).x + 1, top + rowHeight / 2);
        const save = timelineOf(page).getByRole("button", { name: /^Save\b/ });
        const deleteFirst = async (left: number) => {
          await drops.first().click();
          await page.keyboard.press("Delete");
          await expect(drops).toHaveCount(left);
        };
        const saveAndUndo = async () => {
          await move("Outro 1", 1);
          await expect(save).toContainText("Not saved");
          await save.click();
          await expect(save).toContainText("No changes");
          await pressUndo(page);
          await expect(save, "Undo gives the phases from before the Save").toContainText("Not saved");
        };
        await deleteFirst(1);
        for (const [edit, how, end] of [
          [saveAndUndo, "Delete phase, a move, Save and Undo", [14, { ...DROP_CUE_2, ...RED }]],
          [async () => { await saveAndUndo(); await deleteFirst(0); }, "a move, Save, Undo and Delete phase", [16, RED_DROP]],
        ] as const) {
          await edit();
          await discard.click();
          await expect(save).toContainText("No changes");
          await expect(drops).toHaveCount(1);
          await expect(cell("This song, Drop"), `the cue stacks after ${how}, then Discard`).toHaveText("Drop 1 only: Cue stack 2");
          for (const [seconds, lit] of [[10, RED_DROP], end] as const) await jumpGives(seconds, lit, `in the Drop that is left, after ${how}, then Discard`);
        }

        // A press changes the tempo that Open song shows.
        await openTempo(page);
        const tempo = tempoControlsOf(page).getByRole("spinbutton", { name: "Tempo", exact: true });
        await tempo.fill("128");
        await tempo.press("Enter");
        await expect(readout("Tempo")).toHaveText("128, Number");
      });
    });
  });

  // SONG-SHOW-CUES (owner; harness/out/waves/PLAN.md, TIMELINE): a cue of a song has its time, its length, its own values or a cue stack, the phase that it belongs to with its place after the start of
  // the phase, and Pin. It plays for its length. A cue of a phase moves with the phase, and a pinned cue and a cue of no phase keep their time.
  test.describe("the cues of a song", () => {
    test.use({
      clockMode: "virtual",
      show: async ({}, use, testInfo) => use(phaseShow(testInfo.outputPath("cues.bossylights"), [], { phases: [], groups: HEADS, song_shows: [{ song: PURPLE_HASH, cues: TIMED_CUES }] })),
    });

    test("@SONG-SHOW-CUES @TIMELINE @WHY-SOURCES Each cue of a song plays for its length, a cue with own values above a cue stack, and cues at one time are on 2 lines of the Timeline. When the analysis or a dragged border moves a phase, its cue moves with it, and a pinned cue and a cue with no phase keep their time. The saved show file has the cues", async ({ engine, page, clock, network, songData }, testInfo) => {
      test.slow();
      const { purple, analyse, jumpGives, openHeld, playFrom, plays } = await phaseSongs({ engine, page, clock, network, songData }, testInfo);
      const timeline = timelineOf(page);
      const [phases, cues] = [rowOf(page, "Phases"), rowOf(page, "Cues")];
      const drop = blockOf(phases, "Drop").first();
      const breakdown = blockOf(phases, "Breakdown");
      const says = async (facts: string[]) => {
        for (const text of facts) await expect(timeline.getByText(text, { exact: true }), `the Timeline shows ${text}`).toBeVisible();
      };
      /** `block` starts `after` ms after the start of `phase`, which is `long` ms long. */
      const startsAt = async (block: Locator, phase: Locator, after: number, long: number, where: string) => {
        const { x, width } = await boxOf(phase);
        near((await boxOf(block)).x, x + (after / long) * width, 3, `the cue starts ${after} ms after the start of the phase, ${where}`);
      };
      /** Zooms in at the start of the first Drop until a block of 1 s and each border have room. */
      const zoomIn = async () => {
        const time = await middleOf(rowOf(page, "Time and Bar"));
        while ((await boxOf(drop)).width < 120) await zoomAt(page, (await boxOf(drop)).x + 1, time);
      };

      await openHeld(purple);
      const [stack, movers, red] = ["Cue 1: Cue stack 1", "Cue 2: Mover low", "Cue 3: Red"].map((name) => blockOf(cues, name));
      await expect(red).toBeVisible();
      await zoomIn();
      await startsAt(stack, drop, 500, 4000, "as the show file has it");
      await startsAt(red, breakdown, 1000, 2000, "as the show file has it");
      const [first, second, third] = [await boxOf(stack), await boxOf(movers), await boxOf(red)];
      near(first.width, (await boxOf(drop)).width / 4, 3, "a cue of 1 s is a quarter as wide as a phase of 4 s");
      expect(second.y, "a cue that starts while another cue plays is on the line below it").toBeGreaterThanOrEqual(first.y + first.height - 1);
      expect(third.y, "a cue that starts after both is on the first line again").toBe(first.y);
      await stack.click();
      await says(["Time 0:03.50", "Length 1.0 s, 0.5 bars", "Phase Drop 1"]);
      await expect(timeline.getByText("Pin On", { exact: true }), "a cue that is not pinned shows no Pin").toHaveCount(0);
      await red.click();
      await says(["Time 0:08.00", "Phase Breakdown 1", "Pin On"]);
      await plays([
        [3600, DROP_CUE_1, "in the cue that plays Cue stack 1"],
        [4100, dimmed(DROP_CUE_1, 51), "where the values of a cue win over the cue stack"],
        [5600, REST, "after both cues"],
        [8200, { ...REST, ...RED }, "in the pinned cue"],
      ]);
      // WHY-SOURCES: a cue with its own values has no cue stack. It is above the cue that plays Cue stack 1, which started 0.5 s before it.
      const cueLine = (cue: string, reason: string, on: number) => partLine(TAG_TITLES[0], cue, reason, on);
      await jumpGives(4, dimmed(DROP_CUE_1, 51), "where a cue with own values and a cue stack play");
      await pressChannel(page, "1/6");
      await expectSources(page, clock, "Spot: Dimmer", [cueLine("Cues", REASON.songLevel.wins, 0), cueLine("Cues, Cue stack 1, Cue 1", REASON.songLevel.loses, 500), HOME_BELOW]);
      await barOf(page).getByRole("button", { name: "Song", exact: true }).click();

      // The last cue has its own values and an FX: the Mover goes along a circle around its position. The place of the song says where the Mover is, after a jump and in a run.
      const CIRCLE = 21_000;
      const degrees = async () => {
        const lit = await litAt(engine);
        const word = (channel: number) => (lit[`1/${channel}`] ?? 0) * 256 + (lit[`1/${channel + 1}`] ?? 0);
        return { pan: (word(1) / 65535) * 540, tilt: (word(3) / 65535) * 270 };
      };
      const away = (a: { pan: number; tilt: number }, b: { pan: number; tilt: number }) => Math.max(Math.abs(a.pan - b.pan), Math.abs(a.tilt - b.tilt));
      const circleAt = async (ms: number, lit: () => Promise<unknown>) => {
        await jumpTo(page, ms);
        await afterEngine(() => playheadAt(engine)).toBe(ms);
        await afterEngine(lit, { message: `the output after a jump to ${ms} ms, in the cue with an FX` }).toBe(true);
        return degrees();
      };
      const jumped = await circleAt(CIRCLE, async () => (await litAt(engine))["1/6"] === 255);
      expect(away(jumped, { pan: 50, tilt: 30 }), "the FX moves the Mover away from the position of the cue").toBeGreaterThan(10);
      // WHY-SOURCES: the FX of a cue of the song comes after its cue, with the time of the cue.
      await pressChannel(page, "1/1");
      await expectSources(page, clock, "Pan", [cueLine("Cues", REASON.only.wins, 1000), cueLine("FX 1, Circle", FX_ACTS, 1000), HOME_BELOW]);
      await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
      await circleAt(CIRCLE + 1000, async () => away(await degrees(), jumped) > 10);
      await circleAt(CIRCLE - 1000, async () => away(await degrees(), jumped) > 10);
      await (await playFrom(CIRCLE - 1000))(CIRCLE);
      await afterEngine(async () => away(await degrees(), jumped), { message: "the Mover is at the same place of its circle in a run" }).toBeLessThan(3);
      await pressTransport(page, "Pause");
      await jumpGives(24, REST, "after the cue with an FX");

      // The analysis moves the first Drop from 0:03 to 0:05 and the Breakdown from 0:07 to 0:09. The cue of the Drop goes with its phase, and it is now the second cue by time.
      analyse(purple, MOVED_PHASES);
      const moved = blockOf(cues, "Cue 2: Cue stack 1");
      await expect(moved).toBeVisible();
      await zoomIn();
      await startsAt(moved, drop, 500, 4000, "after the new analysis");
      // The Drop starts at 0:05 now: the cue with no phase is still at 0:04, and the pinned cue at 0:08.
      await startsAt(blockOf(cues, "Cue 1: Mover low"), drop, -1000, 4000, "which has no phase and keeps its time");
      await startsAt(red, drop, 3000, 4000, "which is pinned and keeps its time");
      await moved.click();
      await says(["Time 0:05.50", "Phase Drop 1"]);
      await plays([
        [3600, REST, "where the cue of the Drop was"],
        [4100, moverAt(51), "in the cue with no phase"],
      ]);
      // Engine: the values of a cue of the song are values of Song.
      await showLayout(page, "Engine");
      const view = page.getByRole("region", { name: "Engine", exact: true });
      await view.getByRole("button", { name: "Control", exact: true }).click();
      const mover = view.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Heads", exact: true }) });
      await expect(mover.getByRole("cell"), "the cue with own values controls the group of the Mover").toHaveText(["Song", "", ""]);
      await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
      await plays([
        [5600, DROP_CUE_1, "in the cue of the Drop at its new place"],
        [8200, { ...REST, ...RED }, "in the pinned cue"],
      ]);

      // The operator drags the start of the first Drop 1 bar later, from 0:05 to 0:07: the cue of the Drop goes with the border.
      await zoomIn();
      const { x, y, width, height } = await boxOf(phases.getByRole("separator", { name: /^Border at the start of Drop 1\b/ }));
      const bar = (await boxOf(drop)).width / 2;
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await page.mouse.move(x + width / 2 + bar, y + height / 2, { steps: 4 });
      await page.mouse.up();
      await moved.click();
      await says(["Time 0:07.50", "Phase Drop 1"]);
      await plays([
        [5600, REST, "where the cue of the Drop was before the drag"],
        [7600, DROP_CUE_1, "in the cue of the Drop after the drag"],
        [8200, { ...DROP_CUE_1, ...RED }, "in the cue of the Drop and the pinned cue"],
      ]);

      // The show file keeps each cue with its stored time: the desk calculates the time of a cue of a phase from the phase.
      const saved = testInfo.outputPath("cues-saved.bossylights");
      await saveShowAs(page, saved, TAG_TITLES[0]);
      const shows = JSON.parse(readFileSync(saved, "utf8")).song_shows as { song: string; cues: { cue: { refers_to?: number } }[] }[];
      const kept = shows.find((each) => each.song === PURPLE_HASH)!.cues;
      // The drag gave the 2 cues with no phase the phase that holds them: the Intro from 0:00, and the Outro from 0:13. Their time is the same.
      const held: Record<number, object> = { 4000: { label: "Intro", number: 1, offset: 4000 }, 20_000: { label: "Outro", number: 1, offset: 7000 } };
      expect(kept.map(({ cue, ...row }) => row), "the saved show file has the time, the length, the phase and Pin of each cue").toEqual(TIMED_CUES.map(({ cue, ...row }) => ({ ...row, phase: row.phase ?? held[row.time] })));
      expect(kept.map(({ cue }) => cue.refers_to), "the saved show file has the cue stack of the cue that refers").toEqual([1, undefined, undefined, undefined]);
    });

    // PHASE-GRID (owner, 2026-12-19 and 2026-12-25): the operator only selects a grid, and the desk changes none. The grid of VirtualDJ is 1 beat after the grid of the analysis, so the Drop starts at 3 s or at 3.5 s.
    // Its cue is at 3.5 s or at 4 s then, for 1 s. The row Grids has a button for each source with a grid, which is on for the grid that counts, and beside it the bar lines in a drawing.
    test("@PHASE-GRID @SONG-SHOW-CUES @UNDO A song with a low grid confidence says Check the beat grid. The grid of a deck of VirtualDJ moves the phases and the cue of the Drop by 1 beat, and a pinned cue stays. With All grids the operator selects the grid of the analysis, and the light follows at once. With PERFORM the desk then says that the deck has another beat grid, Correct selects the grid of VirtualDJ, and Undo takes it back", async ({ engine, show, page, clock, network, songData }, testInfo) => {
      test.slow();
      const { purple, cola, deep, analyse, outputIs, openHeld, plays } = await phaseSongs({ engine, page, clock, network, songData }, testInfo);
      const timeline = timelineOf(page);
      const phases = rowOf(page, "Phases");
      const check = songListOf(page).getByText("Check the beat grid", { exact: true });
      const checkOf = (at: number) => songsOf(page).nth(at).getByText("Check the beat grid", { exact: true });
      const confidenceIn = (picture: unknown, at: number) => (dataIn(picture, at) as unknown as { Read: { grid_confidence: number | null } }).Read.grid_confidence;
      type Kept = { song_shows: { song: string; grid?: string }[] };
      const keptGrid = () => (JSON.parse(readFileSync(show, "utf8")) as Kept).song_shows.find(({ song }) => song === PURPLE_HASH)?.grid;
      /** The output at 3 places: only one of the first 2 is in the cue of the Drop, and the last is in the pinned cue. */
      const lightOn = (grid: "Analysis" | "VirtualDJ"): [number, Lit, string][] => [
        [3600, grid === "Analysis" ? DROP_CUE_1 : REST, `in the first beat of the cue of the Drop on the grid of the analysis, while the grid of ${grid} counts`],
        [4600, grid === "Analysis" ? REST : DROP_CUE_1, `in the last beat of the cue of the Drop on the grid of VirtualDJ, while the grid of ${grid} counts`],
        [8200, { ...REST, ...RED }, `in the pinned cue, while the grid of ${grid} counts`],
      ];

      // A song with only bars and a song with no bars and no phases are no fault (owner, 2026-12-26).
      analyse(deep, []);
      await afterPicture(engine, (picture) => phaseCountIn(picture, deep)).toBe(0);
      await songListOf(page).getByRole("button", { name: "New recording", exact: true }).click();
      await expect(songsOf(page)).toHaveCount(4);
      for (const at of [deep, 3]) {
        await songsOf(page).nth(at).click();
        await expect(stripOf(page, at)).toHaveAccessibleName("No phases");
        await expect(openSongOf(page).getByText("No phases", { exact: true })).toBeVisible();
        await expect(songsOf(page).nth(at).getByText(/^(Check the beat grid|Not saved)$/), "the song has no fault").toHaveCount(0);
        await expect(openSongOf(page).getByText(/another beat grid|cannot read|new form/)).toHaveCount(0);
      }

      // Only a confidence below 80 % says it, and it moves nothing that the operator presses.
      await openHeld(purple);
      await expect(check, "with 93 % no song says it").toHaveCount(0);
      const places = await pressPlacesOf(page);
      analyse(cola, PHASES, undefined, 80);
      analyse(purple, PHASES, undefined, 60);
      await afterPicture(engine, (picture) => [confidenceIn(picture, purple), confidenceIn(picture, cola)]).toEqual([60, 80]);
      await expect(checkOf(purple), "with 60 % the song says it").toBeVisible();
      await expect(check, "with 80 % the other song does not say it").toHaveCount(1);
      expect(await pressPlacesOf(page), "Check the beat grid comes, and nothing that the operator presses moves").toEqual(places);
      await plays(lightOn("Analysis"));

      // Not saved goes first: it takes the place of Check the beat grid.
      const notSaved = songsOf(page).nth(purple).getByText("Not saved", { exact: true });
      await blockOf(phases, "Drop").nth(1).click();
      await page.keyboard.press("4");
      await expect(notSaved).toBeVisible();
      await expect(check).toHaveCount(0);
      await pressUndo(page);
      await expect(notSaved).toHaveCount(0);
      await expect(checkOf(purple)).toBeVisible();

      // Deck 1 gets the song. Its first beat is 2 bars after bar 1 of the grid, which is the same grid.
      const report = deckReports(engine, clock);
      await report({ "deck 1 get_filepath": testInfo.outputPath("songs", PURPLE_HAT), "deck 1 loaded": "on", "deck 1 get_firstbeat": 5500, "deck 1 get_bpm": 120, "deck 1 get_pitch_value": 100 });
      await deckSays(page, 1, "Open song", "after the song loads");
      await expect(check, "the grid of VirtualDJ counts, so there is nothing to check").toHaveCount(0);
      await plays(lightOn("VirtualDJ"));

      // All grids shows the 2 grids, and the grid of VirtualDJ is on.
      const [allGrids, grids] = [timeline.getByRole("button", { name: /^All grids\b/ }), rowOf(page, "Grids")];
      const gridOf = (name: "VirtualDJ" | "Analysis") => grids.getByRole("button", { name, exact: true });
      const counts = async (name: "VirtualDJ" | "Analysis", where: string) => {
        for (const each of ["VirtualDJ", "Analysis"] as const) await expect(gridOf(each), `the grid of ${each} ${where}`).toHaveAttribute("aria-pressed", String(each === name));
      };
      await expect(allGrids).toHaveAttribute("aria-pressed", "false");
      await expect(allGrids).toContainText("Key G");
      await expect(grids).toHaveCount(0);
      await page.keyboard.press("g");
      await expect(allGrids).toHaveAttribute("aria-pressed", "true");
      await expect(grids.getByRole("button"), "a button for each source with a grid").toHaveCount(2);
      await counts("VirtualDJ", "after the song loads");
      await checkLayout(page, "the Timeline with All grids");

      // The bar lines of each grid are at its own bars, and none is at the bars of the other one.
      const drop = blockOf(phases, "Drop").first();
      const time = await middleOf(rowOf(page, "Time and Bar"));
      while ((await boxOf(drop)).width < 120) await zoomAt(page, (await boxOf(drop)).x + 1, time);
      await drawn(page, clock, grids.getByRole("img", { name: "Bars of Analysis", exact: true }));
      const { x, width } = await boxOf(drop);
      // The Drop is on the grid of VirtualDJ, from 3.5 s to 7.5 s.
      const xOf = (ms: number) => x + ((ms - 3500) / 4000) * width;
      for (const [name, own, other] of [["VirtualDJ", [3500, 5500, 7500], [3000, 5000, 7000]], ["Analysis", [3000, 5000, 7000], [3500, 5500, 7500]]] as const) {
        const lines = grids.getByRole("img", { name: `Bars of ${name}`, exact: true });
        const left = (await boxOf(lines)).x;
        const { height, at } = await pixelsOf(lines);
        const row = Math.floor(height / 2);
        /** Whether a line is at `ms`: a pixel there has another colour than the ground, which is a quarter of a beat before it. */
        const lineAt = (ms: number) => [-2, -1, 0, 1, 2].some((off) => !sameColour(at(Math.round(xOf(ms) - left) + off, row), at(Math.round(xOf(ms - 125) - left) - 2, row)));
        expect(own.map(lineAt), `the bar lines of ${name} at ${own.join(", ")} ms`).toEqual([true, true, true]);
        expect(other.map(lineAt), `no bar line of ${name} at ${other.join(", ")} ms`).toEqual([false, false, false]);
      }

      // A press on the grid of the analysis: the cue of the Drop is 1 beat earlier again. The operator selected this grid, so the desk does not say Check the beat grid.
      const warning = openSongOf(page).getByText("The deck has another beat grid", { exact: true });
      const correct = openSongOf(page).getByRole("button", { name: "Correct", exact: true });
      await gridOf("Analysis").click();
      await counts("Analysis", "after a press on Analysis");
      await afterFile(show, keptGrid, { message: "the show file keeps the selected grid" }).toBe("Analysis");
      await plays(lightOn("Analysis"));
      await expect(check, "after the operator selected the grid").toHaveCount(0);
      await expect(warning, "PERFORM is off, so the grid of the deck does not count for the show").toHaveCount(0);
      await expect(correct).toHaveCount(0);

      // PERFORM follows deck 1, and its grid is another one. The deck reports each song time that the test looks at.
      const controls = await transportPlaces(page);
      await pressPerform(page, true);
      const deckPlays = async (grid: "Analysis" | "VirtualDJ") => {
        for (const [at, lit, where] of lightOn(grid)) {
          await report({ "deck 1 play": "on", "deck 1 get_time elapsed absolute": at });
          await outputIs(lit, `with deck 1 at ${at} ms, ${where}`);
        }
      };
      await deckPlays("Analysis");
      await followSays(page, "Follows deck 1, 100.0 %", "while deck 1 plays the song");
      await expect(warning).toBeVisible();
      await expect(correct).toBeVisible();
      await checkLayout(page, "Open song with Correct");
      const list = openSongOf(page).getByRole("group", { name: "Phases", exact: true });
      const listAt = (await boxOf(list)).y;
      /** The controls and the phases of Open song stay at their places when the warning comes or goes. */
      const staysPut = async (where: string) => {
        expect(await transportPlaces(page), `the controls of the open song ${where}`).toEqual(controls);
        expect((await boxOf(list)).y, `the phases of the open song ${where}`).toBe(listAt);
      };
      await staysPut("with the warning");

      await correct.click();
      await expect(warning, "after Correct both have the same grid").toHaveCount(0);
      await expect(correct).toHaveCount(0);
      await counts("VirtualDJ", "after Correct");
      await staysPut("after Correct");
      await deckPlays("VirtualDJ");
      await afterFile(show, keptGrid, { message: "the show file keeps the grid of Correct" }).toBe("VirtualDj");

      // Each selection is one step of Undo. With no selection the grid of VirtualDJ counts again.
      await pressUndo(page);
      await expect(warning, "after Undo of Correct").toBeVisible();
      await counts("Analysis", "after Undo of Correct");
      await staysPut("after Undo of Correct");
      await deckPlays("Analysis");
      await pressUndo(page);
      await expect(warning, "after Undo of the press on Analysis").toHaveCount(0);
      await counts("VirtualDJ", "after Undo of the press on Analysis");
      await deckPlays("VirtualDJ");
      await afterFile(show, keptGrid, { message: "the show file has no selected grid" }).toBeUndefined();
    });
  });

  // RECORD-LIVE (owner, decisions/beat-audio-and-song.md, "Record live records what the operator triggers"; harness/out/packages/RECORD-LIVE-brief.md): Record live makes a take from a busk. A take has the
  // actions of the operator, each with its song time and the thing that it is for, and never the light of the thing. The desk calculates the light at each place of the song from the take and from the show of
  // today, so a jump to a place and a run through it give the same light. The Timeline has the toggle Record live (key R), a row for each thing, and the toggle Actions (key L), which shows the list Actions
  // in place of these rows. A row of the list has the time, Bar . Beat, the phase, the name and the action. The show file has the take in `takes`, and the row of the song in `song_shows` names it.
  test.describe("Record live", () => {
    /** The places of a song in ms, each with its output and with what the operator did there. In a fade a channel can differ by `by` from the output: the last frame before the place can come 1 frame earlier or later. */
    type Lights = [at: number, lit: Lit, where: string, by?: number][];
    type Thing = Parameters<typeof rowOf>[1];
    /** What the desk got from a fader: the level of 255, and the first and the last ms of the song time that it can have. */
    type Got = { level: number; first: number; last: number }[];
    /** In 1 frame, a fade of 2 s over the full range goes on by 2.1 of 255 at most. Two places of the same time are at most 1 frame and 1 ms from each other. */
    const FRAME = 4;
    /** In 1 frame, Pan and Tilt go on by 0.34 of 255 at most, in the Fade in of Cue 2 of Cue stack 1. */
    const MOVE = 0.5;
    /** The channels of Pan and Tilt that differ by more than `MOVE`, and the other channels that differ by more than `by`. Pan and Tilt have 2 channels each, which are 1 value. */
    const apart = (out: Lit, lit: Lit, by: number) => {
      const whole = (all: Lit, channel: string) => (all[channel] ?? 0) + (channel in FINE ? (all[FINE[channel]] ?? 0) / 256 : 0);
      return Object.keys({ ...lit, ...out })
        .filter((channel) => !Object.values(FINE).includes(channel) && Math.abs(whole(out, channel) - whole(lit, channel)) > (channel in FINE ? Math.min(by, MOVE) : by))
        .map((channel) => `${channel} is ${whole(out, channel)}, live ${whole(lit, channel)}`);
    };

    /** What the operator does and sees with a take in the layout Song, with what `phaseSongs` gives. */
    async function takeDesk(rig: Parameters<typeof phaseSongs>[0], testInfo: TestInfo) {
      const { engine, page, clock } = rig;
      const desk = await phaseSongs(rig, testInfo);
      const { runTo } = desk;
      const timeline = timelineOf(page);
      const drop = blockOf(rowOf(page, "Phases"), "Drop").first();
      const releaseAll = () => page.getByRole("region", { name: "Running", exact: true }).getByRole("button", { name: "Release all", exact: true }).click();
      const plays = (look: number, on: boolean) => expect(stackButtonOf(page, look)).toHaveAttribute("aria-pressed", String(on));
      const press = async (look: number, on: boolean) => {
        await stackButtonOf(page, look).click();
        await plays(look, on);
      };
      const showSong = async () => {
        await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
        await expect(timeline).toBeVisible();
      };
      const recordLive = timeline.getByRole("button", { name: /^Record live\b/ });
      const recordLiveIs = async (on: boolean, says: string) => {
        await expect(recordLive).toHaveAttribute("aria-pressed", String(on));
        await expect(recordLive).toContainText(says);
      };

      const lightIs = ([at, lit, where, by]: Lights[number], how: string, from = engine) => {
        const message = `the output ${how} at ${at} ms, ${where}`;
        return by === undefined ? afterEngine(() => litAt(from), { message }).toEqual(lit) : afterEngine(async () => apart(await litAt(from), lit, by), { message }).toEqual([]);
      };
      /** The Playhead runs from a place before the first one of `lights` to each of them. */
      const runGives = async (lights: Lights, how: string) => {
        for (const light of lights) {
          await runTo(light[0]);
          await lightIs(light, how);
        }
      };
      /** The operator presses the place `ms` on the row Time and Bar: the Playhead jumps there, to 2 pixels. */
      const pressTime = async (ms: number) => {
        const msPerPx = 4000 / (await boxOf(drop)).width;
        await rowOf(page, "Time and Bar").scrollIntoViewIfNeeded();
        await page.mouse.click((await scaleOf(drop, 4000))(ms), await middleOf(rowOf(page, "Time and Bar")));
        await afterEngine(async () => Math.abs((await playheadAt(engine)) - ms), { message: `the Playhead is at the pressed time ${ms} ms` }).toBeLessThanOrEqual(2 * msPerPx);
      };
      /** The show of the song gives each of `lights` after a jump to its place. */
      const jumpsGive = async (lights: Lights, show: string) => {
        for (const light of lights) {
          const [at, , , by] = light;
          // A fade needs the exact place, and the field Jump has whole seconds.
          await (by === undefined ? pressTime(at) : jumpTo(page, at));
          await lightIs(light, `after a jump in ${show}`);
        }
      };
      /** The show of the song gives `lights` in 1 run from the start, and after a jump to each place, from the last place to the first one. */
      const replayGives = async (lights: Lights, show: string) => {
        await jumpTo(page, 0);
        await afterEngine(() => playheadAt(engine)).toBe(0);
        await pressTransport(page, "Play");
        await runGives(lights, `in a run of ${show}`);
        await pressTransport(page, "Pause");
        await jumpsGive([...lights].reverse(), show);
      };
      /** The pixels of the row of `thing` at each of the song times `times`, from its top to its bottom. */
      const columnsOf = async (thing: Thing, times: number[]) => {
        await settled(page);
        // The page draws a new row in the first animation frame after the row has its size, and only the clock of the test gives that frame.
        await rowOf(page, thing).evaluate((row) => new Promise((sized) => new ResizeObserver(sized).observe(row)));
        await clock.advance(STEP);
        const { height, at } = await pixelsOf(rowOf(page, thing));
        const [{ x }, xOf] = [await boxOf(rowOf(page, thing)), await scaleOf(drop, 4000)];
        return times.map((ms) => Array.from({ length: height }, (_, y) => at(Math.round(xOf(ms) - x), y)));
      };
      /** The colours of the row of `thing` at the song times `times`, on its middle line. */
      const coloursOf = async (thing: Thing, times: number[]) => (await columnsOf(thing, times)).map((column) => column[Math.floor(column.length / 2)]);
      /** How high the row of `thing` is drawn at each of the song times `times`, in px from its bottom. */
      const heightsOf = async (thing: Thing, times: number[]) =>
        (await columnsOf(thing, times)).map((column) => {
          const top = column.findIndex((colour) => !sameColour(colour, column[0]));
          return top < 0 ? 0 : column.length - top;
        });
      /** Whether the row of `thing` has a bar at each of the song times `times`. No action is at 0:00.80, so the row shows its ground there. */
      const barsOf = async (thing: Thing, times: number[]) => {
        const [ground, ...colours] = await coloursOf(thing, [800, ...times]);
        return colours.map((colour) => !sameColour(colour, ground));
      };
      /** The page opens the song `title` at the second engine `again`, which opened a show file with a take of the song: the same light at each of `lights`, whose places are whole seconds. */
      const openAgain = async (again: string, lights: Lights, title = TAG_TITLES[0]) => {
        await afterPicture(again, (picture) => phaseCountIn(picture, desk.purple)).toBe(PHASES.length);
        await openSongs(page, again);
        await songsOf(page).filter({ hasText: title }).click();
        await expect(openSongOf(page).locator("strong")).toHaveText(title);
        for (const name of ["Play", "Pause"] as const) await pressTransport(page, name);
        for (const light of lights) {
          await jumpTo(page, light[0]);
          await lightIs(light, "of the second engine", again);
        }
      };
      const actions = timeline.getByRole("list", { name: "Actions", exact: true });
      /** Key L shows the list Actions in place of the rows of the things, with the actions `rows`: with `name`, the actions that have this text. The second press gives the rows back. */
      const actionsAre = async (thing: Thing, rows: RegExp[], name = "") => {
        await expect(rowOf(page, thing)).toBeVisible();
        await page.keyboard.press("l");
        await expect(actions.getByRole("listitem").filter({ hasText: name })).toHaveText(rows);
        await expect(rowOf(page, thing), "the list is in place of the rows").toBeHidden();
        await timeline.getByRole("button", { name: /^Actions\b/ }).click();
        await expect(actions).toBeHidden();
        await expect(rowOf(page, thing)).toBeVisible();
      };
      /** Zooms in on the start of the song until the Drop of 4 s has `least` px. */
      const zoomIn = async (least = 240) => {
        await rowOf(page, "Time and Bar").scrollIntoViewIfNeeded();
        const { x, y, height } = await boxOf(rowOf(page, "Time and Bar"));
        while ((await boxOf(drop)).width < least) await zoomAt(page, x + 1, y + height / 2);
      };
      /** The light at places of the busk. The desk plays it live, and this light is what the take must give later. */
      const BUSK: Lights = [];
      const live = async (...lights: Lights) => {
        await runGives(lights, "live");
        BUSK.push(...lights);
      };
      /** A place of the busk whose light the desk calculates live. `ranges` has the lowest and the highest value of some channels. */
      const reads = async (at: number, ranges: Record<string, [number, number]>, where: string, by?: number) => {
        await runTo(at);
        const lit = await litAt(engine);
        for (const [channel, [low, high]] of Object.entries(ranges)) {
          expect(lit[channel], `${channel} at ${at} ms, ${where}`).toBeGreaterThan(low);
          expect(lit[channel], `${channel} at ${at} ms, ${where}`).toBeLessThan(high);
        }
        BUSK.push([at, lit, where, by]);
      };
      /** A place in a fade. */
      const fades = (at: number, ranges: Record<string, [number, number]>, where: string) => reads(at, ranges, where, FRAME);
      const does = async (at: number, gesture: () => Promise<unknown>) => {
        await runTo(at);
        await gesture();
      };
      /** The operator takes `fader` with the mouse. The result runs the Playhead to `at` ms and moves the fader near each of `percents`: each value runs the engine for 1 frame. */
      const grab = async (fader: Locator) => {
        const THUMB = 14;
        const travel = (await fader.evaluate((track) => track.clientHeight)) - THUMB;
        const { x, y, width, height } = await boxOf(fader);
        const from = Number(await fader.getAttribute("aria-valuenow"));
        const moveTo = (percent: number) => page.mouse.move(x + width / 2, Math.round(y + height / 2) + Math.round(((from - percent) / 100) * travel));
        await moveTo(from);
        await page.mouse.down();
        return async (at: number, percents: number[]) => {
          const got: Got = [];
          await runTo(at);
          // The desk gives a value the time of the last frame. After a run to `at` this is `at`, or 1 ms later.
          let [now, off] = [at, 1];
          for (const percent of percents) {
            await moveTo(percent);
            await afterEngine(() => playheadAt(engine), { message: `the engine has the fader near ${percent}%` }).toBeGreaterThan(now);
            // The mouse goes in full pixels, so the value can be 1% from `percent`.
            const value = Number(await fader.getAttribute("aria-valuenow"));
            got.push({ level: Math.round((value * 255) / 100), first: now, last: now + off });
            [now, off] = [await playheadAt(engine), 0];
          }
          return got;
        };
      };
      return { ...desk, BUSK, live, reads, fades, does, grab, timeline, releaseAll, plays, press, showSong, recordLive, recordLiveIs, lightIs, runGives, jumpsGive, pressTime, replayGives, columnsOf, coloursOf, heightsOf, barsOf, openAgain, actions, actionsAre, zoomIn };
    }

    // Cue stack 6 has 5 FX of one colour. 8 FX run at the same time, so the desk has room for it one time, and not in Execute and in the song.
    const FIVE_FX = { look: 6, name: "Cue stack 6", cue: { ...moverCue({ intensity: 20 }, { hold: 1 }), fx: Array.from({ length: 5 }, () => headsFx({ Colour: { red: 0, green: 0, blue: 100 } }, 100)) } };

    test.use({
      clockMode: "virtual",
      show: async ({}, use, testInfo) => use(phaseShow(testInfo.outputPath("take.bossylights"), [1, 2, 3, 6], { phases: [], groups: HEADS, looks: [...PHASE_LOOKS, FIVE_FX] }, [2])),
    });

    test("@TIMELINE @SONG-SHOW-CUES @UNDO @SMALL-REST @TAKE-IN-VIEW The operator busks with Record live on: a held press on Cue stack 2, On, Off and On of Cue stack 1, and Release all. The take gives the same light after a jump and in a run, in the colour that Cue stack 2 has now. The rows and the list Actions show each action, a cue stack that is gone is not in the show, a second engine opens the take, 1 Undo takes back what 1 use of Record live recorded, and a take that has no room to play is in the show and the Timeline says why", async ({ engine, page, clock, network, songData, openShow }, testInfo) => {
      test.slow();
      const { songs, purple, cola, outputIs, jumpGives, openHeld, runTo, timeline, releaseAll, plays, press, showSong, recordLive, recordLiveIs, runGives, pressTime, replayGives, coloursOf, barsOf, openAgain, actions, actionsAre, zoomIn } = await takeDesk({ engine, page, clock, network, songData }, testInfo);
      const execute = page.getByRole("region", { name: "Execute", exact: true });

      // At this size the rows of a new take are below the visible part of the Timeline (TAKE-IN-VIEW).
      const size = page.viewportSize()!;
      await page.setViewportSize({ width: 1280, height: 800 });
      await openHeld(purple);
      await zoomIn();
      /** How far the rows of the Timeline are scrolled. `scrollBack` is the operator who goes back to the first rows. */
      const rows = timelineOf(page).locator(".timeline-rows");
      const scrolled = () => rows.evaluate((each) => each.scrollTop);
      const scrollBack = () => rows.evaluate((each) => each.scrollTo(0, 0));
      let recordLiveAt: Awaited<ReturnType<typeof boxOf>>;

      // The busk. The desk plays it live, and the output at each place is what the take must give later.
      const HELD: Lights[number] = [1200, { ...REST, ...RED }, "while the operator holds Cue stack 2"];
      const AFTER: Lights = [
        [1700, REST, "after the release of Cue stack 2"],
        [2500, DROP_CUE_1, "after On of Cue stack 1"],
        [5700, REST, "after Off of Cue stack 1"],
        [6500, DROP_CUE_1, "after the second On of Cue stack 1"],
        [7500, REST, "after Release all"],
      ];
      const BUSK: Lights = [HELD, ...AFTER];
      const gestures: [at: number, does: () => Promise<void>][] = [
        [1000, async () => {
          await stackButtonOf(page, 2).hover();
          await page.mouse.down();
          await plays(2, true);
          await expect.soft(rowOf(page, "Cue stack 2"), "the row of the first thing of the take comes into view").toBeInViewport({ ratio: 1 });
          expect.soft(await boxOf(recordLive), "Record live stays at its place").toEqual(recordLiveAt);
        }],
        [1500, async () => {
          await page.mouse.up();
          await plays(2, false);
        }],
        [2000, async () => {
          await scrollBack();
          await press(1, true);
          await expect.soft(rowOf(page, "Cue stack 1"), "the row of a new thing comes into view").toBeInViewport({ ratio: 1 });
        }],
        [5500, async () => {
          await scrollBack();
          await press(1, false);
        }],
        [6000, () => press(1, true)],
        [7000, async () => {
          expect.soft(await scrolled(), "an action of a thing that has its row does not scroll, so the operator stays at the first rows").toBe(0);
          // With the list Actions open, the row of a new thing in the list comes into view.
          await page.keyboard.press("l");
          await expect(actions.getByRole("listitem")).toHaveCount(4);
          await scrollBack();
          await releaseAll();
          await plays(1, false);
          await expect.soft(actions.getByRole("listitem").filter({ hasText: "Release all" }), "the row of the new thing in the list comes into view").toBeInViewport({ ratio: 1 });
          await page.keyboard.press("l");
          await expect(actions).toBeHidden();
        }],
      ];
      await jumpGives(0, REST, "with no take");
      await recordLiveIs(false, "Key R");
      await recordLive.click();
      await recordLiveIs(true, "Waits for Play");
      await pressTransport(page, "Play");
      await recordLiveIs(true, "Records");
      recordLiveAt = await boxOf(recordLive);
      /** The Playhead just before and just after each gesture. */
      const pressed: [before: number, after: number][] = [];
      let recorded: Rgb = [];
      for (const [index, [at, does]] of gestures.entries()) {
        await runTo(at);
        const before = await playheadAt(engine);
        await does();
        pressed.push([before, await playheadAt(engine)]);
        await runGives([BUSK[index]], "live");
        // The rows show the running pass at once.
        if (at === 1500) [recorded] = await coloursOf("Cue stack 2", [1250]);
      }
      await pressTransport(page, "Pause");
      await recordLiveIs(true, "Waits for Play");
      await page.keyboard.press("r");
      await recordLiveIs(false, "Key R");
      await page.setViewportSize(size);

      // A row for each thing, with a bar from On to Off and one for a held press, in the colour that the cue stack has now. The running pass had one other colour.
      await expect(rowOf(page, "Release all")).toBeVisible();
      expect(await barsOf("Cue stack 1", [1800, 3500, 5200, 6800, 8500]), "the row of Cue stack 1 has a bar while it is on").toEqual([false, true, true, true, false]);
      expect(await barsOf("Cue stack 2", [1250, 5000]), "the row of Cue stack 2 has a bar while the operator held it").toEqual([true, false]);
      const [red] = await coloursOf("Cue stack 2", [1250]);
      expect(red[0], "the held press has the red of Cue stack 2").toBeGreaterThan(red[2]);
      expect(sameColour(red, recorded), "the running pass has its own colour").toBe(false);
      const ACTIONS = [
        /^0:01\.\d\d\s*1\.1\s*Intro\s*Cue stack 2\s*Held 0\.\d\d s$/,
        /^0:02\.\d\d\s*1\.3\s*Intro\s*Cue stack 1\s*On$/,
        /^0:05\.\d\d\s*3\.2\s*Drop\s*Cue stack 1\s*Off$/,
        /^0:06\.\d\d\s*3\.3\s*Drop\s*Cue stack 1\s*On$/,
        /^0:07\.\d\d\s*4\.1\s*Breakdown\s*All\s*Release all$/,
      ];
      await actionsAre("Cue stack 1", ACTIONS);
      await replayGives(BUSK, "the take");

      // A cue stack that the operator starts in Execute is above the take.
      await pressTime(2500);
      await outputIs(DROP_CUE_1, "in the take");
      await press(3, true);
      await outputIs(dimmed(DROP_CUE_1, 102), "with Cue stack 3 of Execute over the take");
      await press(3, false);
      await outputIs(DROP_CUE_1, "after Off of Cue stack 3");

      // The operator presses the Flash button of Cue stack 2 while the take holds it, up to 1.5 s, and holds it longer. Cue stack 2 is on up to the release.
      await jumpTo(page, 0);
      await pressTransport(page, "Play");
      await runTo(1300);
      await plays(2, true);
      await stackButtonOf(page, 2).hover();
      await page.mouse.down();
      await runGives([[1700, HELD[1], "while the operator holds Cue stack 2 over the take"]], "with the hand over the take");
      await page.mouse.up();
      await runGives([[1900, REST, "after the release of Cue stack 2"]], "with the hand over the take");
      await pressTransport(page, "Pause");

      // The take has no light: Update makes Cue stack 2 blue, and the same actions play blue.
      const BLUE: Lit = { ...REST, "1/8": 72, "1/18": 255 };
      await pressTime(HELD[0]);
      await outputIs(HELD[1], "before Update");
      await useLayout(page, "Programmer");
      const programmer = programmerOf(page);
      await selectFixture(programmer.getByRole("button", { name: "Mover", exact: true }));
      await showFader(page, "Blue");
      await faderTo(programmer.getByRole("slider", { name: "Blue", exact: true }), 100);
      await faderTo(programmer.getByRole("slider", { name: "Red", exact: true }), 0);
      await outputIs(BLUE, "with blue in the programmer");
      await programmer.getByRole("button", { name: "Update", exact: true }).click();
      const updates = programmer.getByRole("region", { name: "Update", exact: true });
      await expect(updates.getByRole("listitem")).toHaveText(["Cue stack 2, Cue 1"]);
      await updates.getByRole("button", { name: "Confirm", exact: true }).click();
      await expect(updates).toHaveCount(0);
      await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
      await outputIs(BLUE, "after Update and Release");
      await showSong();
      await replayGives([[HELD[0], BLUE, HELD[2]], ...AFTER], "the take with a blue Cue stack 2");
      const [blue] = await coloursOf("Cue stack 2", [1250]);
      expect(blue[2], "the held press has the blue of Cue stack 2").toBeGreaterThan(blue[0]);
      await actionsAre("Cue stack 2", ACTIONS);
      await pressUndo(page);
      await outputIs(HELD[1], "after Undo of Update");

      // Save as keeps the take: what the operator did with which thing, and when.
      const saved = testInfo.outputPath("take-saved.bossylights");
      await saveShowAs(page, saved, TAG_TITLES[0]);
      type Did = string | Record<string, { length?: number }>;
      type Kept = { takes: { take: number; name: string; things: unknown[]; actions: { at: number; thing: number; did: Did }[] }[]; song_shows: { song: string; takes?: number[]; plays?: number }[] };
      const file = JSON.parse(readFileSync(saved, "utf8")) as Kept;
      expect(file.takes.map(({ take, name }) => [take, name])).toEqual([[1, "Take 1"]]);
      const { song_shows: [{ song, takes, plays: playing }], takes: [{ things, actions: did }] } = file;
      expect({ song, takes, playing }, "the song has the take and plays it").toEqual({ song: PURPLE_HASH, takes: [1], playing: 1 });
      const [stack1, stack2] = [1, 2].map((look) => ({ Stack: { look, name: `Cue stack ${look}` } }));
      expect(did.map((each) => [things[each.thing], typeof each.did === "string" ? each.did : Object.keys(each.did)[0]]), "the show file has each action with its thing").toEqual([[stack2, "Held"], [stack1, "On"], [stack1, "Off"], [stack1, "On"], ["All", "Release all"]]);
      const { length = 0 } = (did[0].did as Record<string, { length?: number }>).Held;
      for (const [index, at] of [did[0].at, did[0].at + length, ...did.slice(1).map((each) => each.at)].entries()) {
        const [before, after] = pressed[index];
        expect(at >= Math.floor(before) && at <= Math.ceil(after), `the action at ${at} ms has the song time of its press, from ${before} ms to ${after} ms`).toBe(true);
      }

      // A second engine opens the show file: the same rows, the same actions and the same light. In this copy the song Cola has a take too, with 202 actions.
      const copy = testInfo.outputPath("take-opened.bossylights");
      const many = Array.from({ length: 202 }, (_, at) => ({ at: 100 * at, thing: 0, did: at % 2 === 0 ? { On: {} } : { Off: {} } }));
      const second = { take: 2, name: "Take 1", things: [{ Stack: { look: 3, name: "Cue stack 3" } }], actions: many };
      writeFileSync(copy, JSON.stringify({ ...file, takes: [...file.takes, second], song_shows: [...file.song_shows, { song: songs[cola].hash, cues: [], takes: [2], plays: 2 }] }));
      await openAgain(await openShow(copy), [[3000, DROP_CUE_1, "after On of Cue stack 1"], [8000, REST, "after Release all"]]);
      for (const thing of ["Cue stack 2", "Release all"] as const) await expect(rowOf(page, thing)).toBeVisible();
      await actionsAre("Cue stack 1", ACTIONS);
      // Another song shows its own take. The list has the first 200 actions, and says how many more the take has.
      await songsOf(page).nth(cola).click();
      await expect(rowOf(page, "Cue stack 3")).toBeVisible();
      await expect(rowOf(page, "Cue stack 1")).toHaveCount(0);
      await page.keyboard.press("l");
      await expect(actions.getByRole("listitem")).toHaveCount(200);
      await expect(timeline.getByText("2 more actions.", { exact: true })).toBeVisible();
      await openSongs(page, engine);

      // Remove takes Cue stack 1 from the show. Its actions stay and do nothing, until Undo gives the cue stack back.
      const gone = timeline.getByText("Not in the show", { exact: true });
      await jumpGives(3, DROP_CUE_1, "before Remove");
      await execute.getByRole("button", { name: "Remove", exact: true }).click();
      await stackButtonOf(page, 1).click();
      await expect(stackButtonOf(page, 1)).toHaveCount(0);
      await outputIs(REST, "after Remove of Cue stack 1");
      await expect(gone).toHaveCount(1);
      const row = await boxOf(rowOf(page, "Cue stack 1"));
      near(await middleOf(gone), row.y + row.height / 2, row.height / 2, "the row of Cue stack 1 says that it is not in the show");
      await actionsAre("Cue stack 1", ACTIONS);
      await pressUndo(page);
      await outputIs(DROP_CUE_1, "after Undo of Remove");
      await expect(gone).toHaveCount(0);

      // The next Undo takes the take back.
      await pressUndo(page);
      await outputIs(REST, "after Undo of the take");
      for (const thing of ["Cue stack 1", "Cue stack 2", "Release all"] as const) await expect(rowOf(page, thing)).toHaveCount(0);

      // A cue stack that is on at the start is in the take, with the time that it played before: Cue stack 3 is in its second half second at the start of the song. A jump while the
      // Playhead runs ends the first pass. The second pass plays what the first one has, and adds to it. Both passes are 1 step of Undo.
      await zoomIn();
      const FIRST_PASS: Lights = [
        [200, moverAt(51), "in Cue 2 of Cue stack 3, which was on at the start"],
        [600, moverAt(102), "in Cue 1 of Cue stack 3"],
        [1200, REST, "after Off of Cue stack 3"],
      ];
      const SECOND_PASS: Lights = [[2500, DROP_CUE_1, "after On of Cue stack 1 in the second pass"]];
      await jumpGives(0, REST, "with no take");
      await press(3, true);
      await clock.advance(HIT_HOLD);
      await page.keyboard.press("r");
      await recordLiveIs(true, "Waits for Play");
      await pressTransport(page, "Play");
      await runGives(FIRST_PASS.slice(0, 2), "live");
      await runTo(1000);
      await press(3, false);
      await runGives(FIRST_PASS.slice(2), "live");
      await jumpTo(page, 0);
      await afterEngine(() => playheadAt(engine), { message: "the Playhead runs again from the start" }).toBeLessThan(FIRST_PASS[0][0]);
      await runGives(FIRST_PASS, "in the second pass");
      await runTo(2000);
      await press(1, true);
      await runGives(SECOND_PASS, "live");
      await pressTransport(page, "Pause");
      await page.keyboard.press("r");
      await recordLiveIs(false, "Key R");
      await releaseAll();
      await plays(1, false);
      await replayGives([...FIRST_PASS, ...SECOND_PASS], "the take of 2 passes");
      await actionsAre("Cue stack 3", [/^0:00\.\d\d.*Cue stack 3\s*On$/s, /^0:01\.\d\d.*Cue stack 3\s*Off$/s, /^0:02\.\d\d.*Cue stack 1\s*On$/s]);
      await pressTime(2500);
      await pressUndo(page);
      await outputIs(REST, "after Undo of both passes");
      for (const thing of ["Cue stack 1", "Cue stack 3"] as const) await expect(rowOf(page, thing)).toHaveCount(0);

      // Cue stack 6 still runs in Execute when the pass ends, so the song has no room to play it too. The desk keeps the take, the song does not play it, and the Timeline says why.
      const FX_LIGHT: Lit = { ...moverAt(255), "1/8": 72, "1/18": 255 };
      const refusal = timeline.getByRole("alert");
      await jumpGives(0, REST, "with no take again");
      await expect(refusal).toHaveCount(0);
      await recordLive.click();
      await pressTransport(page, "Play");
      await runTo(1000);
      await press(6, true);
      await runGives([[1500, FX_LIGHT, "after On of Cue stack 6"]], "live");
      await pressTransport(page, "Pause");
      await expect(refusal).toHaveText("The song does not play the last take. 8 FX run at the same time. Stop a cue stack first.");
      await expect(rowOf(page, "Cue stack 6")).toHaveCount(0);
      await outputIs(FX_LIGHT, "after a pass that the song has no room for");
      await releaseAll();
      await outputIs(REST, "with a take that the song does not play");
      const refused = testInfo.outputPath("take-refused.bossylights");
      await saveShowAs(page, refused, TAG_TITLES[0]);
      const kept = JSON.parse(readFileSync(refused, "utf8")) as Kept;
      expect(kept.takes.map(({ take, things: [thing], actions: all }) => [take, thing, all.map((each) => each.did)]), "the show file has the take that does not play").toEqual([[1, { Stack: { look: 6, name: "Cue stack 6" } }, [{ On: {} }]]]);
      expect(kept.song_shows.map((row) => [row.song, row.takes, row.plays])).toEqual([[PURPLE_HASH, [1], undefined]]);

      // The next use of Record live has room, because Release all ends Cue stack 6 before the end of the pass.
      await showSong();
      await recordLive.click();
      await recordLiveIs(false, "Key R");
      await recordLive.click();
      await expect(refusal).toHaveCount(0);
      await pressTransport(page, "Play");
      await runTo(2000);
      await press(6, true);
      await runTo(2500);
      await releaseAll();
      await pressTransport(page, "Pause");
      await expect(rowOf(page, "Cue stack 6")).toBeVisible();
      await expect(refusal).toHaveCount(0);
      // Release all took the show of the song too, and Play starts it.
      for (const name of ["Play", "Pause"] as const) await pressTransport(page, name);
      for (const [at, lit, where] of [[2700, REST, "after Release all"], [2250, FX_LIGHT, "after On of Cue stack 6"], [1500, REST, "where only the take before has On"]] as const) {
        await pressTime(at);
        await outputIs(lit, `after a jump to ${at} ms, ${where}`);
      }
    });

    const named = (look: number, cue: object) => ({ look, name: `Cue stack ${look}`, cue });

    // SONG-CUES (Q2, Q6): a recording is a song with no file. It has its own takes and cues, and it is in the show file as each other song.
    test("@TIMELINE @SONG-SHOW-CUES @UNDO @SMALL-REST @QUIT-KEEPS-TAKE With no open song, the operator presses New recording and busks with Record live on: On of Cue stack 1 at 2 s and Off at 5.5 s. The output has the same light in a run and after a jump, also in the show file from Save as. A cue by hand plays in the recording, a second recording has its own take, and Undo keeps the recording in the Song list", async ({ engine, page, clock, network, songData, openShow, own, frames }, testInfo) => {
      test.slow();
      const { outputIs, jumpGives, runTo, timeline, press, recordLiveIs, lightIs, runGives, openAgain, actions, showSong } = await takeDesk({ engine, page, clock, network, songData }, testInfo);
      const recordingIs = async (title: string) => {
        await expect(openSongOf(page).locator("strong")).toHaveText(title);
        await outputIs(REST, `after ${title} opens`);
      };
      const newRecording = async (number: number) => {
        const make = songListOf(page).getByRole("button", { name: "New recording", exact: true });
        await expect(make).toBeVisible();
        await make.click();
        await recordingIs(`Recording ${number}`);
        await expect(songsOf(page), "the Song list has the recording").toHaveCount(3 + number);
      };
      /** A recording has no file, so it has no length: the Song list shows only its title, and the open song only the Playhead `at`. Its takes and cues can get longer and shorter. */
      const hasNoLength = async (title: string, at: string) => {
        await expect(songsOf(page).filter({ hasText: title }).getByRole("button"), "the Song list shows no length for a recording").toHaveText(title);
        expect((await openSongOf(page).innerText()).match(/\d+:\d\d/g), "the open recording shows no length").toEqual([at]);
      };
      const HAND: Lit = { ...REST, ...RED };
      const BEFORE: Lights[number] = [1000, REST, "before On of Cue stack 1"];
      const ON: Lights[number] = [3000, DROP_CUE_1, "after On of Cue stack 1"];
      const OFF: Lights[number] = [7000, REST, "after Off of Cue stack 1"];
      /** The operator records On of Cue stack 1 at 2 s and Off at 5.5 s. The result has the light that the desk played live. */
      const busk = async (): Promise<Lights> => {
        await page.keyboard.press("r");
        await recordLiveIs(true, "Waits for Play");
        await pressTransport(page, "Play");
        await recordLiveIs(true, "Records");
        await runGives([BEFORE], "live");
        await runTo(2000);
        await press(1, true);
        const fade = "in the Fade in of its Cue 2";
        await runGives([ON, [5000, DROP_MIDDLE, fade, FRAME]], "live");
        const middle = await litAt(engine);
        await runTo(5500);
        await press(1, false);
        await runGives([OFF], "live");
        await pressTransport(page, "Pause");
        await page.keyboard.press("r");
        await recordLiveIs(false, "Key R");
        await expect(rowOf(page, "Cue stack 1")).toBeVisible();
        return [BEFORE, ON, [5000, middle, fade, FRAME], OFF];
      };
      const startShow = async () => {
        for (const name of ["Play", "Pause"] as const) await pressTransport(page, name);
      };

      await expect(timeline.getByText("No song is open. Press a song of the Song list.", { exact: true })).toBeVisible();
      await outputIs(REST, "with no open song");
      await newRecording(1);
      const live = await busk();
      await page.keyboard.press("l");
      await expect(actions.getByRole("listitem")).toHaveText([/^0:02\.\d\d.*Cue stack 1\s*On$/, /^0:05\.\d\d.*Cue stack 1\s*Off$/]);
      await page.keyboard.press("l");
      await jumpGives(0, REST, "at the start of the recording");
      await pressTransport(page, "Play");
      await runGives(live, "in a run of the recording");
      await pressTransport(page, "Pause");
      for (const light of [...live].reverse()) {
        await jumpTo(page, light[0]);
        await lightIs(light, "after a jump in the recording");
      }

      // A recording has no beat grid and no phase. The cue is at the Playhead.
      await jumpGives(10, REST, "after the take");
      await page.keyboard.press("a");
      await stackButtonOf(page, 2).click();
      await page.keyboard.press("a");
      await outputIs(HAND, "after Add a cue");
      await jumpGives(9, REST, "before the cue by hand");
      await jumpGives(10, HAND, "in the cue by hand");
      await hasNoLength("Recording 1", "0:10");

      // The second recording has no light of the first one, and Undo of its take keeps it in the Song list.
      await newRecording(2);
      await startShow();
      await jumpGives(3, REST, "in a new recording");
      await expect(rowOf(page, "Cue stack 1")).toHaveCount(0);
      await jumpTo(page, 0);
      await afterEngine(() => playheadAt(engine)).toBe(0);
      await busk();
      await jumpGives(3, DROP_CUE_1, "in the take of the second recording");
      await pressUndo(page);
      await outputIs(REST, "after Undo of the take");
      await expect(songsOf(page)).toHaveCount(5);
      await songsOf(page).filter({ hasText: "Recording 1" }).click();
      await recordingIs("Recording 1");
      await startShow();
      await jumpGives(3, DROP_CUE_1, "in the first recording again");

      const saved = testInfo.outputPath("recording-saved.bossylights");
      await saveShowAs(page, saved, "Recording 1");

      // REPAIR-RECORDING: New and Open put the pass that runs into the show from before, as Pause and a quit do. The last action and the send of the form are in one turn of the window: no frame is between them.
      const files = page.getByRole("region", { name: "Show file", exact: true });
      const takesIn = (file: string) => ((JSON.parse(readFileSync(file, "utf8")) as { takes?: { name: string }[] }).takes ?? []).map(({ name }) => name);
      const masterOf = async () => (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
      const PASS: Lights = [[0, REST, "before On of Cue stack 1"], [1000, DROP_CUE_1, "after On of Cue stack 1"], [2000, { ...DROP_CUE_1, "1/6": 230, "1/14": 230, "1/81": 180 }, "after the Grand Master went to 90%, the last action"]];
      const goTo = async (action: "New" | "Open", file: string) => {
        await useLayout(page, "Outputs");
        await files.getByRole("button", { name: `${action}…`, exact: true }).click();
        await files.getByRole("textbox").fill(file);
      };
      const isOpen = async (file: string) => {
        await expect(files.getByRole("textbox")).toHaveCount(0);
        await settled(page);
        // Another show brings the window to the layout Show.
        await useLayout(page, "Outputs");
        await expect(files.getByTestId("open-show")).toHaveText(basename(file, ".bossylights"));
      };
      const openRecording = async () => {
        await showSong();
        await songsOf(page).filter({ hasText: "Recording 1" }).click();
        await expect(openSongOf(page).locator("strong")).toHaveText("Recording 1");
      };
      for (const [action, how] of [["New", "after Pause"], ["New", "in the pass"], ["Open", "in the pass"], ["Open", "after a refusal"]] as const) {
        const name = `${action.toLowerCase()}-${how.replaceAll(" ", "-")}`;
        const [from, to] = [name, `${name}-other`].map((each) => testInfo.outputPath(`${each}.bossylights`));
        for (const copy of action === "New" ? [from] : [from, to]) copyFileSync(saved, copy);
        await goTo("Open", from);
        await files.getByRole("textbox").press("Enter");
        await isOpen(from);
        await openRecording();
        await (await masterOf()).press("End");
        await jumpTo(page, 0);
        await page.keyboard.press("r");
        await recordLiveIs(true, "Waits for Play");
        await pressTransport(page, "Play");
        await recordLiveIs(true, "Records");
        await runTo(700);
        await press(1, true);
        await runGives(PASS.slice(1, 2), `of the pass before ${action} ${how}`);
        await runTo(1500);
        if (how === "after Pause") {
          await (await masterOf()).press("PageDown");
          await pressTransport(page, "Pause");
          await afterFile(from, () => takesIn(from)).toEqual(["Take 1", "Take 2"]);
        }
        const blocked = `${from}.saving`;
        if (how === "after a refusal") mkdirSync(blocked);
        await goTo(action, to);
        const field = files.getByRole("textbox");
        if (how === "after Pause") await field.press("Enter");
        else {
          await (await masterOf()).evaluate((fader, text) => {
            fader.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }));
            text!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          }, await field.elementHandle());
        }
        if (how === "after a refusal") {
          // The desk cannot write the show from before, so it stays open with its light. The next try has the pass.
          await expect(files.getByRole("alert")).toBeVisible();
          await expect(files.getByTestId("open-show")).toHaveText(name);
          await outputIs(PASS[2][1], "after a refused Open: the show from before stays");
          rmdirSync(blocked);
          await field.press("Enter");
        }
        await isOpen(to);
        expect(takesIn(from), `${action} ${how}: the pass is in a second take of the show from before`).toEqual(["Take 1", "Take 2"]);
        if (action === "New") expect(takesIn(to), "the new show has no take").toEqual([]);
        await goTo("Open", from);
        await files.getByRole("textbox").press("Enter");
        await isOpen(from);
        await openRecording();
        await startShow();
        for (const light of [...PASS].reverse()) {
          await jumpTo(page, light[0]);
          await lightIs(light, `of the pass, ${action} ${how}`);
        }
      }
      await goTo("Open", saved);
      await files.getByRole("textbox").press("Enter");
      await isOpen(saved);
      await openRecording();
      await (await masterOf()).press("End");
      await startShow();

      // DARK-QUIT, QUIT-KEEPS-TAKE: a quit puts the pass that runs into its take, so the question has no line on lost actions. The last action and the quit are in one turn of the window: no frame is between them.
      const quit = page.getByRole("region", { name: "Show file", exact: true }).getByRole("button", { name: /quit/i });
      const grandMaster = (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
      const IN_QUIT: Lights = [[0, REST, "before On of Cue stack 1"], [1000, DROP_CUE_1, "after On of Cue stack 1"]];
      await showSong();
      await jumpTo(page, 0);
      await page.keyboard.press("r");
      await recordLiveIs(true, "Waits for Play");
      await pressTransport(page, "Play");
      await recordLiveIs(true, "Records");
      await runTo(700);
      await press(1, true);
      await runGives(IN_QUIT.slice(1), "of the pass that the quit ends");
      await runTo(1500);
      await useLayout(page, "Outputs");
      await quit.click();
      await expect(quit).toHaveText("Press again to quit: all outputs go dark");
      await grandMaster.evaluate((fader, button) => {
        fader.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }));
        (button as HTMLElement).click();
      }, await quit.elementHandle());
      await own.startAgain();
      await afterFrames(frames.log, () => litOf(frames().at(-1)!.channels), { message: "the last frame of the quit" }).toEqual(REST);
      const { takes, song_shows } = JSON.parse(readFileSync(saved, "utf8"));
      expect(takes.map(({ name }: { name: string }) => name), "the pass is in a second take of Recording 1").toEqual(["Take 1", "Take 2"]);
      expect(song_shows.map(({ takes, plays }: { takes: number[]; plays: number }) => [takes, plays]), "Recording 1 plays the take of the quit").toEqual([[[1, 2], 2]]);
      await openAgain(await openShow(saved), [...IN_QUIT, [2000, { ...DROP_CUE_1, "1/6": 230, "1/14": 230, "1/81": 180 }, "after the Grand Master went to 90% in the turn of the quit"]], "Recording 1");
      await expect(songsOf(page).filter({ hasText: "Recording 2" })).toHaveCount(1);
    });

    test.describe("with faders and steps", () => {
      // Cue stack 5 and Cue stack 6 have Cue timing. In Cue stack 6, only Cue 1 has the colour red, Cue 2 has an FX with the colour blue, and Cue 3 has a channel value for Red of the Strobe (1/81). Cue stack 7 has a fader and a Fade out of 2 s, and it is the UV wash at 1/27. Cue stack 8 has only the colour blue. Cue stack 2 has the priority level High, and each other one has Normal.
      const STEP_LOOKS = [
        named(6, moverCue({ intensity: 100, colour: { red: 100, green: 0, blue: 0 } }, { hold: 1 })),
        named(6, { ...moverCue({ intensity: 40 }, { fade_in: 2, hold: 1 }), fx: [{ ...headsFx({ Colour: { red: 0, green: 0, blue: 100 } }, 100), size: 40 }] }),
        named(6, moverCue({ intensity: 20 }, { fade_in: 2, hold: 1 }, { channels: STROBE.channels })),
        named(7, { entries: [{ light: 5, count: 1, values: { intensity: 100 } }], fade_in: 0, hold: 1, note: "" }),
        named(8, moverCue({ colour: { red: 0, green: 0, blue: 100 } }, { hold: 1 })),
      ];
      const STEP_PARTS = {
        phases: [],
        groups: HEADS,
        group_masters: [{ group: "Heads", level: 255 }],
        looks: [...PHASE_LOOKS, ...STEP_LOOKS],
        timings: [5, 6].map((look) => ({ look, timing: "Cue" })),
        priorities: [{ look: 2, priority: "High" }],
        fade_outs: [{ look: 7, seconds: FADE_OUT }],
        execute: [buttonAt(2, 1), buttonAt(5, 2, { columns: 2 }), buttonAt(6, 4, { columns: 2 }), buttonAt(7, 6, { rows: 2, playback: "Fader" }), buttonAt(8, 7)],
      };

      test.use({ show: async ({}, use, testInfo) => use(phaseShow(testInfo.outputPath("busk.bossylights"), [], STEP_PARTS)) });

      test("@TIMELINE @SONG-SHOW-CUES @UNDO The operator busks with Record live on: Go and Back, a Go in the middle of a Fade in, a dragged fader and its Fade out, a dragged group master, the Grand Master and Blackout. The take gives the same light after a jump and in a run, and its lines have each value that the desk got. In a replay the hand has the group master, the button of a cue stack and the fader of another one up to the next action of the take on them, and a Normal cue stack that it starts goes over a High one of the take. Record live makes Take 2 of this, with the same light, and Take 1 stays", async ({ engine, page, clock, network, songData }, testInfo) => {
        test.slow();
        const { BUSK, live, fades, does, grab, purple, outputIs, jumpGives, openHeld, runTo, timeline, releaseAll, plays, press, showSong, recordLive, recordLiveIs, runGives, pressTime, replayGives, coloursOf, heightsOf, actions, actionsAre, zoomIn } = await takeDesk({ engine, page, clock, network, songData }, testInfo);
        const execute = page.getByRole("region", { name: "Execute", exact: true });
        const groupMaster = page.getByRole("region", { name: "Masters", exact: true }).getByRole("slider", { name: "Group master of Heads", exact: true });
        const uvFader = execute.getByRole("slider", { name: "Cue stack 7", exact: true });
        const grandMaster = (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
        const blackout = (await barControls(page)).getByRole("button", { name: /^Blackout/ });
        const tapBlackout = async (name: string) => {
          await blackout.click();
          await expect(blackout).toHaveAccessibleName(name);
        };
        const step = (look: number, name: "Go" | "Back") => execute.getByRole("gridcell").filter({ has: page.getByRole("button", { name: new RegExp(`^Cue stack ${look}\\b`) }) }).getByRole("button", { name, exact: true }).click();

        /** The Mover at `level`, with the red of Cue stack 2, and with the UV wash at 60%. */
        const red = (level: number): Lit => ({ ...moverAt(level), ...RED });
        const withUv = (lit: Lit): Lit => ({ ...lit, "1/27": 153 });
        /** The layout Song with the first 18 s of the song on the Timeline. */
        const showBusk = async () => {
          await showSong();
          await zoomIn(150);
        };

        await openHeld(purple);
        await jumpGives(0, REST, "with no take");
        await recordLive.click();
        await recordLiveIs(true, "Waits for Play");
        await pressTransport(page, "Play");
        // The operator busks in the layout Show with Masters, where the group master is.
        await showMasters(page);
        await expect(groupMaster).toHaveAttribute("aria-valuenow", "100");
        await live([500, REST, "before the first action"]);

        // Go starts Cue stack 5, goes to its Cue 2 and then to its Cue 1 again. Back goes to Cue 2.
        await does(1000, () => step(5, "Go"));
        await live([1200, moverAt(255), "after the first Go of Cue stack 5"]);
        await does(1500, () => press(2, true));
        await live([1700, red(255), "after On of Cue stack 2"]);
        await does(2000, () => step(5, "Go"));
        await live([2500, red(102), "after the second Go"]);
        await does(3000, () => step(5, "Go"));
        await live([3200, red(255), "after the third Go"]);
        await does(3500, () => press(2, false));
        await does(4000, () => step(5, "Back"));
        await live([4500, moverAt(102), "after Back"]);

        // The group master goes from 100% to 70%, rests there, and goes on to 40%, faster and faster.
        const masterMoves = await grab(groupMaster);
        const toRest = await masterMoves(5000, [98, 96, 94, 92, 90, 88, 86, 84, 82, 80, 78, 76, 74, 72, 70]);
        await live([5400, moverAt(72), "while the hand rests on the group master"]);
        const master: Got = [...toRest, ...(await masterMoves(5600, [69, 67, 64, 60, 55, 49, 42, 40]))];
        await page.mouse.up();
        await live([6300, moverAt(41), "after the drag of the group master"]);

        // The fader of Cue stack 7 starts it, and at 0% the cue stack goes in its Fade out from the last level of the fader.
        const uv = await (await grab(uvFader))(6500, [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48, 51, 54, 57, 60]);
        await page.mouse.up();
        await live([7000, withUv(moverAt(41)), "after the drag of the fader of Cue stack 7"]);
        await does(7600, () => press(2, true));
        await live([7800, withUv(red(41)), "after the second On of Cue stack 2"]);
        await does(8000, () => uvFader.press("Home"));
        await does(8300, () => press(2, false));
        await fades(9000, { "1/27": [60, 90] }, "in the Fade out of Cue stack 7");

        // The Grand Master and Blackout, and back.
        await does(10_200, () => faderTo(grandMaster, 50));
        await live([10_500, moverAt(20), "after the Grand Master went to 50%"]);
        await does(10_700, () => tapBlackout("Blackout on"));
        await live([10_900, REST, "with Blackout on"]);
        await does(11_200, () => tapBlackout("Blackout"));
        await does(11_500, () => grandMaster.press("End"));
        await live([11_700, moverAt(41), "after Blackout and with the Grand Master at 100%"]);
        await does(12_000, () => groupMaster.press("End"));
        await live([12_200, moverAt(102), "with the group master at 100%"]);
        await does(12_500, releaseAll);
        await live([12_700, REST, "after Release all"]);

        // Cue stack 6 has a Fade in of 2 s in its Cue 2 and its Cue 3. The third Go comes in the middle of the Fade in of Cue 2.
        await does(13_000, () => step(6, "Go"));
        await live([13_300, red(255), "after the first Go of Cue stack 6"]);
        await does(13_500, () => step(6, "Go"));
        await fades(14_000, { "1/6": [200, 230], "1/18": [45, 85] }, "in the Fade in of Cue 2, whose FX has the colour blue");
        await does(14_500, () => step(6, "Go"));
        await fades(15_000, { "1/6": [130, 160], "1/18": [75, 115], "1/81": [35, 65] }, "in the Fade in of Cue 3, which starts at the level of the press");
        await fades(16_000, { "1/6": [60, 100], "1/18": [15, 50], "1/81": [135, 165] }, "near the end of the Fade in of Cue 3");
        await live([17_000, { ...moverAt(51), "1/81": 200 }, "after the Fade in of Cue 3"]);
        await does(17_300, () => press(6, false));
        await live([17_600, REST, "after Off of Cue stack 6"]);
        await showBusk();
        await pressTransport(page, "Pause");
        await page.keyboard.press("r");
        await recordLiveIs(false, "Key R");

        // Each thing has its row and its actions. A line shows the level of a fader over the time.
        for (const thing of ["Cue stack 5", "Cue stack 2", "Group master of Heads", "Cue stack 7", "Grand Master", "Blackout", "Release all", "Cue stack 6"] as const) await expect(rowOf(page, thing)).toBeVisible();
        await actionsAre("Cue stack 5", [/^0:01\.\d\d.*Cue stack 5\s*On$/, /^0:02\.\d\d.*Cue stack 5\s*Go$/, /^0:03\.\d\d.*Cue stack 5\s*Go$/, /^0:04\.\d\d.*Cue stack 5\s*Back$/], "Cue stack 5");
        await actionsAre("Cue stack 7", [/^0:06\.\d\d.*Cue stack 7\s*3% to 60%, 0\.3 s$/, /^0:08\.\d\d.*Cue stack 7/], "Cue stack 7");
        await actionsAre("Group master of Heads", [/^0:05\.\d\d.*Heads.*\s98% to 40%, 0\.\d s$/], "98%");
        await actionsAre("Grand Master", [/^0:10\.\d\d.*Grand Master\s*\d+% to 50%, 0\.1 s$/], "50%");
        await actionsAre("Blackout", [/^0:10\.\d\d.*Blackout\s*On$/, /^0:11\.\d\d.*Blackout\s*Off$/], "Blackout");
        const heights = await heightsOf("Group master of Heads", [5080, 5400, 5680]);
        expect(heights, "the line of the group master falls with its level").toEqual([...heights].sort((a, b) => b - a));
        expect(new Set(heights).size, "the line has 3 heights").toBe(3);
        const [bar, ...steps] = await coloursOf("Cue stack 5", [1850, 2050, 3050, 4050]);
        expect(steps.map((colour) => sameColour(colour, bar)), "Go and Back have a mark on the bar of Cue stack 5").toEqual([false, false, false]);

        // The take gives the light of the busk, also before its first action on a master, where the hand has now another level.
        await replayGives(BUSK, "the take");

        // The controls show what the take does.
        for (const [at, percent, says] of [[2500, 100, "Blackout"], [10_500, 50, "Blackout"], [10_900, 50, "Blackout on"]] as const) {
          await pressTime(at);
          await expect(grandMaster).toHaveAttribute("aria-valuenow", String(percent));
          await expect(blackout).toHaveAccessibleName(says);
          await plays(2, at === 2500);
        }

        // A line of the take has each value that the desk got, at its time, with fewer points than values.
        const saved = testInfo.outputPath("busk-saved.bossylights");
        await saveShowAs(page, saved, TAG_TITLES[0]);
        await showBusk();
        type Line = [ms: number, level: number][];
        type Take = { take: number; name: string; things: (string | Record<string, unknown>)[]; actions: { at: number; thing: number; did: string | { Line?: Line } }[] };
        const fileNow = () => JSON.parse(readFileSync(saved, "utf8")) as { takes: Take[]; song_shows: { takes?: number[]; plays?: number }[] };
        const [take1] = fileNow().takes;
        expect(take1.name).toBe("Take 1");
        const levelAt = (points: Line, ms: number) => {
          const next = points.findIndex(([at]) => at > ms);
          if (next <= 0) return points.at(next)?.[1];
          const [[from, start], [to, end]] = [points[next - 1], points[next]];
          return Math.round(start + ((end - start) * (ms - from)) / (to - from));
        };
        for (const [name, got, holds] of [["GroupMaster", master, "Heads"], ["Stack", uv, { look: 7, name: "Cue stack 7" }]] as const) {
          const thing = take1.things.findIndex((each) => typeof each === "object" && isDeepStrictEqual(each[name], holds));
          expect(thing, `the take has the thing ${name}`).toBeGreaterThanOrEqual(0);
          const action = take1.actions.find((each) => each.thing === thing && each.at >= got[0].first);
          const points = (typeof action?.did === "object" && action.did.Line) || [];
          const wrong = got.filter(({ level, first, last }) => ![first, last].some((at) => levelAt(points, at - action!.at) === level));
          expect(wrong, `the values that the line of ${name} does not give back`).toEqual([]);
          expect(points.length, `the line of ${name} has only the points that it needs`).toBeLessThan(got.length);
        }

        // The replay goes from the start, and the hand takes the group master, the button of Cue stack 2 and the fader of Cue stack 7, which only the take plays. The hand has each of them up to the next action of the take on it. At 0% Cue stack 7 goes out from the last level of the hand, and the 0% of the take then changes nothing.
        const HAND: Lights = [
          [2700, moverAt(61), "with the group master of the hand at 60%, and Cue stack 2 dark"],
          [3200, moverAt(153), "after the third Go"],
          [4500, moverAt(61), "after Back"],
          [5400, moverAt(72), "in the next action of the take on the group master"],
          [6300, moverAt(41), "after the drag of the group master of the take"],
          [7000, withUv(moverAt(41)), "after the drag of the fader of Cue stack 7"],
          [7300, { ...moverAt(41), "1/27": 77 }, "with the fader of Cue stack 7 at 30% by the hand"],
          [8000, { ...moverAt(41), ...BLUE, "1/27": 51 }, "with Cue stack 8 of the hand over the next On of Cue stack 2, which has the priority level High, in the Fade out of Cue stack 7", FRAME],
          [9000, { ...moverAt(41), "1/27": 16 }, "after the 0% of the take, in the same Fade out", FRAME],
        ];
        /** What the operator does and sees after the light of a place of `HAND`. */
        const then: Record<number, () => Promise<unknown>> = {
          7000: () => faderTo(uvFader, 30),
          7300: async () => {
            await uvFader.press("Home");
            await runTo(7700);
            await press(8, true);
          },
          8000: async () => {
            await plays(2, true);
            await runTo(8200);
            await press(8, false);
          },
        };
        const handPlays = async (how: string) => {
          await jumpTo(page, 0);
          await afterEngine(() => playheadAt(engine)).toBe(0);
          await pressTransport(page, "Play");
          await showMasters(page);
          await runGives([[1700, red(255), "before the hand"]], how);
          await runTo(2200);
          await plays(2, true);
          await press(2, false);
          await faderTo(groupMaster, 60);
          for (const light of HAND) {
            await runGives([light], how);
            await then[light[0]]?.();
          }
          await expect(groupMaster, "the fader follows the take again").toHaveAttribute("aria-valuenow", "40");
          await showBusk();
          await pressTransport(page, "Pause");
        };
        await handPlays("with the hand over the take");
        await pressTime(2500);
        await outputIs(red(102), "after a jump back, where the take has the group master and Cue stack 2 again");

        // With Record live on, the same gestures make Take 2. The actions of Take 1 after the pass are in Take 2 too, and Take 1 stays. Take 2 comes at the end of the pass and not from a press on the Timeline, so it moves no button there.
        const buttons = await placesOf(timeline, [...NEW_CUES, ...LABELS, ...VIEW_TOOLS]);
        await page.keyboard.press("r");
        await recordLiveIs(true, "Waits for Play");
        await handPlays("with the hand over the take, while Record live is on");
        await page.keyboard.press("r");
        await recordLiveIs(false, "Key R");
        await expect(timeline.getByRole("radiogroup", { name: "Compare", exact: true }), "Take 2 brings the choice Compare").toBeVisible();
        expect(await placesOf(timeline, [...NEW_CUES, ...LABELS, ...VIEW_TOOLS]), "a new take moves no button").toEqual(buttons);
        await replayGives([...BUSK.slice(0, 3), ...HAND, ...BUSK.filter(([at]) => at > 9000)], "Take 2");
        await afterFile(saved, () => fileNow().takes.map(({ take, name }) => [take, name])).toEqual([[1, "Take 1"], [2, "Take 2"]]);
        const { takes, song_shows: [songShow] } = fileNow();
        expect(takes[0], "Take 1 stays").toEqual(take1);
        expect([songShow.takes, songShow.plays], "the song has the 2 takes and plays Take 2").toEqual([[1, 2], 2]);

        await pressTime(2500);
        await outputIs(moverAt(61), "in Take 2");
        await pressUndo(page);
        await outputIs(red(102), "after Undo, which gives Take 1 back");

        // The operator presses an action in the list, and a fader gives the pass its next action before the release. The release selects the pressed action.
        await page.keyboard.press("r");
        await page.keyboard.press("l");
        await pressTransport(page, "Play");
        await recordLiveIs(true, "Records");
        const [pressed, moved] = [actions.getByRole("listitem").first(), actions.getByRole("listitem").filter({ hasText: /^0:02.*Cue stack 7/ })];
        await expect(moved).toHaveCount(0);
        await expect(pressed).not.toHaveAttribute("aria-current", "true");
        await pressed.hover();
        await page.mouse.down();
        await uvFader.press("End");
        await expect(moved, "the list has the action of the fader").toHaveCount(1);
        await page.mouse.up();
        await expect(pressed, "the pressed action is selected").toHaveAttribute("aria-current", "true");
      });
    });

    // Step 3 of the brief: a palette and a value of the programmer are things of a take too, and the operator edits a take. The name of such a row is the palette or the property, and the lights: "Red of Heads".
    // A palette is Apply with the Fade that it had, and it has the colour of today. The values of 1 drag are 1 action, and each value holds up to the next one, as live. Release of the programmer is 1 action.
    const GREEN: Lit = { "1/8": 54, "1/17": 255 };
    const BLUE: Lit = { "1/8": 72, "1/18": 255 };

    test.describe("with palettes and values of the programmer", () => {
      const colourPalette = (name: string, red: number, green: number, blue: number) => ({ name, colour: { red, green, blue } });
      const WARM_WHITE = 9;
      const VALUE_PARTS = {
        phases: [],
        groups: [...HEADS, { name: "Pair", members: [{ Fixture: { fixture: 1 } }, { Fixture: { fixture: 5 } }] }],
        // Cue stack 6 is green, at 100%.
        looks: [...PHASE_LOOKS, named(6, moverCue({ intensity: 100, colour: { red: 0, green: 100, blue: 0 } }, { hold: 1 }))],
        colour_palettes: [colourPalette("Red", 65535, 0, 0), colourPalette("Blue", 0, 0, 65535), { ...colourPalette("Warm", 65535, 0, 0), parts: { [WARM_WHITE]: 100 } }],
        position_palettes: [{ name: "Side", heads: [{ light: 1, pan: 48544, tilt: 51738 }] }],
        controls: [{ page: 1, cell: [4, 1], control: { ColourPalettes: { group: "Heads" } } }],
      };

      test.use({ show: async ({}, use, testInfo) => use(phaseShow(testInfo.outputPath("values.bossylights"), [2, 6], VALUE_PARTS)) });

      test("@TIMELINE @SONG-SHOW-CUES @SMALL-REST @TAKE-RELEASE @TAKE-SAYS-OFF @WHY-SOURCES The operator busks with Record live on: the palettes Red, Blue with a Fade and Side, 2 drags of Intensity, one of them in the Fade of Blue, a drag of a colour fader, Release and Release all. The take gives the same light after a jump and in a run. It has the palettes and not their colour: a changed palette Red replays its new colour, and Undo gives the old one back. A Release by the hand in a replay lets the colour of the take go up to its next palette. A second take has what the programmer holds at Play, and Record is On of the new cue stack and Release. Stop in the line New cue stack stops this cue stack in the take up to its next On. A palette of a take shows again when the hand lets a part of its lights go, live and in the new take", async ({ engine, page, clock, network, songData, openShow }, testInfo) => {
        test.slow();
        const { BUSK, runTo, live, reads, fades, does, grab, purple, timeline, outputIs, jumpGives, pressTime, openHeld, releaseAll, plays, press, showSong, recordLive, recordLiveIs, runGives, jumpsGive, replayGives, coloursOf, openAgain, actionsAre, zoomIn } = await takeDesk({ engine, page, clock, network, songData }, testInfo);
        const programmer = programmerOf(page);
        const slider = (name: string) => programmer.getByRole("slider", { name, exact: true });
        const palette = (group: "Colour palettes" | "Position palettes", name: string) => programmer.getByRole("group", { name: group, exact: true }).getByRole("button", { name, exact: true });
        const redOfExecute = page.getByRole("region", { name: "Execute", exact: true }).getByRole("group", { name: "Colour palettes of Heads", exact: true }).getByRole("button", { name: "Red", exact: true });
        const release = async () => (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
        const fadeIs = async (seconds: string) => {
          const fade = programmer.getByLabel("Fade", { exact: true });
          await fade.fill(seconds);
          await fade.press("Enter");
          await expect(fade).toHaveValue(seconds);
        };
        const SIDE: Lit = { "1/1": 189, "1/2": 160, "1/3": 202, "1/4": 26 };
        /** Cue stack 6 with another colour of the Mover. */
        const full = (colour: Lit): Lit => ({ ...moverAt(255), ...colour });

        const showTake = async () => {
          await showSong();
          await zoomIn();
        };

        await openHeld(purple);
        await jumpGives(0, REST, "with no take");
        await useLayout(page, "Programmer");
        await selectFixture(programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: "Heads", exact: true }));
        await showSong();
        await recordLive.click();
        await pressTransport(page, "Play");
        await recordLiveIs(true, "Records");
        await useLayout(page, "Show");
        await live([500, REST, "before the first action"]);
        await does(1000, () => press(6, true));
        await live([1200, full(GREEN), "after On of Cue stack 6"]);
        await does(1500, () => redOfExecute.click());
        await live([1700, full(RED), "after the palette Red"]);

        // Blue has a Fade of 2 s. The first drag of Intensity comes in this Fade, and the colour goes on in it.
        await showAttribute(page, "Palettes");
        await fadeIs("2");
        await does(2000, () => palette("Colour palettes", "Blue").click());
        await showFader(page, "Intensity");
        const inFade = await grab(slider("Intensity"));
        for (const [at, percent] of [[2300, 20], [2500, 60], [2700, 30]]) await inFade(at, [percent]);
        await page.mouse.up();
        await fades(3000, { "1/6": [73, 81], "1/16": [115, 140], "1/18": [115, 140] }, "in the Fade of Blue, with Intensity near 30%");
        await reads(4200, { "1/6": [73, 81], "1/18": [254, 256] }, "after the Fade of Blue");
        const later = await grab(slider("Intensity"));
        await later(4500, [80]);
        await reads(4700, { "1/6": [200, 208] }, "while the hand holds Intensity near 80%");
        await later(4800, [50]);
        await page.mouse.up();
        await reads(5000, { "1/6": [124, 132], "1/18": [254, 256] }, "after the second drag of Intensity");

        // The colour fader Red changes the colour that the palette gave, and a cue stack that starts later stays below the programmer.
        await showFader(page, "Red");
        await fadeIs("0");
        await does(5300, () => faderTo(slider("Red"), 50));
        await useLayout(page, "Show");
        await does(5700, () => press(2, true));
        await fades(6000, { "1/6": [124, 132], "1/16": [124, 132], "1/18": [250, 256] }, "after the drag of the fader Red and On of Cue stack 2");
        await does(6300, release);
        await live([6500, full(RED), "after Release, with Cue stack 2 over Cue stack 6"]);
        await showAttribute(page, "Palettes");
        await does(6800, () => palette("Position palettes", "Side").click());
        await live([7000, full({ ...RED, ...SIDE }), "after the palette Side"]);
        await showSong();
        await does(7300, releaseAll);
        await live([7500, REST, "after Release all"]);
        await pressTransport(page, "Pause");
        await page.keyboard.press("r");
        await recordLiveIs(false, "Key R");

        // Each gesture is 1 action, and each palette and each property has its row.
        await showTake();
        for (const thing of ["Red of Heads", "Blue of Heads", "Side of Heads", "Intensity of Heads", "Colour of Heads", "Release all"] as const) await expect(rowOf(page, thing)).toBeVisible();
        const ACTIONS = [
          /^0:01\.\d\d.*Cue stack 6\s*On$/,
          /^0:01\.\d\d.*Red of Heads\s*Apply$/,
          /^0:02\.\d\d.*Blue of Heads\s*Apply, Fade 2 s$/,
          /^0:02\.\d\d.*Intensity of Heads\s*(19|20|21)% to (29|30|31)% by (59|60|61)%, 0\.4 s$/,
          /^0:04\.\d\d.*Intensity of Heads\s*(79|80|81)% to (49|50|51)%, 0\.3 s$/,
          /^0:05\.\d\d.*Colour of Heads\b/,
          /^0:05\.\d\d.*Cue stack 2\s*On$/,
          /^0:06\.\d\d.*\bRelease$/,
          /^0:06\.\d\d.*Side of Heads\s*Apply$/,
          /^0:07\.\d\d.*All\s*Release all$/,
        ];
        await actionsAre("Red of Heads", ACTIONS);
        await replayGives(BUSK, "the take");
        // WHY-SOURCES: at 7 s the take has the palette Side since 6.8 s, Cue stack 2 since 5.7 s and Cue stack 6 since 1 s. The later cue stack is higher in the take, and the time of each one starts at its action.
        const ofTake = (what: string, reason: string, on: number) => partLine(TAG_TITLES[0], what, reason, on);
        await jumpGives(7, full({ ...RED, ...SIDE }), "in the take, after the palette Side");
        await pressChannel(page, "1/1");
        await expectSources(page, clock, "Pan", [ofTake("Take", REASON.only.wins, 200), HOME_BELOW]);
        await pressChannel(page, "1/16");
        await expectSources(page, clock, "Red", [ofTake("Take, Cue stack 2, Cue 1", REASON.take.wins, 1300), ofTake("Take, Cue stack 6, Cue 1", REASON.take.loses, 6000), HOME_BELOW]);
        // The hand stops Cue stack 2 in Execute and so takes it from the take: it has no line. After a start it has the line of Execute, and the take has no line for it.
        await useLayout(page, "Show");
        await press(2, false);
        await outputIs(full({ ...GREEN, ...SIDE }), "in the take, with Cue stack 2 stopped by the hand");
        await pressChannel(page, "1/16");
        await expectSources(page, clock, "Red", [ofTake("Take, Cue stack 6, Cue 1", REASON.only.wins, 6000), HOME_BELOW]);
        await useLayout(page, "Show");
        const byHand = await starting(clock, () => press(2, true));
        await outputIs(full({ ...RED, ...SIDE }), "in the take, with Cue stack 2 started by the hand");
        await pressChannel(page, "1/16");
        await expectSources(page, clock, "Red", [{ source: "Cue stack 2, Cue 1", reason: REASON.priority.wins, started: byHand, by: "hand" }, ofTake("Take, Cue stack 6, Cue 1", REASON.priority.loses, 6000), HOME_BELOW]);
        await useLayout(page, "Show");
        await press(2, false);
        await showTake();
        /** Whether the mark of Red has more of the channel `one` than of the channel `other`: 0 is red, and 1 is green. */
        const markHas = async (one: number, other: number) => (await coloursOf("Red of Heads", [1510, 1540, 1570, 1600, 1650])).some((colour) => colour[one] - colour[other] > 60);
        expect(await markHas(0, 1), "the mark of the palette Red is red").toBe(true);

        // The operator gives the palette Red the colour green. The take has the same actions, and it plays green.
        const greenPlace: Lights = [[1700, full(GREEN), "after the palette Red, which is green now"]];
        await showFader(page, "Green");
        await faderTo(slider("Green"), 100);
        await showAttribute(page, "Palettes");
        await programmer.getByLabel("Palette name", { exact: true }).fill("Red");
        await programmer.getByRole("button", { name: /^Replace Red\b/ }).click();
        await expect(programmer.getByRole("alert")).toHaveCount(0);
        await release();
        await showTake();
        await replayGives([BUSK[0], BUSK[1], ...greenPlace, ...BUSK.slice(4)], "the take with a green palette Red");
        await actionsAre("Red of Heads", ACTIONS);
        expect(await markHas(1, 0), "the mark of the palette Red is green").toBe(true);
        await jumpsGive(greenPlace, "the take with a green palette Red");
        await pressUndo(page);
        await outputIs(BUSK[2][1], "after Undo of the change of the palette");

        // In a replay the hand holds Blue and lets it go. The colour of the take goes with it, up to the next palette of the take on these lights.
        await jumpTo(page, 1000);
        await pressTransport(page, "Play");
        await showAttribute(page, "Palettes");
        await runGives([BUSK[2]], "in the replay with the hand");
        await does(1750, () => palette("Colour palettes", "Blue").click());
        await runGives([[1800, full(BLUE), "after the palette Blue of the hand"]], "in the replay with the hand");
        await does(1850, release);
        await runGives([[1950, full(GREEN), "after Release by the hand"], BUSK[4]], "in the replay with the hand");
        await showSong();
        await pressTransport(page, "Pause");
        await actionsAre("Red of Heads", ACTIONS);

        // A second engine opens the show file: the same actions and the same light.
        const saved = testInfo.outputPath("values-saved.bossylights");
        await saveShowAs(page, saved, TAG_TITLES[0]);
        await openAgain(await openShow(saved), BUSK.filter(([at, , , by]) => at % 1000 === 0 && by === undefined));
        await actionsAre("Red of Heads", ACTIONS);
        await openSongs(page, engine);

        // 1 Undo takes the take back, with its palettes and its values.
        await jumpGives(5, BUSK.find(([at]) => at === 5000)![1], "in the take");
        await pressUndo(page);
        await outputIs(REST, "after Undo of the take");
        await expect(rowOf(page, "Red of Heads")).toHaveCount(0);

        // What the programmer holds when the Playhead starts is in the take from there. Record in the busk is On of the new cue stack and Release.
        const busked = BUSK.length;
        await jumpTo(page, 0);
        await showAttribute(page, "Palettes");
        await palette("Colour palettes", "Red").click();
        await showFader(page, "Intensity");
        await faderTo(slider("Intensity"), 60);
        await showSong();
        await recordLive.click();
        await pressTransport(page, "Play");
        await recordLiveIs(true, "Records");
        await showAttribute(page, "Palettes");
        const HELD: Record<string, [number, number]> = { "1/6": [149, 157], "1/16": [254, 256] };
        await reads(400, HELD, "with the values from before Play");
        await does(700, () => programmer.getByRole("button", { name: "Record", exact: true }).click());
        await reads(1500, HELD, "after Record, with the light of the new cue stack");
        await showSong();
        await plays(7, true);
        await does(1800, releaseAll);
        await live([1950, REST, "after Release all"]);
        await does(2100, () => press(7, true));
        await reads(2300, HELD, "after On of the new cue stack");
        await does(2600, releaseAll);
        await live([2800, REST, "after the second Release all"]);
        await pressTransport(page, "Pause");
        await page.keyboard.press("r");
        await recordLiveIs(false, "Key R");
        await actionsAre("Red of Heads", [
          /^0:00\.0\d.*Red of Heads\s*Apply$/,
          /^0:00\.0\d.*Intensity of Heads\s*(59|60|61)%$/,
          /^0:00\.7\d.*Cue stack 7\s*On$/,
          /^0:00\.7\d.*\bRelease$/,
          /^0:01\.8\d.*All\s*Release all$/,
          /^0:02\.1\d.*Cue stack 7\s*On$/,
          /^0:02\.6\d.*All\s*Release all$/,
        ]);
        await zoomIn();
        await replayGives(BUSK.slice(busked), "the take with values from before Play");

        // TAKE-SAYS-OFF: only the take has Cue stack 7 on, and Stop in its line in the Programmer stops it up to the next On of the take.
        const newStack = programmer.getByRole("group", { name: "New cue stack", exact: true });
        const stop = newStack.getByRole("button", { name: "Stop", exact: true });
        const [, inStack, , again, off] = BUSK.slice(busked);
        await jumpTo(page, 0);
        await pressTransport(page, "Play");
        await runGives([inStack], "in the replay");
        await useLayout(page, "Programmer");
        await expect(stop, "Stop is on while the take has the cue stack on").not.toHaveAttribute("aria-disabled");
        await stop.click();
        await outputIs(REST, "after Stop of a cue stack of the take");
        await expect(stop).toHaveAccessibleDescription("The cue stack is off");
        await runGives([[1700, REST, "after Stop"], again, off], "in the replay with Stop");
        await expect(stop).toHaveAccessibleDescription("The cue stack is off");
        await showSong();
        await pressTransport(page, "Pause");
        // The cue stack of a phase plays there, and Stop takes only the one of a take.
        expect(await send(engine, { PutPhaseStack: { cell: { Show: { label: "Drop", hit: false } }, stack: 7, alone: false } })).toBe("Accepted");
        await jumpGives(5, inStack[1], "in the Drop with Cue stack 7");
        await useLayout(page, "Programmer");
        await expect(stop).toHaveAccessibleDescription("The song plays the cue stack");
        await pressUndo(page);
        await outputIs(REST, "after Undo of the cue stack of the Drop");
        await showSong();
        await pressUndo(page);
        await expect(rowOf(page, "Red of Heads")).toHaveCount(0);

        // TAKE-RELEASE: Take 1 has the palette Red on the group Pair, which is the Mover and the Strobe. In a second pass the hand sets the Mover to Blue and lets it go: Red shows again, live and in the new take.
        const passGives = async (gestures: () => Promise<unknown>) => {
          await showSong();
          await jumpTo(page, 0);
          await recordLive.click();
          await pressTransport(page, "Play");
          await recordLiveIs(true, "Records");
          await showAttribute(page, "Palettes");
          await gestures();
          await showSong();
          await pressTransport(page, "Pause");
          await page.keyboard.press("r");
          await recordLiveIs(false, "Key R");
        };
        const both: Lit = { ...REST, ...RED, "1/81": 255 };
        const red: Lights[number] = [800, both, "after the palette Red on the Mover and the Strobe"];
        await useLayout(page, "Programmer");
        await selectFixture(programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: "Pair", exact: true }));
        await passGives(async () => {
          await does(500, () => palette("Colour palettes", "Red").click());
          await runGives([red], "live");
        });
        await release();
        await useLayout(page, "Programmer");
        // The first press after Release starts a new selection.
        const [mover, strobe] = ["Mover", "Strobe"].map((name) => programmer.getByRole("button", { name, exact: true }));
        await selectFixture(mover);
        await expect(strobe).toHaveAttribute("aria-pressed", "false");
        const OVER: Lights = [red, [1500, { ...REST, ...BLUE, "1/81": 255 }, "after the palette Blue of the hand on the Mover"], [2500, both, "after Release of the hand"]];
        await passGives(async () => {
          await runGives([red], "in the second pass");
          await does(1000, () => palette("Colour palettes", "Blue").click());
          await runGives([OVER[1]], "in the second pass");
          await does(2000, release);
          await runGives([OVER[2]], "in the second pass");
        });
        await replayGives(OVER, "the take of the second pass");

        // REPAIR-RECORDING: the hand holds the palette Warm on the Strobe before the pass. The take has the palette and not the value of its Warm white, so a changed palette changes the replay. A Warm white that the hand sets over the palette stays.
        await showSong();
        for (const take of ["Take 2", "Take 1"]) {
          await pressUndo(page);
          await expect(timeline.getByText(take, { exact: true }), `after Undo of ${take}`).toHaveCount(0);
        }
        await outputIs(REST, "after Undo of both takes");
        const warm = palette("Colour palettes", "Warm");
        const holdWarm = async (percent: number) => {
          await release();
          await useLayout(page, "Programmer");
          await selectFixture(strobe);
          await showAttribute(page, "Palettes");
          await warm.click();
          await outputIs({ ...REST, "1/81": 255, "1/84": 255 }, "with the palette Warm in the hand");
          if (percent === 100) return;
          await showFader(page, "Warm white");
          await faderTo(slider("Warm white"), percent);
        };
        for (const [percent, how, replayed] of [[50, "with its own Warm white", 50], [100, "with the palette alone", 30]] as const) {
          await showSong();
          await jumpTo(page, 0);
          await holdWarm(percent);
          await passGives(async () => {
            await runTo(800);
            await outputIs({ ...REST, "1/81": 255, "1/84": Math.round((percent / 100) * 255) }, `in the pass, ${how}`);
          });
          await holdWarm(30);
          const changed = (await litAt(engine))["1/84"];
          await showAttribute(page, "Palettes");
          await programmer.getByLabel("Palette name", { exact: true }).fill("Warm");
          await programmer.getByRole("button", { name: /^Replace Warm\b/ }).click();
          await expect(programmer.getByRole("alert")).toHaveCount(0);
          await release();
          await showSong();
          await replayGives([[800, { ...REST, "1/81": 255, "1/84": replayed === 30 ? changed : Math.round((replayed / 100) * 255) }, `after the palette Warm went to 30%, ${how}`]], "the take with the palette from before Play");
          for (const what of ["the change of the palette", "the take"]) {
            await pressUndo(page);
            if (what === "the take") await outputIs(REST, `after Undo of ${what}, ${how}`);
          }
        }

        // REPAIR-RECORDING: the operator gives the palette Red the name Rose in the pass or after it. The take has the palette with the name that it has now, so the light of the replay is the light of the pass. Undo gives the take the old name too.
        const pair = programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: "Pair", exact: true });
        const usedBy = programmer.getByRole("button", { name: "Used by", exact: true });
        const rename = async () => {
          await showAttribute(page, "Palettes");
          await usedBy.click();
          await expect(usedBy).toHaveAttribute("aria-pressed", "true");
          await palette("Colour palettes", "Red").click();
          const name = programmer.getByLabel("Rename palette", { exact: true });
          await name.fill("Rose");
          await name.press("Enter");
          await expect(palette("Colour palettes", "Rose")).toHaveCount(1);
          // While Used by is on, a press on a palette gives no light.
          await usedBy.click();
          await expect(usedBy).toHaveAttribute("aria-pressed", "false");
        };
        const PASS: Lights = [red, [2500, both, "near the end of the pass"]];
        for (const when of ["before Pause", "before Pause, with Undo of it", "after Pause"]) {
          const inPass = when !== "after Pause";
          const kept = when === "before Pause, with Undo of it" ? "Red" : "Rose";
          await showSong();
          await jumpTo(page, 0);
          await release();
          await useLayout(page, "Programmer");
          if ((await pair.getAttribute("aria-pressed")) !== "true") await selectFixture(pair);
          await passGives(async () => {
            await does(500, () => palette("Colour palettes", "Red").click());
            await runGives([red], `live, with the new name ${when}`);
            if (inPass) await does(1500, rename);
            if (kept === "Red") await pressUndo(page);
            await runGives([PASS[1]], `live, with the new name ${when}`);
          });
          if (!inPass) await rename();
          await release();
          await showSong();
          await replayGives(PASS, `the take, with the new name ${when}`);
          await expect(rowOf(page, `${kept} of Pair`), `the row of the take, with the new name ${when}`).toBeVisible();
          if (!inPass) {
            await pressUndo(page);
            await expect(rowOf(page, "Red of Pair"), "Undo gives the take the old name").toBeVisible();
            await jumpsGive(PASS, "the take after Undo of the new name");
          }
          for (let undo = 0; undo < (kept === "Red" || !inPass ? 1 : 2); undo++) await pressUndo(page);
          await outputIs(REST, `after Undo of the take, with the new name ${when}`);
        }

        // REPAIR-RECORDING: the light of the hand waits for its new cue while a take plays. The handover to the cue takes only the values of the hand: the palette of the take stays, also on the same light.
        await release();
        await useLayout(page, "Programmer");
        if ((await pair.getAttribute("aria-pressed")) !== "true") await selectFixture(pair);
        let blue: Lit = {};
        await passGives(async () => {
          await does(2850, () => palette("Colour palettes", "Blue").click());
          await runTo(3500);
          blue = await litAt(engine);
          expect(blue, "live, with the palette Blue on the Mover and the Strobe").toMatchObject(BLUE);
        });
        await release();
        await showSong();
        await zoomIn();
        for (const [how, inCue] of [["a run", true], ["a jump", false]] as const) {
          await jumpTo(page, 8000);
          await outputIs(blue, `of the take, before Record as cue and ${how}`);
          await pressTime(2700);
          await useLayout(page, "Programmer");
          await showFader(page, "Intensity");
          await moverToFull(page, engine);
          await showSong();
          await page.keyboard.press("Shift+R");
          await expect(rowOf(page, "Cues").getByRole("button", { name: /^Cue \d/ })).toHaveCount(1);
          await outputIs(moverAt(255), `after Record as cue before the bar, then ${how}`);
          if (inCue) {
            await pressTransport(page, "Play");
            await runTo(3500);
            await outputIs({ ...blue, ...moverAt(255) }, "in the cue, after a run: the cue and the palette of the take");
            await pressTransport(page, "Pause");
          }
          await jumpTo(page, 8000);
          await outputIs(blue, `of the take after the cue, after ${how}`);
          await pressUndo(page);
          await release();
        }
      });
    });

    // SONG-CUES (owner, harness/out/phase-lab/FEEDBACK-3.md; decisions/beat-audio-and-song.md): a cue by hand. Add a cue (key A) is a tool: the presses in Execute select cue stacks, and the second press on it puts
    // 1 cue for each of them at the bar of the Playhead, up to the end of its phase. Record as cue (Shift+R) puts the values of the programmer there. A drag moves a cue or one of its ends to a bar, and with Shift to
    // the exact place. A cue moves with its phase, and Pin (key K) holds it. The show has no cue stack for a phase, so each light of the song comes from these cues.
    test.describe("with cues by hand", () => {
      test.use({ show: async ({}, use, testInfo) => use(phaseShow(testInfo.outputPath("hand.bossylights"), [1, 2], { phases: [], groups: HEADS })) });

      test("@SONG-SHOW-CUES @UNDO @SMALL-REST @CUE-TOOLS-IN-VIEW The operator adds a cue for each of 2 selected cue stacks at 0:05, and the light changes from rest to Cue stack 1 with red. A move by a bar, a longer end, a copy in the second Drop, the values of the programmer and a dragged border of the phase change the light at their places. A pinned cue keeps its time, 1 Undo takes both new cues back, and a second engine opens the cues", async ({ engine, openShow, page, clock, network, songData, frames }, testInfo) => {
        test.slow();
        const pictures = await slowPictures(page, engine);
        const { device, purple, cola, outputIs, jumpGives, openHeld, timeline, press, pressTime, showSong, openAgain, zoomIn, runTo, recordLive, recordLiveIs, runGives, replayGives } = await takeDesk({ engine, page, clock, network, songData }, testInfo);
        const HELD_RED: Lit = { ...REST, ...RED };
        const row = rowOf(page, "Cues");
        const cues = row.getByRole("button", { name: /^Cue \d/ });
        const cueOf = (look: number) => row.getByRole("button", { name: new RegExp(`^Cue \\d+: Cue stack ${look}\\b`) });
        const tool = (name: string) => timeline.getByRole("button", { name: new RegExp(`^${name}\\b`) });
        const isOn = (name: string, on: boolean) => expect(tool(name)).toHaveAttribute("aria-pressed", String(on));
        const says = (text: string | RegExp) => expect(timeline.getByText(text, { exact: true }), `the Timeline shows ${text}`).toBeVisible();
        /** The operator selects `cue`, which starts at `time`. The buttons at the right end of the line stay. While a cue is selected, its buttons are first in the line, so the buttons of a new cue and the labels stay only from one cue to the next one (CUE-TOOLS-IN-VIEW). */
        const select = async (cue: Locator, time: string) => {
          const selected = (await row.locator('[aria-current="true"]').count()) > 0;
          const stay = [...(selected ? [...NEW_CUES, ...LABELS] : []), ...VIEW_TOOLS];
          const places = await placesOf(timeline, stay);
          await cue.click();
          await expect(cue).toHaveAttribute("aria-current", "true");
          await says(`Time ${time}`);
          expect(await placesOf(timeline, stay), "a press on a cue moves no other button").toEqual(places);
        };
        const isSelected = (thing: Locator, what: string) => expect(thing, `${what} is selected`).toHaveAttribute("aria-current", "true");
        /** The operator presses `key` 2 times while the page gets no picture, and then the output is `lit`. The second press comes before the page shows what the first one did, so it does nothing. */
        const pressTwice = async (key: string, lit: Lit, where: string) => {
          pictures.hold();
          for (let press = 0; press < 2; press++) await page.keyboard.press(key);
          await afterRequests(() => litAt(engine), { message: `the output after 2 fast presses on ${key}, ${where}` }).toEqual(lit);
          await pictures.free();
        };
        /** The operator drags `part` by `px`, from its middle or from 3 px inside one of its ends. The Playhead stays. */
        const drag = async (part: Locator, from: "start" | "middle" | "end", px: number) => {
          const before = await playheadAt(engine);
          const { x, y, width, height } = await boxOf(part);
          const start = { start: x + 3, middle: x + width / 2, end: x + width - 3 }[from];
          await page.mouse.move(start, y + height / 2);
          await page.mouse.down();
          await page.mouse.move(start + px, y + height / 2, { steps: 4 });
          await page.mouse.up();
          expect(await playheadAt(engine), "a drag moves no Playhead").toBe(before);
        };
        /** The operator adds a cue for Cue stack 1 and for Cue stack 2, with the Playhead a little after the bar at 0:05. */
        const addBoth = async () => {
          await pressTime(5300);
          await outputIs(REST, "before Add a cue");
          await page.keyboard.press("a");
          await isOn("Add a cue", true);
          await says("Press cue stacks in Execute, then Add a cue.");
          // The third press takes Cue stack 2 out of the selection, and the last one selects it again.
          for (const [look, on] of [[1, true], [2, true], [2, false], [2, true]] as const) {
            await stackButtonOf(page, look).click();
            const cell = page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell").filter({ has: page.getByRole("button", { name: new RegExp(`^Cue stack ${look}\\b`) }) });
            await expect(cell, `Cue stack ${look} is ${on ? "" : "not "}selected`).toHaveAttribute("aria-selected", String(on));
            await expect(stackButtonOf(page, look), `Cue stack ${look} does not start`).toHaveAttribute("aria-pressed", "false");
          }
          await outputIs(REST, "with 2 selected cue stacks");
          await page.keyboard.press("a");
          await isOn("Add a cue", false);
          await expect(cues).toHaveCount(2);
          await isSelected(cueOf(2), "the last new cue");
          await outputIs({ ...DROP_CUE_1, ...RED }, "after Add a cue");
          for (const look of [1, 2]) await expect(stackButtonOf(page, look), `Cue stack ${look} is off in Execute`).toHaveAttribute("aria-pressed", "false");
        };

        // The song is open, and nobody pressed Play, so its show gives no light. With PERFORM on, the show waits for a deck that plays the song. Record as cue takes the values out of the programmer and the show gives light, so the light stays. The Playhead stays too. Undo gives the programmer its values back.
        // REPAIR-RECORDING: at 2.7 s the nearest bar comes after the Playhead. The light stays until the cue gives it.
        const intensity = programmerOf(page).getByRole("slider", { name: "Intensity", exact: true });
        /** The hand gives the Mover its light with Intensity, or with the values of its 2 dimmer channels in Channels. `lower` gives 230, a new value. */
        const byIntensity = {
          name: "Intensity",
          full: async () => {
            await useLayout(page, "Programmer");
            await showFader(page, "Intensity");
            await moverToFull(page, engine);
          },
          lower: async () => {
            await intensity.press("End");
            await expect(intensity).toHaveAttribute("aria-valuenow", "100");
            await intensity.press("PageDown");
          },
        };
        const byChannels = {
          name: "Channels",
          full: async () => {
            await useLayout(page, "Programmer");
            await selectFixture(programmerOf(page).getByRole("button", { name: "Mover", exact: true }));
            await setChannels(page, `${SPOT}, ${WASH}`, 255);
            await outputIs(moverAt(255), "with the values in Channels");
          },
          lower: () => setChannels(page, `${SPOT}, ${WASH}`, 230),
        };
        for (const [hand, perform, at, inCue, afterCue] of [[byIntensity, false, 1300, 2, 4], [byIntensity, true, 1300, 2, 4], [byIntensity, false, 2700, 5, 8], [byIntensity, true, 2700, 5, 8], [byChannels, false, 2700, 5, 8]] as const) {
          const how = `with ${hand.name} at ${at} ms ${perform ? "with PERFORM on and no deck that plays" : "with no Play before"}`;
          await songsOf(page).nth(purple).click();
          await expect(openSongOf(page).locator("strong")).toHaveText(TAG_TITLES[0]);
          await outputIs(REST, `after the song opens, ${how}`);
          await zoomIn();
          await pressTime(at);
          const held = await playheadAt(engine);
          if (perform) await pressPerform(page, true);
          await hand.full();
          await showSong();
          await page.keyboard.press("Shift+R");
          await expect(cues).toHaveCount(1);
          await outputIs(moverAt(255), `after Record as cue ${how}`);
          expect(await playheadAt(engine), `Record as cue moves no Playhead ${how}`).toBe(held);
          if (perform) await pressPerform(page, false);
          await jumpGives(inCue, moverAt(255), `in the cue, ${how}`);
          await jumpGives(afterCue, REST, `after the end of the cue: the programmer is empty, ${how}`);
          await pressUndo(page);
          await expect(cues).toHaveCount(0);
          await outputIs(moverAt(255), `after Undo of Record as cue, from the programmer, ${how}`);
          await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
          await outputIs(REST, `after Release, ${how}`);
          await showSong();
        }
        // While the light of the hand waits for the cue, the Playhead runs into the cue, or the operator does another thing. Then the light of the hand goes and does not come back.
        const release = async () => (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
        for (const hand of [byIntensity, byChannels]) for (const [what, act] of [
          ["a run into the cue", async () => {
            await clock.now(); // Each frame is in the log.
            const recorded = timeOf(frames().filter((frame) => frame.device === device.name).at(-1)!);
            await pressTransport(page, "Play");
            await runTo(3500);
            await outputIs(moverAt(255), "in the cue, after a run");
            await clock.now();
            expect(changesAfter(frames(), device.name, recorded).map(({ lit }) => lit), "the light stays in each frame of the run into the cue").toEqual([moverAt(255)]);
            await runTo(7500);
            await outputIs(REST, "after a run past the end of the cue");
            await pressTransport(page, "Pause");
          }],
          ["a jump past the cue", async () => {
            await jumpGives(8, REST, "past the cue: the hand is empty");
            await jumpGives(2, REST, "before the cue again");
            await jumpGives(5, moverAt(255), "in the cue, after a jump past it");
          }],
          ["Release", async () => {
            await release();
            await outputIs(REST, "after Release, before the cue");
          }],
          ["a new value of the hand", async () => {
            await useLayout(page, "Programmer");
            await selectFixture(programmerOf(page).getByRole("button", { name: "Mover", exact: true }));
            await hand.lower();
            await outputIs(moverAt(230), "after a new value, before the cue");
            await showSong();
            await jumpGives(5, moverAt(230), "in the cue: the new value of the hand wins");
            await release();
            await outputIs(moverAt(255), "in the cue, after Release of the new value");
          }],
          ...([
            ["Key ] moves the cue", () => page.keyboard.press("]")],
            ["the border of its phase moves", () => rowOf(page, "Phases").getByRole("separator", { name: /^Border at the start of Drop 1\b/ }).press("ArrowRight")],
          ] as const).map(([how, move]) => [`${how} to 0:05`, async () => {
            await move();
            await clock.now(); // Each frame is in the log.
            const moved = timeOf(frames().filter((frame) => frame.device === device.name).at(-1)!);
            await pressTransport(page, "Play");
            await runTo(3500);
            await outputIs(moverAt(255), `at the old start of the cue, after ${how}`);
            await runTo(5500);
            await outputIs(moverAt(255), `in the cue at its new place, after ${how}`);
            await clock.now();
            expect(changesAfter(frames(), device.name, moved).map(({ lit }) => lit), `the light stays in each frame up to the new start, after ${how}`).toEqual([moverAt(255)]);
            await pressTransport(page, "Pause");
            await jumpGives(4, REST, `before the new start: the hand is empty, after ${how}`);
            await pressUndo(page);
            await expect(cues, `after Undo of the move, after ${how}`).toHaveCount(1);
          }] as const),
          ["Delete cue", async () => {
            await tool("Delete cue").click();
            await expect(cues).toHaveCount(0);
            await jumpGives(5, moverAt(255), "after Delete cue: no cue takes the light over, so the hand keeps it");
            await pressUndo(page);
            await expect(cues, "after Undo of Delete cue").toHaveCount(1);
          }],
          ["a second Record as cue", async () => {
            await page.keyboard.press("Shift+R");
            await outputIs(moverAt(255), "after a second Record as cue");
            await settled(page);
            await expect(cues, "the values of the first cue make no second one").toHaveCount(1);
          }],
          ["a cue of a new light", async () => {
            const [mover, strobe] = ["Mover", "Strobe"].map((name) => programmerOf(page).getByRole("button", { name, exact: true }));
            await useLayout(page, "Programmer");
            await selectFixture(strobe);
            if ((await mover.getAttribute("aria-pressed")) === "true") await mover.click();
            await expect(mover).toHaveAttribute("aria-pressed", "false");
            // Channel 1 of the Strobe is its red.
            await setChannels(page, "1", 255);
            const STROBE: Lit = { ...REST, "1/81": 255 };
            await outputIs({ ...moverAt(255), ...STROBE }, "with the Strobe in the hand too");
            await showSong();
            await page.keyboard.press("Shift+R");
            await expect(cues).toHaveCount(2);
            // The second cue, which is selected, goes from 0:05 to 0:09 now.
            await page.keyboard.press("]");
            await jumpGives(8, STROBE, "after the first cue: the second one has only the new light");
            await jumpGives(4, moverAt(255), "in the first cue, before the second one");
            for (let undo = 0; undo < 2; undo++) await pressUndo(page);
            await expect(cues, "after Undo of the second cue").toHaveCount(1);
          }],
          ["another song", async () => {
            await songsOf(page).nth(cola).click();
            await outputIs(REST, "after another song opens");
            await songsOf(page).nth(purple).click();
            await outputIs(REST, "after the song opens again");
          }],
        ] as const) {
          await openHeld(purple);
          await zoomIn();
          await pressTime(2700);
          await hand.full();
          await showSong();
          await page.keyboard.press("Shift+R");
          await expect(cues).toHaveCount(1);
          await outputIs(moverAt(255), `after Record as cue before the bar with ${hand.name}, then ${what}`);
          await act();
          await showSong();
          await pressUndo(page);
          await expect(cues, `after Undo, with ${hand.name} and ${what}`).toHaveCount(0);
          await release();
          await outputIs(REST, `after Undo and Release, with ${hand.name} and ${what}`);
          await showSong();
        }

        // Record as cue before the bar while Record live records: the take has the light up to the start of the cue, and then a Release. So the replay is as live.
        await openHeld(purple);
        await zoomIn();
        await jumpTo(page, 0);
        await recordLive.click();
        await pressTransport(page, "Play");
        await recordLiveIs(true, "Records");
        await runTo(500);
        await byIntensity.full();
        await showSong();
        await runTo(2700);
        await page.keyboard.press("Shift+R");
        await expect(cues).toHaveCount(1);
        const BEFORE_BAR: Lights = [
          [2850, moverAt(255), "after Record as cue, before the cue"],
          [5000, moverAt(255), "in the cue"],
          [7500, REST, "after the cue: the hand is empty"],
        ];
        await runGives([BEFORE_BAR[0]], "live");
        const releaseIn = (await barControls(page)).getByRole("button", { name: "Release", exact: true });
        await expect(releaseIn, "the hand holds the light before the cue").toBeEnabled();
        await runTo(3200);
        await expect(releaseIn, "the hand is empty once the cue gives the light").toBeDisabled();
        await runGives(BEFORE_BAR.slice(1), "live");
        await pressTransport(page, "Pause");
        await recordLive.click();
        await recordLiveIs(false, "Key R");
        await replayGives(BEFORE_BAR, "the take with Record as cue");
        await cues.click();
        await tool("Delete cue").click();
        await expect(cues).toHaveCount(0);
        await replayGives([BEFORE_BAR[0], [4000, REST, "after the Release of the take, with no cue"]], "the take with no cue");
        // Undo of Delete cue, of the take and of Record as cue.
        for (let undo = 0; undo < 3; undo++) await pressUndo(page);
        await expect(cues, "after Undo of Record as cue").toHaveCount(0);
        await release();
        await outputIs(REST, "after Undo of the take and of Record as cue");
        await showSong();

        await openHeld(purple);
        await zoomIn();
        // Add a cue ends with Escape, when the Timeline does not show any more, and with its second press. With no selected cue stack it makes no cue, and then a press in Execute starts a cue stack again.
        for (const [end, how] of [
          [() => page.keyboard.press("Escape"), "with Escape"],
          [() => showLayout(page, "Show"), "with another layout"],
          [async () => { await stackButtonOf(page, 2).click(); await page.keyboard.press("a"); }, "with no selected cue stack"],
        ] as const) {
          await page.keyboard.press("a");
          await isOn("Add a cue", true);
          await stackButtonOf(page, 2).click();
          await end();
          await press(2, true);
          await outputIs(HELD_RED, `from Execute, after the end of Add a cue ${how}`);
          await press(2, false);
          await outputIs(REST, `after Off in Execute ${how}`);
          await showSong();
          await isOn("Add a cue", false);
          await expect(cues, `no cue after the end of Add a cue ${how}`).toHaveCount(0);
        }
        await addBoth();
        await jumpGives(8, REST, "after the end of the Drop, where both cues end");
        await jumpGives(5, { ...DROP_CUE_1, ...RED }, "at the bar where both cues start");
        await pressUndo(page);
        await outputIs(REST, "after 1 Undo");
        await expect(cues, "1 Undo takes both cues back").toHaveCount(0);
        await addBoth();

        // Keys ] and [ move the cue by 1 bar.
        await jumpGives(3, REST, "at the start of the Drop, before both cues");
        await select(cueOf(2), "0:05.00");
        for (const [key, time] of [["]", "0:07.00"], ["[", "0:05.00"], ["[", "0:03.00"]]) {
          await page.keyboard.press(key);
          await says(`Time ${time}`);
        }
        await outputIs(HELD_RED, "after Cue stack 2 moves to 0:03");
        await jumpGives(5, DROP_CUE_1, "where only Cue stack 1 plays now");

        // The end of the cue goes from 0:07 to 0:09: 3 s after its start, Cue stack 1 is in the Fade in of its Cue 2.
        await jumpGives(8, REST, "after the end of both cues");
        await drag(cueOf(1), "end", (await boxOf(cueOf(1))).width);
        await outputIs(DROP_MIDDLE, "after the drag of the end by 1 bar");
        // The start goes from 0:05 to 0:07 and back, and the end stays: Cue stack 1 starts at the start of its cue.
        const oneBar = (await boxOf(cueOf(1))).width / 2;
        await drag(cueOf(1), "start", oneBar);
        await outputIs(DROP_CUE_1, "after the drag of the start by 1 bar, 1 s after it");
        await says("Time 0:07.00");
        await drag(cueOf(1), "start", -oneBar);
        await outputIs(DROP_MIDDLE, "after the drag of the start back");
        await says("Time 0:05.00");

        await jumpGives(11, REST, "in the second Drop, which has no cue");
        await select(cueOf(1), "0:05.00");
        await pressTwice("d", DROP_CUE_1, "in the copy, 2 s after the start of the second Drop");
        await expect(cueOf(1), "the second Drop has 1 copy").toHaveCount(2);
        await isSelected(cueOf(1).last(), "the copy");
        await select(cueOf(1).last(), "0:11.00");
        await page.keyboard.press("Control+d");
        await expect(timeline.getByRole("alert")).toHaveText("The song has no later phase with this label.");
        await expect(cues).toHaveCount(3);

        // A cue belongs to its phase and not to the label: the first Drop gets the label Buildup, and each cue stays at its time.
        const phaseOf = (label: string) => blockOf(rowOf(page, "Phases"), label);
        await phaseOf("Drop").first().click();
        await tool(LABELS[1]).click();
        await expect(phaseOf("Drop"), "the first Drop is a Buildup now").toHaveCount(1);
        await jumpGives(5, DROP_CUE_1, "in the cue of the phase with another label");
        await jumpGives(11, DROP_CUE_1, "in the copy, whose Drop is now the first one");
        await pressUndo(page);
        await expect(phaseOf("Drop")).toHaveCount(2);

        // The cue has the light of the programmer, and the programmer is empty after it: where the cue does not play, its light is gone.
        await jumpGives(1, REST, "before the programmer");
        await moverToFull(page, engine);
        await showSong();
        await zoomIn();
        await pressTime(2900);
        await outputIs(moverAt(255), "from the programmer");
        await expect(tool("Record as cue")).toBeVisible();
        // The picture of the window is late: another hand moved the Playhead. The cue goes to the bar at the Playhead of the engine.
        pictures.hold();
        expect(await request(engine, { JumpSong: { at: 1700 } })).toBe("Accepted");
        await page.keyboard.press("Shift+R");
        await afterRequests(() => litAt(engine), "after Record as cue, while the picture is late").toEqual(moverAt(255));
        await pictures.free();
        await expect(cues).toHaveCount(4);
        await isSelected(blockOf(row, "Cue 1"), "the recorded cue");
        await isOn("Record live", false);
        await outputIs(moverAt(255), "after Record as cue");
        await jumpGives(4, HELD_RED, "after the end of the Intro, where the new cue ends");
        await jumpGives(1, moverAt(255), "at the bar where the new cue starts");
        await select(blockOf(row, "Cue 1"), "0:01.00");
        // The 3 buttons of the selected cue show in full with no scroll, and Delete cue does what the key Backspace does.
        const size = page.viewportSize()!;
        for (const window of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
          await page.setViewportSize(window);
          await fitted(page);
          for (const name of ["Pin", "Copy to the next phase", "Delete cue"]) await expect.soft(tool(name), `${name} shows in full at ${window.width} x ${window.height}`).toBeInViewport({ ratio: 1 });
        }
        await page.setViewportSize(size);
        await tool("Delete cue").click();
        await outputIs(REST, "after Delete cue");
        await expect(cues).toHaveCount(3);
        // Undo gives the cue back. The operator selected another thing before, so the phase stays selected.
        await phaseOf("Breakdown").click();
        await isSelected(phaseOf("Breakdown"), "the pressed phase");
        await pressUndo(page);
        await outputIs(moverAt(255), "after Undo of Delete cue");
        await expect(cues).toHaveCount(4);
        await isSelected(phaseOf("Breakdown"), "the phase, and not the cue that came back,");
        // Each cue has its number in the list, and a delete changes the numbers of the later cues.
        await jumpGives(3, HELD_RED, "in Cue stack 2, before Delete cue");
        await select(cueOf(1).first(), "0:05.00");
        await pressTwice("Backspace", HELD_RED, "in Cue stack 2, which is not selected");
        await expect(cues, "only the selected cue is gone").toHaveCount(3);
        await pressUndo(page);
        await expect(cues).toHaveCount(4);

        // The start of the first Drop goes from 0:03 to 0:05. Cue stack 1 is 2 s after the start of the Drop and goes with it, and the pinned cue stays.
        await jumpGives(5, DROP_CUE_1, "before the drag of the border");
        await select(cueOf(2), "0:03.00");
        await isOn("Pin", false);
        await page.keyboard.press("k");
        await isOn("Pin", true);
        const bar = (await boxOf(blockOf(rowOf(page, "Phases"), "Drop").first())).width / 2;
        await drag(rowOf(page, "Phases").getByRole("separator", { name: /^Border at the start of Drop 1\b/ }), "middle", bar);
        await outputIs(REST, "after the drag of the border by 1 bar");
        await jumpGives(7, DROP_CUE_1, "at the new place of Cue stack 1");
        await jumpGives(3, HELD_RED, "in the pinned cue, which keeps its time");

        // Shift gives the exact place. The next drag, with no Shift, goes to the bar again. A pinned cue moves with the hand.
        await jumpGives(5, REST, "after the end of the pinned cue");
        await page.keyboard.down("Shift");
        await drag(cueOf(2), "middle", 0.35 * bar);
        await page.keyboard.up("Shift");
        await outputIs(HELD_RED, "after a drag with Shift by a third of a bar");
        await says(/^Time 0:03\.[67]\d$/);
        await jumpGives(3, REST, "before the exact place of the cue");
        await drag(cueOf(2), "middle", -0.3 * bar);
        await outputIs(HELD_RED, "after a drag with no Shift");
        await says("Time 0:03.00");

        const saved = testInfo.outputPath("hand-saved.bossylights");
        await saveShowAs(page, saved, TAG_TITLES[0]);
        await openAgain(await openShow(saved), [
          [1000, moverAt(255), "in the recorded cue"],
          [3000, HELD_RED, "in the pinned cue"],
          [5000, REST, "after the pinned cue"],
          [7000, DROP_CUE_1, "in the cue that moved with its phase"],
          [11_000, DROP_CUE_1, "in the copy"],
        ]);
      });
    });

    // WHY-SOURCES with ALL-FADERS: the Strobe has red at 1/81, warm white at 1/84 and cold white at 1/85. The take gives it the palette Warm at 2 s, and the fader Warm white at 100% at 5 s.
    test.describe("with the warm white of a fixture in a take", () => {
      const WARM_WHITE = 9;
      const target = { Fixture: { fixture: 5 } };
      const parts = {
        phases: [],
        colour_palettes: [{ name: "Warm", colour: { red: 65535, green: 0, blue: 0 }, parts: { [WARM_WHITE]: 50 } }],
        takes: [{
          take: 1,
          name: "Take 1",
          things: [{ Palette: { kind: "Colour", name: "Warm", target } }, { Programmer: { target, property: { Control: WARM_WHITE } } }],
          actions: [{ at: 2000, thing: 0, did: { Apply: {} } }, { at: 5000, thing: 1, did: { Values: [[0, { Control: { control: WARM_WHITE, setting: { Amount: 65535 } } }]] } }],
        }],
        song_shows: [{ song: PURPLE_HASH, cues: [], takes: [1], plays: 1 }],
      };
      test.use({ show: async ({}, use, testInfo) => use(phaseShow(testInfo.outputPath("warm-white.bossylights"), [], parts)) });

      test("Why has the take as the source of each white LED of a fixture, from the palette of the take and from the fader Warm white in the take", { tag: ["@WHY-SOURCES"] }, async ({ engine, page, clock, network, songData }, testInfo) => {
        const { purple, openHeld, jumpGives, showSong } = await takeDesk({ engine, page, clock, network, songData }, testInfo);
        await openHeld(purple);
        const whyHas = async (channel: string, name: string, on: number) => {
          await pressChannel(page, channel);
          await expectSources(page, clock, name, [partLine(TAG_TITLES[0], "Take", REASON.only.wins, on), HOME_BELOW]);
        };
        await jumpGives(4, { ...REST, "1/81": 255, "1/84": 128 }, "in the take, with the palette Warm");
        await whyHas("1/85", "Cold white", 2000);
        await whyHas("1/84", "Warm white", 2000);
        await showSong();
        await jumpGives(6, { ...REST, "1/81": 255, "1/84": 255 }, "in the take, with the fader Warm white");
        await whyHas("1/85", "Cold white", 4000);
        await whyHas("1/84", "Warm white", 4000);
      });
    });

    // The operator selects an action with a press on its mark or on its line of the list Actions, and Shift with a press selects the actions up to it: of 1 thing in its row, and of each thing in the list.
    // The facts show the selected action. A drag moves the selection, and a drag of the end of a held press changes its length. The end of the drag is 1 edit, and 1 step of Undo. A press changes nothing.
    // Key S is Snap: the first selected action goes to its nearest beat, and the others go the same way. Backspace is Delete action. A selected line shows its points: a drag moves a point, 2 fast presses on
    // the line make a new one, and Backspace deletes the selected one. The choice Take has No take and each take of the song. A cue stack that is not in the show gets another one, as a phase gets its cue stacks:
    // the button Give another cue stack, and then a press on a cue stack in Execute.
    test.describe("with takes in the show file", () => {
      const stackThing = (look: number) => ({ Stack: { look, name: `Cue stack ${look}` } });
      const TAKES = [
        {
          take: 1,
          name: "Take 1",
          things: [stackThing(1), stackThing(2), stackThing(6), { Stack: { name: "Cue stack 9" } }],
          actions: [
            { at: 1000, thing: 1, did: { Held: { length: 500 } } },
            { at: 2000, thing: 0, did: { On: {} } },
            { at: 4800, thing: 1, did: { Held: { length: 400 } } },
            { at: 5700, thing: 0, did: { Off: {} } },
            { at: 8000, thing: 2, did: { Line: [[0, 102], [2000, 204], [4000, 102], [4500, 0]] } },
            { at: 13_000, thing: 3, did: { On: {} } },
            { at: 15_000, thing: 3, did: { Off: {} } },
          ],
        },
        { take: 2, name: "Take 2", things: [stackThing(2)], actions: ([[2000, "On"], [4000, "Off"], [5300, "On"], [5500, "Off"]] as const).map(([at, did]) => ({ at, thing: 0, did: { [did]: {} } })) },
        // Cue stack 3 has the order One time, and ends 1 s after its On. Cue stack 5 waits for the bar at 7 s. The colour of the group lets the palette on the Mover go.
        {
          take: 3,
          name: "Take 3",
          things: [stackThing(3), stackThing(5), { Palette: { kind: "Colour", name: "Red", target: { Fixture: { fixture: 1 } } } }, { Programmer: { target: { Group: { group: "Heads" } }, property: "Colour" } }],
          actions: [
            { at: 2000, thing: 0, did: { On: {} } },
            { at: 5200, thing: 1, did: { On: {} } },
            { at: 8500, thing: 1, did: { Off: {} } },
            { at: 10_000, thing: 2, did: { Apply: {} } },
            { at: 12_000, thing: 3, did: "Release" },
          ],
        },
      ];
      const EDIT_PARTS = {
        phases: [],
        groups: HEADS,
        looks: [...PHASE_LOOKS, named(6, moverCue({ intensity: 100 }, { hold: 1 }))],
        chase_orders: [{ look: 3, order: "OneTime" }],
        colour_palettes: [{ name: "Red", colour: { red: 65535, green: 0, blue: 0 } }],
        execute: [buttonAt(1, 1), buttonAt(2, 2), buttonAt(4, 3), buttonAt(5, 4, { start: "Bar" })],
        takes: TAKES,
        song_shows: [{ song: PURPLE_HASH, cues: [], takes: [1, 2, 3], plays: 1 }],
      };

      test.use({ show: async ({}, use, testInfo) => use(phaseShow(testInfo.outputPath("edits.bossylights"), [], EDIT_PARTS)) });

      test("@TIMELINE @SONG-SHOW-CUES @UNDO @SMALL-REST @COMPARE-TEXT The operator edits a take on the Timeline: a drag moves On of Cue stack 1 from 2 s to 4 s, and the light changes at 2.5 s and at 4.5 s. The length of a held press, Snap, the points of a line, Delete action, the choice of the take and another cue stack for one that is not in the show change the light too. Compare draws another take behind the rows, but not behind the words of an action, and changes no DMX value. Each edit is 1 step of Undo, a press moves no Playhead, and the show file has the edited take", async ({ engine, page, clock, frames, network, songData }, testInfo) => {
        test.slow();
        const { device, purple, analyse, outputIs, openHeld, timeline, jumpsGive, pressTime, lightIs, columnsOf, coloursOf, barsOf, actions, actionsAre, zoomIn } = await takeDesk({ engine, page, clock, network, songData }, testInfo);
        const drop = blockOf(rowOf(page, "Phases"), "Drop").first();
        const HELD_RED: Lit = { ...REST, ...RED };
        const says = async (...facts: (string | RegExp)[]) => {
          for (const text of facts) await expect(timeline.getByText(text, { exact: true }), `the Timeline shows ${text}`).toBeVisible();
        };

        /** The place of the song time `ms` on the row of `thing`, on its middle line or at the height of `level` of 255. */
        const placeOf = async (thing: Thing, ms: number, level = 127.5) => {
          const MARGIN = 3;
          await rowOf(page, thing).scrollIntoViewIfNeeded();
          const { y, height } = await boxOf(rowOf(page, thing));
          return [(await scaleOf(drop, 4000))(ms), y + MARGIN + (1 - level / 255) * (height - 2 * MARGIN)] as const;
        };
        /** A mark starts at the time of its action: the operator presses 2 px after it. */
        const MARK = 2;
        /** The operator presses the action of `thing` at `ms`. The facts then show `facts`, and the Playhead and the buttons that are there with each selection stay. */
        const select = async (thing: Thing, ms: number, ...facts: (string | RegExp)[]) => {
          const before = await playheadAt(engine);
          const places = () => placesOf(timeline, [...NEW_CUES, ...VIEW_TOOLS]);
          const buttons = await places();
          const [x, y] = await placeOf(thing, ms);
          await page.mouse.click(x + MARK, y);
          await says(...facts);
          expect(await playheadAt(engine), "a press on an action moves no Playhead").toBe(before);
          expect(await places(), "a press on an action moves no other button").toEqual(buttons);
        };
        /** A drag on the row of `thing` from one place, a time and a level, to another one. The hand is `aside` px after the time. The Playhead stays. */
        const drag = async (thing: Thing, from: [ms: number, level?: number], to: [ms: number, level?: number], aside = MARK) => {
          const before = await playheadAt(engine);
          const [x, y] = await placeOf(thing, ...from);
          const [toX, toY] = await placeOf(thing, ...to);
          await page.mouse.move(x + aside, y);
          await page.mouse.down();
          await page.mouse.move(toX + aside, toY, { steps: 4 });
          await page.mouse.up();
          expect(await playheadAt(engine), "a drag of an action moves no Playhead").toBe(before);
        };
        /** The light at some places before and after the edit `does`, and again after 1 Undo. The Playhead is at the first place while the operator edits. */
        const edits = async (what: string, does: () => Promise<unknown>, places: [at: number, before: Lit, after: Lit, where: string, by?: number][]) => {
          const [before, after] = ([1, 2] as const).map((of): Lights => places.map((place) => [place[0], place[of], place[3], place[4]]));
          await jumpsGive([...before].reverse(), `the take before ${what}`);
          await does();
          await lightIs(after[0], `after ${what}`);
          await jumpsGive([...after].reverse(), `the take after ${what}`);
          await pressUndo(page);
          await lightIs(before[0], `after Undo of ${what}`);
          await jumpsGive(before.slice(1), `the take after Undo of ${what}`);
        };
        /** The light in Cue 2 of Cue stack 1, which goes to its position in its Fade in. */
        const lightInFade = async (ms: number) => {
          await pressTime(ms);
          await afterEngine(() => litAt(engine), { message: `Cue stack 1 is in its Cue 2 at ${ms} ms` }).toMatchObject({ "1/6": 255 });
          const lit = await litAt(engine);
          expect(lit, "Cue 2 has another position").not.toEqual(DROP_CUE_1);
          return lit;
        };

        await openHeld(purple);
        await zoomIn();
        const AS_BEFORE = [
          /^0:01\.00.*Cue stack 2\s*Held 0\.50 s$/,
          /^0:02\.00.*Cue stack 1\s*On$/,
          /^0:04\.80.*Cue stack 2\s*Held 0\.40 s$/,
          /^0:05\.70.*Cue stack 1\s*Off$/,
          /^0:08\.00.*Cue stack 6\s*40% to 0% by 80%, 4\.5 s$/,
          /^0:13\.00.*Cue stack 9\s*On$/,
          /^0:15\.00.*Cue stack 9\s*Off$/,
        ];
        await actionsAre("Cue stack 1", AS_BEFORE);

        // At 4.5 s Cue stack 1 is in its Cue 2. After the drag of On from 2 s to 4 s it is in its Cue 1 there, and at 2.5 s it is off.
        const at4500 = await lightInFade(4500);
        await edits(
          "a drag of On from 2 s to 4 s",
          async () => {
            await select("Cue stack 1", 2000, "Action On", "Time 0:02.00", "Bar . Beat 1.3");
            await drag("Cue stack 1", [2000], [4000]);
            await actionsAre("Cue stack 1", [/^0:0(3\.9|4\.0)\d.*On$/, /^0:05\.70.*Off$/], "Cue stack 1");
          },
          [[2500, DROP_CUE_1, REST, "after 2 s and before 4 s"], [4500, at4500, DROP_CUE_1, "after 4 s"]],
        );

        await edits(
          "a drag of the end of a held press from 1.5 s to 1.9 s",
          async () => {
            await select("Cue stack 2", 1250, "Action Held 0.50 s", "Time 0:01.00");
            await drag("Cue stack 2", [1500], [1900], -1);
            await actionsAre("Cue stack 2", [/^0:01\.00.*Held 0\.(8[7-9]|9[0-3]) s$/, /^0:04\.80.*Held 0\.40 s$/], "Cue stack 2");
          },
          [[1700, REST, HELD_RED, "after 1.5 s"], [1200, HELD_RED, HELD_RED, "after 1 s"]],
        );

        // Off goes from 5.7 s to its nearest beat, which is at 5.5 s.
        const at5600 = await lightInFade(5600);
        await edits(
          "Snap",
          async () => {
            await select("Cue stack 1", 5700, "Action Off", "Time 0:05.70", "Bar . Beat 3.2");
            await expect(timeline.getByRole("button", { name: /^Snap\b/ })).toContainText("Key S");
            await page.keyboard.press("s");
            await says("Time 0:05.50");
          },
          [[5600, at5600, REST, "after 5.5 s"], [2500, DROP_CUE_1, DROP_CUE_1, "after On"]],
        );

        // Backspace deletes the selected action, and no phase. Shift with a press in the same row selects the actions of this row only: the held press between them stays.
        const phaseBlocks = rowOf(page, "Phases").getByRole("button");
        const phaseCount = await phaseBlocks.count();
        const IN_SECOND_HELD = { ...DROP_MIDDLE, ...RED };
        await edits(
          "Delete action on a held press",
          async () => {
            await select("Cue stack 2", 1250, "Action Held 0.50 s");
            await page.keyboard.press("Backspace");
            await actionsAre("Cue stack 2", AS_BEFORE.slice(1));
          },
          [[1200, HELD_RED, REST, "after 1 s"], [5000, IN_SECOND_HELD, IN_SECOND_HELD, "in the second held press", 0]],
        );
        await expect(phaseBlocks, "Backspace deletes no phase").toHaveCount(phaseCount);
        await edits(
          "Delete action on the 2 actions of a row",
          async () => {
            await select("Cue stack 1", 2000, "Action On");
            await page.keyboard.down("Shift");
            await select("Cue stack 1", 5700, "2 actions");
            await page.keyboard.up("Shift");
            await timeline.getByRole("button", { name: /^Delete action\b/ }).click();
            await actionsAre("Cue stack 2", [AS_BEFORE[0], AS_BEFORE[2], ...AS_BEFORE.slice(4)]);
          },
          [[2500, DROP_CUE_1, REST, "after 2 s"], [5000, IN_SECOND_HELD, HELD_RED, "in the second held press", 0]],
        );

        // The line has the levels 102 at 8 s and 204 at 10 s. 2 fast presses make a point at 9 s, which changes no light. A drag moves it to 8.5 s and up to 100%, and Backspace deletes it.
        const line = (level: number, by: number): Lights[number] => [9000, moverAt(level), "on the line of Cue stack 6", by];
        await jumpsGive([line(153, 0)], "the take before the edits of the line");
        await select("Cue stack 6", 8500, "Action 40% to 0% by 80%, 4.5 s", /^Points 4\b/);
        const [x, y] = await placeOf("Cue stack 6", 9000, 153);
        await page.mouse.dblclick(x, y);
        await says(/^Point 0:0(8\.9|9\.0)\d, (59|60|61)%/);
        await lightIs(line(153, 2), "after a new point");
        await drag("Cue stack 6", [9000, 153], [8500, 290], 0);
        await lightIs(line(238, FRAME), "after a drag of the point");
        await page.keyboard.press("Backspace");
        await says(/^Points 4\b/);
        await lightIs(line(153, 0), "after Backspace on the point");
        await pressUndo(page);
        await lightIs(line(238, FRAME), "after Undo of Backspace");
        await jumpsGive([[10_000, moverAt(204), "at the next point", 0], [12_000, moverAt(102), "at the point after it", 0], line(238, FRAME)], "the take with the new point");
        await pressUndo(page);
        await lightIs(line(153, 2), "after Undo of the drag of the point");
        await pressUndo(page);
        await lightIs(line(153, 0), "after Undo of the new point");
        await actionsAre("Cue stack 6", AS_BEFORE);

        // In the list Actions, Shift with a press selects the actions of each thing up to it. A drag of one of them moves all of them.
        const moveFour = async () => {
          await page.keyboard.press("l");
          await actions.getByRole("listitem").nth(0).click();
          await says("Action Held 0.50 s");
          await actions.getByRole("listitem").nth(3).click({ modifiers: ["Shift"] });
          await says("4 actions", "Time 0:01.00");
          await page.keyboard.press("l");
          await drag("Cue stack 1", [2000], [3000]);
          await says("4 actions", /^Time 0:0(1\.9|2\.0)\d$/);
        };
        await edits("a drag of 4 actions from 2 s to 3 s", moveFour, [
          [1200, HELD_RED, REST, "after 1 s"],
          [2200, DROP_CUE_1, HELD_RED, "after 2 s"],
          [3500, DROP_CUE_1, DROP_CUE_1, "after 3 s"],
          [10_000, moverAt(204), moverAt(204), "on the line, which is not selected", 0],
        ]);

        // The song plays the take that the operator selects, or none.
        const take = (name: string) => timeline.getByRole("radiogroup", { name: "Take", exact: true }).getByRole("radio", { name, exact: true });
        const takePlays = async (name: string, lit: Lit, rows: number[]) => {
          await expect(take(name)).toHaveAttribute("aria-checked", "true");
          await outputIs(lit, `with the choice ${name}`);
          for (const look of [1, 2, 6]) await expect(rowOf(page, `Cue stack ${look}`), `the row of Cue stack ${look} with ${name}`).toHaveCount(rows.includes(look) ? 1 : 0);
        };
        await pressTime(2500);
        await takePlays("Take 1", DROP_CUE_1, [1, 2, 6]);
        await take("Take 2").click();
        await takePlays("Take 2", HELD_RED, [2]);
        await take("No take").click();
        await takePlays("No take", REST, []);
        await pressUndo(page);
        await takePlays("Take 2", HELD_RED, [2]);
        await pressUndo(page);
        await takePlays("Take 1", DROP_CUE_1, [1, 2, 6]);

        // Compare draws another take behind the rows. Take 2 has Cue stack 2 on from 2 s to 4 s, where Take 1 has nothing, and from 5.3 s to 5.5 s, where Take 1 has the words of Held. The light stays.
        const compare = timeline.getByRole("radiogroup", { name: "Compare", exact: true });
        const compared = (name: string) => compare.getByRole("radio", { name, exact: true });
        const compareWith = async (name: string) => {
          await compared(name).click();
          await expect(compared(name)).toHaveAttribute("aria-checked", "true");
        };
        const picturesOf = async () => ({ stack1: await columnsOf("Cue stack 1", [1250, 3000, 6000]), stack2: await columnsOf("Cue stack 2", [1250, 5000, 6000]), trace: (await columnsOf("Cue stack 2", [3000]))[0] });
        await expect(compared("No take")).toHaveAttribute("aria-checked", "true");
        await expect(compare.getByRole("radio"), "Compare has each take that the song does not play").toHaveText(["No take", "Take 2", "Take 3"]);
        const alone = await picturesOf();
        /** The pixels of the row of Cue stack 2 at each 10 ms from its second Held to 1.4 s after it: a column for each place. */
        const heldColumns = async () => columnsOf("Cue stack 2", Array.from({ length: 1400 / 10 }, (_, at) => 4800 + 10 * at));
        const words = await heldColumns();
        const beforeCompare = await clock.now();
        await compareWith("Take 2");
        const both = await picturesOf();
        expect(both.trace.some((colour, y) => !sameColour(colour, alone.trace[y])), "the row of Cue stack 2 shows the trace of Take 2 at 3 s").toBe(true);
        const [bar] = await coloursOf("Cue stack 2", [5000]);
        expect(both.trace.some((colour) => sameColour(colour, bar)), "the trace does not have the colour of a bar").toBe(false);
        expect({ ...both, trace: alone.trace }, "each other place of the rows stays").toEqual(alone);
        const wordsWithTrace = await heldColumns();
        expect(wordsWithTrace, "the row of Cue stack 2 shows the trace of Take 2 from 5.3 s to 5.5 s").not.toEqual(words);
        /** The first and the last place of `all` that has the light colour of the words. */
        const lightIn = (all: Rgb[][]) => {
          const has = all.map((colours) => colours.some((colour) => Math.min(...colour) > 180));
          return [has.indexOf(true), has.lastIndexOf(true)] as const;
        };
        const [left, right] = lightIn(words);
        const [top, bottom] = lightIn(words[0].map((_, y) => words.map((column) => column[y])));
        expect(left >= 0 && left < 50 && right > 70, `the words go from ${4800 + 10 * left} ms to ${4800 + 10 * right} ms, and the trace goes through them`).toBe(true);
        const inWords = (all: Rgb[][]) => all.slice(left, right + 1).map((column) => column.slice(top, bottom + 1));
        expect(inWords(wordsWithTrace), "the words of the action have the same pixels with the trace").toEqual(inWords(words));
        // Take 3 has things that Take 1 does not have: each gets a row.
        await expect(rowOf(page, "Cue stack 3")).toHaveCount(0);
        await compareWith("Take 3");
        for (const thing of ["Cue stack 3", "Cue stack 5", "Red of Mover"] as const) await expect(rowOf(page, thing)).toHaveCount(1);
        await compareWith("No take");
        for (const thing of ["Cue stack 3", "Cue stack 5", "Red of Mover"] as const) await expect(rowOf(page, thing)).toHaveCount(0);
        expect(await picturesOf(), "with no comparison the rows are as before").toEqual(alone);
        expect(changesAfter(frames(), device.name, beforeCompare).map(({ lit }) => lit), "Compare changes no DMX value").toEqual([DROP_CUE_1]);
        // Cue stack 5 of Take 3 waits for its bar. A new analysis with 2 times the bars gives it an earlier bar, and the trace goes there with no press.
        await compareWith("Take 3");
        await expect(rowOf(page, "Cue stack 5")).toHaveCount(1);
        const traces = async () => {
          const [ground, ...columns] = await columnsOf("Cue stack 5", [1400, 6400, 7400]);
          return columns.map((column) => column.some((colour, y) => !sameColour(colour, ground[y])));
        };
        expect(await traces(), "the trace of Cue stack 5 starts at the bar at 7 s").toEqual([false, true]);
        const beat = await barBeatOf(page).innerText();
        analyse(purple, PHASES, 0.25);
        await expect(barBeatOf(page)).not.toHaveText(beat);
        expect(await traces(), "the trace of Cue stack 5 starts at the new bar at 6 s").toEqual([true, true]);
        analyse(purple, PHASES);
        await expect(barBeatOf(page)).toHaveText(beat);
        expect(await traces(), "the trace is back at the bar at 7 s").toEqual([false, true]);
        // The other take in Take changes the light, and the rows of it have no trace of itself.
        await compareWith("Take 2");
        await take("Take 2").click();
        await takePlays("Take 2", HELD_RED, [2]);
        await expect(compare.getByRole("radio")).toHaveText(["No take", "Take 1", "Take 3"]);
        await expect(compared("No take")).toHaveAttribute("aria-checked", "true");
        await pressUndo(page);
        await takePlays("Take 1", DROP_CUE_1, [1, 2, 6]);

        // A row has a bar only while the take has the thing on, as the light has it.
        await pressTime(2800);
        await take("Take 3").click();
        await takePlays("Take 3", moverAt(51), []);
        await jumpsGive([[3500, REST, "after the pass of Cue stack 3"], [6000, REST, "while Cue stack 5 waits for its bar"], [7500, moverAt(255), "in Cue stack 5"], [9000, REST, "after its Off"]], "Take 3");
        expect(await barsOf("Cue stack 3", [2500, 3500, 6000]), "the row of a cue stack with the order One time").toEqual([true, false, false]);
        expect(await barsOf("Cue stack 5", [6000, 7500, 9000]), "the row of a cue stack that waits for a bar").toEqual([false, true, false]);
        expect(await barsOf("Red of Mover", [9000, 11_000, 13_000]), "the row of a palette whose lights another row lets go").toEqual([false, true, false]);
        await pressTime(2500);
        await pressUndo(page);
        await takePlays("Take 1", DROP_CUE_1, [1, 2, 6]);

        // Cue stack 9 is not in the show. Its actions get Cue stack 4, and the press in Execute starts nothing there: at 16 s it is off.
        const gone = timeline.getByText("Not in the show", { exact: true });
        await expect(gone).toHaveCount(1);
        await edits(
          "Give another cue stack",
          async () => {
            await select("Cue stack 9", 13_000, "Action On", "Time 0:13.00");
            await timeline.getByRole("button", { name: /^Give another cue stack\b/ }).click();
            await says(/Press a cue stack in Execute\.$/);
            await stackButtonOf(page, 4).click();
            await expect(rowOf(page, "Cue stack 4")).toBeVisible();
            await expect(rowOf(page, "Cue stack 9")).toHaveCount(0);
            await expect(gone).toHaveCount(0);
          },
          [[14_000, REST, moverAt(51), "after On of the cue stack", 0], [16_000, REST, REST, "after its Off", 0]],
        );
        await expect(rowOf(page, "Cue stack 9")).toBeVisible();
        await expect(gone).toHaveCount(1);

        // The show file has the edited take. Each of the 4 actions goes by the same time, and nothing else changes.
        await moveFour();
        const saved = testInfo.outputPath("edits-saved.bossylights");
        await saveShowAs(page, saved, TAG_TITLES[0]);
        const file = JSON.parse(readFileSync(saved, "utf8")) as { takes: { actions: { at: number }[] }[]; song_shows: object[] };
        const by = file.takes[0].actions[0].at - TAKES[0].actions[0].at;
        near(by, 1000, 40, "the way of the 4 actions in ms");
        expect(file.takes, "the takes of the show file").toEqual([{ ...TAKES[0], actions: TAKES[0].actions.map((action, at) => (at < 4 ? { ...action, at: action.at + by } : action)) }, ...TAKES.slice(1)]);
        expect(file.song_shows).toEqual([expect.objectContaining({ song: PURPLE_HASH, takes: [1, 2, 3], plays: 1 })]);
      });
    });
  });

  test("@VDJ-DECKS Each deck line says what the desk found for the song file of the deck, from the recording eject. Bar . Beat of the open song takes the grid of the deck, an ejected deck keeps its title, the show file keeps the grid, and the DMX values stay the same", async ({ engine, page, clock, frames, network, songData }, testInfo) => {
    test.slow();
    const analysisFolder = join(songData!, "QLC+", "edm-analysis");
    const folder = testInfo.outputPath("songs");
    const decks = testInfo.outputPath("decks");
    mkdirSync(folder, { recursive: true });
    mkdirSync(decks, { recursive: true });
    for (const name of [PURPLE_HAT, COLA]) copyFileSync(join(MUSIC, name), join(folder, name));
    // Deck 1 has a copy of Purple Hat with other tags. Deck 2 has a path with no file.
    copyWithOtherTags(PURPLE_HAT, decks, "one.mp3");
    copyFileSync(join(MUSIC, DEEP_CONTROL), join(decks, "deep-control.mp3"));
    const two = join(decks, "two.mp3");

    const device = await network.plug("Strip");
    expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
    await openSongs(page, engine);
    await addFolder(engine, folder);
    await expect(songsOf(page)).toHaveCount(2);
    const songs = (await query(engine)).songs as unknown as { title: string; hash: string; length: number }[];
    const purple = songs.findIndex((song) => song.hash === PURPLE_HASH);
    const id = "0000000000000001";
    writeNew(join(analysisFolder, "final", `${id}.json`), analysisOf(songs[purple].length / 1000));
    writeNew(join(analysisFolder, "index.json"), JSON.stringify({ [id]: { path: join(folder, PURPLE_HAT), title: songs[purple].title, duration: songs[purple].length / 1000 } }));
    await afterPicture(engine, (picture) => phaseCountIn(picture, purple)).toBe(3);
    await songsOf(page).nth(purple).click();
    await expect(openSongOf(page).getByRole("button", { name: "Play", exact: true })).toBeVisible();

    // The grid of the analysis gives Bar . Beat at the time of Cue 2.
    await pressTransport(page, "Play");
    await pressTransport(page, "Pause");
    await jumpTo(page, CUE_2.time);
    await expect(barBeatOf(page)).toHaveText("2.1");
    await afterEngine(() => litAt(engine), { message: "Cue 2 at bar 2" }).toEqual(CUE_2.lit);
    const held = await clock.now();

    const { lines, sendTo } = await playRecording(engine, clock, withPaths(readBytes(recordingOf("eject")), { 1: join(decks, "one.mp3"), 2: two }));
    const atFirst = await transportPlaces(page);
    /** The operator reaches Play, Pause, PERFORM and Jump with no scroll, and the lines of the decks do not move them. */
    const controlsStay = async (where: string) => {
      for (const control of transportOf(page)) await expect(control, `the operator reaches the controls of the open song ${where}`).toBeInViewport({ ratio: 0.5 });
      expect(await transportPlaces(page), `the controls of the open song stay at their place ${where}`).toEqual(atFirst);
    };
    await controlsStay("before VirtualDJ connects");
    /**
     * Deck 1 says `says`, Bar . Beat reads the grid of the deck at the same Playhead, and the output keeps Cue 2.
     * Bar 1 is the bar of the deck that is nearest to bar 1 of the analysis at 1 s: 0.008 s + 1 bar of 1.875 s = 1.883 s. So 3 s is 0.6 of bar 1.
     */
    const deckOne = async (says: string, where: string) => {
      await deckSays(page, 1, says, where);
      await controlsStay(where);
      await expect(barBeatOf(page), `Bar . Beat ${where}`).toHaveText("1.3");
      await afterEngine(() => litAt(engine), { message: `the DMX values stay ${where}` }).toEqual(CUE_2.lit);
    };
    const titleOfOne = songListOf(page).getByRole("group", { name: "Deck 1", exact: true }).getByText("Settle in the Sun (Original Mix)", { exact: true });

    await sendTo(1);
    await deckOne("Open song", "at line 1");
    await deckSays(page, 2, "The desk cannot read the song file", "at line 1");

    // The eject keeps the title of the song.
    await sendTo(245);
    await deckOne("No song", "after the eject");
    await expect(titleOfOne).toBeVisible();

    await sendTo(248);
    await deckOne("Open song", "after the same song loads again");
    // The last eject sends no path.
    await sendTo(lines.length);
    await deckOne("No song", "after the eject that sends no path");
    await expect(titleOfOne).toBeVisible();

    // Reports that the recording does not have. A file that is no MP3 file is not read, so also one that is not there is not in the Song list.
    const report = deckReports(engine, clock);
    for (const [path, says] of [
      [join(folder, COLA), "In the Song list"],
      [join(decks, "deep-control.mp3"), "Not in the Song list"],
      [join(decks, "gone.mp3"), "The desk cannot read the song file"],
      [join(decks, "video.mp4"), "Not in the Song list"],
    ]) {
      await report({ "deck 1 get_filepath": path, "deck 1 loaded": "on" });
      await deckSays(page, 1, says, `with ${path}`);
    }

    // The file of deck 2 comes later, with no new report of VirtualDJ. It gets its name when it is complete.
    copyFileSync(join(MUSIC, COLA), `${two}.part`);
    renameSync(`${two}.part`, two);
    await deckSays(page, 2, "In the Song list", "with the file that came");

    // The show file keeps the VirtualDJ grid of Purple Hat: `get_firstbeat` is bar 1, and the period comes from `get_bpm`, which has the pitch in it.
    const saved = testInfo.outputPath("deck-grid.bossylights");
    await saveShowAs(page, saved, "virtualdj");
    const gridOf = (song: number) => (JSON.parse(readFileSync(saved, "utf8")) as { songs: { grids?: { virtualdj?: Grid | null } }[] }).songs[song].grids?.virtualdj;
    const kept = gridOf(purple);
    expect(kept?.bar_1_ms, "bar 1 of the grid of the deck").toBeCloseTo(8.277, 2);
    expect(kept?.period_ms, "the beat period of the grid of the deck").toBeCloseTo((60000 * 0.98435921) / 126.00013, 2);

    await openSongs(page, engine);

    // Cola loads over Purple Hat on deck 1. VirtualDJ sends the BPM of the new song before its path, as in the lines 247 and 248 of the recording, and the desk looks at the decks between the two:
    // the file of deck 2 is a named pipe, which opens when the desk reads it, and this look ends with its bytes. The BPM of Cola is not the one of Purple Hat, so Purple Hat keeps its grid.
    await report({ "deck 1 get_filepath": join(decks, "one.mp3"), "deck 1 get_firstbeat": 8.276999, "deck 1 get_bpm": 126.00013, "deck 1 get_pitch_value": 98.435921 });
    await deckSays(page, 1, "Open song", "before the load over a song");
    const between = join(decks, "between.mp3");
    execFileSync("mkfifo", [between]);
    await report({ "deck 1 get_bpm": 90, "deck 2 get_filepath": between });
    const pipe = await open(between, "w");
    await report({ "deck 1 get_filepath": join(folder, COLA), "deck 2 get_filepath": two });
    await pipe.writeFile(readFileSync(join(MUSIC, COLA)));
    await pipe.close();
    await afterFile(saved, () => Math.round(gridOf(1 - purple)?.period_ms ?? 0), { message: "Cola gets the grid of deck 1" }).toBe(Math.round((60000 * 0.98435921) / 90));
    expect(gridOf(purple), "Purple Hat keeps its grid").toEqual(kept);
    await expect(barBeatOf(page), "Bar . Beat of Purple Hat after the load over it").toHaveText("1.3");

    // A song file that gives its bytes late, as from a slow disk: a named pipe. The desk reads it until the bytes are there.
    const late = join(decks, "late.mp3");
    execFileSync("mkfifo", [late]);
    await report({ "deck 2 get_filepath": late });
    await deckSays(page, 2, "Reading the song file", "before the bytes of the file are there");
    await writeFile(late, readFileSync(join(MUSIC, COLA)));
    await deckSays(page, 2, "In the Song list", "with the bytes of the file");
    rmSync(late);

    expect(changesAfter(frames(), device.name, held).map(({ lit }) => lit), "each frame keeps Cue 2, from before the connection of VirtualDJ").toEqual([CUE_2.lit]);

    // Cola has no phases, and its grid is the one of VirtualDJ: a bar lasts 2.625 s. A new cue there lasts 4 of these bars, from the bar at 10.5 s to the bar at 21 s.
    await songsOf(page).nth(1 - purple).click();
    await expect(openSongOf(page).locator("strong")).toHaveText(songs[1 - purple].title);
    await pressTransport(page, "Play");
    await pressTransport(page, "Pause");
    await jumpTo(page, 10_000);
    await moverToFull(page, engine);
    await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
    await expect(timelineOf(page)).toBeVisible();
    await page.keyboard.press("Shift+R");
    await expect(rowOf(page, "Cues").getByRole("button", { name: /^Cue \d/ })).toHaveCount(1);
    // At 10 s the hand still gives the light: it stays until the cue starts. After the cue the hand is empty.
    for (const [seconds, level] of [[10, 255], [11, 255], [20, 255], [22, 0], [10, 0]]) {
      await jumpTo(page, seconds * 1000);
      await afterEngine(() => litAt(engine), { message: `the output at ${seconds} s of Cola` }).toEqual(moverAt(level));
    }
  });

  // DECK-SHOWS (owner, 2026-12-17): the operator links a cue stack to a song with the list Song link on the deck line of Decks. The link is This song, Whole song, in the show file.
  // A song with no phases plays it for the whole song. The cue stacks 2 and 4 have one name, so the list gives each cue stack with its number.
  test.describe("the Song link", () => {
    test.use({
      show: async ({}, use, testInfo) => {
        const looks = PHASE_LOOKS.map((each) => (each.look === 2 || each.look === 4 ? { ...each, name: "Twin" } : each));
        // Purple Hat has 2 cue stacks for the Whole song, a hit, and cues from 29.3 s on, after each song time of this test.
        const purple = { ...songShowOf(PURPLE_HASH, FOLLOW_CUES), stacks: [{ of: "Whole", cue_stacks: [2, 4], hit: [3], instead: false }] };
        await use(phaseShow(testInfo.outputPath("link.bossylights"), [], { looks, song_shows: [purple] }));
      },
    });

    test("@DECK-SHOWS @UNDO @STATE-DESIGN The operator links a cue stack to a song with Song link on its deck line: with PERFORM on, the open song shows it. No cue stack takes it away, Undo gives it back, a song that is not open gets its own link, and the show file keeps each link with the rest of This song. New show turns PERFORM off, and after Open show Play gives the light of the song", async ({ engine, openShow, page, clock, network }, testInfo) => {
      test.slow();
      const { purple } = await openFollowed({ engine, page, network }, testInfo, "play");
      const cola = 1 - purple;
      const songs = (await query(engine)).songs as unknown as { title: string; hash: string }[];
      await songsOf(page).nth(cola).click();
      await expect(openSongOf(page).locator("strong")).toHaveText(songs[cola].title);

      const deckLine = (deck: number) => deckLineOf(page, deck);
      const songLink = (deck: number) => songLinkOf(page, deck);
      /** A cue stack as Song link gives it: its number. For a cue stack with the name of another one, its number and its name. */
      const twin = (look: number) => new RegExp(`^(?=.*\\b${look}\\b).*Twin`);
      const both = /^(?=.*\b2\b)(?=.*\b4\b).*Twin.*Twin/;
      const pick = (deck: number, option: RegExp | "No cue stack") => pickSongLink(page, deck, option);
      const outputIs = (lit: Lit, where: string) => afterEngine(() => litAt(engine), { message: `the output ${where}` }).toEqual(lit);
      const report = deckReports(engine, clock);

      // Cola has no show and no phases, and it loads on deck 2. The crossfader is in the middle.
      await report({ crossfader: 0.5, "deck 2 get_filepath": testInfo.outputPath("songs", COLA), "deck 2 loaded": "on", "deck 2 get_time elapsed absolute": 10_000 });
      await deckSays(page, 2, "Open song", "after deck 2 loads Cola");
      await pressPerform(page, true);
      // Only a song time moves the Playhead, so the report of play has one.
      await report({ "deck 2 play": "on", "deck 2 get_time elapsed absolute": 10_100 });
      await followSays(page, "Follows deck 2, 100.0 %", "while deck 2 plays Cola");
      await outputIs(REST, "while deck 2 plays Cola with no Song link");
      await pressPerform(page, false);

      await expect(songLink(2), "the deck line of Cola has the list Song link").toHaveText("No cue stack");
      await expect(songLink(1), "a deck with no song has no list Song link").toHaveCount(0);
      await songLink(2).click();
      await expect(deckLine(2).getByRole("option"), "No cue stack, and each cue stack").toHaveCount(6);
      await expect(deckLine(2).getByRole("option", { name: twin(2) })).toHaveCount(1);
      await deckLine(2).getByRole("option", { name: twin(4) }).click();
      await expect(songLink(2)).toHaveText(twin(4));
      await checkLayout(page);
      await pressPerform(page, true);
      await outputIs(moverAt(51), "with Cue stack 4, the Mover at 20 %, as Song link of Cola");

      await pick(2, "No cue stack");
      await outputIs(REST, "with No cue stack");
      await expect(songLink(2)).toHaveText("No cue stack");
      await pressUndo(page);
      await outputIs(moverAt(51), "after Undo");
      await expect(songLink(2)).toHaveText(twin(4));

      // Purple Hat is not the open song. Deck 1 loads it and does not play it.
      await report({ "deck 1 get_filepath": testInfo.outputPath("decks", "one.mp3"), "deck 1 loaded": "on", "deck 1 get_time elapsed absolute": 10_000 });
      await deckSays(page, 1, "In the Song list", "after deck 1 loads Purple Hat");
      await expect(songLink(1), "the list shows each cue stack of the Song link").toHaveText(both);
      await pick(1, numbered(2));
      await expect(songLink(1)).toHaveText(twin(2));
      await expect(songLink(2), "the link of the open song stays").toHaveText(twin(4));
      await outputIs(moverAt(51), "after the link of a song that is not open");
      await pressUndo(page);
      await expect(songLink(1), "Undo gives the link of Purple Hat back").toHaveText(both);
      await expect(songLink(2), "the link of the open song stays after Undo").toHaveText(twin(4));
      await pick(1, numbered(2));
      await expect(songLink(1)).toHaveText(twin(2));

      // No song is at the place 2 of the Song list, and the show has no Cue stack 9.
      for (const [song, look, reason] of [[2, 1, "NotACommand"], [cola, 9, "NoSuchStack"]] as const) {
        expect(await send(engine, { LinkSong: { song, stack: look } }), `Song link of the song ${song} with the cue stack ${look}`).toEqual({ Refused: { reason } });
      }

      const saved = testInfo.outputPath("linked.bossylights");
      await saveShowAs(page, saved, songs[cola].hash);
      type Kept = { song_shows: { song: string; cues: unknown[]; stacks?: { of: unknown; cue_stacks: number[]; hit?: number[] | null }[] }[] };
      const kept = (JSON.parse(readFileSync(saved, "utf8")) as Kept).song_shows;
      const showOf = (song: string) => kept.find((each) => each.song === song);
      expect(showOf(songs[cola].hash)?.stacks, "the Song link of Cola").toEqual([expect.objectContaining({ of: "Whole", cue_stacks: [4] })]);
      expect(showOf(PURPLE_HASH)?.stacks, "the Song link of Purple Hat, with its hit").toEqual([expect.objectContaining({ of: "Whole", cue_stacks: [2], hit: [3] })]);
      expect(showOf(PURPLE_HASH)?.cues, "the cues of Purple Hat stay").toHaveLength(FOLLOW_CUES.length);

      // Purple Hat opens and deck 1 plays it: the output shows the link that it got while it was not open.
      await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
      await songsOf(page).nth(purple).click();
      await report({ "deck 2 play": "off", "deck 1 play": "on", "deck 1 get_time elapsed absolute": 10_000 });
      await followSays(page, "Follows deck 1, 100.0 %", "while deck 1 plays Purple Hat");
      await outputIs({ ...REST, ...RED }, "with Cue stack 2, red, as Song link of Purple Hat");

      // STATE-DESIGN: New show turns PERFORM off, and no song is open. The new show has no output. After Open show the operator opens Purple Hat again, and Play gives its light.
      const showIs = async (action: "New" | "Open", file: string, songsIn: number) => {
        await useLayout(page, "Outputs");
        const showFile = page.getByRole("region", { name: "Show file", exact: true });
        await showFile.getByRole("button", { name: `${action}…`, exact: true }).click();
        const path = showFile.getByRole("textbox");
        await path.fill(file);
        await path.press("Enter");
        await expect(path).toHaveCount(0);
        await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
        await expect(songsOf(page), `the Song list after ${action} show`).toHaveCount(songsIn);
      };
      await showIs("New", testInfo.outputPath("empty.bossylights"), 0);
      await showIs("Open", saved, 2);
      await outputIs(REST, "after Open show");
      await songsOf(page).nth(purple).click();
      await expect(openSongOf(page).locator("strong")).toHaveText(songs[purple].title);
      expect(await performState(page), "PERFORM after New show").toBe("false");
      await outputIs(REST, "before Play");
      await pressTransport(page, "Play");
      await outputIs({ ...REST, ...RED }, "after New show, Open show and Play of Purple Hat");

      // A second engine opens the show file: Cola has its link, and Play shows it.
      const copy = testInfo.outputPath("linked-opened.bossylights");
      copyFileSync(saved, copy);
      const again = await openShow(copy);
      await page.goto(`/?engine=ws://${again}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
      await songsOf(page).nth(cola).click();
      await expect(openSongOf(page).locator("strong")).toHaveText(songs[cola].title);
      for (const name of ["Play", "Pause"] as const) await pressTransport(page, name);
      await jumpTo(page, 10_000);
      await afterEngine(() => litAt(again), { message: "the second engine with the Song link of Cola" }).toEqual(moverAt(51));
    });
  });

  // SONG-FOLLOW (owner, 2026-12-17; harness/out/waves/PLAN.md): while PERFORM is on and a deck of VirtualDJ plays the open song, the reports of the song time move the Playhead, and the show follows it.
  // The show has a cue each half second, and the output tells which one plays. So the test compares the cue of each frame with the cue of the song time that the recording reports.
  test.describe("the show follows the deck", () => {
    test.use({
      show: async ({}, use, testInfo) => {
        const show = testInfo.outputPath("follow.bossylights");
        // Cue stack 2 has only the script.
        const looks = PHASE_LOOKS.map((each) => (each.look === 2 ? { ...each, cue: { entries: [], fx: [SCRIPT_FX], fade_in: 0, hold: 1, note: "" } } : each));
        const groups = [{ name: SCRIPT_FX.group, members: [{ Fixture: { fixture: LINE_1 } }] }];
        writeFileSync(show, JSON.stringify({ ...JSON.parse(readFileSync(GARAGE, "utf8")), groups, looks, execute: [buttonAt(4, 1)], song_shows: [songShowOf(PURPLE_HASH, FOLLOW_CUES)] }));
        // The engine before ended by a fault while Cue stack 4 played, so the desk offers Play again.
        writeFileSync(`${show}.playing`, JSON.stringify({ stacks: [{ look: 4, level: 255, cues: [] }], master: 255 }));
        await use(show);
      },
      sessionLogs: async ({}, use, testInfo) => use(testInfo.outputPath("session-logs")),
      ownFxScripts: "e2e/fx-scripts",
    });

    test("@SONG-FOLLOW-RUN @SONG-FOLLOW @SONG-FOLLOW-LOAD PERFORM waits for the song with no light. Then the output shows the cue of each song time that deck 1 reports, Play and Jump move nothing, the Load line shows the Playhead error, and the show goes on after the link ends", async ({ engine, page, clock, frames, network }, testInfo) => {
      test.slow();
      const { device, lines } = await openFollowed({ engine, page, network }, testInfo, "play");
      const from = await clock.now();
      await expect(playAgain(page), "the desk offers Play again while no song started").toHaveCount(1);
      await pressPerform(page, true);
      await expect(playAgain(page), "PERFORM starts the show of the song, so Play again goes").toHaveCount(0);
      await followSays(page, WAITING, "before VirtualDJ connects");
      /** A press on Play and a time in Jump do nothing: the Playhead goes only where the deck goes, as the cues of all frames show at the end. */
      const pressesDoNothing = async () => {
        await expect(playOf(page), "Play shows Automatic while PERFORM is on").toContainText("Automatic");
        await pressWhilePerform(page, "Play", 0);
        await pressWhilePerform(page, "Jump", HELD_AT + 10 * CUE_SPAN);
        await expect(reasonOf(page).first(), "the desk gives the reason").toBeVisible();
      };
      await pressesDoNothing();
      // The reason of these presses shows above Open song from here on, and it can move the part.
      const places = await transportPlaces(page);
      await clock.advance(2 * CUE_SPAN);
      expect(await playheadAt(engine), "the Playhead holds while no deck plays the song").toBe(HELD_AT);

      const deck = await playRecording(engine, clock, lines);
      await deck.sendTo(2);
      await deckSays(page, 1, "Open song", "at line 2");
      await followSays(page, WAITING, "while deck 1 has the song and does not play it");

      await deck.sendTo(800);
      await followSays(page, "Follows deck 1, 98.4 %", "while deck 1 plays the song");
      expect(await transportPlaces(page), "Play, Pause, PERFORM and Jump stay at their places").toEqual(places);
      await pressesDoNothing();
      const early = (await loadPartsOf(engine)).playhead_error;
      expect(early, "the engine reports the error of the Playhead").not.toBeNull();

      await deck.sendTo(lines.length);
      await followSays(page, WAITING, "after deck 1 stops");
      const held = await playheadAt(engine);
      const last = songTimesOf(deck.lines).at(-1)!;
      near(held, last.ms, CUE_SPAN / 10, "the Playhead stands at the last song time of the deck");
      await showsPlayheadNear(page, held, "the last song time of the deck");
      await clock.advance(2 * CUE_SPAN);
      expect(await playheadAt(engine), "the Playhead holds after deck 1 stops").toBe(held);
      checkCues(frames(), device, from, songTimesOf(deck.lines));

      // The Load line has the same counts as the engine, and the error of the Playhead has a value for each new report.
      await checkLoad(page, engine, "after the recording play");
      const { playhead, playhead_error, audio_hash } = await loadPartsOf(engine);
      expect(playhead_error!.count, "the Count of the Playhead error grew with the reports").toBeGreaterThan(early!.count);
      await checkApiLoad(engine, { playhead: playhead!.count, playhead_error: playhead_error!.count, audio_hash: audio_hash!.count }, true, "after the recording play");

      // The link ends while deck 1 plays: the show goes on.
      const report = deckReports(engine, clock);
      await report({ "deck 1 play": "on", "deck 1 get_time elapsed absolute": PLAYS_AT });
      await followSays(page, "Follows deck 1, 98.4 %", "after deck 1 plays again");
      await engineShowsFollow(page, true);
      await giveOs2l(engine, "", (await clock.now()) + STEP);
      await clock.advance(2 * CUE_SPAN);
      await followSays(page, "No link", "after the link ends");
      expect(await transportPlaces(page), "Play, Pause, PERFORM and Jump stay at their places with no link").toEqual(places);
      expect(cueIn(await litAt(engine)), "the show goes on with no link").toBe(cueAt(PLAYS_AT) + 2);
      // The view Engine shows a reading of 0.1 s after its end.
      await clock.advance(CUE_SPAN);
      await engineShowsFollow(page, false);

      // PERFORM off holds the Playhead, and Play runs it on the time of the desk.
      await pressPerform(page, false);
      await expect(followOf(page), "the transport shows no state while PERFORM is off").toHaveCount(0);
      const left = await playheadAt(engine);
      await clock.advance(2 * CUE_SPAN);
      expect(await playheadAt(engine), "PERFORM off holds the Playhead").toBe(left);
      await pressTransport(page, "Play");
      await clock.advance(2 * CUE_SPAN);
      await pressTransport(page, "Pause");
      const ran = await playheadAt(engine);
      expect(ran, "Play runs the Playhead").toBeGreaterThanOrEqual(left + 2 * CUE_SPAN);
      expect(cueIn(await litAt(engine)), "the output shows the cue at the Playhead").toBe(cueAt(ran));
    });

    // In the recording sync, the DJ presses Sync while deck 1 plays: from line 1013 to line 1053 VirtualDJ plays the deck at half speed, and the pitch that it reports stays.
    for (const { name, on, pitches } of [
      { name: "tempo-change", on: 115, pitches: [[200, "98.4"], [400, "108.0"], [700, "94.0"], [950, "100.0"], [1060, "92.0"], [1600, "99.5"]] },
      { name: "sync", on: 270, pitches: [[300, "98.4"], [1012, "106.0"], [1053, "106.0"], [1100, "106.0"], [1250, "106.0"]] },
    ] as const) {
      test(`@SONG-FOLLOW-RUN @SONG-FOLLOW PERFORM on while deck 1 plays the open song: the show follows at once, and it follows each change of the speed, from the recording ${name}`, async ({ engine, page, clock, frames, network }, testInfo) => {
        test.slow();
        const { device, lines } = await openFollowed({ engine, page, network }, testInfo, name);
        const from = await clock.now();
        const deck = await playRecording(engine, clock, lines);
        await deck.sendTo(1);
        await deckSays(page, 1, "Open song", "at line 1");
        await deck.sendTo(on);
        await expect(followOf(page), "the transport shows no state while PERFORM is off").toHaveCount(0);
        expect(await playheadAt(engine), "the Playhead holds while PERFORM is off").toBe(HELD_AT);

        await pressPerform(page, true);
        await followSays(page, "Follows deck 1, 98.4 %", "with no new report");
        // DECK-SHOWS: in the recording sync the crossfader is at the end of deck 2 from line 78 on, so the show of deck 1 gives no light there.
        if (crossfadersOf(lines.slice(0, on)).at(-1)!.value === 1) {
          await clock.advance(STEP);
          expect(await litAt(engine), "the show of deck 1 with the crossfader at the end of deck 2").toEqual(REST);
          await deckReports(engine, clock)({ crossfader: 0 });
        }
        await clock.advance(STEP);
        const start = await clock.now();
        expect(cueIn(await litAt(engine)), "the output shows the cue of the deck with no new report").toBe(cueAt(songTimesOf(lines.slice(0, on)).at(-1)!.ms));

        for (const [line, pitch] of pitches) {
          await deck.sendTo(line);
          await followSays(page, `Follows deck 1, ${pitch} %`, `at line ${line}`);
          near(await playheadAt(engine), songTimesOf(lines.slice(0, line)).at(-1)!.ms, CUE_SPAN / 10, `the Playhead is at the song time of line ${line}`);
        }
        await deck.sendTo(lines.length);
        checkCues(frames(), device, from, songTimesOf(deck.lines).filter(({ time }) => time > start));
      });
    }

    test("@SONG-FOLLOW-RUN @SONG-FOLLOW The show goes on while no report comes, and no cue comes twice when the late reports come, from the recording late-reports", async ({ engine, page, clock, frames, network }, testInfo) => {
      test.slow();
      const { device, from, deck } = await followRecording({ engine, page, clock, network }, testInfo, "late-reports");
      // The break is between the lines 233 and 234. The first part of the late reports ends at line 278, and the desk shows it before the other part comes.
      await deck.sendTo(278);
      await deck.sendTo(deck.lines.length);
      const outputs = frames();
      checkCues(outputs, device, from, songTimesOf(deck.lines));
      const inBreak = outputs.filter((frame) => timeOf(frame) < deck.lines[233].time);
      expect(cuesAfter(inBreak, device, deck.lines[232].time + STEP), "the cues in the break are the cues of the late song times").toEqual(runsOf(songTimesOf(deck.lines.slice(232, 353)).map(({ ms }) => cueAt(ms))));
    });

    test("@SONG-FOLLOW-JUMP @SONG-FOLLOW @SONG-FOLLOW-LOAD @SESSION-LOG @FX-2D Each jump of deck 1 gives the cue of the new place and the step of its script, and no cue between the 2 places plays. The Playhead error shows the largest jump, and the session log has each jump with its first frame, from the recording beat-jump", async ({ engine, page, clock, frames, network, sessionLogs, songData }, testInfo) => {
      test.slow();
      const { device, purple, from, deck } = await followRecording({ engine, page, clock, network }, testInfo, "beat-jump");
      // From 29 s on the song has a Drop, and there a script draws on the LED Matrix line 1.
      const analysisFolder = join(songData!, "QLC+", "edm-analysis");
      const { length } = (await query(engine)).songs[purple] as unknown as { length: number };
      const id = "0000000000000001";
      writeNew(join(analysisFolder, "final", `${id}.json`), analysisOf(length / 1000, undefined, [["intro", 0, 91], ["drop", 14, 88]]));
      writeNew(join(analysisFolder, "index.json"), JSON.stringify({ [id]: { path: testInfo.outputPath("songs", PURPLE_HAT), title: "Purple Hat", duration: length / 1000 } }));
      await afterPicture(engine, (picture) => phaseCountIn(picture, purple)).toBe(2);
      const leds = await network.plug("Lines");
      expect(await send(engine, { SetOutput: { output: OUTPUT + 1, kind: { Ddp: { address: leds.address, color: "Rgbw" } }, universes: { first: 2, count: 1 }, rate: "60" } })).toBe("Accepted");
      expect(await send(engine, { PutPhaseStack: { cell: { Show: { label: "Drop", hit: false } }, stack: 2, alone: false } })).toBe("Accepted");
      const log = (choice: "Off" | "Traces") => request(engine, { SessionLog: { Choice: choice } });
      expect(await log("Traces")).toBe("Accepted");
      await deck.sendTo(deck.lines.length);
      const reported = songTimesOf(deck.lines);
      checkCues(frames(), device, from, reported);
      const played = reported.filter(({ started }) => started);
      const steps = played.slice(1).map(({ time, ms }, at) => ({ time, ms, off: Math.abs(ms - played[at].ms - (time - played[at].time)) }));
      const { playhead_error } = await loadPartsOf(engine);
      const { worst } = playhead_error!;
      near(1000 * worst.secs + worst.nanos / 1e6, Math.max(...steps.map(({ off }) => off)), CUE_SPAN / 10, "the Worst of the Playhead error is the largest jump of the deck");

      expect(await log("Off")).toBe("Accepted");
      const { text } = onlyLog(sessionLogs!);
      const lines = linesOf(text);
      expect(lines.filter(({ load }) => load).at(-1)!.load!.playhead_error, "the last load has the Playhead error").toEqual(playhead_error);
      const jumps = steps.filter(({ off }) => off > CUE_SPAN / 5);
      expect(jumps, "the jumps of the recording").toHaveLength(5);
      checkSteps(frames(), leds.name, played, jumps);
      for (const { time, ms, off } of jumps) {
        const where = `the jump to ${ms} ms`;
        const [report, ...others] = lines.flatMap(({ report }) => (report && logged(report.at) === us(time) ? report : []));
        expect(others, `${where} is one report`).toEqual([]);
        near(report.off / 1e6, off, CUE_SPAN / 10, `the Playhead error of ${where}`);
        const first = frames().find((frame) => frame.device === device && timeOf(frame) > time && cueIn(litOf(frame.channels)) === cueAt(ms))!;
        expect({ outputs: report.outputs.map(({ output, at }) => ({ output, at: logged(at) })), waits: report.waits }, `the first frame with the cue of ${where}`).toEqual({ outputs: [OUTPUT, OUTPUT + 1].map((output) => ({ output, at: us(timeOf(first)) })), waits: [] });
      }
      expect(text, "the file has no path and no name of the song").not.toMatch(/\/|Purple|\.mp3/);
    });

    test("@SONG-FOLLOW-JUMP @SONG-FOLLOW An eject holds the Playhead and its cue, from the recording eject. The Playhead follows only the open song: a deck that plays another song with a show gives the light of this show. With PERFORM on, a song that opens while its deck plays follows at once. Release all turns PERFORM off", async ({ engine, page, clock, frames, network }, testInfo) => {
      test.slow();
      const { device, from, deck, purple } = await followRecording({ engine, page, clock, network }, testInfo, "eject");
      const played = songTimesOf(deck.lines.slice(0, 243));
      await deck.sendTo(243);
      await followSays(page, "Follows deck 1, 98.4 %", "before the eject");
      await deck.sendTo(245);
      await followSays(page, WAITING, "after the eject");
      const held = await playheadAt(engine);
      near(held, played.at(-1)!.ms, CUE_SPAN / 10, "the Playhead stands at the last song time before the eject");
      await clock.advance(2 * CUE_SPAN);
      expect(await playheadAt(engine), "the Playhead holds after the eject").toBe(held);
      checkCues(frames(), device, from, played);

      // Cola is the open song, and it has no show. Deck 1 loads Purple Hat again and plays it.
      await songsOf(page).nth(1 - purple).click();
      await deck.sendTo(248);
      await deckSays(page, 1, "In the Song list", "while Cola is the open song");
      await deck.sendTo(330);
      await followSays(page, WAITING, "while deck 1 plays another song");
      expect(await playheadAt(engine), "the Playhead of Cola does not follow another song: it stands at the place of deck 2, which has Cola and does not play it").toBe(COLA_AT);
      expect(await litAt(engine), "Cola has no show, and Purple Hat is before its first cue").toEqual(REST);

      // DECK-SHOWS: Purple Hat is not open, and its deck plays it. So its show gives light from here on, also while it opens.
      const report = deckReports(engine, clock);
      await report({ "deck 1 get_time elapsed absolute": PLAYS_AT });
      expect(cueIn(await litAt(engine)), "the show of Purple Hat plays on deck 1 while Cola is the open song").toBe(cueAt(PLAYS_AT));
      const shows = await clock.now();

      // Both decks play. The Timeline of Cola has no cues of 0.5 s that cover each other, so the check of the layout reads Open song with the text of the deck here.
      await report({ "deck 2 play": "on" });
      await followSays(page, "Follows deck 2, 100.0 %", "after deck 2 plays Cola");
      await checkLayout(page);
      await report({ "deck 2 play": "off" });
      await followSays(page, WAITING, "after deck 2 stops");

      await songsOf(page).nth(purple).click();
      await followSays(page, "Follows deck 1, 98.4 %", "after Purple Hat opens");
      near(await playheadAt(engine), PLAYS_AT, CUE_SPAN, "the Playhead is at the place of deck 1");
      await report({ "deck 1 get_time elapsed absolute": PLAYS_AT });
      expect(changesAfter(frames(), device, shows).map(({ lit }) => lit).filter((lit) => cueIn(lit) < cueAt(PLAYS_AT)), "no frame is without the show of Purple Hat while it opens").toEqual([]);
      expect(cueIn(await litAt(engine)), "the show of Purple Hat plays with no press on Play").toBe(cueAt(PLAYS_AT));

      // Release all ends the show of the song, so it turns PERFORM off. PERFORM starts the show again at the place of the deck.
      await page.getByRole("region", { name: "Running", exact: true }).getByRole("button", { name: "Release all", exact: true }).click();
      await afterEngine(() => litAt(engine), { message: "the output after Release all" }).toEqual(REST);
      await afterEngine(() => performState(page), { message: "PERFORM after Release all" }).toBe("false");
      await expect(followOf(page), "the transport shows no state after Release all").toHaveCount(0);
      await pressPerform(page, true);
      await followSays(page, "Follows deck 1, 98.4 %", "after Release all and PERFORM");
      await report({ "deck 1 get_time elapsed absolute": PLAYS_AT });
      expect(cueIn(await litAt(engine)), "the show of Purple Hat plays after Release all and PERFORM").toBe(cueAt(PLAYS_AT));

      // This eject sends no path.
      await report({ "deck 1 loaded": "off" });
      await followSays(page, WAITING, "after the eject that sends no path");
      const place = await playheadAt(engine);
      await clock.advance(2 * CUE_SPAN);
      expect(await playheadAt(engine), "the Playhead holds after the eject that sends no path").toBe(place);
      expect(cueIn(await litAt(engine)), "the output keeps the cue of the place").toBe(cueAt(place));
    });

    test("@SONG-FOLLOW-LOOP Each pass of a loop of deck 1 gives the same cues, from the recording loop-in-out. The loop goes round while no report comes, forward and in reverse", async ({ engine, page, clock, frames, network }, testInfo) => {
      test.slow();
      const { device, from, deck } = await followRecording({ engine, page, clock, network }, testInfo, "loop-in-out");
      // The first loop of the recording. The second one, after the line 950, starts 12 ms before the end of cue 8, which can be shorter than a frame: cue 8 does not count there.
      await deck.sendTo(950);
      checkCues(frames(), device, from, songTimesOf(deck.lines.slice(0, 950)));
      const second = await clock.now();
      await deck.sendTo(deck.lines.length);
      const without8 = (cues: number[]) => runsOf(cues.filter((cue) => cue !== 8));
      const reported = songTimesOf(deck.lines).filter(({ line }) => line > 950);
      expect(without8(cuesAfter(frames(), device, second)), "the output shows the cues of each pass of the second loop").toEqual(without8(reported.map(({ ms }) => cueAt(ms))));

      // Deck 1 plays in a loop, near its end, and then no report comes.
      const report = deckReports(engine, clock);
      await report({ "deck 1 play": "on", ...LOOP, "deck 1 get_time elapsed absolute": 33_700 });
      await clock.advance(CUE_SPAN / 2);
      expect(cueIn(await litAt(engine)), "the loop goes round with no report").toBe(LOOP_CUES[0]);
      // A late report from before the loop out point: the shorter way round the loop, the Playhead is past it.
      await report({ "deck 1 get_time elapsed absolute": 33_720 });
      expect(cueIn(await litAt(engine)), "a late report does not take the Playhead back before the loop out point").toBe(LOOP_CUES[0]);
      const forward = await clock.now();
      await clock.advance(10 * CUE_SPAN);
      goesRound(cuesAfter(frames(), device, forward), 1);
      await report({ "deck 1 reverse": "on" });
      const backward = await clock.now();
      await clock.advance(10 * CUE_SPAN);
      goesRound(cuesAfter(frames(), device, backward), -1);
    });

    test("@SONG-FOLLOW-LOOP @TIMELINE @SONG-SHOW-CUES While deck 1 plays in reverse, the cues go down, and then up again, from the recording reverse. They go on down while no report comes. Record live makes a pass of each run forward, and none in reverse. After the deck goes back, the take of a busk with PERFORM on gives the live light at the same song times", async ({ engine, page, clock, frames, network }, testInfo) => {
      test.slow();
      const { device, from, deck } = await followRecording({ engine, page, clock, network }, testInfo, "reverse");
      await deck.sendTo(deck.lines.length);
      checkCues(frames(), device, from, songTimesOf(deck.lines));

      const report = deckReports(engine, clock);
      await report({ "deck 1 play": "on", "deck 1 reverse": "on", "deck 1 get_time elapsed absolute": 40_000 });
      const before = await clock.now();
      await clock.advance(4 * CUE_SPAN);
      expect(cuesAfter(frames(), device, before), "the show goes back with no report").toEqual(cuesFrom(cueAt(40_000) - 4, cueAt(40_000)).reverse());

      // Cue stack 4 runs in Execute while the deck plays forward, back and forward again. Each run forward starts with its On, and the take has no action from the run back.
      const at20 = { "deck 1 reverse": "off", "deck 1 get_time elapsed absolute": 20_000 };
      await report({ "deck 1 play": "off", ...at20 });
      await stackButtonOf(page, 4).click();
      await expect(stackButtonOf(page, 4)).toHaveAttribute("aria-pressed", "true");
      const recordLive = timelineOf(page).getByRole("button", { name: /^Record live\b/ });
      await page.keyboard.press("r");
      await expect(recordLive).toContainText("Waits for Play");
      await report({ "deck 1 play": "on", ...at20 });
      await expect(recordLive).toContainText("Records");
      await clock.advance(2 * CUE_SPAN);
      for (const reverse of ["on", "off"]) {
        await report({ "deck 1 reverse": reverse });
        await clock.advance(CUE_SPAN);
      }
      await report({ "deck 1 play": "off" });
      await expect(recordLive).toContainText("Waits for Play");
      await page.keyboard.press("r");
      await page.keyboard.press("l");
      await expect(timelineOf(page).getByRole("list", { name: "Actions", exact: true }).getByRole("listitem")).toHaveText([/^0:20\.0.*Cue stack 4\s*On$/, /^0:20\.[3-7].*Cue stack 4\s*On$/]);

      // A new busk from 0:40, over the cues of the song and with no other take. Deck 1 goes back to 0:40, and the take plays with no press.
      await page.keyboard.press("l");
      await stackButtonOf(page, 4).click();
      await expect(stackButtonOf(page, 4)).toHaveAttribute("aria-pressed", "false");
      await timelineOf(page).getByRole("radiogroup", { name: "Take", exact: true }).getByRole("radio", { name: "No take", exact: true }).click();
      const at40 = { "deck 1 play": "on", "deck 1 get_time elapsed absolute": 40_000 };
      const runTo = async (ms: number) => clock.advance(ms - (await playheadAt(engine)));
      /** Each place is in the middle of a cue of the song. The Mover is at 20% while Cue stack 4 is on. */
      const [BEFORE, ON, STILL_ON, AFTER] = [40_550, 41_550, 42_550, 43_550];
      const cueIs = (at: number, cue: number, how: string) => afterEngine(async () => cueIn(await litAt(engine)), { message: `the cue of the output ${how} at ${at} ms` }).toBe(cue);
      await page.keyboard.press("r");
      await expect(recordLive).toContainText("Waits for Play");
      await report(at40);
      await expect(recordLive).toContainText("Records");
      for (const [press, on, places] of [[41_100, true, [BEFORE]], [43_100, false, [ON, STILL_ON]]] as const) {
        for (const at of places) {
          await runTo(at);
          await cueIs(at, on ? cueAt(at) : 20, "live");
        }
        await runTo(press);
        await stackButtonOf(page, 4).click();
        await expect(stackButtonOf(page, 4)).toHaveAttribute("aria-pressed", String(on));
      }
      await runTo(AFTER);
      await cueIs(AFTER, cueAt(AFTER), "live");
      await page.keyboard.press("r");
      await expect(recordLive).toHaveAttribute("aria-pressed", "false");
      // VirtualDJ gives each new song time. The last one before the way back is where the deck is.
      await report({ "deck 1 get_time elapsed absolute": AFTER });
      await report(at40);
      near(await playheadAt(engine), 40_000, CUE_SPAN / 10, "the Playhead is back at 0:40");
      for (const [at, cue] of [[BEFORE, cueAt(BEFORE)], [ON, 20], [STILL_ON, 20], [AFTER, cueAt(AFTER)]]) {
        await runTo(at);
        await cueIs(at, cue, "after the deck goes back");
      }
    });

    test("@SONG-FOLLOW-TOUCH While the jog wheel of deck 1 is touched, the Playhead is at the last song time that the deck reported and does not run on, and it runs on after the release, from the recording scratch", async ({ engine, page, clock, frames, network }, testInfo) => {
      test.slow();
      const { device, from, deck } = await followRecording({ engine, page, clock, network }, testInfo, "scratch");
      // The jog wheel is touched from the line 238 to the line 260. The line after each of these 2 lines comes 100 ms or more later.
      for (const [line, wait] of [[247, 100], [259, 80]]) {
        await deck.sendTo(line);
        const reported = songTimesOf(deck.lines.slice(0, line)).at(-1)!.ms;
        await followSays(page, "Follows deck 1, 98.4 %", `at line ${line}, while the jog wheel is touched`);
        expect(await playheadAt(engine), `the Playhead is at the song time of line ${line}`).toBe(reported);
        await clock.advance(wait);
        expect(await playheadAt(engine), `the Playhead does not run on after line ${line}`).toBe(reported);
      }
      await deck.sendTo(262);
      expect(await playheadAt(engine), "the Playhead runs on after the release").toBeGreaterThan(songTimesOf(deck.lines.slice(0, 262)).at(-1)!.ms);
      await deck.sendTo(deck.lines.length);
      checkCues(frames(), device, from, songTimesOf(deck.lines));
    });

    test("@SONG-TWO-DECKS When 2 decks play the open song, the show follows the master deck, from the recording same-song-2-decks. It leaves a deck that VirtualDJ does not have any more", async ({ engine, page, clock, frames, network }, testInfo) => {
      test.slow();
      const { device, from, deck } = await followRecording({ engine, page, clock, network }, testInfo, "same-song-2-decks", true);
      await deckSays(page, 2, "Open song", "at line 1");
      await deck.sendTo(622);
      await followSays(page, "Follows deck 1, 100.0 %", "while both decks play and deck 1 is the master");
      // At the line 623 deck 2 becomes the master deck.
      await deck.sendTo(624);
      await followSays(page, "Follows deck 2, 100.0 %", "after deck 2 becomes the master");
      await deck.sendTo(1016);
      await followSays(page, "Follows deck 2, 100.0 %", "after deck 1 stops");
      await deck.sendTo(deck.lines.length);
      await followSays(page, WAITING, "after both decks stop");
      const followed = [...songTimesOf(deck.lines).filter(({ line }) => line < 623), ...songTimesOf(deck.lines, 2).filter(({ line }) => line >= 623)];
      checkCues(frames(), device, from, followed);

      // VirtualDJ has 4 decks, and deck 3 plays the song as the master. Then it has 2 decks again, and deck 1 plays.
      const report = deckReports(engine, clock);
      const third = { "deck 3 loaded": "on", "deck 3 get_filepath": join(testInfo.outputPath("decks"), "two.mp3"), "deck 3 get_pitch_value": 100, "deck 3 get_time elapsed absolute": PLAYS_AT };
      await report({ get_decks: 4, "deck 1 play": "on", "deck 1 get_time elapsed absolute": HELD_AT, "deck 2 masterdeck": "off", ...third, "deck 3 play": "on", "deck 3 masterdeck": "on" });
      await followSays(page, "Follows deck 3, 100.0 %", "while deck 3 is the master");
      await report({ get_decks: 2, "deck 1 masterdeck": "on", "deck 1 get_time elapsed absolute": HELD_AT });
      await followSays(page, "Follows deck 1, 100.0 %", "after VirtualDJ has no deck 3");
      near(await playheadAt(engine), HELD_AT, CUE_SPAN / 10, "the Playhead is at the place of deck 1");
    });

    test("@SONG-LINK-LOST While the link to VirtualDJ is lost, the show goes on and the transport says No link. After each new connection the cues go on in order, from the recording lost-link", async ({ engine, page, clock, frames, network }, testInfo) => {
      test.slow();
      const { device, from, deck } = await followRecording({ engine, page, clock, network }, testInfo, "lost-link");
      const shift = deck.lines[0].time - readBytes(recordingOf("lost-link"))[0].time;
      for (const closed of linkClosesOf("lost-link").map((time) => time + shift)) {
        const last = deck.lines.filter(({ time }) => time <= closed).length;
        await deck.sendTo(last);
        await followSays(page, "Follows deck 1, 98.4 %", `at line ${last}, before the link closes`);
        await giveOs2l(engine, "", closed);
        // To the first line of the next connection.
        await clock.advance(Math.floor(deck.lines[last].time - (await clock.now()) - STEP));
        await followSays(page, "No link", `after the link closes at line ${last}`);
        const next = songTimesOf(deck.lines).find(({ line }) => line > last)!.ms;
        expect(cueIn(await litAt(engine)), `the show goes on with no link after line ${last}`).toBeGreaterThanOrEqual(cueAt(next) - 1);
      }
      // The only jump of the deck, at the line 537, goes from 41.809 s to 49.330 s.
      const cues = cuesAfter(frames(), device, from);
      expect(cues, "the cues go on one by one, also with no link, and only the jump skips cues").toEqual([0, ...cuesFrom(cueAt(30_007), cueAt(41_809)), ...cuesFrom(cueAt(49_330), cues.at(-1)!)]);
      // With the second new connection the deck stands.
      await deck.sendTo(deck.lines.length);
      await followSays(page, WAITING, "with the second new connection, in which deck 1 does not play");
      near(await playheadAt(engine), songTimesOf(deck.lines).at(-1)!.ms, CUE_SPAN / 10, "the Playhead stands at the song time of the deck");

      // The link is lost while deck 1 plays. In the gap of 4 cues the DJ holds the deck for 3 cues and plays on: the first song time of the new connection is the place.
      const report = deckReports(engine, clock);
      await report({ "deck 1 play": "on", "deck 1 get_time elapsed absolute": PLAYS_AT });
      await giveOs2l(engine, "", (await clock.now()) + STEP);
      await clock.advance(4 * CUE_SPAN);
      await followSays(page, "No link", "while the DJ holds the deck");
      const snapshot = { "deck 1 loaded": "on", "deck 1 get_filepath": join(testInfo.outputPath("decks"), "one.mp3"), "deck 1 get_pitch_value": 98.435921, "deck 1 masterdeck": "on" };
      await report({ ...snapshot, "deck 1 get_time elapsed absolute": PLAYS_AT + CUE_SPAN, "deck 1 play": "on" });
      await followSays(page, "Follows deck 1, 98.4 %", "with the third new connection");
      near(await playheadAt(engine), PLAYS_AT + CUE_SPAN, CUE_SPAN / 10, "the Playhead is at the first song time of the new connection");
      expect(cueIn(await litAt(engine)), "the output shows the cue of the first song time").toBe(cueAt(PLAYS_AT) + 1);
    });
  });

  test.describe("the shows of 2 decks", () => {
    test.use({ doctor: async ({}, use, testInfo) => use(testInfo.outputPath("doctor")), show: async ({}, use, testInfo) => use(phaseShow(testInfo.outputPath("decks.bossylights"), [], GO_PARTS)) });

    /** Deck 1 has Purple Hat, which is the open song, and deck 2 has Cola. The operator links the show A to Purple Hat and the show B to Cola, and puts PERFORM on. No deck plays. */
    async function linkShows(rig: FollowRig, testInfo: TestInfo) {
      const { engine, page, clock } = rig;
      const opened = await openFollowed(rig, testInfo, "crossfader");
      const deck = await playRecording(engine, clock, opened.lines);
      await deck.sendTo(1);
      await deckSays(page, 1, "Open song", "at line 1");
      await deckSays(page, 2, "In the Song list", "at line 1");
      for (const look of [1, 2]) {
        await pickSongLink(page, look, numbered(look));
        await expect(songLinkOf(page, look)).toHaveText(numbered(look));
      }
      const from = await clock.now();
      await pressPerform(page, true);
      return { ...opened, deck, from };
    }

    test("@DECK-SHOWS The crossfader mixes the shows of 2 songs, from the recording crossfader: at 0 only the show of deck 1, in the middle both, and at 1 only the show of deck 2. Each show has the cue at the song time of its deck, the higher intensity wins, and the later show has the colour", async ({ engine, page, clock, frames, network }, testInfo) => {
      test.slow();
      const { device, deck, from } = await linkShows({ engine, page, clock, network }, testInfo);
      // At the line 771 deck 1 stops.
      await deck.sendTo(770);
      await followSays(page, "Follows deck 1, 98.4 %", "at line 770");
      expect(checkShows(frames(), device, from, deck.lines.slice(0, 770)), "the places of the crossfader at which the frames show the 2 shows").toEqual([0, 0.25, 0.5, 0.75, 1, 0]);
    });

    test("@DECK-SHOWS @UNDO @WHY-SOURCES The shows of 2 decks go on while another song opens. No cue stack ends the show of its deck and Undo gives it back, PERFORM off ends both, a deck that stops or that loads a song with no link ends its show, with Stay the light of the deck that stops holds, and a show with no room starts when room gets free. Decks and Running give the level of each show as the output has it, and Why and Update name the show of each deck, also while neither song is open. The open Update list follows the crossfader and the decks. A Go in a take fades from the light of the cue before it at each place of the crossfader. Each picture with the song that opens follows the deck of that song. Doctor names each show that gave light when the operator pressed Keep this, and no other", { tag: "@STATE-DESIGN" }, async ({ engine, page, clock, frames, network }, testInfo) => {
      test.slow();
      const seen = openSongsSeen(page);
      const { device, purple } = await linkShows({ engine, page, clock, network }, testInfo);
      const report = deckReports(engine, clock);
      const more = testInfo.outputPath("more");
      mkdirSync(more);
      copyFileSync(join(MUSIC, DEEP_CONTROL), join(more, DEEP_CONTROL));
      await addFolder(engine, more);
      await expect(songsOf(page)).toHaveCount(3);
      const songs = (await query(engine)).songs as unknown as { title: string }[];
      const placeOf = (title: string) => songs.findIndex((song) => song.title === title);
      expect(placeOf(TAG_TITLES[0]), "Purple Hat stays at its place").toBe(purple);

      // Each place is 0.2 s after the start of a cue, and the cues of the 2 places are not the same.
      const [A_AT, B_AT] = [60_200, 72_700];
      // VirtualDJ gives each new song time, and the desk takes the same one again for a late report. So each report has a place 1 ms before the last one: the deck went back, and it is there.
      let back = 0;
      const placeNow = (deck: 1 | 2) => ({ [`deck ${deck} get_time elapsed absolute`]: (deck === 1 ? A_AT : B_AT) - ++back });
      const bothPlaces = () => ({ ...placeNow(1), ...placeNow(2) });
      const outputIs = async (wanted: Lit, where: string) => afterEngine(async () => channelsApart(await litAt(engine), wanted), { message: `the output ${where}` }).toEqual([]);
      const ownLightsAre = async (wanted: Lit, where: string) => afterEngine(async () => channelsApart(ownLights(await litAt(engine)), ownLights(wanted)), { message: `the UV wash and the Ball ${where}` }).toEqual([]);

      await report({ crossfader: 0.5, "deck 1 play": "on", ...placeNow(1) });
      await outputIs(showsAt(0.5, A_AT, null), "while only deck 1 plays");
      await deskReads(page, [100, null], "while only deck 1 plays");
      await report({ "deck 2 play": "on", ...bothPlaces() });
      await outputIs(showsAt(0.5, A_AT, B_AT), "while both decks play");
      await deskReads(page, [100, 100], "while both decks play");

      const doctor = doctorIn(page);
      const resultsFile = join(testInfo.outputPath("doctor"), "results.jsonl");
      const [showA, showB] = [TAG_TITLES[0], TAG_TITLES[1]].map((title) => `the show of ${title}`);
      const marked: { shows: string[]; where: string }[] = [];
      /** The operator presses Keep this while `shows` give light. The desk has the moment when it is in the file of Doctor. */
      const keepWith = async (shows: string[], where: string) => {
        await keepThis(page);
        marked.push({ shows, where });
        await afterFile(resultsFile, () => (existsSync(resultsFile) ? readFileSync(resultsFile, "utf8") : "").split('"plays":').length - 1, `Keep this ${where}`).toBe(marked.length);
      };

      // The open song of deck 1 holds its cue while its deck stands and no other show gives light.
      await report({ crossfader: 0, "deck 1 play": "off", ...bothPlaces() });
      await outputIs(showsAt(0, A_AT, null), "while deck 1 stands and only the open song can give light");
      await deskReads(page, [100, 0], "while deck 1 stands and only the open song can give light");
      await keepWith([showA], "with the show of deck 2 at the level 0");
      await report({ crossfader: 0.5, ...bothPlaces() });
      await outputIs(showsAt(0.5, null, B_AT), "while deck 1 stands and the show of deck 2 gives light");
      await deskReads(page, [null, 100], "while deck 1 stands and the show of deck 2 gives light");
      await keepWith([showB], "while deck 1 stands");
      await report({ "deck 1 play": "on", ...bothPlaces() });
      await outputIs(showsAt(0.5, A_AT, B_AT), "after deck 1 plays again");

      // Cola opens, and then Deep Control, which no deck has. No frame is without one of the shows, and the show B keeps the colour.
      const opens = await clock.now();
      for (const [title, deck] of [[TAG_TITLES[1], 2], [TAG_TITLES[0], 1], [TAG_TITLES[1], 2], [TAG_TITLES[2], null]] as const) {
        const before = seen.length;
        await songsOf(page).nth(placeOf(title)).click();
        await expect(openSongOf(page).locator("strong")).toHaveText(title);
        const opened = seen.slice(before).filter(({ song }) => song === placeOf(title));
        expect(opened, `the page gets pictures with ${title}`).not.toEqual([]);
        expect(opened.filter(({ follows }) => (follows?.deck ?? null) !== deck), `the pictures with ${title} and the deck of another song`).toEqual([]);
        await report(bothPlaces());
        await outputIs(showsAt(0.5, A_AT, B_AT), `while ${title} is the open song`);
      }
      const sharedOf = (lit: Lit): Lit => Object.fromEntries(Object.entries(lit).filter(([channel]) => !(channel in ownLights(lit))));
      const while2Open = changesAfter(frames(), device, opens).map(({ lit }) => lit);
      expect(while2Open.filter((lit) => !lit["1/27"] || !lit["1/36"] || channelsApart(sharedOf(lit), sharedOf(showsAt(0.5, A_AT, B_AT))).length > 0), "the frames that lose a show while a song opens").toEqual([]);

      // Neither song of the decks is open. At each place of the crossfader Decks, Running and Why name what the output has: the higher intensity 1/6 and the later colour 1/18 of the Mover can have 2 songs.
      const a = { song: TAG_TITLES[0], look: 1, cue: 1 };
      const b = { song: TAG_TITLES[1], look: 2, cue: 6 };
      const fixtures: Record<string, string> = { "1/6": "Mover", "1/18": "Mover", "1/27": "UV wash", "1/36": "Ball" };
      const names: Record<string, string> = { "1/6": "Spot: Dimmer", "1/18": "Blue", "1/27": "Dimmer", "1/36": "Master Dimmer" };
      /** WHY-SOURCES: the line for the show of deck 1 or deck 2 at the level `level` in %. The cue stack of a song link plays from the start of the song. */
      const deckLine = (deck: 1 | 2, level: number, reason: string) => {
        const { song, look, cue } = deck === 1 ? a : b;
        return partLine(song, `Deck ${deck}, Show ${level} %, This song, Whole song, Cue stack ${look}, Cue ${cue}`, reason, deck === 1 ? A_AT : B_AT);
      };
      const { highest, show: shows, only } = REASON;
      /** The sources of each channel. A show at the level 0 has no line. */
      const sources: Record<number, Record<string, Source[]>> = {
        0: { "1/27": [deckLine(1, 100, only.wins), HOME_BELOW], "1/36": [HOME_ALONE] },
        0.25: { "1/6": [deckLine(1, 100, highest.wins), deckLine(2, 50, highest.loses), HOME_BELOW], "1/18": [deckLine(2, 50, shows.wins), deckLine(1, 100, shows.loses), HOME_BELOW] },
        1: { "1/27": [HOME_ALONE], "1/36": [deckLine(2, 100, only.wins), HOME_BELOW] },
        0.5: { "1/27": [deckLine(1, 100, only.wins), HOME_BELOW], "1/36": [deckLine(2, 100, only.wins), HOME_BELOW], "1/6": [deckLine(2, 100, highest.wins), deckLine(1, 100, highest.loses), HOME_BELOW] },
      };
      const places: [crossfader: number, levels: number[], channels: Record<string, typeof a | null>][] = [
        [0, [100, 0], { "1/27": a, "1/36": null }],
        [0.25, [100, 50], { "1/6": a, "1/18": b }],
        [1, [0, 100], { "1/27": null, "1/36": b }],
        [0.5, [100, 100], { "1/27": a, "1/36": b, "1/6": b }],
      ];
      for (const [crossfader, levels, channels] of places) {
        const where = `at the crossfader ${crossfader}`;
        await showSongLayout(page);
        await report({ crossfader, ...bothPlaces() });
        await outputIs(showsAt(crossfader, A_AT, B_AT), where);
        await deskReads(page, levels, where);
        for (const [channel, show] of Object.entries(channels)) {
          await whyNames(page, channel, fixtures[channel], show, where);
          await expectSources(page, clock, names[channel], sources[crossfader][channel]);
        }
      }

      // Update and Add to cue find the cue of each show below the programmer, and the cues take the values.
      await useLayout(page, "Programmer");
      const programmer = programmerOf(page);
      for (const name of ["UV wash", "Ball"]) await selectFixture(programmer.getByRole("button", { name, exact: true }));
      await faderTo(programmer.getByRole("slider", { name: "Intensity", exact: true }), 40);
      const held = { "1/27": 102, "1/36": 102 };
      await ownLightsAre(held, "with the UV wash and the Ball at 40 % in the programmer");
      await report(bothPlaces());
      await programmer.getByRole("button", { name: "Update", exact: true }).click();
      const updates = programmer.getByRole("region", { name: "Update", exact: true });
      const adds = page.getByRole("combobox", { name: /^Add to cue/ });
      await expect(updates.getByRole("listitem").filter({ hasNot: adds })).toHaveText(["Cue stack 1, Cue 1", "Cue stack 2, Cue 6"]);
      const loose = updates.getByRole("listitem").filter({ has: adds });
      await loose.getByRole("combobox").click();
      await expect(loose.getByRole("option")).toHaveText(["Cue stack 1, Cue 1", "Cue stack 2, Cue 6"]);
      await page.keyboard.press("Escape");
      // The open list follows the shows: at the level 0 the cue of deck 1 controls nothing, and deck 2 goes to its next cue.
      const [ofCues, looseLines] = [updates.getByRole("listitem").filter({ hasNot: adds }), updates.getByRole("listitem").filter({ has: adds })];
      await report({ crossfader: 1, ...bothPlaces() });
      await expect(ofCues, "the open list at the end of deck 2").toHaveText(["Cue stack 2, Cue 6"]);
      await expect(looseLines).toContainText("UV wash");
      await report({ ...placeNow(1), "deck 2 get_time elapsed absolute": B_AT + CUE_SPAN });
      await expect(ofCues, "the open list at the next cue of deck 2").toHaveText(["Cue stack 2, Cue 7"]);
      await report({ crossfader: 0.5, ...bothPlaces() });
      await expect(ofCues, "the open list with both shows again").toHaveText(["Cue stack 1, Cue 1", "Cue stack 2, Cue 6"]);
      await loose.getByRole("combobox").click();
      await loose.getByRole("option", { name: "Cue stack 2, Cue 6", exact: true }).click();
      await updates.getByRole("button", { name: "Confirm", exact: true }).click();
      await expect(updates).toHaveCount(0);
      await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
      await report(bothPlaces());
      await ownLightsAre(held, "after Update and Release: the cue of each show has the value");
      await pressUndo(page);
      await report(bothPlaces());
      await ownLightsAre(showsAt(0.5, A_AT, B_AT), "after Undo of Update");
      await showSongLayout(page);

      await pickSongLink(page, 2, "No cue stack");
      await report(bothPlaces());
      await outputIs(showsAt(0.5, A_AT, null), "with No cue stack for Cola");
      await deskReads(page, [100, null], "with No cue stack for Cola");
      await pressUndo(page);
      await report(bothPlaces());
      await outputIs(showsAt(0.5, A_AT, B_AT), "after Undo");
      await deskReads(page, [100, 100], "after Undo");

      // While PERFORM is off the decks play on. PERFORM shows each show at the place of its deck, with no new report.
      await keepWith([showA, showB], "while both shows give light");
      await pressPerform(page, false);
      await outputIs(REST, "with PERFORM off, while the open song has no show");
      await deskReads(page, [null, null], "with PERFORM off");
      await report(bothPlaces());
      await outputIs(REST, "with PERFORM off, after the decks report their places");
      // STATE-DESIGN: Doctor asks for each moment of Keep this only now, and it names the shows that gave light.
      await doctor.open();
      for (const { shows, where } of marked) {
        await doctor.later.getByRole("button", { name: /You pressed Keep this$/ }).first().click();
        const played = doctor.view.getByText(/^It played: /);
        await expect(played).toHaveCount(1);
        const text = await played.innerText();
        expect.soft([showA, showB].filter((show) => text.includes(show)), `the shows that Doctor names for Keep this ${where}`).toEqual(shows);
        await press(doctor.mark, "Late");
        await expect(doctor.mark).toHaveCount(0);
      }
      await showSongLayout(page);
      await pressPerform(page, true);
      await clock.advance(STEP);
      await ownLightsAre(showsAt(0.5, A_AT, B_AT), "with PERFORM on again");
      await deskReads(page, [100, 100], "with PERFORM on again");

      // Reveal, as the show file has it: the deck that stops ends its show. The level of the other show follows its side.
      await report({ "deck 1 play": "off", ...placeNow(2) });
      await outputIs(showsAt(0.5, null, B_AT), "after deck 1 stops");
      await deskReads(page, [null, 100], "after deck 1 stops");
      await report({ crossfader: 0 });
      await outputIs(REST, "with the crossfader at the end of deck 1, which stands");
      await deskReads(page, [null, 0], "with the crossfader at the end of deck 1, which stands");
      await report({ crossfader: 0.5, "deck 1 play": "on", ...bothPlaces() });
      await ownLightsAre(showsAt(0.5, A_AT, B_AT), "after deck 1 plays again");

      // Deck 2 loads Deep Control, which has no link. The show of Cola ends at once, before the desk knows the new song.
      await report({ "deck 2 get_filepath": join(more, DEEP_CONTROL), ...placeNow(1) });
      await outputIs(showsAt(0.5, A_AT, null), "after deck 2 loads another song");
      await deckSays(page, 2, "Open song", "after deck 2 loads Deep Control");
      await report({ "deck 2 play": "on", ...bothPlaces() });
      await outputIs(showsAt(0.5, A_AT, null), "while deck 2 plays a song with no link");
      await deskReads(page, [100, null], "while deck 2 plays a song with no link");

      // The same song on 2 decks is 1 show on the master deck, which is deck 1: only its line has a level.
      await report({ "deck 2 get_filepath": testInfo.outputPath("decks", "one.mp3") });
      await deckSays(page, 2, "In the Song list", "after deck 2 loads the song of deck 1");
      await report({ "deck 2 play": "on", ...bothPlaces() });
      await outputIs(showsAt(0.5, A_AT, null), "with the same song on 2 decks");
      await deskReads(page, [100, null], "with the same song on 2 decks");

      await report({ "deck 2 get_filepath": testInfo.outputPath("songs", COLA) });
      await deckSays(page, 2, "In the Song list", "after deck 2 loads Cola again");
      await report({ "deck 2 play": "on", ...bothPlaces() });
      await ownLightsAre(showsAt(0.5, A_AT, B_AT), "after deck 2 plays Cola again");

      // Stay: the deck that stops holds its cue, and the other show goes on.
      expect(await send(engine, { SetOtherEnd: { other_end: "Stay" } } as never)).toBe("Accepted");
      await report(bothPlaces());
      await report({ "deck 1 play": "off" });
      await report({ "deck 2 get_time elapsed absolute": B_AT + 3 * CUE_SPAN });
      await clock.advance(2 * CUE_SPAN);
      await ownLightsAre(showsAt(0.5, A_AT, B_AT + 5 * CUE_SPAN), "with Stay, 2 cues after deck 1 stops");
      await deskReads(page, [100, 100], "with Stay, after deck 1 stops");

      // After the eject of deck 1 its show holds on no deck.
      await report({ "deck 1 loaded": "off", "deck 1 get_filepath": "" });
      await ownLightsAre(showsAt(0.5, A_AT, B_AT + 5 * CUE_SPAN), "with Stay, after the eject of deck 1");
      await decksSayLevels(page, [null, 100], "after the eject of deck 1");
      await runningHas(page, [{ look: 1, deck: null }, { look: 2, deck: 2, level: 100 }], "after the eject of deck 1");

      // A show has the number of the deck with its song, and not of its side: deck 3 is on the side of deck 1.
      await report({ "deck 3 get_filepath": testInfo.outputPath("decks", "one.mp3"), "deck 3 loaded": "on", "deck 3 get_pitch_value": 100, "deck 3 play": "on", "deck 3 get_time elapsed absolute": A_AT });
      await ownLightsAre(showsAt(0.5, A_AT, B_AT + 5 * CUE_SPAN), "with the song of deck 1 on deck 3");
      await decksSayLevels(page, [null, 100, 100], "with the song of deck 1 on deck 3");
      await runningHas(page, [{ look: 1, deck: 3, level: 100 }, { look: 2, deck: 2, level: 100 }], "with the song of deck 1 on deck 3");
      await report({ "deck 3 get_filepath": "", "deck 3 loaded": "off", "deck 3 play": "off" });
      await report({ "deck 1 loaded": "on", "deck 1 get_filepath": testInfo.outputPath("decks", "one.mp3") });
      await deckSays(page, 1, "In the Song list", "after deck 1 loads its song again");

      // Each show that has no room starts when cue stacks end, with no other press and no new song.
      await pressPerform(page, false);
      const started = [];
      for (const look of FILLERS) started.push(await send(engine, { StartStack: { stack: look } }));
      const plays = started.map((reply) => (reply as { Started: { play: PlayId } }).Started.play);
      await pressPerform(page, true);
      await report({ "deck 1 play": "on", ...bothPlaces() });
      const noRoom = (deck: number) => deckLineOf(page, deck).getByText("The show of the song does not play. All playback slots are in use.");
      for (const deck of [1, 2]) await expect(noRoom(deck), `deck ${deck} while 31 cue stacks play`).toBeVisible();
      await ownLightsAre(REST, "while no show of a deck has room");
      await decksSayLevels(page, [null, null], "while no show of a deck has room");
      for (const play of plays.slice(0, 4)) expect(await send(engine, { StopPlay: { play } })).toBe("Accepted");
      await report(bothPlaces());
      await ownLightsAre(showsAt(0.5, A_AT, B_AT), "after 4 cue stacks end");
      for (const deck of [1, 2]) await expect(noRoom(deck), `deck ${deck} after 4 cue stacks end`).toHaveCount(0);
      await decksSayLevels(page, [100, 100], "after 4 cue stacks end");

      // The take of Purple Hat plays, and only its deck has a show. In the Fade in after each Go the light starts from what the cues before it gave, at the level of the show.
      await pickSongLink(page, 2, "No cue stack");
      await songsOf(page).nth(purple).click();
      await timelineOf(page).getByRole("radiogroup", { name: "Take", exact: true }).getByRole("radio", { name: "Take 1", exact: true }).click();
      for (const [at, percent] of [[45_200, 100], [60_200, 60], [75_200, 70]]) {
        for (const crossfader of [0.25, 0.75, 1]) {
          await report({ crossfader, "deck 1 get_time elapsed absolute": at - ++back });
          const byte = Math.round(2.55 * percent * LEVELS[crossfader].a);
          const goLights = async () => { const lit = await litAt(engine); return Object.fromEntries(["1/27", "1/36", "1/81"].map((channel) => [channel, lit[channel] ?? 0])); };
          await afterEngine(async () => channelsApart(await goLights(), { "1/27": byte, "1/36": byte, "1/81": byte }), { message: `the UV wash, the Ball and the Strobe at ${at} ms of the take, at the crossfader ${crossfader}` }).toEqual([]);
        }
      }
    });
  });

  test.describe("the sound of the song", () => {
    // In virtual time the Playhead stands between 2 advances and the sound runs. So a sound that moves the Playhead shows, and a sound that does not follow it shows too.
    test.use({ clockMode: "virtual" });

    test("@SONG-PLAY-AUDIO While PERFORM is off, the operator hears the open song at the Playhead: Play, Pause and Jump take the sound with them, and the output keeps the cue of the place", async ({ engine, page, context, clock, network }, testInfo) => {
      test.slow();
      const folder = testInfo.outputPath("songs");
      mkdirSync(folder, { recursive: true });
      for (const name of [PURPLE_HAT, COLA, DEEP_CONTROL]) copyFileSync(join(MUSIC, name), join(folder, name));
      // Each page of the test can load only what the window of the app can load. Chromium holds a page that comes from the test for a page of the internet, so it needs the permission to reach the engine.
      await context.grantPermissions(["local-network-access"]);
      const { csp } = JSON.parse(readFileSync("shell/tauri.conf.json", "utf8")).app.security as { csp: string };
      await context.route(({ pathname }) => pathname === "/", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": csp } });
      });
      const faults: string[] = [];
      page.on("pageerror", (error) => faults.push(error.message));

      const device = await network.plug("Strip");
      expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
      await openSongs(page, engine);
      await addFolder(engine, folder);
      await expect(songsOf(page)).toHaveCount(3);
      const songs = (await query(engine)).songs as unknown as { title: string; hash: string; length: number }[];
      const [purple, cola, deep] = TAG_TITLES.map((title) => songs.findIndex((song) => song.title === title));
      const song = (at: number) => `http://${engine}/song/${songs[at].hash}`;
      const outputIs = (lit: Lit, where: string) => afterEngine(() => litAt(engine), { message: `the output ${where}` }).toEqual(lit);

      // A song opens and the operator types a place: no sound before Play.
      await songsOf(page).nth(purple).click();
      await expect(openSongOf(page).locator("strong")).toHaveText(songs[purple].title);
      expect(await soundOf(page).count(), "the page has the sound of the open song").toBe(1);
      await soundHolds(page, engine, "after the song opens");
      await jumpTo(page, BETWEEN_1_AND_2);
      await afterEngine(() => playheadAt(engine)).toBe(BETWEEN_1_AND_2);
      await soundHolds(page, engine, "after Jump with no Play");
      const other = await context.newPage();
      await openSongs(other, engine);

      // Play: the sound starts at the Playhead, in the page with the press only. It does not move the Playhead.
      await pressTransport(page, "Play");
      const start = await playheadAt(engine);
      await hearsSong(page, "after Play", start);
      await expect(soundOf(page), "the sound comes from the engine").toHaveJSProperty("currentSrc", song(purple));
      await expect(soundOf(other), "a page with no press on Play plays no sound").toHaveJSProperty("paused", true);
      expect(await playheadAt(engine), "the sound does not move the Playhead").toBe(start);
      await outputIs(CUE_1.lit, "at Cue 1");

      // The Playhead leads: it runs for a minute of the engine time, and the sound goes to it and leaves out the part between.
      const minute = 60_000;
      await clock.advance(minute);
      await hearsSong(page, "after the Playhead ran", await playheadAt(engine));
      const heard = await soundOf(page).evaluate((audio: HTMLAudioElement) => Array.from({ length: audio.played.length }, (_, at) => [audio.played.start(at) * 1000, audio.played.end(at) * 1000]));
      expect(heard.filter(([from, to]) => from < start + minute / 2 && start + minute / 2 < to), "the sound went to the Playhead and did not play the part between").toEqual([]);
      await outputIs(CUE_3.lit, "after Cue 3");

      // The operator works in another layout: the song sounds on.
      await useLayout(page, "Stage");
      await hearsSong(page, "in the layout Stage", await playheadAt(engine));
      await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
      await expect(songListOf(page)).toBeVisible();

      // Jump while the song sounds, forward and back.
      await jumpTo(page, 2 * minute);
      await afterEngine(() => playheadAt(engine)).toBe(2 * minute);
      await hearsSong(page, "after Jump forward", 2 * minute);
      await outputIs(CUE_3.lit, "after Jump forward");
      await jumpTo(page, BETWEEN_1_AND_2);
      await afterEngine(() => playheadAt(engine)).toBe(BETWEEN_1_AND_2);
      await hearsSong(page, "after Jump back", BETWEEN_1_AND_2, 2 * minute);
      await outputIs(CUE_1.lit, "after Jump back");

      // The sound is a small way from the Playhead: it plays faster or slower, with no step, until it comes past the Playhead.
      for (const [ahead, sign] of [[-100, 1], [-20, 1], [10, 0], [100, -1], [20, -1], [-10, 0]]) {
        expect(Math.sign((await speedAt(page, engine, clock, ahead)) - 1), `the sound is ${ahead} ms after the Playhead: 1 is faster, -1 is slower, 0 is the speed of the song`).toBe(sign);
      }
      await soundOf(page).evaluate((audio: HTMLAudioElement) => void Reflect.deleteProperty(audio, "currentTime"));

      // Pause holds the sound at the Playhead, also directly after Play, and Jump moves it there.
      await pressTransport(page, "Pause");
      await soundHolds(page, engine, "after Pause");
      await outputIs(CUE_1.lit, "after Pause");
      for (const name of ["Play", "Pause"]) await openSongOf(page).getByRole("button", { name, exact: true }).click();
      await afterEngine(async () => (await query(engine)).open_song.runs).toBe(false);
      await soundHolds(page, engine, "after Play and Pause in quick order");
      await expect(songListOf(page).getByRole("alert"), "Pause directly after Play is no failure").toHaveCount(0);
      await jumpTo(page, BETWEEN_2_AND_3);
      await afterEngine(() => playheadAt(engine)).toBe(BETWEEN_2_AND_3);
      await soundHolds(page, engine, "after Jump while the Playhead holds");
      await outputIs(CUE_2.lit, "after Jump while the Playhead holds");

      // The other page gets the next Play, so only it sounds, also when the operator then presses Play in this page.
      await pressTransport(other, "Play");
      await hearsSong(other, "after Play in the other page", BETWEEN_2_AND_3);
      await expect(openSongOf(page).getByRole("button", { name: "Play", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(soundOf(page), "the page with the Play before it plays no sound").toHaveJSProperty("paused", true);
      await expect(soundOf(page), "the sound of this page is at its place").toHaveJSProperty("seeking", false);
      await pressTransport(page, "Play");
      await settled(page);
      await soundHolds(page, engine, "after Play in this page while the other page plays the song");
      await hearsSong(other, "after Play in both pages", BETWEEN_2_AND_3);
      await pressTransport(other, "Pause");
      await soundHolds(other, engine, "after Pause in the other page");
      await other.close();

      // PERFORM on: VirtualDJ plays the song, so the desk plays no sound and Play starts none. PERFORM off alone starts none.
      await pressTransport(page, "Play");
      await hearsSong(page, "before PERFORM", BETWEEN_2_AND_3);
      await pressPerform(page, true);
      await soundHolds(page, engine, "with PERFORM on");
      await pressWhilePerform(page, "Play", BETWEEN_2_AND_3);
      await expect(reasonOf(page).first()).toBeVisible();
      await soundHolds(page, engine, "after a press on Play with PERFORM on");
      await outputIs(CUE_2.lit, "with PERFORM on");
      await pressPerform(page, false);
      await soundHolds(page, engine, "with PERFORM off again");
      await pressTransport(page, "Play");
      await hearsSong(page, "after Play with PERFORM off again", BETWEEN_2_AND_3);
      await outputIs(CUE_2.lit, "after Play with PERFORM off again");

      // The song ends while the Playhead runs on: the sound does not start again. A jump back takes it from there.
      const last = Math.floor(songs[purple].length / 1000) * 1000;
      await jumpTo(page, last);
      await afterEngine(() => playheadAt(engine)).toBe(last);
      for (const where of ["at the end of the song", "after the end of the song"]) {
        await clock.advance(CUE_2_TO_3);
        await afterEngine(() => playheadAt(engine)).toBeGreaterThan(songs[purple].length);
        await expect(soundOf(page), `${where}, the page plays no sound`).toHaveJSProperty("paused", true);
        expect(await soundOf(page).evaluate((audio: HTMLAudioElement) => Math.round(audio.currentTime * 1000)), `${where}, the sound stays at the end`).toBeGreaterThanOrEqual(last);
      }
      await outputIs(CUE_3.lit, "after the end of the song");
      await jumpTo(page, BETWEEN_1_AND_2);
      await hearsSong(page, "after Jump back from the end", BETWEEN_1_AND_2, last);
      await outputIs(CUE_1.lit, "after Jump back from the end");
      expect(await soundOf(page).evaluate((audio: HTMLAudioElement) => Math.round(audio.played.start(0) * 1000)), "the page never played the start of the song, where the Playhead never ran").toBeGreaterThanOrEqual(BETWEEN_1_AND_2);

      // Another song opens at its start and holds, and its sound takes the place of the sound before it.
      await songsOf(page).nth(cola).click();
      await expect(openSongOf(page).locator("strong")).toHaveText(songs[cola].title);
      await soundHolds(page, engine, "after another song opens");
      await pressTransport(page, "Play");
      await hearsSong(page, "after Play of another song", 0);
      await expect(soundOf(page), "the sound is the sound of the other song").toHaveJSProperty("currentSrc", song(cola));

      // The file of a song is gone: the operator reads why no sound comes, and the Playhead runs.
      expect(faults, "the page has no fault until now").toEqual([]);
      rmSync(join(folder, DEEP_CONTROL));
      await songsOf(page).nth(deep).click();
      await expect(openSongOf(page).locator("strong")).toHaveText(songs[deep].title);
      await pressTransport(page, "Play");
      await expect(songListOf(page).getByRole("alert")).toHaveText(NO_SOUND);
      const held = await playheadAt(engine);
      await clock.advance(CUE_1.time);
      await afterEngine(() => playheadAt(engine), { message: "the Playhead runs with no sound" }).toBeGreaterThan(held);
      expect(faults, "a song with no file is no fault of the page").toEqual([]);

      // The engine gives the file of a song in full or in one part, as the window of the app asks for it.
      const file = readFileSync(join(folder, PURPLE_HAT));
      const size = file.length;
      const parts: [range: string | undefined, status: number, contentRange: string | null, bytes: Buffer | undefined][] = [
        [undefined, 200, null, file],
        ["bytes=0-1", 206, `bytes 0-1/${size}`, file.subarray(0, 2)],
        [`bytes=${size - 100}-`, 206, `bytes ${size - 100}-${size - 1}/${size}`, file.subarray(size - 100)],
        ["bytes=-100", 206, `bytes ${size - 100}-${size - 1}/${size}`, file.subarray(size - 100)],
        [`bytes=100-${size + 100}`, 206, `bytes 100-${size - 1}/${size}`, file.subarray(100)],
        [`bytes=${size}-`, 416, `bytes */${size}`, undefined],
      ];
      for (const [range, status, contentRange, bytes] of parts) {
        const reply = await fetch(song(purple), { headers: range === undefined ? {} : { range } });
        const got = Buffer.from(await reply.arrayBuffer());
        expect([reply.status, reply.headers.get("content-range")], `the engine answers the range ${range}`).toEqual([status, contentRange]);
        if (bytes === undefined) continue;
        expect([reply.headers.get("content-type"), reply.headers.get("accept-ranges")], `the engine says what it sends for the range ${range}`).toEqual(["audio/mpeg", "bytes"]);
        expect(got.equals(bytes), `the bytes of the range ${range} are the bytes of the file`).toBe(true);
      }
      for (const [what, address] of [["a song that has no file", song(deep)], ["a song that the desk does not know", song(purple).replace(songs[purple].hash, "0".repeat(64))], ["a text that is no audio hash", song(purple).replace(songs[purple].hash, "song")]]) {
        const reply = await fetch(address);
        await reply.arrayBuffer();
        expect(reply.status, `the engine has no file for ${what}`).toBe(404);
      }
    });
  });

  // SONG-RUN (DESIGN 3.4): 4 minutes of a song with its sound and a script that shows a peak on each beat, in 2 engines.
  // The Tempo source is Audio, and the sound comes later than the song: the light stays on the grid of the song, and the trace of each beat of the sound leads to this grid.
  test.describe("a whole song", () => {
    // In virtual time 4 minutes of a song need no 4 minutes.
    test.use({ clockMode: "virtual", sessionLogs: async ({}, use, testInfo) => use(testInfo.outputPath("session-logs")) });

    const INPUT = "BlackHole 2ch";
    /** How much later than the song its sound comes, in ms: far from each beat of the song. */
    const LATER = 100;
    /** The part of the run with a trace of each beat of the sound, in ms. The records of more time have no room. */
    const TRACED = 10_000;
    const LINE = "LED Matrix line 1";
    const RUN_MS = 240_000;
    /** The first beat of the song in ms, which is no whole number of beats after its start, and the time between 2 beats. The desk takes 12 ms off the first beat of the analysis. */
    const [FIRST_BEAT, BEAT] = [1250, 500];
    /** How long the sound of `clickTrack` is, in ms. */
    const CLICKS_MS = 30_000;
    /** The colour of each beat of a bar: Red is full in all, so its level tells the beat, and Green and Blue tell which beat it is. */
    const COLOURS = [[100, 0, 0], [100, 100, 0], [100, 0, 100], [100, 50, 50]].map(([red, green, blue]) => ({ red, green, blue }));

    test("@SONG-RUN @FX-2D A song of 4 minutes plays with its sound and a script: Red peaks at most 35 ms after each beat, also when the first beat of the song is between 2 beats from its start, no frame is lost, and a second engine gives equal frames", async ({ engine, page, network, reopen, check, songData, sessionLogs }, testInfo) => {
      test.slow();
      const folder = testInfo.outputPath("songs");
      mkdirSync(folder, { recursive: true });
      copyFileSync(join(MUSIC, PURPLE_HAT), join(folder, PURPLE_HAT));
      await addFolder(engine, folder);
      const [{ path, title, hash, length }] = (await query(engine)).songs as unknown as { path: string; title: string; hash: string; length: number }[];
      expect(length, "the song is longer than the run").toBeGreaterThan(RUN_MS + FIRST_BEAT + BEAT);
      const id = "0000000000000001";
      const analysisFolder = join(songData!, "QLC+", "edm-analysis");
      writeNew(join(analysisFolder, "final", `${id}.json`), analysisOf(length / 1000, undefined, [["drop", 0, 93]]).replace('"first_downbeat":1.012', `"first_downbeat":${(FIRST_BEAT + 12) / 1000}`));
      writeNew(join(analysisFolder, "index.json"), JSON.stringify({ [id]: { path, title, duration: length / 1000 } }));

      const script = { ...SCRIPT_FX, kind: { Script: { ...SCRIPT_FX.kind.Script, file: "audiobeatcolors.js", colours: COLOURS } } };
      const show = phaseShow(testInfo.outputPath("whole-song.bossylights"), [], {
        groups: [{ name: script.group, members: [{ Fixture: { fixture: LINE_1 } }] }],
        looks: [{ look: 1, name: "Cue stack 1", cue: { entries: [], fx: [script], fade_in: 0, hold: 1, note: "" } }],
        phases: [{ label: "Drop", cue_stacks: [1], hit: [] }],
        songs: [{ path, title, hash, length }],
      });

      /** Plays the song from its start for `RUN_MS` in a new engine, and gives the channels of each frame from Play on. */
      const run = async () => {
        const { engine, clock, recording } = await reopen(show);
        const log = (choice: "Off" | "Traces") => request(engine, { SessionLog: { Choice: choice } });
        const hears = async () => (await query(engine)).audio_input.state;
        const leds = await network.plug("Lines");
        expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: leds.address, color: "Rgbw" } }, universes: { first: 2, count: 1 }, rate: "60" } })).toBe("Accepted");
        await listInputs(engine, clock, [INPUT]);
        await openSongs(page, engine);
        await pickInput(page, INPUT);
        expect(await send(engine, { SetTempoSource: { source: "Audio" } })).toBe("Accepted");
        await openSongs(page, engine);
        await afterPicture(engine, (picture) => phaseCountIn(picture, 0)).toBe(1);
        await songsOf(page).nth(0).click();
        await expect(playOf(page)).toBeVisible();
        expect(await playheadAt(engine), "the song is at its start").toBe(0);
        expect(new Set((await sent(engine, OUTPUT)).bytes), "no light before Play").toEqual(new Set([0]));
        expect(await hears(), "the input has no sound before Play").toBe("Silent");
        const earlier = logsIn(sessionLogs!);
        expect(await log("Traces")).toBe("Accepted");

        const before = await clock.now();
        await pressTransport(page, "Play");
        await recording.mark();
        const start = (await clock.now()) - (await playheadAt(engine));
        const beatAt = (n: number) => start + FIRST_BEAT + n * BEAT;
        // The first click of the sound belongs to the first beat of the song, and each sound goes on where the one before it ends.
        const first = beatAt(0) + LATER - clickAt(0, 0);
        for (let at = 0; at < RUN_MS; at += CLICKS_MS) await giveSamples(engine, clickTrack(), first + at, 1);
        await clock.advance(TRACED);
        expect(await hears(), "the engine hears the sound").toBe("Sound");
        expect(await log("Off")).toBe("Accepted");
        await clock.advance(RUN_MS - TRACED);
        expect(await hears(), "the engine hears the last sound").toBe("Sound");
        const [file, ...others] = logsIn(sessionLogs!).filter((name) => !earlier.includes(name));
        expect(others, "one file for the run").toEqual([]);
        const heard = linesOf(readFileSync(join(sessionLogs!, file), "utf8")).flatMap(({ beat }) => beat ?? []);
        const clicks = Array.from({ length: Math.floor((TRACED - FIRST_BEAT) / BEAT) }, (_, n) => clickAt(first, n));
        for (const click of clicks.slice(4, -1)) {
          const own = heard.filter(({ at }) => Math.abs(at / 1e6 - click) < BEAT / 4);
          expect(own, `one beat of the sound for the click at ${click}`).toHaveLength(1);
          const offGrid = own.map(({ step }) => Math.round((step / 1e6 - beatAt(0)) % BEAT) % BEAT);
          expect(offGrid, `the beat of the click at ${click} leads to a beat of the song, where the script steps`).toEqual([0]);
        }

        const read = recording.read();
        const beats = Array.from({ length: Math.floor((RUN_MS - FIRST_BEAT) / BEAT) }, (_, n) => beatAt(n));
        check(expectPeaksOnBeats(read, { fixture: LINE, channel: "Red", beats, late: 35 }));
        check(expectNoDroppedFrames(read, { fixture: LINE, channel: "Red", from: beatAt(0), to: beats.at(-1)! }));
        const played = read.frames.filter((frame) => frame.device === leds.name && timeOf(frame) > before);
        const colourAt = (n: number) => played.find((frame) => timeOf(frame) > beatAt(n) + BEAT / 4)!.channels.slice(1, 3);
        expect(colourAt(1), "beat 2 has another colour than beat 1").not.toEqual(colourAt(0));
        return played.map(({ channels }) => channels);
      };
      const [one, two] = [await run(), await run()];
      expect(two.length, "the frames of the second run").toBe(one.length);
      const differs = two.findIndex((channels, at) => !isDeepStrictEqual(channels, one[at]));
      expect({ frame: differs, one: one[differs], two: two[differs] }, "the first frame that is not equal in the 2 runs").toEqual({ frame: -1, one: undefined, two: undefined });
    });
  });

  // TIMELINE-VIEW (plan PHASE-EDIT and SONG-SHOW-CUES, "One timeline"): one time scale with the rows Whole song, Time and Bar, Phases and Cues and one Playhead.
  test.describe("the timeline", () => {
    /** A song of 2 hours that the show file has in its Song list, and that has no file. The test adds Purple Hat from a folder. */
    const LONG_SET = { title: "Long set", hash: "11".repeat(32), length: 2 * 60 * 60 * 1000 };
    test.use({
      show: async ({}, use, testInfo) => {
        const show = testInfo.outputPath("garage.bossylights");
        const songs = [{ path: testInfo.outputPath("long-set.mp3"), ...LONG_SET }];
        writeFileSync(show, JSON.stringify({ ...JSON.parse(readFileSync(GARAGE, "utf8")), songs, song_shows: [songShowOf(PURPLE_HASH)] }));
        await use(show);
      },
    });

    test("@TIMELINE-VIEW @PHASE-EDIT The operator sees the open song on the Timeline over the other views: a press selects a phase or a cue, and a press on the time moves the Playhead. Control with the wheel zooms, two fingers scroll, and F shows the whole song. The toggle Detail and the key E show what each source says: the phases of the analysis and of Musicky, the events, the energy and the stems of each bar, and a correction of the operator changes the phases and no source", async ({ engine, page, clock, network, songData }, testInfo) => {
      test.slow();
      const folder = testInfo.outputPath("songs");
      mkdirSync(folder, { recursive: true });
      copyFileSync(join(MUSIC, PURPLE_HAT), join(folder, PURPLE_HAT));
      const device = await network.plug("Strip");
      expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
      const waveformReads: string[] = [];
      page.on("request", (request) => {
        if (request.url().endsWith("/waveform")) waveformReads.push(request.url());
      });
      await openSongs(page, engine);
      await addFolder(engine, folder);
      await expect(songsOf(page)).toHaveCount(2);

      const timeline = timelineOf(page);
      await expect(timeline, "the layout Song has the view Timeline").toBeVisible();
      // The Timeline goes over the full width, and the other views are under it. Phases has all 5 rows there.
      const [top, songList, phaseTable, execute, running] = await Promise.all(["Timeline", "Song list", "Phases", "Execute", "Running"].map((view) => boxOf(page.locator(`[data-view="${view}"]`))));
      for (const view of [songList, phaseTable, execute]) near(view.y, songList.y, 1, "the Song list, Phases and Execute start under the Timeline");
      expect(top.y + top.height, "the Timeline is over them").toBeLessThanOrEqual(songList.y);
      near(top.x, songList.x, 1, "the Timeline starts with the Song list, at the left");
      near(top.x + top.width, running.x + running.width, 1, "the Timeline ends with Running, at the right");
      near(phaseTable.y + phaseTable.height, running.y + running.height, 1, "Phases goes down to the end of Running");
      expect(top.height, "the Timeline has less height than Phases: 3 of the 8 rows").toBeLessThan(phaseTable.height);
      await expect(timeline.getByText("No song is open. Press a song of the Song list.", { exact: true })).toBeVisible();

      const songs = (await query(engine)).songs as unknown as { title: string; hash: string; length: number }[];
      const [purple, long] = [TAG_TITLES[0], LONG_SET.title].map((title) => songs.findIndex((song) => song.title === title));
      expect(songs[purple].hash, "the audio hash of Purple Hat").toBe(PURPLE_HASH);
      const length = songs[purple].length;
      writeData(songData!, "0000000000000001", songs[purple]);
      writeData(songData!, "0000000000000002", songs[long]);
      writeNew(rawFile(songData!, "0000000000000002"), rawOf(LONG_SET.length / 1000, (bar, bars) => (bar === bars - 1 ? "Vocal" : "Kick")));
      await afterPicture(engine, (picture) => [phaseCountIn(picture, purple), phaseCountIn(picture, long)]).toEqual([3, 3]);
      await songsOf(page).nth(purple).click();
      await expect(openSongOf(page).locator("strong")).toHaveText(TAG_TITLES[0]);

      // The show of the song plays from the first press on Play (A 168). The Playhead then holds at 0:02, in Cue 1.
      await pressTransport(page, "Play");
      await pressTransport(page, "Pause");
      await jumpTo(page, BETWEEN_1_AND_2);
      await afterEngine(() => litAt(engine), { message: "Cue 1 at 0:02" }).toEqual(CUE_1.lit);

      // The whole song: each phase and each cue has its place on one time scale, from the start of the song to its end.
      const [phases, cues] = [rowOf(page, "Phases"), rowOf(page, "Cues")];
      const [intro, drop] = ["Intro", "Drop"].map((name) => blockOf(phases, name));
      const [cue1, cue2, cue3] = [1, 2, 3].map((number) => blockOf(cues, `Cue ${number}`));
      const toggle = timeline.getByRole("button", { name: /^Whole song/ });
      const hint = timeline.getByText("Press a phase or a cue to see its time.", { exact: true });
      await expect(toggle, "the Timeline starts with the whole song").toHaveAttribute("aria-pressed", "true");
      await expect(toggle).toContainText("Key F");
      await expect(hint).toBeVisible();
      const lane = await laneOf(intro, cue3);
      const full = await boxOf(drop);
      near(full.x, lane.x + (3000 / length) * lane.width, 1.5, "the Drop starts at 3 s of the whole song");
      near(full.width, (2000 / length) * lane.width, 1.5, "the Drop is 2 s long");
      const small = await boxOf(rowOf(page, "Whole song").locator('[data-word="Drop"]'));
      near(small.x, full.x, 1.5, "the row Whole song has the start of the Drop at the same place");
      near(small.width, full.width, 1.5, "the row Whole song has the Drop as long as the row Phases");
      const first = await boxOf(cue1);
      near(first.x + first.width, full.x, 1.5, "Cue 1 ends where Cue 2 starts, at 3 s");
      // With no raw analysis the row Waveform says so. When Musicky writes it, the waveform shows in the same place, in the colours of the stems of each bar.
      const waveRow = rowOf(page, "Waveform");
      await expect(waveRow.getByText("No waveform", { exact: true })).toBeVisible();
      const places = [await boxOf(waveRow), await boxOf(phases)];
      writeNew(rawFile(songData!, "0000000000000001"), rawOf(length / 1000, (bar) => (bar < 3 ? (["Kick", undefined, "Vocal"] as const)[bar] : "Bass")));
      // Its bars now start 0.4 ms later, as most beat grids have no bar on a whole ms: the Drop and Cue 2 still start on bar 2.
      // They have a Buildup too, so the check of the layout reads the word on the fill of each phase.
      const final = analysisOf(length / 1000, undefined, [["intro", 0, 90], ["drop", 1, 50], ["breakdown", 2, 88], ["buildup", 3, 88]]).replace('"first_downbeat":1.012', '"first_downbeat":1.0124');
      writeNew(join(songData!, "QLC+", "edm-analysis", "final", "0000000000000001.json"), final);
      await afterPicture(engine, (picture) => (dataIn(picture, purple) as { Read: { phases: { confidence: number }[] } }).Read.phases[0].confidence).toBe(90);
      await drawn(page, clock);
      await expect(waveRow.getByText("No waveform", { exact: true })).toHaveCount(0);
      expect([await boxOf(waveRow), await boxOf(phases)], "the waveform comes, and no row moves").toEqual(places);
      const legend = await legendOf(page);
      await checkStems(page, legend, drop, "of the whole song");
      await expect(drawingOf(page)).toHaveText(DRAWING);
      const drawings = await drawingsOf(page);
      await checkLayout(page, "the Timeline with the whole song");

      // Control with the wheel zooms at the pointer: the time at the pointer stays at its place.
      const time = await middleOf(rowOf(page, "Time and Bar"));
      await zoomAt(page, full.x, time);
      let held = await boxOf(drop);
      near(held.x, full.x, 1.5, "the start of the Drop stays at the pointer");
      expect(held.width, "the Drop gets wider").toBeGreaterThan(full.width);
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      while (held.width < 100) {
        await zoomAt(page, lane.x + 1, time);
        held = await boxOf(drop);
      }
      const sameTime = async (where: string) => {
        const [phase, cue] = [await boxOf(drop), await boxOf(cue2)];
        near(cue.x, phase.x, 1, `${where}, Cue 2 starts where the Drop starts`);
        near(cue.width, phase.width, 1, `${where}, Cue 2 is as long as the Drop`);
      };
      await sameTime("after the zoom");
      await drawn(page, clock);
      await checkStems(page, legend, drop, "after the zoom");
      expect(await drawingsOf(page), "the Load counts each drawing of the waveform").toBeGreaterThan(drawings);
      await expect(rowOf(page, "Time and Bar"), "the time of bar 2").toContainText("0:03");
      near(await playheadX(page), held.x - held.width / 2, 2, "the Playhead is at 0:02");

      // The hand slips from Cue 1 onto Cue 2 before the release: a press that starts on a cue moves no Playhead.
      const cueRow = await middleOf(cues);
      await page.mouse.move(held.x - 4, cueRow);
      await page.mouse.down();
      await page.mouse.move(held.x + 4, cueRow);
      await page.mouse.up();
      await afterEngine(() => playheadAt(engine), { message: "a press that slips from one cue to the next leaves the Playhead" }).toBe(BETWEEN_1_AND_2);

      // A press on a cue or a phase selects it, shows its time, and changes no DMX value.
      for (const [block, other, ...facts] of [[cue2, drop, "2.1"], [drop, cue2, "2.1", "unknown"]] as const) {
        await block.click();
        await expect(block).toHaveAttribute("aria-current", "true");
        await expect(other).not.toHaveAttribute("aria-current", "true");
        await expect(hint).toHaveCount(0);
        for (const text of ["0:03.00", ...facts]) await expect(timeline.getByText(text), "the Timeline shows the selected item in its 3 rows").toBeInViewport({ ratio: 1 });
        await expect(timeline.getByText(/^(New phase at bar|No correction of Bossylights)/), "the Timeline says with no scroll what a label does or why a button is off, also with the Load").toBeInViewport({ ratio: 1 });
        await afterEngine(() => playheadAt(engine), { message: "a press on a block leaves the Playhead" }).toBe(BETWEEN_1_AND_2);
        expect(await litAt(engine), "a press on a block changes no DMX value").toEqual(CUE_1.lit);
      }
      for (const part of [toggle, drop, cue2]) await expect(part).toBeInViewport({ ratio: 1 });
      await checkLayout(page, "the Timeline with a selected phase");

      // Musicky writes the data of another song of the list while a press is down on Cue 2: the press still selects Cue 2, and the desk reads the waveform of the open song no more.
      const reads = waveformReads.length;
      const pressed = await boxOf(cue2);
      await page.mouse.move(pressed.x + pressed.width / 2, cueRow);
      await page.mouse.down();
      writeNew(join(songData!, "QLC+", "edm-analysis", "final", "0000000000000002.json"), analysisOf(LONG_SET.length / 1000).replace('"label":"intro"', '"label":"buildup"'));
      await expect(stripOf(page, long).locator("span").first(), "the Song list shows the new data of the other song").toHaveAttribute("data-word", "Buildup");
      await page.mouse.up();
      await expect(cue2, "the press that was down selects Cue 2").toHaveAttribute("aria-current", "true");
      await afterEngine(() => playheadAt(engine), { message: "the press that was down leaves the Playhead" }).toBe(BETWEEN_1_AND_2);
      expect(waveformReads.length, "the data of another song reads no waveform").toBe(reads);

      // A press on the time moves the Playhead there, and the output changes from Cue 1 to Cue 2.
      const press = held.x + 0.6 * held.width;
      const msPerPx = 2000 / held.width;
      await page.mouse.click(press, time);
      await afterEngine(async () => Math.abs((await playheadAt(engine)) - 4200), { message: "the Playhead is at the pressed time" }).toBeLessThanOrEqual(2 * msPerPx);
      expect(await litAt(engine), "Cue 2 at 0:04").toEqual(CUE_2.lit);
      await expect(playheadOf(page)).toHaveText("0:04");
      near(await playheadX(page), press, 2, "the Playhead is at the pointer");

      // A press on the waveform moves the Playhead as a press on the time does: at 0:06 the output gives Cue 3.
      await page.mouse.click((await scaleOf(drop))(6000), await middleOf(waveformOf(page)));
      await afterEngine(() => litAt(engine), { message: "Cue 3 after a press on the waveform at 0:06" }).toEqual(CUE_3.lit);
      expect(Math.abs((await playheadAt(engine)) - 6000), "the Playhead is at the pressed place of the waveform").toBeLessThanOrEqual(2 * msPerPx);

      // Two fingers scroll: each row moves by the same way, and the scale stays.
      const way = held.width / 4;
      const line = await playheadX(page);
      await wheelAt(page, lane.x + lane.width / 2, time, way, 0);
      const scrolled = await boxOf(drop);
      near(scrolled.x, held.x - way, 1.5, "the Drop moves with two fingers");
      near(scrolled.width, held.width, 1, "the Drop keeps its width");
      near(await playheadX(page), line - way, 1.5, "the Playhead moves with the time");
      await sameTime("after the scroll");

      // A pinch zooms at the pointer too: 2 fingers apart make the Drop wider, and together they make it as wide as before.
      for (const [scales, times] of [[[1.5, 2], 2], [[0.8, 0.5], 1]] as const) {
        await pinchAt(phases, scrolled.x, ...scales);
        const box = await boxOf(drop);
        near(box.x, scrolled.x, 1.5, `the start of the Drop stays at the pinch to ${scales.at(-1)}`);
        near(box.width, times * scrolled.width, 1.5, `the width of the Drop after the pinch to ${scales.at(-1)}`);
      }

      // F and the button Whole song show the whole song, and then the span from before again.
      for (const change of [() => page.keyboard.press("f"), () => toggle.click()]) {
        for (const [pressed, place] of [["true", full], ["false", scrolled]] as const) {
          await change();
          await expect(toggle).toHaveAttribute("aria-pressed", pressed);
          const box = await boxOf(drop);
          near(box.x, place.x, 1, `the Drop with the whole song ${pressed}`);
          near(box.width, place.width, 1, `the width of the Drop with the whole song ${pressed}`);
        }
      }

      // A press on the row Whole song moves the span there, and not the Playhead.
      const whole = await middleOf(rowOf(page, "Whole song"));
      const playhead = await playheadAt(engine);
      await page.mouse.click(lane.x + 0.75 * lane.width, whole);
      await expect(drop).toBeHidden();
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await afterEngine(() => playheadAt(engine), { message: "a press on Whole song leaves the Playhead" }).toBe(playhead);
      await page.mouse.click(lane.x + (playhead / length) * lane.width, whole);
      await expect(drop).toBeVisible();

      // The Playhead runs out of the span: the span turns the page, so that the Playhead stays in view.
      await pressTransport(page, "Play");
      await clock.advance(Math.round(lane.width * msPerPx));
      await pressTransport(page, "Pause");
      await expect(drop, "the span has turned past the Drop").toBeHidden();
      near(await playheadX(page), lane.x + lane.width / 2, lane.width / 2 + 1, "the Playhead is in view");

      // While PERFORM is on, a press on the time moves nothing, and the reason shows.
      await pressPerform(page, true);
      await expect(reasonOf(page)).toHaveCount(0);
      const [stands, at] = [await playheadAt(engine), await playheadX(page)];
      await page.mouse.click(lane.x + lane.width / 2, time);
      await expect(reasonOf(page)).toBeVisible();
      await afterEngine(() => playheadAt(engine), { message: "PERFORM keeps the Playhead" }).toBe(stands);
      near(await playheadX(page), at, 1, "the Playhead line stays");
      await pressPerform(page, false);
      await expect(reasonOf(page), "PERFORM is off, so its reason goes").toHaveCount(0);

      // The Playhead runs on after the end of the song, and the Timeline still fits in its region.
      await jumpTo(page, Math.floor(length / 1000) * 1000);
      await pressTransport(page, "Play");
      await clock.advance(Math.round(length / 10));
      await pressTransport(page, "Pause");
      await afterEngine(() => playheadAt(engine), { message: "the Playhead is after the end of the song" }).toBeGreaterThan(length);
      await checkLayout(page, "the Timeline after the end of the song");

      // A song of 2 hours starts with the whole song and no selection. It zooms in and scrolls to its end.
      await songsOf(page).nth(long).click();
      await expect(openSongOf(page).locator("strong")).toHaveText(LONG_SET.title);
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      await expect(hint).toBeVisible();
      await expect(cues.getByRole("button")).toHaveCount(0);
      // Each turn zooms in, and two fingers then go back to the start of the song, so that the Drop stays in view and tells the scale.
      do {
        await zoomAt(page, lane.x + 1, time);
        await wheelAt(page, lane.x + 1, time, -10_000_000, 0);
      } while ((await boxOf(drop)).width < lane.width / 10);
      const msPerPxLong = 2000 / (await boxOf(drop)).width;
      await wheelAt(page, lane.x + lane.width / 2, time, 10_000_000, 0);
      await expect(drop).toBeHidden();
      await expect(rowOf(page, "Time and Bar")).toContainText("119:");
      // The last bar of the 2 hours has its stem: bar 3599 has only a vocal, and the bar before it only a kick.
      await drawn(page, clock);
      const wave = await boxOf(waveformOf(page));
      const atEnd = (ms: number) => wave.x + wave.width - (LONG_SET.length - ms) / msPerPxLong;
      for (const [start, stems] of [[7195000, ["Kick"]], [7197000, ["Vocal"]]] as const) expect(await waveOfBar(page, legend, atEnd, start), `the waveform in the bar at ${start} ms`).toEqual({ stems, drawn: true });
      // The left end of the view is in the last minute of the song, and its right end is at the end of the song.
      for (const [x, after] of [[lane.x + 2, 119 * 60 * 1000], [lane.x + lane.width - 2, LONG_SET.length - 1000]]) {
        await page.mouse.click(x, time);
        await afterEngine(() => playheadAt(engine), { message: "the view is at the end of the song" }).toBeGreaterThan(after);
      }

      // What each source says (PHASE-EDIT). The analysis now has a Drop of 2 bars, events and an energy for each bar, and Musicky has a Buildup from 9 s to 11 s.
      const detailed = analysisOf(length / 1000, undefined, [["intro", 0, 90], ["drop", 1, 50], ["breakdown", 3, 88]], [["entry", 1], ["lift", 2], ["drop", 2], ["vocal_in", 3], ["vocal_out", 4]], [0.2, 0.6, 0.9, 0.4]);
      writeNew(join(songData!, "QLC+", "edm-analysis", "final", "0000000000000001.json"), detailed);
      writeNew(join(songData!, "Musicky", "corrections", "0000000000000001", "musicky.json"), correctionsOf("musicky", "buildup").replace('"start":3,"end":5', '"start":9,"end":11'));
      await afterPicture(engine, (picture) => phaseCountIn(picture, purple)).toBe(5);
      await songsOf(page).nth(purple).click();
      await expect(openSongOf(page).locator("strong")).toHaveText(TAG_TITLES[0]);
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      do {
        await zoomAt(page, lane.x + 1, time);
      } while ((await boxOf(drop)).width < 200);
      await drop.click();
      const fact = (text: string) => timeline.getByText(text, { exact: true });

      // The toggle Detail ends the tool line and starts off: the 5 rows with the sources do not show.
      const detail = timeline.getByRole("button", { name: /^Detail/ });
      await expect(detail, "the toggle Detail starts off").toHaveAttribute("aria-pressed", "false");
      await expect(detail).toContainText("Key E");
      await expect(timeline.getByRole("button").last(), "Detail ends the tool line").toHaveAccessibleName(/^Detail/);
      const [analysis, musicky, events, energy, stems] = (["Analysis", "Musicky", "Events", "Energy", "Stems"] as const).map((name) => rowOf(page, name));
      const detailRows = [analysis, musicky, events, energy, stems];
      for (const row of detailRows) await expect(row).toHaveCount(0);
      await expect(fact("Energy 75 %"), "the energy of the Drop is the mean of its 2 bars").toBeVisible();

      const rowsNow = () => Promise.all([rowOf(page, "Time and Bar"), waveformOf(page), phases, cues].map(boxOf));
      const without = await rowsNow();
      await page.keyboard.press("e");
      await expect(detail).toHaveAttribute("aria-pressed", "true");
      for (const row of detailRows) await expect(row).toBeVisible();

      // Each source alone: the analysis has no Buildup of Musicky, and Musicky has no phase but its Buildup.
      await expect(analysis.getByRole("img", { name: "Analysis: Intro, Drop, Breakdown", exact: true })).toBeVisible();
      await expect(musicky.getByRole("img", { name: "Musicky: Buildup", exact: true })).toBeVisible();
      const analysedDrop = analysis.locator('[data-word="Drop"]');
      let xOf = await scaleOf(drop, 4000);
      for (const [part, from, to, what] of [[analysedDrop, 3000, 7000, "the Drop of the analysis"], [musicky.locator('[data-word="Buildup"]'), 9000, 11000, "the Buildup of Musicky"]] as const) {
        const box = await boxOf(part);
        near(box.x, xOf(from), 1.5, `${what} starts at its time`);
        near(box.x + box.width, xOf(to), 1.5, `${what} ends at its time`);
      }
      // Each event that the desk knows has its word at its time. The event of another kind does not show.
      for (const [word, ms] of [["Entry", 3000], ["Lift", 5000], ["Vocal in", 7000], ["Vocal out", 9000]] as const) near((await boxOf(events.getByText(word, { exact: true }))).x, xOf(ms), 1.5, `${word} is at its time`);
      await expect(events.getByText(/drop/i)).toHaveCount(0);

      // Energy: a bar with more energy is higher. Stems: each stem has its own lane, and each bar shows the stems that it has.
      const energies = energy.getByRole("img", { name: "Energy", exact: true });
      const lanes = stems.getByRole("img", { name: "Stems", exact: true });
      await expect(energies).toBeVisible();
      await expect(lanes).toBeVisible();
      await clock.advance(STEP);
      const heights: number[] = [];
      for (const start of [1000, 7000, 3000, 5000]) heights.push((await barIn(energies, legend, xOf, start)).height);
      expect(heights[0], "the bar with the least energy shows").toBeGreaterThan(0);
      expect(heights, `the bars with the energies 20, 40, 60 and 90 % are each higher than the one before: ${heights}`).toEqual([...new Set(heights)].sort((a, b) => a - b));
      const found: Awaited<ReturnType<typeof barIn>>["stems"][] = [];
      for (const start of [1000, 3000, 5000, 7000]) found.push((await barIn(lanes, legend, xOf, start)).stems);
      expect(found.map((each) => Object.keys(each)), "the stems of the bars at 1 s, 3 s, 5 s and 7 s").toEqual([["Kick"], [], ["Vocal"], ["Bass"]]);
      const taken = [found[0].Kick!, found[2].Vocal!, found[3].Bass!].sort((a, b) => a.top - b.top);
      for (const [at, stem] of taken.slice(1).entries()) expect(stem.top, "the lanes of 2 stems do not overlap").toBeGreaterThan(taken[at].bottom);
      await checkLayout(page, "the Timeline with Detail");

      // A drag of the start of the Drop by 1 bar: the row Phases has the correction, and the strip Analysis keeps its border.
      const analysed = await boxOf(analysedDrop);
      const dropped = await boxOf(drop);
      await phases.getByRole("separator", { name: /^Border at the start of Drop 1\b/ }).hover();
      const grip = await boxOf(phases.getByRole("separator", { name: /^Border at the start of Drop 1\b/ }));
      await page.mouse.down();
      await page.mouse.move(grip.x + grip.width / 2 + dropped.width / 2, grip.y + grip.height / 2, { steps: 4 });
      await page.mouse.up();
      await expect(fact("Corrected in Bossylights")).toBeVisible();
      await expect(fact("Energy 90 %"), "the energy of the Drop is the one of its bar").toBeVisible();
      near((await boxOf(drop)).x, dropped.x + dropped.width / 2, 1, "the Drop of the row Phases starts 1 bar later");
      near((await boxOf(analysedDrop)).x, analysed.x, 1, "the Drop of the analysis keeps its start");
      near((await boxOf(analysedDrop)).width, analysed.width, 1, "the Drop of the analysis keeps its length");

      // A zoom: Vocal in stays at its time.
      await events.scrollIntoViewIfNeeded();
      await zoomAt(page, xOf(5000), await middleOf(events));
      expect((await boxOf(analysedDrop)).width, "the zoom makes the Drop of the analysis wider").toBeGreaterThan(analysed.width);
      xOf = await scaleOf(analysedDrop, 4000);
      near((await boxOf(events.getByText("Vocal in", { exact: true }))).x, xOf(7000), 1.5, "Vocal in is at its time after the zoom");

      // The toggle again: the 5 rows go, and each other row has its place again.
      await detail.click();
      await expect(detail).toHaveAttribute("aria-pressed", "false");
      for (const row of detailRows) await expect(row).toHaveCount(0);
      expect(await rowsNow(), "with Detail off again the rows are in the same places").toEqual(without);
    });

    test.describe("the Load of the drawing", () => {
      // The virtual clock holds `performance.now` of the page, so only the real clock gives the times of a drawing.
      test.use({ clockMode: "real" });

      test("@TIMELINE-VIEW The Timeline shows the Load of the drawing of the waveform, for Purple Hat and for a song of 2 hours. When a song runs and the operator opens the other one, no picture has the new song with the Playhead of the old one", { tag: "@STATE-DESIGN" }, async ({ engine, page, songData }, testInfo) => {
        const seen = openSongsSeen(page);
        const folder = testInfo.outputPath("songs");
        mkdirSync(folder, { recursive: true });
        copyFileSync(join(MUSIC, PURPLE_HAT), join(folder, PURPLE_HAT));
        await openSongs(page, engine);
        await addFolder(engine, folder);
        await expect(songsOf(page)).toHaveCount(2);
        const songs = (await query(engine)).songs as unknown as { title: string; hash: string; length: number }[];
        const open = [TAG_TITLES[0], LONG_SET.title].map((title) => ({ title, at: songs.findIndex((song) => song.title === title) }));
        for (const [index, { at }] of open.entries()) {
          const id = `000000000000000${index + 1}`;
          writeData(songData!, id, songs[at]);
          writeNew(rawFile(songData!, id), rawOf(songs[at].length / 1000, (bar) => STEMS[bar % STEMS.length]));
        }
        await afterPicture(engine, (picture) => open.map(({ at }) => phaseCountIn(picture, at))).toEqual([3, 3]);

        // STATE-DESIGN: each picture with the song that opens has the Playhead at the start, and it holds.
        await songsOf(page).nth(open[1].at).click();
        for (let round = 0; round < OFTEN; round += 1) {
          const [before, next] = [open[(round + 1) % 2], open[round % 2]];
          await expect(openSongOf(page).locator("strong")).toHaveText(before.title);
          await pressTransport(page, "Play");
          await afterPicture(engine, (picture) => (picture as unknown as { open_song: OpenSong }).open_song.playhead).toBeGreaterThan(0);
          const from = seen.length;
          await songsOf(page).nth(next.at).click();
          await expect(openSongOf(page).locator("strong")).toHaveText(next.title);
          await expect(playOf(page), "the new song holds").toHaveAttribute("aria-pressed", "false");
          const opened = seen.slice(from).filter(({ song }) => song === next.at);
          expect(opened, `the page gets pictures with the song that opens, round ${round}`).not.toEqual([]);
          expect(opened.filter(({ playhead, runs }) => playhead > 0 || runs), `the pictures with the new song and the Playhead of the old one, round ${round}`).toEqual([]);
        }

        const lines: string[] = [];
        for (const { title, at } of open) {
          await songsOf(page).nth(at).click();
          await expect(openSongOf(page).locator("strong")).toHaveText(title);
          // A page that loads again has the drawings of this song only. It shows the layout Show first.
          await page.reload();
          await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
          await expect(drawingOf(page)).toHaveText(DRAWING);
          const { x, y, width, height } = await boxOf(waveformOf(page));
          for (let turn = 0; turn < 8; turn++) {
            const before = (await drawingOf(page).innerText()).trim();
            await zoomAt(page, x + width / 2, y + height / 2);
            await expect(drawingOf(page), "a zoom draws the waveform again").not.toHaveText(before);
          }
          const before = (await drawingOf(page).innerText()).trim();
          await timelineOf(page).getByRole("button", { name: /^Whole song/ }).click();
          await expect(drawingOf(page), "the whole song draws the waveform again").not.toHaveText(before);
          lines.push(`${title}, ${songs[at].length} ms: ${(await drawingOf(page).innerText()).trim()}`);
        }
        const log = join(mainCheckout(), "harness", "out", "packages", "road-to-6", "timeline-load.log");
        mkdirSync(dirname(log), { recursive: true });
        writeFileSync(log, `${lines.join("\n")}\n`);
      });
    });
  });
});
