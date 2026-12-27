# Design checks for a Rust project

They answer one question: is each decision taken in one place, and does it stay so while the project grows? A decision is a question about the state of the program, such as "does the heater heat?" or "is this permitted?". Two places that answer it can give different answers.

`check.mjs` finds each place that takes a decision of another module, and names the owner. It fails only for a new place, so a project can start with no repair.

You need git, node 22 and ast-grep 0.42 (in `node_modules` or in PATH). `hook.sh` also needs jq, `look.py` needs python3, and `facts.mjs` and `look.py uses --exact` need rust-analyzer.

## Start

1. Ask the owner of the project first, and say the cost: some minutes for the checks. The facts also need minutes of a busy processor and some GB of memory, and a trial of a new state needs a build.
2. If the project needs a new Rust or new lints, do this first. Then commit, and make other checkouts after that. If a rule of the project forbids more checkouts, work in the one that you have.
3. In the top folder of the checkout: `node PATH/design/start.mjs`. PATH is the project that has the tool. It copies the tool into `design/` and lists the enums that are asked in 3 places or more. It writes a row for each one into `design/catalog.mjs`, and the places of today into `design/baseline.json`.
4. Look for more decisions. Take a question that the program answers often, and find its places with `python3 design/look.py uses NAME`. Good places to search: a limit that stands as a number in 2 places or in 2 languages, an enum that a page repeats as texts, and `==` with a state.
5. Make each row true, with `node design/check.mjs design/catalog.mjs --list ID`:
   - `question`: in the words of the domain, for example "Does the heater heat?".
   - `owner`: the file and the name that must answer it. It is often the enum, and sometimes the module that holds it. If you change the owner, delete the `ID` of the row from `design/baseline.json`: the check then also reads the old owner.
   - `instead`: the method to ask. If there is none yet, say its name and where to add it.
   - Delete the row if the enum is no decision, for example a kind of token, the name of a message, a key or a colour.
   - If a hit is wrong, add the place to `allowed`, with its reason in a comment. If a row gives wrong hits often, make its shape narrower: write `any` in place of `enum`.
6. Run `node design/check.mjs design/catalog.mjs --update`, then the same without `--update`. It must end with 0. Commit `design/`.

## The settings: `design/catalog.mjs`

| Key | | What | Example |
| --- | --- | --- | --- |
| `roots` | required | Folders to search | `["src"]` |
| `product` | for `--numbers` | Path patterns of git for the files that count | `["src/*.rs", ":!*/tests/*"]` |
| `ignore` | optional | Files that are never a second place | `["**/tests/**"]` |
| `decisions` | required | One row for each decision | |
| `id`, `question`, `instead` | required | See above | `"heats"` |
| `owner` | required | `file#name`. For more than one owner: an object with a name for each | `"src/heater.rs#heats"`, `{ water: "src/a.rs#Tank", air: "src/b.rs#Fan" }` |
| `allowed` | optional | Places that may answer too: `file#name`, with a name in the line | `["src/log.rs#Stage::Hot"]` |
| `shapes` | optional | What shows a second place. A row with none has a type as its gate | see below |
| `language` | in a shape | `rust`, `ts` (also finds tsx) or `tsx` | `"rust"` |
| `enum` | in a shape for `rust` | The name of an enum. The shape finds `matches!`, `==`, `!=`, `if let` and `let else` with its variants | `"Stage"` |
| `any` | in a shape, in place of `enum` | A list of patterns or rules of ast-grep | `["$X.stage == $Y"]` |
| `files` | optional, in a shape | Search only here. If it names the file of the owner, the owner counts too | `["src/ui/**"]` |
| `facts.out` | for the facts | Folder of the tables, which git ignores | `"target/design-facts"` |
| `facts.rust`, `facts.state` | for the facts | Folders with Rust, and the enum that the proof counts a second time from the text | `["src"]`, `"Stage"` |
| `facts.decides`, `facts.asks` | optional | The start of the path of the module that decides, and a list of those that ask it | `"src/heater.rs"`, `["src/door.rs"]` |
| `facts.since` | optional | Read the commits after this day | `"2026-01-31"` |
| `facts.onlyTests`, `facts.devices` | optional | Paths with only tests, and paths that only drive devices | `/^tools\//` |
| `facts.slices` | optional | Parts of the domain, each with its words. The last one takes the rest | `{ heat: /heat\|stage/gi, door: /door/gi }` |
| `facts.window` | optional | Turns on the part for a page in TypeScript. It needs TypeScript 7 in `node_modules` | see below |

