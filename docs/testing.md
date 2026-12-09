# Which test proves what

A test proves its subject's expected behaviour through an interface to the outside. Where an integration test already proves a piece, the unit test goes. Measured, never guessed (#300).

```mermaid
flowchart BT
  U["Unit tables<br/>one calculation,<br/>every case"] --> C["Crate tests<br/>a crate through<br/>its public API"]
  C --> A["API in, DMX out<br/>engine-server tests:<br/>a command, the bytes"]
  A --> E["End to end<br/>Playwright:<br/>a press in the app, the DMX"]
```

| Layer | Proves | Breadth |
|---|---|---|
| Unit table (`#[cfg(test)]`, `ui/src/*.test.mjs`) | one calculation or state machine | only the code that no integration test reaches |
| Crate test (`crates/*/tests`) | the crate's promise through its public API | the cases a caller can tell apart |
| API in, DMX out (`crates/engine-server/tests`) | a command reaches the bytes | one test per feature and per rule |
| End to end (`e2e/`, `ui/src/catalog`) | a press in the app reaches the bytes | one test per feature |

## Which tests count

Owner rule, 2026-12-09. Ask these questions of each test, in this order. Variance and fixtures count more than the number of tests: one table with real fixtures and edge rows replaces many small tests.

| # | Question | Yes | No |
|---|---|---|---|
| 1 | Does it prove a part of a functional requirement, FR1 to FR7 ([matrix.md](design/axiomatic/matrix.md))? | question 2 | not significant: it leaves `npm test`. A test of a non-functional requirement runs apart from the FR tests, never mixed |
| 2 | Does it drive the product through an interface to the outside, as a black box? | integration test: it stays | question 3 |
| 3 | Do the integration tests reach each piece of code that it reaches? | it goes | it stays, until an integration test proves the same part |

A white box test reads internals or takes its expected values from the code under test. Write no new white box tests.

| Interface to the outside | Integration tests |
|---|---|
| the wire API: a command in, the bytes and the picture out | `crates/engine-server/tests` |
| the engine port: wire text in, replies out | `contract/`, `crates/browser-engine/tests` |
| the UI: a gesture in, the DMX out | `e2e/` |
| the output packets on the network and the serial line | `crates/outputs/tests` |
| the show file | `crates/show-file/tests` |
| the fixture files | `crates/fixture-library/tests` |
| the audio input | `crates/audio-in/tests` |
| a process and the engine slot | `crates/engine-slot/tests` |

| Command | Runs |
|---|---|
| `npm test` | the FR tests and the checks of the repository |
| `npm run test:nfr` | the catalog tests of the requirements `r-catalog`, `r-steady`, `r-access` and `r-offline` ([requirements.md](plan/requirements.md)), and the controls sweep over the 1,782 shipped fixture files: no FR |
| `npm run test:tools` | the tests of the tools in `scripts/`, of the checks in `crates/simulation` and the meta tests of runners 1 and 3: no FR |

Each other test is a unit test: `#[cfg(test)]` in `src/`, a crate through its own Rust API, and `ui/src/*.test.mjs`. The coverage of question 3 is measured, never guessed: one profile for each test. The e2e tests have no coverage profile yet, so the UI unit tests stay until they do.

## Measure

| Step | Command | Writes |
|---|---|---|
| per-test reach, Rust | `npm run test-reach -- rust` (needs `rustup component add llvm-tools`) | `target/reach/rust.json` |
| per-test reach, node tests | `npm run test-reach -- node` | `target/reach/node.json` |
| kill matrix of one crate | `npm run test-reach -- kills <crate> [<test package>…]` | `target/reach/kills-<crate>.json` |
| report | `npm run test-reach -- report` | `target/reach/report.md`, `removal.json` |

A piece of code is an LLVM region (each side of a branch is its own region) or a V8 byte range. Reached is not checked: only the kill matrix says a test checks what it reaches.

## Oracles, mutants and agents

How a change is verified before a push. The order follows the evidence in [research/code-verification.md](../research/code-verification.md): an oracle that runs finds the most defects for the effort, mutants grade the tests, and an agent finding counts only as a failing test.

```mermaid
flowchart LR
  O["1 Oracle<br/>a reference model,<br/>generated inputs"] --> M["2 Mutants of the change<br/>npm run mutants:diff"]
  M --> K["3 Kill the survivors<br/>kill-mutants workflow"]
  K --> V["4 Agents on the running app<br/>verify-live workflow"]
  V --> R["5 Human review<br/>design and words"]
```

| Step | Rule | Command or file |
|---|---|---|
| 1 Oracle | Each feature has a reference model: the expected answer as plain data and a calculation, written apart from the engine. A property test sends generated command lists to the in-browser engine and the Rust engine, and compares each with the model. A list that found a bug goes into the shared lists | `contract/slice.mjs` (the model), `contract/slice.test.mjs` (fast-check), `crates/browser-engine/tests/slice.rs` (proptest), `contract/slice-sequences.json` (the shared lists) |
| 2 Mutants of the change | The same check as the pull request: each changed function gets its mutants. A missed mutant blocks the merge unless a test kills it or `.cargo/mutants.toml` records it as equivalent with its reason | `npm run mutants:diff`. Rust: cargo-mutants on copies in `target/mutants-local/`. The pure UI layers (data, calc, controls): StrykerJS on the changed lines, `scripts/mutants-ui.mjs`. It writes `survivors.json`. CI: `.github/workflows/mutants-diff.yml`, `.github/workflows/mutants-ui.yml` |
| 3 Kill the survivors | An agent for each package writes the test that kills each survivor, through an interface to the outside ("Which tests count"), and proves it with `cargo mutants`. A mutant that no input can tell apart is recorded as equivalent, with one sentence why: in `.cargo/mutants.toml` for Rust, as a `// Stryker disable next-line` comment for the UI | `Workflow({ scriptPath: "scripts/workflows/kill-mutants.js" })` |
| 4 Agents on the running app | Each agent reads the code of one area and proves its results on its own release engine, through the API, the DDP wire, the UI (Playwright) and the in-browser engine. A finding counts only with a script that fails and prints the expected and the actual value. A second agent runs the script again and tries to refute it | `Workflow({ scriptPath: "scripts/workflows/verify-live.js", args: { feature, areas, fixed } })`. Needs `cargo build --release -p engine-server` and `npm run ui` |
| 5 Human review | Design, names, and the words of the app. A review comment about behaviour gets a failing test, as in step 4 | the pull request |

A finding from any step gets its failing test first, then the fix (docs/coding.md rule 8).

Known limit: cargo-mutants 27.1.0 does not apply `exclude_re` to a "delete field ... from struct ... expression" mutant. An equivalent one of that kind stays in the report as a miss. Example: `engine-core/src/lib.rs`, `State::apply`, the Start arm: deleting `launches` changes nothing, because a Start only adds a play whose beat is still ahead. It does not block a pull request, because the merge base misses it too.

The test build of the engine waits for the machine's one engine slot (`crates/engine-slot`). The release build does not, so each agent of step 4 runs its own engine.
