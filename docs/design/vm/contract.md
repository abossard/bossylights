# The delay contract of the engine core (#519, Phase 0)

Status: Phase 0, after round 3, the last round. Q9 and Q10 have their answers (the lead, 3 Dec). Changed in Phase 1: N5, the order at equal times (O1, the lead, 3 Dec). Facts of the engine: read on `main` at `84244452`, each with its file and line. Nothing was built or run for this page. Every number has its source in [sources.md](sources.md). The answers to the breaks are in [rounds/phase-0-round-1.md](rounds/phase-0-round-1.md) , [rounds/phase-0-round-2.md](rounds/phase-0-round-2.md) and [rounds/phase-0-round-3.md](rounds/phase-0-round-3.md).

This page says how long a change takes from an input to an output. It says which part of that time has a bound, which part the engine measures, and which part nobody knows. Phases 1 to 4 are measured against it.

## The path in one picture

```mermaid
flowchart LR
  T0(["t0 Source<br/>a finger, a beat,<br/>a client"]) --> T1(["t1 Arrival<br/>the first stamp<br/>on this computer"])
  T1 --> T2(["t2 Published<br/>the command is<br/>in the queue"])
  T2 --> T3(["t3 Cutoff<br/>frame N reads<br/>its commands"])
  T3 --> T4(["t4 Handoff<br/>take returns"])
  T4 --> T5(["t5 Wire<br/>the last byte<br/>is on the wire"])
  T5 --> T6(["t6 Light<br/>shows the value"])
```

| Segment | From, to | Who decides its length | What the engine does |
|---|---|---|---|
| **Before arrival** | t0 to t1 | the device, its link, the program of the sender, the buffer of the system | cannot see it. Computes it from a spec, or says "not known" |
| **In** | t1 to t2 | the input adapter, the machine | measures it |
| **Engine** | t2 to t4 | the tick, the program, the rate of the output, the adapter, the machine | measures it. Its design share has a bound |
| **After the handoff** | t4 to t5 | the device, the wire, the network | computes it from a spec, or says "not known" |
| Light | t5 to t6 | the fixture | not counted (`docs/engine.md:138`) |

`take` is the one call of an output thread into its adapter (`engine/src/lane.rs:866`). t4 is the time when `take` returns. For a UDP output all packets of the frame are sent inside `take` (`outputs/src/udp.rs:389-400`), so t4 is after the last `send`.

An output entry keeps two stamps: the start of `take` and its return, t4. For DMX USB Pro, the handoff puts the frame in the queue for the port thread. The port thread records the time w(o) when the write completes. A UDP output sends each packet during `take`, before t4. So for a UDP output the wire is a branch from the start of `take`, not a segment after t4, and no report adds a wire time to t4. The budget of a path is still an upper sum: no `send` is later than t4.

## Three kinds of time

| Kind | Is | Has a bound | Example |
|---|---|---|---|
| **Floor** | a standard or a device fixes it | yes, from the spec | 513 slots on the DMX wire |
| **Design share** | the design of the engine decides it | yes: a calculation from the rates, the routes and the program | the wait for the next frame of an output |
| **Machine share** | macOS runs a thread later than the thread asked, or stops it in the middle of its work | no | a thread that wakes late; a wake that the system interrupts |

macOS gives no bound for a thread. The spike measured a worst interval of 90.95 ms at default priority, 22.77 ms with the time-constraint policy, and 1.4 s under background policy (`docs/spikes/dmx-timing.md:40-47, 60`).

So a **budget** on this page is floor plus design share: the bounded parts. **The worst case of a whole path is not known**, because the machine share has no bound and some parts have no spec. The engine measures elapsed time and reports it beside the computed parts. It does not measure the machine share apart: that share is the rest, and no report gives it a number of its own.

This agrees with the owner's rule "No fixed millisecond delay limit, not in a test, the scorecard or the product" (`docs/agents/owner-rules.md`). Each number here is a calculation that anyone can repeat from the configuration and a spec. No test asserts a time (`docs/coding.md`, rule 8). The acceptable delay of an output stays the user's (`SetAcceptableDelay`).

## The engine segment (t2 to t4)

### The engine of today

| Fact | Where |
|---|---|
| The tick wakes when the first output is due. An output runs at 30, 44 or 60 frames a second | `engine-core/src/lib.rs:946-958`, `model/output.rs:45-66` |
| The tick sleeps, then spins the last 1 ms (`SPIN`) | `engine-core/src/lib.rs:995-1002` |
| The cutoff: the tick counts the published commands, at most 256 (`QUEUE`), then reads the frame time | `engine/src/tick.rs:413-424`, `engine/src/lib.rs:105-106` |
| The command queue has 256 places: the same number | `engine/src/lib.rs:271` |
| The tick applies those commands, makes one frame for that time, and hands it to each output that is due within `SPIN` | `tick.rs:426-494`, `engine-core/src/lib.rs:972-978` |
| After the last hand the tick counts the presses of each accepted frame and fills the snapshot. Then it waits | `tick.rs:495-533` |
| The next frame of an output is due one period after the last due time. More than 11 periods behind, the output starts again from a clock value that it reads itself | `engine-core/src/lib.rs:937-944`, `tick.rs:799` |
| Each output has a thread. From 3 ms before the due time it looks for a frame each 200 µs (`LOOK`), and takes the newest. While `take` runs, it does not look | `engine/src/lane.rs:66-71, 173-185, 917-923` |
| The output thread reads the clock before `take`. That value is the handoff time of today | `lane.rs:920-922` |
| The tick tells the scheduler: 2 ms of computation within 5 ms, for "sleep, then spin the last millisecond, then compute the frame" | `rt-thread/src/lib.rs:121-135` |
| The frame number is the wake number, `State.frame` | `engine-core/src/lib.rs:88-89, 711-712`; #510, decision 4 |
| A full command queue refuses the command (`QueueFull`). It never waits. A group of n commands gets n places or none | `engine/src/front.rs:125-137` |
| A command gets its time stamp before it goes into the queue | `engine/src/front.rs:2066-2078` |

### The frame rule

| # | Rule | Source, state today |
|---|---|---|
| R1 | When a command is in the queue before the cutoff of wake N, frame N applies it. When it goes in after that cutoff, frame N+1 applies it. No command waits past a cutoff, with one exception: a bundle that N8 holds. K7 holds no command: it keeps a source in the frame | `engine/src/wake.rs:18-19`. Built |
| R2 | Output o carries the command in frame N when o is due at wake N. If not, o carries it in its first served frame after N. "Carries" means: the frame was made from the state after the command. It does not mean that a byte of o changed | `tick.rs:483-494`; #510, decision 4. Built |
| R3 | An output can be served up to `SPIN` early, together with another output. Its grid does not move | `engine-core/src/lib.rs:972-978, 937-944`. Built |
| R4 | The bound below is for a frame that the device takes whole. DMX USB Pro: the message is in the queue of the port thread. UDP: the socket of the host took each packet. A dropped or failed frame adds one period, and the engine counts it. The outcome of a frame says what happened to that frame only. Whether the device is there is a different report | `lane.rs:775-777`, `engine-core/src/output.rs:356-368`. **Not true today for UDP:** after one refusal the next 29 sent frames count as failed (`outputs/src/udp.rs:46, 145-147, 164-168`) |
| R5 | After a stall of more than 11 periods the grid starts again from the frame time of the wake. That time is the same for each output, so outputs of one rate stay on one grid | **Not built:** each output reads the clock itself (`tick.rs:799`), so two outputs of one rate can get two grids |

