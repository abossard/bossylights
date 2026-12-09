# The cockpit

This is Phase 4 of #673. The cockpit shows, for each FR and DP of the design matrix, the evidence level that it reached and the latest test results. A script makes it from files. Nobody types a number into it.

```mermaid
flowchart LR
  M["matrix.json<br/>fr.json"] --> G["scripts/cockpit.mjs"]
  P["proof.json<br/>the tests of each DP"] --> G
  R["Result files<br/>of the test runs"] --> G
  G --> C["cockpit.md"]
  N["npm run cockpit:run"] --> R
```

## Who reads it

| Reader | Question | Principle |
|---|---|---|
| The owner | How far is each requirement from the real rig? What fails now? | P4: nothing to hold in your head |
| An agent | Which level is next for a DP? Which test is missing? | P4 |

## Decisions

| # | Decision | Why |
|---|---|---|
| 1 | The cockpit is Markdown, `docs/design/axiomatic/cockpit.md`, next to `matrix.md` | `matrix.md` is made the same way. GitHub shows it, and each new version is a diff in git (P4) |
| 2 | The evidence levels are a ladder. A DP reached a level when that level and each level below it pass | #673 proves a slice "at every evidence level". A gap stops the ladder, so a gap is visible (P4) |
| 3 | `docs/design/axiomatic/proof.json` names the tests of each DP at each level. The script counts the results of these tests | The map is a design decision, like a mark of the matrix. The counts come only from result files |
| 4 | A name in `proof.json` that matches no test of a result file is a problem. A DP that the matrix does not have is a problem. A problem stops the script, and it writes no cockpit | D-1: an invalid state cannot exist. A broken link is refused, as `check-matrix.mjs` refuses one |
| 5 | A result file that is not there gives "no run", not a failure | A machine without a mutation run still gets a correct page |
| 6 | Two scripts: `scripts/cockpit.mjs` reads files and writes the page. `scripts/cockpit-run.mjs` runs the tests that make the files | Calculations apart from actions. The page is fast to make again; a run is slow |
| 7 | A level-1 FR reached the lowest level of its level-2 pairs | An FR is only as far as its least proven part |
| 8 | `npm test` does not make the cockpit | The cockpit is a tracked file. A test run must not change tracked files. `npm test` only writes the contract result file that the cockpit reads |
| 9 | The test of the generator runs in `npm run test:tools` | It proves no FR ([testing.md](../testing.md), "Which tests count") |

## Evidence levels

| Level | Proves | Source file | Pass |
|---|---|---|---|
| Spec | the FR and DP are in the matrix, and the matrix has no problem | `docs/design/axiomatic/matrix.json` | `check-matrix.mjs` finds no problem and no coupled block |
| Model | TLC checks the DP's invariants in `model/Slice.tla` | `target/tlc-slice.txt` | no error, and no invariant of the DP is violated |
| Contract | the port tests on the in-browser engine and the Rust engine | `target/contract.xml` | each test of the DP passes |
| Simulation | the harness: runner 1 and runner 2 play the same scripts | `target/cockpit/simulation.log`, `target/contract.xml` | each test of the DP passes |
| Mutants | cargo-mutants on the functions of the DP | `target/cockpit/mutants/mutants.out/outcomes.json` | no missed mutant |
| App | Playwright: a press in the app reaches the bytes | `test-results/results.json` | each test of the DP passes |
| Rig | the real lights | none yet | none yet |

A level with no test in `proof.json` shows "none". A level with a source file that is not there shows "no run". Simulation needs both of its files.

## Commands

| Command | Does |
|---|---|
| `npm run cockpit` | reads the files and writes `cockpit.md` |
| `npm run cockpit:run` | runs `npm test`, the model check, the simulation harness and the mutants of the slice, then writes `cockpit.md` |

The mutation score counts only the mutants of the functions that `proof.json` names.

`cockpit-run.mjs` writes `target/cockpit/runs.json`: the command, the exit code, the start time and the duration of each run. The cockpit shows the `npm test` row from it.

## Open

- The Rig level has no source. `npm run hardware:light` prints its result and writes no file.
- `proof.json` names the slice DPs of Phase 3 only. The other DPs stop at Spec.
