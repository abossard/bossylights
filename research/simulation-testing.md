# How to simulate the real engine from a seed

Question: how does BossyLights get a deterministic simulation harness around the real core and the real UI? The harness has a seed, a simulated clock, injected faults, the invariants of `model/Slice.tla` as runtime checks, and a visual end-to-end view. The research collected 40 claims in five groups from primary sources: simulation testing, trace validation, visual tests, agents and real-time systems. A check opened each source: 36 claims hold as stated, 4 hold after a correction (marked "corrected"). The earlier research is [code-verification.md](code-verification.md), finding 9.

## Result

| # | Finding | Evidence | Date |
|---|---|---|---|
| 1 | A run is deterministic only when the test controls four sources: execution, entropy, time and I/O | S2 (corrected): one thread, all RNGs seeded, no physical clock, no I/O outside the simulation. Randomized HashMap order is a subtlety, not a fifth source. 17 notable bugs. RSLCPP: one process, one thread, a first-in-first-out executor. 600 of 600 runs gave the same hash on 6 CPU models | 2025-04-02. 2026-11-07 |
| 2 | The cheapest way is a core that reads no clock. The caller gives the time | Polar Signals: state machines with `receive(message)` and `tick(curtime)`, 1 PRNG, all faults in the message bus, 2 critical bugs. kSTEP: `tick()`, `tick_repeat(n)` and `tick_until(predicate)` on the real Linux scheduler, 7 bugs reproduced and 4 new. Bevy 0.20.1 `TimeUpdateStrategy`, embassy-time 0.5.2 `MockDriver.advance`, the Fuchsia synthetic clock (2022) | 2025-07-08. OSDI, July 2026. Docs read 2026-12-08 |
| 3 | Time moves only when all ready work is done | RSLCPP moves time after the executor finished all ready callbacks, then jumps to the next timed callback. kSTEP moves the mocked clocks only after a tick finished on all controlled CPUs. Lingua Franca (corrected): each event has a tag (time, microstep). 0 of 15 callback pairs changed order, against 12 of 15 under default ROS 2. Logical execution time: Theorem 1 says that the behaviour depends neither on the scheduling nor on the platform. Its evaluation measured speed and memory only | 2026-11-07. OSDI, July 2026. 2026-06-09. 2026-11-30 |
| 4 | A simulated clock cannot measure real lateness | Zephyr native simulator: "No time passes while the CPU is running". Code that depends on its own execution speed does not work as expected | Docs read 2026-12-08 |
| 5 | A simulator is not deterministic until a test proves it | CARLA: 40 of 128 scenarios were potentially flaky in 10 repeats. MetaDrive: 0 of 200. Causes: asynchronous tasks, floating point, system time, the game engine. S2: a CI meta test runs the same seed again and compares the TRACE logs. Box2D: the CI compares a hash of the state on each pull request. The author calls determinism "a brittle feature" | 2025-07-02. 2025-04-02. 2024-08-27 |
| 6 | The simulator checks invariants on the internal state at each step. The seed and the commit replay the run | TigerBeetle: 1 process, simulated time, a safety check at each commit, a liveness check in each replica. The seed and the Git commit hash replay the exact simulation | Blog 2026-08-20. Docs read 2026-12-08 |
| 7 | The fault model and the workload have blind spots | Jepsen on TigerBeetle: the fault model corrupted full sectors and never one bit. The query workload kept two indexes in sync. 0 of the 4 query fuzzers found issue 2544. "Be wary of introducing unintended constraints in fuzzer workloads" | 2025-06-06 |
| 8 | A "sometimes" assertion proves that a situation occurred. The states of a model can be the coverage measure | Antithesis (corrected): five assertion types. A sometimes assertion fails until it passes one time. "Code coverage only covers locations, while sometimes assertions cover situations". ModelFuzz: the states of a TLA+ model as coverage, 13 unknown bugs, 4 of them found only with model guidance | Docs read 2026-12-08. 2025-08-31 |
| 9 | Trace validation connects a TLA+ model to production code with few log lines | Microsoft CCF: 63 kLoC of C++, 15 log statements at linearization points, a Trace spec of 369 lines on a spec of 1134 lines, 6 bugs before production. A deterministic driver uses one global clock and injects the faults. Base method: JSON lines, a line counter, each action conjoined with `IsEvent`. Only a subset of the variables must be in the trace | NSDI 2025. September 2024 |
| 10 | Trace validation has limits | A failed validation gives the longest matching prefix, not a counterexample. An incomplete trace can be accepted in error (Cirstea et al.). A mismatch has three causes: faulty logging, a wrong mapping or model, a real bug (CCF, Antithesis). Cost of TLC: not measurable for 23 to 47 steps, 34.8 times for 20,485 steps. Tracing overhead: median 23% (TraceLink). Depth-first search: less than 1 s, against about 1 hour breadth-first (CCF) | September 2024. NSDI 2025. October 2025. 2026-11-19 |
| 11 | Trace validation fails when the model and the code do not match from the start | MongoDB: about 10 weeks, 0 traces matched. Causes: the cost of a state snapshot, a spec written long after the code, atomic steps that the code does not have. Advice: write the spec first, and model events that are easy to observe. Antithesis: validation is harder when the spec is two abstraction levels above the code | 2025-06-02. 2026-11-19 |
| 12 | The other direction works too: the model makes the tests | MongoDB: 4,913 tests generated from a TLA+ model, 100% branch coverage against 21% for handwritten tests. Quint Connect: a `Driver` replays each model step, `State::from_driver` maps real state to model state, the library asserts equality after each step. `QUINT_SEED=42 cargo test` reproduces a failure | 2025-06-02. 2026-02-13 |
| 13 | The checker needs its own test | Antithesis on etcd-raft and HashiCorp Raft: mutated specs must fail the proofs, mutated stored logs must fail trace validation, mutated software must fail the tests. 7 patches, 2 new issues | 2026-11-19 |
| 14 | Concurrent logs need a search for the order. One monitor can check tests and production logs | OmniLink: each event has a start time, an end time and the action name. TLC searches a total order. WiredTiger: about 1 person-day for the adaptor actions. PObserve: a log parser maps one log line to events. The same monitors run in JUnit tests and on production logs | 2026-11-05. Docs read 2026-12-08 |
| 15 | Each Rust simulation library controls a different source | Turmoil 0.7.2: tokio hosts, network and file system in one thread. Shuttle 0.9.11: std threads, "Shuttle is not sound", and schedules of an earlier version can fail to replay. Loom 0.7.3: exhaustive, for small cases. madsim 0.2.34. S2 (corrected) added libc overrides for time and entropy on top of Turmoil | Read 2026-12-08 |
| 16 | Playwright puts the page time under test control | `page.clock` replaces Date, the timers, requestAnimationFrame and performance: 8 API groups, since v1.45. `install` comes first. `runFor` fires all timers and animation frames. `fastForward` fires each due timer at most once. BossyLights has @playwright/test 1.65.0 and no `page.clock` call | Docs read 2026-12-08 |
| 17 | A picture is a weak oracle. Compare the state | three.js seeds Math.random, fixes the time and replaces requestAnimationFrame. It still needs a tolerance, 3 attempts and an exception list. Visual flakiness is 37.2% of all flaky cases in a study of 262 cases. The most frequent structure type is a look before the render is complete (62 cases). Box2D compares a hash of the transforms, not a picture | Read 2026-12-08. 2026-02-19. 2024-08-27 |
| 18 | A picture oracle without a golden image exists | Janus, Visual Delta Consistency: for two inputs with a small difference, all renderers must agree whether the picture changes. 34 browser bugs, 26 confirmed | 2025-05-02 |
| 19 | WebAssembly has few sources of nondeterminism. Headless WebGL needs explicit flags | Wasm 3.0 has a deterministic profile. It names two sources: the NaN values of float operators, and relaxed SIMD. Chrome removes the automatic SwiftShader fallback. The software path is `--use-gl=angle --use-angle=swiftshader-webgl --enable-unsafe-swiftshader` | 2025-09-17. 2025-02-13 |
| 20 | The fixture model limits the fidelity of a visualizer | Capture 2025 (corrected): 2 measured corrections (zoom response, wheel rotation speed), each done "together with a lighting console, the real fixture and a camera". grandMA3 2.3 fixed a new DMX curve that "would not be applied to the output". That fidelity comes from calibration is an inference from these features | 2025-04-23. Read 2026-12-08 |
| 21 | Property tests of a real web UI exist. Their replay needs a deterministic base | Bombadil v0.8.1: properties in TypeScript with `always`, `next` and `eventually`. "Reproductions are not guaranteed to succeed". Replay is perfect only in the deterministic hypervisor of Antithesis | 2026-12-04. 2026-01-28 |
| 22 | An agent finding counts when it has a script that fails | Agentic property tests: 56.0% of 50 sampled reports were valid, and 18 of the 21 top-scored reports. Each report has the failing input and a script. Meta: assessors decreased the review load by 70%, and 8 of 41 candidates were true. Firefox: 22 vulnerabilities, each report with a minimal test case, a proof of concept and a patch | 2025-10-10. 2026-01-30. 2026-03-06 |
| 23 | Agents translate. Deterministic tools check | 30 LLMs wrote TLA+: the best semantic correctness was 8.6%. SysMoBench: the best conformance on Etcd Raft was 15.38%. 41.9% of liveness properties were violated, against 8.3% of safety properties. Malachite: the LLM changed the spec and the code, and the typechecker, simulator and model checker did the checks. Antithesis skills let an agent write a workload, launch a deterministic run and triage it. No bug counts are published | 2026-06-04. 2026-01-28. 2025-11-17. 2026-03-25 |
| 24 | A check is only as good as its test | OpenAI audit of SWE-bench Verified: at least 59.4% of the 138 audited problems had flawed tests. 35.5% enforce implementation details | 2026-02-23 |

