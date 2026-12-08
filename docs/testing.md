# Which test proves what

A test proves its subject's expected behaviour. Where a higher test already proves a piece, the lower test can be narrower. Measured, never guessed (#300).

```mermaid
flowchart BT
  U["Unit tables<br/>one calculation,<br/>every case"] --> C["Crate tests<br/>a crate through<br/>its public API"]
  C --> A["API in, DMX out<br/>engine-server tests:<br/>a command, the bytes"]
  A --> E["End to end<br/>Playwright:<br/>a press in the app, the DMX"]
```

| Layer | Proves | Breadth |
|---|---|---|
| Unit table (`#[cfg(test)]`, `ui/src/*.test.mjs`) | one calculation or state machine: every row, every edge | full: every case of the table |
| Crate test (`crates/*/tests`) | the crate's promise through its public API | the cases a caller can tell apart |
| API in, DMX out (`crates/engine-server/tests`) | a command reaches the bytes | one test per feature and per rule |
| End to end (`e2e/`, `ui/src/catalog`) | a press in the app reaches the bytes | one test per feature |

## When a test may go or be narrower

| Condition | Measured by |
|---|---|
| every piece of code it reaches is reached by a test that stays | per-test coverage: one LLVM or V8 profile per test |
| every mutant it kills is killed by a test that stays | kill matrix: `cargo mutants` with every test run per mutant |
| it is in none of the rows below | `KEEP` in `scripts/test-reach.mjs` |
| the tests that cover it are not being rewritten (#250 L3: `engine-core`, `engine`, `rig`) | `REWRITTEN` in `scripts/test-reach.mjs` |
| the bug its name describes, planted by hand, is still caught by the tests that stay | by hand, per candidate: `cargo-mutants` never removes a call such as `.trim()`, so an input edge can look covered when it is not |

Both measured, or the test stays. Its kills are not fully known, so it stays, when:

| Unknown | Why |
|---|---|
| no kill matrix ran its package for every crate it reaches | a mutant there was never tried against it |
| a mutant it reaches timed out, or was caught with no failing test in the log | the log cannot name every killer |
| a failing name matches tests in two packages | the log cannot tell which one failed |

## Never dropped

| Test | Why |
|---|---|
| the end-to-end test that checks the DMX of a feature | `docs/coding.md` rule 8: every feature has one |
| a state machine walk, row by row | docs/coding.md rule 3 |
| real-time: no allocation, timing bounds | docs/coding.md rule 7 |
| expected answers from outside the code that no other test repeats | charts, QLC+, hand-worked tables, saved real output |
| any test that alone kills a mutant | the guard of #300 |
| a test that reaches no measured code | a spawned process or a fact the compiler checks: coverage cannot see it |

A test whose verdict depends on machine load is not kept: it is rewritten to check what is set or sent, or dropped (`docs/coding.md` rule 8).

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
| 3 Kill the survivors | An agent for each package writes the test that kills each survivor, at the highest exact layer, and proves it with `cargo mutants`. A mutant that no input can tell apart is recorded as equivalent, with one sentence why: in `.cargo/mutants.toml` for Rust, as a `// Stryker disable next-line` comment for the UI | `Workflow({ scriptPath: "scripts/workflows/kill-mutants.js" })` |
| 4 Agents on the running app | Each agent reads the code of one area and proves its results on its own release engine, through the API, the DDP wire, the UI (Playwright) and the in-browser engine. A finding counts only with a script that fails and prints the expected and the actual value. A second agent runs the script again and tries to refute it | `Workflow({ scriptPath: "scripts/workflows/verify-live.js", args: { feature, areas, fixed } })`. Needs `cargo build --release -p engine-server` and `npm run ui` |
| 5 Human review | Design, names, and the words of the app. A review comment about behaviour gets a failing test, as in step 4 | the pull request |

A finding from any step gets its failing test first, then the fix (docs/coding.md rule 8).

Known limit: cargo-mutants 27.1.0 does not apply `exclude_re` to a "delete field ... from struct ... expression" mutant. An equivalent one of that kind stays in the report as a miss. Example: `engine-core/src/lib.rs`, `State::apply`, the Start arm: deleting `launches` changes nothing, because a Start only adds a play whose beat is still ahead. It does not block a pull request, because the merge base misses it too.

The test build of the engine waits for the machine's one engine slot (`crates/engine-slot`). The release build does not, so each agent of step 4 runs its own engine.
