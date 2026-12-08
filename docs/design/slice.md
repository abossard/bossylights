# The first deep slice

This is Phase 3 of #673. A pad press starts a look, Master scales it, and Blackout makes it dark. The wire and the screen show the same value.

Design parameters: DP1.1, DP3.1, DP2.1, DP2.2, DP2.3, DP4.1, DP5.1 ([matrix.md](axiomatic/matrix.md)).

```mermaid
flowchart LR
  H["Hand<br/>pad, Master fader, Blackout"] --> Q["Command queue<br/>DP1.1"]
  Q --> P["Play slot<br/>PlayId::next, DP3.1"]
  Q --> M["Master<br/>one byte, DP2.2"]
  Q --> B["Blackout<br/>BlackoutHold::step, DP2.3"]
  P --> X["Mixer<br/>latest wins, DP2.1"]
  X --> F["Frame bytes"]
  M --> F
  B --> F
  F --> O["Outputs<br/>DP4.1"]
  F --> V["Frame view<br/>DP5.1"]
```

## Statecharts

Each statechart has one type and one transition function (docs/coding.md, rule 3). Both engines call the same function. The in-browser engine has no copy of it.

### The play of a pad

| Part | Where |
|---|---|
| Type | `PlayId` (slot, generation) and `PlayState`, `crates/engine-core/src/playback.rs` |
| Transition | `PlayId::next` takes the slot of the same look at the same rank, or else the first free slot. It gives the next generation, which is never 0 |
| Callers | `crates/engine/src/front.rs` (`Change::StartLook`), `crates/browser-engine/src/lib.rs` (`fn look`) |
| The gesture on the screen | `padGesture`, `ui/src/controls/machines.ts` |

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Idle
  Idle --> Playing: pad press, a free slot<br/>new generation
  Idle --> Idle: pad press, no free slot<br/>refused PlayFull
  Idle --> Idle: pad press, no such look<br/>refused NoSuchLook
  Playing --> Playing: pad press again<br/>same slot, new generation, wins again
  Playing --> Kept: stop
  Kept --> Playing: pad press<br/>same slot, new generation
  Kept --> Idle: release
  Playing --> Idle: release
```

On each channel, the play that started last wins (DP2.1). A refused press changes nothing.

### Blackout hold and latch

| Part | Where |
|---|---|
| Type | `BlackoutHold` (latched, holders), `crates/engine-core/src/lib.rs` |
| Transition | `BlackoutHold::step` takes the hold of one hand and an event. It returns a `BlackoutStep` |
| Callers | the book of hands, `crates/engine/src/blackout.rs`; the one hand of `crates/browser-engine` |
| The gesture on the screen | `blackoutGesture`, `ui/src/controls/machines.ts` |

```mermaid
stateDiagram-v2
  direction LR
  state "Latch off" as Off
  state "Latch on" as On
  [*] --> Off
  Off --> On: SetBlackoutLatch on
  On --> Off: SetBlackoutLatch off
  state "One hand" as Hand {
    state "Not held" as Free
    [*] --> Free
    Free --> Held: Blackout on
    Held --> Free: Blackout off
    Held --> Free: the hand drops
  }
```

The output is dark while the latch is on or any hand holds Blackout. Blackout changes only the output. It keeps the winner and Master, so Blackout off gives back the values from before.

A channel that no light uses follows Blackout. A raw hold on that channel goes dark under Blackout.

### Master

| Part | Where |
|---|---|
| Type | the level of modifier slot 0, one byte, `crates/engine-core/src/channel.rs` |
| Transition | `SetMaster { level }` sets the level to `level`. Blackout does not change it |
| On the screen | the Master fader. It shows percent on the screen and sends a byte on the wire. `masterLevel` and `masterPercent`, `ui/src/controls/commands.ts` |

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Level: 255 at start
  Level --> Level: SetMaster level<br/>0 to 255
  Level --> Level: Blackout on or off<br/>no change
```