## The design of the simulation harness

```mermaid
flowchart LR
  S["Seed"] --> G["Generator<br/>crates/sim, one PRNG"]
  G --> P["Script<br/>commands, times, faults"]
  P --> R1["Runner 1<br/>the core, native, 1 thread"]
  P --> R2["Runner 2<br/>the same core as WebAssembly"]
  P --> R3["Runner 3<br/>stepped engine behind the API"]
  P --> R4["Runner 4<br/>real UI and garage scene"]
  R1 --> T["Trace<br/>one JSON line for each event"]
  R2 --> T
  R3 --> T
  R4 --> T
  T --> C["Runtime checks<br/>the invariants of Slice.tla"]
  T --> V["TLC<br/>SliceTrace.tla"]
  C --> F["Failure<br/>seed, short script,<br/>expected and actual value"]
  V --> F
```

Four decisions follow from the findings:

1. The script is data. The seed makes the script, and the script replays the run. A script file still replays after the generator changes (findings 6 and 15).
2. Each runner writes the same trace lines. One checker reads them, in a test and from a file (finding 14, PObserve).
3. The bytes are the oracle. A picture is evidence for a person (findings 17 and 20).
4. BossyLights adds no simulation library now. The core already takes the time as an argument (findings 2 and 15).

### What runs the real core

