// The tools on a small project that is not this one: a heater with a door, and a panel in the browser.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, cpSync, createReadStream, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { compare, messageOf, misses, placesIn, untrue } from "./check.mjs";

const HERE = import.meta.dirname;
const CATALOG = `export default {
  roots: ["src", "web/src"],
  product: ["src/*.rs", "web/src/*.ts"],
  decisions: [{
    id: "heats",
    question: "Does the heater heat?",
    owner: "src/heater.rs#heats",
    instead: "Ask the heater: heats.",
    shapes: [
      { language: "rust", any: [{ kind: "macro_invocation", regex: "(?s)^matches!.*Stage::" }, { kind: "binary_expression", regex: "[!=]= Stage::" }, { kind: "let_condition", regex: "Stage::" }] },
      { language: "ts", any: [{ kind: "binary_expression", regex: '=== "(Warm|Hot)"$' }] },
    ],
  }],
  facts: {
    out: "out/facts",
    rust: ["src"],
    since: "2020-01-01",
    decides: "src/heater.rs",
    asks: ["src/door.rs"],
    state: "Stage",
    window: {
      folder: "web",
      source: "web/src/",
      contract: { file: "web/src/api.ts", requests: ["Command", "Request"], reply: "Reply", whole: "Picture" },
      port: { file: "web/src/port.ts", type: "Port", whole: "picture", reads: ["picture", "ready"], carries: ["command"] },
    },
    slices: { heat: /heat|stage|hot/gi, door: /door|open/gi },
  },
};
`;
const OWNER = `#[derive(Clone, Copy, PartialEq)]
pub enum Stage {
    Cold,
    Warm,
    Hot,
}

impl Stage {
    pub fn heats(self) -> bool {
        match self {
            Stage::Cold => false,
            Stage::Warm | Stage::Hot => true,
        }
    }
}
`;
const SECOND = `use crate::heater::Stage;

pub fn locked(stage: Stage) -> bool {
    matches!(stage, Stage::Warm | Stage::Hot)
}
`;
const FILES = {
  "Cargo.toml": `[package]\nname = "heater"\nversion = "0.1.0"\nedition = "2021"\n`,
  "src/lib.rs": "pub mod door;\npub mod heater;\n",
  "src/heater.rs": OWNER,
  "src/door.rs": SECOND,
  "package.json": `{ "name": "heater" }\n`,
  "web/tsconfig.json": `{ "compilerOptions": { "strict": true, "noEmit": true, "module": "esnext", "moduleResolution": "bundler", "types": [] }, "include": ["src"] }\n`,
  "web/src/api.ts": `export type Command = { Heat: { degrees: number } } | "Cool";\nexport type Request = "Query" | { Send: { command: Command } };\nexport type Picture = { hot: boolean };\nexport type Reply = { Picture: Picture } | "Done";\n`,
  "web/src/port.ts": `import type { Command, Picture } from "./api";\nexport interface Port { picture(): Picture; ready(): boolean; command(command: Command): void }\n`,
  "web/src/panel.ts": `import type { Port } from "./port";\nexport const press = (port: Port) => { if (port.picture().hot) port.command("Cool"); else port.command({ Heat: { degrees: 20 } }); };\n`,
  "design/catalog.mjs": CATALOG,
};

const TOOLS = ["README.md", "check.mjs", "facts.mjs", "hook.sh", "look.py"];

