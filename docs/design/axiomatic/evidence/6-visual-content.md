# #6 Visual show content: evidence

This file uses branch `main` at d3472e86. The items come from `docs/design/axiomatic/items.json`.
Paths are relative to the repository root. Lab paths are in `simulation/`.

The test runs are in [Runs](#runs) at the end.

## #6.R1 Create reusable visual content

### Symptoms: closed issues and review comments
- #170 "Found and fixed: a saved sequence that could never start (the save and start work bounds differed), a v4 show file with no test, a leaked replacement plan" (https://github.com/abossard/bossylights/issues/170#issuecomment-7027868135)  -> "The saved show can fail to open". The saved content is not usable. Closed as completed.
- #171 "found and fixed: valid v5 shows that failed to open (both)" (https://github.com/abossard/bossylights/issues/171#issuecomment-7030147235)  -> "The saved show can fail to open". Closed as completed.
- #166 "Reproduced and fixed with a failing row first: press behind prepare, PutStep over the file cap, Stop losing a step, refused edit writing the file" (https://github.com/abossard/bossylights/issues/166#issuecomment-7016677910)  -> The product did not keep the content. A refused edit changed the file.
- #147 "each round found real defects the green suites missed (a saved sequence that could never start, valid shows that could not open, invented UI limits)" (https://github.com/abossard/bossylights/issues/147#issuecomment-7033148885)  -> The same symptom. This comment is a summary.
- #141 "red `Default=\"200\"`, only intensity set: `[255,0,0,0]`, spec rank 3 wants `[255,200,0,0]`" (https://github.com/abossard/bossylights/issues/141#issuecomment-7006297787)  -> "The fixture can show the wrong color".
- #250 "a brightness command moves fog and haze today (Hz-200 Haze, Generic Smoke pump: 128 at half)" (https://github.com/abossard/bossylights/issues/250#issuecomment-7138101333)  -> "wrong ... light function". The correction is in #295.

### Theory Lab
- E05: "| E05 | Look library and connections | D/E | Exact | Put one look in two groups. Delete one group. Assert that the look and the other membership remain. Assert that used-by links follow references. [#64] [#224] [#233] |" (`TRACEABILITY.md:82`)
- E01: "| E01 | Steps and programmer | B engine/D editor/E | Exact | save a colour-only step; assert it changes colour but offers nothing for position, and distinguish absent, black and zero. ... |" (`TRACEABILITY.md:78`)
- G01: "| G01 | Show representation | B current shape/E | Exact | serialize outputs, pinned fixture modes, groups, looks and rules; reopen without the fixture library and assert equivalent project data. The proposed future shape is not the current file shape. ... |" (`TRACEABILITY.md:110`)
- The lab makes its looks in code, not with an operator command: `createDemoState` (`src/engine/demo-show.js:212-223`). A search found no create command like `PutStep` in `src/engine/commands.js`.

### Product today
- The kinds of look: `pub enum Definition { Step(AuthoredStep), Sequence(Sequence), Pattern(Pattern) }` (`crates/engine-core/src/api.rs:384-388`).
- Commands: `PutStep`, `PutSequence`, `PutPattern` (`crates/engine-core/src/project.rs:377-393`); `LookCommand::Put(SavedLook)` (`crates/engine-core/src/playback.rs:38`).
- The look graph, and edits that compile on a thread that is not the tick thread: `crates/looks/src/lib.rs:1-2` "The saved look graph and its immutable playback plans. Edits compile off the tick thread."
- Test: `crates/engine-server/tests/saved_step_at_manual.rs:123`, `a_saved_red_step_plays_255_0_0_releases_and_replays_after_a_restart`. The test also asserts the answer for a look whose target is not patched: `{"Refused": {"reason": "NotPatched"}}` (`:156-164`).
- Test: `crates/looks/src/lib.rs:346`, `an_invalid_edit_is_refused_as_a_whole`; `:460`, `a_plan_is_refused_one_byte_past_its_room`.
- On the wire (assertion, fake DMX USB Pro, Generic RGB at 1:37): after `PutStep` red and `StartLook`, the test asserts `until_dmx(&heard, [255, 0, 0])` (`saved_step_at_manual.rs:173`). After a restart from the file, a new `StartLook` gives `[255, 0, 0]` (`:203`).

### Facts for the range
- There are 3 kinds of look: Step, Sequence, Pattern (`api.rs:384-388`).
- `LOOKS = 1024` saved looks (`crates/engine-core/src/playback.rs:29`).
- `PLAN_BYTES = 64 * 1024 * 1024` bytes of storage for compiled plans, for each revision (`crates/looks/src/compile.rs:33`).
- `WORK_LIMIT = 65_536` play visits in each wake (`compile.rs:17`).
- Sequences in sequences: the test name is "a_shared_subgraph_cannot_hide_a_path_past_eight_looks" (`crates/looks/src/lib.rs:445`). The depth is 8.

## #6.R2 Edit reusable visual content

### Symptoms: closed issues and review comments
- #190 "A scripted bulk client is refused often, and the reason `WorkLimit` is misleading (it reads as \"look too big\"). Release build: 10 000 tiny `PutStep` renames, 3 428 refused." (original body, https://github.com/abossard/bossylights/issues/190)  -> "A valid change can show a misleading failure". Closed as NOT_PLANNED.
- #166 "Server retries a stale prepare 3 times, then answers `Stale` | a press racing an edit should not bounce to the client" (https://github.com/abossard/bossylights/issues/166#issuecomment-7014421814)  -> The same symptom.
- #151 "the whole set light is refused `QueueFull`, though each light is valid" (original body, https://github.com/abossard/bossylights/issues/151)  -> The same symptom. Closed as completed.
- #167 "Kept look lights the wrong fixture | Fixed. Red first: unpatching A under a kept play, after its look moved to B, was admitted." (https://github.com/abossard/bossylights/issues/167#issuecomment-7020062901)  -> The product did not keep the edit in all places.
- #368 "Any reachable peer can open a control channel without proof that it is the local app." (original body, https://github.com/abossard/bossylights/issues/368)  -> "a request to change visual content without permission". The correction is PR #448.
- #406 "`Lock` vs look edits | Decision 21 (`ui/src/controls/spec.ts:235-248`) keeps look edits allowed while `Lock` protects presses | `docs/design/effects.md:291, 336` refuses `PutLook` with `Locked`" (original body, https://github.com/abossard/bossylights/issues/406)  -> There is no decision on the permission rule for edits. Closed as NOT_PLANNED.

### Theory Lab
- E05 and E03: "| E03 | Sequences | B/E | Exact | Sample red, then half red and half blue, then blue. Include a gap that reveals the lower source. Reject a reference cycle atomically. ... |" (`TRACEABILITY.md:80`)
- Edit commands: `SetLookValues` (`src/engine/commands.js:479-514`), `SetCurveKnot` (`:596-645`).
- Tests: `tests/look-stack.test.js:344` "look target edits preserve every other authored value"; `e2e/garage-show.spec.js:116` "a look edit changes actual garage pixels without hiding show transport".

### Product today
- A new revision with shared plans: `crates/looks/src/lib.rs:2` "A new revision shares every plan outside the edited look's parent chain."
- Test: `crates/engine-server/tests/linked_sequences.rs:97`, `a_linked_transition_manual_release_and_a_shared_edit_reach_the_wire`.
- On the wire (assertions, one pixel on DMX): parents 6 and 7 both use look 1. The test edits look 1 with `step(1, YELLOW)`. Then it asserts `shows(... at(3150), YELLOW) // parent 7, still in item two` and `shows(... at(3570), YELLOW) // parent 6 read the edit too` (`linked_sequences.rs:154-158`).
- Refused edits change nothing: `refused_graph_edits_keep_the_authored_looks_the_play_and_its_dmx` (`linked_sequences.rs:197`). The test asserts these reasons: `LookCycle`, `WrongLookKind`, `WorkLimit`, `InvalidTiming`, `NotACommand` (`:213-224`). It also asserts `assert_eq!(after["looks"], before["looks"], "case {i}")` (`:233`).
- The engine can refuse fast valid edits: `tiny_edits_leave_room_to_release_at_the_history_limit` (`linked_sequences.rs:479`). The test sends `0..=engine::QUEUE` renames in a loop. It expects `{"Refused":{"reason":"WorkLimit"}}` or `QueueFull` (`:490-498`): `assert!(refused, "tiny edits also need a finite revision count")` (`:509`). This is the #190 symptom. The design keeps it.
- Permission: only the app pages can open the WebSocket. `crates/engine-server/src/lib.rs:23-24` "The WebSocket commands the lights, so only the pages in `WINDOWS` and `UI` may open it, and clients that are no web page (they send no `Origin`). Any other page gets 403." Test `only_the_app_and_the_dev_ui_may_open_the_api` (`crates/engine-server/tests/api.rs:893`).
- Lock for look edits: a search found none in the engine. A search for `Locked` in `crates/engine-core/src/model/failure.rs` found no result.

### Facts for the range
- `QUEUE = 256` command places (`crates/engine/src/lib.rs:106`).
- #190: of 10 000 renames, the engine refused 3 428 (release build).
- The edit limits are the same as in R1: `LOOKS 1024`, `PLAN_BYTES 64 MiB`, `WORK_LIMIT 65_536`.

## #6.R3 Choose one value for each light setting

### Symptoms: closed issues and review comments
- #359 "Owner, 27 Nov (in chat to the lead, answering finding 3.01 of #349): \"last pressed, yes, but configurable last, HTP and LTP per channel\"" and "docs/design/who-wins.md rule 3 says first: fix the doc" (original body, https://github.com/abossard/bossylights/issues/359)  -> "The screen, controls, and light can use different control rules". Closed as NOT_PLANNED.
- #406 "`crates/engine/src/tick.rs:610-614, 686-694` bulk-overwrites `Flags::HIGHEST` on `table.dimmers()` on every patch swap" / "Patching any light clobbers per-channel overrides and skips dimmerless LEDs" (original body, https://github.com/abossard/bossylights/issues/406)  -> The same symptom.
- #179 "Channels 7 and 8 should read `24, 64` in either start order. They read `0, 64` or `24, 0`" (original body, https://github.com/abossard/bossylights/issues/179)  -> With several controls, the wrong one wins. Closed as completed.
- #358 "the Rig gives it Follows::NONE, Ties::Latest and Change::Jump because the fixture type is Laser. Expected a dimmer's rules: follows Master and Blackout, highest, fades." (original body, https://github.com/abossard/bossylights/issues/358)  -> One fixture gets the wrong rule. Closed as NOT_PLANNED.
- #634 "At patch, DDP sent `80 80 00 10`. Query showed `00 00 00 00` at the same addresses." (https://github.com/abossard/bossylights/issues/634#issuecomment-7404809808)  -> "The screen ... and light can use different" values. The correction is on branch `wip/634`, not on `main`.
- #72 "The channel view names the winner with these rules, so a setting change is visible there at once." (original body, https://github.com/abossard/bossylights/issues/72)  -> This is the expected result.

### Theory Lab
- D01: "| D01 | Rank | B/E | Exact | offer blue Autopilot, green Show and red Manual to one channel; release each higher contribution and assert red -> green -> blue. Same-instant ties are unresolved below. [#72] [#167] [#250] [#359] |" (`TRACEABILITY.md:63`)
- D02: "| D02 | Latest/highest | B/E | Exact | at equal rank, switch a dimmer from latest to highest; on a reverse dimmer with dark 255, assert value 0 is brighter than 128. [#30] [#251] [#523] |" (`TRACEABILITY.md:64`)
- D10: "| D10 | Explain | D/E | Exact | A raw hold covers two offers. Check that the winner, source, and modifiers reproduce the output byte. [#203] [#252] [#278] [#634] |" (`TRACEABILITY.md:72`)
- Contradiction row: "**Equal-start ties:** the written table says first in. The owner-answer issue says last request." (`TRACEABILITY.md:141`)
- Code: `const RANK = Object.freeze({ autopilot: 0, show: 1, manual: 2, });` (`src/engine/channel.js:1-5`). `selectOffer` (`:44-67`): the tie score is `candidate.startedAt - winner.startedAt`. For `"highest"`, the tie score is the distance from `dark` (`:59-62`). When two offers start at the same time, the first offer that the lab collected stays (`:64`).
- After the mix, `modifyValue` (`src/engine/frame.js:198-214`) applies Master and virtual levels, then Identify, then Blackout.
- Tests: `tests/core.test.js:106` "Manual wins a channel before newer lower ranks", `:113` "latest breaks an equal-rank tie", `:120` "highest breaks an equal-rank tie when the channel says highest", `:131` "a gap offers nothing and the next lower source can show through"; `tests/frame.test.js:58` "rank is resolved per channel, not per look".

### Product today
- One place: `crates/engine-core/src/mix.rs:1-3` "Who wins: the one place that decides between two values for one channel ... Nothing else compares or overrides a level. Each channel is won on its own."
- Rule: `fn takes` (`mix.rs:273-286`) compares the rank first, then `highest && bright != over`, then `wins(new.order, held.order)`. `pub const fn wins(order: u64, over: u64) -> bool { order > over }` (`mix.rs:55-57`): with an equal order, the offer that came first stays.
- Ranks: `enum Rank { Autopilot, Show, #[default] Manual }` (`crates/engine-core/src/playback.rs:78-83`).
- Each channel has a Highest flag. `SetMixRules.brightness` sets it on dimmers: `Channels::highest` (`crates/engine-core/src/channel.rs:333-345`). The engine calls it at `crates/engine/src/tick.rs:627` and `:705`.
- After the winner, the engine changes the same bytes in place: raw holds, then Master and virtual dimmers, then Blackout (`Channels::apply_winners`, `channel.rs:363-437`). `engine_core::frame` calls it (`crates/engine-core/src/lib.rs:892-906`).
- Design: `docs/design/who-wins.md:25-28` has rules 2 to 5. `:125` says "one rule table inside the Mixer (`engine-core`). No screen and no other module decides between two values for the same channel".
- Unit tests: `mix.rs:1019` `the_offer_table_row_by_row_in_both_orders`; `:1245` `a_source_wins_over_an_earlier_start_only`; `:317` `rows_1_and_2_decide_each_channel`.
- Wire test: `crates/engine-server/tests/scenarios/wire/who_wins_on_the_wire.rs:218`, `rank_stop_and_release_decide_each_light_on_dmx`.
- On the wire (assertions, fake DMX USB Pro, PAR 1 at 1:1, PAR 2 at 1:4, bytes 1 to 6): Autopilot blue gives `until_dmx(&heard, BLUE, BLUE)`. Show green gives `GREEN, BLUE`. Manual red gives `RED, BLUE`. A release of Manual gives `GREEN, BLUE`. A release of Show gives `BLUE, BLUE` (`who_wins_on_the_wire.rs:230-249`). In the reverse start order, the result is still `RED, BLUE` (`:251-253`). `BLUE = [0, 0, 255]`, `GREEN = [0, 255, 0]`, `RED = [255, 0, 0]` (`:20-22`).
- Highest on the wire: two Show plays are on the PAR 2 dimmer (1:7), and the later play is dark. The result is `until_dimmer(&heard, 0)`. `rules("Highest", "Reveal")` gives `until_dimmer(&heard, 255)`. A change back to `Latest` gives `0` (`who_wins_on_the_wire.rs:300-306`).

### Readers of the mixed value ("one value per light setting")

The product keeps no separate mixed value. `apply_winners` writes Master and Blackout into the same `value` array (`channel.rs:363-437`). `Channels::values()` (`channel.rs:282-285`) is the only exit.

| Reader | Product reads | Code | Lab reads |
|---|---|---|---|
| Master (#5.R5f) | the winner word, in place, before the frame goes out: `scale(value, dark, flags.fades(), *by)` | `channel.rs:429-436`; level `modifiers(state)` `crates/engine-core/src/lib.rs:910-918`. Wire: `crates/engine-server/tests/patch/channel_ranges.rs:9`, dimmer 200 to 100 at `SetMaster 128` | `modifyValue` / `applyModifiers` `src/engine/frame.js:198-214`, `src/engine/channel.js:27-39` |
| Blackout (#5.R4) | the same pass, after Master: `if blackout && follows.has(Follows::BLACKOUT) { dark }` | `channel.rs:429-430`; holders `crates/engine/src/blackout.rs:1-14`. Wire: `channel_ranges.rs:24-30`, `who_wins_on_the_wire.rs:270-275` | `frame.js:207-212`, `frame.js:230-232` |
| Outputs (the wire) | `self.channels.values()`, given to each lane | `crates/engine/src/tick.rs:861-866` | `src/outputs/*` |
| Physical control pick-up (#8.R5) | A search found none. The search used `pickup`, `pick_up`, `pick-up`, `catch` in `crates/` and `ui/src`. The Console row `SetMaster` is a catalog row (`ui/src/controls/rows/console.ts:254-257`) | none | none: H06 "Proposed/R \| Reduced" (`TRACEABILITY.md:126`). There is no code and no test |
| Restore after restart (#3.R9) | none. The show file does not save these: "Plays, grabs, holds, Identify, tap tempo, Blackout \| live state \| idle" and "Master and virtual dimmer levels \| live state \| full" (`docs/design/show-file-format.md:285-286`). Test: after a restart, `until_dmx(&heard, [0, 0, 0])` and `"/state/plays", &json!([])` (`saved_step_at_manual.rs:196-198`) | none | the lab imports the whole snapshot, and `performance` does not change (`src/state/store.js:112-175`). G04 "Reduced" (`TRACEABILITY.md:113`) |
| UI display | It does not show the mixed value. `Picture.universes` is `now.snapshot.universes()` (`crates/engine-server/src/lib.rs:1675`), which returns `self.held`: "The held levels of the engine's universes." (`crates/engine/src/snapshot.rs:127-131`). `held` contains the raw channel holds (`crates/engine/src/tick.rs:1008-1011`). The mixed frame gets to the snapshot only with `#[cfg(feature = "test-support")]` (`snapshot.rs:21-23`). No `.tsx` file reads `universes`. The UI shows `state.plays` for each pad (`ui/src/PlaybackControls.tsx:143`) and `state.blackout` (`:113`) | #634 is open on `wip/634` | Look Stack "Final raw value" is `frame.values[selectedChannel]`, after Master, Identify, Blackout (`src/components/LookStack.jsx:41-43, 99-105`) |

### Facts for the range
- There are 3 ranks. `SOURCES = 1024` entries: `PLAYS = 32`, then `GRABS = 992` (`mix.rs:61-64`, `playback.rs:26`).
- A tie between equal offers goes to the latest start. At an equal instant, the first offer stays (`mix.rs:55-57`). The owner's words in #359 ask for "last" and "configurable last, HTP and LTP per channel". The lab also keeps the first offer (`channel.js:64`).
- Highest compares the distance from `dark`. On a pair, it uses 16 bits (`mix.rs:9`).
- `MODIFIERS = 8`, `MASTER = 0`, `BLACKOUT = 1` (`channel.rs:65-69`).
- Master rounds the value: `round(200 x 128 / 255)` = 100 (`channel_ranges.rs:26`). Lab D06: 179 goes to 90 at 128.
- The UI does not show the mixed byte on `main`. #634: the wire has `80 80 00 10`, and the picture has `00 00 00 00`.

## #6.R4 Start visual content at a selected musical time

### Symptoms: closed issues and review comments
- #260 "A Beat or Bar press stamped just before a boundary, but pushed after the tick counted its commands, is applied in the next wake." / "The look starts a whole beat or bar late." (original body K1, https://github.com/abossard/bossylights/issues/260)  -> The content starts at the wrong beat.
- #260 "Open: K1 (a beat press starting late), waiting for the owner's answer on where a late press starts (at the beat or when the engine saw it)." (https://github.com/abossard/bossylights/issues/260#issuecomment-7072375891)  -> There is no decision on K1.
- #403 "Tap #1 jumps the beat phase and switches `Source::Feed -> OneTap`, locking out VirtualDJ until the user hits a 28 px `from Tap` chip" (original body, https://github.com/abossard/bossylights/issues/403)  -> "The beat position can move. The previous musical clock can lose control." Closed as NOT_PLANNED.
- #403 "Tap 1 moves the beat while VirtualDJ sets the beat | True." (https://github.com/abossard/bossylights/issues/403#issuecomment-7351676454)  -> The same symptom. The comment confirms it from the code.
- #169 "change on a crossing skips a bar / tap one beat early" (https://github.com/abossard/bossylights/issues/169#issuecomment-7024328206)  -> The beat position moves. Closed as completed.
- #241 "one new (a crossing before a tap lapse started a look 12 ms late)" (https://github.com/abossard/bossylights/issues/241#issuecomment-7058231729)  -> A clock change moves the start.
- #626: there is no user symptom. The original body: "`no_alloc.rs:586`: `assert!(launched, \"no play waiting for a beat launched\")`" and "on a slow runner the test can end before the beat" (https://github.com/abossard/bossylights/issues/626). The correction, PR #661, is OPEN ("The test uses a stepped clock for the beat check. The wall-clock workload and the product code do not change.").

### Theory Lab
- B02: "| B02 | Beat/bar launch | B/E | Exact | request a play between beats; assert Waiting until the next boundary and Playing on that boundary, without retroactively changing an emitted frame. [#73] [#169] |" (`TRACEABILITY.md:29`)
- B01: "| B01 | Tap clock | B/E | Exact | Two taps at 0 and 750 ms set 80 BPM. A bounce under 200 ms does not change tempo. [#45] [#169] [#241] |" (`TRACEABILITY.md:28`)
- B03: "| B03 | Ordered tempo feeds | D/E | Exact | `[Audio, Tap]`, loss and recovery; assert driver and phase transitions, plus refusal of a repeated feed. [#216] [#242] [#243] |" (`TRACEABILITY.md:30`)
- Boundary: `command.launch === "bar" ? Math.ceil((performance.beat + 0.000_001) / 4) * 4 : command.launch === "beat" ? Math.ceil(performance.beat + 0.000_001) : performance.beat` (`src/engine/commands.js:55-61`). Waiting: `state: launchBeat > performance.beat ? "waiting" : "playing"` (`:68`).
- Tests: `tests/commands.test.js:74` "a beat launch waits without contributing early" (beat 2.25 gives launchBeat 3); `tests/demo-show.test.js:152` "queued launches phase at the requested beat and can be cancelled by id"; `tests/timecode.test.js:23` "tap tempo ignores a bounce under 200 milliseconds".

### Product today
- `pub enum When { Now, Beat, Bar }` (`crates/engine-core/src/clock.rs:225-230`).
- `Clock::next` (`clock.rs:577-584`): `When::Bar => Some(beat.div_ceil(BEATS_PER_BAR).saturating_mul(BEATS_PER_BAR))`. `first_beat` (`:588-593`): if the grid is exactly on a beat, that beat counts. If not, the next beat counts.
- `Plays::start` (`crates/engine-core/src/playback.rs:185-208`): "A beat the grid already reached plays at once, from the frame `now`." `Plays::launch` (`:213-230`): a play that waits starts "at its crossing".
- A press that the engine sees late (#260 K1): test `a_beat_press_sent_before_the_beat_but_seen_after_plays_from_that_frame` (`crates/engine-server/tests/launch_on_beat.rs:324`). The client sends the press at 499, the beat is at 500, and the cut is the wake at 501: "green from its frame on, counting from 560, not from 500" (`:338-342`).
- UI: `export type When = "Now" | "Beat" | "Bar";` (`ui/src/engine-api.ts:221`). The pad sends `{ StartLook: { look: props.look.look, rank: "Manual" } }` with no `when` (`ui/src/PlaybackControls.tsx:168`). A search found no Beat or Bar control in `ui/src` (the search used `"Beat"`, `"Bar"`, `when:`).
- Test: `launch_on_beat.rs:289` `taps_set_the_tempo_and_launches_land_on_the_tapped_and_the_fed_beat`; `:350` `a_bar_waits_two_crossings_in_one_wake_start_in_order_and_a_tap_moves_one_once`; `:440` `a_stop_cancels_a_waiting_play_and_frees_its_slot`; `:518` `a_feed_edit_off_the_beat_launches_on_the_beat_worked_out_from_it`.
- On the wire (assertions, fake DMX USB Pro at 44 Hz, PAR at 1:1, `RED = [255, 0, 0]`, `GREEN = [0, 255, 0]`, `BLUE = [0, 0, 255]`, `launch_on_beat.rs:21-23`): taps at 0 and 750 give 80 BPM. A request for green on `Beat` at 760 gives `shows(1475) == RED` and `shows(1500) == GREEN`. After `ReleaseTempo`, a request for blue on `Beat` at 1520 gives `shows(1975) == GREEN` and `shows(2000) == BLUE` (`launch_on_beat.rs:306-320`).

### Facts for the range
- `BEATS_PER_BAR = 4` is fixed (`clock.rs:46`). The lab also uses 4, fixed in the code.
- Tap: `BOUNCE = 200 ms`, `LAPSE = 2 s` (`clock.rs:52`, `:55`). The internal tempo is 30 to 300 BPM, and 124 at start (`clock.rs:56-71`). The lab limits it to 20 to 300 (`src/engine/clock.js:5-9`).
- `PLAYS = 32` plays at once, and this count includes the plays that wait (`playback.rs:26`). 32 plays that wait fill the slots: `{"Refused": {"reason": "PlayFull"}}` (`launch_on_beat.rs:466-474`).
- If the engine sees a press after its beat, the press starts at the frame that sees it, not at the beat. #260 K1 is still open, by the #260 comment.
- The frame period in the stepped tests is 20 ms ("Due frames every 20 ms", `docs/design/tempo-feeds.md:439`).

## #6.R5 End selected visual content

### Symptoms: closed issues and review comments
- #574 "the play of generation 1 stays `Playing`. Its plan is gone, and each channel of the look is at its rest" (original body, https://github.com/abossard/bossylights/issues/574)  -> "A late end action can stop newer content". The issue comes only from a read of the code. Closed as NOT_PLANNED.
- #169 "generation zero removing a sounding look" (https://github.com/abossard/bossylights/issues/169#issuecomment-7024681247)  -> A stale end stops newer content. The team corrected it.
- #169 "Cancelled wait holds a slot (PlayFull, LookInUse, no play shown)" (https://github.com/abossard/bossylights/issues/169#issuecomment-7023086737)  -> "The display can hide active content".
- #403 "Raw channel holds are omitted from the held count (`1 held` instead of 4), skipped by `Release all`, and reported on DMX as `\"nobody wants it\"` while outputting 255" (original body, https://github.com/abossard/bossylights/issues/403)  -> The display hides active content. An end action leaves it active.
- #416 "Latched pad switched off | its values stay until Release" (original body, https://github.com/abossard/bossylights/issues/416)  -> "An end action can leave old content active". The correction is PR #444.
- #401 "Holding Blackout or a running pad past 350 ms (or losing pointer focus on touch/trackpad) leaves it stuck on" (original body, https://github.com/abossard/bossylights/issues/401)  -> The same symptom. The correction is PR #408.
- #524 "`EndGrab` is accepted and takes the spare; `ReleaseAll` gets `Err(WorkLimit)`" (original body, https://github.com/abossard/bossylights/issues/524)  -> A release cannot end content. The correction is PR #594.

### Theory Lab
- D03: "| D03 | Pad gesture | B/E | Exact | short release before 350 ms latches; release at or after 350 ms ends the flash; cancellation leaves no new latch. Switching an on pad off reveals the lower source. [#231] [#356] [#401] [#416] |" (`TRACEABILITY.md:65`)
- D04: "| D04 | Hands and ownership | B partial/E | Exact | a fader remains held after finger-up until Release; a connection-owned flash ends when its connection drops. A newer grab replaces an older one without resurrecting it. [#235] [#351] [#416] [#574] |" (`TRACEABILITY.md:66`)
- H03: "| H03 | Shared visible state | B partial/E | Exact | two views subscribe to one model; a pad press updates both and the Running/Now view without shifting the reserved hold-notice line. ... |" (`TRACEABILITY.md:123`)
- Identity: `const id = \`play-${performance.nextId}\`;` (`src/engine/commands.js:54`). There is no generation.
- An end by id or by look: the `EndFlash` filter is `(command.playId ? play.id === command.playId : play.lookId === command.lookId)` (`commands.js:105-117`). An id that is gone changes nothing. But the command still returns `changed` and goes into the lab history (`src/state/store.js:33-41`).
- The bench pad ends by look: `{ type: "EndFlash", lookId: look.id }` (`src/components/RunPanel.jsx:546-548`). A late release there ends a newer flash of the same look.
- The garage pad has a guard in the UI: it ignores a release whose `interaction.token !== token` (`src/components/DemoPads.jsx:134-142`).
- Tests: `tests/demo-show.test.js:196` "same-look overlays keep exact play ownership and their original rank"; `tests/commands.test.js:53` "Stay keeps the sampled look until Release"; `:87` "Release removes Manual plays and held channel offers". No lab test sends an end for a removed or replaced play id.

### Product today
- Identity: `pub struct PlayId { pub slot: u8, pub generation: u32 }`: "An ended generation names nothing: a late finger-up cannot end the play that took its slot." (`crates/engine-core/src/playback.rs:97-106`).
- Tick: `Plays::release` ends a play only if `now.play == play` (`playback.rs:262-270`). `Plays::keep` does the same (`:247-259`).
- Front: `StopLook` acts only when `self.live(play)` is `Hold::Playing`. If not, the code is `Some(_) | None => {}` and `Begun::Queued` (`crates/engine/src/front.rs:1228-1247`). `EndFlash` acts only for `Rank::Manual` (`:1249-1257`). The engine accepts a late end, and the end changes nothing.
- End rules: `pub const fn stops(rank: Rank, rules: MixRules) -> End` (`crates/engine-core/src/mix.rs:41-46`). For Manual, a stop removes the play. For Show and Autopilot, a stop removes the play under `Reveal` and keeps it under `Stay`. Table: `mix.rs:15-23`, `docs/design/who-wins.md:84-93`.
- A stop cancels a play that waits (`playback.rs:7-9`, `:253`).
- Unit tests: `playback.rs:342` `a_play_ends_only_by_its_own_generation` (cases "its own", "an ended generation", "another slot"); `:363` `only_its_own_generation_keeps_a_play`; `mix.rs:1328` `a_stop_keeps_or_removes_by_rank_and_rules`.
- Wire test: `who_wins_on_the_wire.rs:218`. On the wire (assertions, PAR 1 at bytes 1 to 3): "an old finger-up after a restart ends nothing". The test runs `restarted = start(s, 3, "Manual")`, then `EndFlash {play: manual}` (the old one), then `EndFlash {play: show}` "Show: not a flash", then `then_shows(s, &heard, RED)`. `EndFlash {play: restarted}` gives `until_dmx(&heard, GREEN, BLUE)` (`who_wins_on_the_wire.rs:254-261`).
- Wire, an ended play: the test sends `ReleaseHold` two times: "an ended play: a harmless no-op" `json!("Accepted")`. The DMX stays `[0, 0, 0]` (`saved_step_at_manual.rs:180-186`).
- Wire, Stay and Reveal: `StopLook` of a Show play under `Stay` gives `"/state/plays/1/state" == "Kept"` and DMX `GREEN, BLUE`. Then `rules("Latest", "Reveal")` gives `BLUE, BLUE` (`who_wins_on_the_wire.rs:313-321`).
- Display: the pad lists its own plays from `state.plays` (`ui/src/PlaybackControls.tsx:143`). The plays in the Picture have a `state`: `Waiting`, `Playing`, `Kept` (`playback.rs:89-95`). A search found no single list of all active items in `ui/src`.

### Facts for the range
- `generation: u32`, slot `u8`, `PLAYS = 32` (`playback.rs:26`, `:103-104`). The engine never uses generation 0: `self.generation.wrapping_add(1).max(1)` (`front.rs:1188`).
- A new `StartLook` of the same look at the same rank takes the same slot (`front.rs:1177-1186`). It gets a new generation.
- A late end on the wire: the engine accepts it, and no byte changes (`who_wins_on_the_wire.rs:256-258`).
- The lab is different: it uses a string id and no generation. The bench pad ends by look.

## Where the Theory Lab look stack is different from the product

| Topic | Product | Lab |
|---|---|---|
| Play identity | `PlayId { slot, generation }` (`playback.rs:97-106`) | a `play-${nextId}` string (`commands.js:54`). Garage cue ids `demo-play-${cue.id}-${lookId}` come back after a scrub (`demo-show.js:414`) |
| End by look | not possible: every end names a `PlayId` (`playback.rs:49-57`) | `StopLook`/`EndFlash` without `playId` end every play of the look (`commands.js:96-117`). The bench pad does this (`RunPanel.jsx:546-548`) |
| Late end | accepted, no change (`front.rs:1245`) | no change, but the lab logs it and writes it to the history (`store.js:33-41`) |
| Start order unit | one `order: u64` counter. Launches at one instant keep the request order (`playback.rs:10-14`, `:146-176`) | pad plays use `nextId`, garage cue plays use `cue.atMs` (`commands.js:66`, `demo-show.js:419`) |
| Beat on a boundary | a press exactly on a beat plays on that beat (`clock.rs:588-594`) | `+ 0.000_001` moves it to the next boundary (`commands.js:55-61`) |
| Seek | none | changes the phase of the plays that wait, on each seek (`demo-show.js:427-434`) |
| Raw hold, unpaired channel | replaces the byte, at any rank (`channel.rs:376-399`) | an offer with its own rank, which goes through `selectOffer` (`frame.js:144-150`) |
| Identify | none (`who-wins.md:118`) | the lab applies it after Master and before Blackout (`frame.js:201-206`) |
| Stack view | none. The Picture has no winner or source for each channel | Look Stack rows: Offered, Winning, Overridden, reason, "After mix" (`src/engine/look-stack.js:85-175`) |
| Displayed byte | raw holds only (`snapshot.rs:127-131`) | the final frame byte (`LookStack.jsx:41-43`) |
| Tempo range | 30 to 300 BPM | 20 to 300 BPM |
| Restart | idle, Master full (`show-file-format.md:285-286`) | the snapshot import keeps the plays (`store.js:112-175`) |

Lab disclaimer: "The Theory Lab is a standalone browser simulation, not the production app." (`simulation/README.md:3`).

## Runs

The commands ran on `main` at d3472e86, without engine-slot:

```
cargo test -p engine-server --test launch_on_beat --test saved_step_at_manual --test linked_sequences
cargo test -p engine-server --test scenarios -- who_wins_on_the_wire
cargo test -p engine-server --test patch -- an_ordinary_dimmer master_and_blackout_change
cargo test -p engine-core --lib -- playback::tests mix::tests
```

Results (the `test result` line of each command):

| Command | Result |
|---|---|
| `--test launch_on_beat` | ok. 7 passed; 0 failed |
| `--test linked_sequences` | ok. 9 passed; 0 failed |
| `--test saved_step_at_manual` | ok. 1 passed; 0 failed |
| `--test scenarios -- who_wins_on_the_wire` | ok. 2 passed; 0 failed; 104 filtered out |
| `--test patch -- an_ordinary_dimmer master_and_blackout_change` | ok. 2 passed; 0 failed; 13 filtered out |
| `engine-core --lib -- playback::tests mix::tests` | ok. 14 passed; 0 failed; 144 filtered out |

The byte values above are the assertions of these tests, and the tests pass. This evidence captured no frame outside the tests.