| Runner | Real code | Threads | The time comes from | Deterministic |
|---|---|---|---|---|
| 1 Core | `Browser` of `crates/browser-engine`, native: `engine-core`, `rig`, `looks`, `wire` and the join code | 1 | the `at` argument of `request` and `tick` | yes, by construction |
| 2 WebAssembly | the same crate as `browser_engine.wasm`, in Node through `browserPort` | 1 | the `now` function of `browserPort` | yes. It must give the trace of runner 1 |
| 3 Engine | `engine_server::serve` on `Engine::start_stepped`: the front, the one queue, the tick thread, the output threads and the API. `crates/engine-server/tests/launch_on_beat.rs` has this pattern | tick, one for each output, free, reopen, tokio | `Wakes` | the logical order only. The meta test proves it |
| 4 Page | the real UI in Chromium on the in-page engine or on runner 3, and the garage scene | browser | `page.clock` | in-page engine: yes. Rust engine: the logical order only |

Runner 1 runs the large seed sets, because it is fast and exact. Runner 3 is the only runner with a queue, more than one hand, and outputs. The in-browser engine has one hand, no queue and no outputs. The harness records this difference in the trace. It does not hide the difference (finding 7).

### The seed and the script

| Part | Design |
|---|---|
| Seed | one 64-bit number. The run prints the seed and the commit hash first (findings 2 and 6) |
| Generator | `plan(seed)` in `crates/sim`: a calculation with its own small PRNG. A `calc` crate has no `std`, so the compiler stops a clock or OS entropy (finding 1) |
| Script | JSON: `{ seed, commit, setup, steps }`. A step has `at_us`, a hand, and one of: a wire command, the marker, a fault |
| Commands | the wire commands, unchanged. A list of `contract/slice-sequences.json` is a script without times and faults. These lists run first, as today |
| Shrink | the harness removes steps while the replay still fails. The short script goes into `contract/slice-sequences.json` (the rule of `docs/testing.md`, step 1) |

The generator must not constrain the workload (finding 7). Today each property test sends at most 12 commands of 4 kinds from one hand. The generator adds:

- two or more hands, each with its own marker channel
- time gaps from 0 µs (two commands in one wake) to seconds (many ticks between two commands)
- Master with more weight on 0, 1, 127, 128, 254 and 255
- a setup with 33 looks, so that `PlayFull` can occur (`PLAYS` is 32)
- the four faults of the fault plan

The Master fader of the UI sends `round(percent × 255 / 100)`: 101 of the 256 levels. A hand on the API sends the other levels.

"Sometimes" checks prove that the seeds reached each situation (finding 8). A set of seeds fails when one of these was never true:

| Sometimes |
|---|
| a press refused with `NoSuchLook`, with `PlayFull`, with `QueueFull` |
| a press of a look that plays: the same slot, a new generation |
| Master set while the output is dark |
| the Blackout hold and the latch on together, then the hold let go |
| a hand dropped while it held Blackout, and the output is lit again |
| two commands of two hands in one wake |
| a late tick while commands wait |
| an output frame dropped, and the next accepted frame has the bytes of the picture |

The harness counts these in the trace. It does not use the Antithesis SDK now. The SDK stays an option, because it writes the same data as JSON when `ANTITHESIS_SDK_LOCAL_OUTPUT` is set.

### The clock and the tick

The script holds one logical time, `at_us`. The harness moves to the next event: the next step of the script or the next tick. Time moves only when all ready work is done (finding 3).

| Runner | One step |
|---|---|
| 1 | `request(text, at)` for a command. `tick(at)` each 1/44 s, the `RATE` of `ui/src/browser-port.ts` |
| 2 | `browserPort(module, () => at, universes)`. The harness reads pictures with `Query`. `Subscribe` starts a `setInterval` on the wall clock of Node, so the harness does not use it |
| 3 | `wakes.hold()` at the start. Then `wakes.set_time(at)`, the send, and `wakes.wake()`. `wakes.cut()` and `wakes.finish()` put a command after the cutoff of a wake |
| 4 | `page.clock.install({ time: 0 })` before the page loads, then `pauseAt`. Each step is one gesture and one `runFor` |

Runner 3 has threads, so each step ends with a wait for rest:

1. The tick waits again (`Wakes::wake` returns).
2. Each `Handed` event has its `Came` event (`Wakes::events`).
3. `Snapshot::applied()` is equal to `Sender::sent()`.

The page clock controls the in-page engine fully. `ui/src/engine.ts` gives it `performance.now()`, and `browser-port.ts` makes the frames with `setInterval`. `page.clock` replaces both (finding 16).

Limit: no runner measures lateness (finding 4). `scripts/check-timing.mjs` and the scorecard keep the wall clock.

### The fault plan