const folders = [];
/** A checkout with these files, in its first commit. */
function checkout(files) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "heater-")));
  folders.push(root);
  for (const [file, text] of Object.entries(files)) write(root, file, text);
  cpSync("rust-toolchain.toml", join(root, "rust-toolchain.toml"));
  writeFileSync(join(root, ".gitignore"), "node_modules\ntarget\nout\nCargo.lock\n");
  const git = (...args) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b", "-c", "core.hooksPath=/dev/null", ...args], { cwd: root, stdio: "ignore" });
  git("init"); git("add", "."); git("commit", "-m", "Heater");
  return root;
}
/** A checkout with the heater and the tools. `files` changes it, and `place` says where each file is. */
function project(files = {}, place = (file) => file) {
  const tools = TOOLS.filter((tool) => tool !== "README.md").map((tool) => [`design/${tool}`, original(tool)]);
  const root = checkout(Object.fromEntries([...tools, ...Object.entries({ ...FILES, ...files }).map(([file, text]) => [place(file), text])]));
  symlinkSync(resolve("node_modules"), join(root, "node_modules"));
  return root;
}
const original = (tool) => readFileSync(join(HERE, tool), "utf8");
function write(root, file, text) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}
/** A table of the facts, one object for each line. */
const rows = (root, table) => {
  const [head, ...lines] = readFileSync(join(root, table), "utf8").trimEnd().split("\n").map((line) => line.split("\t"));
  return lines.map((line) => Object.fromEntries(head.map((name, at) => [name, line[at]])));
};
after(() => { for (const root of folders) rmSync(root, { recursive: true, force: true }); });

/** ast-grep is in PATH, as on a computer that has it for all projects. */
const env = { ...process.env, PATH: `${resolve("node_modules/.bin")}:${process.env.PATH}` };
const run = (root, program, args, input) => { const { status, stdout, stderr } = spawnSync(program, args, { cwd: root, input, env, encoding: "utf8" }); return { status, said: stdout + stderr }; };
const check = (root, ...flags) => run(root, "node", ["design/check.mjs", "design/catalog.mjs", ...flags]);
/** The hook as the settings of Claude Code start it, after an edit of `file` in a session of another checkout. */
const edited = (root, file) => run(tmpdir(), "sh", [join(HERE, "hook.sh")], JSON.stringify({ tool_input: { file_path: join(root, file) } }));

test("the check refuses a new second place, names the owner, and lets the number only fall", () => {
  const root = project();
  assert.equal(check(root, "--update").status, 0);
  assert.equal(check(root).status, 0, "the old place is in the baseline");

  write(root, "src/door.rs", `${SECOND}pub fn warns(stage: Stage) -> bool {\n    matches!(stage, Stage::Hot)\n}\n`);
  const refused = check(root);
  assert.equal(refused.status, 1);
  assert.match(refused.said, /"Does the heater heat\?" is a decision of src\/heater\.rs, heats\. Ask the heater: heats\./);
  assert.match(refused.said, /src\/door\.rs:7: matches!\(stage, Stage::Hot\)/);
  assert.equal(check(root, "--update").status, 1, "the number cannot rise");

  const other = SECOND.replace("Warm | Stage::", "");
  write(root, "src/door.rs", "");
  write(root, "src/fan.rs", other);
  const replaced = check(root);
  assert.equal(replaced.status, 1);
  assert.match(replaced.said, /src\/fan\.rs:4: matches!\(stage, Stage::Hot\)/);
  assert.doesNotMatch(replaced.said, /--update/, "the check offers no command that stores the new place");
  assert.equal(check(root, "--update").status, 1, "a new place cannot replace an old one, also not in another file");
  assert.equal(check(root).status, 1, "the new place is not in the baseline");

  write(root, "src/fan.rs", SECOND);
  assert.equal(check(root, "--update").status, 0, "an old place can move to another file");
  write(root, "src/fan.rs", SECOND + SECOND.replace("locked", "shut") + SECOND.replace("locked", "stuck"));
  assert.match(check(root).said, /src\/fan\.rs:4,9,14: matches!\(stage, Stage::Warm \| Stage::Hot\)/, "each line that has the text, because one of them is the new place");
  assert.equal(check(root, "--update").status, 1, "a copy of an old place is a new one");

  write(root, "src/fan.rs", "");
  const gone = check(root).said;
  assert.match(gone, /gone from src\/fan\.rs/);
  assert.match(gone, /--update/);
  assert.equal(check(root, "--update").status, 0);
  assert.equal(check(root).status, 0);

  const long = `pub fn vents(stage: Stage) -> bool {\n    matches!(\n        stage,\n        Stage::Warm | Stage::Hot\n    )\n}\n`;
  write(root, "design/baseline.json", "{}");
  write(root, "src/fan.rs", long);
  assert.equal(check(root, "--update").status, 0);
  write(root, "src/fan.rs", long.replaceAll("    ", "  "));
  assert.equal(check(root).status, 0, "only the spaces changed");
  write(root, "src/fan.rs", long.replace("Warm | Stage::", ""));
  assert.match(check(root).said, /new second place[^]*src\/fan\.rs:2: matches!\( stage, Stage::Hot \)/, "a place on more lines is known by its full text");

  write(root, "src/heater.rs", OWNER.replace("heats", "warms"));
  assert.match(check(root).said, /the catalog is not true: heats: src\/heater\.rs has no "heats"/);
});

