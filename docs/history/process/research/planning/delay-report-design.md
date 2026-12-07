# Floor: one shape for the delay report

Planner, eighteenth session, 3 Dec. For #525, #529, #531 part 2, #534, #535, #539, #540. Two research agents read `main` at `ebf0d6b9`, and the planner read the lines of each decision. An Opus checker read this floor against the code and the tickets: its 15 findings are in (version 2). Nothing was built or run. This is the floor of each builder's plan. **The plan of each real-time core ticket goes to the planner before code: #529, #531, #535, #539, #540, and #525 with #510.**

Owner rule (25 Nov): "No fixed millisecond delay limit, not in a test, the scorecard or the product. The engine reports its delay accurately and names what it leaves out."

```mermaid
flowchart LR
  C["Client<br/>finger, app, network<br/>not known"] --> W["Socket wait<br/>not known"] --> S(["read:<br/>the socket read ends"]) --> M["parse, credit, front lock,<br/>queue, tick, lane, take<br/>measured: press_to_light"] --> E(["end:<br/>take returned"]) --> A["after the handoff<br/>the stages of the kind<br/>computed or not known"] --> L(["the light<br/>has its value"])
```

## The rule

The way of a press is one chain of parts with no gap. The end of a part is the start of the next. Each part has exactly one of three forms.

| Form | Means | In the report |
|---|---|---|
| Measured | the engine read its clock at both ends | inside `press_to_light` |
| Computed | a span from a spec, the low end rounded down, the high end up | `{"Computed": {low_us, high_us, source}}` |
| Not known | nothing that the engine sees gives it a time | `"NotKnown"`, with the name of the part |

Never a 0 that was not measured. Never a number from an assumption with the word "computed".

## Each part, and the report that holds it

| # | Part | Starts | Ends | Today | With this floor | Ticket |
|---|---|---|---|---|---|---|
| 1 | `Client` | the finger | the message is whole in the socket of the engine | in no report | not known, in `Health.before_read` | #525 |
| 2 | `SocketWait` | | `socket.recv()` returns the message | in no report | not known, in `Health.before_read` | #525 |
| 3 | parse, credit, wait for the front lock | the new time `read` | the command is in the queue: `at` | in no report | measured | #525 |
| 4 | queue, tick wake, mix, hand to the lane, lane wake | `at` (`front.rs:1541, 1638, 2066`) | the output thread reads its clock (`lane.rs:921`) | measured | measured | |
| 5 | `take`: the sends | | `take` returned | in no report | measured | #535 |
| 6 | the stages of the kind | `take` returned | the light has its value | `after_handoff` | `after_handoff`, with true values | #534 |
| 7 | the reaction of the light | | | not counted: `docs/engine.md:138` says so | no change | |

## What exists

