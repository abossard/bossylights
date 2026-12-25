# Bossylights

A lighting desk for a working operator in small clubs, on mobile rigs and at DJ sets. In function it is a clone of QLC+. It is one desktop app on macOS.

Version 1 is complete when the owner busks one full night by hand on the garage rig, with no fault.

## How it works

- The engine is a separate process. It sends the DMX output. The DMX output continues when the UI fails.
- The UI talks to the engine over a WebSocket.
- The desktop app starts the engine and shows the UI in a window.
- Outputs in version 1: ENTTEC DMX USB Pro and DDP.

## Commands

| Task | Command |
|---|---|
| Install | `npm install` |
| Start the desktop app | `npm run dev` |
| Start the engine only | `npm run engine` (API on `127.0.0.1:7744`) |
| Start the engine with a fixture library | `npm run engine -- --fixtures <folder>` |
| Start the UI in a browser | `npm run engine` and `npm run ui`, then open http://127.0.0.1:5174 |
| Build | `npm run build` |
| Make the app `Bossylights.app` (`target/release/bundle/macos`) | `npm run app` |
| Run all tests | `npm test` |
| Run the browser tests | `npm run test:e2e` |
| Test the app in its bundle | `npm run test:app` |

## Files

| File | What it gives |
|---|---|
| `PRODUCT.md` | What the desk does in version 1 |
| `DECISIONS.md` and `decisions/` | The decisions of the owner, and the reasons |
| `plan/` | The work items. The folder of an item gives its state. |
| `GLOSSARY.md` | The terms of the UI |
| `AGENTS.md` | The rules for agents |

## Folders

| Folder | What it holds |
|---|---|
| `crates/` | The engine in Rust |
| `shell/` | The desktop app |
| `ui/` | The UI |
| `e2e/` | The browser tests |
| `visualizer/` | The 3D view of the rig. It gets its connection to the engine in VISUALIZER. |
| `fixtures/qlcplus/` | Fixture definitions from the QLC+ library |
| `reference/` | Recordings of the hardware |

## How the harness works

The harness in `harness/` builds the items of `plan/`. The rules for agents are in `AGENTS.md`. `node harness/flow.mjs` makes this diagram from `harness/run.mjs` and `harness/config.json`. The harness tests fail when the diagram is old. Then run `node harness/flow.mjs` again.

- A dotted arrow is a repair: the step goes back, with the reason.
- A test item has the mark "(test item)" in its text. It changes tests and not the product.
- A re-implementation has the mark "(re-implementation)". It takes the path of a normal item, but it changes no test. Where a normal item changes a test, a re-implementation is blocked.

<!-- harness flow: start. node harness/flow.mjs writes this part. -->
```mermaid
flowchart TD
  build(["build-plan"]) --> smoke{"Full test run on a clean tree"}
  smoke -->|"pass"| next(["start-next-item: the next item"])
  subgraph item["The steps of an item"]
    scout["scout (Scout agent)"]
    size_item["size-item (Check agent)"]
    review["review (Check agent)"]
    write_tests["write-tests (Test agent)"]
    change_locked_tests["change-locked-tests (Test agent)"]
    write_code["write-code (Build agent)"]
    check{{"Guard, test run"}}
    check -.->|"repair"| write_code
    check -.->|"repair (mutants)"| change_locked_tests
    check --> review
    scout -->|"test item"| write_tests
    scout --> size_item
    scout --> write_tests
    size_item --> write_tests
    write_tests -->|"test item"| review
    change_locked_tests -->|"test item"| review
    change_locked_tests -.->|"test item, repair"| write_tests
    write_tests --> write_code
    write_tests --> review
    change_locked_tests -->|"mutants"| check
    change_locked_tests --> write_code
    write_code -->|"test wrong"| change_locked_tests
    write_code --> check
    review -.->|"test item, repair (review)"| write_tests
    review -.->|"repair (review)"| write_code
    review -.->|"repair (review)"| change_locked_tests
  end
  repair_gate["repair-gate (Build agent)"]
  size_item -->|"split"| commit
  review -->|"done"| commit
  repair_gate -->|"repaired"| commit
  smoke -.->|"fail"| repair_gate
  next --> scout
  next --> write_code
  next --> write_tests
  commit[["Commit and push to origin/main"]] --> next
  item -.->|"needs owner, or not done after 3 tries"| blocked[/"Blocked: a question in harness/out/QUESTIONS.md, the work in git stash"/]
  blocked -->|"build-plan --panes"| wake(["Wake the orchestrator: harness/out/wake.json, exit code 4"])
  blocked -->|"headless"| next
```
<!-- harness flow: end -->

### History of the harness

- The rules of the harness and their reasons: [DECISIONS.md, Harness](DECISIONS.md#harness).
- The full history: `git log --format="%as %s" -- harness/`.
- The changes of the harness rules only: `git log --format="%as %s" --grep="^Harness:"`. The subject of each of these commits starts with "Harness:".

Licence: GPL-3.0.
