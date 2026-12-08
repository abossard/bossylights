# Evidence for #5 Light output

The repository is at `main` d3472e86. The items come from `docs/design/axiomatic/items.json`.
The Theory Lab paths are in `simulation/`. No TRACEABILITY row refers to #5 by its number. The rows below are related to #5 by topic.
The bodies of closed issues contain "Archive record" text. The quotes come from comments and PR bodies. Where a line says "archive body", the quote comes from the issue body.

Test runs for this file (all tests passed on 2026-12-08):

| Command | Result |
|---|---|
| `cargo test -p engine-core --lib -- mix::tests::a_pair_follower_moves_as_one_word mix::tests::a_follower_moves_toward_dark_by_its_levels` | 2 passed |
| `cargo test -p engine --test channel_core` | 3 passed |
| `cargo test -p engine-server --test scenarios -- blackout_on_the_wire health_on_the_wire` | 16 passed, 28.34 s |

This is the DMX USB Pro message on the wire for each scenario below (`crates/outputs/src/dmx_usb_pro.rs:1-11`, `:237-247`):

```
7E 06 01 02 00 | slot 1 .. slot 512 | E7
start, label 6, length 513 (LE), start code 0, 512 slots, end
```

Test: `crates/outputs/src/dmx_usb_pro.rs:1794`, `a_frame_becomes_one_send_dmx_message`: `assert_eq!(out[..5], [0x7E, 6, 0x01, 0x02, 0])`, `assert_eq!(out[517], 0xE7)`.

---

## #5.R1 Send fixture values to the selected outputs for one full evening on one real rig

### Symptoms: closed issues and review comments
- #366 "`PRODUCT.md` promises a full night with no glitch. `GLOSSARY.md` defines the scorecard as a 60-second run" (https://github.com/abossard/bossylights/issues/366#issuecomment-7257258560) -> there is no evidence of a full evening
- #140 "Parked (owner, 2026-11-19): no real rig for a while." (https://github.com/abossard/bossylights/issues/140#issuecomment-7006108286) -> there is no run on a real rig
- #632 "This check does not cover the full night." (https://github.com/abossard/bossylights/issues/632#issuecomment-7398512460) -> the night kit stays open
- `d3472e86:docs/history/process/docs/agents/map/objects/checks-and-proof/night-kit.md:12` "the full night, soak, and fault recovery remain open"
- `d3472e86:docs/history/process/docs/agents/map/objects/checks-and-proof/night-kit.md:35` "The full kit will add a six-hour soak and recovery from software faults."
- `d3472e86:docs/history/gate-1.md:124` "| Long runs | lateness was measured for 20 to 60 s, while other work ran on the same machine |"

### Theory Lab
- None found. Grep: `soak`, `evening`, `hours`, `long.run` in `simulation/`. The nearest row is F10. F10 needs hardware.

### Product today
- Promise: `PRODUCT.md:17` "Version 1 succeeds when it carries one full night on a real rig: live busking over an autopilot, recorded, with no glitch."
- The longest run in the code is the scorecard: `GLOSSARY.md:39` "a measurement run that plays a heavy show for 60 seconds and reports lateness and drops per output".
- Scorecard limits: `scripts/scorecard.mjs:245` "Lateness per output in ${seconds ?? 60} s (60 and 44 a second)"; `:246` "16 outputs of 64 universes in ${seconds ?? 30} s".
- Soak test, long-run test, log of a real rig: none found. Grep: `soak`, `full evening`, `full night`, `one evening`, `N hours` in `crates/ e2e/ scripts/ docs/design/ docs/*.md`.
- The `proof/` folder is not in this working copy of the repository.
- On the wire: there is no record of a long run.

### Facts for the range
- Longest measured run: 60 s (scorecard), 20 to 60 s (gate 1).
- Planned soak: 6 h (night-kit.md:35). Nobody ran it.
- Number of frames in one evening: 4 h at 44 a second = 633,600 frames per output. At 60 a second, the number is 864,000.
- Scorecard load: 16 outputs, 64 universes, rates 44 and 60 alternately.

---

## #5.R2 Keep light output active when the operator cannot control the show

