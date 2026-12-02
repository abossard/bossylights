# The delay contract of the engine core (#519, Phase 0)

Status: Phase 0, round 0. Facts of the engine: read on `main` at `84244452`, each with its file and line. Nothing was built or run for this page. Every number has its source in [sources.md](sources.md).

This page says how long a change takes from an input to an output in the worst case. It says which part of that time is the engine's, and what the engine reports. Phases 1 to 4 are measured against it.

## The path in one picture

```mermaid
flowchart LR
  T0(["t0 Source<br/>a finger, a beat,<br/>a client"]) --> T1(["t1 Arrival<br/>the system has<br/>the message"])
  T1 --> T2(["t2 Published<br/>the command is<br/>in the queue"])
  T2 --> T3(["t3 Cutoff<br/>frame N reads<br/>its commands"])
  T3 --> T4(["t4 Handoff<br/>the device takes<br/>the frame"])
  T4 --> T5(["t5 Wire<br/>the last byte<br/>is on the wire"])
  T5 --> T6(["t6 Light<br/>shows the value"])
```

| Segment | From, to | Who decides its length | What the engine does |
|---|---|---|---|
| **Before arrival** | t0 to t1 | the device, its link, the program of the sender | cannot see it. Computes it from a spec, or says "not known" |
| **In** | t1 to t2 | the input adapter, the machine | measures it |
| **Engine** | t2 to t4 | the tick, the program, the rate of the output, the machine | measures it. Its design share has a bound |
| **After the handoff** | t4 to t5 | the adapter, the device, the wire | computes it from a spec, or says "not known" |
| Light | t5 to t6 | the fixture | not counted (`docs/engine.md:138`) |

## Three kinds of time

| Kind | Is | Has a bound | Example |
|---|---|---|---|
| **Floor** | a standard or a device fixes it | yes, from the spec | 513 slots of 44 µs on the DMX wire |
| **Design share** | the design of the engine decides it | yes: a calculation from the rates, the routes and the program | the wait for the next frame of an output |
| **Machine share** | macOS runs a thread later than the thread asked | no | a thread that wakes late |

macOS gives no bound for a thread. The spike measured a worst interval of 90.95 ms at default priority, 22.77 ms with the time-constraint policy, and 1.4 s under background policy (`docs/spikes/dmx-timing.md:40-47, 60`).

So a **budget** on this page is floor plus design share. The machine share has no budget: the engine measures it and reports it.

This agrees with the owner's rule "No fixed millisecond delay limit, not in a test, the scorecard or the product" (`docs/agents/owner-rules.md`). Each number here is a calculation that anyone can repeat from the configuration and a spec. No test asserts a time (`docs/coding.md`, rule 8). The acceptable delay of an output stays the user's (`SetAcceptableDelay`).

## The engine segment (t2 to t4)

### The engine of today

| Fact | Where |
|---|---|
| The tick wakes when the first output is due. An output runs at 30, 44 or 60 frames a second | `engine-core/src/lib.rs:946-958`, `model/output.rs:45-66` |
| The tick sleeps, then spins the last 1 ms (`SPIN`) | `engine-core/src/lib.rs:995-1002` |
| The cutoff: the tick counts the published commands, at most 256 (`QUEUE`), then reads the frame time | `engine/src/tick.rs:413-424`, `engine/src/lib.rs:105-106` |
| The tick applies those commands, makes one frame for that time, and hands it to each output that is due within `SPIN` | `tick.rs:426-494`, `engine-core/src/lib.rs:972-978` |
| The grid of an output does not move: the next frame is due one period after the last due time | `engine-core/src/lib.rs:937-944` |
| Each output has a thread. From 3 ms before the due time it looks for a frame each 200 µs (`LOOK`), and takes the newest | `engine/src/lane.rs:66-71, 180-182` |
| The tick tells the scheduler: 2 ms of computation within 5 ms | `rt-thread/src/lib.rs:121-178` |
| The frame number is the wake number, `State.frame` | `engine-core/src/lib.rs:88-89, 711-712`; #510, decision 4 |
| A full command queue refuses the command (`QueueFull`). It never waits | `engine/src/front.rs:131-136` |