| Fact | Where |
|---|---|
| A press is read in the select loop, parsed in `take`, and takes the front lock in `changing`. No clock is read on this way | `engine-server/src/lib.rs:600-603, 698, 936-948, 1154` |
| Three places stamp a command with `self.clock.now()`, under the front lock: a patch publish, a grab, a plain push | `engine/src/front.rs:1541, 1638, 2066` |
| The tick uses this stamp for more than the delay: it settles the tempo clock in the order of the stamps, a launch waits for the first beat after it, a tap measures its gap from it | `engine/src/tick.rs:431-432`, `clock.rs:501-507, 577-578, 626-631`, `docs/design/tempo-feeds.md:38` |
| Other callers reach the three places with no socket read: a let-go, the publish of an opened device, a show that opens, the admission of an edit, tests | `engine-server/src/lib.rs:1188-1193, 961, 1081`, `show.rs:127` |
| The clock is one type, cloned to the sender and to each output thread. Tests step it. It is `pub(crate)`: the server cannot hold it | `engine/src/wake.rs:30-61` |
| The output thread reads `at`, then calls `take`, then hands back `(outcome, at)` | `engine/src/lane.rs:918-924`, and `886-890` for a held frame |
| The tick counts lateness as `at - due` for each frame that comes back, also for one that was replaced or found the lane full. It counts a press only on an `Accepted` frame of the current generation | `engine/src/tick.rs:879, 916, 927-936` |
| The lane matches each `Outcome`: `Failed` gives `SendFailed` to the cutover and starts the recovery of the device, `Accepted` gives `AdapterAvailable` | `engine/src/lane.rs:936-946` |
| Press to light is `frame.at - sent`, counted into 501 bins of 100 µs. The last bin holds each value from 50 ms up | `tick.rs:305-327`, `engine-core/src/lib.rs:1011-1026` |
| A statistic that falls in the last bin is reported as `worst`, the worst value since the output was set. `bound` also feeds `percentile` and the snapshot numbers | `engine-core/src/lib.rs:1032, 1057-1065`, `engine/src/snapshot.rs:192, 207, 274` |
| The verdict: lateness p99 under 1 ms, press p95 under one period + 5 ms (a strict `<`). Fewer than 20 lateness samples: no verdict. Two bad windows make `Late` | `engine-core/src/health.rs:141-153, 202-241, 304-342`, `output.rs:334` |
| `SetAcceptableDelay` keeps one number for each output in the project. No code judges with it | `engine-core/src/project.rs:31, 423-430`, `front.rs:334` |
| `Outcome` is `Accepted`, `Dropped`, `Failed`. `Status::after_status` has no wildcard arm | `engine-core/src/model/output.rs:83-92`, `output.rs:190-211` |
| A UDP output is `Proving` after a refusal and after a new socket. It sends, and reports each of 29 frames as `Failed`. `(Reopening, Sent)` is `Failed` too | `outputs/src/udp.rs:43-46, 135-170`, `docs/design/outputs.md:162-165` |
| A UDP frame is one or more packets. The loop stops at the first that fails | `outputs/src/udp.rs:388-401` |
| Art-Net with no node for a universe sends nothing and returns `Ok` | `outputs/src/artnet/discovery.rs:349-374`, `docs/design/outputs-artnet.md:131` |
| `OutputKind` has `Ddp` and `DmxUsbPro` only. Art-Net, sACN and IDN are opened by tests of `crates/outputs` only. #211 adds the kinds | `engine-core/src/model/kinds.rs:12-21` |
| `after_handoff`: at most 5 parts, each a `stage` name and a span. `crates/outputs` fills it for each kind | `engine-core/src/health.rs:78-139`, `outputs/src/lib.rs:140-168` |
| A device tells the server what it read about itself through `Reading`, by its kind, off the tick. It holds the DMX USB Pro type only | `outputs/src/lib.rs:53, 122-134`, `engine/src/readings.rs` |
| The DMX USB Pro: `take` returns `Accepted` when the message is in the queue to the port thread, before the write. The message always has 512 slots | `outputs/src/dmx_usb_pro.rs:236-247, 428-476` |
| The check `delay_agreement` subtracts the kernel stamp of a datagram from `SystemTime::now()`: two readings of the wall clock | `engine-server/examples/delay_agreement.rs:499-535` |
| Readers of the report outside the engine: `delay_agreement`, the scorecard, `scripts/hardware.mjs:105` (`AdapterFrame`). No screen reads it | |

## Decisions