### Symptoms: closed issues and review comments
- #518 "`r-outlive` | The lights stay on when the window closes or the app is killed" (https://github.com/abossard/bossylights/pull/518) -> the requirement
- #14 "When the shell is killed instead of closed, the engine keeps running and holds port 7744. The next start cannot bind." (https://github.com/abossard/bossylights/issues/14#issuecomment-6974367837) -> the output continues, but the recovery failed
- #364 "With the window closed, engine output can continue, but the real shell has no tray/menu-bar implementation" (https://github.com/abossard/bossylights/issues/364#issuecomment-7257289447) -> the output is on, but there is no control
- #589 "a window that hangs is a client that reads nothing" (https://github.com/abossard/bossylights/issues/589#issuecomment-7381234237) -> the live control can hang

### Theory Lab
- None found. Grep: `disconnect`, `connection`, `operator`, `lost control`. `src/engine` has no logic for a disconnect.
- Rows that only state the behaviour: D04 "a connection-owned flash ends when its connection drops"; D07 "A latch survives disconnect"; A06 (`TRACEABILITY.md:20`) "disconnect a simulated view, advance frames, reconnect and assert current state".

### Product today
- Rule: `docs/design/theory.md:273` "The engine is its own process. A frozen or closed window cannot stop the lights."
- Test: `e2e/shell.spec.ts:278`, "kill the shell: the engine keeps sending, a new shell adopts it and the frame count goes on".
- Test: `e2e/shell.spec.ts:430`, "close the window: the engine ${whose} keeps sending its DDP bytes" (for an engine that the shell started, and for an engine that the shell adopted).
- Test: `crates/engine/tests/snapshot.rs:90`, `a_reader_that_stops_reading_holds_up_no_frame`.
- Test: `crates/engine-server/tests/scenarios/wire/health_on_the_wire.rs:1106`, `a_fresh_engine_has_no_health_and_a_slow_socket_counts_what_it_missed_and_stays_open`.
- On the wire (from `e2e/shell.spec.ts:430-460`): DDP goes to 127.0.0.1 at 30 a second. Byte 10 of each packet is the first slot after the 10-byte header. Byte 10 is 77 before the window closes and 77 after. A `SetChannel 78` after the close gives byte 10 = 78.

