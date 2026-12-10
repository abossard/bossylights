# Plan

The plan, the work items and the state of the project. This file replaces GitHub issues. Change a line here when its state changes.

State on 2026-12-09: the cuts CUT-LAB to CUT-ISSUES are done and pushed. The design rounds DESIGN-CUE-MODEL to DESIGN-AUDIO-PORT are decided. The agent harness HARNESS is in `harness/`.

## 1. Cuts

Do the cuts first, in this order. After each cut, `cargo build --workspace` and the browser tests in `e2e/` must pass. Set the tag `before-cut` on `main` before the first cut.

Approved by the owner:

- [x] CUT-LAB Remove `theorylab/`, `mockups/` and `research/ux-catalog`. (Q46)
- [x] CUT-APC-PROTO Remove `research/386-apc-midi`. First move the MIDI recordings and the notes on the APC mini mk2 to `reference/apc-mini-mk2/`. (Q46)
- [x] CUT-WASM Remove `crates/browser-engine`, `crates/simulation`, `contract/` and `model/`. (Q47)
- [x] CUT-UI-CATALOG Move `ui/src/controls/machines.ts` and `situations.ts` into `ui/src/kit`. Then remove `ui/src/controls` and `ui/src/catalog`. (Q47)
- [x] CUT-AUDIO-IN Remove `crates/audio-in` and `spikes/`. (Q47)
- [x] CUT-MUTATION Remove the mutation tests, the scorecard, the document generators, `lcov.info`, `mutants.out`, `mutants.out.old` and `stryker.config.mjs`. (Q47)
- [x] CUT-DOCS Remove `docs/`, `DESIGN.md`, `research/planning` and the Markdown files in `research/`. Write a new `README.md` of one page. (Q47)
- [x] CUT-CI Remove `.github/workflows`. (Q57)
- [x] CUT-RUST-TESTS Remove each Rust test that does not check DMX output or a file through a crate API. Keep the test that reads all fixture definitions. (Q53) Borderline tests stay. See the handover log.
- [x] CUT-WORKTREES Remove the worktrees. Do not use force on a worktree that has changes. The branches stay. (follow-up) Two worktrees with changes stay. See the handover log.
- [x] CUT-LASER Remove the IDN code and the laser code from the product path. (Q42)

- [x] CUT-ARTNET-SACN Remove the Art-Net and sACN code in `crates/outputs`, with its tests. Write each removed path into section 6. (approved 2026-12-09)
- [x] CUT-VIZ-RELAY Move `research/rig-viz` to `visualizer/`. Remove its Node relay, the audience figures and the links to the prototypes. (approved 2026-12-09)
- [x] CUT-ISSUES Close the 9 open GitHub issues with a note that points to this file. Do not delete an issue. (approved 2026-12-09)

Make one commit on `main` for each cut. Commit and push often.

Known traps:

- Seven Rust test files read fixture files from `research/rig-viz/fixtures`. The same files are in `fixtures/qlcplus`.
- `scripts/up-run.mjs` starts the server of `research/rig-viz`. That server loads the prototypes from `research/386-apc-midi`.
- `scripts/check-licences.mjs` reads `mockups/package-lock.json`.
- `npm test` is one chain. It stops at `test:contract`, because the toolchain has no WASM target.
- On macOS the test `whole_performance` in `crates/engine-server` gets wrong DMX values. Find the cause before you remove tests.
- `crates/engine-slot` permits one engine on the machine. It goes with TEST-PARALLEL.

## 2. Harness

- [x] OUT-DEBUG Each output has a debug mode that gives the DMX values that it sends. (Q50)
- [x] TEST-PARALLEL One command runs the full end-to-end suite in less than 2 minutes. Each test starts its own engine, and the tests run in parallel. Set the command as the gate in `harness/config.json`, with `suiteBudgetSeconds` 120. (Q54)
- [x] TEST-PREPUSH A pre-push hook runs the suite. (Q57)
- [x] TEST-REPORT A test run writes a page with a screenshot of each step, and a file with the DMX values of each step. (Q59)
- [x] TEST-STORY The test report tells each step in operator words, with its picture and the DMX channels that changed at that step. A fixture of the test framework records this for each test, so a test adds nothing. One table maps each action and the name of its control to a sentence, for example "Press Blackout", "Hold Blackout for 1.3 s" or "Type 1 in Universe". To support a new action, add one row to the table. A `test.step` title is a heading over its steps. A run writes its report to `reports/running/`. At the end, that report replaces `reports/latest/`. No other report stays. (owner, 2026-12-10)
- [x] RIG-SHOW The garage rig is one show file in the repository. All end-to-end tests use it. (Q58)
- [ ] TEST-NIGHTLY A long run each night: the garage show for one hour, with a check of the DMX frame timing. (Q59)
- [ ] RIG-CHECK A procedure for the rig check by hand before a release. (Q55)
- [ ] PORT-REFS Reference files for the two ports. A tool in the QLC+ fork plays fixed recordings. It writes the audio values of each block and the picture of each script. The owner supplies 2 or 3 short recordings. (M30)
- [x] HARNESS The agent harness in `harness/`. A script selects each step of an item, checks the work of the test agent, the build agent and the review agent, runs the gate, sets the checkbox, commits and pushes. `node --test harness/run.test.mjs` tests it. (owner, 2026-12-09)

## 3. Operator workflows

Each workflow has an end-to-end test: from a press in the real UI to the DMX values at the output. A workflow is done when its test passes. Build them in this order. The name of an item is a short mnemonic, for example OUT-DDP. A test shows the items that it covers with tags, for example `@OUT-DDP`. One deep test can cover many items. The order of the list is the build order.

- [x] OUT-FIRST First DMX output: add an output, patch one dimmer, set it to full in the programmer, read the DMX values. (Q51)
  - [x] OUT-DDP Add an output in the UI: select DDP, type the address, assign universe 1. The output list shows it, and its debug mode shows the DMX values that it sends, each channel at rest. In the garage rig, only the Mover sends a value at rest: 5 at 1/21. (Q51)
  - [x] PATCH-DIMMER Patch one dimmer from the fixture library at universe 1, address 24, then set its intensity to full in the programmer. The Mover of the garage rig is at 1/1 to 1/23. The debug mode of the output shows 255 at 1/24 and the Mover at rest, 5 at 1/21. The fixture library of the tests needs a dimmer, for example Proel Analogue Dimmer 6Ch from fixtures/qlcplus. (Q51)
