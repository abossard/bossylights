import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { datedTestNames, kindsOf, oldNames, partsOf, protocolNames, wordsOf } from "./names.mjs";

const FILE = "crates/engine/src/lib.rs";
const KINDS = ["Ddp", "DmxUsbPro"];

// [line, named]
const cases = [
  ["let kind = OutputKind::Ddp { address, color };", true],
  ["/// sends DDP packets", true],
  ["fn send_ddp() {}", true],
  ["struct DdpPacket;", true],
  ["use std::net::UdpSocket;", true],
  ["// over udp", true],
  ["OutputKind::DmxUsbPro { adapter: 1 }", true],
  ["fn dmx_usb_pro() {}", true],
  ["// a DMX USB Pro adapter", true],
  ["// a dmx-usb-pro adapter", true],
  ["// the serial port", true],
  ["let port = usb_serial();", true],
  ["let port = SerialPort::open();", true],
  ["OutputKind::ArtNet { .. } => {}", true], // a variant not on the list yet
  ["use engine_core::OutputKind::*;", false],
  ["fn open(kind: OutputKind) {}", false],
  ["#[derive(Serialize, Deserialize)]", false],
  ["serializer.collect_seq(levels)", false],
  ["use serde::Serialize;", false],
  ["let output = Output::new(run, rate, now);", false],
  ["fn add_pixel(updated: bool) {}", false],
  ["// a socket, a dmx universe, a usb hub", false],
];
for (const [line, named] of cases) {
  test(`${named ? "names" : "does not name"}: ${line}`, () => {
    assert.equal(protocolNames(FILE, line, KINDS).length, named ? 1 : 0);
  });
}

// [line, named with ArtNet on the list]
const newKind = [
  ["ArtNet { universe } => send(universe),", true],
  ["fn art_net_packet() {}", true],
  ["// over Art-Net", true],
  ["// art, then net", false],
];
for (const [line, named] of newKind) {
  test(`a new kind ArtNet: ${named ? "names" : "does not name"}: ${line}`, () => {
    assert.equal(protocolNames(FILE, line, [...KINDS, "ArtNet"]).length, named ? 1 : 0);
  });
}

test("the list of kinds may name them; the hit says where", () => {
  const source = "a\nOutputKind::Ddp";
  assert.deepEqual(protocolNames("crates/engine-core/src/model/kinds.rs", source, KINDS), []);
  assert.deepEqual(protocolNames(FILE, source, KINDS), [`${FILE}:2: OutputKind::Ddp`]);
});

// [source, kinds]
const kindCases = [
  [
    `/// What kind.
#[derive(Clone)]
pub enum OutputKind {
    /// DDP over UDP. \`address\` is {"a": 1}.
    Ddp {
        #[cfg_attr(test, ts(type = "string"))]
        address: SocketAddrV4,
        color: Color,
    },
    DmxUsbPro { adapter: Adapter },
    ArtNet(Universe),
    Sacn,
}

pub enum Color { Rgb }`,
    ["Ddp", "DmxUsbPro", "ArtNet", "Sacn"],
  ],
  ["pub enum Color { Rgb }", []],
];
for (const [source, kinds] of kindCases) {
  test(`kinds of ${JSON.stringify(source.slice(0, 40))}`, () => {
    assert.deepEqual(kindsOf(source), kinds);
  });
}

// [path, named by a milestone, a ticket or a review]
const testNameCases = [
  ["crates/engine-server/tests/m3_wake.rs", true],
  ["crates/engine/tests/t7_review_realtime.rs", true],
  ["crates/engine-server/tests/review_248_queued_press.rs", true],
  ["crates/engine-server/tests/review_261.rs", true],
  ["crates/engine-server/tests/t4_channels.rs", true],
  ["e2e/m4_status.spec.ts", true],
  ["crates/engine-server/tests/first_due_frame.rs", false],
  ["crates/engine/tests/mock/mod.rs", false],
  ["crates/engine/src/m3_thing.rs", false],
  ["crates/engine-server/tests/mover_step.rs", false],
];
for (const [path, dated] of testNameCases) {
  test(`test name ${path}: ${dated ? "dated" : "plain"}`, () => assert.deepEqual(datedTestNames([path]), dated ? [path] : []));
}