The output byte is `round(value × level / 255)`, with one rounding (nfr.json N3). The fader sends `round(percent × 255 / 100)`, so 50% sends 128.

## Fixes

| Bug | Failing test first | Fix |
|---|---|---|
| The Master fader sends 0 to 100, the engine reads 0 to 255 | `controls.test.mjs`: Master in percent and bytes. `catalog.spec.ts`: End sends `SetMaster 255` | `masterLevel` and `masterPercent`. The catalog and the live fader send the byte |
| No view draws `frame` (#634) | `e2e/live-press.spec.ts`: the frame view shows the bytes on the wire | `ui/src/FrameView.tsx` shows one cell for each channel, and shows each channel that is not at 0 as text |
| A raw hold on a channel that no light uses stays on under Blackout | `contract/port.test.mjs`: the marker is 0 under Blackout. Red on both engines | `Channels` in the core makes such a channel follow Blackout. This replaces the Blackout part of cx-3 (#251), because #5.R4 says that all light goes dark |

## Formal model

TLC checks `model/Slice.tla` when you run `npm run model`. The model has two hands, one command queue, the slice commands and the marker. [model/README.md](../../model/README.md) lists the invariants.

| Run | States | Time | Result |
|---|---|---|---|
| `PLAYS = 3`, 3 commands for all hands | 2,565,961 distinct, depth 16 | 20 to 22 s | all 10 invariants and properties pass |
| `PLAYS = 1` | 2,563,933 distinct | 18 s | pass, `PlayFull` reached |

TLC finds each of these faults in a broken copy of the spec:

- The marker is 77 under Blackout (`BlackoutDark`).
- The marker is read before the queue takes it (`MarkerHoldsAllBefore`).
- Blackout sets Master to 0 (`MasterKeptUnderBlackout`).
- A refused look counts the generation up (`RefusalChangesNothing`).
- The lowest slot wins (`LatestPressWins`).

## Property tests

Both suites send generated lists of slice commands and compare the result with the slice model. The commands are a pad press of look 1, 2 or 9, Master 0 to 255, the Blackout hold and the latch. Both suites run the lists of `contract/slice-sequences.json` first.

| Suite | Engines | Runs | Time |
|---|---|---|---|
| `contract/slice.test.mjs`, fast-check | in-browser engine, Rust engine: the frame bytes of each, also against each other | 30 | 2.2 s |
| `contract/slice.test.mjs`, fast-check | in-browser engine | 300 | 0.3 s |
| `crates/browser-engine/tests/slice.rs`, proptest | the core, Rig and looks of the in-browser engine, natively | 256 | 0.2 s |

Each suite fails at once when the model rounds down instead of to the nearest byte.

## Mutation tests

`cargo mutants` runs on the slice code of `engine-core`: `apply_winners`, the scales, `configure`, `BlackoutHold` and `PlayId::next`.

| Run | Caught | Missed | Unviable | Score |
|---|---:|---:|---:|---:|
| First | 48 | 16 | 6 | 75% |
| With the Blackout table test in the core | 59 | 5 | 6 | 92% |

The 5 survivors delete a field of `State { .., ..state }` in `State::apply` and `State::launch`. The fields are outputs, mix rules, launches and the tempo clock. These fields are outside the slice.

## Garage demo

`research/rig-viz/slice-demo.mjs` plays the slice on both engines in the garage scene. It has three sources: the frame of the picture of each engine, and the DDP bytes of the Rust engine. `STEP_MS=enter` plays one step for each Enter.

```sh
node research/rig-viz/server.mjs
npm run build:wasm && cargo build -p engine-server && node research/rig-viz/slice-demo.mjs
```

| Step | Rust engine | In-browser engine | Bytes of the first pixel |
|---|---|---|---|
| pad press: Warm | Started | Started | 255 128 0 0 |
| Master 50% | Accepted | Accepted | 128 64 0 0 |
| Blackout held | Accepted | Accepted | 0 0 0 0 |
| Blackout let go | Accepted | Accepted | 255 128 0 0 |
| pad press: Blue, the latest press wins | Started | Started | 0 32 255 0 |
| Blackout latch on, Master 100% under it | Accepted | Accepted | 0 0 0 0 |
| pad press: no such look | Refused NoSuchLook | Refused NoSuchLook | 0 32 255 0 |

## Review

Screenshots are in [docs/images/slice](../images/slice). The reviewer is Gemini 4 Neon over the Copilot CLI, with reasoning xhigh and long context. It uses the review items of [docs/review.md](../review.md).

| Item | Requirement | Result |
|---|---|---|
| R1 | FR3.1 a pad press starts the look: bytes 255 128 0 | Accept |
| R2 | FR2.2 Master 50% = 128 | Accept, on the second capture |
| R3 | FR2.3 Blackout dark, Master kept | Comment: the pad still shows NOW under Blackout |
| R4 | FR5.1 the same value on the wire and the screen | Accept, on the second capture |
| R5 | #3.R2 the state is visible | Comment: no show name, no output on or off |

The first garage capture changed the source in one page and lagged behind a timed script. Gemini then saw Master 50% brighter than 100%. The relay had the correct bytes at each step. The second capture uses one page for each source and moves by hand from step to step.

### Verification on the running app

Six Sonnet agents and Gemini 4 Neon ran scripts on release engines, the DDP wire, the UI and the in-browser engine ([docs/testing.md](../testing.md), step 4). A finding counts only when a second agent ran its script again and confirmed it. Each confirmed finding got a failing test first, then the fix.

| Finding | Failing test first | Fix |
|---|---|---|
| ui-08: fast Master key steps lose steps. A picture of an earlier step cleared the target | `ui/src/controls.test.mjs`, the table "the target of a control" | `targetStep` and `shownValue` in `ui/src/controls/machines.ts`. `inputTarget` and `MasterFader` use them |
| master-12, master-13: the Value channel of an HSV light stays lit under Blackout and Master | `crates/rig/tests/channels.rs`, three HSV rows | the Value channel follows Blackout and Master as an emitter does (`rule` in `crates/rig/src/channels.rs`) |
| ui-12: the refusal line moves the pads (#433) | `e2e/live-press.spec.ts`: a refused press is shown without moving the pad | each pad cell keeps three lines for its refusal (`ui/src/style.css`) |
| agree-20, 23 to 25, Gemini 14 and 15: the in-browser engine shows an old step after `PutStep`, a strip or a move over a universe border goes wrong, `StopLook` and `EndFlash` are refused | `crates/browser-engine/tests/agree.rs` | `crates/browser-engine/src/lib.rs`. Open: `StopLook` with `End::Keep` is still `NotACommand` |
| agree-21, 22: in the Rust engine, a press passes an earlier edit of the same connection | `crates/engine-server/tests/api.rs`: a press behind an edit of its connection sees that edit | by DP1.1, a press waits until each earlier request of its connection is admitted. It never waits for a device open or a show write (#530). [docs/engine.md](../engine.md) has the rule |
| wire-06: the frame view shows bytes that no output sends | `ui/src/picture.test.mjs`, 8 rows "sent channels", and the e2e check of the frame view | by FR5.1, the frame view marks each channel that no output sends (`data-sent="false"`) |

Refuted:

- agree-34: a `Query` after a pipelined command of the Rust engine shows the old picture. This is correct by DP5.1: the picture is the frame that went out. The marker is the sync (`MarkerHoldsAllBefore`).
- The findings on the Theory Lab (pads-03b, agree-27, Gemini 16 to 19) are void: the Lab is not in the contract now.

Checks after the fixes:

| Check | Result |
|---|---|
| `npm run model` | 2,565,961 distinct states, depth 16, 26 s, all 10 invariants and properties pass |
| `npm test` | pass. Contract 27 (25 port tests on 2 engines, 2 property tests), e2e 22 and 12, catalog 330 |
| A slice model that rounds down | both property tests of `contract/slice.test.mjs` fail at once |