- [x] OUT-SETUP Output setup: the desk lists the interfaces that it finds, ENTTEC DMX USB Pro and DDP. Select one, assign universes, read the DMX values. (Q36)
  - [x] OUT-USB-PRO Output setup lists each ENTTEC DMX USB Pro adapter that the engine finds. Select one, add the output on universe 1, and its debug mode gives the DMX values that it sends. (Q36)
  - [x] OUT-DDP-FIND Output setup lists each DDP device that the desk finds on the network. Select one to fill its IP address, add the output, and its debug mode gives the DMX values that it sends. (Q36)
  - [x] OUT-UNIVERSES Assign a first universe and a number of universes to an output in output setup. The debug mode gives the DMX values of each universe that it sends. (Q36)
- [x] PATCH-GRID Patch the garage rig on the universe grid: add, move, remove. The desk refuses an address conflict. (Q10)
  - [x] PATCH-ADD-GRID The patch shows the universe grid: each fixture of the garage rig is a block on its channels. Select a free cell of universe 1, add a dimmer from the fixture library there, set its intensity to full, and the debug mode of the output shows 255 at that address. (Q10)
  - [x] PATCH-CONFLICT Add a fixture on a cell that the Mover uses: the desk refuses it and names the Mover. The grid and the DMX output do not change. (Q10)
  - [x] PATCH-MOVE Select a fixture on the universe grid, select a free cell, and move it there. Its values go to the new channels at the output, and a move onto a used channel is refused. (Q10)
  - [x] PATCH-REMOVE Select a fixture on the universe grid and remove it. Its block goes from the grid, and its channels at the output go to 0. (Q10)
- [x] FIXT-OPTIONS Set the options of a fixture: pan and tilt limits, dimmer curve, exclusion from Grand Master and Blackout, home values. (Q11)
  - [x] FIXT-NO-MASTER Select the dimmer on the universe grid, open its options and exclude it from the Grand Master. Set it and the Mover to full, set the Grand Master to 50%: the debug mode shows 255 for the dimmer and a scaled intensity for the Mover, and the show file keeps the option. (Q11)
  - [x] FIXT-NO-BLACKOUT In the options of a fixture, exclude it from Blackout. Press Blackout: the debug mode shows its intensity unchanged, and the intensity of the other fixtures goes to 0. (Q11)
  - [x] FIXT-HOME In the options of a fixture, set the home value of a channel. The debug mode shows that value at rest, and after Release the channel goes back to it. (Q11)
  - [x] FIXT-PAN-TILT-LIMITS In the options of the Mover, set pan and tilt limits in degrees. A pan or tilt value outside the limits in the programmer gives the limit at the DMX output, on the coarse and the fine channel. (Q11)
  - [x] FIXT-DIMMER-CURVE In the options of a fixture, select a dimmer curve or a maximum intensity. An intensity in the programmer gives the DMX value of that curve at the output, for example 50% maximum gives 128 at full. (Q11)
- [x] GROUP-GRID Make a group as a grid, and a pixel panel. (Q12)
  - [x] GROUP-MAKE In the programmer, select some fixtures and store them as a group with a name. Press the group button and set the intensity: the output sends the value at each fixture of the group. (Q12)
  - [x] GROUP-GRID-LAYOUT Arrange a group as a grid: set its columns and rows and put each fixture on a cell. A new group is a list, a grid with one row, and the show file keeps the grid. (Q12)
  - [x] PIXEL-PANEL In the patch, add a pixel panel with columns and rows of RGB pixels at a free address. Select the panel and set a colour: the output sends the colour at each pixel. (Q12)
  - [x] PIXEL-PANEL-GROUP A pixel panel gives a group of its pixels as a grid with the columns and rows of the panel. Press the group button and set a colour: the output sends the colour at each pixel. (Q12)
- [ ] CUE-RECORD Program a cue: select fixtures with group buttons, set attributes, Record. The new cue stack starts and the programmer releases the values. Play it from a button in Execute. Remove the old type `Step` and its commands in the same change. (Q14, Q15, Q16, Q13, M5, M12)
  - [ ] CUE-RECORD-FIRST In the programmer, press the group button Stage, set the intensity to full and press Record: the desk stores a cue in a new cue stack, the cue stack starts and the programmer releases the values. The DMX output does not change, and a Release in the programmer leaves the values of the cue at the output. (Q14, Q15, Q16, Q13, M5, M12)
  - [ ] CUE-PLAY-BUTTON Each new cue stack gets a button with its name in Execute. Press the button: the cue stack stops and its channels go back to the value below; press it again and the output sends the values of the cue. (Q14, Q15, Q16, Q13, M5, M12)
  - [ ] CUE-MANY-FIXTURES One cue holds many fixtures and groups, each with the attributes that you changed: intensity in percent, colour, pan and tilt in degrees. Record stores only the changed attributes, and the button plays each of them at the output. (Q14, Q15, Q16, Q13, M5, M12)
  - [ ] CUE-WHEEL-COLOUR Set a colour on a fixture with a colour wheel and record it in a cue: the output sends the slot of the nearest colour of the wheel, also when the button plays the cue. (Q14, Q15, Q16, Q13, M5, M12)
  - [ ] CUE-SHOW-FILE The show file keeps each cue and cue stack. After the desk opens the show file again, the button in Execute plays the cue and the output sends its values. (Q14, Q15, Q16, Q13, M5, M12)
  - [ ] STEP-REMOVE Remove the old type `Step`, its commands and the old look pads. A sequence and a Wave refer to a cue in place of a step, and each test that used a step records a cue. (Q14, Q15, Q16, Q13, M5, M12)
