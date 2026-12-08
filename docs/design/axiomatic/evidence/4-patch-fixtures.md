# #4 Patch fixtures: evidence

Source: `main` at d3472e86. Items: `docs/design/axiomatic/items.json`.

| Item | Product today | Lab | Bytes sent in a test |
|---|---|---|---|
| #4.R1 Find a definition | built: `Search`, `Fixture` | no search | JSON `Found` answer |
| #4.R2 Select a mode | mode set only at `Patch`. No `SetFixtureMode` | no command | JSON `NoSuchMode` |
| #4.R3 Identify | not built in the engine | built | none found |
| #4.R4 Place in a free slot | built: `Patch`, `Overlaps` | check at build time only | DDP 37..39 = 255 255 0 |
| #4.R5 Group fixtures | built: `SetGroup` replaces a full group | no groups | 0 or 300 lights on, never a number between |
| #4.R6 Order in a group | built: members in the order given | no groups | 16-bit words, no frame bytes |

These tests ran on this copy of the code. All of them pass (output: scratchpad `tests.txt`):

```
cargo test -q -p fixture-library --test definitions search   # 2 passed
cargo test -q -p rig --test patch --test groups              # 1 + 8 passed
cargo test -q -p show-file --test file                       # 24 passed
cargo test -q -p looks wave_rebinds_group_order              # 1 passed
cargo test -q -p engine --test patch                         # 10 passed
cargo test -q -p engine-server --test scenarios a_dimmer_two_heads  # 1 passed
cargo test -q -p engine-server --test library                # 6 passed
```

History note: closed issues have no labels now. Each body is now an "Archive record #N". The repository has 0 inline review comments on pull requests. The symptoms come from issue bodies, issue comments and `d3472e86:docs/history/`.

## #4.R1 Find a fixture definition