### The frame rule

| # | Rule | Source |
|---|---|---|
| R1 | When a command is published before the cutoff of wake N, frame N applies it. When it is published after that cutoff, frame N+1 applies it | `engine/src/wake.rs:18-19` |
| R2 | Output o carries the command in frame N when o is due at wake N. If not, o carries it in its first served frame after N | `tick.rs:483-494`; #510, decision 4 |
| R3 | An output can be served up to `SPIN` early, together with another output. Its grid does not move | `engine-core/src/lib.rs:972-978, 937-944` |
| R4 | The bound below is for a frame that the device accepts. Each dropped or failed frame adds one period, and the engine counts it | `engine/src/lane.rs:775-777`, `output.rs:217-227` |

### The bound of the design share

`E(o) ≤ P(o) + S + Q + C + G`

| Term | Is | Today | Source |
|---|---|---|---|
| P(o) | the period of output o | 33,333, 22,727 or 16,667 µs | `model/output.rs:45-66` |
| S | an early serve (R3). 0 when all outputs are on one grid | 1,000 µs | `SPIN` |
| Q | the wait behind the wake of another output: at most C − S, and 0 when all outputs are on one grid | 1,000 µs | derived below |
| C | from the cutoff to the last hand of the wake: apply at most 256 commands, make the frame, gather each due route | **no proven bound today**. The scheduler is told 2,000 µs | `rt-thread/src/lib.rs:121-178` |
| G | the thread of the output sees the frame | 200 µs | `LOOK` |

How Q is derived. A wake does not stop for another output. If output o becomes due while the tick computes for output x, the tick serves o in its next wake, at once. That wake started more than S before o was due, or o would be in it (R3). So o waits less than C − S.

Outputs of one rate are on one grid: a new output is first due with an output that runs at its rate (`engine-core/src/lib.rs:960-970`).

| Rate of o | One grid: P + C + G | More than one grid: P + S + Q + C + G | Press target of Health today: P + 5,000 (`engine-core/src/health.rs:147-149`) |
|---|---|---|---|
| 30 a second | 35,533 µs | 37,533 µs | 38,333 µs |
| 44 a second | 24,927 µs | 26,927 µs | 27,727 µs |
| 60 a second | 18,867 µs | 20,867 µs | 21,667 µs |

### What the new core keeps, and what it adds

| # | Rule for the new core | State today |
|---|---|---|
| K1 | R1 to R4 hold. A stepped clock proves them for each pair of input and output | R1 to R3 built. The API is the one input today |
| K2 | Each program has a computed cost bound. The engine refuses a program whose bound is more than the compute budget, when the program is loaded. A program never makes a wake late | no cost bound. Sizes limit the work (`WORK_LIMIT`, `PLAN_BYTES`, `MAX_DEPTH`) |
| K3 | The compute budget is C = 2,000 µs at the size limit (1,024 universes, 16 outputs) on the reference machine: MacBook Pro M1 Max, macOS 27.2 | not measured at that size. Phase 3 measures it |
| K4 | A wake takes at most 256 commands. More wait in order or are refused, and each refusal is counted. No input can make a wake late | built (`QUEUE`) |
| K5 | A program swap is a command. It obeys R1: frame N−1 is whole from the old program, frame N is whole from the new one. The cost of the swap is in the cost bound | plans swap by pointer at the cutoff (`tick.rs:455`) |
| K6 | The tick and each output thread do not lock, allocate, block, log or call outward, with the trace on | built, checked by `engine/tests/no_alloc.rs` |

The contract does not ask for less than one period. A frame at its due time is the theory (`docs/design/theory.md`, idea 1).

## The input segments (t0 to t2)