// The old words of a cue, a cue stack and an FX. A hit is "path:line: name".
// `renames`: each old name with its new one. `stays`: each name with an old word that means another thing, and why.
// `where` of a name that stays limits it to these folders or files. `done`: the folders where only these names can be.
const LIST = {
  renames: [],
  stays: [
    { name: "createEffect", why: "SolidJS" },
    { name: "Step", where: ["crates/os2l"], why: "a step of a test" },
  ],
  done: [],
};
// [line, the old names in it, path]
const oldWordCases = [
  ["pub struct SavedLook {", ["SavedLook"]],
  ["    pub look: u16,", ["look"]],
  ["use looks::Looks;", ["looks", "Looks"]],
  ["const LOOK_MOST: usize = 1;", ["LOOK_MOST"]],
  ["fn cue_steps(effect: FxEffect) {}", ["cue_steps", "effect", "FxEffect"]],
  ["enum Kind { Scene, Chaser, CueList }", ["Scene", "Chaser", "CueList"]],
  ["struct Pattern { wave: Wave, rank: Rank, sequence: u8 }", ["Pattern", "wave", "Wave", "rank", "Rank", "sequence"]],
  ["const row = props.look;", ["look"], "ui/src/App.tsx"],
  // a name of 2 words or more also in a comment and in a text
  ["/// The rows of [`SavedLook`].", ["SavedLook"]],
  ['if (why === "NoSuchLook") return;', ["NoSuchLook"], "ui/src/App.tsx"],
  // the keys of a show file, and plain English
  ['#[serde(rename = "look")]', []],
  ['let row = r#"{"look":1,"effect":"Invert"}"#;', []],
  ["// look at the step before", []],
  ["let shown = 1; // Looks like a wave", []],
  ["fn looking(at: Waveform) {}", []],
  ["struct CueStack { fx: Fx }", []],
  // the names that stay
  ["createEffect(() => {});", [], "ui/src/App.tsx"],
  ["enum Step { Send }", [], "crates/os2l/tests/os2l.rs"],
  ["enum Step { Send }", ["Step"], "crates/os2l-other/src/lib.rs"],
];
for (const [line, old, path = "crates/wire/src/lib.rs"] of oldWordCases) {
  test(`old names in ${path}: ${line}`, () => {
    assert.deepEqual(oldNames(path, `\n${line}`, LIST), old.map((name) => `${path}:2: ${name}`));
  });
}

