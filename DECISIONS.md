# Decisions

The owner made these decisions in two interviews on 2026-12-09. `(Q n)` is a question of the first interview. `(M n)` is a question of the design interview for the cue model. A new decision of the owner replaces a line here.

This file has the standing rules: the rules for the work, the tests, the harness, the product and the text. The decisions for the features that open items build or name are in the topic files in `decisions/`. The harness gives an agent the lines of both places that its item names.

`(A n)` is a decision of an agent where the owner gave none. The highest mark at the split is A 155, so a new decision gets the next free number. A decision for a feature that is built and tested goes out of these files. Git keeps it: the last version with all lines is at commit 0ab74f5c.

A new decision for a feature goes into the topic file of its item. A new standing rule goes into this file.

## Topic files

- `decisions/model.md`: Fixtures, groups, cues, palettes and the programmer. Open items: RUST-TESTS-REPAIR, WHY-SOURCES, FX-ITEM, FX-2D, UNDO.
- `decisions/playback.md`: Cue stacks, priority and Execute. Open items: FADER-CHANNELS, FX-ITEM, FX-2D.
- `decisions/layout.md`: Layouts, views and the programmer layout. Open items: PROGRAMMER-LAYOUT, PROGRAMMER-CHANNELS, LAYOUT-WHY, WHY-SOURCES, FADER-CHANNELS, VISUALIZER, UNDO.
- `decisions/outputs-and-controller.md`: Outputs and the MIDI controller. Open items: APC-MINI, APC-PROGRAMMER, LAUNCHPAD.
- `decisions/engine-view.md`: The Engine view: records, health and rules. Open items: ENGINE-VIEW, REAL-DELAY, APP-BUNDLE (the session log).
- `decisions/fx.md`: FX. Open items: FX-ITEM, FX-2D, FX-LAYERS, FX-PREVIEW, FX-MOVE, HUE-SCRIPTS-RUN, AUDIO-SCRIPT-FIELDS, OLD-WORDS.
- `decisions/beat-audio-and-song.md`: Beat, audio and songs. Open items: BEAT-AUDIO, PORT-REFS, SONG-PLAY, SONG-FOLLOW, VDJ-DECKS.
- `decisions/visualizer-and-show-file.md`: Visualizer and show file. Open items: VISUALIZER, SHOW-FILE.
- `decisions/large-shows.md`: Work limit and large shows. Open items: LARGE-SHOWS.

## Rules

