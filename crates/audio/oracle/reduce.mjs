// Reduces the full traces of the owner's QLC+ fork to the reference files of the crate.
//
//   node oracle/reduce.mjs <folder of the traces> <folder to write> <id>...
//
// It reads <folder of the traces>/<id>.jsonl: one JSON object for each line, a header and one
// frame for each block (about 100 MB for 30 s). The test program of the fork writes them:
// see "How to make the reference files again" in READY.md.
//
// It writes 2 files for each id:
//
// - <id>.json: the SHA-256 of the sound that the fork got, the count of blocks, the gate of
//   each block as "0" and "1", the blocks of each onset, beat and kick event, and the
//   centre of each band of the 3 banks.
// - <id>.bin: for each block, first the 17 numbers of SCALARS as `f32`, then the 144 levels
//   of the banks as `u16` (each bank: 24 processed, then 24 novelty). All low byte first.
//
// A level of a bank is stored as round((level + BANK_OFFSET) * BANK_SCALE): the step is
// 1/16384, so a stored level is within 3.1e-5 of the level of the fork. The tolerance of
// the fork is 1e-3. Each other number is the value of the fork rounded to `f32`.

import { createReadStream, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

const SCALARS = [
  "raw_rms",
  "volume_raw",
  "volume_filtered",
  "pitch_midi",
  "tempo_bpm",
  "tempo_confidence",
  "powers_raw.beat",
  "powers_raw.bass",
  "powers_raw.mid",
  "powers_raw.high",
  "powers.beat",
  "powers.bass",
  "powers.mid",
  "powers.high",
  "volume_peak_db",
  "onset_level",
  "pitch_confidence",
];
const BANDS = 24;
const BANK_SCALE = 16384;
const BANK_OFFSET = 0.25;
// The event counters of the fork, by the name of the crate.
const EVENTS = { onset: "onset", beat: "tempo", kick: "kick" };

const [traces, out, ...ids] = process.argv.slice(2);
if (!traces || !out || ids.length === 0) {
  console.error("usage: node oracle/reduce.mjs <folder of the traces> <folder to write> <id>...");
  process.exit(2);
}
mkdirSync(resolve(out), { recursive: true });

for (const id of ids) {
  const trace = join(resolve(traces), `${id}.jsonl`);
  let header = null;
  let centres = null;
  let gate = "";
  const events = { onset: [], beat: [], kick: [] };
  const last = { onset: 0, beat: 0, kick: 0 };
  const chunks = [];
  let outside = 0;
  for await (const line of createInterface({ input: createReadStream(trace), crlfDelay: Infinity })) {
    const record = JSON.parse(line);
    if (record.kind === "header") {
      header = record;
      continue;
    }
    if (record.kind !== "frame") continue;
    const block = record.frame;
    if (block !== gate.length) throw new Error(`${id}: frame ${block} comes after ${gate.length} frames`);
    centres ??= record.banks.map((bank) => bank.centers_hz);
    gate += record.gate ? "1" : "0";
    // One entry for each event, also when 2 events are in 1 block.
    for (const [name, field] of Object.entries(EVENTS)) {
      for (let more = last[name]; more < record.events[field]; more += 1) events[name].push(block);
      last[name] = record.events[field];
    }
    const scalars = Float32Array.from([
      record.raw_rms,
      record.volume_raw,
      record.volume_filtered,
      record.pitch_midi,
      record.tempo_bpm,
      record.tempo_confidence,
      ...record.powers_raw,
      ...record.powers,
      record.volume_peak_db,
      record.onset_level,
      record.pitch_confidence,
    ]);
    const levels = new Uint16Array(3 * 2 * BANDS);
    let at = 0;
    for (const bank of record.banks) {
      for (const level of [...bank.processed, ...bank.novelty]) {
        const stored = Math.round((level + BANK_OFFSET) * BANK_SCALE);
        if (stored < 0 || stored > 0xffff) outside += 1;
        levels[at] = Math.min(Math.max(stored, 0), 0xffff);
        at += 1;
      }
    }
    if (at !== levels.length || scalars.length !== SCALARS.length) throw new Error(`${id}: block ${block} has another layout`);
    chunks.push(Buffer.from(scalars.buffer), Buffer.from(levels.buffer));
  }
  if (outside > 0) throw new Error(`${id}: ${outside} levels are outside the stored range`);
  if (header.frame_count !== gate.length) throw new Error(`${id}: the header has ${header.frame_count} frames, the trace ${gate.length}`);
  const text = [
    `"source": "audioanalyzer_test dumpCorpus of the QLC+ fork, reduced by oracle/reduce.mjs"`,
    `"id": "${id}"`,
    `"pcm_sha256": "${header.pcm_sha256}"`,
    `"blocks": ${gate.length}`,
    `"scalars": ${JSON.stringify(SCALARS)}`,
    `"bank_scale": ${BANK_SCALE}`,
    `"bank_offset": ${BANK_OFFSET}`,
    `"gate": "${gate}"`,
    ...Object.entries(events).map(([name, blocks]) => `"${name}": [${blocks}]`),
    `"centres_hz": ${JSON.stringify(centres)}`,
  ];
  const json = join(resolve(out), `${id}.json`);
  const bin = join(resolve(out), `${id}.bin`);
  writeFileSync(json, `{\n${text.join(",\n")}\n}\n`);
  writeFileSync(bin, Buffer.concat(chunks));
  const size = statSync(json).size + statSync(bin).size;
  const counts = Object.entries(events).map(([name, blocks]) => `${blocks.length} ${name}`).join(", ");
  console.log(`${id}: ${gate.length} blocks, ${counts}, reference ${size} bytes`);
}