test("the hook says only a new second place, in the checkout of the changed file, and stops no edit when the tool fails", () => {
  const root = project();
  check(root, "--update");
  assert.deepEqual(edited(root, "src/door.rs"), { status: 0, said: "" });

  write(root, "src/door.rs", SECOND.replace("Warm | Stage::", ""));
  const { status, said } = edited(root, "src/door.rs");
  assert.equal(status, 2, "Claude Code gives the text to the agent");
  assert.match(said, /is a decision of src\/heater\.rs, heats/);
  assert.deepEqual(edited(root, "web/src/panel.ts"), { status: 0, said: "" }, "the new place is in a file that this edit did not change");
  symlinkSync(root, join(root, "link"));
  assert.equal(edited(root, "link/src/door.rs").status, 2, "the path of the edit goes through a link");

  rmSync(join(root, "node_modules"));
  write(root, "node_modules/.bin/ast-grep", "#!/bin/sh\nexit 3\n");
  chmodSync(join(root, "node_modules/.bin/ast-grep"), 0o755);
  assert.equal(edited(root, "src/door.rs").status, 0, "the ast-grep of the project comes before the one in PATH, and it fails");
  write(root, "design/catalog.mjs", "export default {");
  assert.equal(edited(root, "src/door.rs").status, 0, "the catalog has an error");
  rmSync(join(root, "design"), { recursive: true });
  assert.deepEqual(edited(root, "src/door.rs"), { status: 0, said: "" });
  assert.equal(run(tmpdir(), "sh", [join(HERE, "hook.sh")], "no JSON").status, 0);
});

/** One fault for each kind of shape, as [file, text]. */
const FAULTS = {
  "matches!": ["src/more.rs", `use crate::heater::Stage;\npub fn more(stage: Stage) -> bool { matches!(stage, Stage::Warm | Stage::Hot) }`],
  "==": ["src/more.rs", `use crate::heater::Stage;\npub fn more(stage: Stage) -> bool { stage == Stage::Hot }`],
  "if let": ["src/more.rs", `use crate::heater::Stage;\npub fn more(stage: Stage) -> bool { if let Stage::Hot = stage { true } else { false } }`],
  "===": ["web/src/more.ts", `const hot = (stage: string) => stage === "Hot";`],
};
const TESTED = `use crate::heater::Stage;

pub fn pumps(stage: Stage) -> bool {
    stage.heats()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hot_stage_pumps() {
        let hot = matches!(Stage::Hot, Stage::Warm | Stage::Hot);
        assert_eq!(pumps(Stage::Hot), hot);
    }
}

use std::prelude::v1 as tokio;
#[tokio::test]
fn a_warm_stage_pumps() {
    assert!(pumps(Stage::Warm) && Stage::Warm != Stage::Hot);
}
`;