- [ ] EXEC-GRID Arrange Execute: a grid with pages, button modes Toggle, Flash and Hybrid, the hold setting of a button, Lock. (Q23, Q27, Q32, M23)
- [ ] MASTERS Grand Master, group masters and Blackout. (Q25, Q26)
- [ ] CUE-FADE Fade a cue stack in and out in seconds. When it stops, its channels fade to the value below. Two cue stacks on one level: HTP for intensity, LTP for the other channels. (Q17, Q24, M9, M20, M21)
- [ ] PRIORITY Priority levels: Low, Normal, High. A cue stack on a higher level has control, also with a lower intensity. Remove the old type `Rank` in the same change. (M14, M15, M16)
- [ ] STACK-FADER A fader for a cue stack: it sets the intensity, and zero stops the cue stack. The cue stack becomes the latest when the fader leaves zero. (Q33, M17, M18)
- [ ] SOLO-RELEASE Solo groups, the Running list and Release all. (Q28, Q29)
- [ ] CHASE A cue stack with chase timing: order, and a fade time and a hold time for each cue. Remove the old type `Sequence` and its commands in the same change. (Q19, M3)
- [ ] CUE-TIMING A cue stack with cue timing: Go, Back, fade time, note. Change the timing setting of a cue stack. A cue refers to a cue stack. (Q20, M3, M4)
- [ ] PALETTES Palettes for position and colour. A colour palette holds one general value. A change of a palette changes each cue that refers to it. (Q21, M8)
- [ ] BUSK-PALETTE Busk with palettes: set the Fade field of the programmer, apply a palette, Release. (M22)
- [ ] UPDATE Update: each value goes back to its source, a cue or a palette, after you confirm the list. Undo the last change. (Q22, M13)
- [ ] RECORD-OPTIONS Record options: all attributes of the fixtures that you touched, and the full output. A group entry: add a fixture to the group, and the cue controls it. (M6, M7)
- [ ] WHY-VIEW The Why view for a channel, and the Used by list of a palette. (M1)
- [ ] TEMPO Tempo: a BPM number, tap tempo, a speed multiplier for each cue stack, speed and size faders. A button starts its cue stack now, on the beat or on the bar. (Q30, Q33, Q40, M10)
- [ ] BEAT-AUDIO Beat from audio and from VirtualDJ over OS2L. Audio comes from an input device. You select the tempo source. (Q40, M27, M29)
- [ ] FX-2D 2D FX: a HUE Matrix script from the script folder runs on a group and reacts to audio. It has RGB and RGBW output, rotation, mirror and beat transforms. A cue refers to the FX. Remove the old types `Pattern` and `Wave` and their commands in the same change. (Q18, M4, M24, M25)
- [ ] FADER-CHANNELS A fader controls a channel group, for strobe, fog and haze. It has control on the level High and releases at zero. Channel faders and DMX monitor. (Q31, Q2, M19)
- [ ] SHOW-FILE Show file: New, Open, recent files, automatic copies, the last file opens at start. (Q45)
- [ ] APC-MINI APC mini mk2: the built-in profile mirrors a page, pickup, LED feedback, Learn. (Q37, Q38, Q39)
- [ ] VISUALIZER Visualizer: each patched fixture shows live in rows by group. (Q43, Q44)
- [ ] FX-MOVE Movement FX for pan and tilt. They move around the position below them. (Q2, M11)
- [ ] NIGHT-V1 The owner busks one full night by hand on the garage rig. This is version 1. (Q6)
- [ ] TIMELINE After version 1: record what you busk, and play it on a timeline. (Q6)

## 4. Design rounds with the owner

The owner decided these rounds on 2026-12-09. The decisions are in `DECISIONS.md`, with the mark `(M n)`.

- [x] DESIGN-CUE-MODEL The cue model: a graph of references, with MagicQ words. (M1 to M19)
- [x] DESIGN-RELEASE Release behaviour: the channels fade to the value below, in the Fade out time of the cue stack. (M20 to M23)
- [x] DESIGN-HUE-PORT The HUE Matrix port: a JavaScript engine in the Rust engine runs the 70 scripts and their library. The scripts are in `~/Desktop/projects/qlcplus/resources/huescripts`. The engine code is `engine/src/huematrix.cpp` and `engine/src/huescript.cpp` there. (M24, M25)
- [x] DESIGN-AUDIO-PORT The audio engine port: the engine links aubio, and the owner's audio code is ported to Rust. The source is `engine/audio/src` in the same fork, branch `mcp-server`. (M26 to M30)

Work that follows from the rounds:

- [x] LICENSE-GPL Change the licence to GPL-3.0: `LICENSE`, `Cargo.toml`, `package.json`, `README.md`. Do it before BEAT-AUDIO. (M26)
- [x] LICENSE-LEDFX Check the licence of LedFx. The audio code and the scripts have parts from LedFx. Do it before BEAT-AUDIO and FX-2D. (M26)
- [ ] HUE-SCRIPTS-RUN Test that all 70 scripts run in the JavaScript engine. Measure the time of one call. Do it before FX-2D. (M24)
- [ ] OLD-WORDS The old words are not in the code of the engine, the API and the UI as names for a cue, a cue stack or an FX. The old words are Look, Scene, Chaser, Cue list, Effect, Step, Sequence, Pattern, Wave and Rank. A search checks this. Do it before NIGHT-V1. (M2)

### Held: show recording tests

The owner selected these items from the design "Show recording test design" on 2026-12-10, and holds them. They are not open items: the harness does not build them. The owner thinks that the design is not solid enough. A review of the core problem comes first. The design is in the notes folder of session `local_9b79b35b-11e2-4e28-9e3d-ed2c2acb5a5e`, in `test-data-design/`.

