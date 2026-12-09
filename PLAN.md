# Plan

The plan, the work items and the state of the project. This file replaces GitHub issues. Change a line here when its state changes.

State on 2026-12-09: the interview is complete and the decisions are in `DECISIONS.md`. No cut is done yet. The tree is at commit `8ab9d7a8`. Not committed yet: the new files `DECISIONS.md`, `PLAN.md`, `AGENTS.md` and `CLAUDE.md`, and the new text of `PRODUCT.md` and `GLOSSARY.md`.

## 1. Cuts

Do the cuts first, in this order. After each cut, `cargo build --workspace` and the browser tests in `e2e/` must pass. Set the tag `before-cut` on `main` before the first cut.

Approved by the owner:

- [x] C1 Remove `theorylab/`, `mockups/` and `research/ux-catalog`. (Q46)
- [x] C2 Remove `research/386-apc-midi`. First move the MIDI recordings and the notes on the APC mini mk2 to `reference/apc-mini-mk2/`. (Q46)
- [x] C3 Remove `crates/browser-engine`, `crates/simulation`, `contract/` and `model/`. (Q47)
- [x] C4 Move `ui/src/controls/machines.ts` and `situations.ts` into `ui/src/kit`. Then remove `ui/src/controls` and `ui/src/catalog`. (Q47)
- [x] C5 Remove `crates/audio-in` and `spikes/`. (Q47)
- [x] C6 Remove the mutation tests, the scorecard, the document generators, `lcov.info`, `mutants.out`, `mutants.out.old` and `stryker.config.mjs`. (Q47)
- [x] C7 Remove `docs/`, `DESIGN.md`, `research/planning` and the Markdown files in `research/`. Write a new `README.md` of one page. (Q47)
- [x] C8 Remove `.github/workflows`. (Q57)
- [ ] C9 Remove each Rust test that does not check DMX output or a file through a crate API. Keep the test that reads all fixture definitions. (Q53)
- [ ] C10 Remove the worktrees. Do not use force on a worktree that has changes. The branches stay. (follow-up)
- [ ] C11 Remove the IDN code and the laser code from the product path. (Q42)

- [ ] C12 Remove the Art-Net and sACN code in `crates/outputs`, with its tests. Write each removed path into section 6. (approved 2026-12-09)
- [ ] C13 Move `research/rig-viz` to `visualizer/`. Remove its Node relay, the audience figures and the links to the prototypes. (approved 2026-12-09)
- [ ] C14 Close the 9 open GitHub issues with a note that points to this file. Do not delete an issue. (approved 2026-12-09)

Make one local commit on `main` for each cut. Do not push. The owner pushes, or tells you to push.

Known traps:

- Seven Rust test files read fixture files from `research/rig-viz/fixtures`. The same files are in `fixtures/qlcplus`.
- `scripts/up-run.mjs` starts the server of `research/rig-viz`. That server loads the prototypes from `research/386-apc-midi`.
- `scripts/check-licences.mjs` reads `mockups/package-lock.json`.
- `npm test` is one chain. It stops at `test:contract`, because the toolchain has no WASM target.
- On macOS the test `whole_performance` in `crates/engine-server` gets wrong DMX values. Find the cause before you remove tests.
- `crates/engine-slot` permits one engine on the machine. It goes with H2.

## 2. Harness

- [ ] H1 Each output has a debug mode that gives the DMX values that it sends. (Q50)
- [ ] H2 One command runs the full end-to-end suite in less than 2 minutes. Each test starts its own engine, and the tests run in parallel. (Q54)
- [ ] H3 A pre-push hook runs the suite. (Q57)
- [ ] H4 A test run writes a page with a screenshot of each step, and a file with the DMX values of each step. (Q59)
- [ ] H5 The garage rig is one show file in the repository. All tests use it. (Q58)
- [ ] H6 A long run each night: the garage show for one hour, with a check of the DMX frame timing. (Q59)
- [ ] H7 A procedure for the rig check by hand before a release. (Q55)

## 3. Operator workflows

Each workflow is one end-to-end test: from a press in the real UI to the DMX values at the output. A workflow is done when its test passes. Build them in this order.