test("planted faults show that each shape finds its fault, and that right code and test code are no place", async () => {
  const root = project();
  const { default: settings } = await import(pathToFileURL(join(root, "design/catalog.mjs")));
  const planted = Object.values(FAULTS).map((fault) => ["heats", ...fault]);
  const right = ["src/pump.rs", TESTED];
  assert.deepEqual(misses(settings, planted, [right]), []);
  assert.ok(messageOf(settings, "heats").includes("src/heater.rs, heats"));

  const missed = misses(settings, [...planted, ["heats", ...right]]);
  assert.equal(missed.length, 1, "a fault that no shape finds");
  assert.match(missed[0], /heats[^]*src\/pump\.rs/);
  const wrong = misses(settings, planted, [["src/door.rs", SECOND]]);
  assert.equal(wrong.length, 1, "a place in code that is right");
  assert.match(wrong[0], /src\/door\.rs/);

  const item = { ...settings, decisions: [{ ...settings.decisions[0], owner: "src/heater.rs#Stage", allowed: ["web/src/lamp.ts#isWarm"] }] };
  const beside = [["heats", "src/heater.rs", "pub fn glows(stage: Stage) -> bool {\n    matches!(stage, Stage::Hot)\n}"], ["heats", "web/src/lamp.ts", `const isWarmer = stage === "Warm";`]];
  const owned = [["src/heater.rs", `${OWNER}impl Stage {\n    pub fn warms(self) -> bool {\n        matches!(self, Stage::Warm)\n    }\n}`], ["web/src/lamp.ts", `const isWarm = stage === "Warm";`]];
  assert.deepEqual(misses(item, beside, owned), [], "only the named item and its impl are free, and not the rest of the file or a longer name");

  write(root, "as-on-linux", `#!/bin/sh\nfor each; do [ \${#each} -lt 131072 ] || exit 7; done\nexec "${resolve("node_modules/.bin/ast-grep")}" "$@"\n`);
  chmodSync(join(root, "as-on-linux"), 0o755);
  const many = Array.from({ length: 200 }, (_, at) => ({ ...settings.decisions[0], id: `heats${at}` }));
  assert.equal(placesIn({ ...settings, decisions: many }, root, join(root, "as-on-linux")).length, many.length, "Linux takes at most 128 kB for one argument, and a large catalog has more");
});

const enumOf = (name) => `#[derive(PartialEq)]\npub enum ${name} {\n    Off,\n    On,\n}\n`;
/** One function for each name, and each one asks for a state of the enum. */
const asking = (name, ...functions) => functions.map((each) => `pub fn ${each}(it: ${name}) -> bool {\n    it == ${name}::On\n}\n`).join("");