| Input | Today | t1 is | Who stamps t1 | Before arrival, t0 to t1 |
|---|---|---|---|---|
| MIDI: APC mini mk2, USB | designed only: no MIDI code | the driver has the event | CoreMIDI: the driver stamps each packet with the host time | scan of the controller: not known. USB bulk transfer: no bound in the USB spec, time base 1 ms |
| OSC: UDP | designed only: `SetOsc` is a UI row | the datagram is in the socket | the receive stamp of the system, as `engine-server/examples/delay_agreement.rs` reads it for DDP | sender and network: not known |
| OS2L: TCP, from VirtualDJ | designed only: `TempoFeed::VirtualDJ` is not read | the last byte of the JSON object is in the socket | the adapter, after its read. A TCP stream gives no stamp for a message | when VirtualDJ sends the beat, and its `os2lBeatOffset`: not known. A sender with the Nagle algorithm on can hold a small message for 100 to 200 ms on macOS |
| API: WebSocket on loopback | built | the server has the whole text frame | the adapter, after its read | client and loopback: not known |

### Rules for the In segment (t1 to t2)

| # | Rule | State today |
|---|---|---|
| N1 | Each adapter states the largest message that it accepts, and refuses a larger one. Its decode has a cost bound | API: text frames, no stated limit |
| N2 | A press never waits for an edit, a file or a device (`owner-rules.md`: "Pressed is pressed") | built for the API (`engine-server/src/lib.rs:704-707`) |
| N3 | t1 goes with the command to the tick. The trace shows t1, t2 and the frame number | not built: the one stamp is t2 (`engine/src/front.rs:2066-2078`) |
| N4 | The engine measures t1 to t2 for each input | not built. Today no report has the socket read, the JSON parse or the wait for the front lock |
| N5 | All messages of one OSC bundle are applied in one frame, in packet order. A bundle that does not fit in one wake is refused whole | OSC 1.0, Temporal Semantics |
| N6 | The OS2L adapter joins a JSON object that arrives in two reads. The spec gives no frame format | os2l.org; its reference code does not join them |

