Close the small open points of the finished items. (one work item)

Use `@SMALL-REST` on each test. (D3, lead 24, 2026-12-23)

- One old frame can still go out first after a DMX USB Pro comes back, when the output thread stops inside `take` during a full loss, return and answer. The search in `crates/output-orders` shows this order of events. Repair it in the product, and take the exception out of the search.
- `recovery.rs` runs through every order of its events too, with the same rules.
- In the layout Outputs, Debug, Remove output and Add output keep their places when the state of an output changes.
- `@COVERED-WINDOW` macOS gives a window that is fully covered almost no processor time (A 219). Measure in the real app how long the desk needs to be current after another window covered it, at high load too. If the operator sees an old state or waits, repair it.
- `vite` is 8.3.7 or newer in both lock files, and `minimatch` and `qs` have their repaired versions.
- `@DARK-QUIT` When the desk quits normally, all outputs go dark first: the last frame of each output is the rig at rest in Blackout, as Remove output sends it, and not 0 on each channel. The engine waits until each device that is there took it, and a device that does not answer does not hold up the quit. A forced end cannot do this. New and Open send no dark frame. The rule "At a normal stop, the last frame of each device is dark" in `crates/output-orders` is then no known fault any more. The test presses quit in the UI and reads the last frame of a DDP device and of a DMX USB Pro. (owner, 2026-12-23: "Dark output is fine on quit")
- `@PAGE-TABS` With the region of the options open in a window of 1280 x 720, "Add page" covers a part of the tab "Page 2" in Execute. Each tab shows in full, or the tabs scroll. (seen in the picture of a test, 2026-12-23)
- `@SONG-READING` After a start, the Song list says "No phases" also for a song that the desk did not read yet. It must say that it still reads, as the fixture library does. (design review of SONG-DATA, 2026-12-23)
- `@CONTROLLER-LOAD` The thread of the MIDI controller reports no load. Each running part reports its load (DECISIONS.md, 2026-12-17). (merge of AUDIO-INPUT, 2026-12-23)
- `@UPDATE-DIMMER-CHANNEL` Update does not see a cue that gives the dimmer of a light as a channel value (`light_sources` in `crates/engine-server/src/update.rs`). Update offers this cue for a held intensity. (review of PROGRAMMER-REST, 2026-12-23)
- `@SELECT-OLD-SHOW` A press in a window that still shows the old show can select the fixture with the same number in the new show, because the request `Select` does not name its show, as Learn and Open copy do. (merge of CONTROLLERS, 2026-12-23)
- `@RECORD-RESULT-ALL` Record on the controller or in another window does not show the line "New cue stack" on the screen. The engine keeps the recorded cue stack, so that each window shows it. (merge of PROGRAMMER-REST, 2026-12-24)
- `@SONG-PRESS-WAY` The view Delay shows a gap in the way of a press on Play or PERFORM, because the graph has no line from Presses to the Song (`LINES` in `crates/projection/src/graph.rs`). (merge of ENGINE-VIEW, 2026-12-24)
- Comments and helpers of the tests still name the message Health, which is gone: `e2e/settled.ts`, `output-lamp.spec.ts`, `why-view.spec.ts`, `work-reserve.spec.ts` and `crates/engine-server/tests/common/mod.rs`. (merge of ENGINE-VIEW, 2026-12-24)
- `@STOP-PRESS-WAY` In the view Delay and in Last press, a press that ends a cue stack at once names no cue stack, because `changed_by` in `crates/engine/src/tick.rs` reads the state after the command. The open of another song has the same fault when it ends the show of the old song. (merge of PHASE-EDIT, 2026-12-24)
- `@EDIT-DELAY` In the view Delay, the way of an edit starts when the engine takes it, and not when the operator presses: `edit()` in `crates/engine-server/src/lib.rs` does not pass on the time of the press. (merge of PHASE-EDIT, 2026-12-24)