test("a project with only Rust starts with one command", async () => {
  const root = checkout({
    "Cargo.toml": FILES["Cargo.toml"],
    "src/lib.rs": "pub mod door;\npub mod drive;\npub mod fan;\npub mod heater;\npub mod lamp;\npub mod mixer;\npub mod oven;\npub mod pump;\npub mod wheel;\n",
    "src/heater.rs": OWNER,
    "src/door.rs": `${SECOND}\n#[cfg(test)]\nmod tests;\n`,
    "src/door/tests.rs": `use crate::heater::Stage;\n\nfn hot(stage: Stage) -> bool {\n    stage == Stage::Hot\n}\n#[test]\nfn a_cold_stage_is_not_hot() {\n    assert!(!hot(Stage::Cold));\n}\n`,
    "src/fan.rs": `use crate::heater::Stage;\n\npub fn blows(stage: Stage) -> bool {\n    if let Stage::Hot = stage { true } else { false }\n}\n`,
    "src/lamp.rs": `use crate::heater::Stage;\n\npub fn shines(stage: Stage) -> bool {\n    stage == Stage::Hot\n}\n`,
    "src/mixer.rs": enumOf("Mode"),
    "src/oven.rs": enumOf("Light"),
    "src/pump.rs": TESTED,
    "src/wheel.rs": enumOf("Mode"),
    "src/drive.rs": `use crate::{oven::Light, wheel::Mode};\n${asking("Mode", "runs", "turns", "hums", "blinks")}${asking("Light", "shows", "glows")}`,
  });
  const start = () => run(root, "node", [join(HERE, "start.mjs")]);
  for (const tool of TOOLS) {
    write(root, `design/${tool}`, "a file of the project\n");
    const { status, said } = start();
    assert.equal(status, 1, tool);
    assert.match(said, new RegExp(`design/${tool}`));
    assert.deepEqual(readdirSync(join(root, "design")), [tool], "the start writes nothing");
    assert.equal(readFileSync(join(root, "design", tool), "utf8"), "a file of the project\n");
    rmSync(join(root, "design", tool));
  }

  const first = start();
  assert.equal(first.status, 0, first.said);
  assert.match(first.said, /^Mode src\/mixer\.rs, src\/wheel\.rs: 4 places in 1 files\nStage src\/heater\.rs: 3 places in 3 files\n1 enums /m, "the enum with the most places comes first, and Light has only 2");
  for (const tool of TOOLS) assert.equal(readFileSync(join(root, "design", tool), "utf8"), original(tool), tool);
  const { default: { decisions } } = await import(pathToFileURL(join(root, "design/catalog.mjs")));
  assert.deepEqual(decisions.map(({ id, owner, shapes }) => ({ id, owner, shapes })), [
    { id: "Mode", owner: { "src/mixer": "src/mixer.rs#Mode", "src/wheel": "src/wheel.rs#Mode" }, shapes: [{ language: "rust", enum: "Mode" }] },
    { id: "Stage", owner: "src/heater.rs#Stage", shapes: [{ language: "rust", enum: "Stage" }] },
  ], "the tool has the shapes of a question about an enum, and the project has only its name");

  const { status, said } = check(root);
  assert.equal(status, 0, said);
  assert.match(said, /2 decisions, 7 second places/);
  for (const kind of ["matches!", "==", "if let"]) {
    write(root, ...FAULTS[kind]);
    const refused = check(root);
    assert.equal(refused.status, 1, kind);
    assert.match(refused.said, /is a decision of src\/heater\.rs, Stage[^]*src\/more\.rs:2/, kind);
  }
  rmSync(join(root, "src/more.rs"));

  const facts = run(root, "node", ["design/facts.mjs", "."]);
  assert.equal(facts.status, 0, facts.said);
  const states = rows(root, "target/design-facts/states.tsv");
  assert.ok(states.some(({ asks_at }) => asks_at === "src/door.rs:4"));
  assert.deepEqual(states.filter(({ place, variant }) => place.startsWith("src/pump.rs") && variant === "Warm").map(({ place, in_test }) => `${place} ${in_test}`), ["src/pump.rs:13 yes", "src/pump.rs:21 yes", "src/pump.rs:21 yes"], "the facts and the check have one answer to what test code is");
  assert.deepEqual(rows(root, "target/design-facts/fields.tsv"), [], "without a window there are no fields");

  const own = `${readFileSync(join(root, "design/catalog.mjs"), "utf8")}// changed by the project\n`;
  write(root, "design/catalog.mjs", own);
  assert.equal(start().status, 1);
  assert.equal(readFileSync(join(root, "design/catalog.mjs"), "utf8"), own, "a second start changes nothing");
});