- REC-FORMAT The format of the show recording: a folder with `manifest.json`, `show.bossylights`, `events.jsonl`, `frames.jsonl`, `pictures/` and `audio/`. One module in `e2e/` reads and writes it, and a JSON Schema file checks each line. (DESIGN 3)
- REC-STEPS Each test writes one show recording. A step has its time, its action, its control with role, name and region, its value, its picture and the sample of the debug mode. The report page reads the recordings, and `dmx.json` goes. After REC-FORMAT. (DESIGN 2, 5)
- REC-FRAMES Each fake DDP device and each fake DMX USB Pro adapter of a test writes each packet that it gets to `frames.jsonl`. Each output of a workflow test goes to a device of the test network. After REC-FORMAT. (DESIGN 3.4, 5)
- REC-RUNS The report keeps 2 runs: `reports/latest` is the newest, and `reports/previous` is the one before. After REC-STEPS. (owner 2026-12-10, DESIGN 14.1)
- CLOCK-VIRTUAL A debug build of the engine runs in virtual time on request: no wait between 2 engine frames, and each frame adds the correct frame time to the engine time. An engine frame is complete when each output wrote its DMX frame. The engine takes a list of commands with times and runs to the end. One Rust module test shows that 2 runs give the same frames. Measure the cost of one engine frame. (owner 2026-12-10, DESIGN 4.2)
- REC-ENGINE The engine gives a record stream on request: each command that it applies with its engine frame, each engine frame with its time, and the patch after each change. The test recorder writes these lines. After REC-FORMAT. (DESIGN 5)
- CLOCK-UI Each test runs in virtual time by default, and its manifest says `virtual`. The engine time stands still while the browser does a press, and the browser clock gets the same time. Measure the suite time before and after. After CLOCK-VIRTUAL, REC-ENGINE, REC-FRAMES. (owner 2026-12-10, DESIGN 4.2)
- TEST-TAGS Tags select a subset of the tests: `@slow` and `@hardware`. The gate runs each test that has none of these tags. An option of the run selects the real-time clock. (owner 2026-12-10, DESIGN 4.3)
- CHECK-RULES Checks as data: the rules `value`, `unchanged`, `fade` and `frames`. An `expect` line gives a `result` line with each place where the rule breaks. One workflow test uses them. A check names a fixture and a channel of the show file. After REC-FRAMES. (DESIGN 7)
- CHECK-FAULTS A tool changes a recording with one fault: an address off by one, a wrong Grand Master scale, a dropped frame, a late fade. A parametrized test shows that the checks find each fault at its time and channel. After CHECK-RULES. (DESIGN 12.2)
- GOLDEN-RUN The rule `golden` compares a run with a golden recording, with a tolerance in frames and in value. A workflow runs 2 times in virtual time and gives the same `frames.jsonl`. One workflow has a golden recording in git. After CHECK-RULES, CLOCK-UI. (owner 2026-12-10, DESIGN 8, 12.3)
- REC-VIEWER The report page shows each recording over time: one row for each fixture, the steps with their pictures, the checks at their time and channel, and search by channel, fixture, action and value. After REC-STEPS, REC-FRAMES, CHECK-RULES. (DESIGN 10)
- SCENARIO-PLAY A scenario is a folder in `e2e/scenarios/`. One test plays each scenario through the real UI in virtual time. A command saves a recorded run as a scenario with its golden recording. After CLOCK-UI, GOLDEN-RUN. (DESIGN 6.1)
- REC-INDEPENDENT A procedure and a script: a packet capture with tcpdump on the loopback interface gives the same packets as `frames.jsonl`, bit for bit. The owner runs it before a release. After REC-FRAMES. (DESIGN 12.1)
- VIEWER-TRIAL A procedure: a lighting designer who did not write the test gets 3 recordings, each with one fault, and finds the fixture and the time of each fault in the viewer with no help. After REC-VIEWER, CHECK-FAULTS. (DESIGN 12.6)
- SHOW-HOUR This item replaces TEST-NIGHTLY. The garage show for one hour of show time is one test, in virtual time, with the engine driver: the rule `frames`, the rules that are always true, and a golden recording outside git with its hash in git. It has the tag `@slow` until it takes less than 20 s. After CLOCK-VIRTUAL, REC-ENGINE, TEST-TAGS, GOLDEN-RUN, *CUE-RECORD*. (Q59, owner 2026-12-10, DESIGN 6.3)
- TIMING-REAL With the real-time clock as the option of a run, a receiver with time stamps of the kernel records the packets, and the rule `frame_interval` checks the DMX frame timing. Each test can run this way. After REC-FRAMES, CHECK-RULES, TEST-TAGS. (Q59, DESIGN 4.4)
- AUDIO-TEST-IN A debug build of the engine has an audio input for tests that gives the samples of a file by engine time. A scenario names the file in an `audio` line. After CLOCK-VIRTUAL, *BEAT-AUDIO*. (M27, DESIGN 6.2)
- SONG-RUN One song scenario of 4 minutes with audio and FX, in virtual time, through the real UI, with checks on the beats. Its golden recording is outside git, with its hash in git. After SCENARIO-PLAY, CHECK-BEATS, *FX-2D*. (owner 2026-12-10, DESIGN 6.2)
- REC-MIDI The record stream has each MIDI message and each OS2L message as an `input` line with its engine frame. A scenario can replay them. After REC-ENGINE, *APC-MINI*, *BEAT-AUDIO*. (DESIGN 3.3)
- RIG-VARIANTS One scenario runs on rig variants: the garage rig with a moved fixture, with a different output kind, and the largest rig with 8 universes. Each variant is a calculated change of the garage rig. The checks do not change. After SCENARIO-PLAY. (Q7, owner 2026-12-10, DESIGN 6.4)
- TIMELINE-REC First slice of TIMELINE: while the operator busks, the engine writes a show recording to a folder, with the record stream of REC-ENGINE and the frames that it sends. The engine plays it again in virtual time and gives the same DMX output. After REC-ENGINE, CLOCK-VIRTUAL. (Q6, DESIGN 3.6)

## 5. Handover log

Add one entry for each handover: done, next, traps.

### 2026-12-09

- Done: analysis of the repository, interview with 59 answers, `DECISIONS.md`, `PRODUCT.md`, `GLOSSARY.md`, `AGENTS.md`, this plan.
- Next: do the cuts C1 to C14 in order, with one local commit for each cut and no push. Then start H1 and W1.
- Traps: see "Known traps" above. The interview page with the evidence for each part is a private Claude artifact of the owner, named "Bossylights Desk Interview".

### 2026-12-09, design rounds

- Done: the design rounds D1 to D4, with 30 answers of the owner. The decisions are in `DECISIONS.md` with the mark `(M n)`. The new terms are in `GLOSSARY.md`. New items: W24 to W28, H8, F1 to F3.
- Next: after the cuts, do F1 and F2. Then start H1 and W1.
- Traps: the cue model is new. In the code, a look has one target and one set of values (`crates/engine-core/src/api.rs`). Only 5 attributes reach the DMX output. The engine has no fade in seconds and no release time. The show file has no version number. The code still uses the old words: look, step, sequence, pattern. The interview page with the facts and the simulations is a private Claude artifact of the owner, named "Bossylights Look Model Interview".