- One product: one coherent lighting desk. In function it is a clone of QLC+.
- Work on the elements that the operator sees and operates. Each feature works from end to end.
- Parts that do not serve the one product leave the repository.
- Only text that an operator or the owner reads directly follows ASD-STE100. Each thing has one precise name, the name that a lighting designer uses. (changed by the owner, 2026-12-22: "ASD-STE100 only for direct user facing text")
- A thin slice that works from end to end comes first, with its test. Then the feature and the test grow together.
- End-to-end and integration tests come first. Module tests at the public API of a crate are acceptable, with lower priority. No unit tests.
- A test checks the true change that the action must cause, not a fixed state that includes other things. It measures the state before, does the action, and checks the change: the delta or the relation, with no fixed absolute number. For example, a start can add 1 place to the queue; a test must not break for that. A test is wrong when a change in another feature can break it. (owner, 2026-12-11)
- A browser test has 5 minutes and an expect has 1 minute, set one time in `playwright.config.ts`. So a busy computer makes a run slower and does not fail it. No test sets a limit of its own, and none sets a limit of 0. `test.slow()` stays where it is. (owner, 2026-12-22: "Ia pprove 1 to 4, go"; this replaces the defaults of Playwright from 2026-12-19)
- A test waits for an event, a web-first assertion of Playwright, or the virtual clock. No test has a sleep or a poll with fixed steps (`expect.poll`, `toPass`, a Rust `sleep`). The engine state is an event: the `Changed` of an open connection. `scripts/check-timing.mjs` and `crates/engine-server/tests/test_waits/` refuse a new poll or sleep. (owner, 2026-12-19: "Tests should not have sleep or wait ... Hardcoded timings are seldom a good idea"; answer c6 of the test timing review: "Change all polls to events now")
- The fake DMX USB Pro of `crates/engine-server/tests/common/mod.rs` signals each message that it hears, and each stop, through one condition variable: a test waits with `heard_until`, and ends the idle fake port with `stop`. Its `ready_usb` has no event to wait for: the port thread of `DmxUsbPro` stores the answer of the widget and signals nobody. So it yields until the settings show, as `DmxUsbPro::open_virtual` does. A signal of the `outputs` crate would replace this yield. (A 181)
- The browser clock of a test stands still between the calls of the test. Only `clock.advance` moves it, together with the engine time. (owner, 2026-12-19, answer c1 of the test timing review: "Pause it, and lose() waits for the new connection as an event")
- Each time that a test gives to `clock.advance` comes from the data of the test: a fade time, a hold, a time of a requirement, or the frame period of the output. No fixed number and no fixed margin. (owner, 2026-12-19, answer c5 of the test timing review: "Change all now, in one item")
- `scripts/check-timing.mjs` refuses `clock.advance` with a number literal alone, or with a number literal as the margin of a `+` or a `-`, at the left or at the right, also in a group of parentheses that is only arithmetic. A factor, a divisor and a number inside a call are conversions of a time, and stay. A span that a requirement names, for example "advance 1 s" in a test of the clock, has a name. `framePeriod(engine)` of `e2e/api.ts` gives the frame period of the output: the longest period of its outputs, in whole milliseconds. A new output runs after its second frame, so a test that waits for "running" advances 2 frame periods. (A 180)
- `clock.advance` sends one request to the engine for the full span, and moves the browser clock by the span in one step. (owner, 2026-12-19, answer c3 of the test timing review: "One request for each advance")
- A deep end-to-end test stays one test, also when it needs `test.slow()`. Its time goes down by the removal of waste in the test helpers, not by a split. (owner, 2026-12-19, answer c4 of the test timing review: "Keep them deep")
- One harness lets a person or an agent develop and test the software quickly.
- All work is on `main`, in one checkout. No agent makes a worktree, a branch, a copy of the repository, or a target or session folder of its own. Scratch files go into `harness/out/`, and build output into the shared `target/`. Commit and push often. Each item of the plan is one commit. (owner, 2026-12-09 and 2026-12-12)
- Exception for the harness only: it can use reusable branches and worktrees in `<main>-roads/`, one item on each road. Two items run together only when they declare different screens and different files. Only `main` integrates and pushes, after a check of the combined tree. Failed work stays for repair. (owner, 2026-12-21)
- A batch: the lead builds up to 3 plan items at the same time, each in its own checkout in `<main>-roads/`, on a branch with the name of the folder. Each item has a test agent and a build agent, and each of them runs only the tests of its parts. The lead merges the items. Then one full check runs on the merged result, and only then `main` moves. The lead removes the build folders of a batch when it is on `main`. (owner, 2026-12-22: "Ia pprove 1 to 4, go")
- High load is normal. The desk can get slower under load, but it must not freeze. A step that stops for a long time is a fault to explain, and not a busy computer. The report of a test run shows the longest waits, with the Load of the engine and the state of the computer beside them. Read them after each full check. (owner, 2026-12-22: "Degradation under load can be expected, freezes should not happen")
- A test or a full check never waits for a free computer or for another project. It runs at once, as long as the computer is not overloaded. (owner, 2026-12-23: "You can awlays test, don't wait for others, or a fully free system. As long as its not overloaded") Our own test runs do not overload it: one test run at a time goes on, for all checkouts, through a queue. (owner, 2026-12-23: "does it even make sernse to run all tests at the same time, I would assume the overall overhead will make it much slower") Measured: with 4 runs, 75% of the processor time was overhead, and with 1 run 11%.
- The lead decides a small open point and records it as assumed (D3). Only a question that changes the scope goes to the owner. (owner, 2026-12-22: "Ia pprove 1 to 4, go")
- Standing rule: no hard numbers for non-functional requirements (time, speed, memory, a frame budget). The design is pure, efficient and direct, with few copies. Each running part, for example each running FX, reports its load, and profiling and measurement show where to optimize. A test asserts no absolute number for time, speed or memory. This changes each earlier decision that sets a budget in ms or a count for speed. (owner, 2026-12-17)
- The desk shows the real delay from a press to the DMX output, also while it still waits, and gives no verdict against a fixed limit. (owner, 2026-12-22, item REAL-DELAY)