test("the facts name each place that asks for a state, and what the window decides with", () => {
  const root = project();
  const { status, said } = run(root, "node", ["design/facts.mjs", root]);
  assert.equal(status, 0, said);
  const asks = rows(root, "out/facts/states.tsv").filter(({ type, way }) => type === "Stage" && way !== "construct").map(({ variant, asks_at, way, compiler_names, not_named }) => [variant, asks_at, way, compiler_names, not_named]).sort((a, b) => `${a[1]} ${a[0]}`.localeCompare(`${b[1]} ${b[0]}`, "en", { numeric: true }));
  assert.deepEqual(asks, [
    ["Hot", "src/door.rs:4", "matches!", "no", "Cold"],
    ["Warm", "src/door.rs:4", "matches!", "no", "Cold"],
    ["Cold", "src/heater.rs:10", "full match", "yes", ""],
    ["Hot", "src/heater.rs:10", "full match", "yes", ""],
    ["Warm", "src/heater.rs:10", "full match", "yes", ""],
  ]);
  assert.deepEqual(rows(root, "out/facts/fields.tsv").map(({ field, place, way }) => [field, place, way]), [["Picture.hot", "web/src/panel.ts:2", "branched on"]]);
  assert.deepEqual(rows(root, "out/facts/sends.tsv").filter(({ side }) => side === "window").map(({ command, reads }) => [command, reads]).sort(), [["Command::Cool", "Picture.hot"], ["Command::Heat", "Picture.hot"]]);
});

/** A second thing with the name `heats`, and a second one with the name `press`. */
const TWINS = {
  "src/lib.rs": "pub mod cook;\npub mod door;\npub mod heater;\npub mod oven;\n",
  "src/oven.rs": `pub struct Oven;\n\nimpl Oven {\n    /// An oven is on or off.\n    pub fn heats(&self) -> bool {\n        true // heats\n    }\n}\n`,
  "src/cook.rs": `use crate::{heater::Stage, oven::Oven};\n\npub fn cooks(oven: &Oven) -> bool {\n    oven.heats()\n}\npub fn warms(stage: Stage) -> bool {\n    stage.heats()\n}\n`,
  "web/src/bell.ts": `export class Bell {\n  press() { return "ring"; }\n}\nexport const ring = (bell: Bell) => bell.press();\n`,
  "web/src/main.ts": `import { press } from "./panel";\nexport const start = () => press;\n`,
};
const look = (root, ...args) => run(root, "python3", ["design/look.py", ...args]).said.trimEnd();

test("look.py answers about Rust and TypeScript with the lines and the text", () => {
  const root = project(TWINS);
  for (const [question, answer] of [
    ["outline src/heater.rs", /^2-6 Stage\n8-15 impl Stage\n {2}9-14 heats$/],
    ["outline web/src/panel.ts", /^2-2 press$/],
    ["show locked", /^src\/door\.rs:3-5\npub fn locked[^]*Stage::Hot\)\n\}$/],
    ["show press web/src/panel.ts", /^web\/src\/panel\.ts:2-2\n.*port\.command\("Cool"\)/],
    ["show heats", /^src\/heater\.rs:9-14\n[^]*\n\nsrc\/oven\.rs:4-7\n/],
    ["show Oven::heats", /^src\/oven\.rs:4-7\n {4}\/\/\/ An oven is on or off\.\n[^]*\}$/],
    ["show Door::heats", /^no definition of Door::heats$/],
    ["uses Stage", /^src\/door\.rs {2}-: 1; locked: 3,4$/m],
    ["uses heats", /^2 definitions have this name: src\/heater\.rs:9, src\/oven\.rs:5\.[^]*^src\/cook\.rs {2}cooks: 4; warms: 7$[^]*^src\/oven\.rs {2}-: 5$/m],
    ["uses press web/src/panel.ts", /^2 definitions have this name: web\/src\/bell\.ts:2, web\/src\/panel\.ts:2\.[^]*^web\/src\/main\.ts {2}-: 1; start: 2$/m],
    ["uses --exact heats", /^several definitions, name the file or Type::name: src\/heater\.rs:9, src\/oven\.rs:5$/],
    ["outline src/fan.rs", /^no such file: src\/fan\.rs$/],
  ]) assert.match(look(root, ...question.split(" ")), answer, question);
});