### 2026-12-09, agent harness

- Done: H9. The harness is in `harness/`, with 32 tests. Two real calls of Claude showed that the hook refuses a write outside the role, `git commit` and `git push`.
- Next: start the orchestrator. In a new desktop session on `main`, type `/loop Read harness/prompts/orchestrator.md and do it.` The first `next` runs the gate on the clean tree. Watch the first workflow, W1, to its commit.
- Traps: no full item ran through the harness with real agents yet. The gate commands in `harness/config.json` are `cargo build --workspace` and `npm run test:e2e`: H2 replaces them. While a step is active, the hook in `.claude/settings.json` applies to each session in this repository. Only one session can write at a time. A workflow test must be in `e2e/workflows/`. The keyword for agent workflows in `ultracode` of the configuration works only for headless calls.

### 2026-12-09, cuts

- Done: the cuts C1 to C14. Each cut is one commit on `main`, and each commit is pushed.
- Before the first cut, all checks passed: `cargo build --workspace`, the browser tests, `test:checks`, `test:ui`, `cargo fmt`, `cargo clippy`, `cargo test` (791 tests) and `test:contract` (91 tests). The toolchain had the WASM target, so `test:contract` did not stop the chain.
- `whole_performance`: 60 runs passed, also under load. The cause of the wrong DMX values is in the test, not in the engine. The show file opens its DMX USB Pro output before `wakes.hold()` (`whole_performance.rs:69`). Its last frame can come into the shared `heard` after the snapshot of `dmx_index` (`whole_performance.rs:177`). Each later check then reads the frame before. A delay of 30 ms in the `listen` thread (`tests/common/mod.rs`) gave this failure in 6 of 6 runs. Proposed fix: give the output of the show file its own `heard`. Not done.
- C9: a test stays when it has one assertion on the DMX values at an output, or on a fixture definition or show file through a crate API. These borderline tests also stay: the channel values that `frame()`, `Snapshot::sent` and the rig writers calculate. The allocation and call count tests are removed, also when they check a value. After C9, 478 of the 791 Rust tests stayed. After C12, 437 stay. The owner can remove more.
- C10: these worktrees have changes and stay: `.claude/worktrees/phase4-cockpit-bddb9d` and `.claude/worktrees/theorylab-stage-624a86`. The branches stay.
- C13: the visualizer has no connection to the engine. `connect()` in `visualizer/app.mjs` is the one place for W20. The visualizer keeps its own copy of 5 fixture definitions. The Renderpeople models were not in git. They are now in `~/Desktop/projects/bossylights-removed-assets/renderpeople-models`. `npm run up` starts only the desktop app.
- C14: the 9 issues are closed, each with a note that points to this file.
- Next: the harness does F1, F2, H1 and W1.
- Questions for the owner:
  - GitHub Pages is still on. The old Theory Lab site stays online. Turn it off?
  - No real output uses `Device::terminate` now. Keep it for a later output, or remove it?
  - C9: remove the borderline tests too? See the line about C9 above.
  - The engine-server examples `lateness`, `send_to_frame` and `delay_agreement` stay as tools. Remove them?
- Traps:
  - The "Known traps" in section 1 name paths that the cuts removed. They are history now.
  - Nothing runs the ignored test in `crates/engine-server/tests/patch/controls.rs` that reads all fixture definitions. `npm run test:nfr` is gone.
  - `cargo test --workspace` takes about 2 minutes. The engine-server tests take most of the time.
  - Some `Cargo.toml` files keep dev-dependencies that no test uses now: `rt-thread`, `looks`, `wire`, `engine-core`, `engine`.
  - `.claude/settings.local.json.bak` is a file of the owner. It is in `.git/info/exclude`, so the tree is clean.

### 2026-12-10, orchestrator

- Done: F1, F2, H1, W1 (W1a, W1b), H3, and the split of W23 into W23a, W23b, W23c. No step is active.
- Next: run `node harness/run.mjs next --item W23a`. Plain `next` stops at "blocked: H2". After W23, continue with the open W items in file order, with `--item`.
- Blocked: H2 needs the owner. The question and a recommendation are in `OWNER.md` at the root (in `.git/info/exclude`). H4 and H5 wait for H2, because they also change the test set-up. Do not unblock H2 without the owner.
- Workers, all started by the orchestrator session `local_9b79b35b-11e2-4e28-9e3d-ed2c2acb5a5e`: Build `local_cb004249-14ca-4d84-8388-0a60062f88cc`, Check `local_60023c91-2fdf-4879-84da-5ed1eff95c69`, Test `local_cbcde113-5b17-4012-aca7-362d7d91683c`. Clear the worker before each step with "fresh" true, then set the model and the effort of the step.
- Owner decisions: the orchestrator decides process questions and tells the owner in one line. The harness stays serial. The models stay as in `harness/config.json`. Questions for the owner go into `OWNER.md`; then continue with other items.
- Traps:
  - `clear_session` is refused while the owner has the worker open on screen, or while the worker has a background task. Then send the brief to the same worker and say that it is a new item.
  - The app refuses `start_session` in a turn that an event started. Keep all three workers alive.
  - A worker note can come while the orchestrator still works. Before each turn ends, look at the worker of the active step: if it is idle and its answer file exists, run `done`.
  - A worker often ends a turn while its own agents still run. Run `done` only when the answer file exists.
  - The pre-push hook of H3 runs the gate on each push, also on the push of the harness. A commit takes about one minute more.
  - The hook refuses `git stash` commands and each write in `harness/` while a step is active.
  - The loop stops while the Mac sleeps.
  - Run `next` and `done` in the background with `2>&1 | tee harness/out/last.json`.

### 2026-12-10, item names