| Fault | How the harness injects it | What must hold | Runner |
|---|---|---|---|
| Lost output | An `Open` adapter wraps each device in `Faulty`. Its `take` returns `Outcome::Dropped` for the frames that the script names. `EveryOther` in `launch_on_beat.rs` is the pattern. Second form: the UDP listener of the harness drops one DDP packet | The state and the picture do not change. The health counts the frame. The next accepted frame has the bytes of the picture | 3 |
| Dropped connection | The harness closes the WebSocket of one hand. The server calls `Sender::drop_hand` | The model action `Drop`: the Blackout hold of this hand ends. Master and the latch stay. The hand gets no more replies. In the page, the UI shows the loss and connects again after `RETRY_MS`, 1000 ms of page time | 3, 4 |
| Full queue | The tick is held. One hand sends more than `QUEUE` (256) commands | Send 257 is refused with `QueueFull`. The replies stay in send order. The refused commands change nothing. After the wake, `applied` is equal to `sent` | 3 |
| Late tick | `wakes.wake_at(at + late)`. Runners 1 and 2: the next `tick` gets a later `at`. Page: `clock.fastForward` | The frame is the function of the state at that time. No command is lost. The reply order holds | 1, 2, 3, 4 |

`Outcome::Failed` and `Wakes::fail_tick` exist too. They start the reopen thread and the end of the engine. They come after the four faults, because the reopen thread has its own timing.

### The invariants of `model/Slice.tla` as runtime checks

The checker reads one observation from each picture. This is the mapping from real state to model state (finding 12, `State::from_driver`):

| Model | Real state |
|---|---|
| `st.master` | `state.master` of the picture |
| `st.latched`, the size of `st.holding` | `state.blackout_hold.latched`, `state.blackout_hold.holders` |
| `st.plays` | `state.plays`: slot, generation and look of each play |
| `st.raw[h]` | the held value of the marker channel of hand `h`, in `universes` |
| `picture.frame` | `frame`: bytes 1 to 3 are `light`, the marker channels are `raw` |
| `sent`, `replies`, `markerAt`, `pressed`, the set `holding` | the harness counts them from the requests and the replies. The engine does not log them |

The checker runs after each tick, not only at the end of a script (finding 6).

| Invariant | Runtime check |
|---|---|
| `TypeOK` | each reply parses as a `wire` reply. Each frame byte is 0 to 255 |
| `RepliesInSendOrder` | each hand has at most one reply for each request, and no reply without a request. Reply `i` has the kind that the reference model gives for request `i`. The generations of the `Started` replies of one hand rise |
| `FrameIsAFunctionOfState` | the frame of each picture is equal to the frame that the reference model calculates from the state of the same picture. Bytes 4 to 6 are equal to bytes 1 to 3. All other channels are 0, without the markers |
| `BlackoutDark` | when `state.blackout` is true, each byte of the frame is 0, also each marker channel. Runner 3: the bytes that `Faulty::take` gets for this wake are 0 too |
| `MasterKeptUnderBlackout` | for each `Blackout`, `SetBlackoutLatch` and drop: Master after the step is equal to Master before. When the picture is not dark, bytes 1 to 3 are the winner look under Master, with one rounding |
| `RefusalChangesNothing` | for each `Refused` reply: the picture after the step is equal to the picture before. The check compares Master, the Blackout hold, the plays, the held values and the frame. It leaves out the frame count and the time |
| `GenerationNeverZero` | no `Started` reply and no play of a picture has generation 0 |
| `PlayIdsUnique` | no two `Started` replies of one run have the same slot and generation |
| `MarkerHoldsAllBefore` | when a picture shows the held marker of a hand, the picture is equal to the reference model after all commands that this hand sent before |
| `LatestPressWins` | the play with the highest generation has the look of the last `Started` reply. When the picture is not dark, the frame shows this look under Master |

Three more checks have no row in the model. Each compares bytes, never a picture (finding 17):

- the trace of runner 2 is equal to the trace of runner 1: the WebAssembly build gives the bytes of the native build (finding 19)
- the DDP bytes on the wire are equal to the `frame` of the picture, as the wire check of `contract/port.test.mjs` does for 510 bytes
- each `data-value` of the frame view (`ui/src/FrameView.tsx`) is equal to the frame byte of the trace

The checks use the replies and the pictures only, which the port specifies. Slot numbers differ between the engines, so the comparison between engines uses reply kinds (finding 24).

### A trace to TLC

Each runner writes `target/sim/<seed>/trace.ndjson`. One line is one action of the model:

```json
{"event":"Send","hand":"h1","n":1,"cmd":{"kind":"StartLook","arg":1}}
{"event":"TakeHead","hand":"h1","n":1,"reply":{"kind":"Started","play":[1,1]}}
{"event":"Tick","st":{"master":255,"latched":false,"holders":0},"frame":{"light":[255,128,0],"raw":{"h1":0}}}
```

| Part | Design |
|---|---|
| Events | `Send`, `Mark`, `Drop`, `TakeHead`, `Tick`: the five actions of `Slice.tla` |
| Linearization point of `TakeHead` | the wake that applied the command (`Snapshot::applied()`). It is not the time of the reply: the front answers before the tick applies the command |
| Trace spec | `model/SliceTrace.tla` extends `Slice`. It adds a line counter `l`. Each action is conjoined with `IsEvent`, for example `IsTick == IsEvent("Tick") /\ Tick /\ picture'.frame = Trace[l].frame` (finding 9) |
| Variables not in the trace | `queue`, `taken` and `markerAt` stay free. TLC fills them in |
| Verdict | the postcondition `TraceAccepted == TLCGet("stats").diameter - 1 = Len(Trace)` |
| Constants | `SliceTrace.cfg` takes them from the trace: `Levels = 0..255`, the hands of the trace, `MaxCommands` as the number of `Send` lines. The trace bounds the states |
| Run | `npm run model -- --trace target/sim/<seed>/trace.ndjson`, with depth-first search (finding 10) |
| On failure | the script prints the last line that matched. TLC gives no counterexample (finding 10) |