const words = () => JSON.parse(readFileSync("scripts/words/names.json", "utf8"));
/** The code of the crates, the UI and the shell, with its tests and without the files of other projects. */
const code = () =>
  execFileSync("git", ["ls-files", "-co", "--exclude-standard", "crates", "ui/src", "shell"], { encoding: "utf8", maxBuffer: 1 << 26 })
    .split("\n")
    .filter((path) => /\.(rs|tsx?|m?js)$/.test(path) && !/\/(oracle|reference)\//.test(path) && existsSync(path));

test("each name with an old word in the crates, the UI and the shell is on the list", () => {
  const list = words();
  const renamed = new Set(list.renames.map(({ old }) => old));
  const missing = code()
    .flatMap((path) => oldNames(path, readFileSync(path, "utf8"), list))
    .filter((hit) => !renamed.has(hit.split(": ").pop()));
  assert.deepEqual(missing, []);
});

test("each row of the list is complete, and no new name has an old word", () => {
  const { renames, stays } = words();
  const KINDS_OF_NAMES = ["type", "field", "function", "module", "crate", "file", "API word"];
  const OLD = /^(looks?|scenes?|chasers?|effects?|steps?|sequences?|patterns?|waves?|ranks?)$/;
  const bad = renames.filter(
    (row) =>
      !row.old || !row.new || !row.where?.length || !KINDS_OF_NAMES.includes(row.kind) || wordsOf(row.new).some((word) => OLD.test(word)) || /cue list/.test(wordsOf(row.new).join(" ")),
  );
  assert.deepEqual(bad, []);
  assert.deepEqual(stays.filter(({ name, why }) => !name || !why), []);
  // a name that goes in one place and stays in another one says where it stays
  const renamed = new Set(renames.map(({ old }) => old));
  assert.deepEqual(stays.filter(({ name, where }) => renamed.has(name) && !where?.length), []);
});

test("the crate of the cue stacks has its new name, and the check covers it", () => {
  const { renames, done } = words();
  const crate = renames.find(({ old }) => old === "crates/looks");
  assert.equal(existsSync("crates/looks/Cargo.toml"), false);
  assert.equal(existsSync(`${crate.new}/Cargo.toml`), true);
  assert.ok(done.some((folder) => `${crate.new}/`.startsWith(`${folder}/`)), `${crate.new} is not in done`);
});

// The check itself on a tree with 1 planted file: it refuses an old name in the code and in the name of a file or a folder.
// [the planted file, its text, what the check says, or undefined when the check passes]
const plantedCases = [
  ["crates/wire/src/lib.rs", "pub struct SavedLook;", "crates/wire/src/lib.rs:1: SavedLook"],
  ["ui/src/App.tsx", "const row = props.look;", "ui/src/App.tsx:1: look"],
  ["shell/src/main.rs", "struct Chaser;", "shell/src/main.rs:1: Chaser"],
  ["crates/looks/Cargo.toml", "", "crates/looks/Cargo.toml"],
  ["ui/src/LookList.tsx", "", "ui/src/LookList.tsx"],
  ["shell/src/cue_list.rs", "", "shell/src/cue_list.rs"],
  // a row with `prev` or `next` is for the places that it names, and not for the whole file
  ["crates/engine-server/src/lib.rs", "struct Saved { look: u16 }", "crates/engine-server/src/lib.rs:1: look"],
  ["crates/engine-server/src/controller.rs", "fn saved(look: u16) {}", "crates/engine-server/src/controller.rs:1: look"],
  ["crates/engine-server/src/doctor.rs", "struct Saved { look: u16 }", "crates/engine-server/src/doctor.rs:1: look"],
  ["crates/engine-server/src/lib.rs", "fn look() { reading.look(); }", undefined],
  ["crates/engine-server/src/doctor.rs", "struct Check { look: String }", undefined],
  // where `step` stays, a longer name with it stays too, but not a step of a cue
  ["ui/src/Field.tsx", "const lastStep = 1;", undefined],
  ["crates/engine-server/tests/doctor.rs", "fn each_step_of_doctor_is_told() {}", undefined],
  ["crates/engine-server/src/lib.rs", "struct CueStep;", "crates/engine-server/src/lib.rs:1: CueStep"],
  ["ui/src/Field.tsx", "const cueSteps = 1;", "ui/src/Field.tsx:1: cueSteps"],
  ["ui/src/Field.tsx", "const lastLook = 1;", "ui/src/Field.tsx:1: lastLook"],
  ["crates/rig/src/room.rs", "fn last_step() {}", "crates/rig/src/room.rs:1: last_step"],
  // names that stay
  ["ui/src/Waveform.tsx", "", undefined],
  ["ui/src/stage-scene.ts", "", undefined],
  ["crates/engine-server/examples/wled_pattern.rs", "", undefined],
];
for (const [planted, text, said] of plantedCases) {
  test(`the check on a tree with ${planted}${text && `: ${text}`}`, (t) => {
    const tree = mkdtempSync(join(tmpdir(), "names-"));
    t.after(() => rmSync(tree, { recursive: true, force: true }));
    const put = (path, content) => {
      mkdirSync(dirname(join(tree, path)), { recursive: true });
      writeFileSync(join(tree, path), content);
    };
    for (const folder of ["crates/engine", "e2e", "shell", "ui/src"]) mkdirSync(join(tree, folder), { recursive: true });
    put("crates/engine-core/src/model/kinds.rs", "enum OutputKind { Ddp }");
    put("scripts/words/names.json", readFileSync("scripts/words/names.json", "utf8"));
    put(planted, text);
    const { status, stderr } = spawnSync(process.execPath, [resolve("scripts/check-names.mjs")], { cwd: tree, encoding: "utf8" });
    if (said === undefined) assert.deepEqual([status, stderr], [0, ""]);
    else assert.deepEqual([status, stderr.includes(said)], [1, true], stderr);
  });
}

test("a comment names, in backticks, no name that the list took out of its file", () => {
  const rows = words().renames.filter((row) => row.in && /^\w+$/.test(row.old));
  const stale = code().flatMap((path) => {
    const source = readFileSync(path, "utf8");
    const parts = partsOf(path, source);
    const comments = parts.filter((part) => !part.code && /^\/[/*]/.test(part.text));
    const has = new Set(parts.filter((part) => !comments.includes(part)).flatMap((part) => part.text.match(/[A-Za-z_]\w*/g) ?? []));
    const covers = (place) => `${path}/`.startsWith(`${place.split("#")[0]}/`);
    const gone = new Set(rows.filter((row) => row.in.some(covers) && !has.has(row.old)).map((row) => row.old));
    return comments.flatMap((part) =>
      [...part.text.matchAll(/`([A-Za-z_]\w*)`/g)]
        .filter(([, name]) => gone.has(name))
        .map((m) => `${path}:${source.slice(0, part.at + m.index).split("\n").length}: ${m[1]}`),
    );
  });
  assert.deepEqual(stale, []);
});

// GLOSSARY.md, the decisions and the design rules name code in backticks. One name alone there is English or a key of a show file.
test("the documents that name code have the new names", () => {
  const list = words();
  const renamed = new Set(list.renames.map(({ old }) => old));
  const documents = ["GLOSSARY.md", "DECISIONS.md", "design/RULES.md", ...readdirSync("decisions").map((name) => `decisions/${name}`)];
  const stale = documents.flatMap((path) =>
    readFileSync(path, "utf8")
      .split("\n")
      .flatMap((line, at) =>
        [...line.matchAll(/`([^`]+)`/g)]
          .map(([, span]) => span)
          .filter((span) => (span.match(/[A-Za-z_]\w*/g) ?? []).length > 1 && !existsSync(span))
          .flatMap((span) => oldNames("crates/wire/src/lib.rs", span, list).map((hit) => hit.split(": ").pop()))
          .filter((name) => renamed.has(name))
          .map((name) => `${path}:${at + 1}: ${name}`),
      ),
  );
  assert.deepEqual(stale, []);
});