## Product

- The user is a working operator: small clubs, mobile rigs, DJ sets. (Q1)
- Version 1 has all eight areas: patch, cue stacks with an editor, FX, Execute, channel faders with DMX monitor, output setup, MIDI controller with LED feedback, timeline. (Q2)
- The desk does the QLC+ jobs with a better model where one exists. (Q3)
- No import of QLC+ workspaces. (Q4)
- Version 1 runs on a macOS laptop. (Q5)
- The goal is to finish every item in the plan. No night, no first version and no other event orders the plan or closes it. The order is only technical: what other items wait for, and what is cheapest to build together. Autopilot is not in the plan. (owner, 2026-12-23: "Forget the night concept", "we want to finaih and do all"; Q41)
- The plan builds every intended feature, in its order. The item NIGHT-V1 is removed. (owner, 2026-12-22: "lets just build all intended features", "remove NIGHT-V1, we want to build everything that in the PLAN")
- The largest rig has up to 8 universes, with pixel strips. (Q7)
- One operator, plus one remote control later. No work on the code for many windows, except the separate Visualizer window of VISUALIZER. (Q48)
- Beam palettes and intensity palettes are not in version 1. (M8)
- No delay and no separate times for each attribute in version 1. (M9)
- No modes. The desk is always live. One Lock control protects the layout. (Q23)
- Keys only where an item names them, and each key is printed on its control. No second window, except the separate Visualizer window of VISUALIZER. (Q34, changed by owner answer orch19-k1, 2026-12-19)
- The design language of the Round 3 desk is final: its tokens, its components and its layout grammar of 8 rules (`theorylab/src/round3/RoundThree.jsx`). Each colour has one job: paper for the selection, the layout that shows and a tool that is on, pink for the programmer and a layout with a change that is not stored, red for Blackout, Remove and a refusal, green for an output that runs and for what the desk stored. A cue stack that plays fills its control with its own colour. The parts of the desk are components of the kit: the view head, the layout button, the selection button, the palette button and the cover of Arrange. (owner, 2026-12-14)
- Outputs: ENTTEC DMX USB Pro and DDP. No sACN. (Q35, Q42, follow-up) Art-Net and laser output are in the plan, with no place in the order yet: items ART-NET and LASER. This replaces "No Art-Net, no laser output in version 1". (owner, 2026-12-24: "artnet and laser output should go into the plan, not prioritized yet")
- App bundle: the desk ships as one macOS app bundle, built with `tauri build`, with the engine program inside as a Tauri sidecar (`bundle.externalBin`). One smoke test drives the real window with WebdriverIO and `@wdio/tauri-service`. The full suite stays on the debug builds. No RustRover configuration. (owner, 2026-12-19, item APP-BUNDLE)

## Words

- The UI uses the MagicQ words: Cue, Cue stack, Playback and FX. (M2, follow-up)
- All that you play is a cue stack. A cue stack with one cue replaces the scene. A cue stack with chase timing replaces the chaser. A cue stack with cue timing replaces the cue list. (M2, M3, follow-up)
- The words Look, Scene, Chaser, Cue list and Effect are not in the UI. (M2, follow-up)
- The view for the show is Execute. Its controls are Button and Fader. A button or a fader that plays a cue stack is a Playback. Pad is a control on a MIDI controller. (M2, follow-up)
- Fixture, Fixture type, Head, Attribute, Intensity, Grand Master, Priority, Visualizer: see `GLOSSARY.md`.
- Arrange, Region, Undo, Hide view and Remove layout are terms of the UI: see `GLOSSARY.md`. View is a term since desk layout round 1. (owner, 2026-12-14)
- Use the common verbs of engineering. A test that waits for an expected state that does not come "times out"; it does not "hang" ("hang" means a freeze). Do not use physical verbs, such as sit or hear, for abstract things. (owner, 2026-12-19)

## Repository