/** A function of 155 lines from line 3 on: a loop has 146 of them. */
const LONG = `use std::io;\n\n/// Bakes.\npub fn bake(\n    oven: &Oven,\n) -> u32 {\n    let mut heat = 0;\n    for step in 0..9 {\n${Array.from({ length: 146 }, (_, n) => `        heat += ${n};\n`).join("")}    }\n    heat\n}\npub fn cool() {}\n`;
const FOLDED = /pub fn bake\(\n {4}oven: &Oven,\n\) -> u32 \{\n {4}let mut heat = 0;\n {4}for step in 0\.\.9 \{\n {8}\.\.\. 146 lines, 9-154\n {4}\}\n {4}heat\n\}/;

test("look.py folds a long text to the lines at its edge, also in the answer of another command, and a short text stays", () => {
  const root = project({ "src/bake.rs": LONG }), all = LONG.split("\n");
  assert.match(look(root, "show", "bake"), FOLDED);
  assert.match(look(root, "read", "src/bake.rs"), /^use std::io;[^]*\.\.\. 146 lines, 9-154[^]*pub fn cool\(\) \{\}$/);
  assert.equal(look(root, "read", "src/bake.rs", "9-60"), all.slice(8, 60).join("\n").trimEnd());
  /** What the agent sees of `answer` after the tool `tool_name`: the new text, or none when the answer stays. */
  const seen = (tool_name, tool_input, tool_response) => {
    const { status, said } = run(tmpdir(), "python3", [join(root, "design/look.py"), "hook"], JSON.stringify({ cwd: root, tool_name, tool_input, tool_response }));
    assert.equal(status, 0, said);
    return said && JSON.parse(said).hookSpecificOutput.updatedToolOutput;
  };
  const bash = (command, stdout) => seen("Bash", { command }, { stdout, stderr: "", interrupted: false });
  const answer = bash("git status --short; sed -n '1,158p' src/bake.rs; echo end", ` M a\n${LONG}end`);
  assert.match(answer.stdout, FOLDED);
  assert.match(answer.stdout, /^ M a\nuse std::io;[^]*\nend$/);
  assert.equal(answer.interrupted, false);
  assert.match(bash(`cd ${root}/src && cat bake.rs`, LONG).stdout, FOLDED);
  assert.equal(bash("sed -n '9,60p' src/bake.rs", all.slice(8, 60).join("\n")), "");
  assert.equal(bash("sed -n '1,158p' src/bake.rs | grep heat", "heat"), "");
  const file = { filePath: join(root, "src/bake.rs"), content: LONG, numLines: 159, startLine: 1, totalLines: 159 };
  const read = seen("Read", { file_path: file.filePath }, { type: "text", file });
  assert.match(read.file.content, FOLDED);
  assert.equal(read.file.filePath, file.filePath);
});

test("look.py log gives the failed tests with their reason and the result lines", () => {
  const root = project({ "run.log": `   Compiling a\ntest one ... ok\ntest two ... FAILED\n\n---- two stdout ----\nthread 'two' panicked at src/a.rs:3:5:\nassertion failed\n  left: 1\n right: 2\nnote: run with RUST_BACKTRACE=1\n\ntest result: FAILED. 1 passed; 1 failed\n${"noise\n".repeat(99)}  1) [page] › e2e/a.spec.ts:7:1 › the light\n\n    Error: the light is wrong\n\n    Expected: 255\n    Received: 0\n\n  1 failed\n  4 passed (2.0m)\nℹ tests 5\nℹ pass 5\nℹ fail 0\n` });
  assert.equal(look(root, "log", "run.log"), `thread 'two' panicked at src/a.rs:3:5:\nassertion failed\n  left: 1\n right: 2\ntest result: FAILED. 1 passed; 1 failed\n  1) [page] › e2e/a.spec.ts:7:1 › the light\n    Error: the light is wrong\n    Expected: 255\n    Received: 0\n  1 failed\n  4 passed (2.0m)\nℹ pass 5\nℹ fail 0`);
});