| # | Question | Decision | Why | Ticket |
|---|---|---|---|---|
| D1 | Where the delay of a press starts | `Sent` gets a second time, `read`: the moment that `socket.recv()` returned the text of the press. Press to light counts from `read`. `at` stays as it is, read under the front lock: the tempo clock needs stamps in the order of the queue. The server reads the engine's clock and gives the time down as an argument (`take`, `send`, `begin_as`, each `Sent` of the command). The engine gives the server one small handle to read its clock with no front lock (the stepped clock in tests). Never a second clock | the parse and the lock wait are then inside the measured number, and no tap or launch changes | #525, one plan with #510 part 1 |
| D2 | What is before `read` | `Health` gets `before_read`: a list of the same form as `after_handoff`, with `Client` and `SocketWait`, both not known. One list for the one door that exists, the API socket | the engine names what it leaves out. A later door (MIDI) names its own parts | #525 |
| D3 | A command with no socket read | `read` is `at`: an edit at its publish, the publish of an opened device, a let-go, a show that opens, the callers in tests. #525 adds a line to `docs/engine.md`: the time to prepare an edit is not in `press_to_light` | an edit prepares for seconds off the front. It is not a press of the hand | #525 |
| D4 | Where press to light ends | when `take` returned. The output thread reads the clock a second time. Each place that carries the time of a frame carries both: `lane.rs:338, 343, 890` (a held frame), `954`, `783-791` (`Hand::Replaced`, made on the tick), `897` (a frame that was passed over), `tick.rs:933`. A frame that the device never had has one time for both | a UDP frame of 1,024 universes is 1,024 sends. The number then holds the last packet. Lateness keeps `at` | #535 |
| D5 | A frame that went out while the output is not `Running` | a fourth word, `Outcome::Unproven`: each byte went out, and the output proves its device (`Proving`) or waits for a new socket (`Reopening`). It counts a press. It changes no status. It gives no `SendFailed` and no `AdapterAvailable`. It has its own count, `unproven`, in the window | the press is then in the frame that sent it. Nothing failed, and nothing is proven | #529 |
| D6 | A packet that has no receiver | a fifth word, `Outcome::NoReceiver`: no packet of the frame went out, because no receiver is known. It counts no press, and it starts no recovery: the socket is good. A frame with some packets out keeps the word of those packets. The loop does not stop at a packet with no receiver. The output names each universe with no receiver (below) | `Accepted` says that light went out. `Failed` starts the recovery of a device that is not broken (`lane.rs:936-946`) | #539 |
| D7 | What `Health` judges with | only the number of `SetAcceptableDelay`. A press is within when its measured time is at most that number: `<=`, today the compare is `<`. No number: the state `NotJudged`. Fewer than 20 presses in a window: no verdict (today the lateness count decides this). Lateness is reported and not judged. `LATENESS_TARGET`, `press_target` and `LateReason` go: `Late`, `Recovering` and `RunningLate` carry no reason | decision D153: one number for each output, none set means that nothing is judged. One metric is left, so a reason has one case | #531 part 2 |
| D8 | A statistic in the last bin | it is `{"MoreThanUs": 50000}`, and the window has `over_top`, the count of its presses in the last bin. Each other value is `{"UpToUs": n}`. `bound` and `percentile` return the two forms, and each reader shows them: both windows of `Health` (lateness: its last bin starts at 25 ms) and the snapshot numbers | the worst value since the output was set is not the p95 of this window. One function makes each bound (lead, mail 30) | #540 |
| D9 | The wall clock in `delay_agreement` | confirmed. The check reads the age of a datagram on a monotonic clock where the system gives a monotonic kernel stamp (macOS has `SO_TIMESTAMP_MONOTONIC`: from memory, the plan confirms it). Where the system gives none, the check keeps the wall stamp: when the wall clock and `Instant` disagree across a sample, it leaves the sample out and prints the count | a step of the wall clock changes the age of a datagram | #540 |
| D10 | The stages of the DMX USB Pro | `SerialLink` is not known. A slot is 43.137 µs to 44.898 µs. `DmxWire` covers each slot that a light or a hand uses | below | #534 |
| D11 | `HostToAdapter` | it starts when `take` returned. It holds the wake of the port thread, the write call and the USB transfer. It stays not known | the chain has no gap | #534 (a doc line) |
| D12 | One type for both lists | `before_read` uses the part and span types of `after_handoff` (`engine-core/src/health.rs`). A new name for both (`DelayPart`, `DelaySpan`) is the builder's choice: the JSON does not change | one form for a part, one reader | #525 |

### D5 and D6: the words for a frame