- Each item has a mnemonic name now. Older entries of this log use the old numbers. The old number and its new name:
- C1 CUT-LAB, C2 CUT-APC-PROTO, C3 CUT-WASM, C4 CUT-UI-CATALOG, C5 CUT-AUDIO-IN, C6 CUT-MUTATION, C7 CUT-DOCS, C8 CUT-CI, C9 CUT-RUST-TESTS, C10 CUT-WORKTREES, C11 CUT-LASER, C12 CUT-ARTNET-SACN, C13 CUT-VIZ-RELAY, C14 CUT-ISSUES, H1 OUT-DEBUG, H2 TEST-PARALLEL, H3 TEST-PREPUSH, H4 TEST-REPORT, H5 RIG-SHOW, H6 TEST-NIGHTLY, H7 RIG-CHECK, H8 PORT-REFS, H9 HARNESS, W1 OUT-FIRST, W1a OUT-DDP, W1b PATCH-DIMMER, W23 OUT-SETUP, W23a OUT-USB-PRO, W23b OUT-DDP-FIND, W23c OUT-UNIVERSES, W2 PATCH-GRID, W3 FIXT-OPTIONS, W4 GROUP-GRID, W5 CUE-RECORD, W6 EXEC-GRID, W7 MASTERS, W8 CUE-FADE, W24 PRIORITY, W25 STACK-FADER, W9 SOLO-RELEASE, W10 CHASE, W11 CUE-TIMING, W12 PALETTES, W26 BUSK-PALETTE, W13 UPDATE, W27 RECORD-OPTIONS, W28 WHY-VIEW, W14 TEMPO, W15 BEAT-AUDIO, W16 FX-2D, W17 FADER-CHANNELS, W18 SHOW-FILE, W19 APC-MINI, W20 VISUALIZER, W21 FX-MOVE, N1 NIGHT-V1, W22 TIMELINE, D1 DESIGN-CUE-MODEL, D2 DESIGN-RELEASE, D3 DESIGN-HUE-PORT, D4 DESIGN-AUDIO-PORT, F1 LICENSE-GPL, F2 LICENSE-LEDFX, F3 HUE-SCRIPTS-RUN, F4 OLD-WORDS.
- A test shows the items that it covers with Playwright tags. The test agent extends an existing test when the item continues its workflow.
- `node harness/run.mjs retest <name>` gives a blocked item back to the test agent, when the owner allows a change in a locked test.

### 2026-12-10, orchestrator 2

- Done: TEST-PARALLEL, RIG-SHOW, TEST-REPORT, TEST-STORY, OUT-SETUP (OUT-USB-PRO, OUT-DDP-FIND, OUT-UNIVERSES) and PATCH-ADD-GRID. The last commit is `ac429925`. No step is active.
- Next: run `node harness/run.mjs next`. It gives PATCH-CONFLICT, the second slice of PATCH-GRID.
- Workers: TUIOS panes in the session `bossylights`, as the section "Workers in TUIOS" of `harness/prompts/orchestrator.md` says. Start each pane fresh for each step. The desktop sessions "Bossylights Build", "Check" and "Test" are not used now. The Terminal tab "TUIOS workers" shows the session to the owner.
- Owner decisions today: mnemonic names, and tags that link a test to its items. `retest <name>` gives a change in a locked test to the test agent. Only the end-to-end tests use the garage rig (Q58). The suite runs once for each item, and a failed `@flaky` test gets one more run. TEST-STORY tells each step of the report in operator words.
- A harness change while a step is active: write the changed files to `harness-next/` (in `.git/info/exclude`), and the commit to `harness-next/BASE`. Before the next `next`, check that `harness/` did not change since BASE. Then copy the files, run `node --test harness/run.test.mjs`, commit, push and delete the folder.
- Traps:
  - A worker pane stops a turn while its own agents run. Wait in a loop until its answer file exists: up to 6 rounds of `tuios wait-for agent-state -w <id> --until working`, then `--until idle,done,needs_input`, with a break on `needs_input` or on the answer file.
  - Address a pane by the window id that `start-agent --json` gives. A worker can rename its pane.
  - Put "Do not rename your pane or the session." into the start prompt of each pane.
  - Once, an engine ended before it listened ("code null"), on a second run of the suite under load. If this repeats, a test gets `@flaky`, or a repair item follows.
  - Minor review findings stay in `harness/out/<item>/review-answer.json`. No item asks for them yet.

### 2026-12-10, harness run