### The bound of the design share

`E(o) ≤ P(o) + S + Q + C + G + B(o) + T(o) + H(o)`

| Term | Is | Today | Source |
|---|---|---|---|
| P(o) | the period of output o, rounded up | 33,334, 22,728 or 16,667 µs | `model/output.rs:63-65` |
| S | an early serve (R3). 0 when all outputs are on one grid | 1,000 µs | `SPIN` |
| Q | the wait behind the wake of another output: at most C − S, and not less than 0. 0 when all outputs are on one grid | no number: it depends on C | derived below |
| C | the work of one wake, from the cutoff to the return to the wait: apply the commands of the wake (K4), make the frame, gather each due route, count the presses, fill the snapshot, write the trace | **no proven bound, no number.** The scheduler is told 2,000 µs for the spin and the work, so 1,000 µs for the work. Nothing holds the work to that | `rt-thread/src/lib.rs:121-135`, `SPIN` |
| G | the thread of the output sees the frame | 200 µs | `LOOK` |
| B(o) | the `take` of the frame before still runs: at most T(o). 0 when two frames are more than T(o) apart | not measured | `lane.rs:917-923` |
| T(o) | `take`. DMX USB Pro: one message of 518 bytes goes into the queue of the port thread. UDP: the adapter makes each packet of the route, finds its destinations, and tries each `send`. Its work is a count of four things: bytes that it reads or copies, universes that it visits, destinations that it looks up, and `send` calls that it tries. A route with no listener has work and no sent packet | **no proven bound today**, not measured | `outputs/src/dmx_usb_pro.rs:432-448`, `udp.rs:389-400` |
| H(o) | output o switches its device: the new adapter holds the frame until the old device finished the frames that it has. 0 when no switch runs | at most: the `take` of the old adapter that runs, plus one more `take` of the old adapter for the frame that waits, plus the time that the old device has to finish, plus 1,000 µs, the interval at which the opener looks (`engine/src/lane.rs:475-497`). For the finish of a DMX USB Pro: `FINISH_WITHIN`, 3 × (500,000 + `QUEUE_FULL` + 14,245) µs. The trace shows the hold and its end | `docs/design/output-cutover.md`, rows Switched and T8; `outputs/src/dmx_usb_pro.rs:79-86` |

C and T(o) are work. They stay letters in each bound of this page. The design bounds work as a count (K2), and a count is not a time. The time of that count on the reference machine is a measured number of Phase 3 (K3). When the system stops the thread in the middle of the work, that time is machine share.

n(o), the packets of one frame:

| Output | n(o) | At the largest route of today, 65,536 bytes (`ROUTE_MOST`) |
|---|---|---|
| DDP | the bytes of the route divided by 1,440, rounded up | 46 |
| sACN | for each enabled transport (IPv4, IPv6, or both: E1.31-2025, 9.4, a source "shall be able to operate on both IPv4 and IPv6 networks, possibly simultaneously"): one data packet for each universe whose data changed, plus one synchronization packet when the route is synchronized (E1.31-2025, 11), plus 3 packets with `Stream_Terminated` for each universe that a new route removes (6.2.6). E1.31-2025, 6.6.2: a universe with no change sends 3 packets, then one each 800 to 1,000 ms. So a frame can have no packet. One source CID has one stream and one sequence counter for each wire universe: two outputs that name one universe are refused when the second is set. The engine of today: IPv4 only, each universe in each frame, no synchronization packet, no termination on a new route, one counter for each output | 128 for one transport, 256 for both, plus 1 when synchronized |
| Art-Net | two kinds of destination, named apart in the trace. Found nodes: one `send` for each universe and each node that lists it in `SwIn` or in `SwOut`, each node once (Art-Net 4: "Subscribed means any universes listed in either the Swin or Swout array"). When no node lists a universe, nothing is sent, and the outcome says "nobody listens", not "sent". For K7 that outcome excuses the press for this output at once, as a failed frame does: no device got the frame (Phase 1, round 6, B20). Set address: when the output cannot listen on port 6454 it sends each universe to the address that the user set, one `send` for each universe (`docs/design/outputs-artnet.md:128-133`); nothing proves that this device listens, and the report says so. The engine of today reads `SwOut` only (`outputs/src/artnet/poll.rs:143-150`) | 128 × the nodes of one universe, or 128 to the set address. The limit of nodes: Phase 2 |

How Q is derived. A wake does not stop for another output. If output o becomes due while the tick works for output x, the tick serves o in its next wake, at once. That wake started more than S before o was due, or o would be in it (R3). The tick is back at its wait C after the cutoff. So o waits less than C − S, and it does not wait when C is at most S.

Outputs of one rate start on one grid: a new output is first due with an output that runs at its rate (`engine-core/src/lib.rs:960-970`). They stay on it when R5 holds.

A worked example, not a bound. It assumes C = 1,000 µs, the time that the scheduler has for the work today.

| Rate of o | One grid: P + C + G | More than one grid: P + S + Q + C + G |
|---|---|---|
| 30 a second | 34,534 µs | 35,534 µs |
| 44 a second | 23,928 µs | 24,928 µs |
| 60 a second | 17,867 µs | 18,867 µs |

Add B(o) + T(o) + H(o) to each cell. They have no number today.

### What the new core keeps, and what it adds