/** The compiler of the window in a project with no package and no crate in its top folder. `first` runs before it. */
const BELOW = (file) => file.replace(/^(src\/|Cargo)/, "heater/$1").replace(/^package/, "web/package");
const compiler = (root, first) => { write(root, "web/node_modules/.bin/tsc", `#!/bin/sh\n${first}\nexec "${resolve("node_modules/.bin/tsc")}" "$@"\n`); execFileSync("chmod", ["+x", join(root, "web/node_modules/.bin/tsc")]); };

test("look.py --exact tells two things with one name apart, below the top folder, and a caller that ends early stops no other", () => {
  const root = project(TWINS, BELOW);
  compiler(root, "echo start >> starts");
  try {
    assert.equal(look(root, "uses", "--exact", "Stage::heats"), "heats, 1 lines in 1 files\nheater/src/cook.rs  warms: 7");
    const press = "press, 1 lines in 1 files\nweb/src/main.ts  start: 2";
    assert.equal(look(root, "uses", "--exact", "press", "web/src/panel.ts"), press);
    const early = `import look, socket; c = socket.socket(socket.AF_UNIX); c.connect(look.sock("ts")); c.sendall(b'["press", "web/src/panel.ts", 2]\\n'); c.close()`;
    for (const code of [early, early.replace(/c\.sendall.*?; /, "")]) assert.equal(run(join(root, "design"), "python3", ["-c", code]).said, "");
    assert.equal(look(root, "uses", "--exact", "press", "web/src/panel.ts"), press);
    assert.equal(readFileSync(join(root, "starts"), "utf8"), "start\n", "one server gave all the answers");
  } finally {
    look(root, "stop");
  }
});

test("look.py says why a server does not start, and stop ends a server in the middle of its start", async () => {
  const root = project(TWINS, BELOW);
  const question = ["design/look.py", "uses", "--exact", "press", "web/src/panel.ts"];
  const asked = () => new Promise((done) => execFile("python3", question, { cwd: root }, (_, stdout) => done(stdout.trimEnd())));
  compiler(root, `echo start >> starts\necho "error: no language server in this version" >&2\nexit 1`);
  for (const said of await Promise.all([asked(), asked()])) assert.match(said, /^error: no language server in this version\nthe server of ts did not start: /);

  execFileSync("mkfifo", ["open", "never"], { cwd: root });
  compiler(root, `exec 3> open\necho start >&3\ncat never`);
  const waiting = asked();
  const server = createReadStream(join(root, "open"));
  const closed = once(server, "close"); // no process of the server has the pipe
  await once(server, "data"); // the server is in the middle of its start
  look(root, "stop");
  assert.equal(await waiting, "the language server ended, ask again");
  await closed;
});

test("the catalog is not true when an owner or the file of a shape is gone", () => {
  const decisions = [{ id: "heats", owner: "src/heater.rs#heats" }];
  assert.deepEqual(untrue({ decisions }, () => "fn other() {}"), ['heats: src/heater.rs has no "heats"']);
  assert.deepEqual(untrue({ decisions }, () => undefined), ["heats: src/heater.rs is not there"]);
  const shapes = [{ files: ["src/door.rs", "src/*.rs"] }];
  assert.deepEqual(untrue({ decisions: decisions.map((each) => ({ ...each, shapes })) }, (file) => (file === "src/heater.rs" ? "fn heats() {}" : undefined)), ["heats: src/door.rs is not there"], "a shape that reads one file");
});

test("a new second place is found when an old one goes from the same file", () => {
  const before = { heats: { "a.rs": ["one", "one", "two"] } };
  assert.deepEqual(compare({ heats: { "a.rs": ["one", "one", "three"] } }, before), { added: [{ id: "heats", file: "a.rs", text: "three" }], gone: [{ id: "heats", file: "a.rs", text: "two" }] });
});
