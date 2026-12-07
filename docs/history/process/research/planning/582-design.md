# #582 floor: two outputs cannot name one device

Planner, 3 Dec. Read on `main` at `3510582b`: a research agent mapped the code (9 questions). **Version 2 (12:07 UTC): an Opus checker read version 1 against the code and said NOT OK, with 12 findings. They are in.** **The lead decided decision 7: option b, and the rule and the wait are one pull request (mail 166).** The two main findings of the check: the project has the old device of a switch only until the publish, not until T9 (decision 7 is new), and row R9 was wrong. I read `project.rs:430-446, 552-561`, `front.rs:452-506, 874-884, 1764-1774, 1914-1936` and `opening.rs:74-90` myself.

```mermaid
flowchart LR
  S["SetOutput: output 2<br/>on the device of output 1"] --> U["Project::update<br/>compares the devices"]
  U --> R["refused: the reason<br/>names output 1"]
  S --> W["output 1 left the device,<br/>its old lane waits for T9"]
  W --> O["the front answers Opening,<br/>the server waits for T9"]
```

## The rule and the code

| What | Where | Says |
|---|---|---|
| The owner rule | `AGENTS.md:25` | no invalid project state: refuse the command. The one exception is a shared address of two fixtures (`docs/agents/owner-rules.md:20`) |
| The one place that refuses a `SetOutput` by a project rule | `crates/engine-core/src/project.rs:251-301` | two checks today: the run (`NoSuchUniverse`, `:257`) and `idle` (`Opening`, `:258`) |
| An output that changes holds two kinds | `project.rs:52-59`, `:113-125` | `Switching { was, to }`. `sends()` (`:515-531`) lists each output with its settled kind and its target kind |
| The project leaves `Switching` at `Opened`: the opener sends it at the publish (T5) | `project.rs:434-446`, `crates/engine/src/front.rs:1768-1770` | from then the project has only the new kind. The old lane holds its device until T9 |
| From `Opened` to T9 only the front knows the old device | `front.rs:1914-1936` | `Sender::project()` puts the old run back for readers. `pending_outputs` lists each output that waits for T9 |
| An edit of an output that waits for T9 gets `Opening` | `front.rs:874-884`, `:1008-1013`, `:1034` | the server waits for that output up to 10 s, then it prepares the edit (`crates/engine-server/src/lib.rs:1032-1046`, T12) |
| The open of a new DDP device waits until each device that was sent away is freed, up to 1 s. The open of a DMX USB Pro does not wait | `crates/engine/src/front/opening.rs:79-90` | |
| Outputs with no kind | `project.rs:77-87` | `Attached` and `Routed` (the doors of the tests) name no device |
| The kind names its device with plain fields | `crates/engine-core/src/model/kinds.rs:9-22` | `Ddp { address, color }`, `DmxUsbPro { adapter }`. `OutputKind` has no methods. The comment of the module says that a kind is data and nothing else (`:1-3`) |
| The project compares the full kind | `project.rs:260-262` | a change of only the colour order is `Open`, not `Keep` or `Restart` |
| An adapter number is a place in the list of adapters, sorted by serial number, at the first find. Then the output follows that serial number | `crates/outputs/src/dmx_usb_pro.rs:1094-1127`, `:1151-1171` | two numbers can reach one adapter after a hot-plug (row R17) |
| `engine-core` may not use `outputs` | `scripts/layers.mjs:19` | only `serde` and `ts-rs`. So the device of a kind is a calculation in `engine-core` |
| The same update runs in two places | `front.rs:513` (`Base::prepare`), `:473` (the replay of `check_pending_patch`) | `attach_device` (`:1841`) is a door of the tests: it sends no kind, so it never meets the check |
| `check_pending_patch` runs for a `Patch` while a switch waits for T9 | `front.rs:455-506` | it puts each such output back on its old kind and sends its `SetOutput` again, in slot order. Each of them is then `Switching` at the same time |
| A show file starts its outputs through `SetOutput` | `plans/507.md` on `wip/507`, D5 and D6' | not on `main`: today no show file holds an output. The plan of #507 says at its line 37 that it adds no check |
| Two outputs may send the same channels | `docs/design/show-file-format.md:160` | mirroring to two devices stays allowed |

## Decisions