The owner is the named item with each `impl` of a type, and not its file. It and the test code in a file of the product (`#[test]`, `#[cfg(test)]`) are never a second place. A file with only test code must be in `ignore`: the start writes the usual folders and `tests.rs`. The check fails if an owner or an allowed place is gone from its file.

The page in TypeScript, with the types of the Rust side in one file and one object that sends and reads:

```js
window: {
  folder: "web", source: "web/src/", // the folder of tsconfig.json, and the start of the path of its files
  contract: { file: "web/src/api.ts", requests: ["Command"], reply: "Reply", whole: "Picture" }, // optional: also (more files), changed (the field with only the changes)
  port: { file: "web/src/port.ts", type: "Port", whole: "picture", reads: ["picture"], carries: ["command"] },
} // optional: sends (names of request types), noRule (fields that hold no rule), each a regular expression
```

## Each day

- Put `node design/check.mjs design/catalog.mjs` into the test command of the project.
- For agents of Claude Code, add this to `hooks` in `.claude/settings.json`. After each edit the agent reads which owner to ask:
  `"PostToolUse": [{ "matcher": "Edit|Write|MultiEdit", "hooks": [{ "type": "command", "command": "sh \"$CLAUDE_PROJECT_DIR/design/hook.sh\"" }] }]`
- `--table` prints the owners, `--list [ID]` the places, and `--numbers COMMIT` the counts since a commit as JSON.
- `--update` after a place moved or went, or after a change of a shape. It refuses a new place in an old row. If you change the text of an old place, it counts as new: ask the owner there. If a wider shape finds more old places, delete the `ID` of the row from `baseline.json` first, and read the new list.
- Tell each agent: "Ask `look.py` first (`outline FILE`, `show NAME`, `uses NAME`). Read a range of lines only for what it does not show. Ask `log FILE` for the faults of a log." The hook `look.py hook` puts folds into each long read of code (`PostToolUse` for `Bash|Read` in `.claude/settings.json`). Agents do not find the tool by themselves.
- For a new version of the tool, copy `README.md`, `check.mjs`, `facts.mjs`, `hook.sh` and `look.py` together from PATH. Your catalog and your baseline stay.

## Planted faults

They show that each shape works. Write each fault as a builder in a hurry would. `design/planted.test.mjs`, for `node --test design/planted.test.mjs`:

```js
import assert from "node:assert/strict";
import { test } from "node:test";
import settings from "./catalog.mjs";
import { misses } from "./check.mjs";
test("the check finds each planted fault", () => assert.deepEqual(misses(settings, [["heats", "src/a.rs", "fn hot(s: Stage) -> bool { s == Stage::Hot }"]], [["src/b.rs", "fn hot(s: Stage) -> bool { s.heats() }"]]), []));
```

The first list has faults as `[id, file, text]`, and the second has right code as `[file, text]`. The files are not in the project.

## Repair a decision

Give the state one method for each question, with a full `match`, and ask it in all other places. Then close the state: private variants, no `==` and no public constant, so that a second place does not compile. The first rows do not see a `match` with `_`: set `wildcard_enum_match_arm = "deny"` in the lints of clippy. The lint does not see a `_` arm when the state is inside a tuple or an `Option`.

Try a new state on a scratch branch: add a variant. `cargo check` names the places that the compiler sees. `--list ID` names those that change with no sign.

## Facts for a study

`node design/facts.mjs .` writes tables: who asks each state (`states.tsv`), rules that look the same (`twins.tsv`), files that change together (`change.tsv`), and what the page reads and sends (`fields.tsv`, `sends.tsv`). For the index, rust-analyzer starts `cargo check`: it runs each `build.rs` and each macro of the project and of its packages. If a study starts programs, say first what they must not touch. If the program controls a real device, write it down: "use only 127.0.0.1, do not scan the network, and do not start scripts/send.sh, because it moves the machine".

A green check is no proof. It sees only the shapes of its rows. A review must still search for a rule with new words, an answer made from 2 other answers, and a wrong owner.