Three rules keep this cheap:

- TLC validates the short script of a failure and a small sample of seeds. The runtime checks cover all seeds. TLC cost rises with the trace length (finding 10).
- The model changes first, then the code (finding 11). The model has no `QueueFull` today. The owner adds it before the full-queue fault goes to TLC. A late tick needs no change: `Tick` has no time.
- The model and the code are at one abstraction level, and the picture is the snapshot. `frame` comes in full each time (DP5.1), so the snapshot costs nothing (finding 11).

Runner 3 sends one request at a time first. The queue order is then the send order of the harness. Later, two hands send at the same time. TLC then searches the order, as OmniLink does (finding 14).

The `Json` module of the TLA+ Community Modules reads the file. This research did not check that module.

### The visual end-to-end view

`npm run sim:view -- target/sim/<seed>/script.json` replays one script in two Playwright pages.

| Step | Design |
|---|---|
| UI page | the real UI at `/?engine=browser` under `page.clock`. One hand of the script is the UI: a pad press, the Master fader and Blackout go through the gestures of `ui/src/controls/machines.ts` |
| Setup | the in-page engine starts with no patch and no looks. It needs one door for the setup commands. Recommendation: `wasmPort` reads a list from `window`, as `engineAddress` reads `__BOSSYLIGHTS_ENGINE__`. The owner decides |
| Rust engine | the second mode opens `/?engine=ws://...` on runner 3 as a process (`sim_server`). The spec sends step lines to it. Other hands use the API, as `e2e/api.ts` does |
| Three sources | the frame of the in-page engine, the `frame` of the Rust picture, and the DDP bytes on a UDP port. `research/rig-viz/slice-demo.mjs` already reads these |
| Garage | one garage page for each source, each under `page.clock`. The spec sends each frame to the relay with `sender()` of `research/rig-viz/test/capture.mjs`, which waits for the echo |
| Look after the render | the spec waits for `data-input-frame`, moves the garage clock one frame, waits for `data-render-frame`, then makes the screenshot (finding 17) |
| Evidence | `target/sim/<seed>/view/`: one picture for each step and source, and `replay.html` with the step, the bytes and the pictures side by side |

`draw(now)` of `research/rig-viz/app.mjs` calculates `dt` from the animation frame time. `fixture-runtime.step(bytes, dt, sound)` is a calculation. The page clock thus steps motors, shutters and haze in the same way in each replay.

Checks of the view, in the order of their strength:

| Check | Oracle |
|---|---|
| The screen shows the wire value | each `data-value` of the frame view is equal to the trace byte |
| The garage got the bytes | `GET /state` of the relay gives the sent bytes for each source and universe |
| The three sources agree | the same bytes at each step |
| The picture changes when the bytes change | Visual Delta Consistency (finding 18): for two steps, all three sources agree whether the picture of the strips changed. No golden image |

Limits of the view:

- Pixels differ between hosts and GPUs. The garage tests use `--use-angle=metal` on macOS. A CI host without GPU needs the SwiftShader flags (finding 19). The harness never compares pixels between hosts.
- The fixture model limits the fidelity (finding 20). `research/rig-viz/README.md` lists estimates: brightness, motor timings, haze decay. The bytes are exact. The beam is a model.
- The relay passes 44 frames a second for each source on the wall clock. The view is thus a replay of one script, not the place for the seed sets.

### What an agent gets

A failed run writes `target/sim/<seed>/` and prints one line:

```text
sim: seed 0x2A, commit 36235d68, runner 3, step 17, BlackoutDark: expected 0, actual 77
replay: npm run sim -- --script target/sim/0x2A/script.json
```

| File | Content |
|---|---|
| `script.json` | the short script that still fails |
| `trace.ndjson` | the trace up to the failure |
| `failure.json` | the invariant, the step, the runner, the expected and the actual value, the seed, the commit |
| `view/` | the pictures, when the agent ran the view |

This is the failing script that `docs/testing.md` step 4 asks for (finding 22). An agent can also write a script by hand: a finding is a `script.json` that fails on replay. A second agent replays it. The replay is exact on runners 1 and 2, so a refutation is exact too.

Agents do not change `model/Slice.tla` without a review by the owner (finding 23). An agent translates: a model change to a check, a failure to a test. TLC and the harness do the checks.

### Files to add

| File | What | Layer |
|---|---|---|
| `crates/sim/` | the script, `plan(seed)`, the observation, the checks, the sometimes table, the trace lines | `scripts/layers.mjs`, `CRATES`: `sim: { kind: "calc", deps: ["serde", "serde_json"] }` |
| `crates/browser-engine/tests/sim.rs` | runner 1, the meta test, the shrink | a test. `sim` is a dev-dependency. `scripts/check-layers.mjs` does not count dev-dependencies |
| `crates/browser-engine/examples/sim.rs` | the command line: a seed or a script in, the script and the trace of runner 1 out | an example, built with the dev-dependencies |
| `contract/sim.test.mjs` | runner 2: the WebAssembly build plays the scripts and must give the trace of runner 1 | in `npm run test:contract` |
| `crates/engine-server/tests/sim.rs` | runner 3: the stepped engine behind the API, the hands, `Faulty`, the DDP listener | a test with `required-features = ["test-support"]` |
| `crates/engine-server/examples/sim_server.rs` | runner 3 as a process: step lines in, trace lines out | an example with `required-features = ["test-support"]` |
| `model/SliceTrace.tla`, `model/SliceTrace.cfg` | the trace spec | the model |
| `scripts/check-model.mjs` | the option `--trace` | changed |
| `e2e/sim.spec.ts`, `playwright.sim.config.ts` | runner 4 and the view, as `playwright.shell.config.ts` is a second config | e2e |
| `ui/src/engine.ts` | the setup door of the in-page engine | `UI_FILES`: stays `engine` |
| `package.json` | `sim` and `sim:view` | scripts |
| `.github/workflows/sim.yml` | the seed sets at night | CI |
| `GLOSSARY.md` | one row for the harness. `theorylab/` is the Lab, so the harness uses the short name `sim`. The owner decides the name | words |

