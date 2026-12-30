// Runs the same presses on 2 engines in virtual time, on the garage rig, and compares each DMX frame, byte by byte, each answer and each LED.
//   npm run compare -- OLD NEW [--plant FRAME]
//   npm run compare -- ENGINE ENGINE --hand second|controller    the same gestures from the first window and from the other hand
//   npm run compare -- OLD NEW --rig theatre    the old engine makes a show on the theatre rig and saves it, and then both engines open it and play it
// Run it from the root of a checkout (it reads e2e/garage.bossylights or e2e/theatre.bossylights, .music and the definitions)
// --plant changes 1 channel by 1 in 1 frame of NEW: the comparison must then fail. Each run ends with 1 when the engines differ.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { desk, until } from "./desk.mjs";
import { differences } from "./differences.mjs";
import { LAST, makesOldShow, playsOldShow } from "./old-show.mjs";
import { DDP, gestures, presses } from "./presses.mjs";

/** The song and its phases, as the analysis of the song data gives them: bar 1 at 1 s, a bar has 2 s. */
function songIn(folder) {
  const [music] = readdirSync(".music").filter((name) => name.includes("Purple Hat"));
  const song = join(folder, "songs", "song.mp3");
  const analysis = join(folder, "data", "Musicky", "edm-analysis");
  mkdirSync(join(folder, "songs"));
  mkdirSync(join(analysis, "final"), { recursive: true });
  copyFileSync(join(".music", music), song);
  const at = (bar) => 1.012 + 2 * bar;
  const bars = 100;
  const sections = [["intro", 0], ["drop", 1], ["breakdown", 3], ["drop", 4], ["outro", 6]];
  writeFileSync(join(analysis, "final", "0000000000000001.json"), JSON.stringify({
    schema: "qlcplus-edm-final/3", grid: { bpm: 120, period: 0.5, beats_per_bar: 4, first_downbeat: 1.012, confidence: 93 },
    sections: sections.map(([label, bar], n) => ({ label, start_bar: bar, end_bar: sections[n + 1]?.[1] ?? bars, start: at(bar), end: at(sections[n + 1]?.[1] ?? bars), confidence: 90 })),
    events: [], bars: { energy: Array.from({ length: bars }, () => 0.5) },
  }));
  return { song, data: join(folder, "data"), index: (title, seconds) => writeFileSync(join(analysis, "index.json"), JSON.stringify({ "0000000000000001": { path: song, title, duration: seconds } })) };
}

/** Sends the command of an act: the first form that the engine knows. It gives [the first form, reply]: an older engine gets another form of the same press. `on.older` then says so. */
async function sent(on, { send, window }) {
  const forms = [];
  for (const form of [send].flat()) {
    const command = typeof form === "function" ? form(await on.picture()) : form;
    forms.push(command ?? "none");
    const reply = command ? await on.ask({ Send: { command } }, window) : "no play runs";
    if (reply?.Refused?.reason !== "NotACommand" || forms.length === [send].flat().length) {
      on.older ||= forms.length > 1;
      return [forms[0], reply];
    }
  }
}

/** Sends an act of the programmer, or its commands `old` to an engine that does not know the request. It gives [act, the refusal or "taken"]: the 2 forms have other replies. */
async function programmed(on, { program, old, window }) {
  const reply = await on.ask({ Program: { act: program } }, window);
  if (reply?.Refused?.reason !== "NotACommand") return [program, reply?.Refused ? reply : "taken"];
  const replies = [];
  for (const command of old) replies.push(await on.ask({ Send: { command } }, window));
  await on.ask({ Select: { press: "Applied" } }, window);
  return [program, replies.find((each) => each?.Refused) ?? "taken"];
}

