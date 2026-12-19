import { expect, GARAGE, test } from "../engine";
import type { Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { query, send, sent } from "../api";
import { barOf, checkLayout, useLayout } from "../layout";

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
// The test asserts no number for time or speed. It counts only the hashes that the engine made (`load.audio_hash` of the picture).
// SONG-DROP (owner, 2026-12-17; FSM.md Q2; A 166): a drop of audio files on the Song list adds them, as Add folder does. A file that the list has already is not added again.
// A browser gives no file path for a drop, so the shell passes the paths of its window drop to the page as the event `bossylights-drop` on `window` (`detail.paths`).
// The Song list takes the event while it shows, and sends each path to the engine with the request of Add folder. The test makes the event in the page, as the shell does.
// The test drops 2 files in the last step: a copy of a song of the list with other tags, and a song that the list has not. It reads one new song at the end of the list, also after Save as and open,
// and a second drop of the same 2 files adds no song to the engine that opened the show file.
// The output sends universe 1 of the garage rig by DDP, and the operator sets the Mover to full in the programmer: the output keeps this value while the engine reads the songs.
// SONG-OPEN (owner, 2026-12-17; FSM.md Q3; A 167): a press on a song of the Song list opens it in the layout Song. The layout Song shows the open song in a part with the label "Open song":
// its title, its length as `m:ss` (as the Song list shows it) and the Playhead, a text with the role `timer` and the name "Playhead", as a time. It reads `0:00`, the start: SONG-PLAY adds the transport.
// The engine holds the open song, so the page shows it again after a reload. A song that opens replaces the open song before it. Opening a song plays nothing: the output keeps the Mover at full.
// The test asserts no number for time or speed. The last step of the test presses songs of the fourth engine.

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
  const programmer = page.getByRole("region", { name: "Programmer", exact: true });
  await programmer.getByRole("button", { name: "Mover", exact: true }).click();
  const intensity = programmer.getByRole("slider", { name: "Intensity" });
  await intensity.focus();
  await intensity.press("End");
  await expect(intensity).toHaveAttribute("aria-valuenow", "100");
  await expect.poll(() => levels(engine), { message: "The Mover at full in the programmer" }).toEqual(levelsOf(255));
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

/** How many audio hashes the engine made until now. A hash from its cache is not one of them. */
async function hashesOf(engine: string) {
  return (await query(engine)).load?.audio_hash.length ?? 0;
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
  await expect.poll(() => existsSync(saved) && readFileSync(saved, "utf8").includes(title)).toBe(true);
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

test("The operator opens the layout Song and sees the Song list. A folder adds each audio file once: a file of a folder with the same audio hash as a song of the list is not added again, also from another folder and after the show file opens again. The show file keeps the list. A drop of 2 files on the Song list adds the new song and not the copy of a song of the list, also after save and open. A press on a song opens it in the layout Song, with its title, its length and its playhead at the start, and the output does not change", { tag: ["@SONG-ADD-FOLDER", "@SONG-TITLE-LENGTH", "@SONG-DROP", "@SONG-OPEN"] }, async ({ page, engine, openShow }, testInfo) => {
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
    await expect.poll(() => existsSync(saved) && TITLES.every((title) => readFileSync(saved, "utf8").includes(title))).toBe(true);
    await moverAtFull(engine, "after Save as");

    // The desk opens a copy of the saved show file in a new engine: the Song list has the same songs in the same order.
    // The show file keeps the output and no value of the programmer: the Mover is at rest, and the operator sets it to full again.
    const copy = testInfo.outputPath("songs-opened.bossylights");
    copyFileSync(saved, copy);
    const again = await openShow(copy);
    await expect.poll(() => levels(again), { message: "The new engine sends the output of the show file, with the Mover at rest" }).toEqual(levelsOf(0));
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
    await expect.poll(async () => (await hashesOf(third)) - hashesDrop, { message: "the engine hashed each of the 2 dropped files once" }).toBe(2);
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
    await expect.poll(() => levels(fourth), { message: "The fourth engine sends the output of the show file, with the Mover at rest" }).toEqual(levelsOf(0));
    await openSongs(page, fourth);
    expect(await readSongs(page), "the Song list after the show file with the drop opens again").toEqual(after);
    expect(await hashesOf(fourth), "the fourth engine reads no audio file to show the titles and the lengths").toBe(0);
    await moverToFull(page, fourth);

    // The same drop on the fourth engine: the engine hashes the copy of Cola, and the list keeps its 4 songs. The show file keeps the audio hash of each song.
    await openSongs(page, fourth);
    const hashesFourth = await hashesOf(fourth);
    await dropFiles(page, dropped);
    await expect.poll(async () => (await hashesOf(fourth)) - hashesFourth, { message: "the engine hashed the dropped copy of Cola" }).toBeGreaterThanOrEqual(1);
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

    // The engine holds the open song: the desk page opens again and shows the same open song, with the Playhead at the start.
    await openSongs(page, fourth);
    await checkOpenSong(page, after, 0, "after the desk page opens again");
    await moverAtFull(fourth, "after the desk page opens again with an open song");
    expect(await readSongs(page), "the Song list after the desk page opens again with an open song").toEqual(after);
  } finally {
    udp.close();
  }
});