- Done: LICENSE-GPL, LICENSE-LEDFX, OUT-DEBUG, OUT-DDP, PATCH-DIMMER, TEST-PREPUSH, TEST-PARALLEL, RIG-SHOW, TEST-REPORT, TEST-STORY, OUT-DDP-FIND, OUT-UNIVERSES, PATCH-ADD-GRID, PATCH-CONFLICT, PATCH-MOVE.
- Next: the harness stopped because: blocked: PATCH-REMOVE.
- Traps: PATCH-REMOVE is blocked, see `harness/out/PATCH-REMOVE/BLOCKED.md` and `git stash list`. LedFx has the GPL-3.0 licence (GitHub LedFx/LedFx), so its parts can stay; DECISIONS.md records this. scripts/check-licences.mjs and scripts/licences.mjs still say Apache-2.0 in their comments. LedFx had the MIT licence until 2022-07-02 and GPL-3.0 after that date; the fork file resources/huescripts/audioblocks.js names the MIT licence. W15 and W16 must keep the LedFx copyright notice in each ported file, as DECISIONS.md says. A test reads the debug mode with `sent(ENGINE, output)` in e2e/api.ts: byte i is universe `first + floor(i/512)`, address `i % 512 + 1`. In the UI, the Debug button on each line of the outputs list shows the values in `data-testid="debug-<output>"`, with one `data-channel`/`data-value` span for each channel that is not 0. The garage rig does not exist yet (H5 is open), so this test patches no fixture; the label "IP address" is a new glossary term (A 1), because "Address" is the first channel of a fixture. The UI selects the output number, and the test reads it from data-testid "debug-<n>"; the poll waits because status.spec.ts holds channels of universe 1 for a short time. The Add output form in ui/src/main.tsx picks the first free output number and sends SetOutput with color Rgbw, so a DDP output sends all 512 channels of its universe (A 2). It offers only DDP: a DMX USB Pro choice needs a list of the adapters that the engine finds (Q36). The second blocker is in e2e/workflows/W1a-add-a-ddp-output.spec.ts, which only the test agent can change: it must add `await expect(debug).toHaveText("Every channel at 0")`, and the UI already shows this text (sentText in ui/src/picture.ts). A DDP output from the form uses color Rgbw, so it sends all 512 channels of its universe (A 2). The test needs a region "Patch" (text field "Fixture type" with the option "Proel Analogue Dimmer 6Ch", mode radios, "Universe", "Address", button "Add fixture", a fixture list), a region "Programmer" (a button with the fixture name, an "Intensity" slider), and the Proel file in crates/rig/tests/definitions, which the e2e engine reads. I changed W1a to find its fields next to "Add output", because the Patch also has a "Universe" field; the hook refused my (A 3) line for this UI in DECISIONS.md, so the build agent must add it. The Patch and Programmer views are in ui/src/Patch.tsx and ui/src/Programmer.tsx, and a new fixture gets the model as its name (A 3). npm run test:checks already failed before this change: check-licences refuses the GPL-3.0-only crates of F1. The Patch and Programmer views are in ui/src/Patch.tsx and ui/src/Programmer.tsx, and a new fixture gets the model as its name (A 3). The field Fixture type has no placeholder now; npm run test:checks already failed before W1b because check-licences refuses the GPL-3.0-only crates of F1. The hook scripts/pre-push runs node harness/run.mjs gate. The npm prepare script links it into the git hooks folder, so npm install installs it. Both locked tests now take the engine address from the engine fixture of e2e/engine.ts, and both pass. The gate `npm run test:e2e` passes in 46 s: 44 passed, 1 skipped. The crate tests still use the library of `crates/engine-slot`; only its program, which wrapped the e2e run, is removed. e2e/shell.spec.ts now gives each data folder and the engine of the close-window test a copy of the garage rig, and the show-file test adds its DDP output to that copy; all 21 shell tests pass (1 skipped as before). The save-trouble test still starts on its broken show by design, and the two data-folder tests point the shell at a new subfolder that it must make, so those engines start with no garage copy. The work tree already had the complete change: e2e/garage.bossylights (the 9 fixtures of the Theory Lab garage scene) and the tests that open a copy of it; I changed nothing more. The gate npm run test:e2e passes: 44 passed, 1 skipped, 44.6 s; the commit must include the new file e2e/garage.bossylights. The owner narrowed Q58 on 2026-12-10: only the end-to-end tests in e2e/ use the garage rig, and the Rust module tests in crates/*/tests keep their own small fixtures. DECISIONS.md and the PLAN.md texts of RIG-SHOW, OUT-DDP and PATCH-DIMMER now say this; the gate passes (44 passed, 1 skipped, 45.7 s). Each test run writes test-results/report/index.html and dmx.json; the page fixture in e2e/engine.ts now depends on the engine, so the two status tests with only a page also start an engine. A command through e2e/api.ts request ends the open step, so the cleanup in a finally comes after the last step is kept. The context fixture in e2e/engine.ts records the steps, so each test with a page or a context also starts an engine; a page script (`evaluate`) that gives no value is a step, because the tests send pointer and key events that way. Two gate runs failed under a load average above 200 (an engine killed before it listened, `setTypeOfService EINVAL` in a shell test); the next run passed 44 of 44 in 1.1 min. The report is now in reports/latest (reports/ is in .gitignore) and has its own copy of each picture. A page script is a step only when it sends an event of the SENTENCES table in e2e/steps.ts. A debug build of the engine must send its DDP status query (byte 0 = 0x42, ID 251) to BOSSYLIGHTS_TEST_BROADCAST in place of the broadcast addresses, and list each device by the source address and port of its reply (A 5), within 10 s. Each found device is a radio "DDP <IP address>" next to "DDP" and the DMX USB Pro radios, and a press on it selects DDP and fills the IP address field. test:checks stops at the licence check on main, so the names check was hidden; the DMX USB Pro re-export in crates/engine broke it. engine-server now asks crates/outputs directly for adapters and DDP devices (new edge in scripts/layers.mjs), and crates/engine names no kind. The Add output form renames its "Universe" field to "First universe" and gets a "Number of universes" field that starts at 1 and goes into universes.count; the existing steps of output-setup.spec.ts now fill "First universe". The hook refused DECISIONS.md, so the implementer adds this as (A 6): an output sends its universes one after the other from the first universe, and a DMX USB Pro sends one universe. The engine already sent a run of universes; only the UI fields were missing. The field "Number of universes" shows only for DDP, because a DMX USB Pro sends 1 universe (A 6 in DECISIONS.md). The hook refused DECISIONS.md to the test agent, so add this line as (A 7): "The universe grid of the patch shows one universe, as in QLC+: the universe in the Universe field, or universe 1 when the field is empty. When you select a free cell, the Universe and Address fields get its universe and its channel." The test reads each cell by its name and data-channel ("1/100") and the fixture of a cell by data-fixture, as the comment in e2e/workflows/patch-grid.spec.ts tells. The kit Field has a new option saves="each letter": the Universe field of the Patch saves each letter that fits, so the universe grid follows the typed universe. A press on any grid cell, used or free, sets the Universe and Address fields, and the selected cell is the one at those two fields. The test is in e2e/workflows/patch-grid.spec.ts and expects the alert in the Patch region to contain "Mover". The engine refusal Overlaps gives only a fixture number, so the UI must look up the name in the patch. The test expects a new button "Move fixture" in the Patch: a press on a cell of a fixture selects that fixture, and a press on a free cell or a typed address keeps it selected and sets the Universe and Address fields. The engine command Move exists already, and a refusal names the fixture on the used channel, as for Add fixture. The engine already had the Move command; only the UI in ui/src/Patch.tsx changed. A press on a fixture cell now selects that fixture and does not change the Address field (A 7). Each cell of the selected fixture and the cell of the selected channel now have aria-selected="true" (classes patch-chosen and patch-target in ui/src/style.css). The test agent must add the check that the review asks for, for example after the press on 1/5 that 1/1 and 1/23 have aria-selected="true", because I cannot change e2e/workflows/patch-grid.spec.ts.

### 2026-12-10, orchestrator 3

- Done: PATCH-CONFLICT, PATCH-MOVE, PATCH-REMOVE (PATCH-GRID is complete), and FIXT-OPTIONS in 5 slices: FIXT-NO-MASTER, FIXT-NO-BLACKOUT, FIXT-HOME, FIXT-PAN-TILT-LIMITS, FIXT-DIMMER-CURVE. GROUP-GRID is split into 4 slices (`80800347`). No step is active.
- Next: run `node harness/run.mjs next`. It gives GROUP-MAKE.
- Harness change `6994ac11`, approved by the owner: an agent runs only the tests of its item (`--grep @ID`), and the hook refuses the full suite. The build agent checks the review list before it answers. Sonnet works at the effort high. A fix of a locator or a helper in a locked test needs no question (see `harness/prompts/orchestrator.md`). The licence check allows GPL-3.0.
- Speed today: one slice took about 22 minutes. The long parts were Opus builds of 17 to 25 minutes, two locked-test blocks and one stalled repair.
- Test data design: a Fable pane designed a test harness that records a show as data. Its files are in the notes folder of orchestrator session `local_9b79b35b-11e2-4e28-9e3d-ed2c2acb5a5e`, in `test-data-design/` (`DESIGN.md`, `ITEMS.md`, `prototype/`, `page/`). The owner decided: the garage rig with calculated variants and one largest rig, golden recordings of workflows in git and of songs and shows outside git, 2 runs kept, one type of test with tags, and virtual time for each test. The page for the owner is the artifact "Show recording test design".
- Open for the owner: select the items on that page with "Copy selection". Then add them to `PLAN.md` between two steps. Two points on the page wait for a comment: the engine time stops during a press in the real UI, and the recorder confirms each group of frames.
- Workers: TUIOS panes `test`, `build` and `check` in the session `bossylights`. The Fable pane `design` (window `cb790453`) is still open. Close it when the owner has no more questions for it. The Terminal tab "TUIOS workers" shows the session.
- Traps:
  - `tuios queue` stalls on `/effort`, because the agent does no work for it. Type with `send-text`, then `send-keys enter`. `orchestrator.md` says this now.
  - `/effort` in a pane also saves that effort as the default for new sessions.
  - A pane with its folder outside the repository first asks to trust the folder. The prompt of `start-agent` is then lost: send it again.
  - While a step is active, the hook applies to the orchestrator too. It takes the role of the active step: in a plan or review step it refuses each write. It refuses writes outside the repository, and a Bash command whose text has `--no-verify` or a suite command. Write a harness change in `harness-next/` during a test or build step, or between steps.
  - The app refuses `start_session` in a turn that an event started.

## 6. Removed code: where to find it

The tag `before-cut` marks the state before the cuts. All removed code is at that tag.

- Read a removed file: `git show before-cut:<path>`
- List a removed folder: `git ls-tree -r --name-only before-cut <folder>`
- Get a removed folder back: `git checkout before-cut -- <folder>`

| What | Path at the tag `before-cut` |
|---|---|
| Art-Net output and node discovery | `crates/outputs/src/artnet.rs`, `crates/outputs/src/artnet/`, with tests in `crates/outputs/tests/artnet_*.rs` and `crates/outputs/tests/common/artnet.rs` |
| sACN output and discovery | `crates/outputs/src/sacn.rs`, `crates/outputs/src/sacn/`, with tests in `crates/outputs/tests/sacn_*.rs`, `crates/outputs/tests/common/sacn.rs` and `crates/engine-server/tests/scenarios/reroute/a_device_that_ends_terminates.rs` |
| IDN laser output in Rust | `crates/outputs/src/idn.rs`, with tests in `crates/outputs/tests/idn_loopback.rs` and `crates/outputs/tests/common/idn.rs` |
| Laser scenes, IDN and ILDA in JavaScript | `research/rig-viz` (`laser*.mjs`, `idn*.mjs`, `ilda.mjs`, `test/idn.test.mjs`, `tools/shots.mjs`), and the laser parts of `server.mjs`, `stage.mjs`, `app.mjs`, `dmx-client.mjs`, `index.html`, `style.css`, `scene.json` and `test/relay.test.mjs` |
| Theory Lab, with the Look stack and the garage show | `theorylab/` |
| Mockups of the eight views | `mockups/` |
| APC mini mk2 prototypes | `research/386-apc-midi/` |
| UI specification and catalog | `ui/src/controls`, `ui/src/catalog`, `ui/src/controls.test.mjs`, `ui/src/catalog.test.mjs`, `e2e/press.spec.ts`. `machines.ts` and `situations.ts` are now in `ui/src/kit`. |
| WASM engine, simulation, TLA+ model, contract suite | `crates/browser-engine`, `crates/simulation`, `model/`, `contract/` |
| Beat tracker and experiments | `crates/audio-in`, `spikes/`, `scripts/make-tempo-clicks.mjs` |
| Mutation tests, scorecard, cockpit, test reach, document generators | `scripts/mutants*.mjs`, `scripts/mutation*.mjs`, `scripts/test-reach*.mjs`, `scripts/*scorecard*.mjs`, `scripts/cockpit*.mjs`, `scripts/check-matrix*.mjs`, `scripts/*-doc.mjs`, `scripts/*inventory*.mjs`, `scripts/crate-reads.mjs`, `scripts/cargo-manifest.mjs`, `scripts/workflows/kill-mutants.js`, `stryker.config.mjs`, `.cargo/mutants.toml`, `lcov.info` |
| Rust tests that do not check DMX output or a file | `crates/*/tests`, the `#[cfg(test)]` modules in `crates/*/src` and `shell/src/main.rs`, `crates/outputs/tests/counting` |
| Visualizer relay, audience figures and prototype links | `research/rig-viz/server.mjs`, `dmx-client.mjs`, `rig.mjs`, `vendor/ws/`, `people.mjs`, `vendor/three/loaders/GLTFLoader.js`, `vendor/three/utils/`, `refs/live-desk.png`, and the tests in `research/rig-viz/test/` that start the relay or open the desks. The Renderpeople models were never in git: they are in `~/Desktop/projects/bossylights-removed-assets/renderpeople-models`. |
| Old documents, the old glossary and the old README | `docs/`, `DESIGN.md`, `GLOSSARY.md`, `PRODUCT.md`, `README.md`, `research/planning/`, `research/code-verification.md`, `research/simulation-testing.md`, `scripts/workflows/verify-live.js` |

When you remove a part, correct its row if a path is different.