One rule for the crates: no crate takes `engine` with `test-support` as a normal dependency. `cargo build --workspace` would then compile the stepped clock into the engine server. The tests and examples above use dev-dependencies, as `crates/engine-server` does today.

### What stays out

| Out | Why |
|---|---|
| The Theory Lab in the contract and the property tests | It is a third copy of the Mixer rules in JavaScript, and its adapter knows only the slice. `contract/lab-port.mjs` goes. `contract/port.test.mjs` runs 12 cases on 2 engines and one wire check: 25 tests. `theorylab/` stays a design tool with its own workflows |
| Turmoil, Shuttle, madsim, Loom | The engine has std threads and wait-free queues, not tokio tasks. Shuttle is not sound. The stepped clock exists (finding 15) |
| The Antithesis platform and SDK | The sometimes table gives the same data now (finding 8) |
| Golden images | Tolerance, retries and exception lists (finding 17) |
| A measurement of lateness in the simulation | A simulated clock cannot measure it (finding 4) |
| Liveness properties | `Slice.tla` has safety and action properties only |
| TLA+ written by an agent without review | Finding 23 |

After the Lab leaves, the oracles are the slice model (`contract/slice.mjs` and its Rust copy) and `model/Slice.tla`. They are two independent descriptions of the slice (finding 10 of [code-verification.md](code-verification.md)).

## Build order

Each step is one pull request with its failing test first.

| Step | Add | Test |
|---|---|---|
| 1 | The Lab leaves: `contract/lab-port.mjs`, `lab` in `contract/engines.mjs`, the runs of `contract/slice.test.mjs`, the words in `docs/design/port.md`, `docs/design/slice.md`, `docs/testing.md` | `npm run test:contract`: 25 tests. A slice model that rounds down still fails at once |
| 2 | `crates/sim`: the script type. A shared list is a script | Table: each list of `contract/slice-sequences.json` becomes a script and back, with no change |
| 3 | `crates/sim`: the observation and the 10 checks | Table: one good row and one broken row for each invariant. The broken rows are the five faults of `docs/design/slice.md` that TLC finds. `cargo mutants` on the checks |
| 4 | Runner 1 and `plan(seed)` | The shared lists and 256 seeds pass. A core that rounds down fails with `FrameIsAFunctionOfState` and prints the seed |
| 5 | The meta test | Table of seeds: the same seed two times gives the same trace, byte for byte |
| 6 | Runner 2 | Table of seeds: the WebAssembly trace is equal to the native trace |
| 7 | The sometimes table and the late tick | A generator without Blackout fails the set with "Master set while the output is dark" |
| 8 | Runner 3, no faults | The shared lists give the frame bytes, Master, dark and reply kinds of runner 1. The meta test: 100 runs of one seed give one trace |
| 9 | The faults of runner 3 | Table: one row for each fault with its expected result. Each sometimes row is true in the seed set |
| 10 | `model/SliceTrace.tla` and `--trace` | The traces of the shared lists are accepted. A table of changed traces is refused: two replies exchanged, Master changed on a Blackout line, marker 77 while dark |
| 11 | The shrink and the failure files | A planted fault gives a script of at most 5 steps. The script fails in 10 of 10 replays |
| 12 | Runner 4 on the in-page engine | Each `data-value` is equal to the trace byte at each step. Two replays give the same sequence |
| 13 | The garage in the view | `GET /state` gives the trace bytes for each step. The delta check passes. `replay.html` exists |
| 14 | `sim_server`, the Rust picture and the DDP wire as sources | The three sources have the same bytes at each step. A dropped DDP packet is equal again after the next frame |
| 15 | `scripts/workflows/verify-live.js` gets the harness | An agent run on a planted fault returns a `script.json`. The second agent replays it |
| 16 | The seed sets: 256 seeds in `npm test`, more at night | The night run prints the seeds, the sometimes counts and the number of distinct model states (finding 8) |
| 17 | Later: lists generated from the model (finding 12) | The lists of TLC replay on runner 1 with equal state after each step |

## Sources

