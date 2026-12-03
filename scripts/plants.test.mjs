import assert from "node:assert/strict";
import { test } from "node:test";
import { executable, folderProblems, hashed, helpers, kinds, modules, plantProblems, report, rustResults, seenRed } from "./plants.mjs";

const PIXELS = "crates/engine-server/tests/scenarios/wire/pixels.rs";

// [case, text, result, or the words of the refusal]
const moduleCases = [
  ["a scenario file", '#[path = "scenarios/wire/pixels.rs"]\nmod pixels;', { pixels: PIXELS }],
  ["a helper of another crate: the path has no ..", '#[path = "../../outputs/tests/common/stream.rs"]\nmod output_stream;', { output_stream: "crates/outputs/tests/common/stream.rs" }],
  ["a comment line and an empty line", '// Each child is a scenario.\n\n#[path = "scenarios/wire/pixels.rs"]\nmod pixels;\n', { pixels: PIXELS }],
  ["a mod line with no path line above it", '#[path = "scenarios/wire/pixels.rs"]\n\nmod pixels;', /"mod pixels;" has no #\[path\] line above it/],
];
for (const [name, text, result] of moduleCases) {
  test(`modules: ${name}`, () => (result instanceof RegExp ? assert.throws(() => modules(text), result) : assert.deepEqual(modules(text), result)));
}

// The line of cargo for the scenario tests on this desk, 3 Dec, with the keys that the script does not read left out.
const ARTIFACT =
  '{"reason":"compiler-artifact","package_id":"path+file:///work/crates/engine-server#0.0.0","target":{"kind":["test"],"crate_types":["bin"],"name":"scenarios","src_path":"/work/crates/engine-server/tests/scenarios.rs","test":true},"features":["test-support"],"filenames":["/work/target/debug/deps/scenarios-5b4c34904e36b45a"],"executable":"/work/target/debug/deps/scenarios-5b4c34904e36b45a","fresh":false}';
const LIBRARY = '{"reason":"compiler-artifact","target":{"kind":["lib"],"name":"scenarios"},"executable":null,"fresh":true}';
const OTHER = '{"reason":"compiler-artifact","target":{"kind":["test"],"name":"routes"},"executable":"/work/target/debug/deps/routes-1"}';
const FINISHED = '{"reason":"build-finished","success":true}';

// [case, lines, the program, or the words of the refusal]
const executableCases = [
  ["the line of the scenario tests", [OTHER, ARTIFACT, FINISHED], "/work/target/debug/deps/scenarios-5b4c34904e36b45a"],
  ["a line with no program, and a line that is no JSON, are not it", [LIBRARY, "   Compiling outputs", ARTIFACT], "/work/target/debug/deps/scenarios-5b4c34904e36b45a"],
  ["no such line", [OTHER, LIBRARY, FINISHED], /cargo named no test program/],
];
for (const [name, lines, result] of executableCases) {
  test(`executable: ${name}`, () => (result instanceof RegExp ? assert.throws(() => executable(lines.join("\n")), result) : assert.equal(executable(lines.join("\n")), result)));
}

const HARDWARE = "crates/engine-server/tests/scenarios/wire/hardware_checks.rs";
const MODULES = { pixels: PIXELS, held_lights: "crates/engine-server/tests/scenarios/held_lights.rs", hardware_checks: HARDWARE, blackout_on_the_wire: "crates/engine-server/tests/scenarios/wire/blackout_on_the_wire.rs" };
// Lines of the test program on this desk, 3 Dec (rustc of `rust-toolchain.toml`). `started`, `ok` and the suite line
// `ok` are of a run on the clean tree. `failed`, `timeout` and the suite line `failed` are of the first plant run.
const SUITE_STARTED = '{ "type": "suite", "event": "started", "test_count": 1 }';
const STARTED = '{ "type": "test", "event": "started", "name": "held_lights::a_client_reads_back_what_a_light_holds_after_each_set_and_release" }';
const OK = '{ "type": "test", "name": "held_lights::a_client_reads_back_what_a_light_holds_after_each_set_and_release", "event": "ok" }';
const SUITE_OK = '{ "type": "suite", "event": "ok", "passed": 1, "failed": 0, "ignored": 0, "measured": 0, "filtered_out": 82, "exec_time": 0.139025125 }';
const SUITE_FAILED = '{ "type": "suite", "event": "failed", "passed": 65, "failed": 18, "ignored": 0, "measured": 0, "filtered_out": 0, "exec_time": 470.591102833 }';
const FAILED = String.raw`{ "type": "test", "name": "hardware_checks::a_light_with_rgb_only_answers_white", "event": "failed", "stdout": "\nthread 'hardware_checks::a_light_with_rgb_only_answers_white' (53522519) panicked at crates/engine-server/tests/scenarios/wire/hardware_checks.rs:279:5:\nNo fixture \"Generic\" \"Generic RGB\" in the library.\n\n" }`;
const TIMEOUT = '{ "type": "test", "event": "timeout", "name": "blackout_on_the_wire::blackout_moves_only_the_channels_its_rules_name" }';
const event = (name, word) => `{ "type": "test", "name": "${name}", "event": "${word}" }`;
const HELD = { file: MODULES.held_lights, name: "a_client_reads_back_what_a_light_holds_after_each_set_and_release", status: "passed" };

// [case, lines, results, or the words of the refusal]
const rustCases = [
  ["a test that passed", [SUITE_STARTED, STARTED, OK, SUITE_OK], [HELD]],
  ["a test that failed", [FAILED, SUITE_FAILED], [{ file: HARDWARE, name: "a_light_with_rgb_only_answers_white", status: "failed" }]],
  ["an ignored test is skipped", [event("pixels::later", "ignored"), OK, SUITE_OK], [{ file: PIXELS, name: "later", status: "skipped" }, HELD]],
  ["a failed test that wrote nothing: the line has no stdout", [event("pixels::pixel_171_is_green", "failed"), SUITE_FAILED], [{ file: PIXELS, name: "pixel_171_is_green", status: "failed" }]],
  ["started and timeout give no result", [STARTED, TIMEOUT, OK, SUITE_OK], [HELD]],
  ["a line that is no JSON, and JSON of another type", ["running 1 test", '"text"', '{ "type": "bench", "name": "pixels::x", "event": "ok" }', OK, SUITE_OK], [HELD]],
  ["no suite line: the run was stopped", [SUITE_STARTED, STARTED, OK], /gave no result/],
  ["a module that the list does not hold", [event("unknown::a_test", "ok"), SUITE_OK], /unknown::a_test: the script cannot tell the file/],
  ["a test in a nested module", [event("pixels::inner::a_test", "ok"), SUITE_OK], /pixels::inner::a_test: the script cannot tell the file/],
];
for (const [name, lines, result] of rustCases) {
  test(`rustResults: ${name}`, () =>
    result instanceof RegExp ? assert.throws(() => rustResults(lines.join("\n"), MODULES), result) : assert.deepEqual(rustResults(lines.join("\n"), MODULES), result));
}

test("helpers: the engine helpers are the module file and each module file with no test, the app helpers are the configs and each file that is no spec", () => {
  const found = helpers({ pixels: PIXELS, wire_common: "crates/engine-server/tests/common/mod.rs" }, [{ file: PIXELS, name: "pixel_171_is_green" }], ["e2e/status.spec.ts", "e2e/api.ts", "e2e/tsconfig.json"]);
  assert.deepEqual(found, {
    engine: ["crates/engine-server/tests/common/mod.rs", "crates/engine-server/tests/scenarios.rs"],
    app: ["e2e/api.ts", "e2e/tsconfig.json", "playwright.config.ts", "playwright.shell.config.ts"],
  });
});

const SHARED = { engine: ["h1.rs", "h2.rs"], app: ["e2e/api.ts"] };
const TEXTS = { "a.rs": "A", "b.rs": "B", "h1.rs": "H1", "h2.rs": "H2", "e2e/a.spec.ts": "T", "e2e/api.ts": "API" };
const ENGINE_A = { file: "a.rs", level: "engine", name: "one" };
const APP_A = { file: "e2e/a.spec.ts", level: "app", name: "a press" };
// The hashes come from `printf '<path>\n<text>\0…' | shasum -a 256`, for the file of the test and then each helper.
const HASH_A = "75023e28a741e4d52e8d814fcbce0a36c578298cd3a2eea9a727f34c829de5ba";
const HASH_A_HELPER = "c3dc9ddce1347495b6533b47c735d23d97a327a55ed813dbecaccb295162a7b0";
const HASH_APP = "66eb3b2445aaf5875e3a26e41abb07e86e468ba3f0c80d5b4326e6f5e7b54c03";

// [case, tests, texts, the hash of each test]
const hashCases = [
  ["an engine test: its file, then the helpers of the engine", [ENGINE_A], TEXTS, [HASH_A]],
  ["two tests of one file have one hash", [ENGINE_A, { ...ENGINE_A, name: "two" }], TEXTS, [HASH_A, HASH_A]],
  ["a change in an engine helper changes the engine hash and no app hash", [ENGINE_A, APP_A], { ...TEXTS, "h1.rs": "H1 changed" }, [HASH_A_HELPER, HASH_APP]],
  ["a change in another test file changes nothing", [ENGINE_A, APP_A], { ...TEXTS, "b.rs": "B changed" }, [HASH_A, HASH_APP]],
  ["a catalog test has no hash", [{ file: "ui/src/catalog/x.spec.ts", level: "catalog", name: "a fader" }], TEXTS, [undefined]],
];
for (const [name, tests, texts, hashes] of hashCases) {
  test(`hashed: ${name}`, () => {
    const found = hashed(tests, texts, SHARED);
    assert.deepEqual(found.map((one) => one.hash), hashes);
    assert.deepEqual(found.map(({ hash, ...rest }) => rest), tests);
  });
}
for (const [name, gone] of [["the file of a test", "a.rs"], ["a helper", "h2.rs"]]) {
  test(`hashed: ${name} with no text is refused`, () => {
    const { [gone]: _, ...texts } = TEXTS;
    assert.throws(() => hashed([ENGINE_A], texts, SHARED), new RegExp(`${gone.replace(".", "\\.")}: the hash of a test needs this file`));
  });
}

// [case, text, kinds, or the words of the refusal]
const kindCases = [
  [
    "the two kinds of today, with their doc comments, attributes and fields",
    '#[derive(Clone)]\n#[serde(deny_unknown_fields)]\npub enum OutputKind {\n    /// DDP over UDP.\n    Ddp {\n        #[cfg_attr(feature = "ts", ts(type = "string"))]\n        address: SocketAddrV4,\n        /// Whole pixels only.\n        color: Color,\n    },\n    /// An ENTTEC DMX USB Pro.\n    DmxUsbPro { adapter: Adapter },\n}\n\npub struct Adapter(u8);\n',
    ["ddp", "dmx-usb-pro"],
  ],
  ["a kind with no field, and a kind with a value in brackets", "pub enum OutputKind {\n    ArtNet,\n    Idn(SocketAddrV4),\n}\n", ["art-net", "idn"]],
  ["a kind with its values on lines of their own", "pub enum OutputKind {\n    Idn(\n        SocketAddrV4,\n        Color,\n    ),\n}\n", ["idn"]],
  ["no such enum", "pub enum Color {\n    Rgb,\n}\n", /no enum OutputKind/],
];
for (const [name, text, result] of kindCases) {
  test(`kinds: ${name}`, () => (result instanceof RegExp ? assert.throws(() => kinds(text), result) : assert.deepEqual(kinds(text), result)));
}

// [case, kinds, files, lines]
const plantCases = [
  ["each kind has its patch", ["ddp", "dmx-usb-pro"], ["ddp.patch", "dmx-usb-pro.patch"], []],
  ["a kind with no patch", ["ddp", "art-net"], ["ddp.patch"], ["the output kind art-net of crates/engine-core/src/model/kinds.rs has no plant proof/plants/art-net.patch"]],
  ["a patch of no kind", ["ddp"], ["ddp.patch", "idn.patch"], ["proof/plants/idn.patch is the plant of no output kind of crates/engine-core/src/model/kinds.rs"]],
  ["a file that is no patch", ["ddp"], ["ddp.patch", "ddp"], ["proof/plants/ddp is the plant of no output kind of crates/engine-core/src/model/kinds.rs"]],
];
for (const [name, found, files, lines] of plantCases) {
  test(`plantProblems: ${name}`, () => assert.deepEqual(plantProblems(found, files), lines));
}

const T = { file: "a.rs", level: "engine", name: "one", hash: "h" };
const SEEN = { file: "a.rs", name: "one", hash: "h" };
// A second test that each plant turns red: the case is then about the first test only.
const OTHER_TEST = { file: "e2e/b.spec.ts", level: "app", name: "two", hash: "g" };
const OTHER_SEEN = { file: "e2e/b.spec.ts", name: "two", hash: "g", plants: ["A", "B"] };
const result = (test, status) => (status === null ? [] : [{ file: test.file, name: test.name, status }]);
const NOT_WHOLE_A = "the run under the plant A is not whole: a.rs: one has no result";

// [case, the status on the clean tree, under plant A, under plant B, the line of the test in the result, problems]
const seenCases = [
  ["red under one plant", "passed", "failed", "passed", [{ ...SEEN, plants: ["A"] }], []],
  ["red under each plant", "passed", "failed", "failed", [{ ...SEEN, plants: ["A", "B"] }], []],
  ["green under each plant: it checks no bytes", "passed", "passed", "passed", [{ ...SEEN, plants: [] }], []],
  ["failed on the clean tree", "failed", "failed", "failed", [], ["the clean run is red: a.rs: one (failed)"]],
  ["timed out on the clean tree", "timedOut", "passed", "passed", [], ["the clean run is red: a.rs: one (timedOut)"]],
  ["interrupted on the clean tree", "interrupted", "passed", "passed", [], ["the clean run is red: a.rs: one (interrupted)"]],
  ["skipped on the clean tree", "skipped", "failed", "failed", [], []],
  ["no result on the clean tree: the suite did not start", null, "failed", "failed", [], ["the clean run is red: a.rs: one (no result)"]],
  ["no result under a plant", "passed", null, "failed", [{ ...SEEN, plants: ["B"] }], [NOT_WHOLE_A]],
  ["interrupted under a plant", "passed", "interrupted", "passed", [], [NOT_WHOLE_A]],
  ["timed out under a plant", "passed", "timedOut", "passed", [{ ...SEEN, plants: ["A"] }], []],
  ["skipped under one plant, red under the other", "passed", "skipped", "failed", [{ ...SEEN, plants: ["B"] }], []],
  ["skipped under one plant, green under the other: it did not run under each plant", "passed", "skipped", "passed", [], []],
];
for (const [name, clean, underA, underB, seen, problems] of seenCases) {
  test(`seenRed: ${name}`, () => {
    const planted = [
      { plant: "A", results: [...result(T, underA), ...result(OTHER_TEST, "failed")] },
      { plant: "B", results: [...result(T, underB), ...result(OTHER_TEST, "failed")] },
    ];
    assert.deepEqual(seenRed([T, OTHER_TEST], [...result(T, clean), ...result(OTHER_TEST, "passed")], planted), { tests: [...seen, OTHER_SEEN], problems });
  });
}

test("seenRed: a result of a test that the list does not hold, and a catalog test, are not in the result", () => {
  const catalog = { file: "ui/src/catalog/x.spec.ts", level: "catalog", name: "a fader" };
  const all = (status) => [...result(T, status), ...result(catalog, status), { file: "z.rs", name: "not in the list", status }];
  assert.deepEqual(seenRed([T, catalog], all("passed"), [{ plant: "A", results: all("failed") }]), { tests: [{ ...SEEN, plants: ["A"] }], problems: [] });
});

test("seenRed: a plant that turned no test red is a problem", () => {
  const planted = [
    { plant: "A", results: result(T, "failed") },
    { plant: "B", results: result(T, "passed") },
  ];
  assert.deepEqual(seenRed([T], result(T, "passed"), planted), { tests: [{ ...SEEN, plants: ["A"] }], problems: ["the plant B turned no test red"] });
});

// [case, the status on the clean tree, problems]
const cleanCases = [
  ["a clean run that passed", "passed", []],
  ["a clean run with a red test", "failed", ["the clean run is red: a.rs: one (failed)"]],
  ["a clean run with no result for a test", null, ["the clean run is red: a.rs: one (no result)"]],
];
for (const [name, clean, problems] of cleanCases) {
  test(`seenRed, with no plant yet: ${name}`, () => assert.deepEqual(seenRed([T], result(T, clean), []).problems, problems));
}

// [case, the path of the folder from the tree, the names in the folder, the first words of the problem]
const folderCases = [
  ["a new folder beside the tree", "../out", [], null],
  ["a folder far outside the tree", "../../../tmp/out", [], null],
  ["the folder above the tree", "..", [], null],
  ["a folder in the tree", "out", [], "the folder is in the tree"],
  ["the tree", "", [], "the folder is in the tree"],
  ["a folder in the tree with dots at the start of its name", "..out", [], "the folder is in the tree"],
  ["a folder with the files of an older run", "../out", ["seen-red.json"], "the folder is not empty"],
];
for (const [name, fromTree, held, words] of folderCases) {
  test(`folderProblems: ${name}`, () => {
    const found = folderProblems(fromTree, held);
    assert.equal(found.length, words === null ? 0 : 1);
    if (words !== null) assert.ok(found[0].startsWith(words));
  });
}

test("report: the red tests of each plant, then the two counts", () => {
  const tests = [
    { file: "a.rs", name: "one", hash: "h", plants: ["ddp"] },
    { file: "b.rs", name: "two", hash: "g", plants: ["ddp", "dmx-usb-pro"] },
    { file: "c.rs", name: "three", hash: "f", plants: [] },
  ];
  assert.deepEqual(report(["ddp", "dmx-usb-pro"], tests), ["ddp: 2 tests red", "  a.rs: one", "  b.rs: two", "dmx-usb-pro: 1 test red", "  b.rs: two", "2 tests proven, 1 test with no byte check."]);
});