| Word | Bytes | Counts a press | Status | Cutover and recovery | Count in the window |
|---|---|---|---|---|---|
| `Accepted` | each packet that has a receiver went out, and at least one has. The output is `Running`. Also a frame of sACN that needs no packet, because no byte changed since the last packet (#536, `536-design.md`, D7): the receiver has these bytes | yes | to `Running` (`Connecting` from `NotFound`) | `AdapterAvailable` | `frames_handed` less the others |
| `Unproven` (new) | as `Accepted`, but the output is `Proving` or `Reopening` | yes | no change | nothing | `unproven` (new) |
| `NoReceiver` (new) | none: no receiver is known | no | as `Failed` moves it, so a lost node shows as `Reconnecting` | nothing | `no_receiver` (new) |
| `Dropped` | none: the device was busy | no | no change | as today | `dropped` |
| `Failed` | not all. A UDP frame can be out in part: the loop stops at the first packet that fails | no | `Reconnecting`, or `NotFound` stays | `SendFailed`, recovery | `failed` |

The cells "Status" and "Cutover and recovery" of the two new words are the recommended ones. The plans of #529 and #539 read the cutover and recovery machines first and write each row. A press in a `Failed` frame waits for the next frame that counts: that is true today, and #529 adds it to the row of `press_to_light` in `docs/engine.md`.

### D6: the universes with no receiver

| Point | Decision |
|---|---|
| Form | a list `no_receiver` in the row of the output. Each entry: `universes: {first, count}` as `project.outputs` writes a run, and `reason`, a name that the adapter gives (`NoNodeListsIt`). At most 4 entries, then `more`: the count of universes that the list does not show |
| Door | `Reading`, off the tick. The tick knows no universe |
| What lands with #539 | the adapter part: the new event of the UDP machine, the word, the list in the reading, and the tests of `crates/outputs`. The row in `Health` needs the Art-Net kind (#211): the plan says so (lead, mail 30) |

### D7: three ways to judge, one chosen

| Option | `Late` means | For | Against |
|---|---|---|---|
| **A (chosen)**: the measured part against the number | the engine measured more than the owner accepts | an alarm that is a fact. `press_met` does this compare today | a row can be `Healthy` while the wire adds more. `after_handoff` shows it |
| B: measured + the low ends of the computed parts | the same, a little earlier | | it adds spec numbers to a measurement for 0.2 ms on a DMX USB Pro |
| C: measured + the high ends of the computed parts | the light can be later than the number | it warns early | a DMX USB Pro adds up to 48 ms (25 ms adapter frame, 23 ms wire): an output with a number under about 70 ms is `Late` always |

The statistic stays: p95, 20 samples, two bad windows of 4 s. No ticket asks for a change. The choice goes on the decisions page for the owner (lead, mail 30).

## State rows to write before code

| Ticket | Table | Rows |
|---|---|---|
| #529 | the UDP machine of `docs/design/outputs.md:162-165` | the cells `(Proving{c}, Sent)` and `(Reopening, Sent)`: `Unproven`. `Proving` at 30: `Running, Accepted`. Each other cell as today |
| #529 | `Status::after_status`, and the match of `lane.rs:936-946` | one new cell for each status, and one row in the cutover and in the recovery. No wildcard arm |
| #531 part 2 | the health state (`health.rs:304-342`) | the new state `NotJudged` against each event. Each state against "the number is set", "the number is cleared", "the number changes". A window that holds a change of the number gives no verdict |
| #531 part 2 | within or over | the number n: a press of n is within, a press of n + 1 ns is over |
| #539 | the UDP machine | a new event column: no packet had a receiver. And the result of a frame of k packets: k with a receiver; some with none; none; one send fails after a packet with no receiver |
| #539 | `Status::after_status`, `lane.rs:936-946` | the cells of `NoReceiver`, as for #529 |
| #540 | `bound` | a statistic below the last bin; in the last bin; the count `over_top` at 0, 1 and more |
| #525 | `read` of each kind of command | a press: the socket read. Each caller of D3: `at` |

## Expected answers, from outside the code

| Claim | From |
|---|---|
| A press that waits for the front lock has the wait in its number | a hand table on the stepped clock: the test steps the clock between the read and the push |
| A tap and a launch do not change | the rows of `docs/design/tempo-feeds.md`, as today |
| After a refusal, a press in frame k of the next 29 has the time of frame k | the UDP table of `docs/design/outputs.md`, and a hand table on the stepped clock |
| Press to light holds the time of `take` | a table test with a device that steps the clock inside `take`: the number grows by the step, lateness does not. And the scenario test of the issue with a DDP output |
| The owner's number | the `SetAcceptableDelay` command of the test |
| A value above 50 ms | by hand: bins of 100 µs, the last starts at 50,000 µs |
| No packet for a universe with no node | the test receiver, and Art-Net 4: a node lists its Port-Addresses in ArtPollReply |
| The numbers of the DMX USB Pro | the table below. The builder reads both documents and cites the clause and the page |

### #534: values worked by hand

From memory of the documents, and no file of the repository cites them: confirm each in the document. E1.11: 250 kbit/s, permitted 245 to 255. A slot is 11 bits: 11 / 255,000 s = 43.137 µs, 11 / 245,000 s = 44.898 µs. ENTTEC API: a break or mark step is 10.67 µs, break 9 to 127 steps (default 9), mark 1 to 127 (default 1), rate 0 to 40 (default 40). Slot n ends (n + 1) slots after the mark. The checker did the arithmetic again.

| Case, at the defaults (break + mark = 106.70 µs) | Today (44 µs) | Expected |
|---|---|---|
| low end, lowest slot 1 | 194 | 192 (106.70 + 2 x 43.137 = 192.97) |
| low end, lowest slot 50 | 2,350 | 2,306 (106.70 + 51 x 43.137 = 2,306.70) |
| high end, highest slot 102 | 4,639 | 4,732 (106.70 + 103 x 44.898 = 4,731.19) |
| high end, highest slot 512 | 22,679 | 23,140 (106.70 + 513 x 44.898 = 23,139.35): 461 more, as the issue says |
| `AdapterFrame` high end, rate 0 | 22,679 | 23,140 |
| `AdapterFrame` high end, rate 40, break and mark 127 | 25,283 | 25,743 (2,710.18 + 23,032.65) |
| `SerialLink` | 11,396 to 11,396, `Baud` | not known |

| Row 1 of #534 | Choice |
|---|---|
| **(ii) (chosen: lead, mail 46)**: the lowest and highest slot of the patched lights and of each channel that a hand holds | the span stays narrow for the lights, and is true for a raw hold. It needs the held channels where the row is made (`engine-server/src/lib.rs:279-288`, hot file) |
| (i): slot 1 to slot 512, always | the box of the issue as it is written: the frame always sends 512 slots. Simple and always true, but it removes the patched span of #318 |

## Each ticket

| Ticket | Area | Decisions | Files that it shares | After |
|---|---|---|---|---|
| #531 part 2 | A | D7 | `engine-core/src/health.rs`, `output.rs`, `tick.rs:198`, the schedule of an output in the front, `wire/src/health.rs`, `engine-server/src/health.rs`, `ui/src/engine-api.ts` | #531 part 1 |
| #540 | A | D8, D9 | `engine-core/src/lib.rs` (hot), `health.rs`, `engine/src/snapshot.rs`, `wire/src/health.rs`, `engine-server/src/main.rs`, the examples `delay_agreement.rs`, `lateness.rs`, `send_to_frame.rs`, `scripts/scorecard.mjs` | #531 |
| #529 | A | D5 | `engine-core/src/model/output.rs`, `output.rs`, `outputs/src/udp.rs`, `lane.rs:936-946`, `tick.rs:927`, `wire/src/health.rs`, `examples/send_to_frame.rs:201-204`, `docs/design/outputs.md` | #540 |
| #535 | A | D4 | `lane.rs`, `tick.rs` | #529, and #546 part 2 (`lane.rs`) |
| #534 | B | D10, D11 | `outputs/src/dmx_usb_pro.rs` (with its plant in `proof/plants/`), the tests with the hand numbers of #318, and with choice (ii) `engine-server/src/lib.rs` (hot) | #530, #550 |
| #525 with #510 part 1 | B | D1, D2, D3, D12 | `engine-server/src/lib.rs` (hot), `engine-server/src/health.rs`, `front.rs`, `engine/src/wake.rs` and `lib.rs` (the clock handle), `engine-core/src/health.rs`, `wire/src/health.rs` | #530, #529, #535 |
| #539 | F | D6 | `outputs/src/udp.rs`, `artnet/discovery.rs`, `engine-core/src/model/output.rs`, `output.rs`, `lane.rs:936-946`, `docs/design/outputs.md`, `outputs-artnet.md` | #529 (`udp.rs`, `Outcome`) |

| Shared by many | Rule |
|---|---|
| `wire/src/health.rs`, `ui/src/engine-api.ts`, `engine-server/src/health.rs` | each ticket merges `main` at its start and generates the file again after each merge |
| `the_largest_health_reply_fits_in_28_kib` | each ticket that adds a field measures the reply again and says the number in its plan |
| `docs/engine.md:137-138` (one long row) | the first of these tickets that lands cuts the row into one line for each kind. The others merge `main` and add their lines |
| The trace of #510 | its lines use the five words of D5 and D6 |

## Risks

| Risk | What to do |
|---|---|
| `press_to_light` grows: it holds the parse, the lock wait and the sends | the hand tables of the tests on the stepped clock stay equal unless the test steps the clock in these parts. The pull request says the old and the new value of the scorecard. `send_to_frame` counts from `at` and does not change |
| A second clock read on the output thread for each frame | no lock, no allocation. The plan of #535 gives the lateness of the scorecard before and after |
| `Sent` grows by one time | the plan of #525 gives the size before and after, and `no_alloc.rs` stays green |
| The number of `SetAcceptableDelay` must reach the tick | it comes with the schedule of the output, in the moment that the front publishes (`front.rs:334` sees the change). The sample holds the number, so a window with two numbers gives no verdict |
| A UDP device that is `Proving` gives no `SendFailed` any more | today 29 `Failed` frames reach the recovery. The plan of #529 says what the recovery did with them and what changes |
| #539 changes the test `artnet_discovery.rs:161-164` (a node that is gone: `Accepted` today) | the new expected word is `NoReceiver`: the plan names the row |
| Mutants of the new arms | each row of the tables above has a test |

## Open for the lead

| # | Point | State |
|---|---|---|
| O1 | #539 asks for a scenario test, and Art-Net is no output kind | closed: the adapter part and its tests land with #539 (lead, mail 30) |
| O2 | D7: `Late` means that the measured part is over the owner's number | option A holds. It goes on the decisions page (lead, mail 30) |
| O3 | D8 gives the lateness window and the snapshot numbers the same form | closed: yes (lead, mail 30) |
| O4 | #534, row 1: the box says "the highest slot that the frame sends", and the frame always sends 512 | closed: (ii). The lead changed the box of #534 (mail 46) |
| O5 | #540: the box says "the check uses a monotonic clock". A system can have no monotonic kernel stamp for a datagram | closed: D9 as written. The lead changed the box of #540 (mail 46) |
| O6 | #539 needs a fifth word, `NoReceiver`, because `Failed` starts a recovery | told |

## Not checked

- The clause numbers of E1.11 and the page numbers of the ENTTEC API document: the builder of #534 reads them.
- The body of the recovery machine: what `SendFailed` does for a UDP device.
- `LINK_TIME` (`dmx_usb_pro.rs:43-47`) uses the same assumed baud to limit the message rate. No ticket of this floor changes it: #551 has the link timer.
- If macOS and Linux give a monotonic kernel stamp for a datagram (D9).