- The engine links the library aubio as it is. The owner's audio code is ported to Rust. (M26) Changed (owner, 2026-12-16): the comparison selected the Rust port of the analysis. No aubio C source and no `aubio-link` come into the repository. The licence decision of M26 stays, because the port has code from aubio (GPL-3.0-or-later).
- Specification, plan and work items are lean Markdown files in the repository. (Q49)
- Bossylights changes from the Apache-2.0 licence to the GPL-3.0 licence, because aubio has the GPL-3.0 licence. (M26)
- LedFx had the MIT licence until 2022-07-02 and has the GPL-3.0 licence after that date. Both licences are compatible with GPL-3.0-only. Thus the parts from LedFx in the audio code and the scripts can stay in Bossylights. (M26)
- Each file that has parts from LedFx keeps the LedFx copyright notice ("Copyright (c) 2018 Austin Hodges" and the LedFx contributors) and names its source. (M26)

## Harness

- An end-to-end test goes from a press in the real UI to the DMX values at the output. Each output has a debug mode that gives the values that it sends. (Q50)
- One list of operator workflows. Each workflow is one end-to-end test. A feature is done when its test passes. (Q52)
- Keep a Rust test when it checks DMX output or a file through a crate API. Remove the others. (Q53)
- Before a release, the owner does a rig check by hand with a real DMX interface and one fixture. (Q55)
- The agent that writes a test does not write the implementation. (Q56)
- No CI. The local harness is the gate. (Q57)
- An agent harness builds the plan with no person in the loop. A script selects each step, checks the work, runs the tests, commits and pushes. A worker does not start parallel agents, because they cost tokens. The lead can start them. The size of an item selects the model and the effort. (owner, 2026-12-09 and 2026-12-11; changed by the owner, 2026-12-22: "parallel agnets are fine")
- The end-to-end tests in `e2e/` use the garage rig. THEATRE-RIG adds a second, very different rig for the same tests, because a desk that is tested on one rig only can fit only that rig. The Rust module tests in `crates/*/tests` keep their own small fixtures. (Q58, owner, 2026-12-10; changed 2026-12-22)
- A test run gives a page with the text and the time of each step, and the DMX values of each step as a file, and a long run each night. A picture of each step comes only in a report run that a person asks for (`npm run test:e2e -- --pictures`). The full test run takes no step picture; a failed test keeps its picture. (Q59; changed by the owner, 2026-12-19, answer c2 of the test timing review: "Pictures only in a report run", note: "pictures only make sense if someone doe visually verify them.")
- A step of the test report is one action of the operator in the UI, on any page of the test: a click, a key, a text, a page load, or a page script that sends an input and gives no value. The report keeps the picture of the page of the step (in a report run only, Q59) and the DMX values at the next action, at the next page script, at the next command of the test, or at the end of the test. (A 4)
- The test report shows each step that has no picture with its text, its time and its changed channels, and the line "No picture in this run." in place of the picture. This is the line for a run with no pictures and for a step with a closed page. The line "The page is closed." is gone. (A 179)
- A change in a locked test that touches only a locator or a helper, and keeps each check, needs no question to the owner. The orchestrator gives it to the test agent and tells the owner. (owner, 2026-12-10)
- An agent runs only the tests of its item. The harness checks affected work on each edit. Unknown impact requires the full run. Use two or three full runs per active day. In roads mode, queue the exact merged increment for isolated mutation checks. Keep full and mutation results separate. Pending or failed checks block release. (owner, 2026-12-21; replaces the 2026-12-10 schedule)
- All workers are Claude: `roles` and `sizes` in `harness/config.json` name the models. (owner, 2026-12-22: "we do full claude now")
- A Sonnet agent works at the effort high or more. (owner, 2026-12-10)
- Each package gets a review of its behaviour and a review of its design with the skills `ousterhout-review` and `simplicity-review`, and a second agent tries to refute the findings about the design. (owner, 2026-12-23: "quality is very important, also adherence to Ousterhout and Grokking Simplicity") Opus plans, reviews and does the hard steps, and Sonnet does the mechanical steps and the check runs. (owner, 2026-12-23: "pararllelize on sonnet and plan verify on Opus")
- A slice of a parent with a scout report gets no scout step: it uses the report of its parent, also after the commits of earlier slices. (owner, 2026-12-18)
- A new scout session starts when the context of the scout passes `scoutContext` of `harness/config.json`, and a warm worker gets a new session when its context passes `workerContext` (owner, 2026-12-18). The scout keeps its notes. This changes the decision of one long scout session. A skip of the scout for small slices is not needed, because the plan gives no size small. (owner, 2026-12-11)
- A re-implementation improves the design and keeps the behavior. It changes no test: each end-to-end test and each Rust test passes with no edit. It comes after TEST-QUALITY and before the next feature. (owner, 2026-12-12)
- A re-implementation takes the same path as each other item: scout, size-item, write-tests, write-code, review. Its write-tests step only adds checks with its tag: a check of the repair that fails before the change, or the tag on the existing tests that prove the behavior. Each existing test passes with no edit. Its write-code step decides to reuse and refactor the existing code or to write it again from zero, by the larger benefit, and records this decision in `decisions` of its answer. Reason: LOCK-STATE, NOTE-PLAN and REFER-SHARE repaired faults that no test showed, and only the review said that the repair works. (owner, 2026-12-13)
- A change keeps the design order: output and beat clock, rig model, modifiers, frame mixer, programmer, palettes, show content, playback, then monitoring and show file. A later part must not change what an earlier one does. The briefs of the size, build and review steps give this order. (owner, 2026-12-12; changed 2026-12-22: the briefs have the order, because a fresh checkout has no axiomatic summary)
- A test of the repository checks code and the DMX values. It does not check the text of `DECISIONS.md`, `PLAN.md` or `PLAN-HISTORY.md`: a record or a handover entry is not a behaviour of the desk. A Rust check of a Rust test file is in the test target that compiles the file. A scan of a folder of tests is a module in each test target of the folder. So the gate runs a check when its file changes. A check of a product file (a source file, a manifest or an example) is a file read in a workflow spec, with no `cargo`: the gate runs a Rust test only when a test file of its target changes. (A 75)
- The handover limit of the orchestrator (in `harness/prompts/orchestrator.md`) follows the global rule "about 30% context". The old limit of 150k came from an estimate of cost with no measurement. (owner, 2026-12-13)
- A check of a layout in a test is semantic and checks readability: which view is in which region, the order and the neighbours of the regions, no view covers another view or the bar, and each text and control shows in full and can be read. A check compares no fixed number of pixels for a place or a size. (owner, 2026-12-15)
- The delta rule of line 13 applies to the workflow tests also. A test of a fixture option or of the reserve compares only the channels that the action changes, before and after, not each lit channel of the frame. (owner, 2026-12-15; review panel finding 7)
- The script answers "Yes" to the dialog "Switch model?" of Claude Code after it types `/model`. It answers no other question of a pane. (owner, 2026-12-15)
- The script ends the full process tree of a test run at its time limit (HANG-STOP). (owner, 2026-12-16; the limit of 30 minutes for a Playwright test went on 2026-12-19: the tests have the limits of Playwright)
- The text of the harness for the owner says "full test run" or "test run", not "gate" (RUN-WORDS). (owner, 2026-12-15)
- Fable does the hardest design tasks that need a long context. Counter reviews keep it honest: the skills `ousterhout-review`, `axiomatic-review` and `simplicity-review`, and Copilot panes with Gemini at effort xhigh and a context of 1M tokens. (owner, 2026-12-15)
- Standing rule: a re-implementation that must change a test, because its item text gives a decided value, loses the mark "(re-implementation)". (owner, 2026-12-12)
- Standing rule: a change of a locked test that touches only a locator or a helper, and keeps each check, needs no question: `change-locked-tests`. A change of a check, of an expected value or of a step of the operator still needs the owner. (owner, 2026-12-10) A check that keeps its matcher and expected value but reads the value in a new way goes to the review, not to the owner. (owner, 2026-12-22)
- Standing rule: an item that is blocked after its last try by a blocker in the code, with no question for the owner, gets `repair-code` once. (moved from `harness/prompts/orchestrator.md`, 2026-12-16)
- Mutation tests measure the tests, not each item. They run on the side from time to time, with no fixed hour: when no harness run is active, or by hand with `road-checks --once`. They cover the merged changes of the critical functions only: Blackout, the DMX output, and the show file. `mutants.crates` in `harness/config.json` names these functions. A mutant that survives becomes a work item for the test agent. It blocks a release, but no other work. A mutant that gives the same answer for each input goes into `.cargo/mutants.toml` with its reason, and the review checks the reason. (owner, 2026-12-22; replaces the mutation step of each item of 2026-12-18. D3: the list of critical functions.)
- Cargo never removes an old build. After an item is on `main`, and when no harness step runs, the harness removes `target/debug` of the main checkout and the `target/` folder of each road that has no item. A folder that a program, a build or a test run uses stays until the next time, and `target/release` always stays. There is no limit for a size. (owner, 2026-12-22)
- A push that changes only files in `plan/` runs only the tests of the plan (`planGate` in `harness/config.json`). A push that changes `DECISIONS.md` or `harness/` still runs all harness tests. (owner, 2026-12-22)
- An instruction has one place. A worker gets its role, its item, and only the decisions and the glossary terms that the item uses. The handover is for the lead only. (owner, 2026-12-22: "harmonize and minimize instructions to remove token bloat and increase focus")
- Each crate has its own unmodified test run. The limit for a changed test run is twice that time, with the minimum of `cargo-mutants`. Build time is separate. Only a new result in the current report extends the limit for a batch. A timeout gives no proof that a test caught a change. The test or review agent sees each timeout. (owner, 2026-12-21)
- A test checks each required event at the first step that proves the result. Use virtual time, the commands admitted before the step and the receipt of the output. A repeated DMX value does not prove a stall. Machine speed does not decide whether a frame is correct. A live reading uses the time since the first outstanding deadline, even before the next frame arrives. (owner, 2026-12-21)
- The mutation run can omit a function that serves only to coordinate tests. Require both its exact file and function in `mutants.coordination` and a direct `#[cfg(feature = "test-support")]` on the whole function. Log these changes separately. Keep ordinary code, its calls, functions with mixed uses and DMX readback checks. Keep the full test run. (owner, 2026-12-21)
- Check the real file when the normal writer finishes its pending work. An observation must not cause a save. A failed or skipped save also ends the wait. Keep the test signal out of normal builds. (owner, 2026-12-21)
- Use Cargo for the full test run. The mutation step can use nextest to run the changed Rust test targets first. Keep all other targets. Do this only by explicit selection, when nextest is available and the crate has no documentation tests. A missing or invalid failure result needs a new check with Cargo. (owner, 2026-12-21. D3 for nextest.)
- Standing rule: the owner reviews behavior, not prose or written choices. Use the real product first. Otherwise, give the owner an interactive simulation. Let the owner act, see the result at once and compare or rate versions directly. Use only terms from the product UI. The strongest evidence is the owner's approval of behavior in the real product. Record what the owner tried and approved. A simulation cannot establish approval of the real product. See “Owner review” in `AGENTS.md`. (owner, 2026-12-21)
- Standing rule: each question to the owner has a free-text answer as a valid option. On the owner page, each card offers a free-text answer, and a note with no option chosen is a valid answer. The orchestrator applies it as the answer. (owner, 2026-12-19: "from now on, always have a free-text answers also as valid options")
- The full test run runs clippy on the workspace, and a warning fails it. A warning gets a repair in the code, not a new `allow` (https://doc.rust-lang.org/clippy/usage.html). (owner, 2026-12-19, card orch19-q1: "clippy, but I want the warnings addressed")
- The on-demand mutation run uses the defaults of cargo-mutants and StrykerJS: copies of the repository in temp folders and many mutants at the same time. This is an exception to the one-checkout rule of AGENTS.md for this run only. The mutation step of each item stays. (owner, 2026-12-19)
- Standing rule: the orchestrator may always stop a Bossylights engine process (`bossylights-engine`), for example one that holds the engine slot or a port that a test run needs. It says in its report which process it stopped and why. (owner, 2026-12-19)

## Not decided

- None.