### Facts for the range
- Wait for the port lock at start: `crates/engine-server/src/main.rs:32` `const FREED: Duration = Duration::from_secs(3);`
- When its connection ends, a Blackout hold ends "in the next frame" (`docs/design/theory.md:141`). A latch stays.
- When the window is closed, there is no tray or menu-bar control (#364).

---

## #5.R3 Restore light output when the selected light output works again

### Symptoms: closed issues and review comments
- #551 "A frame waited 540 ms or more in the queue. `lost` stayed false and no cause was set." (https://github.com/abossard/bossylights/issues/551#issuecomment-7380321079) -> the display shows healthy and gives no reason
- #551 "In 17 of 30 runs all 518 bytes came to the widget and the link was lost." (same URL) -> the reason for the failure is wrong
- #119 "Expected: Reconnecting for at most about a second, then Running again by itself." (https://github.com/abossard/bossylights/issues/119#issuecomment-6994865417) -> the output must return by itself
- #115 "a healthy output status while the physical lights remain frozen" (archive body, https://github.com/abossard/bossylights/issues/115) -> the display does not agree with the rig

### Theory Lab
- F08, Reduced, `TRACEABILITY.md:101`:
  `| F08 | Health and recovery | B with open defects/R | Reduced | inject loss, busy and recovery outcomes; assert state, counters and one loss/recovery event. A simulated clock cannot establish actual press-to-light time. [#193](https://github.com/abossard/bossylights/issues/193) [#195](https://github.com/abossard/bossylights/issues/195) [#196](https://github.com/abossard/bossylights/issues/196) [#197](https://github.com/abossard/bossylights/issues/197) [#515](https://github.com/abossard/bossylights/issues/515) [#525](https://github.com/abossard/bossylights/issues/525) [#529](https://github.com/abossard/bossylights/issues/529) [#534](https://github.com/abossard/bossylights/issues/534) [#535](https://github.com/abossard/bossylights/issues/535) [#540](https://github.com/abossard/bossylights/issues/540) [#635](https://github.com/abossard/bossylights/issues/635) |`
- Code: `src/outputs/recovery.js:20` `transitionUdpRecovery` (it returns to Running after 30 clean frames, `:41-42`); `:78` `transitionLaneRecovery`.
- Code: `src/engine/simulation.js:19-23`: the lab sends only when the status is "running" and the cutover phase is not "Stopped".
- Tests: `tests/output-state.test.js:127` `UDP recovery ${from} + ${event}`; `:139` "thirty clean frames prove a reopened UDP output"; `:161` `lane recovery ${from} + ${event}`.
- Gap: no lab test examines if the earlier frame bytes return.

### Product today
- Test: `crates/engine-server/tests/scenarios/wire/health_on_the_wire.rs:776`, `a_device_that_fails_then_takes_frames_is_lost_once_then_back_once`.
- The events that the test asserts (`:789-813`): `{"output": 1, "generation": 1, "at_ms": .., "event": "OutputLost"}`, then `{"Recovered": {"reason": "OutputAvailable"}}`. There are exactly these two events.
- On the wire (`:815-819`): each frame that the fake DMX USB Pro accepted has slot 1 = 91 (`LEVEL`), before and after the loss. The wire has fewer frames than the device got. The failed frames are not on the wire.
  ```
  before loss:  7E 06 01 02 00 5B 00 .. 00 E7
  during loss:  (no frame accepted)
  after return: 7E 06 01 02 00 5B 00 .. 00 E7
  ```
- Ran: `cargo test -p engine-server --test scenarios -- health_on_the_wire` (part of the run above).
- DMX USB Pro loss rule: `crates/outputs/src/dmx_usb_pro.rs:78` `const STALLED_FOR: Duration = Duration::from_millis(500);`. It looks for the device again every 500 ms (`:68` `LOOK_EVERY`).
- UDP (DDP) return rule: `crates/outputs/src/udp.rs:46` `CLEAN: u32 = 30`, `:48` `REOPEN_EVERY` 500 ms.

### Facts for the range
- The DMX USB Pro output finds a loss after 500 ms with no progress. The health grid is 500 ms (`crates/engine-core/src/health.rs:381`).
- The search for a lost adapter occurs every 500 ms. 30 clean frames prove that DDP is back (0.5 s at 60, 0.68 s at 44, 1 s at 30).
- The owner expects this in #119: "Reconnecting for at most about a second".
- The DDP receiver (WLED) shows its own effects after 2.5 s with no packet (`docs/design/outputs-ddp.md:52`).

---

## #5.R4 Turn off selected light output on request (Blackout)

### Symptoms: closed issues and review comments
- #424 "Before this, 352 group-only Intensity dimmers in the QLC+ library ignored Blackout and Master." (https://github.com/abossard/bossylights/pull/424) -> a light stays on during Blackout
- #358 "Master and Blackout<br/>never reach it" (https://github.com/abossard/bossylights/issues/358#issuecomment-7220728695) -> a group dimmer stays on
- #235 "A on, B on, A off stays dark; B disconnects while holding, lights return" (https://github.com/abossard/bossylights/issues/235#issuecomment-7044318579) -> the rule for hold and restore
- #104 "blackout on, then off | accepted | held levels unchanged" (https://github.com/abossard/bossylights/issues/104#issuecomment-6981426452) -> the earlier values return

### Theory Lab
- D07, Exact, `TRACEABILITY.md:69`:
  `| D07 | Blackout | B/E | Exact | A and B hold Blackout; A releases and the room stays dark. A latch survives disconnect. Assert only followers reach their dark values and the underlying play continues. [#77](https://github.com/abossard/bossylights/issues/77) [#90](https://github.com/abossard/bossylights/issues/90) [#204](https://github.com/abossard/bossylights/issues/204) [#251](https://github.com/abossard/bossylights/issues/251) [#336](https://github.com/abossard/bossylights/issues/336) [#401](https://github.com/abossard/bossylights/issues/401) |`
- Code: `src/engine/frame.js:207-211` (followers go to dark), `:230-231` (Blackout is active when `blackout.latched === true || holders.length > 0`).
- Tests: `tests/frame.test.js:103` "Master and Blackout touch only channels that follow them"; `:133` "Blackout comes after Identify"; `tests/commands.test.js:104` "Blackout hold is reference counted and Latch is separate".
- Gap: no lab test releases Blackout and examines the earlier values.

### Product today
- Code: Blackout is modifier slot 1. Its level is 0 when Blackout is on (`crates/engine-core/src/channel.rs:63-69`; `crates/engine-core/src/lib.rs:911-920`). The stored values do not change.
- Test: `crates/engine-server/tests/scenarios/wire/blackout_on_the_wire.rs:266`, `blackout_moves_only_the_channels_its_rules_name`.
- On the wire, the slots of universe 1, from `:281-296` (the held value 200 = `C8`):

  | Slots | Fixture | Held | Blackout on | Blackout off |
  |---|---|---|---|---|
  | 1 to 6 | LED fogger | C8 C8 C8 C8 C8 C8 | C8 00 C8 C8 C8 C8 | C8 C8 C8 C8 C8 C8 |
  | 11 to 17 | two cells, dimmer on cell 1 | C8 x7 | 00 C8 C8 C8 00 00 00 | C8 x7 |
  | 21 to 32 | VL2202 Spot | C8 x12 | 00 C8 C8 C8 C8 C8 C8 03 C8 C8 C8 C8 | C8 x12 |
  | 41 to 43 | Generic RGB | C8 C8 C8 | 00 00 00 | C8 C8 C8 |
  | 100 | not patched | C8 | C8 | C8 |

  Message: `7E 06 01 02 00` + these 512 slots + `E7`.
- Test: `crates/engine/tests/channel_core.rs:109`, `a_raw_hold_and_blackout_are_in_the_frame_after_the_cutoff`, at 44 and 60 a second. Steps `:136-141`: "blackout" gives (0, 0); "a hold under blackout" 17 gives (0, 0); "blackout off" gives (17, 91). Steps `:151-157`: "blackout after the cutoff" keeps (17, 91); "dark in the next frame" gives (0, 0).
- Test: `blackout_on_the_wire.rs:368`, `two_hands_hold_blackout_until_both_let_go`.
- Ran: `cargo test -p engine --test channel_core`, and the scenarios run above.

### Facts for the range
- Blackout reaches the wire in the next frame after the cutoff. This is at most one period after the cutoff (22.7 ms at 44, 16.7 ms at 60), plus the adapter delay.
- Strobe goes to its first "Closed" byte (3 on the VL2202), not to 0.
- These do not change: the fog pump, the colour under a fixture dimmer, pan, tilt, and raw holds on channels that are not patched.
- Archive body of #178: before the fix, the response to a blackout or a press was "about 1.1 s". The number comes from the issue thread.

---

## #5.R5 Dimmer 70%, level control 50%, result 35%, applied once

### Symptoms: closed issues and review comments
- #251 "Master **scales** with the modifier formula. Dimmer 70% under Master 50% sends 35%." (https://github.com/abossard/bossylights/issues/251#issuecomment-7054187210) -> the source of 70/50/35
- #395 "Master is once (#251), but a shared dimmer and the cells' colours both take an intensity: 50% gives 25% on 378 modes" (https://github.com/abossard/bossylights/issues/395#issuecomment-7337713140) -> the level applies twice
- #249 "the shared dimmer carries them, so Master scales once. Literal reading of the design row would make them follow too (Master squared)" (https://github.com/abossard/bossylights/issues/249#issuecomment-7050717647) -> the level applies twice
- #502 "At 50%, a Cameo HydraBeam 4000 sends master 255 and cell dimmers 128: 50% light, not 25%." (https://github.com/abossard/bossylights/pull/502) -> the fix for "once"

### Theory Lab
- D06, Exact, `TRACEABILITY.md:68`:
  `| D06 | Master | B/E | Exact | A dimmer at 179 emits 90 under Master 128. A reverse dimmer scales toward 255. Fog and motion remain unchanged. [#251](https://github.com/abossard/bossylights/issues/251) [#280](https://github.com/abossard/bossylights/issues/280) [#295](https://github.com/abossard/bossylights/issues/295) [#298](https://github.com/abossard/bossylights/issues/298) [#483](https://github.com/abossard/bossylights/issues/483) [#522](https://github.com/abossard/bossylights/issues/522) |`
- The lab gives 90 for 179 under 128. The engine gives the same value. No lab test uses the literal value 179.

### Product today
- Test: `crates/engine-server/tests/scenarios/wire/blackout_on_the_wire.rs:299`, `master_scales_only_what_follows_it`. Doc table `:19-28`: "Master 50% is level 128."
- On the wire, `SetMaster {"level": 128}` (`:316-347`):

  | Slot | What | Held | Master 128 | Master 0 | Master 255 |
  |---|---|---|---|---|---|
  | 1 | HydraBeam shared dimmer | FF | FF | FF | FF |
  | 9, 12, 15, 18 | HydraBeam cell dimmers | B3 (179) | **5A (90)** | 00 | B3 |
  | 22, 23 | MH6 16-bit dimmer | B3 33 | **59 F3** | 00 00 | B3 33 |
  | 41 to 43 | Generic RGB orange | FF 80 00 | 80 40 00 | 00 00 00 | FF 80 00 |
  | 51 | reverse dimmer, dark 255 | 4C (76) | A5 (165) | FF | 4C |
  | 61 | not patched | C8 | C8 | C8 | C8 |

- 8-bit result: 90 of 255 = 35.29 %. The result is not 89.
- 16-bit result: 0x59F3 = 23,027 of 65,535 = 35.14 %. If the engine scaled each byte separately, the result would be 90 26 (`crates/engine-core/src/mix.rs:536-539`).
- Unit test: `crates/engine-core/src/mix.rs:534`, `a_pair_follower_moves_as_one_word`: `("master half", fade, [0, 0], [0xB3, 0x33], master, [89, 243])`.
- Unit test: `crates/engine-core/src/mix.rs:662`, `a_follower_moves_toward_dark_by_its_levels` ("master at half" 200 gives 100; "full at master 128" 255 gives 128; "master at a quarter" 200 under 64 gives 50).
- "Once": the HydraBeam shared dimmer stays FF. The cell dimmers take Master. RGBW under a dimmer stays C8.

### Facts for the range
- The expected value is 35 % of 255 = 89.25. The engine sends 90 (Master 128) or 89 (Master 127). No byte is exactly 35 %.
- No single byte is 50 %: 127 = 49.8 %, 128 = 50.2 %. The test doc sets 50 % = 128.
- 70 % as intensity: `SetIntensity` is `u16`, 0 to 65,535 (`crates/engine-core/src/lib.rs:405-406`). 0.7 x 65,535 = 45,874.5. An 8-bit channel takes the high byte (`crates/engine-core/src/mix.rs:247-252`): 0xB3 = 179.
- Error band: one rounding gives an error of at most 0.5 step. This is 0.2 % on 8-bit and 0.0008 % on 16-bit.
- Only in the catalog: `ui/src/catalog/catalog.spec.ts:243-245` says "A level is 0 to 100". It expects `SetMaster 100` at the top of the Master fader. The engine reads `level` as 0 to 255. No app screen sends `SetMaster` today (grep `SetMaster` in `ui/src`, `e2e`).

---

## #5.R5f Scale the final intensity of the selected lights by the level control (Master)

### Symptoms: closed issues and review comments
- The same as #5.R5. Also #424 "352 group-only Intensity dimmers in the QLC+ library ignored Blackout and Master." (https://github.com/abossard/bossylights/pull/424) -> Master did not reach some lights

### Theory Lab
- D06 (see the row above).
- Code: `src/engine/channel.js:36` `for (const level of modifiers) scale *= level / 255;`
- Code: `src/engine/channel.js:38` `return normalizedDark + Math.sign(distance) * Math.floor(Math.abs(distance) + 0.5);`
- Code: `src/engine/frame.js:213` `return Math.max(0, Math.min(maximum, Math.round(result)));`; Master enters at `:218` as `performance.master ?? 255`.
- Tests: `tests/core.test.js:28` row "Master scales a byte" (200 under [128] gives 100); `:36` "All modifiers are multiplied before one rounding"; loop at `:61` `modifier: ${row.name}`.

### Product today
- Code of the formula, `crates/engine-core/src/channel.rs:203-231`:
  ```rust
  // scale_of: product of the followed levels, whole = 255 per level
  product *= i128::from(*level);
  whole *= 255;
  // scale: one rounding at the end, half away from dark
  let distance = (i128::from(value) - i128::from(dark)) * product;
  let moved = (2 * distance.abs() + whole) / (2 * whole);
  ```
- Worked example: 179 under 128: (2 x 179 x 128 + 255) / 510 = 46,079 / 510 = 90 (integer). Under 127: 45,721 / 510 = 89.
- A jump channel (no `FADE` flag) does not scale. It is all or nothing (`channel.rs:224`). The test row "jump, master half" keeps `B3 33` (`mix.rs:579-584`).
- The list of channels that follow Master comes from the fixture file (`crates/rig/src/channels.rs`), not from the engine.
- Tests: the three Master tests above (`blackout_on_the_wire.rs:299`, `mix.rs:534`, `mix.rs:662`) and `crates/engine/tests/channel_core.rs:143` "master half": 17 and 91 under 128 give (9, 46).

### Facts for the range
- Master is one byte, 0 to 255 (`SetMaster { level: u8 }`, `crates/engine-core/src/lib.rs:355`). It has 256 steps.
- All modifier slots multiply before one rounding. There are 8 slots: 0 is Master, 1 is Blackout, 2 to 7 are free (`channel.rs:63-69`).
- A Master change reaches the wire in the next frame after the cutoff (`channel_core.rs:143-150`).

---

## #5.R6 Stop light output on request

### Symptoms: closed issues and review comments
- #109 "`Stop` took 24.1 s" (https://github.com/abossard/bossylights/issues/109#issuecomment-6990831278) -> "A stop can take tens of seconds"
- #589 "B gets `Stopping`." then "45 s after the `Stop` | `serve` did not return." (https://github.com/abossard/bossylights/issues/589#issuecomment-7381193722) -> Stop reports before the end
- #590 "Exit code 1 in 49. `terminate` in 0. Drop of the device in 0." (https://github.com/abossard/bossylights/issues/590#issuecomment-7381978477) -> the process ends before the outputs stop
- #636 "The engine still ran after 15 s. It exited after the client closed." (https://github.com/abossard/bossylights/pull/636) -> Stop hangs

### Theory Lab
- F07, Exact, `TRACEABILITY.md:100`:
  `| F07 | Output cutover | B/E | Exact | enumerate prepare, failed open, publish, switch, return and stop; assert old results counted once, no new run visible before acceptance, and no send after Stop. [#113](https://github.com/abossard/bossylights/issues/113) [#248](https://github.com/abossard/bossylights/issues/248) [#257](https://github.com/abossard/bossylights/issues/257) [#526](https://github.com/abossard/bossylights/issues/526) [#572](https://github.com/abossard/bossylights/issues/572) [#580](https://github.com/abossard/bossylights/issues/580) [#583](https://github.com/abossard/bossylights/issues/583) |`
- Code: `src/outputs/cutover.js:33-41` (STOP goes to Stopped, with the effects `["stop-lanes", "return-devices", "free-pending"]`), `:43-44` and `:139-140` (the lab refuses PUBLISH after Stop), `:237` (a held lane clears its buffers).
- Test: `tests/output-state.test.js:88` "a stopped cutover ignores a publish and does not repeat stop effects".
- Gap: no code waits for all outputs before Stop ends. Grep: `stop`, `Stopped`, `allStopped`.

### Product today
- Life machine: `crates/engine/src/life.rs:8-20` (`Running`, `OutputsStopped`: "no lane sends", `Ended`, `TickFailed`).
- How lanes stop: `crates/engine/src/front.rs:1934-1939` `stop_outputs` sets life to `OutputsStopped`. Then it calls `lane.cutover().stop()` for each lane.
- End of a device: `crates/engine/src/lane.rs:425-435`: first `finish_route`, then `terminate`. The devices become free when the engine drops (`crates/engine/src/lib.rs:360-372`).
- `terminate` for each protocol (`crates/outputs/src/lib.rs:61-70`): sACN sends "three rounds of "stream terminated""; "Others do nothing."
- API answer: `Stopping` (`crates/engine-server/src/lib.rs:262`). No later message says that every output stopped. The process exit is the only "done" signal.
- Test: `crates/engine-server/tests/api.rs:2034`, `a_stop_ends_the_wait_for_a_half_request_and_hands_no_frame_after_it`. On the wire before Stop: slot 1 = 200 (`7E 06 01 02 00 C8 00 .. 00 E7`). After `Stopping`, the next wake gives no frame to output 1 (`:2079-2085`).
- Test: `crates/engine-server/tests/api.rs:1896`, `a_stop_waits_at_most_its_limit_for_http_connections` (plan #591 rows H2 to H7).
- Test: `crates/engine-server/tests/process.rs:189`, `stop_ends_the_process_reports_what_it_measured_and_frees_the_port` (stderr has "stopped at frame ").
- I did not run these tests. `npm test` runs them.

### Facts for the range
- Stop waits for HTTP: `crates/engine-server/src/end.rs:14` `HTTP_WAIT` = 1 s. Stop waits for one WebSocket reply: `:17` `REPLY_WAIT` = 1 s.
- Time to finish a DMX USB Pro route: `dmx_usb_pro.rs:84-86` `FINISH_WITHIN` = 3 x (500 ms + 1 ms + 14.245 ms `LINK_TIME`) = 1.546 s.
- The output writer waits for an earlier route: `crates/engine-server/src/lib.rs:1261` `CUTOVER_WAIT` = 10 s.
- `SetOutput` waits for returning devices: `crates/engine/src/lib.rs:118` `FREE_WITHIN` = 1 s.
- Measured before the fixes: Stop took 24.1 s (#109). `serve` did not return 45 s after Stop (#589). It did not return in 10 s, 5 of 5 times (https://github.com/abossard/bossylights/issues/591#issuecomment-7384384497). After the fixes: "closed after 1 ms" (#111), and 12 to 267 ms with no open client (#591).
- #590 comment: the cleanup needs less than 10 ms. The proposed wait limit is 2 s.
- The meaning of "stopped" on the wire is different for each adapter:

  | Adapter | After the last frame | Source |
  |---|---|---|
  | DMX USB Pro | the widget repeats the last frame, so the lights hold their values | `docs/design/outputs-dmx-usb-pro.md:38` "the widget repeats it until the next" |
  | DDP (WLED) | after 2.5 s with no packet, it shows its own effects | `docs/design/outputs-ddp.md:52` |
  | sACN (not in the app) | 3 terminated packets. The receiver drops the source immediately | `docs/design/outputs-sacn.md:67` |
  | IDN (not in the app) | no packet for 1 s: the output stops | `docs/design/outputs-idn.md:111` |

---

## Timing facts for every item

| Fact | Value | Source |
|---|---|---|
| Rates | 30, 44, 60 a second | `crates/engine-core/src/model/output.rs:45-66` |
| Default rate | DDP 60, DMX USB Pro 44 | `crates/engine-core/src/model/kinds.rs:26-31` |
| Kinds in the app | Only DDP and DMX USB Pro. Art-Net, sACN and IDN exist in the code, but the app cannot reach them before #211 | `kinds.rs:13-22`; `docs/design/outputs-artnet.md:3`; `outputs-sacn.md:3` |
| DMX USB Pro widget | sends at most 40 a second. "a press waits for the widget's next period (at most 25 ms), never lost" | `docs/design/outputs-dmx-usb-pro.md:52`, `:80` |
| DDP at WLED | shows a frame only after more than 15 ms (about 62 a second) | `docs/design/outputs-ddp.md:51` |
| Art-Net | 44 or lower; node RefreshRate 0 to 44 means 44 | `docs/design/outputs-artnet.md:73`, `:166` |
| Press-to-light target | period + 5 ms, p95: 38.33 ms at 30, 27.73 ms at 44, 21.67 ms at 60 | `crates/engine-core/src/health.rs:143-149`, test `:781` `targets_at_nanosecond_edges` |
| Lateness target | 1 ms, p99 | `health.rs:141-142` |
| Press 1 ms before a deadline | in the first frame that can take it; measured press_to_light 3000 us | `health_on_the_wire.rs:725`, assertion `:756-759` |
| Output thread lead | wakes 3 ms before its frame | `crates/engine/src/lane.rs:71` |
| Catch-up limit | 10 frames late, then it skips to the grid | `crates/engine-core/src/lib.rs:923` |
| Measured lateness | p99 0.1 to 0.4 ms; 0.7 ms at 16 outputs of 64 universes; before the fix 12.6 ms | #109 thread (https://github.com/abossard/bossylights/issues/109) |
| macOS sleep jitter | p99 8 to 25 ms; Linux 100 us | https://github.com/abossard/bossylights/issues/23#issuecomment-6975267515 |
| Outputs with the same rate after a stall | both frames are in the next wake (a stall of 20.5 periods) | https://github.com/abossard/bossylights/issues/531#issuecomment-7395799093 |