/** What the engine `program` gives for the presses on the show `show`: each frame with its time and the part of the presses, each answer, and the LEDs. With `last`, also the show file when it has the text `last`. */
async function run(program, acts, show = () => readFileSync("e2e/garage.bossylights", "utf8"), last) {
  const folder = mkdtempSync(join(tmpdir(), "frames-"));
  const { song, data, index } = songIn(folder);
  const on = await desk(resolve(program), (address) => show(song, address), data);
  const [answers, parts, between] = [[], [], new Set()];
  try {
    index("Purple Hat", 1);
    await on.addFolder(join(folder, "songs"));
    const [{ title, length }] = (await on.picture()).songs;
    index(title, length / 1000);
    await until("the phases of the song", async () => (await on.picture()).songs[0].data?.Read?.phases?.length);
    for (const act of acts(on.device.address)) {
      if (act.values) await on.time();
      const from = on.times.length;
      if (act.part) parts.push({ part: act.part, allowed: act.allowed, frame: on.device.frames.length });
      if (act.ms) await on.advance(act.ms);
      if (act.midi) await on.hand(act.midi, [act.gives].flat().at(on.older ? -1 : 0));
      if (act.os2l) await on.os2l({ ...act.os2l, "deck 1 get_filepath": song }, (await on.time()) + 1);
      // a thread of its own finds the song of a deck by its audio hash, in real time: the time stands still until then
      if (act.found) await until("the song of the deck in the list", async () => JSON.stringify((await on.picture()).virtualdj).includes('"InList"'));
      if (act.ask) answers.push([act.ask, await on.ask(act.ask, act.window)]);
      if (act.program) answers.push(await programmed(on, act));
      if (act.send) answers.push(await sent(on, act));
      // 1 value for 2 fixtures is 1 command from one hand and 2 from another. Each command is 1 frame of the virtual time, so a command that changes nothing takes the place of a missing one, and only the last of these frames counts
      if (act.values) {
        for (await on.time(); on.times.length < from + act.values; await on.time()) await on.ask({ Send: { command: { ReleaseChannel: { channel: { universe: 8, address: 512 } } } } });
        for (let n = from; n < from + act.values - 1; n += 1) between.add(n);
      }
    }
    await on.advance(500);
    if (last) await until(`${last} in the show file`, () => on.show().includes(last));
    const counts = (_, n) => !between.has(n);
    const shifted = parts.map(({ part, allowed, frame }) => ({ part, allowed, frame: frame - [...between].filter((n) => n < frame).length }));
    return { frames: on.device.frames.filter(counts), times: on.times.filter(counts), answers, parts: shifted, leds: on.leds(), saved: last && { song, text: on.show() } };
  } finally {
    await on.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

const [older, newer, flag, value] = process.argv.slice(2);
const acts = flag === "--hand" ? [(address) => gestures(address, "first"), (address) => gestures(address, value)] : Array(2).fill(flag === "--rig" ? playsOldShow : presses);
const from = Date.now();
/** The show `text` with the device of the run as its only output, as output 1. */
const sentTo = (text, address) => JSON.stringify({ ...JSON.parse(text), outputs: [{ id: 1, ...DDP(address).SetOutput, output: undefined }] });
/** The show of the old engine, with the song in the folder of this run. */
async function oldShow() {
  const { saved, answers } = await run(older, makesOldShow, (_, address) => sentTo(readFileSync(`e2e/${value}.bossylights`, "utf8"), address), LAST);
  const refused = answers.filter(([, reply]) => reply?.Refused);
  if (refused.length > 0) throw new Error(`the old engine refused ${JSON.stringify(refused)}`);
  return (song, address) => sentTo(saved.text.replaceAll(saved.song, song), address);
}
const show = flag === "--rig" ? await oldShow() : undefined;
const [old, now] = await Promise.all([older, newer].map((program, n) => run(program, acts[n], show).catch((cause) => { throw new Error(`${program} did not finish the presses`, { cause }); })));
if (flag === "--plant") now.frames[Number(value)][20] ^= 1;
const refused = old.answers.filter(([, reply]) => typeof reply === "object" && "Refused" in reply);
const lit = new Set(old.frames.map((frame) => frame.toString("latin1"))).size;
console.log(`${old.answers.length} presses, ${old.frames.length} frames of ${old.frames[0].length} channels, ${lit} different frames, ${old.leds.length} bytes to the LEDs, ${((Date.now() - from) / 1000).toFixed(1)} s`);
for (const { part, frame, allowed } of old.parts) console.log(`  from frame ${frame}: ${part}${allowed ? `, with an allowed difference: ${JSON.stringify(allowed)}` : ""}`);
console.log(`refused by the old engine: ${refused.length}${refused.slice(0, 5).map((each) => `\n  ${JSON.stringify(each)}`).join("")}`);
// 2 hands send different requests, so their answers are not the same
const found = flag === "--hand" ? differences({ ...old, answers: [] }, { ...now, answers: [] }) : differences(old, now);
console.log(found.length === 0 ? `each frame${flag === "--hand" ? "" : ", each answer"} and each LED is equal` : found.join("\n"));
process.exit(found.length === 0 ? 0 : 1);