An OS2L `btn` or `cmd` is a press. An OS2L `beat` goes to the Clock (#217): its delay shows as a beat that is off its phase, not as a late press. Both follow R1.

## The output segments (t4 to t5)

| Output | Today | After the handoff | Bound of the computed parts |
|---|---|---|---|
| DMX USB Pro | built | the table below | 11,396 to 59,075 µs at the defaults of the widget |
| DDP | built | `send` returns inside `take`, on the thread of the output: one packet for each 1,440 bytes of the route. Then the network and the controller | none: not known |
| sACN | built, not reachable in the app (#211) | one packet for each universe, sent inside `take`. Then the network and the node | none: not known |
| Art-Net | built, not reachable in the app (#211) | one packet for each universe, sent inside `take`. Then the network and the node | none: not known |

### DMX USB Pro, after the handoff

The engine reports these parts today (`outputs/src/dmx_usb_pro.rs:189-234`, `docs/engine.md:138`).

| Part | Low, µs | High, µs | Source |
|---|---|---|---|
| Wait in the queue of one message | 0 | 0 when two frames are 14,245 µs apart or more (`LINK_TIME`). True for each rate that the kind accepts | `dmx_usb_pro.rs:48`, 347 |
| `HostToAdapter`: USB | not known | not known | |
| `SerialLink`: 518 bytes of 11 bits at 500,000 baud | 11,396 | 11,396 | `dmx_usb_pro.rs:43-51` |
| `AdapterFrame`: the widget sends on its own timer, 40 a second | 0 | 25,000 | ENTTEC API p.3; support FAQ |
| `DmxWire`: break, mark, then the slots to the highest patched slot | the end of the lowest patched slot | 22,679 | ENTTEC API p.3; slot of 44 µs: E1.11, **secondary source** |
| `SlotGap`: between slots and frames | not known | not known | |

The widget, not the engine, decides 47,679 µs of the high bound.

### Floors after a UDP output

The engine does not know which device receives. These numbers are for the evidence of Phase 3, not for a report.

| Device | Floor | Source |
|---|---|---|
| WLED | shows a frame on the push flag, and only when more than 15 ms passed since its last show | WLED source, `udp.cpp` and `e131.cpp` |
| WS2812B strip behind WLED | 30 µs for each RGB pixel: 14,400 µs for 480 pixels | WS2812B data sheet p.3, our arithmetic |
| A DMX gateway behind sACN or Art-Net | sends DMX on its own timer: at most 44 frames a second | Art-Net 4, p.33 and p.64 |

## The 16 paths

The paths meet only at the command queue: there is one kind of command. So each path is a sum:

`D(i, o) = Before(i) + In(i) + E(o) + After(o)`

Bounded parts in µs, at the default rates, with more than one grid:

| | DMX USB Pro, 44 | DDP, 60 | sACN, 44 | Art-Net, 44 |
|---|---|---|---|---|
| E(o), design share | 26,927 | 20,867 | 26,927 | 26,927 |
| After(o), computed, high | 59,075 | 0 | 0 | 0 |
| **Budget of the path** | **86,002** | **20,867** | **26,927** | **26,927** |
| After(o), not known | USB, slot gap | network, controller, strip | network, node, its DMX | network, node, its DMX |

| | MIDI | OSC | OS2L | API |
|---|---|---|---|---|
| Before(i), computed | 0 | 0 | 0 | 0 |
| Before(i), not known | scan, USB | sender, network | beat time of VirtualDJ, Nagle at the sender | client, loopback |
| In(i) | measured | measured | measured | measured |

A cell of the 4 by 4 table is the budget of its column, plus the parts that its row and its column name. One budget for each output is the whole table, because no input has a computed part.

### What makes a "not known" part known

| Part | What gives it a number | Who |
|---|---|---|
| Scan of the APC mini, USB transfer | a capture of a fast fader move with the time stamps of the host: the shortest time between two messages | owner: the device, in Phase 3 |
| USB speed of the APC mini | `system_profiler SPUSBDataType` with the device connected | owner: the device |
| Beat time and framing of VirtualDJ, Nagle | a capture of the TCP stream on loopback, with times, from a real session | owner: VirtualDJ, in Phase 3 |
| `HostToAdapter`, `SlotGap`, the real `AdapterFrame` and `DmxWire` | nothing: there is no instrument for the DMX wire (Q4). The first two stay not known, the last two stay computed | |
| Network, controller, node | a Wireshark capture beside the receive stamps of the host | owner: the devices, in Phase 3 |
| C at the size limit | a histogram of cutoff to last hand, in Phase 3 | the proof slice |

### What the contract does not promise

| Not promised | Why |
|---|---|
| A change shorter than one period of the slowest stage reaches the light | a press and its release in one wake make no frame. The widget replaces a message that it did not send yet |
| An edit or an output change within a budget | it is prepared off the tick. An output change can wait 10 s for a switch (`engine-server/src/lib.rs:839`) |
| A budget while the machine sleeps or runs the engine under background policy | the grid starts again after 10 lost periods (`MAX_BEHIND`). The engine reports the gap |
| The first frame after a device opens | the widget answers its settings first: at most 100 ms (`docs/design/outputs.md`, "Ask") |
| The reaction of the light | the delay ends when the light has its value |

## What the engine reports

| Segment | Report | Kind | Today |
|---|---|---|---|
| Before arrival | the parts in order, each `Computed {low, high, source}` or `NotKnown` | computed | not built |
| In: t1 to t2 | a histogram for each input: p50, p95, worst, count | measured | not built |
| Engine: t2 to t4 | a histogram for each output: "press to light" | measured | built (`tick.rs:180-202`) |
| Due time to t4 | a histogram for each output: lateness | measured | built (`tick.rs:131-135`) |
| C: cutoff to last hand | a histogram for each wake, beside the cost bound of the program | measured and computed | not built |
| After the handoff | the parts in order, each `Computed` or `NotKnown` | computed | built (`engine-core/src/health.rs:78-139`) |
| Counts | accepted, dropped, failed, off beat, press missing, commands refused, trace entries lost | counted | built, but not refusals for each input and not the trace |

| # | Rule of a report | Source |
|---|---|---|
| P1 | A part that is not measured is `Computed` from a spec or `NotKnown`. It is never 0 | `health.rs:78-81` |
| P2 | Each report names, in order, each part that it leaves out | `owner-rules.md`, 25 Nov |
| P3 | A report is true when outside stamps hold it between two edges: at most the outside time, and at least the outside time minus what it leaves out | the two checks of `engine-server/examples/delay_agreement.rs:14-18` |
| P4 | Each trace entry has the frame number. A command entry has t1, t2 and the frame that applies it. An output entry has the frame that serves it, its due time, t4 and the outcome | #510, decisions 2 and 4 |
| P5 | Only the tick writes the trace. A full ring loses the entry and counts it | #510, decisions 1 and 3 |
| P6 | No report is a limit. Health judges by nothing that the user did not set | `owner-rules.md`, 25 Nov |

## When a budget is met (Phase 3)

| # | Check | How | Evidence |
|---|---|---|---|
| M1 | The design share | a stepped clock: a table test of R1 to R4 for each pair of input and output. It checks the frame number that carries the command | a calculation, no machine in it |
| M2 | The cost bound | for each program of the test set, each measured C is at most the time of its cost bound, and no wake is over the compute budget | histogram |
| M3 | The wire | DMX: the debug output of the engine shows what the adapter accepted for each frame, with the frame number and the time stamps, and a person sees the real lights do it. Network outputs: a Wireshark capture has the bytes of the frame | real device |
| M4 | The report is true | P3 for each measured segment of each path | real device |
| M5 | Keep or beat | old engine, new engine, old engine, in one session, with the same rig and the same commands. At p50, p95, p99 and worst, the new value is at most the larger old value plus one bucket (100 µs) | histogram |

M5 compares two engines on one machine at one time. It sets no limit in milliseconds.

No instrument checks the computed parts of the DMX wire (owner, Q4). They stay calculations from the spec, and each report says so (P1).

## Raw material

| # | What | We have | Missing | Needed for |
|---|---|---|---|---|
| 1 | Specs | each in [sources.md](sources.md), with edition and link | the text of E1.11 and E1.31: ESTA asks for a sign-in with personal data. MIDI 1.0 Detailed Specification: a login at midi.org | Phase 0: the slot time has a secondary source only |
| 2 | APC mini mk2 | a real capture of 847 messages (`research/386-apc-midi/ref/apc/controls-live.log`), the LED check of the owner, the protocol of Akai by link | time stamps: the capture has none. The rate of a fast fader move | Phase 3. K4 holds for each rate without it |
| 3 | OS2L | nothing | JSON and a TCP capture from a real VirtualDJ session | Phase 3. N6 holds without it |
| 4 | Art-Net, sACN, DDP on the wire | nothing captured. The test receivers come from our own pages, checked against two crates | a Wireshark capture of our network outputs, and of QLC+ for the same show | M3, Phase 3 |
| 5 | The real rig | `research/386-apc-midi/ref/rig.md`, 1,782 fixture files in `fixtures/qlcplus/` | the QLC+ workspaces of the owner: not in the repo | Phase 3, Phase 4 |
| 6 | Oracle: the old engine | the mixed frame in the snapshot, for tests only (`engine/src/snapshot.rs:22-24`). Expected bytes in tests are written by hand | a record of the inputs of each wake: wake number, frame time, commands, due outputs | Phase 4 |
| 7 | Oracle: QLC+ | nothing | QLC+ output for the same show. It decides who wins in another way (`docs/design/who-wins.md`), so only a show with one source for each channel can be equal byte for byte | Phase 4 |
| 8 | Earlier work, ideas only | list in [sources.md](sources.md) | | Phase 1 |

## Stop conditions

### Phase 0: contract

| # | Condition |
|---|---|
| 1 | Each of the 16 paths has a budget, and each number has a source |
| 2 | Each part without a number is named, with what gives it one |
| 3 | No breaker shows a path, a command or a configuration for which a bound on this page is false |

### Phase 1: semantics

| # | Condition |
|---|---|
| 1 | `semantics.md` gives one rule for each of: a value and its types, a program, frame N as a function of the program, the state after frame N−1, the commands of frame N and the frame time, what the language cannot express, a swap |
| 2 | The reference interpreter runs each example of the page and gives the frame that the page states |
| 3 | The laws are properties that the interpreter checks: the same inputs give the same frame; a frame does not depend on the rate of an output; a swap obeys K5; each program ends within its cost bound; memory after the load is constant |
| 4 | The Mixer table of today is a program: each row of `who-wins.md` is an example with its bytes |
| 5 | One round of both breakers gives no break. A break is a program and inputs for which the page allows two frames, or the interpreter and the page differ, or a law fails |

### Phase 2: design

| # | Condition |
|---|---|
| 1 | Each rule of this page has one design parameter: K1 to K6, N1 to N6, P1 to P6. The matrix is uncoupled or decoupled, and each mark off the diagonal has a reason |
| 2 | Each block has a cost bound as a formula of its sizes. The memory at the size limit is a number that is computed before start |
| 3 | The trace record is defined for each edge of the path |
| 4 | Each term of a budget names the design parameter that keeps it |
| 5 | One round of both breakers gives no break: a failing scenario or a number |

### Phase 3: proof slice, dark

| # | Condition |
|---|---|
| 1 | M1 to M5 hold for each of the 12 paths of the slice: 4 inputs, 3 outputs |
| 2 | Differential tests: zero differences between the reference interpreter and the VM, over generated programs and over the real captures of the raw material |
| 3 | A model check of the swap and of each queue finds no lost command, no frame from two programs, and no wait on the tick |
| 4 | No allocation on the tick or on an output thread, with the trace on and with a full trace ring |
| 5 | Nothing of it is reachable in the app |

### Phase 4: shadow

| # | Condition |
|---|---|
| 1 | The new engine gets the inputs of each wake of the old one: wake number, frame time, commands, due outputs |
| 2 | Each served frame of each output is compared byte for byte |
| 3 | Zero differences that are not explained. A difference is explained when it is a defect of the old engine with its issue, or a change that the owner approved before the run |
| 4 | The runs: each scenario test of today, and one recorded session on the real rig of the owner |
| 5 | Then the owner decides |

## Questions and answers

Answers: the lead and the owner, 2 Dec (crew mail 341 and 342; #519, Decisions).

| # | Question | Options | Recommended | Answer |
|---|---|---|---|---|
| Q1 | #519 asks for a worst-case budget. The owner forbids a fixed limit in milliseconds | A: a budget is a calculation of floor and design share, used only as evidence in this track; the machine share is reported and compared with the old engine (M5). B: fixed limits for each path. C: no budgets, reports only | **A** | **A** (owner rule of 25 Nov) |
| Q2 | The reference interpreter of Phase 1 is code. The brief says docs only until Phase 3 | A: a Rust package in `docs/design/vm/reference/`, outside the workspace, run by hand, never built into the product. B: text only. C: a dark crate in Phase 1 | **A**: the breakers can run a failing scenario | **A**: outside the workspace, never in the product |
| Q3 | E1.11 and E1.31: the free download at ESTA asks for name, email, company and phone | A: the owner or the lead gets E1.11-2024 and E1.31-2025 and gives the local path, outside the repo. B: secondary sources stay, marked | **A** | **B** until the owner gives a local path of both standards (owner, 2 Dec) |
| Q4 | Evidence on the DMX wire needs an instrument. The spike had none | A: a logic analyser with an RS-485 receiver, for bytes and times. B: a second DMX USB Pro as a receiver (label 5). It gives bytes only: the FTDI latency timer makes its stamps 16 ms coarse. C: bytes only, no times | **A**, and B until it is there | none of them: no instrument. "We check it just with debug output and of course the actual light control" (owner, 2 Dec). Wireshark for network outputs only |
| Q5 | An OSC bundle with a time tag in the future | A: apply it at the next cutoff after arrival and write the tag to the trace. B: hold it until its time | **A**: OSC 1.1 allows it, B needs clocks in step, and "Pressed is pressed" | **A** |
| Q6 | Captures that need the devices of the owner: APC mini with time stamps, VirtualDJ on loopback, our outputs on the wire | A: before Phase 2 ends, for rows 2 and 3 of the raw material. B: in Phase 3 | **A**: K4 and N6 depend on them | **B**: in Phase 3 (owner, 2 Dec) |