| # | Rule for the new core | State today |
|---|---|---|
| K1 | R1 to R5 hold. A stepped clock proves them for each pair of input and output | R1 to R3 built. R4 and R5: see above. The API is the one input today |
| K2 | Each program has a cost bound: a count of the operations of its blocks, computed from the program and the sizes, with no clock. The engine refuses a program whose count is more than the unit budget, when the program is loaded. `take` has the same kind of bound: n(o) packets. `take` is counted by its four kinds of work (the row T(o)), not by sent packets. A program can make the wake of another output late by at most Q = C − S: when the time of the unit budget is at most S, by nothing | no cost bound. Sizes limit the work (`WORK_LIMIT`, `PLAN_BYTES`, `MAX_DEPTH`) |
| K3 | The unit budget is one number of the design (Phase 2), for the size limit of the owner: 1,024 universes and 16 outputs. Phase 3 measures the time of one unit of each block on the reference machine (MacBook Pro M1 Max, macOS 27.2): the CPU time of the thread in a benchmark, not the wall clock, and never on the tick. What the tick tells the scheduler covers the spin plus the time of the unit budget. No test fails on a time | the scheduler is told 2,000 µs: 1,000 for the spin, 1,000 for the work. Not measured at that size. The engine of today has 64 universes (`engine-core/src/channel.rs:12`) |
| K4 | A wake takes at most 256 commands from the command queues, 8 beats and 2 readings from the queues of the Clock (`tempo-feeds.md` 5c, 5d), and the bundles of the store that are due (N8): at most the places of the store. A bundle takes one place for each of its messages, and one place when it has none, in a wake and in the store (Phase 1, round 2, B04): a bundle of more than 256 messages is refused whole. A wake takes at most 2 program swaps, from a queue of their own (K5; Phase 1, round 1, B04 and B13). A wake takes at most 64 reports of the outputs (K7: attached, removed, silent, the outcome of a frame), from their shared queue of 64 places. The cutoff leaves unread reports in the queue. Each output has four frame boxes and separate places for the start, silence and end of its run. A full queue leaves each report in its reserved place until the queue can take it. The adapter reserves space before it opens a run or calls `take`. If a frame has no place, the adapter skips it before `take` and counts it in the delay report for that output. See [the reference rules for the report queue](semantics.md#output-report-admission). The queues are apart: a beat or a report takes no place of a command. The cost bound counts the sum of all five. The command queues together have 256 places. A command that finds its queue full is refused at t2, and the refusal is counted for its input. A group that must stay whole is published whole or refused whole. A packet that an adapter refused whole is a record for the trace: the refusal queue has 256 places for each wake, and a packet that finds it full is dropped and counted for its input (Phase 1, round 4, B06). Each release that the engine owes holds one of the 256 places until it comes, so a command can be refused while the queues have fewer than 256 commands (Phase 1, round 4, B20). A release that the engine owes is never refused: when a hold is accepted (Blackout held by a connection), the place for its release is kept from then on, and no program swap can refuse that release (Phase 1, round 2, B03). A message of a bundle can state its release as an item does: the bundle is taken with each release, or not at all. The release of a hold in a bundle with a time tag in the future is owed from that time, and its place is kept from the arrival of the bundle: the adapter sends that release not before the time of the tag (Phase 1, round 3, B08). The cost bound of a wake counts the check and the record of each entry, also of an entry that is refused (Phase 1, round 3, B18). No input can make a wake late | built for one queue (`QUEUE`, `front.rs:125-137`), with the kept place of a hold (`front.rs:927-955`) |
| K5 | A program swap is a command. Swaps are prepared in one order, off the tick, and each new program is whole. Frame N−1 is whole from one program. Frame N is whole from the newest program that was published before the cutoff of N. An older program that made no frame is "replaced before use": counted and reported to its sender. The program queue has 2 places: a publish call when both are taken is refused at the call, off the tick, with no receipt, and counted (Phase 1, round 3, B21). Each report has the receipt that the publish call gave to the sender, and the token of the sender (Phase 1, round 2, B22). A swap keeps the state of each block that has the same identity in both programs. A refused swap changes nothing. The cost of the swap is in the cost bound | plans swap by pointer at the cutoff (`tick.rs:455`) |
| K6 | The tick and each output thread do not lock, allocate, free, block, log or call outward, with the trace on | allocations and frees: counted by `engine/tests/no_alloc.rs`. Locks, blocking calls and logs: by review and clippy bans only |
| K7 | A tap gives light (Q7 and Q8, answer B; the form below is the proposal of round 3: Q9, answer A, and Q10, answer A). **No command waits.** A release applies to the state in its frame (R1), so a bundle stays whole (N5) and a late release can never undo a newer press. Sources with a release: a play, a grab, a raw channel hold, the Blackout hold of a connection. A press makes one obligation for each attached output o: `Owed`. A play that starts with no words makes no obligation at the press. Its first live edit to a look with words uses the outputs attached at that edit. The edit keeps the start order. A release before the first offered row leaves no tap. It is `Carried` when a frame of o that carries the press has the outcome "accepted". An outcome names its frame by the run of the output and the frame number, not by the frame time: two wakes can have one frame time, and an outcome of an older run is of another device (Phase 1, round 6, B06). The outcome brings w(o), the time when the device write of that frame returned (DMX USB Pro: the port thread measures it; UDP: t4). The device deadline is w(o) + stay(o). In the VM the obligation is `Met` in the first wake at or after that deadline whose cutoff has taken the acceptance. It is `Excused`, and counted as a tap that o did not get, when o is removed or switches its device, when a frame of o with the press fails or has the outcome "nobody listens", or when o accepts no frame for 11 periods (`MAX_BEHIND`). The time of a removal or of a switch is the time of that event, which the adapter gives with its report, and not the frame time of the wake that takes the report: an output that goes before w(o) + stay(o) did not get the tap (Phase 1, round 6, B08). So the engine keeps the obligation until o proves that time: o gives the results of the frames that `take` got in the order of the frames, and a result for a frame at or after w(o) + stay(o) is the proof. A busy `take` leaves an `Owed` obligation open. Its result can prove the deadline of a `Carried` obligation. A frame for which the adapter did not call `take` proves nothing. Reports have event stamps. Each run ends after its frame results. Silence closes eligible obligations of its run. The first observation keeps its event stamp. A later press is eligible only after 11 periods of continuous silence since that press. The adapter reports the latest eligible press time separately from the event stamp. When the release comes while an obligation is `Owed` or `Carried`, the source goes to the state `Lingering`: for each command and for the API it is released, and it still offers its values to the one Mixer. It stops in the first wake in which each obligation is `Met` or `Excused`. A new press of the same source ends `Lingering` at once: the new press shows. stay(o): UDP 0. DMX USB Pro: the high end of `AdapterFrame` plus the margin U (Q10). A wake uses only the outcomes that it took at its cutoff: the attachments, stay(o), each outcome and w(o) are inputs of the wake, and the trace has them with the wake that took them. A frame can stop showing the released source only once its cutoff has taken evidence for each obligation. For silence, the adapter uses the 11-period threshold, and the VM can clear the source once the cutoff takes that report. Four frame boxes bound storage. The delay until a cutoff takes the evidence has no proven upper bound. **What the engine cannot see:** the time from the return of the write to the widget (`HostToAdapter`, `SerialLink`: not known). K7 holds on the DMX wire when that time differs by less than U between the message with the press and the first message without it. The state table of each source with `Lingering`: Phase 1. The engine counts each linger and each excused obligation. A play that ends is counted as a linger when an obligation is open at the time of its end, also when no frame is between its end and w(o) + stay(o) (Phase 1, round 6, B10) | **not built:** today a press and its release before one cutoff make no frame, and both count as carried (`tick.rs:282-289`) |

For an accepted frame, the result can enter the report queue at or after max(t4, w(o)). For a USB write failure, it can enter only after the port thread knows the failure and `take` has returned. The adapter keeps the frame box until the final result enters the queue. The report keeps its event stamp, t4, w(o) for an acceptance, and the output, run and frame number.

The contract does not ask for less than one period. A frame at its due time is the theory (`docs/design/theory.md`, idea 1).

## The input segments (t0 to t2)

| Input | Today | t1 is | Who stamps t1 | Before arrival, t0 to t1 |
|---|---|---|---|---|
| MIDI: APC mini mk2, USB | designed only: no MIDI code | the stamp of the event packet (`MIDIEventPacket.timeStamp`). When it is 0, the time when the adapter reads the packet | CoreMIDI, or the adapter when the stamp is 0. The trace says which | scan of the controller: not known. USB bulk transfer: no bound in the USB spec, time base 1 ms. For the second and later events of one packet: their real time is not known, they get the stamp of the packet |
| OSC: UDP, and a stream | designed only: `SetOsc` is a UI row | the datagram is in the socket | the system, on its monotonic clock (`SO_TIMESTAMP_MONOTONIC`): a step of the wall clock does not move it. The system gives the wall clock of the receipt in the same read (`SO_TIMESTAMP`): the adapter uses that pair for a time tag (N8). A stream (OSC 1.0: a packet with its size in front, over TCP; OSC 1.1: SLIP frames): t1 is the return of the read with the last byte of the packet, stamped by the adapter, as for OS2L (N6) | sender and network: not known |
| OS2L: TCP, from VirtualDJ | designed only: `TempoFeed::VirtualDJ` is not read | the read of the adapter returns the last byte of the JSON object | the adapter, after its read. A TCP stream gives no stamp for a message | when VirtualDJ sends the beat, and its `os2lBeatOffset`: not known. A sender with the Nagle algorithm on can hold a small message for 100 to 200 ms on macOS. The wait in the buffer of the system until the adapter reads: not known |
| API: WebSocket on loopback | built | the read of the server returns the whole text message: a message can come in more than one frame (RFC 6455, 5.4) | the adapter, after its read | client and loopback: not known. The wait in the buffer of the system until the server reads: not known |

The adapter reads the clock, then puts the command into the queue. No clock value is the time when the command is in the queue: that time is between the clock value of the adapter and the cutoff of the frame that takes the command. R1 uses the order of the queue, not a time. The report starts at the clock value of the adapter. So when the system stops the adapter before the command is in the queue, the report shows that time in the engine segment.

### Rules for the In segment (t1 to t2)

| # | Rule | State today |
|---|---|---|
| N1 | Each adapter states the largest message that it accepts, and refuses a larger one. Its work before the queue has a cost bound, a count: the bytes of the message, the elements of a bundle, and the mapped methods that one OSC address pattern matches (OSC 1.0: each matched method is called). The API of today has the defaults of its library: 16 MiB for a frame, 64 MiB for a message (`engine-server/src/lib.rs:498-499`) | API: text frames, no stated limit |
| N2 | A press never waits for an edit, a file or a device: none of them holds a lock or a queue on the path of a press (`owner-rules.md`: "Pressed is pressed") | **Not true today in two cases.** A connection is not read while 32 of its replies wait, and an edit at the front can hold them for 10 s (`engine-server/src/lib.rs:506, 565-568, 600, 839`). A press takes the lock that the admission of an edit takes (`lib.rs:943, 1154`). True: a press does not wait for the preparation of an edit (`lib.rs:691-693`) |
| N3 | t1 goes with the command to the tick. The trace shows t1, t2 and the frame number | not built: the one stamp is t2 (`engine/src/front.rs:2066-2078`) |
| N4 | The engine measures t1 to t2 for each input | not built. Today no report has the socket read, the JSON parse or the wait for the lock (#525) |
| N5 | The messages of one OSC bundle are applied in one frame, in packet order. One message with an address pattern is applied to each mapped method that it matches, in the byte order of their names, whole or not at all (Phase 1, round 2, B23). A bundle that does not fit in one wake is refused whole (K4). A bundle inside a bundle is a bundle of its own, with its own time: OSC 1.0 does not ask that it is applied with the outer one. One wake applies its entries in the order of their effective times. For a bundle with a tag after its arrival, held or not: the time of the tag. For each other entry: its arrival. The arrival is the clock value that its adapter read before the queue (for a beat: the time at which it was heard, `tempo-feeds.md` 5c), and not less than the arrival of the entry before it in its queue. So the order of a queue stays, but for a bundle that its sender scheduled for later: that bundle raises no other entry, and it is applied at its tag on each side of a cutoff (Phase 1, round 1, B11). For two equal times: the program queue (K5), then the command queues by the number of their input, then the beat queue, then the reading queue of the Clock; in one queue, the place in the queue. So a press goes before a beat of the same time (O1: `tempo-feeds.md` 5c, "on a tie the command first"; the owner rule of 22 Nov, "A press goes first"). Each of these values is in the trace, so the order can be made again. The trace has the tag as it was written, the time of the tag and the effective time (Phase 1, round 3, B16) | OSC 1.0, Temporal Semantics. Designed only |
| N8 | A bundle with a time tag in the future is held and applied in the first frame whose frame time is at or after the time of the tag (Q5, answer B). A tag in the past, or the tag "immediately", is applied in the next frame. The adapter changes the tag to engine time once, with the pair of clock values of the receipt: the wall clock and the monotonic clock that the system stamped on the datagram. A step of the wall clock after the receipt moves nothing, also before the adapter reads. For a stream there is no such pair: the adapter reads both clocks after the read, and the report names that window. The store has a fixed number of places. A bundle that finds it full is refused whole and counted. Each time that a tag can state is accepted: only a full store refuses. A held bundle is not in the show file, so it is lost when the engine stops | OSC 1.0: the server "must store the OSC Bundle until the specified time". Designed only |
| N6 | The OS2L adapter reads a stream: one JSON object can arrive in any number of reads, and one read can hold more than one object. An object that is larger than the limit of N1 is refused, and the connection closes | os2l.org gives no frame format; its reference code reads one object from one read |
| N7 | A press of OS2L (`btn`, `cmd`) goes to the command queue. A `beat` goes to the beat queue of the Clock: 8 places, its own producer, with each field of the message (`change`, `pos`, `bpm`, `strength`). The trace has them. A full beat queue never takes a place from a press, and a producer that the system stops holds only its own queue. So each queue has its own cutoff in a wake, some instructions apart, and R1 holds for each queue. Two items of two queues that are published between those cutoffs can go to two frames, the later item first. The tick applies what it took in the order of the time stamps, and the trace shows what each frame took. The engine counts each beat that it loses | designed in `docs/design/tempo-feeds.md` 5c and 5d (#217). Not built for OS2L. What the Clock does with `pos` and `change`: `semantics.md`, part T, "The parts of an OS2L beat" |

A beat is not a press. It moves the grid of the Clock. A beat that moves the grid forward starts the looks that wait for that beat, in the frame that applies it (`tempo-feeds.md` 5b, step 7): that frame has the bound E(o) from the t2 of the beat. A beat that would move the grid back past a beat that the grid already reached is stale: it moves nothing (step 4), and the engine counts it apart.

A held bundle (N8) has the bound E(o) from the time of its tag, not from t2. Nobody knows how far the clock of the sender is from the clock of this computer: the report names that difference as `NotKnown`.

## The output segments (t4 to t5)

| Output | Today | After the handoff | Bound of the computed parts |
|---|---|---|---|
| DMX USB Pro | built | the table below | a formula of the settings that the widget answers. 62,385 µs at (9, 1, 40) |
| DDP | built | the network and the controller | none: not known |
| sACN | built, not reachable in the app (#211) | the network and the node | none: not known |
| Art-Net | built, not reachable in the app (#211) | the network and the node | none: not known |

For a UDP output the engine knows only what the socket of the host did. A packet that the network loses is not counted. A report of a UDP output never says that the device has the frame.

### DMX USB Pro, after the handoff

The widget keeps three settings: break b and mark m in steps of 10.67 µs, and rate r in frames a second. The engine reads them and never writes them (`outputs/src/dmx_usb_pro.rs:98-146`).

| Part | Low, µs | High, µs | Source |
|---|---|---|---|
| Wait in the queue of one message | 0 | 14,245 (`LINK_TIME`) when the port takes each write at once: the port thread sleeps that long after each write. When the write before is not finished there is no bound from the moment when the message went into the queue: the 500,000 (`STALLED_FOR`) count from the first time that the write before took no byte. A message can wait 500,900 µs behind a write that stalls for 499,000. The port thread measures this wait. It is not computed from the time of the frame before | `dmx_usb_pro.rs:48, 78, 742-750, 867-889` |
| `HostToAdapter`: the wake of the port thread, USB | not known | not known | |
| `SerialLink`: one message on the link to the widget | not known | not known | the engine of today reports 11,396 µs: 518 bytes of 11 bits at 500,000 baud. That is an assumption: see below |
| `AdapterFrame`: the widget sends on its own timer | 0 | the larger of 1,000,000 / r and W(b, m). At r = 0 ("fastest rate possible", ENTTEC API p.4) no spec gives a high end: the API permits 1 to 40 a second, so a period is not shorter than 25,000 µs, and W(b, m) is the time of slots with no gap, not a period. The budget names this part not known at r = 0. K7 uses the larger of W(b, m) and 25,000 | ENTTEC API p.3 and p.4; `dmx_usb_pro.rs:135-144` |
| `DmxWire`: break, mark, then the slots | (b + m) × 10.67 + 2 × 43.12: the end of slot 1 | W(b, m) = (b + m) × 10.67 + 513 × 11 / 0.245: the end of slot 512 | ENTTEC API p.3; bit rate 245 to 255 kbit/s, bit time 3.92 µs at the fast end: E1.11-2024, table 6. 11 bits at 245 kbit/s are 44.90 µs |
| `SlotGap`: between slots and frames | not known | not known | E1.11 permits a mark of up to 1 s between two slots (table 6, row 9) |

| Settings (b, m, r) | Queue | `AdapterFrame` | `DmxWire` | Sum of the computed parts, high |
|---|---|---|---|---|
| (9, 1, 40): the defaults | 14,245 | 25,000 | 23,140 | **62,385 µs** |
| (127, 127, 1): the slowest that the widget accepts | 14,245 | 1,000,000 | 25,743 | **1,039,988 µs** |
| (127, 127, 40): a frame on the wire that is longer than the period | 14,245 | 25,743 | 25,743 | **65,731 µs** |

Limits of this table:

| Limit | Why |
|---|---|
| `SerialLink` has no number | ENTTEC: the baud rate "is a dummy value and does not control the USB communication speed" (API p.1). The spike saw the opposite with the driver of macOS: at 57,600 baud the link took about 5 kB/s (`docs/spikes/dmx-timing.md:91`). Nobody measured it at 500,000 baud |
| `DmxWire` is true only if the widget keeps the bit time of E1.11 | ENTTEC states no tolerance. Its default mark of 10.67 µs is less than the 12 µs that E1.11 asks of a transmitter (table 6, row 2) |
| The low end of `DmxWire` is slot 1, the high end is slot 512 | a command can set each slot of the universe (`SetChannel`), also a slot that no fixture has |
| A port that takes no byte | after 500 ms the link counts as lost and frames fail (`STALLED_FOR`). A write that ends before that makes the next frame wait in the queue: the first row. The sums above are for a port that takes each write at once |
| The widget sends at most 40 frames a second | at 44 a second about 4 messages a second are replaced before they go out (`docs/design/outputs-dmx-usb-pro.md:71`) |

### Times behind a UDP output

The engine does not know which device receives. These numbers are for the evidence of Phase 3, not for a report.

| Device | Time | Source |
|---|---|---|
| WLED | shows a frame on the push flag, and only when its clock of whole milliseconds moved by more than 15 since its last show. An elapsed time of 16 ms or more always passes. Between 15 and 16 ms it passes or not, by the phase of that clock. At 60 a second two frames are 16.667 ms apart, and 15.667 ms after an early serve: that frame can wait for a later pass of the WLED loop | WLED source `wled00/udp.cpp:477`: `millis() - strip.getLastShow() > 15` |
| WS2812B strip behind WLED | nominal: pixels × bits × 1.25 µs, then a reset of 50 µs or more (280 µs or more for the V5 part). 480 RGB pixels: 14,400 µs plus the reset. RGBW has 32 bits: 19,200 µs. The data sheet permits ± 600 ns for a bit, so the nominal time is not a floor | WS2812B data sheet p.3, our arithmetic |
| A DMX gateway behind Art-Net | accepts at most 44 packets a second for a universe of 512 channels (Art-Net 4, p.64). When it sends DMX is its own matter | Art-Net 4, p.33 and p.64 |
| A DMX gateway behind sACN | E1.31-2025, 6.6.1 limits the source, not the gateway: a source sends no faster than E1.11 permits for the same number of slots. A packet of 25 slots takes 1,204 µs at the nominal bit time, so a short universe can go faster than 44 a second. With 513 slots: 22,233 µs or more for a packet | E1.31-2025, 6.6.1; E1.11-2024, table 6 and note 1 |

## The 16 paths

A press of each input goes to the command queue: there is one kind of command. A beat does not (N7). So each press path is a sum:

`D(i, o) = Before(i) + In(i) + Wait + E(o) + After(o)`

`Wait` is a wait that the sender asked for: the time to the tag of a held bundle (N8), or to the beat or bar of a start (`When`). It is not a delay of the engine. A report shows it apart, and E(o) counts from the frame time at which the item can apply. The sample "carried" of R2 stays as it is. `In(i)` is measured; its work has the count of N1.

Bounded parts in µs, at the default rates, with more than one grid:

| | DMX USB Pro, 44 | DDP, 60 | sACN, 44 | Art-Net, 44 |
|---|---|---|---|---|
| E(o), the parts with a number: P + S + G | 23,928 | 17,867 | 23,928 | 23,928 |
| E(o), the parts with no number today | Q + C + B + T + H | Q + C + B + T + H | Q + C + B + T + H | Q + C + B + T + H |
| After(o), computed, high | 62,385 at (9, 1, 40) | 0 | 0 | 0 |
| **Budget of the path: the bounded parts** | **86,313 + Q + C + B + T + H** | **17,867 + Q + C + B + T + H** | **23,928 + Q + C + B + T + H** | **23,928 + Q + C + B + T + H** |
| After(o), not known | port thread, USB, serial link, slot gap | network, controller, strip | network, node, its DMX | network, node, its DMX |
| **Worst case of the path** | **not known** | **not known** | **not known** | **not known** |

| | MIDI | OSC | OS2L | API |
|---|---|---|---|---|
| Before(i), computed | 0 | 0 | 0 | 0 |
| Before(i), not known | scan, USB, later events of a packet | sender, network, clock difference to the sender (N8) | beat time of VirtualDJ, Nagle at the sender, buffer of the system | client, loopback, buffer of the system |
| In(i) | measured | measured | measured | measured |

A cell of the 4 by 4 table is the budget of its column, plus the parts that its row and its column name. One budget for each output is the whole table, because no input has a computed part.

Paths that this contract leaves out: the LEDs of the APC mini, the `feedback` of OS2L, IDN, audio in. The body of #519 names 4 inputs and 4 outputs.

### What makes a "not known" part known

| Part | What gives it a number | Who |
|---|---|---|
| What the APC mini sends in a fast fader move | a capture with the time stamps of the host: the number of events, the time between two packets, and how many events one packet holds. Two events of one packet have one stamp, so the shortest gap is not the rate of the controller. The capture does not give the delay of the scan or of USB | owner: the device, in Phase 3 |
| Scan of the APC mini, USB transfer, beat time of VirtualDJ | nothing that we have. It needs the finger or the sound and the message on one clock | stays not known |
| USB speed of the APC mini | `system_profiler SPUSBDataType` with the device connected | owner: the device |
| Framing of VirtualDJ, Nagle | a capture of the TCP stream on loopback, with times, from a real session | owner: VirtualDJ, in Phase 3 |
| `SerialLink` | the time that the host needs to drain 1,000 messages to the real widget at 500,000 baud. It gives the mean for one message | owner: the device, in Phase 3 |
| `HostToAdapter`, `SlotGap`, the real `AdapterFrame` and `DmxWire` | nothing: there is no instrument for the DMX wire (Q4). The first two stay not known, the last two stay computed | |
| Network, controller, node | a Wireshark capture beside the receive stamps of the host, for the last packet of each frame | owner: the devices, in Phase 3 |
| The time of the unit budget, T(o) | Phase 3: the CPU time of each block and of one `send`, and a histogram of C and of `take` | the proof slice |

### What the contract does not promise

| Not promised | Why |
|---|---|
| A fader value that a newer value replaces before the cutoff reaches the light | the state at the cutoff decides. Only a press has K7 |
| That the DMX USB Pro sends each frame that it takes | the widget sends 40 frames a second and replaces a message that it did not send yet. At 44 frames a second it replaces about 4 of 44, and the engine cannot see which. A press is safe from this (K7). A value of a fade that stays for one frame is not |
| An edit or an output change within a budget | it is prepared off the tick. An output change can wait 10 s for a switch (`engine-server/src/lib.rs:839`) |
| A budget while the machine sleeps or runs the engine under background policy | the grid starts again after 11 lost periods (`MAX_BEHIND`). The engine reports the gap |
| The first frame after a device opens | the widget answers its settings first: at most 100 ms (`docs/design/outputs.md`, "Ask") |
| That a UDP device has the frame | the engine sees its own socket only |
| The reaction of the light | the delay ends when the light has its value |

## What the engine reports

| Segment | Report | Kind | Today |
|---|---|---|---|
| Before arrival | the parts in order, each `Computed {low, high, source}` or `NotKnown` | computed | not built |
| In: t1 to t2 | a histogram for each input: p50, p95, worst, count | measured | not built |
| Engine: t2 to t4 | a histogram for each output: "press to light". One sample for each press and each output: from the stamp of the press to the handoff of the first frame of that output that carries it (R2) | measured | built (`tick.rs:180-202`), but it ends before `take` and it has no sample for a frame that a UDP output sent while it proves the device |
| `take`: T(o) | a histogram for each output, beside n(o) | measured and computed | not built |
| Due time to t4 | a histogram for each output: lateness | measured | built (`tick.rs:131-135`) |
| C: cutoff to the return to the wait | a histogram of the elapsed time of each wake, beside the computed work: the count of the program times the unit time. The engine does not measure how much of the elapsed time was an interruption | measured and computed | not built |
| After the handoff | the parts in order, each `Computed`, `Measured` or `NotKnown`. DMX USB Pro: six parts, and the wait in the queue is `Measured`, from the queue to the write | computed and measured | built with five parts and two kinds (`engine-core/src/health.rs:78-139`). The sixth part and `Measured`: not built |
| Output evidence | For each report, the event, when the final result became available, when it entered the queue, and which cutoff took it. The report gives the measured waits from production to publication and from publication to cutoff when it has those stamps. It reports `NotKnown` for a wait without stamps and for the upper bound on receipt delay | measured | not built |
| Counts | accepted, dropped, failed, off beat, press missing, commands refused for each input, bundles refused by the store, beats lost, programs replaced before use, lingers and excused obligations (K7), frames skipped before `take` for each output (K4), trace entries lost | counted | built for the first five. The other counts are pending |

| # | Rule of a report | Source |
|---|---|---|
| P1 | A part that is not measured is `Computed` from a spec or `NotKnown`. It is never 0 | `health.rs:78-81` |
| P2 | Each report names, in order, each part that it leaves out | `owner-rules.md`, 25 Nov |
| P3 | An outside stamp is a witness only where one event causes the other. Upper checks, which must hold: the report up to the start of `take` is at most the outside time up to the arrival of the first packet of the frame; the report up to t4 is at most the outside time up to the moment when a client sees the outcome of the frame. The arrival of a packet is no witness for t4: `take` can return after the packet arrived. Lower check: the outside time minus the time of a probe on the same link. It is an observation, not a proof: one packet can take longer than each probe, and the time in the device is not known. Each check states its width, and the lower check decides nothing | the two checks of `engine-server/examples/delay_agreement.rs:14-18` |
| P4 | Each trace entry has the frame number. A command entry has its input, the original address or pattern and value, the resolved port for each call, the message index in a bundle, t1, the clock value before the queue, the wake that saw it, and the frame that applied it, when one did. A message that makes no command has an entry too, with `Unmapped` or `Refused`: an entry of fixed size in a ring, like each other entry. An output entry has the output, the run of the output, the frame that serves it, its due time, the bytes that changed with their place in the route, the number of packets that were sent, and one outcome. For a frame that `take` got: the start of `take`, t4, and w(o) of K7. The K7 report retains the output, run, frame number, frame time, t4, offered bits and native outcome, including w(o) when accepted (Phase 1, round 6, B20). The adapter stages the other output facts for the trace, keyed by output, run and frame. For each frame that `take` did not get: `NotCalled` with its reason (no spare box, no place reserved for silence, an older frame that a newer one passed, a held frame that was replaced, no device) and the time of that decision, and no time of `take`. For a UDP output, each `send` that the adapter tried has an entry: the wire universe or the offset, the destination, the result, the frame and the run of the route. The cost of each entry is in the cost bound, with the trace on | #503, part 2; #510, decisions 2 and 4 and "Done when" |
| P5 | Only the tick writes the trace. Full staging or a full trace ring loses the trace record and counts it. The K7 report still goes to its own queue | #510, decisions 1 and 3 |
| P6 | No report is a limit. Health judges by nothing that the user did not set | `owner-rules.md`, 25 Nov. **Not built:** Health judges by 1 ms of lateness and by the period plus 5 ms (`health.rs:141-149, 214-230`) |
| P7 | On a stepped clock each measured segment is exact: the test knows each edge, and the report equals the difference | new. It closes the gap of P3 |

## When a budget is met (Phase 3)

| # | Check | How | Evidence |
|---|---|---|---|
| M1 | The design share | a stepped clock: a table test of R1 to R5 for each pair of input and output. It checks the frame number that carries the command, the due time and the handoff time of each frame, that outputs of one rate stay on one grid, also after a stall, and K7: a tap stays for the stay time of each output; Blackout on, off, on from one connection before one cutoff ends dark; a bundle with press, release and one more command applies whole in one frame; the adapter detects silence after 11 periods, and the VM ends the linger at the cutoff that takes that evidence | a calculation, no machine in it |
| M2 | The cost bound | 1: a proof that the count of each program that the engine accepts is at most the unit budget, for all inputs of that program. 2: the test set has the largest wake that the rules permit, at 1,024 universes and 16 outputs: a program at the unit budget, 256 commands from the queues, 8 beats and 2 readings, a full store of held bundles that are all due, an OSC pattern that matches each mapped method, a swap, 16 due routes of 65,536 bytes, the snapshot and a full trace. 3: for each block, the CPU time of the worst input is at most its count times the unit time. A histogram of C is reported and compared (M5). It decides nothing alone | proof, then benchmark |
| M3 | The wire | DMX: the debug output of the engine shows what the adapter accepted for each frame, with the frame number and the time stamps, and a person sees the real lights do it. Network outputs: a Wireshark capture has each packet that the trace says the adapter sent for the frame, and no other. It also has the packets that no frame carries: the 3 packets at the end of an sACN stream, the packets of unchanged data, discovery, the synchronization packet, the 3 packets for each universe that a new route removes. The capture agrees with the entry of each `send` (P4): destination and result. sACN runs once for each transport and once with both: the packets of both are equal. The decoded discovery list is equal to the set of all active universes, also those sent to one address (E1.31-2025, 4.3, 8.5). Art-Net has a node that lists a universe in `SwIn` only, and the set address | real device |
| M4 | The report is true | P7 for each measured segment. P3 for each path on the real device, with its width | stepped clock, real device |
| M5 | Keep or beat | old engine, new engine, in turns, 5 runs each, in one session, with the same rig and the same commands through the API: the one input that both engines have. Both engines write each sample to a file, so no histogram range hides a value. Both are measured between the same two edges: the clock value of the press, and the start of `take`, which is the handoff stamp of the old engine. Measures: press to the start of `take`, press to the return of `take` (both engines get the same stamp at that edge in the test build), and lateness. For each of p50, p95 and p99: the median of the new runs is at most the median of the old runs plus 100 µs. Worst values are reported and decide nothing. Each run has the same number of presses, and the new engine has no more dropped frames, failed frames, refused commands or missing presses than the old one. MIDI, OSC and OS2L have no old engine: their In times are reported from the real captures (M4), not compared | samples and counts |
| M6 | The real-time rules | no allocation and no free: the counting allocator on the tick and on each output thread, with the trace on and a full trace ring, also in the wake that ends the last use of an old program. No lock, no blocking call, no log: the build bans them in the crates of the tick and of the output threads (clippy, `scripts/layers.mjs`), and a model check of each queue (`loom`) shows no wait | test and build |

M5 compares two engines on one machine at one time. It sets no limit in milliseconds. The old engine has 64 universes, so M5 runs at that size. The size limit has M2.

No instrument checks the computed parts of the DMX wire (owner, Q4). They stay calculations from the spec, and each report says so (P1).

## Raw material

| # | What | We have | Missing | Needed for |
|---|---|---|---|---|
| 1 | Specs | each in [sources.md](sources.md), with edition and link. E1.11-2024 and E1.31-2025 are read: both are public files at ESTA | MIDI 1.0 Detailed Specification: a login at midi.org. The manual of the DMX USB Pro, for its defaults | Phase 0 |
| 2 | APC mini mk2 | a real capture of 847 messages (`research/386-apc-midi/ref/apc/controls-live.log`), the LED check of the owner, the protocol of Akai by link | time stamps: the capture has none. The rate of a fast fader move | Phase 3. K4 holds for each rate without it |
| 3 | OS2L | nothing | JSON and a TCP capture from a real VirtualDJ session | Phase 3. N6 holds without it |
| 4 | Art-Net, sACN, DDP on the wire | nothing captured. The test receivers come from our own pages, checked against two crates | a Wireshark capture of our network outputs, and of QLC+ for the same show | M3, Phase 3 |
| 5 | The real rig | `research/386-apc-midi/ref/rig.md`, 1,782 fixture files in `fixtures/qlcplus/` | the QLC+ workspaces of the owner: not in the repo | Phase 3, Phase 4 |
| 6 | Oracle: the old engine | the mixed frame in the snapshot, for tests only (`engine/src/snapshot.rs:22-24`). Expected bytes in tests are written by hand | a record of the inputs of each wake: wake number, frame time, commands, due outputs | Phase 4 |
| 7 | Oracle: QLC+ | nothing | QLC+ output for the same show. It decides who wins in another way (`docs/design/who-wins.md`), so only a show with one source for each channel can be equal byte for byte | Phase 4 |
| 8 | Oracle above 64 universes | nothing: the old engine stops at 64 | the reference interpreter of Phase 1 | Phase 3 |
| 9 | Earlier work, ideas only | list in [sources.md](sources.md) | | Phase 1 |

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
| 1 | `semantics.md` gives one rule for each of: a value and its types, a program, frame N as a function of the program, the state after frame N−1, the frame time and the items of frame N (commands, beats, due bundles, the outcomes of the outputs with their run, their frame number and w(o), the attached outputs with stay(o) and their run), what the language cannot express, a swap |
| 2 | The reference interpreter runs each example of the page and gives the frame that the page states |
| 3 | The laws are properties that the interpreter checks: the same inputs give the same frame; a frame does not depend on the rate of an output, but for the length of a linger (K7); each press stays for the stay time of each attached output that is not excused (K7); a release never waits, and a command after it sees the source as released (K7); a swap obeys K5; a swap keeps each play, hold, Blackout, Master and the Clock; a refused swap leaves the state as it was; a swap to program C that replaces program B before use gives the same state as a swap to B and then to C at one cutoff, with no step of the state between; two swaps in two wakes give the state of the interpreter that runs them in turn; each program ends within its cost bound; memory after the load is constant |
| 4 | The engine of today is a program. Each row of `who-wins.md` is an example with its bytes. So is one example of each of: a curve, a pair of coarse and fine channels, a modifier, a look that starts on a beat |
| 5 | One round of each breaker that #519 names gives no break. A break is a program and inputs for which the page allows two frames, or the interpreter and the page differ, or a law fails |

### Phase 2: design

| # | Condition |
|---|---|
| 1 | Each rule of this page has one design parameter: R1 to R5, K1 to K7, N1 to N8, P1 to P7. The matrix is uncoupled or decoupled, and each mark off the diagonal has a reason |
| 2 | Each block has a cost bound as a formula of its sizes. The memory at the size limit is a number that is computed before start, beside the number of the engine of today for the same show |
| 3 | The trace record is defined for each edge of the path |
| 4 | Each term of a budget names the design parameter that keeps it |
| 5 | One round of each breaker that #519 names gives no break: a failing scenario or a number |

### Phase 3: proof slice, dark

| # | Condition |
|---|---|
| 1 | M1 to M6 hold for each of the 12 paths of the slice: 4 inputs, 3 outputs (the body of #519) |
| 2 | Differential tests: zero differences between the reference interpreter and the VM, over generated programs, over the real captures of the raw material, and over shows of 65 and of 1,024 universes |
| 3 | A model check of the swap and of each queue, with two queues that are published between their two cutoffs (N7), finds: no lost command, no command twice, commands in the order of their queue, no frame from two programs, no wait on the tick, and no program that is freed while a thread can read it |
| 4 | Nothing of it is reachable in the app |

### Phase 4: shadow

| # | Condition |
|---|---|
| 1 | The new engine gets the inputs of each wake of the old one: wake number, frame time, commands, due outputs, the attached outputs with stay(o), and each outcome that the wake took, with its run, its frame number, w(o) and t4. The old engine has no K7: for a tap these inputs decide when the linger ends, and the difference is on the list of condition 3 |
| 2 | Each served frame of each output is compared byte for byte. The frames match one to one, by wake number and output: a frame that only one engine made is a difference. At each wake the state that the API shows is compared too: for each channel its value and who holds it, and each part of the state that does not depend on the machine: Master, who holds Blackout, each play with its state (also a play that waits), the grabs, the raw holds, the rules of the Mixer and the Clock |
| 3 | Zero differences that are not explained. A difference is explained when it is a defect of the old engine with its issue, or a change that the owner approved before the run. Decided before the run, on 2 Dec: N8 (the owner), K7 (the lead, under the order of the owner: full functionality, no cut in scope) |
| 4 | The runs: each scenario test of today, and one recorded session on the real rig of the owner. The session uses each look, each fixture type and each input of the rig: the page of the run lists them |
| 5 | QLC+: for a show with one source for each channel, each frame at rest is equal to the output of QLC+ for the same show |
| 6 | The shadow gives the new engine the wake times of the old one. So it does not check the scheduler, the input adapters or the packets. For those: M1 to M6 for the fourth output too, a capture of each network output with the packets that no frame carries (M3), and one session of the new engine alone on the real rig, with the owner at the lights |
| 7 | Then the owner decides |

## Questions and answers

Answers: the lead and the owner, 2 Dec (crew mail 341 and 342; #519, Decisions). Each row says who.

| # | Question | Options | Recommended | Answer |
|---|---|---|---|---|
| Q1 | #519 asks for a worst-case budget. The owner forbids a fixed limit in milliseconds | A: a budget is a calculation of floor and design share, used only as evidence in this track; the machine share is reported and compared with the old engine (M5). B: fixed limits for each path. C: no budgets, reports only | **A** | **A** (owner rule of 25 Nov). So the worst case of a whole path stays "not known" |
| Q2 | The reference interpreter of Phase 1 is code. The brief says docs only until Phase 3 | A: a Rust package in `docs/design/vm/reference/`, outside the workspace, run by hand, never built into the product. B: text only. C: a dark crate in Phase 1 | **A**: the breakers can run a failing scenario | **A**: outside the workspace, never in the product |
| Q3 | E1.11 and E1.31: the download form at ESTA asks for name, email, company and phone | A: the owner or the lead gets both and gives the local path. B: secondary sources stay, marked | **A** | closed in round 1: both are public files at `tsp.esta.org`, with no form. Read on 2 Dec, not in the repo |
| Q4 | Evidence on the DMX wire needs an instrument. The spike had none | A: a logic analyser with an RS-485 receiver, for bytes and times. B: a second DMX USB Pro as a receiver (label 5). It gives bytes only: the FTDI latency timer makes its stamps 16 ms coarse. C: bytes only, no times | **A**, and B until it is there | none of them: no instrument. "We check it just with debug output and of course the actual light control" (owner, 2 Dec). Wireshark for network outputs only |
| Q5 | An OSC bundle with a time tag in the future. OSC 1.0: the server "must store the OSC Bundle until the specified time". OSC 1.1 gives the tag no meaning | A: apply it in the next frame after arrival and write the tag to the trace. Breaks OSC 1.0. B: hold it in a store of fixed size and apply it in the first frame at or after its time; a full store refuses it. C: refuse it and count it | **B**: with A, a sender that schedules 250 ms ahead gets the light 250 ms before the sound | **B** (owner, 2 Dec, after round 1, GPT B14). The first answer, A, is withdrawn. Rule N8 |
| Q6 | Captures that need the devices of the owner: APC mini with time stamps, VirtualDJ on loopback, our outputs on the wire | A: before Phase 2 ends, for rows 2 and 3 of the raw material. B: in Phase 3 | **A**: K4 and N6 depend on them | **B**: in Phase 3 (owner, 2 Dec) |
| Q7 | A press and its release arrive before one cutoff: a tap shorter than one frame. Today no frame shows it (`AGENTS.md`: "A press is in the very next frame") | A: as today. The state at the cutoff decides; the engine counts the press (K7). B: a press stays for one frame of each output before its release applies | **A**: it is the engine of today, so Phase 4 can compare bytes. With B the widget can still drop that one frame | **B** (the lead, 2 Dec, under the order of the owner: "full functionality is key", no cut in scope). A tap must give light. Phase 4 lists it as an explained difference. Rule K7 |
| Q8 | K7 and the DMX USB Pro. The widget sends 40 frames a second. A press that stays for one frame of 22.7 ms is replaced before it goes out in about 1 of 11 cases. The engine cannot see which frame the widget replaced, so the trace cannot show it | A: as Q7 says: one frame, and that case is a fault of the output. B: each adapter states how long a value must stay so that the device sends it (DMX USB Pro: one period of the rate that the widget answered, 25 ms; UDP: 0). K7 holds the press until the frames with it cover that time: 2 frames here | **B**: only then a tap gives light on the DMX wire each time. The cost is one more frame of hold on that output | **B** (the lead, 2 Dec, the same reason as Q7). Rule K7 |
| Q9 | The form of K7. As written in round 2, a held release waits and applies later. That splits a bundle (round 3, B03), and a late "off" undoes a newer "on" (B07): Blackout on, off, on before one cutoff ends lit | A: no command waits. The release applies at once; its source lingers in the one Mixer until each attached output has had the pressed value for its stay time, or is excused (lost, removed, no frame for 11 periods). All outputs show the linger. B: as A, but each output keeps only its own bytes of the tapped source for its own stay time, so a fast output goes dark sooner. It needs a table of held bytes for each output and a rule for which channels belong to the tap. C: as round 2 | **A**: one Mixer, one frame for all outputs, each row in a state table. The cost: on a rig with a DMX USB Pro, a tap stays about 50 ms on each output | **A** (the lead, 3 Dec, under the owner order "full functionality") |
| Q10 | The margin U of K7 for the DMX USB Pro. The engine sees when its write to the port returns. It cannot see when the widget has the message (no spec, no instrument: Q4). If the message with the press takes longer on that way than the next message, the widget can send neither (B01) | A: U = one period of the widget, 25,000 µs. A tap stays 50,000 µs after the write: 3 frames at 44 a second. Safe while two messages differ by less than 25 ms. B: U = 0. A tap stays 25,000 µs. Safe only when each message takes the same time. C: U = 2 periods: 75,000 µs, safe to 50 ms | **A**. Nothing can prove it from the computer: Phase 3 checks it with the owner at the lights (M3), with 100 taps counted | **A** (the lead, 3 Dec, under the owner order "full functionality") |
