import { copyFileSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { query, request, send } from "../api";
import { type Lit, litAt } from "../delta";
import { actionOf, drag, middleOf, openDesk, showLayout, widgetOf, WINDOWS } from "../desk";
import { expect, test } from "../engine";
import { afterEngine, afterPicture } from "../settled";

const OUTPUT = 12;
const [MOVER, UV] = [1, 3];
// By hand from the show file of the garage: the Mover has its dimmers at 1/6 and 1/14, and its Color macro at 1/21 rests at 5. Its white at 1/19 is on while the Mover has an intensity and no colour. The dimmer of the UV wash is at 1/27.
const REST: Lit = { "1/1": 128, "1/3": 128, "1/21": 5, "1/31": 128, "1/33": 96 };
const MOVER_FULL: Lit = { ...REST, "1/6": 255, "1/14": 255, "1/19": 255 };
const UV_FULL: Lit = { ...REST, "1/27": 255 };
const BOTH_FULL: Lit = { ...MOVER_FULL, "1/27": 255 };

const SONG = "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3";
const OTHER_SONG = "ADAPT - Dawn (Original Mix) 2026 [123 D Major].mp3";
/** The analysis of the song: bar 1 is at 1 s, and a bar has 2 s. Each phase starts at a bar, counted from 0. */
const PHASES = [["intro", 0], ["buildup", 16], ["drop", 24], ["breakdown", 56], ["drop", 72], ["outro", 104]] as const;
const [BAR_1, BAR] = [1000, 2000];
const DROP_1 = BAR_1 + 24 * BAR;

/** Writes a file beside its place and renames it there, as the program that makes the song data does. */
function writeNew(path: string, value: object) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.new`, JSON.stringify(value));
  renameSync(`${path}.new`, path);
}

test.use({ clockMode: "virtual", songData: async ({}, use, info) => use(info.outputPath("support")) });

// The layout Song of the new window:
// - region "Song list": a button for each song, which is pressed while the song is open, and Add songs with the 2 selectors of macOS;
// - region "Timeline": the open song with a button for each phase and for each cue, and the transport;
// - region "Phases": the list "Phases" with an option for each row, and in it a group for each cue stack;
// - region "Cues of the song": a table with a row for each cue and for each thing that he recorded.
test("the layout Song: the operator adds a song, gives a phase a cue stack and hears its light, adds and moves a cue, and records live", async ({ page, engine: ENGINE, network, clock, songData }, info) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  // 2 cue stacks: "Cue stack 1" with the Mover at full, and "Cue stack 2" with the UV wash at full.
  for (const [at, fixture] of [MOVER, UV].entries()) {
    expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: 65535 } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, "Record")).toHaveProperty("Started");
    expect(await send(ENGINE, { StopStack: { stack: at + 1 } })).toBe("Accepted");
  }
  const folder = info.outputPath("songs");
  mkdirSync(folder, { recursive: true });
  copyFileSync(join(resolve(".music"), SONG), join(folder, SONG));
  const asked: boolean[] = [];
  await page.exposeFunction("__BOSSYLIGHTS_PICK_SONGS__", (isFolder: boolean) => { asked.push(isFolder); return [folder]; });
  // A sound runs in real time and this engine has virtual time: the page plays no sound, so the Playhead runs on the time of the engine alone.
  await page.addInitScript(() => { HTMLMediaElement.prototype.play = () => Promise.resolve(); });

  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  const playhead = async () => (await query(ENGINE)).open_song.playhead;
  const cues = async () => (await query(ENGINE)).song_cues[0]?.cues ?? [];
  await openDesk(page, ENGINE, "Song");
  const [list, timeline, phases, table, board, library] = [widgetOf(page, "Song list"), widgetOf(page, "Timeline"), widgetOf(page, "Phases"), widgetOf(page, "Cues of the song"), widgetOf(page, "Page"), widgetOf(page, "Library")];

  await page.screenshot({ path: "harness/out/b4/song/empty-1440.png" });

  // Add songs opens the selector of macOS, and a press opens the song.
  await list.getByRole("button", { name: "Add songs", exact: true }).click();
  await list.getByRole("button", { name: "Select a folder…", exact: true }).click();
  await expect(list.getByRole("group", { name: "Songs" }).getByRole("button")).toHaveCount(1);
  expect(asked, "the selector opened 1 time, for a folder").toEqual([true]);
  const row = list.getByRole("group", { name: "Songs" }).getByRole("button");
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "true");
  await expect(row, "the title and the artist of the tag of the file").toContainText(/Purple Hat.*Sofi Tukker/);
  // The source of the beat grid is under the number of the bar. A press on it opens the facts, and Escape closes them.
  const source = (name: string) => timeline.getByRole("button", { name: `Beat grid: ${name}`, exact: true });
  const facts = page.getByRole("group", { name: "Beat grid", exact: true });
  await expect(source("No beat grid")).toBeVisible();
  await page.screenshot({ path: "harness/out/b4/song/grid-none.png" });
  const [song] = (await query(ENGINE)).songs;
  const analysis = join(songData!, "Musicky", "edm-analysis");
  const bars = Math.floor((song!.length / 1000 - 1) / 2);
  writeNew(join(analysis, "final", "0000000000000001.json"), {
    schema: "qlcplus-edm-final/3",
    grid: { bpm: 120, period: 0.5, beats_per_bar: 4, first_downbeat: 1.012, confidence: 93 },
    sections: PHASES.map(([label, start], at) => { const end = PHASES[at + 1]?.[1] ?? bars; return { label, start_bar: start, end_bar: end, start: 1.012 + 2 * start, end: 1.012 + 2 * end, confidence: 90 }; }),
    events: [], bars: { energy: Array.from({ length: bars }, () => 0.5) },
  });
  // The raw analysis has 20 peaks in 1 s: here the Drops are loud.
  writeNew(join(analysis, "0000000000000001.json"), {
    schema: "qlcplus-edm-analysis/1", title: song!.title,
    bars: { start: Array.from({ length: bars }, (_, bar) => 1.012 + 2 * bar), levels: Object.fromEntries(["kick", "bass", "instruments", "vocal", "hihat", "loud"].map((stem) => [stem, Array.from({ length: bars }, () => 1)])) },
    peaks: { rate: 20, values: Array.from({ length: Math.floor(song!.length / 50) }, (_, at) => { const bar = (at / 20 - 1) / 2; const isDrop = PHASES.filter(([, start]) => start <= Math.max(0, bar)).at(-1)![0] === "drop"; return (isDrop ? 0.8 : 0.35) + 0.2 * Math.abs(Math.sin(at)); }) },
  });
  writeNew(join(analysis, "index.json"), { "0000000000000001": { path: join(resolve(".music"), SONG), title: song!.title, duration: song!.length / 1000 } });
  const phase = (name: string) => timeline.getByRole("button", { name, exact: true });
  await expect(phase("Drop 1")).toBeVisible();
  await expect(phase("Drop 2")).toBeVisible();
  await source("Analysis of Musicky").click();
  await expect(facts.locator("dt, dd")).toHaveText(["Beat grid", "Analysis of Musicky", "BPM", "120.00", "Bar 1", "0:01.000", "Phases", "Analysis of Musicky"]);
  await page.screenshot({ path: "harness/out/b4/song/grid-analysis.png" });
  await page.keyboard.press("Escape");
  await expect(facts).toBeHidden();
  // The longest source is not cut in the smallest window.
  await page.setViewportSize(WINDOWS[2]!);
  await expect.poll(() => source("Analysis of Musicky").evaluate((line) => line.scrollWidth - line.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: "harness/out/b4/song/grid-analysis-1280.png" });
  await page.setViewportSize(WINDOWS[0]!);

  // The waveform is higher in a Drop than in the Intro: how many pixels of 1 of its lines have its colour. A line comes each 3 pixels.
  const high = (at: number) => timeline.getByRole("img", { name: "Waveform", exact: true }).evaluate((canvas, at) => {
    const { width, height } = canvas as HTMLCanvasElement;
    const { data } = (canvas as HTMLCanvasElement).getContext("2d")!.getImageData(Math.round(at * width), 0, 3, height);
    return Array.from({ length: height }, (_, row) => Math.max(...[0, 1, 2].map((column) => data[4 * (3 * row + column)]!))).filter((red) => red > 90).length;
  }, at);
  await expect.poll(() => high(0.05), { message: "the waveform in the Intro" }).toBeGreaterThan(0);
  await expect.poll(async () => (await high(0.25)) - (await high(0.05)), { message: "the waveform in Drop 1 is higher than in the Intro" }).toBeGreaterThan(0);
  await expect(timeline.getByRole("list", { name: "Stems", exact: true }).getByRole("listitem"), "the names of the stems").toHaveText(["Kick", "Bass", "Instruments", "Vocal", "Hihat"]);
  await timeline.getByRole("img", { name: "Waveform", exact: true }).hover();
  await expect(timeline.getByTitle(/^Bar \d+\nKick 100%\nBass 100%\nInstruments 100%\nVocal 100%\nHihat 100%$/), "the bar and the levels under the pointer").toHaveCount(1);

  // Fill the phases gives each phase a cue stack of the page, and the waveform gets the colour of the light. Undo takes all of them back.
  const underline = (at: number) => timeline.getByRole("img", { name: "Waveform", exact: true }).evaluate((canvas, at) => {
    const { width, height } = canvas as HTMLCanvasElement;
    return (canvas as HTMLCanvasElement).getContext("2d")!.getImageData(Math.round(at * width), height - 2, 1, 1).data[3];
  }, at);
  expect(await underline(0.25), "no light in Drop 1").toBe(0);
  const fill = phases.getByRole("group", { name: "Fill the phases", exact: true });
  await fill.getByRole("button", { name: "This song", exact: true }).click();
  for (const name of ["Intro", "Buildup", "Drop", "Breakdown", "Outro"]) await expect(phases.getByRole("option", { name, exact: true }).getByRole("group"), `the cue stack of ${name}`).toHaveCount(1);
  await expect(fill).toHaveCount(0);
  await expect.poll(() => underline(0.25), { message: "the light of Drop 1 in the waveform" }).toBe(255);
  await page.keyboard.press("Meta+z");
  await expect(fill).toBeVisible();
  await expect.poll(() => underline(0.25), { message: "no light after Undo" }).toBe(0);

  // A right press selects a cue stack on the page, and Add to Drop puts it on each Drop of this song.
  await board.getByRole("option", { name: "Cue stack 1", exact: true }).click({ button: "right" });
  await phases.getByRole("option", { name: "Drop", exact: true }).click({ position: { x: 60, y: 14 } });
  await actionOf(page, "Add to Drop").click();
  await expect(phases.getByRole("option", { name: "Drop", exact: true }).getByRole("group", { name: "Cue stack 1", exact: true })).toBeVisible();

  // The song has 1 Intro: for a cue in it, Copy to next phase is off, and the button says why.
  await page.keyboard.press("Escape");
  await board.getByRole("option", { name: "Cue stack 2", exact: true }).click({ button: "right" });
  await page.keyboard.press("a");
  const cue = timeline.getByRole("button", { name: /^Cue stack 2,/ });
  await expect(cue).toHaveAttribute("aria-pressed", "true");
  await expect(actionOf(page, "No later Intro")).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Backspace");
  await expect(cue).toHaveCount(0);

  // The song plays its show: no light in the Intro, and Cue stack 1 from the start of the Drop.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Space");
  await afterPicture(ENGINE, (picture) => picture.open_song?.runs, "Space plays the song").toBe(true);
  await expectOutput(REST, "in the Intro");
  await phase("Drop 1").dblclick({ position: { x: 40, y: 8 } });
  await afterEngine(playhead, "a double press on Drop 1 moves the Playhead to its start").toBeGreaterThanOrEqual(DROP_1);
  await clock.advance(100);
  await expectOutput(MOVER_FULL, "in the Drop");
  await page.keyboard.press("Space");
  await afterPicture(ENGINE, (picture) => picture.open_song?.runs, "Space holds the song").toBe(false);

  // Add as cue puts Cue stack 2 at the Playhead, to the end of the Drop. A drag of it goes to a bar.
  await page.keyboard.press("Escape");
  await board.getByRole("option", { name: "Cue stack 2", exact: true }).click({ button: "right" });
  await page.keyboard.press("a");
  await expect(cue).toHaveAttribute("aria-pressed", "true");
  await expect(actionOf(page, "Copy to Drop 2")).not.toHaveAttribute("aria-disabled", "true");
  await expectOutput(BOTH_FULL, "with the new cue at the Playhead");
  // A long Fade in of this cue: the UV wash is not at full at the Playhead. Undo gives it the Fade in of its cue stack again.
  await table.getByRole("row", { name: /Cue stack 2/ }).getByRole("cell").nth(2).getByRole("button").click();
  await table.getByRole("textbox", { name: "Fade in of Cue stack 2", exact: true }).fill("1000");
  // Tab takes the time and goes to the next cell of the row.
  await page.keyboard.press("Tab");
  await expect(table.getByRole("textbox", { name: "Length of Cue stack 2", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await afterEngine(async () => (await litAt(ENGINE, OUTPUT, [1])).lit["1/27"] ?? 0, "the UV wash at the start of its Fade in").toBeLessThan(255);
  await page.keyboard.press("Meta+z");
  await expectOutput(BOTH_FULL, "with the Fade in of the cue stack");
  const [before] = await cues();
  const box = (await cue.boundingBox())!;
  const from = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  await drag(page, from, { x: from.x + 60, y: from.y });
  await afterEngine(async () => (await cues())[0]!.time, "the drag moves the cue later").toBeGreaterThan(before!.time);
  const [moved] = await cues();
  expect((moved!.time - DROP_1) % BAR, "the cue starts on a bar").toBeLessThanOrEqual(12);
  await expectOutput(MOVER_FULL, "at the Playhead, which is now before the cue");
  await expect(table.getByRole("row", { name: /Cue stack 2/ })).toHaveAttribute("aria-selected", "true");
  // Shift and an arrow put the selected cue between 2 bars. 1 bar later moves it by exactly 1 bar, and the arrow back gives the same place.
  await page.keyboard.press("Shift+ArrowRight");
  await afterEngine(async () => (await cues())[0]!.time, "1 beat later").toBe(moved!.time + BAR / 4);
  await actionOf(page, "1 bar later").click();
  await afterEngine(async () => (await cues())[0]!.time, "1 bar later").toBe(moved!.time + BAR / 4 + BAR);
  await page.keyboard.press("ArrowLeft");
  await afterEngine(async () => (await cues())[0]!.time, "1 bar earlier").toBe(moved!.time + BAR / 4);
  await page.keyboard.press("Meta+z");
  await afterEngine(async () => (await cues())[0]!.time, "Undo").toBe(moved!.time + BAR / 4 + BAR);
  await page.keyboard.press("Backspace");
  await expect(cue).toHaveCount(0);
  await afterEngine(async () => (await cues()).length, "Remove takes the cue away").toBe(0);

  // A drag of the start of a phase moves it to another bar, and the light follows. A phase gets another name, Split makes 2 of it, and Remove takes 1 away.
  const starts = async () => { const data = (await query(ENGINE)).songs[0]?.data; return typeof data === "object" ? data.Read.phases.map(({ label, start_bar }) => [label, start_bar]) : []; };
  const drop = (await phase("Drop 1").boundingBox())!;
  await drag(page, { x: Math.round(drop.x + 3), y: Math.round(drop.y + drop.height / 2) }, { x: Math.round(drop.x + 3 + (drop.width * 8) / 32), y: Math.round(drop.y + drop.height / 2) });
  await afterEngine(async () => (await starts())[2], "the start of Drop 1 after the drag").toEqual(["Drop", 32]);
  await expectOutput(REST, "at the Playhead, which is now in the Buildup");
  await phase("Buildup").click();
  await actionOf(page, "Split phase").click();
  await afterEngine(async () => (await starts()).slice(1, 4), "Split phase at the Playhead").toEqual([["Buildup", 16], ["Buildup", 24], ["Drop", 32]]);
  await expect(phase("Buildup 2"), "the new phase is selected").toHaveAttribute("aria-pressed", "true");
  await page.getByRole("combobox", { name: "Name of the phase" }).selectOption("Drop");
  await expectOutput(MOVER_FULL, "the new phase has the name Drop");
  await phase("Drop 1").click();
  await actionOf(page, "Remove").click();
  await afterEngine(async () => (await starts()).length, "Remove takes a phase away").toBe(PHASES.length);

  // A drag from the Library puts a cue stack on a phase in the Timeline, and not also on the row that is selected.
  await page.getByRole("button", { name: "Expand Library", exact: true }).click();
  await phases.getByRole("option", { name: "Drop", exact: true }).click({ position: { x: 60, y: 14 } });
  await drag(page, await middleOf(library.getByRole("option", { name: "Cue stack 2", exact: true })), await middleOf(phase("Breakdown")));
  await expect(phases.getByRole("option", { name: "Breakdown", exact: true }).getByRole("group", { name: "Cue stack 2", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  // A drag of a button of the page does the same, and the press does not count: no light. Go has the key G here, because Space plays the song.
  const button = board.getByRole("option", { name: "Cue stack 2", exact: true });
  await drag(page, await middleOf(button), await middleOf(phases.getByRole("option", { name: "Outro", exact: true })));
  await expect(phases.getByRole("option", { name: "Outro", exact: true }).getByRole("group", { name: "Cue stack 2", exact: true })).toBeVisible();
  await expect(button).toHaveAttribute("aria-checked", "false");
  await expect(phases.getByRole("option", { name: "Drop", exact: true }).getByRole("group"), "the row that was selected at the drag from the Library").toHaveCount(1);
  await expectOutput(REST, "after the drag of the button");
  await button.click({ button: "right" });
  await expect(actionOf(page, "Go")).toContainText("G");
  await page.keyboard.press("g");
  await expectOutput(UV_FULL, "G plays Cue stack 2");
  await page.keyboard.press("x");
  await expectOutput(REST, "X stops it");

  // Record live: a press on the page while the song plays goes into the song. Later the song plays it.
  await timeline.getByRole("button", { name: "Record live", exact: true }).click();
  await actionOf(page, "To the start").click();
  await afterEngine(playhead, "To the start").toBe(0);
  await actionOf(page, "Play").click();
  await clock.advance(4000);
  await board.getByRole("option", { name: "Cue stack 2", exact: true }).click();
  await expectOutput(UV_FULL, "while he plays Cue stack 2");
  await clock.advance(4000);
  await board.getByRole("option", { name: "Cue stack 2", exact: true }).click();
  await expectOutput(REST, "after he stops Cue stack 2");
  await clock.advance(1000);
  await actionOf(page, "Pause").click();
  await timeline.getByRole("button", { name: "Record live", exact: true }).click();
  await expect(table.getByRole("row", { name: /Cue stack 2/ })).toHaveCount(1);
  await table.getByRole("row", { name: /Cue stack 2/ }).dblclick({ position: { x: 150, y: 16 } });
  await actionOf(page, "Play").click();
  await clock.advance(1000);
  await expectOutput(UV_FULL, "the song plays what he recorded");

  // The choice Take: with no take, the song does not play what he recorded.
  await table.getByRole("combobox", { name: /^Take/ }).click();
  await table.getByRole("option", { name: "No take", exact: true }).click();
  await expectOutput(REST, "with no take");
  await expect(table.getByRole("row", { name: /Cue stack 2/ })).toHaveCount(0);
  await page.keyboard.press("Meta+z");
  await expectOutput(UV_FULL, "after Undo the song plays the take again");
  // Stop all also stops the song, and Play starts its light again.
  await page.keyboard.press("Meta+.");
  await expectOutput(REST, "after Stop all");
  await afterPicture(ENGINE, (picture) => picture.open_song?.runs, "Stop all holds the song").toBe(false);
  await actionOf(page, "Play").click();
  await expectOutput(UV_FULL, "Play after Stop all");

  // While the song plays, he opens another one and gives it a cue. The light stays with the song that plays, and a press on "Light" opens that one again.
  copyFileSync(join(resolve(".music"), OTHER_SONG), join(folder, OTHER_SONG));
  await page.getByRole("button", { name: "Expand Song list", exact: true }).click();
  await list.getByRole("button", { name: "Add songs", exact: true }).click();
  await list.getByRole("button", { name: "Select a folder…", exact: true }).click();
  await expect(list.getByRole("group", { name: "Songs" }).getByRole("button", { pressed: true }), "the new song opens").toContainText("Dawn");
  await afterPicture(ENGINE, (picture) => picture.open_song?.song, "the other song is open").toBe(1);
  await expectOutput(UV_FULL, "while another song is open");
  await board.getByRole("option", { name: "Cue stack 1", exact: true }).click({ button: "right" });
  await page.keyboard.press("a");
  await expect(timeline.getByRole("button", { name: /^Cue stack 1,/ })).toBeVisible();
  await expectOutput(UV_FULL, "with a new cue in the other song");
  await page.screenshot({ path: "harness/out/b4/song/light-beside.png" });
  await timeline.getByRole("button", { name: `Playing: ${song!.title}`, exact: true }).click();
  await expect(row.first()).toHaveAttribute("aria-pressed", "true");
  await expectOutput(UV_FULL, "the song that plays is open again");
  // Paused: the Timeline and Running say the same about this song while another one is open.
  await actionOf(page, "Pause").click();
  await row.filter({ hasText: "Dawn" }).click();
  const paused = timeline.getByRole("button", { name: `Paused: ${song!.title}`, exact: true });
  await expect(paused).toBeVisible();
  await expectOutput(UV_FULL, "the light of the song that stands stays on");
  await showLayout(page, "Show");
  await expect(widgetOf(page, "Running").getByRole("listitem", { name: `Song ${song!.title}`, exact: true })).toContainText("Paused");
  await showLayout(page, "Song");
  await paused.click();
  await actionOf(page, "Play").click();

  // PERFORM waits for VirtualDJ. No deck plays yet, so Play and Pause work, as before.
  const perform = timeline.getByRole("button", { name: "PERFORM", exact: true });
  await perform.click();
  await expect(timeline.getByRole("status")).toHaveText("Waiting for VirtualDJ");
  await timeline.getByRole("button", { name: "Pause", exact: true }).click();
  await afterPicture(ENGINE, (picture) => picture.open_song?.runs, "Pause while PERFORM waits").toBe(false);
  await timeline.getByRole("button", { name: "Play", exact: true }).click();
  await afterPicture(ENGINE, (picture) => picture.open_song?.runs, "Play while PERFORM waits").toBe(true);
  await expect(timeline.getByRole("button", { name: "Pause", exact: true })).toHaveText("❚❚ Pause");
  await perform.click();
  await expect(perform).toHaveAttribute("aria-pressed", "false");

  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await showLayout(page, "Song");
    await page.screenshot({ path: `harness/out/b4/song/song-${size.width}.png` });
    const cut = await table.locator("tbody td:nth-child(2)").evaluateAll((names) => names.filter((name) => name.scrollWidth > name.clientWidth).map((name) => name.textContent));
    expect(cut, `the names of the cues that are cut at ${size.width}`).toEqual([]);
  }

  // A correction of Musicky gives a second grid. The line changes at once, and the facts are a table with the grid in use marked.
  writeNew(join(songData!, "Musicky", "corrections", "0000000000000001", "musicky.json"), { schema: "song-corrections/1", song: { audio: song!.hash }, grid: { period: 0.48, first_downbeat: 1.012 }, sections: [] });
  for (const size of [...WINDOWS].reverse()) {
    await page.setViewportSize(size);
    await showLayout(page, "Song");
    await source("Musicky").click();
    await expect(facts.getByRole("row")).toHaveText(["Beat gridBPMBar 1", /^Musicky125\.00/, /^Analysis of Musicky120\.00/]);
    await expect(facts.getByRole("row", { name: /^Musicky/ })).toHaveAttribute("aria-current", "true");
    await page.screenshot({ path: `harness/out/b4/song/grid-two-${size.width}.png` });
    await page.keyboard.press("Escape");
    await expect(facts).toBeHidden();
    expect(await source("Musicky").evaluate((line) => line.scrollWidth - line.clientWidth), `the source is cut at ${size.width}`).toBeLessThanOrEqual(0);
  }
});

test("while the desk plays a song itself, the dock names Song as the source of the tempo, and the rules of Auto-DJ play beside a recorded flash", async ({ page, engine: ENGINE, network, clock, songData }, info) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  const folder = info.outputPath("songs");
  mkdirSync(folder, { recursive: true });
  copyFileSync(join(resolve(".music"), SONG), join(folder, SONG));
  for (const [at, fixture] of [MOVER, UV].entries()) {
    expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: 65535 } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, "Record")).toHaveProperty("Started");
    expect(await send(ENGINE, { StopStack: { stack: at + 1 } })).toBe("Accepted");
  }
  await page.exposeFunction("__BOSSYLIGHTS_PICK_SONGS__", () => [folder]);
  await page.addInitScript(() => { HTMLMediaElement.prototype.play = () => Promise.resolve(); });
  await openDesk(page, ENGINE, "Song");
  const list = widgetOf(page, "Song list");
  await list.getByRole("button", { name: "Add songs", exact: true }).click();
  await list.getByRole("button", { name: "Select a folder…", exact: true }).click();
  const row = list.getByRole("group", { name: "Songs" }).getByRole("button");
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "true");
  const [song] = (await query(ENGINE)).songs;
  const analysis = join(songData!, "Musicky", "edm-analysis");
  const bars = Math.floor((song!.length / 1000 - 1) / 2);
  writeNew(join(analysis, "final", "0000000000000001.json"), {
    schema: "qlcplus-edm-final/3",
    grid: { bpm: 120, period: 0.5, beats_per_bar: 4, first_downbeat: 1.012, confidence: 93 },
    sections: PHASES.map(([label, start], at) => { const end = PHASES[at + 1]?.[1] ?? bars; return { label, start_bar: start, end_bar: end, start: 1.012 + 2 * start, end: 1.012 + 2 * end, confidence: 90 }; }),
    events: [], bars: { energy: Array.from({ length: bars }, () => 0.5) },
  });
  // The raw analysis has 20 peaks in 1 s: here the Drops are loud.
  writeNew(join(analysis, "0000000000000001.json"), {
    schema: "qlcplus-edm-analysis/1", title: song!.title,
    bars: { start: Array.from({ length: bars }, (_, bar) => 1.012 + 2 * bar), levels: Object.fromEntries(["kick", "bass", "instruments", "vocal", "hihat", "loud"].map((stem) => [stem, Array.from({ length: bars }, () => 1)])) },
    peaks: { rate: 20, values: Array.from({ length: Math.floor(song!.length / 50) }, (_, at) => { const bar = (at / 20 - 1) / 2; const isDrop = PHASES.filter(([, start]) => start <= Math.max(0, bar)).at(-1)![0] === "drop"; return (isDrop ? 0.8 : 0.35) + 0.2 * Math.abs(Math.sin(at)); }) },
  });
  writeNew(join(analysis, "index.json"), { "0000000000000001": { path: join(resolve(".music"), SONG), title: song!.title, duration: song!.length / 1000 } });
  await expect(widgetOf(page, "Timeline").getByRole("button", { name: "Beat grid: Analysis of Musicky", exact: true })).toBeVisible();
  expect(await send(ENGINE, { EditSongCues: { edit: { Add: { stacks: [[1, 1]], at: 0 } } } })).toBe("Accepted");

  const dock = page.getByRole("button", { name: "Tap", exact: true });
  await expect(dock).not.toContainText("Song");
  await widgetOf(page, "Timeline").getByRole("button", { name: "Play", exact: true }).click();
  await clock.advance(1000);
  await expect(dock).toContainText("120");
  await expect(dock).toContainText("Song");
  await widgetOf(page, "Timeline").getByRole("button", { name: "Pause", exact: true }).click();
  await clock.advance(1000);
  await expect(dock, "after Pause the tempo goes on, and the song is not the source").not.toContainText("Song");

  // While Auto-DJ is on, Song shows that its rules play, and how many bars are empty. With no rule each bar is empty, and a press opens the first one.
  const timeline = widgetOf(page, "Timeline");
  const rules = timeline.locator(".w-rules");
  const playhead = async () => (await query(ENGINE)).open_song?.playhead ?? 0;
  await page.keyboard.press("Meta+z");
  await expect(widgetOf(page, "Cues of the song").getByRole("row", { name: /Cue stack 1/ }), "Undo takes the cue away").toHaveCount(0);
  await expect(rules, "while Auto-DJ is off").toHaveCount(0);
  expect(await send(ENGINE, { SetAutoDj: { on: true } })).toBe("Accepted");
  await expect(rules, "with no rule").toHaveText(/^Auto-DJRules play, \d+ empty bars$/);
  expect(await request(ENGINE, { JumpSong: { at: 8000 } })).toBe("Accepted");
  await rules.getByRole("button").click();
  await expect.poll(playhead, "the press opens the first empty bar").toBeLessThan(2000);
  const place = { path: [{ is: null }], at: 0 };
  expect(await request(ENGINE, { Change: { edits: [{ Put: { new: 1, is: { Rule: { place, stacks: [2] } } } }] } })).toHaveProperty("Made");
  await expect(rules, "a rule in each bar").toHaveText("Auto-DJRules play");

  // He records 1 short flash of Cue stack 1 over the rule, which has Cue stack 2.
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  const pad = widgetOf(page, "Page").getByRole("option", { name: "Cue stack 1", exact: true });
  const press = (name: string) => timeline.getByRole("button", { name, exact: true }).click();
  await press("Record live");
  await press("Play");
  await clock.advance(6000);
  await expectOutput(UV_FULL, "the rule, while he records");
  await pad.click();
  await clock.advance(1000);
  await expectOutput(BOTH_FULL, "the cue stack that he started plays over the rule");
  await pad.click();
  await clock.advance(4000);
  await press("Pause");
  await press("Record live");
  const flash = async () => (await query(ENGINE)).song_rules[0]!.own;
  await expect.poll(async () => (await flash()).length, "1 own cue in the song").toBe(1);
  const [{ start, end }] = (await flash()) as [{ start: number; end: number }];
  await expect(rules, "the flash makes no bar empty").toHaveText("Auto-DJRules play");
  await page.screenshot({ path: "harness/out/b4/song/own-cues.png" });

  // The song again: the rule plays before the flash, the flash wins, and the rule plays after it.
  const autoSong = async (at: number, lit: Lit, big: string, why: string) => {
    expect(await request(ENGINE, { JumpSong: { at } })).toBe("Accepted");
    await clock.advance(50);
    await expectOutput(lit, why);
    await expect(widgetOf(page, "Auto-DJ").locator(".a-what b").first(), why).toHaveText(`Now${big}`);
  };
  await press("Play");
  await showLayout(page, "Auto-DJ");
  await autoSong(start - 1000, UV_FULL, "Cue stack 2", "before the flash");
  await autoSong(Math.round((start + end) / 2), MOVER_FULL, "Cue stack 1", "in the flash");
  await widgetOf(page, "Rules").getByRole("option").first().click({ position: { x: 60, y: 60 } });
  await expect(page.locator('[data-widget="autoRule"]')).toContainText("Own cue wins");
  const strip = widgetOf(page, "Auto-DJ");
  await expect(strip.locator(".a-piece[data-rule]"), "the pieces of the rules stay").toHaveCount(PHASES.length);
  await expect(strip.locator(".a-piece[data-own]"), "the flash is on them").toHaveCount(1);
  await expect(widgetOf(page, "All songs").locator(".a-run[data-own]")).toHaveCount(1);
  await expect(widgetOf(page, "All songs")).toContainText("Empty bars: 0");
  await page.screenshot({ path: "harness/out/b4/song/own-cues-auto-dj.png" });
  expect(await send(ENGINE, { StopStack: { stack: 1 } })).toBe("Accepted");
  await clock.advance(50);
  await expectOutput(UV_FULL, "after Stop of the flash, the rule plays from there");
  await expect(strip.locator(".a-what b").first(), "after Stop of the flash").toHaveText("NowCue stack 2");
  await expect(page.locator('[data-widget="autoRule"]')).toContainText("Plays now");
  await autoSong(end + 500, UV_FULL, "Cue stack 2", "after the flash");

  // Running on Show has 1 row for each cue stack that the song plays, below the row of the song, with its own Stop:
  // it ends only this cue stack.
  await showLayout(page, "Show");
  const running = widgetOf(page, "Running");
  const ofSong = (name: string) => running.getByRole("listitem", { name: `${name} in ${song!.title}`, exact: true });
  const stop = (name: string) => ofSong(name).getByRole("button", { name: `Stop ${name} in ${song!.title}`, exact: true }).click();
  const songRow = running.getByRole("listitem", { name: `Song ${song!.title}`, exact: true });
  const jumps = async (at: number, lit: Lit, why: string) => {
    expect(await request(ENGINE, { JumpSong: { at } })).toBe("Accepted");
    await clock.advance(50);
    await expectOutput(lit, why);
  };
  const stops = async (name: string, lit: Lit, why: string) => {
    await stop(name);
    await clock.advance(50);
    await expectOutput(lit, why);
  };
  const flashes = Math.round((start + end) / 2);
  await jumps(flashes, MOVER_FULL, "the recorded flash again");
  await expect(ofSong("Cue stack 1")).toContainText("Cue of this song");
  await expect(songRow.getByRole("button", { name: `Stop the song ${song!.title}`, exact: true })).toHaveText("Stop song");
  await stops("Cue stack 1", UV_FULL, "after Stop of the recorded cue stack in Running, the rule plays");
  await expect(ofSong("Cue stack 1")).toHaveCount(0);
  await expect(ofSong("Cue stack 2")).toContainText("Rule 1");
  await page.screenshot({ path: "harness/out/b4/song/running-rule.png" });
  await stops("Cue stack 2", REST, "after Stop of the cue stack of the rule, the song plays on with no light");
  await expect(songRow).toContainText("Cue stack: none");
  await jumps(flashes, MOVER_FULL, "after a jump the song has each cue stack again");
  // A cue that he adds to the song has the same row and Stop.
  const own = end + 8000;
  expect(await send(ENGINE, { EditSongCues: { edit: { Add: { stacks: [[1, 1]], at: own } } } })).toBe("Accepted");
  await jumps(own + 500, MOVER_FULL, "the cue of the song over the rule");
  await expect(ofSong("Cue stack 1")).toContainText("Cue of this song");
  await page.screenshot({ path: "harness/out/b4/song/running-own.png" });
  await stops("Cue stack 1", UV_FULL, "after Stop of the cue of the song, the rule plays from there");
  await expect(ofSong("Cue stack 2")).toContainText("Rule 1");
  // The song plays both cue stacks, and he starts the upper one by hand too: its row in the song goes to the end and says so, and Running counts 3 cue stacks.
  for (const stack of [1, 2]) expect(await send(ENGINE, { PutPhaseStack: { cell: { Song: { of: { Each: { label: "Drop" } }, hit: false } }, stack, alone: false } })).toBe("Accepted");
  await jumps(60_000, BOTH_FULL, "both cue stacks of the Drop of this song");
  const rows = running.locator("li[data-of-song]");
  await expect(rows).toHaveCount(2);
  const upper = (await rows.first().locator("b").textContent())!;
  const lower = upper === "Cue stack 1" ? "Cue stack 2" : "Cue stack 1";
  await page.setViewportSize({ width: 1280, height: 772 });
  await widgetOf(page, "Page").getByRole("option", { name: upper, exact: true }).click();
  await clock.advance(1000);
  await expect(rows.locator("b"), "the cue stack that is completely overridden is the last one").toHaveText([lower, upper]);
  await expect(ofSong(upper)).toContainText("Overridden: started by hand");
  await expect(ofSong(lower)).not.toContainText("Overridden");
  await expect(running.locator("header").first(), "the number of the cue stacks that play").toContainText(/^Running3/);
  await page.screenshot({ path: "harness/out/b4/song/running-by-hand.png" });
  await ofSong(upper).scrollIntoViewIfNeeded();
  await running.screenshot({ path: "harness/out/b4/song/running-by-hand-end.png" });
  // Song says the same as Auto-DJ: its own cues play here, and no rule.
  await showLayout(page, "Song");
  await expect(rules).toContainText("Own cues");
  await expect(rules).not.toContainText("Rules play");
  await page.screenshot({ path: "harness/out/b4/song/own-cues-1280.png" });
});

test("in a mix, Running marks the master song, and the line of the other song shows its take, which is off", async ({ page, engine: ENGINE, clock }, info) => {
  const folder = info.outputPath("songs");
  mkdirSync(folder, { recursive: true });
  const names = [SONG, OTHER_SONG];
  for (const name of names) copyFileSync(join(resolve(".music"), name), join(folder, name));
  // Cue stack 1 with the Mover at full and Cue stack 2 with the UV wash at full, each one on the page.
  for (const [at, fixture] of [MOVER, UV].entries()) {
    expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: 65535 } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, "Record")).toHaveProperty("Started");
    expect(await send(ENGINE, { StopStack: { stack: at + 1 } })).toBe("Accepted");
  }
  await page.exposeFunction("__BOSSYLIGHTS_PICK_SONGS__", () => [folder]);
  await openDesk(page, ENGINE, "Song");
  const list = widgetOf(page, "Song list");
  await list.getByRole("button", { name: "Add songs", exact: true }).click();
  await list.getByRole("button", { name: "Select a folder…", exact: true }).click();
  await expect(list.getByRole("group", { name: "Songs" }).getByRole("button")).toHaveCount(2);
  const songs = (await query(ENGINE)).songs.map(({ title, path }) => ({ title, file: path!.split("/").at(-1)! }));
  const [first, second] = names.map((file) => songs.findIndex((song) => song.file === file));
  const button = (name: string) => widgetOf(page, "Page").getByRole("option", { name, exact: true });
  // Each song has 1 cue of 16 s, so each one gives light in a mix.
  for (const [song, stack] of [[first!, 1], [second!, 2]] as const) {
    await list.getByRole("group", { name: "Songs" }).getByRole("button", { name: songs[song]!.title }).click();
    await expect.poll(async () => (await query(ENGINE)).open_song?.song, "the press opens the song").toBe(song);
    await button(`Cue stack ${stack}`).click({ button: "right" });
    await page.keyboard.press("a");
    await expect(widgetOf(page, "Timeline").getByRole("button", { name: new RegExp(`^Cue stack ${stack},`) }), "the cue is in the song").toHaveCount(1);
  }
  const says = async (...messages: [string, unknown][]) => {
    const body = messages.map(([trigger, value]) => `${JSON.stringify({ evt: "subscribed", trigger, value })}\n`).join("");
    expect((await fetch(`http://${ENGINE}/test/os2l?time=${await clock.now()}`, { method: "POST", body })).ok).toBe(true);
    await clock.advance(1000);
  };
  const deck = (number: number, file: string, master: boolean, elapsed: number) => says(...([["get_filepath", join(folder, file)], ["loaded", "on"], ["play", "on"], ["masterdeck", master ? "on" : "off"], ["get_pitch_value", 100], ["get_time elapsed absolute", elapsed]] as const).map(([trigger, value]): [string, unknown] => [`deck ${number} ${trigger}`, value]));
  const line = (file: string) => widgetOf(page, "Running").getByRole("listitem", { name: `Song ${songs.find((song) => song.file === file)!.title}`, exact: true });
  // Each song gets a take: a press on its button while it is the master song and Record live is on.
  await says(["crossfader", 0]);
  await deck(1, SONG, true, 1000);
  const inTimeline = (name: string) => widgetOf(page, "Timeline").getByRole("button", { name, exact: true });
  const opens = (song: number, why: string) => expect.poll(async () => { await clock.advance(300); return (await query(ENGINE)).open_song?.song; }, why).toBe(song);
  await opens(second!, "the song that he opened last");
  await inTimeline("PERFORM").click();
  await opens(first!, "PERFORM goes on, so the master song opens");
  await expect(widgetOf(page, "Timeline").getByRole("status")).toContainText("Follows the master");
  await inTimeline("Record live").click();
  await expect(inTimeline("Record live")).toHaveAttribute("aria-pressed", "true");
  const record = async (name: string) => {
    for (const checked of ["true", "false"]) {
      await button(name).click();
      await expect(button(name)).toHaveAttribute("aria-checked", checked);
      await clock.advance(1000);
    }
  };
  await record("Cue stack 2");
  // On another screen, the dock names the song that gets the recording, and the name changes with the master song.
  const mark = widgetOf(page, "Screens").getByRole("button", { name: "Record live is on: open Song", exact: true });
  await showLayout(page, "Patch");
  // The desk finds the song of a deck when its clock moves.
  const recordsInto = (song: number, why: string) => expect.poll(async () => { await clock.advance(200); return mark.textContent(); }, why).toBe(`● Record live${songs[song]!.title}`);
  await recordsInto(first!, "the song of the master deck");
  await expect(mark).toHaveAttribute("title", `Deck 1: ${songs[first!]!.title}`);
  await says(["crossfader", 1]);
  await deck(2, OTHER_SONG, true, 1000);
  await deck(1, SONG, false, 8000);
  await recordsInto(second!, "the other song became the master");
  await showLayout(page, "Show");
  await record("Cue stack 1");
  // While Record live is on, the dock says it on each screen, and a press opens Song. While it is off, the dock has nothing about it.
  await showLayout(page, "Song");
  await list.getByRole("group", { name: "Songs" }).getByRole("button", { name: songs[first!]!.title }).click();
  await expect.poll(async () => (await query(ENGINE)).open_song?.song, "the song that does not get the recording is open").toBe(first);
  await showLayout(page, "Patch");
  // 1280 x 772 is the page in the window of 1280 x 800 of the app.
  for (const size of [{ width: 1280, height: 772 }, ...WINDOWS.slice(1, 2)]) {
    await page.setViewportSize(size);
    await expect(mark).toBeInViewport({ ratio: 1 });
    await expect(widgetOf(page, "Screens").getByRole("button", { name: "Edit screen" }), `all screens are in the dock at ${size.width}`).toBeInViewport({ ratio: 1 });
    await expect.poll(() => mark.locator(".k-label, .k-reason").evaluateAll((lines) => lines.every((line) => line.scrollWidth <= line.clientWidth)), `both lines are complete at ${size.width}`).toBe(true);
    await page.screenshot({ path: `harness/out/b4/song/dock-record-${size.width}.png` });
  }
  await page.setViewportSize(WINDOWS[0]!);
  // Song opens with the song that gets the recording, and not with the one that was open there before.
  await mark.click();
  await expect.poll(async () => (await query(ENGINE)).open_song?.song, "the press opens the song that gets the recording").toBe(second);
  await inTimeline("Record live").click();
  await expect(mark).toHaveCount(0);

  // Running is on the Show screen. Both decks are heard, and deck 1 is the master deck.
  await showLayout(page, "Show");
  await says(["crossfader", 0.4]);
  await deck(2, OTHER_SONG, false, 2000);
  await deck(1, SONG, true, 3000);
  await expect(line(SONG)).toContainText("Master");
  await expect(line(SONG)).not.toContainText("Take");
  await expect(line(OTHER_SONG)).toContainText("Take 1, off");
  await page.screenshot({ path: "harness/out/b4/song/mix-1.png" });
  for (const song of [SONG, OTHER_SONG]) await expect(line(song).locator("small"), `the mark of ${song} is in view at 1440 x 860`).toBeInViewport({ ratio: 1 });
  // The master song was open, so the new one opens. A drag holds the view until he lets go.
  await opens(first!, "the open song goes with the master song");
  await showLayout(page, "Song");
  const status = widgetOf(page, "Timeline").getByRole("status");
  await expect(status).toContainText("Follows the master");
  const cue = await middleOf(widgetOf(page, "Timeline").getByRole("button", { name: /^Cue stack 1,/ }));
  await page.mouse.move(cue.x, cue.y);
  await page.mouse.down();
  await page.mouse.move(cue.x + 40, cue.y, { steps: 4 });
  await deck(1, SONG, false, 4000);
  await deck(2, OTHER_SONG, true, 3000);
  await expect(widgetOf(page, "Timeline").getByRole("button", { name: `: ${songs[second!]!.title}` }), "the other song is the master").toBeVisible();
  await opens(first!, "the view waits for the drag");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await opens(second!, "he finished, so the view goes to the master song");
  await expect(status).toContainText("Follows the master");
  // He opens another song: it stays, until he presses the name of the master song.
  await list.getByRole("group", { name: "Songs" }).getByRole("button", { name: songs[first!]!.title }).click();
  await opens(first!, "the press opens the song");
  await list.getByRole("group", { name: "Songs" }).getByRole("button", { name: songs[second!]!.title }).click();
  await opens(second!, "the press opens the song");
  await deck(2, OTHER_SONG, false, 5000);
  await deck(1, SONG, true, 6000);
  await opens(first!, "he opened the master song, so the view goes with it again");
  await list.getByRole("group", { name: "Songs" }).getByRole("button", { name: songs[second!]!.title }).click();
  await opens(second!, "the press opens the song");
  // In the Timeline, the name of the song that plays is complete on its button, and its deck or its take is short beside it.
  const away = widgetOf(page, "Timeline").getByRole("button", { name: `: ${songs[first!]!.title}` });
  await expect(away).toHaveText(songs[first!]!.title);
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expect.poll(() => away.locator(".k-label").evaluate((label) => label.scrollWidth <= label.clientWidth && label.scrollHeight <= label.clientHeight), `no part of the name is cut at ${size.width} x ${size.height}`).toBe(true);
    await page.screenshot({ path: `harness/out/b4/song/mix-name-${size.width}.png` });
  }
  await page.setViewportSize(WINDOWS[0]!);
  await showLayout(page, "Show");
  // The crossfader goes to deck 2, and deck 2 is the master deck.
  await says(["crossfader", 0.6]);
  await deck(1, SONG, false, 6000);
  await deck(2, OTHER_SONG, true, 5000);
  await expect(line(OTHER_SONG)).toContainText("Master");
  await expect(line(OTHER_SONG)).not.toContainText("Take");
  await expect(line(SONG)).toContainText("Take 1, off");
  await page.screenshot({ path: "harness/out/b4/song/mix-2.png" });
});