| # | Decision | Why |
|---|---|---|
| 1 | The device of a kind is a calculation: the adapter number for `DmxUsbPro`, the socket address for `Ddp`. The colour order is not part of it. It compares names, not hardware | one strip has one address. No new crate edge. It goes into `project.rs`, or the comment of `kinds.rs:1-3` changes: the plan says which |
| 2 | The check is in the `SetOutput` arm of `Project::update`, after the run check and after `idle` | the answers `NoSuchUniverse` and `Opening` of today stay (`api.rs:488` expects `NoSuchUniverse` for an output that also names a taken address) |
| 3 | An output that is `Switching` holds the device of `was` and the device of `to`. That is from the admission to `Opened` | the old lane sends each due frame until the publish. An open that fails puts `was` back (T4) |
| 4 | The same output is never compared with itself | it is not a clash when an output changes its rate, run or colour order on its own device (`Keep`, `Restart`, `Open`) |
| 5 | The reason is a new `Refusal` with the number of the output that holds the device | the window can say which output to change. Its word and its row in the catalog come first (#102, with #579) |
| 6 | No rule in the reader of the show file | the file passes `Project::update`. One rule, one place |
| 7 | From `Opened` to T9 the old lane still holds its device: the front answers `Opening` to a `SetOutput` of another output that names it, and the server waits for T9 as it does for T12 | the next table |

### Decision 7: the time from `Opened` to T9

Output 1 changed from X to Y and waits for T9. Output 2 asks for X.

| Option | What happens | Cost |
|---|---|---|
| **b (decided by the lead, mail 166): the front answers `Opening`, the server waits** | no state has two outputs on X: not the project, not the view of a reader, not the replay of `check_pending_patch`. A script or a show file that moves X from output 1 to output 2 gets `Accepted` after T9 | a check beside `check_handoff` (`front.rs:874-884`) that compares the device of the command with the old device of each output in `pending_outputs`. The wait of the server (`engine-server/src/lib.rs:1032-1046`) also waits for that output. T12 in `docs/design/output-cutover.md` gets the device |
| a: the project accepts | a reader can see outputs 1 and 2 on X until T9 (`Sender::project()`). A DMX USB Pro shows `NotFound` until the adapter is free. A `Patch` in that time is refused with the new reason, although the project is valid: the replay makes output 1 `Switching { was: X }` again | the replay of `check_pending_patch` must leave out the device check: a second way into the project |

Option b follows the owner rule for each reader, and it uses the answer that the same time has today for the output that switches. The rule stays in one place (the project). The time until T9 stays in its one place (the front).

## State rows

The rows R1 to R8 are in the issue. Row R6 of the issue says "until the change ends": that is `Opened` for the project (decision 3) and T9 for the front (decision 7). Rows that the map and the check add:

| # | State | Event | Expected |
|---|---|---|---|
| R9 | output 1 changed from X to Y and waits for T9 | a `Patch`: `check_pending_patch` sends the `SetOutput` of output 1 again | the answer of today. The patch check never refuses with the new reason: with decision 7 no admitted state has a second output on X or on Y |
| R10 | output 1 is `Attached` or `Routed` (no kind) | `SetOutput` of output 2 on any device | accepted: output 1 names no device |
| R11 | output 1 on X | `SetOutput` of output 2 on X with a run that does not exist | `NoSuchUniverse`: the run check is first |
| R12 | output 1 DDP on `ip:4048`, `Rgb` | `SetOutput` of output 2 on `ip:4048`, `Rgbw` | refused |
| R13 | output 1 DDP on `ip:4048` | `SetOutput` of output 2 on `ip:4049` | accepted: the engine compares addresses only. A WLED reads DDP on port 4048 only |
| R14 | outputs 1 and 2 on two devices with the same universes | | accepted: mirroring |
| R15 | output 1 changed from X to Y and waits for T9 | `SetOutput` of output 2 on X | `Opening` from the engine. The server waits, then `Accepted` after T9. No reader sees two outputs on X |
| R16 | output 2 changed from Y to Z and waits for T9 | `SetOutput` of output 1 from X to Y | as R15 |
| R17 | output 1 is on adapter 2 and holds serial number B. Adapter A is unplugged. | `SetOutput` of output 2 on adapter 1, which is B now | accepted: the numbers are different. Output 2 shows `NotFound` while output 1 holds B |
| R18 | output 1 is set on adapter X, which is not connected (`NotFound`) | `SetOutput` of output 2 on adapter X | refused, as R1 |
| R19 | output 1 DDP on `ip:4048`, `Rgb` | `SetOutput` of output 1 on `ip:4048`, `Rgbw` | accepted: the same output (`Open`) |
| R20 | the state of R15, the server waits | the engine stops, or 10 s pass | `Stopping`, or `Opening`: the answers of T12 |

## Tests and tools that hold the answer of today

Each uses one DDP address or one adapter for two outputs. Each gets its own socket, or a new expected answer.

| Where | Today |
|---|---|
| `crates/engine-core/src/project.rs:1556-1567` | outputs 1 and 2 on `EXAMPLE`, each `unwrap()` |
| `crates/rig/tests/pixels.rs:221-224`, `:250-256` | the helper `streaming` |
| `crates/engine-server/tests/scenarios/wire/dmx_usb_pro.rs:295-299` | `Ok`, `Ok`: the expected answer changes to the refusal |
| `crates/engine-server/tests/scenarios/wire/streams.rs:141-149` | one socket for outputs 1 and 2 |
| `crates/engine-server/tests/scenarios/wire/last_pixel.rs:146-149` | expects `StreamsFixture`, which `Base::prepare` gives after the project (`front.rs:556-557`): the new refusal would come first |
| `crates/engine-server/tests/api.rs:488-604` (helper `:679-683`), `:964-975` | output 2 with the address of output 1. #572 gives `add_2` its own address |
| `crates/engine-server/examples/lateness.rs:118-134`, `send_to_frame.rs:356-370` | the scorecard examples send each output to one address |
| `crates/engine-server/examples/hidden_window.rs:43-51` | outputs 1 and 2 on one DDP address, and it fails unless both answers are `Accepted`. `docs/spikes/hidden-window.md:31` uses it |
| `e2e/` | no spec has two outputs on one address |

## Other places that list each reason

| Where | Change |
|---|---|
| `ui/src/engine-api.ts:104` | made again from `Refusal::decl` (`crates/wire/src/lib.rs:286`) |
| `research/ux-catalog/contract-audit.json:141-178` | 38 reasons today: the new one is the 39th |
| `ui/src/PlaybackControls.tsx:58-66`, `ui/src/picture.ts:135` | the window has one general text for most reasons. The catalog row says the text of the new one |
| `docs/engine.md:189` and the output tables `:447-472` | the `SetOutput` row and the machine of an output get the refusal |
| `docs/design/output-cutover.md`, T12 | the wait for an output that holds the device (decision 7) |

## Slices

| # | Pull request | Dark or on | Proves |
|---|---|---|---|
| 1 | The catalog rows for the new reason and for #579 | no code of the product | the word is approved (#102) |
| 2 | The project refuses a second output on a device that another output holds, and the front holds the device until T9 (closes #582) | on | rows R1 to R20, with an end-to-end test of the DMX frames of output 1 after the refusal |

The rule and decision 7 are one pull request. With the rule alone, a `SetOutput` in the time of row R15 is accepted, and a `Patch` after it is refused though the project is valid.

## Lanes

| With | Shares | Order |
|---|---|---|
| #507 slice 2 | `project.rs` (`Settled::Kind` and `Opening` get the rate), `front.rs` (`check_show`) | #507 slice 2 first. Row R15 comes at each load of a show that moves a device from one output to another: the wait of the server lets it load. The plan of #507 says which project its save writes: with decision 7 no view has two outputs on one device |
| #572 | rows R2 and R6 need two edits in progress; `api.rs:964-975` | #572 first |
| #583 | `front.rs` and `tick.rs` do not meet: #583 changes only `tick.rs` | no order |
| #211 | the same rule for sACN and Art-Net (its box: one universe at one destination) | #211 uses the calculation of decision 1 for its kinds. Open for #211: two kinds that reach one receiver (DDP to `:4048` and Art-Net to `:6454` on one WLED; sACN multicast and unicast) |
| `engine-core` `api` (hot) | the new `Refusal` | one owner at a time: after #524 and #531 are merged, or agreed with area A |

## Not checked

- Nobody ran two DDP outputs on one address: what the strip shows is from the code. Nobody checked what a WLED does with two sources.
- The name of the reason and its text.
- The mutants of the new check.
- Row R17: what output 2 finds when adapter A comes back. That an adapter number is not an identity is the cause of #514: the row is in a comment there (lead, mail 166).
- The engine has no undo of a `SetOutput` today (`docs/design/controls.md:99` has only the control). A later undo sends a `SetOutput` through `Project::update`, and the rule can refuse it.
- If an end-to-end test can get the UDP port of a socket that an earlier test closed.
- The Art-Net, sACN and IDN modules of `crates/outputs`.
- Option b of decision 7 has no Opus check yet: the plan of #582 gets one.
