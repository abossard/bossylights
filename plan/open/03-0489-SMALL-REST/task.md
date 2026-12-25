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
- `@FX-REFER-COUNT` When 2 cues refer to the same cue stack and the next one has a Fade in, Go counts the FX of this cue stack 2 times, and the desk can refuse it too early. (read in the code, merge of MOVEMENT-FX, 2026-12-24)
- `@FX-SONG-PLACES` The show of a song holds the most FX places that its phases need together, also in a phase with no FX. So a press on a cue stack can get "8 FX run at the same time" too early. (read in the code, merge of MOVEMENT-FX, 2026-12-24)
- `@KEEP-AWAKE` The Mac can go to sleep during a show, and then the outputs stop. The engine keeps the Mac awake while an output runs, also with the window closed, and lets it sleep again when no output runs. No code does this today. (D3, study of DOCTOR, 2026-12-24)
- `@SESSION-LOG-DISK` When the disk refuses the file while the session log runs, the engine counts the lost lines, but the tab Session log still shows the choice as on until the next choice. (merge of SESSION-LOG, 2026-12-24)
- `@FX-LOAD-UNIT` The load below the FX preview is in ns with 6 digits, for example "Median 278528 ns". The view Engine shows the same load in µs. Both use µs. (merge of SCRIPT-FX, 2026-12-25)
- `@FX-MISSED-LOG` The missed frames of a script show only at the FX preview, and not in `GET /load` and the session log. (merge of SCRIPT-FX, 2026-12-25)
- The build folder of one checkout has 20 to 60 GB, and the disk was 98% full on 2026-12-25. Measure the size and the time of a clean build with `debug = false` for the packages of others (`[profile.dev.package."*"]`, https://doc.rust-lang.org/cargo/guide/build-performance.html), and keep it if it helps.
- Update to Rust 1.101 in a step of its own: clippy has new warnings, and we deny warnings. Run the Rust tests one time with `--release` too: a test with fixed numbers can fail only there. (2026-12-25)
- `@EXECUTE-NAMES` The names in the small cells of Execute and the height of its palette buttons wait for an answer of the owner to 2 pictures. (UI-EXECUTE, 2026-12-25)
- `@UNDO-GONE` Undo in the line under the bar gives no reason when the engine is gone (`Arrange.tsx`). It looks ready while the desk is not connected. (merge of UI-EXECUTE, 2026-12-25)
- `@ENGINE-TITLE` No test covers a new line in the title of the view Engine, for example Records lost, that must move no part. (UI-EXECUTE, 2026-12-25)
- The design tool: a started project gets no new version by command, only by a copy of 5 files. A second start copies them and keeps the catalog and the baseline. (DESIGN-KIT, 2026-12-25)
- The design tool: the key `enum` does not find `s == Some(Stage::Hot)` and `[Stage::Hot, Stage::Warm].contains(&s)`. Widen the shapes in `asksFor` and plant a fault for each form. (DESIGN-KIT, 2026-12-25)
- `@TAKE-LEVEL` A cue stack of a take with the priority level High goes over a Normal one that the hand had above it in the pass. Live it was the other way. (RECORD-LIVE, 2026-12-25)
- `@TAKE-MOVE` A movement FX of a take also moves a position that the hand has over it. Live it does not. (RECORD-LIVE, 2026-12-25)
- `@TAKE-RELEASE` When the hand releases a value on some of the lights of a palette of the take, live gives the palette back there, and the new take gives no value up to the next action. It is read in the code and not tried. (RECORD-LIVE, 2026-12-25)
- `@TAKE-IN-VIEW` In the layout Song at 1280 x 800 the rows of a new take are below the visible part, and nothing on the screen says so. (merge of RECORD-LIVE, 2026-12-25)
- `@TAKE-EDIT-FX` An edit of a take while it plays can give its cue stacks other places, and then a script starts again and is dark for 1 frame. It is read in the code and not tried. (merge of RECORD-LIVE, 2026-12-25)