| Source | URL | Date | Checked |
|---|---|---|---|
| Bhushan (S2). Deterministic simulation testing for async Rust | https://s2.dev/blog/dst | 2025-04-02 | yes, corrected |
| Subiotto Marques (Polar Signals). Deterministic Simulation Testing in Rust: A Theater Of State Machines | https://www.polarsignals.com/blog/posts/2025/07/08/dst-rust | 2025-07-08 | yes |
| Bhandari (TigerBeetle). Protocol-Aware Deterministic Simulation Testing | https://tigerbeetle.com/blog/2026-08-20-protocol-aware-dst | 2026-08-20 | yes |
| TigerBeetle. VOPR | https://github.com/tigerbeetle/tigerbeetle/blob/main/docs/internals/vopr.md | read 2026-12-08 | yes |
| TigerBeetle. Safety | https://docs.tigerbeetle.com/concepts/safety/ | read 2026-12-08 | yes |
| Jepsen. TigerBeetle 0.16.11 | https://jepsen.io/analyses/tigerbeetle-0.16.11 | 2025-06-06 | yes |
| TigerBeetle. Fuzzer Blind Spots (Meet Jepsen!) | https://tigerbeetle.com/blog/2025-06-06-fuzzer-blind-spots-meet-jepsen/ | 2025-06-06 | yes |
| Antithesis docs. Sometimes Assertions | https://antithesis.com/docs/best_practices/sometimes_assertions/ | read 2026-12-08 | yes, corrected |
| Antithesis docs. Assertions | https://antithesis.com/docs/properties_assertions/assertions/ | read 2026-12-08 | yes, corrected |
| Antithesis docs. Rust SDK (antithesis_sdk 0.4.0, 2026-11-10) | https://antithesis.com/docs/using_antithesis/sdk/rust/ | read 2026-12-08 | yes, corrected |
| Gulcan, Kulahcioglu Ozkan, Majumdar, Nagendra. Model-guided Fuzzing of Distributed Systems | https://arxiv.org/abs/2410.02307 | 2025-08-31 (v3) | yes |
| tokio-rs/turmoil releases. Also crates.io for shuttle, loom, madsim, bolero, proptest-state-machine | https://github.com/tokio-rs/turmoil/releases | read 2026-12-08 | yes |
| awslabs/shuttle. README and CHANGELOG | https://github.com/awslabs/shuttle | read 2026-12-08 | yes |
| antithesishq/bombadil. README, manual and CHANGELOG | https://github.com/antithesishq/bombadil | 2026-12-04 | yes |
| Howard, Kuppe, Ashton, Chamayou, Crooks. Smart Casual Verification of the Confidential Consortium Framework. NSDI 2025 | https://arxiv.org/html/2406.17455v2 | 2025 | yes |
| Cirstea, Kuppe, Loillier, Merz. Validating Traces of Distributed Programs Against TLA+ Specifications. SEFM 2024 | https://arxiv.org/html/2404.16075v2 | September 2024 | yes |
| Davis (MongoDB). Conformance Checking at MongoDB: Testing That Our Code Matches Our TLA+ Specs | https://mongodb.com/blog/post/engineering/conformance-checking-at-mongodb-testing-our-code-matches-our-tla-specs | 2025-06-02 | yes |
| Pintor (Informal Systems). Quint Connect on Emerald | https://quint.sh/posts/quint_connect_emerald | 2026-02-13 | yes |
| Hackett, Wrench, Macko, Davis, Wei, Beschastnikh. OmniLink: Specification-Based Trace Validation of Concurrent Systems with Substep Linearizability | https://arxiv.org/html/2601.11836 | 2026-11-05 (v2) | yes |
| Hackett, Beschastnikh. TraceLinking Implementations with Their Verified Designs. OOPSLA 2025 | https://www.cs.ubc.ca/~bestchai/papers/oopsla25-trace-link.pdf | October 2025 | yes |
| Padhye, Wayne (Antithesis). Verifying formal models of Raft implementations | https://antithesis.com/blog/2026/verifying-formal-models/ | 2026-11-19 | yes |
| P language documentation. PObserve, Log Parser, PObserve JUnit Integration | https://p-org.github.io/P/advanced/pobserve/pobserve | read 2026-12-08 | yes |
| Playwright docs. Clock class | https://playwright.dev/docs/api/class-clock | read 2026-12-08 | yes |
| Playwright docs. Clock guide | https://playwright.dev/docs/clock | read 2026-12-08 | yes |
| Playwright docs. Snapshot tests | https://playwright.dev/docs/test-snapshots | read 2026-12-08 | yes |
| three.js. test/e2e/puppeteer.js and test/e2e/deterministic-injection.js | https://raw.githubusercontent.com/mrdoob/three.js/dev/test/e2e/puppeteer.js | read 2026-12-08 | yes |
| Pei, Sohn, Papadakis. An Empirical Study of Web Visual Flakiness: Characterisation and Fix Strategies. JSS 2026 | https://orbilu.uni.lu/bitstream/10993/68138/1/1-s2.0-S0164121226000609-main.pdf | 2026-02-19 | yes |
| Zhou, Zhang, Qian, Jiang. Janus: Detecting Rendering Bugs in Web Browsers via Visual Delta Consistency. ICSE 2025 | https://conf.researchr.org/details/icse-2025/icse-2025-research-track/6/Janus-Detecting-Rendering-Bugs-in-Web-Browsers-via-Visual-Delta-Consistency | 2025-05-02 | yes |
| Rossberg. Wasm 3.0 Completed | https://webassembly.org/news/2025-09-17-wasm-3.0/ | 2025-09-17 | yes |
| Catto. Determinism (Box2D) | https://box2d.org/posts/2024/08/determinism/ | 2024-08-27 | yes |
| Box2D. Release notes v3.1.0 | https://box2d.org/documentation/md_release__notes__v310.html | April 2025 | yes |
| Adrian (Chromium). Intent to Remove: SwiftShader Fallback | https://groups.google.com/a/chromium.org/g/blink-dev/c/yhFguWS_3pM | 2025-02-13 | yes |
| Chromium docs. Using Chromium with SwiftShader | https://chromium.googlesource.com/chromium/src/+/HEAD/docs/gpu/swiftshader.md | read 2026-12-08 | yes |
| Capture Visualisation AB. News in 2025 | https://www.capture.se/Products/News-in-2025 | 2025-04-23 | yes, corrected |
| Capture Visualisation AB. 2025 Revision History | https://www.capture.se/Products/2025-Revision-History | read 2026-12-08 | yes, corrected |
| MA Lighting. grandMA3 2.3 release notes | https://help.malighting.com/grandMA3/2.3/HTML/key_releasenotes.html | read 2026-12-08 | yes, corrected |
| Maaz, DeVoe, Hatfield-Dodds, Carlini. Agentic Property-Based Testing: Finding Bugs Across the Python Ecosystem | https://arxiv.org/html/2510.09907v1 | 2025-10-10 | yes |
| Anthropic. Summary of the property-based testing research | https://www.anthropic.com/research/property-based-testing | 2026-01-14 | yes |
| Becker, Harman and others. Just-in-Time Catching Test Generation at Meta | https://arxiv.org/abs/2601.22832 | 2026-01-30 | yes |
| Meta Engineering. Catching bugs before they land | https://engineering.fb.com/2026/10/29/security/catching-bugs-before-they-land-jittestings-human-on-the-loop-approach-at-full-scale/ | 2026-10-29 | yes |
| Anthropic Frontier Red Team with Mozilla. Firefox security | https://www.anthropic.com/news/mozilla-firefox-security | 2026-03-06 | yes |
| OpenAI. Why we no longer evaluate SWE-bench Verified | https://openai.com/index/why-we-no-longer-evaluate-swe-bench-verified/ | 2026-02-23 | yes |
| Cheng, Tang, Ma, Hackett, He, Su, Beschastnikh, Huang, Ma, Xu. SysMoBench. ICLR 2026 | https://arxiv.org/html/2509.23130v3 | 2026-01-28 (v3) | yes |
| Bisharat, Ortiz, Spencer, Bhadauria, Wang, Thiruvathukal, Laufer, Abuhamad. Can LLMs Write Correct TLA+ Specifications? | https://arxiv.org/abs/2606.05792 | 2026-06-04 | yes |
| Moreira (Informal Systems). Reliable Software in the LLM Era | https://quint.sh/posts/llm_era | 2025-11-17 | yes |
| Sverre (Antithesis). Agent skills | https://antithesis.com/blog/2026/agent_skills/ | 2026-03-25 | yes |
| Antithesis docs. Skills, and Causality analysis | https://antithesis.com/docs/ai/skills/ and https://antithesis.com/docs/debugging/causality_analysis/ | read 2026-12-08 | yes |
| Wickström. There and Back Again: From Quickstrom to Bombadil | https://wickstrom.tech/2026-01-28-there-and-back-again-from-quickstrom-to-bombadil.html | 2026-01-28 | yes |
| Sagmeister, Weinmann, Pitschi, Lienkamp. RSLCPP - Deterministic Simulations Using ROS 2 | https://arxiv.org/abs/2601.07052 | 2026-11-07 (v3) | yes |
| Teper, Lin, Li, Lee, Chen. Deterministic Execution of ROS 2 Applications via Lingua Franca (preprint) | https://arxiv.org/html/2606.09203v1 | 2026-06-09 (v2) | yes, corrected |
| Huang, Khodabandeloo, Nguyen, Gao, Yi. One Behavior, Out of Order: Deterministic Execution and Parallel Simulation of ROS 2 Applications (preprint) | https://arxiv.org/html/2611.26676 | 2026-11-30 (v2) | yes |
| Cao, Zhong, Whitaker, Han, A. Arpaci-Dusseau, R. Arpaci-Dusseau. kSTEP: Characterization and Deterministic Testing of Linux CPU Scheduler Bugs. OSDI 2026 | https://www.usenix.org/conference/osdi26/presentation/cao | July 2026 | yes |
| Osikowicz, McMinn, Shin. Empirically Evaluating Flaky Tests for Autonomous Driving Systems in Simulated Environments. FTW 2025 | https://eprints.whiterose.ac.uk/id/eprint/222933/1/ftw2025-postprint.pdf | 2025-07-02 | yes |
| Zephyr Project docs. Native simulator: architecture and SOC layer | https://docs.zephyrproject.org/latest/boards/native/doc/arch_soc.html | read 2026-12-08 | yes |
| Bevy docs. `bevy::time::TimeUpdateStrategy` (0.20.1) | https://docs.rs/bevy/latest/bevy/time/enum.TimeUpdateStrategy.html | read 2026-12-08 | yes |
| embassy-time docs. `MockDriver` (0.5.2) | https://docs.rs/embassy-time/latest/embassy_time/struct.MockDriver.html | read 2026-12-08 | yes |
| Fuchsia. synthetic_clock_realm.h | https://fuchsia.googlesource.com/fuchsia/+/main/src/media/audio/lib/clock/synthetic_clock_realm.h | 2022 | yes |
| TLA+ Community Modules. The `Json` module | https://github.com/tlaplus/CommunityModules | none | not checked |

Not used: the CACM article of Brooker and Desai (June 2025) on PObserve returned HTTP 403. The research found no 2025 or 2026 primary source that is specific to audio or video engines.