- [ ] W1 First DMX output: add an output, patch one dimmer, set it to full in the programmer, read the DMX values. (Q51)
- [ ] W23 Output setup: the desk lists the interfaces that it finds, ENTTEC DMX USB Pro and DDP. Select one, assign universes, read the DMX values. (Q36)
- [ ] W2 Patch the garage rig on the universe grid: add, move, remove. The desk refuses an address conflict. (Q10)
- [ ] W3 Set the options of a fixture: pan and tilt limits, dimmer curve, exclusion from Grand Master and Blackout, home values. (Q11)
- [ ] W4 Make a group as a grid, and a pixel panel. (Q12)
- [ ] W5 Program a scene: select fixtures, set attributes, Record. Play it from a button in Playback. (Q14, Q15, Q16, Q13)
- [ ] W6 Arrange Playback: a grid with pages, button modes Toggle, Flash and Hybrid, Lock. (Q23, Q27, Q32)
- [ ] W7 Grand Master, group masters and Blackout. (Q25, Q26)
- [ ] W8 Fade a scene in seconds. Two looks on one level: HTP for intensity, LTP for the other channels. (Q17, Q24)
- [ ] W9 Solo groups, the Running list and Release all. (Q28, Q29)
- [ ] W10 Chaser: order, and a fade time and a hold time for each step. (Q19)
- [ ] W11 Cue list: Go, Back, fade time, note. (Q20)
- [ ] W12 Palettes for position and colour. A change of a palette changes each look that refers to it. (Q21)
- [ ] W13 Update a look that runs. Undo the last change. (Q22)
- [ ] W14 Tempo: a BPM number, tap tempo, a speed multiplier for each look, speed and size faders. (Q30, Q33, Q40)
- [ ] W15 Beat from audio and from VirtualDJ over OS2L. (Q40)
- [ ] W16 2D effects: a HUE Matrix script runs on a group and reacts to audio. (Q18)
- [ ] W17 A fader controls a channel group, for strobe, fog and haze. Channel faders and DMX monitor. (Q31, Q2)
- [ ] W18 Show file: New, Open, recent files, automatic copies, the last file opens at start. (Q45)
- [ ] W19 APC mini mk2: the built-in profile mirrors a page, pickup, LED feedback, Learn. (Q37, Q38, Q39)
- [ ] W20 Visualizer: each patched fixture shows live in rows by group. (Q43, Q44)
- [ ] W21 Movement effects for pan and tilt. (Q2)
- [ ] N1 The owner busks one full night by hand on the garage rig. This is version 1. (Q6)
- [ ] W22 After version 1: record what you busk, and play it on a timeline. (Q6)

## 4. Design rounds with the owner

These must be decided before the workflows that need them.

- [ ] D1 The look model, before W5: nodes or a graph, near ChamSys, with programming terms. It must hold scenes with many fixtures, palettes by reference, fades, and priority levels. (Q3)
- [ ] D2 Release behaviour, before W8: does the DMX output jump or fade to the look below?
- [ ] D3 The HUE Matrix port, before W16. The 72 scripts are JavaScript in `~/Desktop/projects/qlcplus/resources/huescripts`. The engine code is `engine/src/huematrix.cpp` there.
- [ ] D4 The audio engine port, before W15. The source is `engine/audio/src` in the same fork, branch `mcp-server`.

## 5. Handover log

Add one entry for each handover: done, next, traps.

### 2026-12-09

- Done: analysis of the repository, interview with 59 answers, `DECISIONS.md`, `PRODUCT.md`, `GLOSSARY.md`, `AGENTS.md`, this plan.
- Next: do the cuts C1 to C14 in order, with one local commit for each cut and no push. Then start H1 and W1.
- Traps: see "Known traps" above. The interview page with the evidence for each part is a private Claude artifact of the owner, named "Bossylights Desk Interview".

## 6. Removed code: where to find it

The tag `before-cut` marks the state before the cuts. All removed code is at that tag.

- Read a removed file: `git show before-cut:<path>`
- List a removed folder: `git ls-tree -r --name-only before-cut <folder>`
- Get a removed folder back: `git checkout before-cut -- <folder>`

| What | Path at the tag `before-cut` |
|---|---|
| Art-Net output and node discovery | `crates/outputs/src/artnet.rs`, with tests in `crates/outputs/tests` |
| sACN output and discovery | `crates/outputs/src/sacn.rs`, with tests in `crates/outputs/tests` |
| IDN laser output in Rust | `crates/outputs/src/idn.rs` |
| Laser scenes, IDN and ILDA in JavaScript | `research/rig-viz` (`laser*.mjs`, `idn*.mjs`, `ilda.mjs`) |
| Theory Lab, with the Look stack and the garage show | `theorylab/` |
| Mockups of the eight views | `mockups/` |
| APC mini mk2 prototypes | `research/386-apc-midi/` |
| UI specification and catalog | `ui/src/controls`, `ui/src/catalog`, `ui/src/controls.test.mjs`, `ui/src/catalog.test.mjs`, `e2e/press.spec.ts`. `machines.ts` and `situations.ts` are now in `ui/src/kit`. |
| WASM engine, simulation, TLA+ model, contract suite | `crates/browser-engine`, `crates/simulation`, `model/`, `contract/` |
| Beat tracker and experiments | `crates/audio-in`, `spikes/`, `scripts/make-tempo-clicks.mjs` |
| Mutation tests, scorecard, cockpit, test reach, document generators | `scripts/mutants*.mjs`, `scripts/mutation*.mjs`, `scripts/test-reach*.mjs`, `scripts/*scorecard*.mjs`, `scripts/cockpit*.mjs`, `scripts/check-matrix*.mjs`, `scripts/*-doc.mjs`, `scripts/*inventory*.mjs`, `scripts/crate-reads.mjs`, `scripts/cargo-manifest.mjs`, `scripts/workflows/kill-mutants.js`, `stryker.config.mjs`, `.cargo/mutants.toml`, `lcov.info` |
| Old documents, the old glossary and the old README | `docs/`, `DESIGN.md`, `GLOSSARY.md`, `PRODUCT.md`, `README.md`, `research/planning/`, `research/code-verification.md`, `research/simulation-testing.md`, `scripts/workflows/verify-live.js` |

When you remove a part, correct its row if a path is different.