### Symptoms: closed issues and review comments
- #127 "The user sees light selection choose surprising results or pause during typing." (https://github.com/abossard/bossylights/issues/127) -> surprising match, slow result
- #144 "The user sees both lights in the search results while the selection returns only the first file." (https://github.com/abossard/bossylights/issues/144) -> surprising match
- #144 "The user sees the light in the list but cannot add it to the rig." (https://github.com/abossard/bossylights/issues/144) -> no useful match
- #144 "The user sees the application stall or stop during start." Trigger: "The user opens an oversized light library or a file that is not a normal file." (https://github.com/abossard/bossylights/issues/144) -> slow result
- `d3472e86:docs/history/gate-1.md:42` "| #127 | low | the fixture search misses and misranks | \"rgb\" does not find \"(RGB)\" |" -> no useful match
- `d3472e86:docs/history/gate-1.md:37` "a fixture file of 11 kB takes 513 MB" -> slow result, invalid data
- `d3472e86:docs/history/gate-2.md:28` (#161): the reader accepted a specially made DOCTYPE: "admitted, maker \"Evil\"" -> invalid data admitted

### Theory Lab
- C01, exact text (`simulation/TRACEABILITY.md:48`):
  `| C01 | Fixture library | B QLC+/E | Exact | import a fixture with one valid and one invalid mode; assert search finds the valid mode and the failure names the invalid one. OFL/GDTF support is not established. [#41](https://github.com/abossard/bossylights/issues/41) [#108](https://github.com/abossard/bossylights/issues/108) [#127](https://github.com/abossard/bossylights/issues/127) [#132](https://github.com/abossard/bossylights/issues/132) [#133](https://github.com/abossard/bossylights/issues/133) [#354](https://github.com/abossard/bossylights/issues/354) |`
- Lab code: no search function. The Lab imports five fixed QXF files: `simulation/src/data/garage.js:2-6`.
- Lab test: no lab test examines the search. The nearest test: `simulation/tests/garage-patch.test.js:27` "the real garage source produces all models, rows and global addresses".

### Product today
- Search rule: `crates/fixture-library/src/search.rs:1-3`
  "every word of the query must be near a word of the fixture's name, ignoring case. Near is a prefix, or a few typos (by word length). A prefix always ranks above a typo. Words end at every character that is not a letter or a digit."
- Typos allowed for each word length: `crates/fixture-library/src/search.rs:8-15` (0 to 2 letters: 0, 3 to 5 letters: 1, more letters: 2).
- "An empty query matches nothing.": `crates/fixture-library/src/search.rs:74`.
- Order of the results: score, then maker and model: `crates/fixture-library/src/search.rs:95-98`.
- The search uses only the maker and the model, not the mode names or the type: `crates/fixture-library/src/search.rs:87-88`.
- The engine answer: the top `MATCHES` results, with the channel count of each mode: `crates/engine-server/src/library.rs:275-303`.
- The engine reads the library one time, on its own thread. It never reads it on the tick thread or the API thread: `crates/engine-server/src/library.rs:1-9`.
- `--fixtures <folder>` is the only source. There is no default folder: `crates/engine-server/src/main.rs:29`, `:178`. The scripts give `fixtures/qlcplus`: `scripts/hardware.mjs:41`.
- Two files with the same maker and model: the second file is a failure `SameModelAs`: `crates/engine-server/src/library.rs:55`.
- Tests:
  - `crates/fixture-library/tests/definitions.rs:598` `search_finds_by_maker_and_model_ignoring_case_and_small_typos` (15 cases, for example `("elatoin", &["Elation EVC MH"])`, `("zzzz", &[])`, `("", &[])`).
  - `crates/fixture-library/tests/definitions.rs:656` `search_allows_typos_by_word_length_and_ranks_prefixes_above_them` (28 cases).
  - `crates/fixture-library/tests/search_allocations.rs:49` `a_query_over_1782_fixtures_allocates_under_a_thousand_times`.
  - `crates/engine-server/tests/library.rs:286` `the_library_answers_search_fixture_and_failures`.
- In the API messages (JSON, `crates/engine-server/tests/library.rs:331-340`):
  - `{"Search": {"text": "rgbw"}}` -> `/Found/fixtures/0` is Generic RGBW with modes and channel counts.
  - `{"Search": {"text": "nothing like it"}}` -> `/Found/fixtures` is `[]`.

### Facts for the range
- Library size: 1782 `.qxf` files in `fixtures/qlcplus`, 145 maker folders (`find fixtures -name "*.qxf" | wc -l`).
- Read result: "read 1782, failed 0, of 1782 files", "5 modes refused, the file's other modes read", "240 warnings: left out, the rest read".
  Command: `cargo run -q --release -p fixture-library --example read_folder -- fixtures/qlcplus`.
- `MATCHES = 50`: the most fixtures in one `Found` (`crates/wire/src/lib.rs:189-190`).
- `MOST_BYTES = 1024 * 1024`: the largest definition file that the library reads (`crates/fixture-library/src/read.rs:16`).
- `TYPO_TIER = 1_000`: every prefix ranks before every typo (`crates/fixture-library/src/search.rs:50`).
- Allocation limit: fewer than 1000 allocations for each query over 1782 fixtures (test above). No test measures the search time: none found (`grep -rn "Instant\|elapsed" crates/fixture-library`).

## #4.R2 Select a fixture mode

### Symptoms: closed issues and review comments
- #354 "The user sees a broken fixture mode enter the show because the loader repeats the same incomplete check." (https://github.com/abossard/bossylights/issues/354; same text in #352, #349) -> invalid mode enters the active show
- #263 "The user sees the app drop a bad head and keep the mode available, or a bad text value reject the full file." (https://github.com/abossard/bossylights/issues/263) -> invalid data enters the show
- #263 comment "Open for the owner: a saved show that holds its own copy of a mode the library now refuses." (https://github.com/abossard/bossylights/issues/263#issuecomment-7069085809) -> saved show can fail to open
- #199 "The user sees the app keep the old file, refuse the fixture setup, and fail to open the show." (https://github.com/abossard/bossylights/issues/199) -> saved show can fail to open
- "The mode list can disappear": none found. Searches: closed issue bodies and comments for `mode list|mode picker|dropdown|disappear|vanish|empty mode|no modes`, and `gh search issues "mode"`. The nearest: #354 comment "empty mode refused: owner 27 Nov (issue body)." (https://github.com/abossard/bossylights/issues/354#issuecomment-7220894139)

### Theory Lab
- C01 (row above) and C05, exact text (`simulation/TRACEABILITY.md:52`):
  `| C05 | Patch and guided add | B API/D screen/R | Reduced | select fixture, mode and free address; reject an out-of-range placement with the previous patch unchanged. Shared-address policy is contradictory and must not receive a single asserted oracle. [#50](https://github.com/abossard/bossylights/issues/50) [#54](https://github.com/abossard/bossylights/issues/54) [#135](https://github.com/abossard/bossylights/issues/135) [#173](https://github.com/abossard/bossylights/issues/173) [#221](https://github.com/abossard/bossylights/issues/221) [#279](https://github.com/abossard/bossylights/issues/279) [#400](https://github.com/abossard/bossylights/issues/400) [#406](https://github.com/abossard/bossylights/issues/406) |`
- Lab code: `research/rig-viz/qxf.mjs:78` `throw new Error('Unknown QXF mode "' + modeName + '" on ' + value(root, 'Model'));`
- Lab code: `simulation/src/data/garage-patch.js:243-244` "Invalid mode footprint for ${source.name}".
- Lab test: `simulation/tests/garage-patch.test.js:90` "selected modes resolve the demo controls and QXF metadata" (only valid modes). No lab test examines a mode refusal.

### Product today
- The user selects a mode only in `Patch`: `crates/engine-core/src/lib.rs:374-387`. No engine command changes the mode of a patched fixture.
- `SetFixtureMode` is a planned UI command with no `engine` field: `ui/src/controls/commands.ts:124` "Another mode of the same model. Refused where its channels do not fit".
- Design: `docs/design/channel-model.md:401` lists `SetFixtureMode`. `docs/design/who-wins.md:93`: "A light moves, is unpatched or changes mode | every kept offer on its channels ends in the same edit".
- Refusal: `crates/rig/src/patch.rs:288-292` `.find(|m| m.name == mode.as_str()).ok_or(Refusal::NoSuchMode)?`.
- Refusal documentation: `crates/engine-core/src/model/failure.rs:52-53` "The fixture has no mode of that name."
- The library refuses a bad mode in a file when it reads the file. The other modes of the file stay: `crates/fixture-library/tests/definitions.rs:737` `a_mode_whose_head_runs_past_it_or_whose_cells_are_shifted_is_refused_and_the_others_read`.
- The show file examines a saved copy of a mode as it examines a mode from the library: `crates/show-file/tests/file.rs:224` `a_saved_mode_is_checked_as_a_read_one` (a grid with too few places, a cell (QLC+ head) past the end, `ActsOn` past the end, shifted cells: the show does not open).
- The app does not open a show file with an unknown mode: `crates/show-file/tests/file.rs:540-544` case "no such mode" -> `refused(Refusal::NoSuchMode)`.
- A refused patch changes nothing: `crates/engine/tests/patch.rs:268` `a_patch_the_front_refuses_changes_nothing` (`assert_eq!(sender.patch(), before)`, then the bytes at 1.37 are still `[255, 0, 0]`).
- In the API messages (JSON, `crates/engine-server/tests/library.rs:192` `a_refused_mode_is_listed_and_the_files_other_modes_patch`):
  - modes "Broken", "Good" -> `{"Refused": {"reason": "NoSuchMode"}}`, then `{"Patched": {"fixture": 1}}`.
  - `Failures` row: `{"ModeRefused": {"mode": "Broken", "problem": {"HeadPastEnd": {"head": 0, "channel": 1, "channels": 1}}}}`.

### Facts for the range
- The library that comes with Bossylights refuses 5 modes of 4 files (the read_folder run above):
  - Eurolite-LED-IP-PIX-Strobe-Frost "33 Channel" (line 297), "32 Channel" (line 475)
  - Eurolite-LED-IP-PIX-Strobe-MK2 "32 Channel" (line 279)
  - Fun-Generation-PicoWash-40Z-Pixel-Quad-LED "26 Channel" (line 110)
  - Robe-Robin-800-LEDWash "38 Channel #2" (line 267)
- A change to the mode of a patched fixture: not built. Today this needs `Unpatch`, then `Patch`: two commands.

## #4.R3 Identify the physical fixture

### Symptoms: closed issues and review comments
- #400 "The user sees the identify action can run before the new light exists." (https://github.com/abossard/bossylights/issues/400) -> identify before the fixture is ready
- #221 "The user sees the identify action run before the new light exists." (https://github.com/abossard/bossylights/issues/221) -> identify during the add of a fixture
- #221 comment "the optional flash step as drawn (Identify from T13): offered only with a working output, ended by leave, disconnect, expiry or a taken address" (https://github.com/abossard/bossylights/issues/221#issuecomment-7044254007) -> identify with no output
- #212 comment "the Haze, strobe, sound and every unrelated byte unchanged; frame restored; Blackout wins; Identify on Haze refused" (https://github.com/abossard/bossylights/issues/212#issuecomment-7044250757) -> C7, haze and strobe do not change
- #198 comment "The Codex and Copilot review asks for a revision before building: fixture-safe Test output and Identify" (https://github.com/abossard/bossylights/issues/198#issuecomment-7043881591) -> C7

### Theory Lab
- D09, exact text (`simulation/TRACEABILITY.md:71`):
  `| D09 | Identify | D/E | Exact | identify one fixture over a look and Master zero; only safe brightness/colour channels change, Blackout wins, and ending Identify reveals the current underlying look. A haze-only fixture is refused. [#212](https://github.com/abossard/bossylights/issues/212) [#221](https://github.com/abossard/bossylights/issues/221) [#254](https://github.com/abossard/bossylights/issues/254) [#279](https://github.com/abossard/bossylights/issues/279) |`
- Lab code: `simulation/src/engine/commands.js:219-238`. Safe set, line 220: `const safe = new Set(["dimmer", "red", "green", "blue", "white"]);`
- Lab refusal, line 230: "Identify needs a safe brightness or colour channel."
- Lab frame: `simulation/src/engine/frame.js:201-211`: Identify sets the maximum. Then Blackout makes the channel dark.
- Lab tests:
  - `simulation/tests/commands.test.js:257` "Identify refuses an unsafe motion or haze-only target"
  - `simulation/tests/frame.test.js:133` "Blackout comes after Identify" (255 with Identify, 0 with the latch)
- No lab test examines that the look shows again when Identify ends. No lab end-to-end test for Identify.

### Product today
- Engine: none found. No `Identify` variant in `Command` (`crates/engine-core/src/lib.rs:334-502`).
  Searches: `grep -rln -i identify crates` finds only comments (`crates/engine-core/src/mix.rs:59` "(later Identify)"). It finds nothing in `crates/outputs`.
- UI catalog: `ui/src/controls/commands.ts:122` `Identify: command("One light flashes so it can be found in the room, or stops", "fixture or none")`. No `engine` field.
- UI rows: `ui/src/controls/rows/patch.ts:208-226` "Flash it"; line 223: "A light on the lost output does not flash until it is back".
- Design, Mixer row: `docs/design/channel-model.md:247` "It offers brightness and colour channels only (emitters and the dimmer), never a shutter, strobe, motion or fog. It is refused when the shutter's `rest` is not a steady open value".
- Design, command: `docs/design/channel-model.md:422` "`Identify{fixture or probe{mode, at}}` with refusals `Live`, `Blackout`, `NothingToBlink`".
- Design, ticket T8: `docs/design/channel-model.md:482` (not built).
- Design, order: `docs/design/channel-model.md:154` "Identify is written after them and before Blackout, so a low Master never hides it, and Blackout always does."
- Design, C7: `docs/design/controls.md:91` "Identify only: no test drives every channel of an output. Haze, strobe and sound never move unless a look or a hand sets them".
- In the API messages or the output: none found. No product test.

### Facts for the range
- Lab Identify value: 255 for a channel of 1 byte, 65 535 for a coarse and fine pair (`simulation/src/engine/frame.js:49-55`, `:90-95`).
- Lab safe set: 5 functions (dimmer, red, green, blue, white).
- The probe target of the design, `probe{mode, at}`, lets Identify run before the fixture is in the patch (`docs/design/channel-model.md:422`).
- The connection owns Identify. The engine releases it in the next frame when the connection ends (`docs/design/channel-model.md:420`).

## #4.R4 Place a fixture in a free output slot

### Symptoms: closed issues and review comments
- #173 "The user sees the show accept overlapping ranges, so two controls can select the same light value." (https://github.com/abossard/bossylights/issues/173; same text in #213) -> slot conflict
- #582 "The user sees two controls change the same physical light level." (https://github.com/abossard/bossylights/issues/582) -> wrong brightness
- #155 "The user sees the last pixel, or part of it, receive no light value." (https://github.com/abossard/bossylights/issues/155) -> universe limit
- `d3472e86:docs/history/gate-2.md:26` "171 RGB pixels at 1:512 accepted, byte 1024 never sent" -> universe limit
- #483 "The user sees wrong brightness in several real fixture modes, without a reliable correction." (https://github.com/abossard/bossylights/issues/483) -> wrong brightness
- #298 "The user sees the app control the wrong light value or treat fog control as a light dimmer." (https://github.com/abossard/bossylights/issues/298) -> wrong light function
- #160 "The user sees the light show the wrong color when the show starts or releases it." (https://github.com/abossard/bossylights/issues/160) -> wrong color
- #173 comment "Show file with an overlap is `LeftAlone` | done: restore refuses it" (https://github.com/abossard/bossylights/issues/173#issuecomment-7007900975) -> saved show opens only without overlap

### Theory Lab
- C05 (row above) and A05, exact text (`simulation/TRACEABILITY.md:19`):
  `| A05 | Scale and bounds | D/E | Exact | Check 524,287 as the highest address. Check 16 routes and the refusal of a 17th output. Check the limit of 10,922 cells in an effect. [channel-model.md:53-68](https://github.com/abossard/bossylights/blob/1a5b456/docs/design/channel-model.md#L53-L68) [effects.md:323-328](https://github.com/abossard/bossylights/blob/1a5b456/docs/design/effects.md#L323-L328) [#24](https://github.com/abossard/bossylights/issues/24) [#255](https://github.com/abossard/bossylights/issues/255) [#318](https://github.com/abossard/bossylights/issues/318) |`
- Contradiction note, exact text (`simulation/TRACEABILITY.md:140`):
  `- **Shared addresses:** the owner rules allow and display clashes, while the mixer/patch design refuses `Overlaps`: [owner-rules.md:18-22](https://github.com/abossard/bossylights/blob/1a5b456/docs/agents/owner-rules.md#L18-L22), [who-wins.md:95-102](https://github.com/abossard/bossylights/blob/1a5b456/docs/design/who-wins.md#L95-L102), [#406](https://github.com/abossard/bossylights/issues/406).`
- Lab code: no patch command at run time. Checks at build time in `simulation/src/data/garage-patch.js`:
  - line 230 "Invalid patch for ${source.name}" (universe < 1, address < 1 or > 512)
  - line 244 "Invalid mode footprint for ${source.name}"
  - line 271 "Overlapping address ${key}"
- Lab tests:
  - `simulation/tests/garage-patch.test.js:177` "patch construction is deterministic and rejects overlapped fixture addresses"
  - `simulation/tests/commands.test.js:163` "the project accepts sixteen output slots and refuses a seventeenth"

### Product today
- Command documentation: `crates/engine-core/src/lib.rs:374-375` "Add a fixture of the library in one of its modes, from `at` on. The reply carries its number. A fixture on any of the same channels is refused (`Overlaps`)."
- Refusal table: `crates/rig/src/patch.rs:5-17`. The rig refuses a patch for "no such fixture, no such mode, past the end of the universe, on another fixture's channels, no lights left". Lines 16-17: "No two fixtures share a channel: a patch, move or show file that would make two is refused ([`Refusal::Overlaps`]), so every channel has one writer."
- Slot check: `crates/rig/src/patch.rs:836-846` `free_channels` -> `Refusal::Overlaps { fixture }`.
- Refusals: `crates/engine-core/src/model/failure.rs:27` `NoSuchUniverse`, `:31` `NoSuchAddress`, `:55` `PastTheEnd`, `:77` `Overlaps`, `:81` `NoLightsLeft`, `:93` `ShowFileFull`, `:127` `Stale`.
- Tests:
  - `crates/rig/tests/patch.rs:122` `a_patch_command_makes_a_new_patch_and_says_what_follows` (30 cases: `par("X", 2, 511)` -> `PastTheEnd { channels: 3 }`, `par("X", 1, 510)` patched, `par("X", 3, 1)` -> `NoSuchUniverse { universes: 2 }`, `par("X", 1, 0)` -> `NoSuchAddress`, `par("PAR 4", 1, 39)` over PAR 3 at 1.37 -> `Overlaps { fixture: 1 }`, at 1.40 patched).
  - `crates/rig/tests/patch.rs:454` `patches_never_overlap`.
  - `crates/rig/tests/pixels.rs:199-201`: a fixture across 1.511 and 2.1 overlaps.
  - `crates/show-file/tests/file.rs:484` `a_file_that_fails_a_check_of_the_commands_is_not_read` (case "on the channels of another" -> `Overlaps { fixture: 1 }`).
  - `crates/engine/tests/patch.rs:206` `a_patched_fixture_shows_its_light_and_keeps_it_through_any_change_of_the_patch`.
- In the API messages and the output: `crates/engine-server/tests/scenarios/wire/shared_channel.rs:146` `a_dimmer_two_heads_name_is_the_fixtures_own_light_and_nothing_overlaps_it`:
  - Patch "Shared" at 1:37 -> `{"Patched": {"fixture": 1}}`.
  - Patch "Generic RGB" at 1:39 -> `{"Refused": {"reason": {"Overlaps": {"fixture": 1}}}}`.
  - DDP packet, universe 1: address 37 = 255, 38 = 255, 39 = 0 (`until(&udp, &[(37, 255), (38, 255), (39, 0)])`, byte at `9 + address` of the packet).
- Mock frame bytes: `crates/engine/tests/patch.rs:220-222`: PAR 4 red at 1.50 -> `[255, 0, 0]`. After a move to 2.100: `[255, 0, 0]` at 2.100, and `[0, 0, 0]` at 1.50.

### Facts for the range
- 512 addresses in each universe. `MAX_UNIVERSES = 64` (`crates/engine-core/src/channel.rs:12`). The Lab uses `universeCount: 1_024` (`simulation/src/engine/defaults.js:29`). The two values are different.
- `MAX_LIGHTS = 16_384` lights in each engine (`crates/engine-core/src/model/lights.rs:4`).
- 16 outputs in the Lab (`simulation/src/engine/defaults.js:31`).
- A show file has at most `64 * 1024 * 1024` bytes (`crates/show-file/src/lib.rs:94`). The engine refuses a change that goes above this limit, with `ShowFileFull`.
- Shared channels: the product refuses them. The owner rules allow a clash and show it (`simulation/TRACEABILITY.md:140`). This contradiction is still open.

## #4.R5 Group fixtures

### Symptoms: closed issues and review comments
- #151 "The user sees one visible effect split across separate light updates." (https://github.com/abossard/bossylights/issues/151) -> one group change is not one action
- #151 "The user sees the computer slow without a clear limit and the error point to the wrong action." Trigger: "The user adds a group that exceeds the current group limit." (https://github.com/abossard/bossylights/issues/151) -> add to a group
- #137 comment "Follow-up | a group change split across frames, big groups refused" (https://github.com/abossard/bossylights/issues/137#issuecomment-7002923319) -> one action
- #151 comment "a group change goes as one queue slot (runs made on the front, applied in one wake" (https://github.com/abossard/bossylights/issues/151#issuecomment-7002972294) -> one action
- #166 "The user sees the saved look reopen in an unusable show." Trigger: "The user saves a look that points to an empty group or to a group that changes." (https://github.com/abossard/bossylights/issues/166) -> a group change breaks the show
- A move of a fixture to another group, and one Undo item: none found. Searches: closed issue bodies and comments for "undo" with "group", and "move" with "group".

### Theory Lab
- C06, exact text (`simulation/TRACEABILITY.md:53`):
  `| C06 | Ordered fixture groups | B/R | Reduced | save and reopen an ordered group and assert "left to right" uses that order. Whether editing a group changes an existing effect is contradictory; observe rather than choose. [#56](https://github.com/abossard/bossylights/issues/56) [#137](https://github.com/abossard/bossylights/issues/137) [#171](https://github.com/abossard/bossylights/issues/171) [#237](https://github.com/abossard/bossylights/issues/237) |`
- G03, exact text (`simulation/TRACEABILITY.md:112`):
  `| G03 | Project undo/redo | D/E | Exact | rename a fixture, Undo and Redo; assert the project revisions change while a pad press is not placed in project history. Refused undo remains in history. [#40](https://github.com/abossard/bossylights/issues/40) [#206](https://github.com/abossard/bossylights/issues/206) [#253](https://github.com/abossard/bossylights/issues/253) [#275](https://github.com/abossard/bossylights/issues/275) [#406](https://github.com/abossard/bossylights/issues/406) |`
- Lab code: no fixture groups, no project Undo. The nearest feature: snapshot time travel `simulation/src/engine/history.js:1-33`, limit 500 (`simulation/src/state/store.js:14`).
- Lab test: none for groups. Time travel: `simulation/tests/history.test.js:9`, `:20`, `:34`.

### Product today
- Command documentation: `crates/engine-core/src/lib.rs:431-438` "Make a group, or replace the one of this name. Its members are lights or fixtures, in the order given, each patched. Unpatching a fixture takes it out of its groups."
- One command sets the full member list. A move to another group needs two `SetGroup` commands: the old group without the fixture, and the new group with it. The UI plans `SetFixtureGroup` "A light joins another group, as its last", which uses `SetGroup` (`ui/src/controls/commands.ts:125`).
- A fixture can be in more than one group: `crates/rig/tests/groups.rs:134-135` F1 in "front" and "back".
- A member can be in a group more than one time: case `set("twice", &[f(1), f(1)])` -> `"twice: F1 F1"`.
- Engine Undo: none found (`grep -rln -i undo crates`: only the step that takes back an output edit when the output does not open, in `crates/engine/src/front.rs:1001`, `:1641`).
- Tests:
  - `crates/rig/tests/groups.rs:124` `a_group_command_makes_new_groups_and_says_what_follows` (24 cases: a member that is not patched -> `NotPatched`, `l(13)` -> `NoSuchLight`, a new group replaces the group of the same name in its place, unpatch removes the fixture from every group).
  - `crates/engine/tests/patch.rs:431` `a_group_of_more_runs_than_a_wake_takes_lands_in_one_frame_all_or_none`.
  - `crates/engine-core/src/project.rs:729-731`: too many members -> `TooManyMembers { most: 512 }`.
- In the output (mock frames, `crates/engine/tests/patch.rs:449-485`): the group "odd" has 300 lights of a strip of 600 pixels. The test sets red, then releases it, 20 times. Each frame shows `lit == 0 || lit == odd.len()`: 0 or 300 lights, never a part.

### Facts for the range
- `Members::MOST = 512` members in each group. A fixture counts one time (`crates/engine-core/src/patch.rs:51-59`).
- Group colour runs: "the fewest runs, lowest first, sent as one" (`crates/rig/tests/groups.rs:236`).
- The engine and the Lab have no project Undo today. C5 has no product test.

## #4.R6 Order fixtures in a group

### Symptoms: closed issues and review comments
- No direct user symptom. Searches: closed issue bodies and comments for `left to right|group order|order of the (fixtures|members|lights)|members in order|order lost|order after`, and `docs/history` for "order".
- Nearest design and test evidence:
  - #137 comment "| groups listed in the order they were made | nothing uses group order yet |" (https://github.com/abossard/bossylights/issues/137#issuecomment-7002675905)
  - #137, the same comment: "order in the picture, survives a change of the patch". The planted break: "members sorted, not in order"
  - #61 comment "\"Left to right\" now comes from the order of fixtures in a group." (https://github.com/abossard/bossylights/issues/61#issuecomment-6958970753); same in `d3472e86:docs/history/review-1.md:59`
  - #171 comment "reverse group order" (https://github.com/abossard/bossylights/issues/171#issuecomment-7030147235)
  - `d3472e86:docs/history/lights-slice-2.md:190` "patch and groups survive an engine restart"

### Theory Lab
- C06 (row above) and G01, exact text (`simulation/TRACEABILITY.md:110`):
  `| G01 | Show representation | B current shape/E | Exact | serialize outputs, pinned fixture modes, groups, looks and rules; reopen without the fixture library and assert equivalent project data. The proposed future shape is not the current file shape. [#139](https://github.com/abossard/bossylights/issues/139) [#199](https://github.com/abossard/bossylights/issues/199) [#253](https://github.com/abossard/bossylights/issues/253) [#454](https://github.com/abossard/bossylights/issues/454) [#507](https://github.com/abossard/bossylights/issues/507) |`
- Lab code: no group order. Fixture order follows `scene.fixtures` in `simulation/src/data/garage-patch.js`.
- Lab test: `simulation/tests/garage-patch.test.js:27` examines only the fixture order. No test for "left to right".

### Product today
- The order stays as given: `crates/rig/src/patch.rs:66` "In the order they were made. Every member is patched."
- Ordered lights for a wave: `crates/rig/src/patch.rs:586-607` `ordered_group`: members in order, each light one time (`seen.insert`).
- Show file: `crates/show-file/src/lib.rs:41` "`groups` | in the order they were made, each member a light or a fixture".
- Reorder: no command of its own. The UI plans `ReorderFixture`, which uses `SetGroup` (`ui/src/controls/commands.ts:121`).
- Tests:
  - `crates/rig/tests/groups.rs:208-235`: "the order survives any other change of the patch" (Move, Rename, a new Patch keep "front: F3 F1 F2").
  - `crates/show-file/tests/file.rs:431` `a_patch_written_and_read_back_is_the_same_patch`, case "groups in their order, of fixtures and lights" (`group("front", &[f(2), f(1)])`).
  - `crates/looks/src/pattern.rs:96` `wave_rebinds_group_order_and_every_palette_reference_in_one_revision`.
- In the output: no test of frame bytes. The looks test examines 16-bit red words for each light. The group `[3, 1, 3]` gives light 1 = 65535 and light 3 = 0. The reversed group `[1, 3, 1]` gives light 1 = 0 and light 3 = 65535 (`crates/looks/src/pattern.rs:158-186`).
- A change of members ends the old binding: `assert!(!retained.bindings_match(&changed_members))` (`crates/looks/src/pattern.rs:192`).

### Facts for the range
- The order is the order of the member list, up to 512 members.
- The list keeps duplicates. A wave uses the first place of each light.
- Restart: a write and read back of the show file keeps the order (test above). No test restarts the engine process and examines the order: none found (`grep -rn "order" crates/engine-server/tests/show.rs`).
