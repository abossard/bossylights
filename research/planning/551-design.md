# Floor for #551: the 500 ms of a DMX USB Pro count from the time when the frame was accepted

Planner, twenty-fourth session, 3 Dec. Version 2: an Opus check read version 1 against the code and ran two experiments. Its verdict: floor ok after 7 findings, all in (the last section). **The lead decided option 1 (mail 266): the 500 ms count from the time when the frame was accepted. The defect of fact 5 closes inside #551, with no issue of its own.** Lines are on `main` at `5b643893`, file `crates/outputs/src/dmx_usb_pro.rs` unless named. Area B, after #534 (the same file). Not the real-time core, but `take` runs on the output thread.

```mermaid
flowchart LR
  T["take accepts a frame<br/>at the time A"] --> D["its due time<br/>D = A + 500 ms"]
  D --> W{"each write<br/>of the port thread"}
  W -->|"takes the last byte"| OK["whole: the link is up,<br/>at any time"]
  W -->|"leaves bytes, now is before D"| AG["again: at once after a part,<br/>in 1 ms after none"]
  W -->|"leaves bytes, now is D or later"| LOST["Lost, cause ETIMEDOUT"]
  AG --> W
```

## What is wrong today

| # | Fact | Where |
|---|---|---|
| 1 | The 500 ms start at the first write of a message that takes no byte, and each message starts them again | `next`, lines 977-1016: `(Writing, NoBytes)` gives `Stalled { since: now }`, `(Stalled, Whole)` gives `Writing` |
| 2 | The queue to the port thread has one place. A frame that `take` accepted waits there while the message before it is written | lines 255, 347, 438-449 |
| 3 | Thus an accepted frame can wait about 1,000 ms and the link stays up: 500 ms for the message before it, 500 ms for its own | facts 1 and 2. **Shown by the check:** a frame waited 540 ms or more, `shared.lost` stayed false and `lost_with` was empty |
| 4 | A link that takes each message in 499 ms is never lost. It sends 2 frames in a second. At 44 frames in a second, about 42 of each 44 are `Dropped` | fact 1 |
| 5 | A write can take the last byte 500 ms or more after the first no byte. It then gives `Lost`, because `Bytes` is judged before `Whole`. The message is kept as `unsent` and written again on the next port. **Shown by the check:** in 17 of 30 runs all 518 bytes came to the widget, the link was `Lost { ETIMEDOUT }` at 500.2 to 500.9 ms, and one step on a new port wrote the message again | `write_all`, lines 867-889; `write`, lines 742-759; the test row `(stalled, Seen::Bytes, over, lost(ETIMEDOUT))`, line 1238 |

The case of the finding (B15 of #519 phase 0, round 3; row 19 of #543): a frame is accepted at 0.1 ms. The message before it gets no byte at 2 ms and is whole at 501 ms. The stall was 499 ms, so the link stays up, and the frame waited 500.9 ms before its first write.

## The rule

A frame that is not whole 500 ms after it was accepted loses the link at the next write that leaves bytes.

| Word | Meaning |
|---|---|
| origin of a frame | the time when `take` accepted it. A frame can be older than its port: then the origin is the time when the widget of that port answered label 3 (a frame cannot go out before) |
| origin of a label 3 request | the start of its write |
| due time D | origin + 500 ms (`STALLED_FOR`) |
| whole | a write took the last byte of the message |

| What the rule gives | |
|---|---|
| The link is judged only at the result of a write | time alone changes nothing |
| A loss is seen at the first write result at or after D that leaves bytes | after a write that took none, the port thread tries again in 1 ms (`QUEUE_FULL`, line 881). When the machine lets the port thread run, that is D + 1 ms at most |
| No fixed limit on the real clock | `thread::sleep` can wake late, and a write that takes the last byte makes the message whole also after D (scenes S4 and S8). The delay report keeps "not known" for this time (decision D11 of `delay-report-design.md`) |

## Options for the origin

| | 1: the frame was accepted (decided, lead, mail 266) | 2: the write of the message starts | 3: as today, only the docs change |
|---|---|---|---|
| A frame that is not whole loses the link at the first write result at or after | 500 ms after it was accepted | 500 ms after the start of its write: up to about 1,000 ms after it was accepted | as 2 |
| The case of the finding | lost at 500 ms | up | up |
| A link that takes each message in 499 ms, at 44 frames in a second | lost at about 523 ms, found again 500 ms later, lost again: the output reports "timed out" | up at 2 frames in a second | as 2 |
| The driver takes nothing for 300 ms, then the link is good | up | up | up |
| The driver takes nothing for 490 ms, then the link is good | lost, if the driver does not take the rest of the first frame and all of the second in the last 10 ms | up | up |
| The machine holds the port thread past D, then the first write leaves bytes | lost at once | 500 ms of tries from that write | as 2 |
| Code | a time in the queue item, one clock read in `take`, `Stalled` goes | `Stalled { since }` starts at the first write | none |
| The title of #551 | closed | open for a frame in the queue | open |

Option 1 gives the owner a true sentence: "when a frame is half a second old and still not out, the window says that the adapter timed out". The owner order is full functionality: options 2 and 3 keep the defect and change its description. The cost of option 1 is in the rows 5 and 6: a frame in the queue has less time than a frame in the write.

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | The 500 ms count from the origin of the frame (option 1) | the rule |
| D2 | A write that takes the last byte makes the message whole at any time. A write that leaves bytes at D or later gives `Lost { ETIMEDOUT }`, for a part and for none | a message that went out is not written again (fact 5). At D or later a part and none are the same: the frame is late and bytes are left |
| D3 | A write error gives `Lost { e }` at any time, before and after D | as today: the real cause is kept |
| D4 | A frame can be older than its port: the `unsent` message, and a frame that stayed in the queue during a loss. It counts from the answer of the widget of the new port | else it is lost at its first write that leaves bytes. The check found no false loss with this origin: a route finish, `finish_turn`, a stop that drains, a label 3 request between two frames, a stepped engine |
| D5 | `Stalled` goes: the link has no state for a full queue. `next`, `write_all`, `write` (line 749) and `cause` (line 972) match it today. If the plan keeps it, the plan writes its row for each event | the due time belongs to the message, not to the link |
| D6 | One function gives `now` to `take` and to the port thread. `DmxUsbPro::open` gives the real clock, a test gives its own | done-when 3 of the issue, and the scene tests go through `take`. The engine does the same with its `Clock` (`crates/engine/src/wake.rs:31-89`), which the output thread reads in each step (`crates/engine/src/lane.rs:888-921`). No block, no lock, no allocation: `crates/outputs/tests/no_alloc.rs:192` measures `take` of this device. No lint forbids a clock read |
| D7 | No change: the drain (500 ms from its start, `drain_step`), `FINISH_WITHIN` (each message still ends at most `STALLED_FOR + QUEUE_FULL` after the start of its write, because the origin is not later than that start), the replay of `unsent`, the queue of one place, `gate`, the `Device` trait | not asked. The check confirmed `FINISH_WITHIN` and the drain |

## State table: one write of a message

The link is `Writing`. `left` is the count of bytes not written before the write. O is the origin, D = O + 500 ms.

| # | Event | now | Link after | Then | Today |
|---|---|---|---|---|---|
| L1 | a write takes all `left` bytes | O | Writing | whole | same |
| L2 | a write takes all `left` bytes | D - 1 ns | Writing | whole | same |
| L3 | a write takes all `left` bytes | D | Writing | whole | `Lost` if the first no byte was 500 ms before (fact 5) |
| L4 | a write takes all `left` bytes | D + 10 s | Writing | whole | as L3 |
| L5 | a write takes a part | D - 1 ns | Writing | writes the rest at once | same |
| L6 | a write takes a part | D | Lost { ETIMEDOUT } | closes the port | `Lost` only 500 ms after the first no byte |
| L7 | a write takes none (0 bytes, `EAGAIN`, `EINTR`) | O | Writing | again in 1 ms | `Stalled { now }`: the state goes (D5) |
| L8 | a write takes none | D - 1 ns | Writing | again in 1 ms | up too |
| L9 | a write takes none | D | Lost { ETIMEDOUT } | closes the port | as L6 |
| L10 | a write fails with error e | O, and D | Lost { e } | closes the port | same |
| L11 | time passes D and no write has a result (the port thread sleeps, or the machine holds it) | D + 200 ms | Writing | nothing: the next write result decides (L3, L6, L9) | same |
| L12 | link `NotFound`, `CannotOpen`, `Lost`: any write result | any | the same link | n/a: no port to write | same |
| L13 | link `NotAPro`: any write result | any | NotAPro | n/a | same |

The rows of `Found`, `Missing`, `Refused` and `Silent` in `docs/design/outputs.md` do not change. The row of `Stalled` and its three arrows go from the doc.

## Origin table

| # | Message | Accepted at | The widget of its port answered at | D |
|---|---|---|---|---|
| O1 | a frame | 2,000 ms | 1,203 ms | 2,500 ms |
| O2 | a frame | 1,203 ms | 1,203 ms | 1,703 ms |
| O3 | the `unsent` frame, or a frame that stayed in the queue during a loss | 0 ms | 1,203 ms | 1,703 ms |
| O4 | a label 3 request whose write starts at 1,200 ms | n/a | n/a | 1,700 ms |

## Scenes: the times by hand

One message has 518 bytes: 4 of the header, the start code, 512 slots, the end byte (ENTTEC DMX USB Pro API, label 6). A try comes 1 ms after a write that took none. Times in ms on the clock that the test gives.

| # | Script | Expected | Today |
|---|---|---|---|
| S1, the finding | F1 accepted at 0. The driver takes none from 2 to 500, and the rest at 501. F2 accepted at 0.1 | the try at 500 leaves bytes: Lost at 500. F1 is `unsent` | up: F1 whole at 501, F2 starts at 501 (shown by the check) |
| S2 | F1 accepted at 0, none from 2, whole at 400. F2 accepted at 0.1, its first write at 400 takes none, and no later write takes a byte | F2 is lost at the first try at or after 500.1: at 501 | lost at 900 |
| S3, a hiccup | F1 accepted at 0, none from 2, whole at 499. F2 accepted at 0.1, its first write at 499 takes all | up. No loss | same |
| S4, the machine holds the port thread | F1 accepted at 0. The first write is at 700 and takes all | up, whole at 700 | same |
| S5 | as S4, but the write at 700 takes none | Lost at 700 | `Stalled` at 700, lost at 1,200 |
| S6, a trickle | F1 accepted at 0. Each write takes 1 byte, then none for 10 ms | Lost at the first try at or after 500 that leaves bytes | same time |
| S7 | F1 accepted at 0 and `unsent` after a loss. The widget of the new port answers at 1,203. F1 is written again, each write takes none | Lost at 1,703 | same time |
| S8 | F1 accepted at 0, none from 2, the port thread does not run from 499 to 600, the write at 600 takes the rest | up, whole at 600. F1 goes out one time | Lost at 600, F1 is written again on the next port (shown by the check) |

## Tests

| Test | Rows | How |
|---|---|---|
| the table test of the calculation (the test `every_link_and_what_the_port_thread_saw` changes) | L1 to L13 | `now` and D are inputs. Expected values from this floor and from the changed table of `docs/design/outputs.md` |
| a table test of the due time | O1 to O4 | a calculation |
| a scene test in the crate, on the test thread | S1 to S6, S8 | the test owns the clock (D6): each read of `now` gives the next time of the script. The frame goes in through `take`, the test calls the step of the port thread, and reads the link, `unsent` and the bytes on the widget side. No second thread, no assert on the real clock |
| the same test, from a later start | S7 | the scene starts after the find. The test gives the port thread the `unsent` frame and the time of the answer. The find waits on the real clock (lines 641-650) and `try_ask` clears the input (line 690): they are not part of the scene |
| the end-to-end test that is there | a port that takes no byte is lost, then found again | `crates/outputs/tests/dmx_usb_pro.rs:116`: it stays green with no change of its asserts |

`on_a_pseudo_terminal` (line 1538) drops the producer of the queue today (line 1542). The scene test needs it, or a port that the test scripts in place of the pseudo terminal.

Red on `main` before the fix, by the code: L3 and L4 when the first no byte was 500 ms or more before; L6 and L9 when it was less than 500 ms before; S1, S2, S5, S8. L7 changes its name (`Stalled { now }` today). Green on `main`, they guard: L1, L2, L5, L8, L10 to L13, S3, S4, S6, S7. The origin table has no code today.

| Plant | Killed by |
|---|---|
| the origin is the start of the write | S2, S5 |
| the origin is the first write that takes none | S1, S2 |
| `take` puts no time, or the time of another clock, into the queue item | S1, S2, S5: they go through `take` |
| D or later becomes later than D | L6, L9 |
| a whole message at D or later is lost | L3, L4, S8 |
| a part at D or later goes on | L6 |
| the due time does not read the answer of the widget | O3, S7 |

## Expected answers from outside the code

| Answer | Source |
|---|---|
| 500 ms, 1 ms between tries | `docs/design/outputs.md`, "Link" (the diagram and the table) |
| a write takes all bytes, a part, or none | POSIX.1-2017, `write`, a file with `O_NONBLOCK`: it writes what it can and returns the count, or fails with `EAGAIN` when it can write nothing |
| 518 bytes for one message | ENTTEC DMX USB Pro API, label 6: start `7E`, label, 2 bytes of length, the data with the start code, end `E7` |
| the case S1 | finding B15, `.claude/decisions/crew/reports/519-p0-r3-astra.md`, line 17 |
| each time in the scene table | worked by hand in this floor from the rule; the check calculated each one again |

## Files

| File | Change |
|---|---|
| `crates/outputs/src/dmx_usb_pro.rs` | the queue item gets the accepted time (`take`, lines 438-449; the queue, 255, 347, 528). `step` (line 677) and `finish_turn` (line 618) take the item from the queue. `write_all` and `next` get the due time. The port thread keeps the time of the answer of its widget. One function gives `now` (D6). The texts that become wrong: lines 18, 73-78, 859-861, 892-900, 910 |
| `docs/design/outputs.md` | the Link diagram and table (lines 30-57): the rule, the origin, the rows L1 to L13. The sentence "Bytes never restart a stall's clock" becomes the rule of D2. What changes for the owner: rows 5 and 6 of the options table |
| `crates/outputs/tests/dmx_usb_pro.rs` | the texts at lines 206-209 and 295 name the old rule |
| `crates/engine-server/tests/scenarios/wire/dmx_usb_pro.rs` | the text at lines 211-212 names the old rule |
| `proof/plants/dmx-usb-pro.patch` | corrected if it does not apply any more: `npm test` tells |
| `crates/outputs/tests/no_alloc.rs` | no change: it must stay green with the clock read in `take` |

No new crate, no new file, no new edge for `scripts/layers.mjs`. The `Device` trait does not change. One slice, one pull request.

## Risks and what is not covered

| # | Risk | What the plan does |
|---|---|---|
| R1 | Not measured: how many bytes the driver of the real adapter takes in one write when its queue is empty. If it is less than 518, scene S4 becomes a loss after the machine held the port thread for 500 ms (row L6) | the plan asks for one number from the real adapter (`npm run hardware:adapter` or a hand run), or says that it is not known. A pseudo terminal is not the driver: on macOS it holds 1,024 bytes |
| R2 | A slow link now cycles between lost and found (the 499 ms row). The owner sees "timed out" and frames that fail, where today the light moves 2 times in a second | the doc says it. It is the true report |
| R3 | A hiccup that ends shortly before 500 ms is a loss now, and it was none before (row 5 of the options table). How long the driver needs for two messages is not known (#534) | the doc says it |
| R4 | The scene test needs a full pseudo terminal. Its size differs between macOS and Linux | a scripted port in place of the pseudo terminal makes the test independent of it: the plan chooses |
| R5 | `dmx_usb_pro.rs` is shared with #534, #515 and #513 | the order of the lane map: #534, then #551 |

Not covered, and not in #551:

- After a stall the next message on the wire is the oldest accepted frame, up to 500 ms old. The newest frame follows one link time later (14.245 ms). The queue of one place keeps the old frame.
- A listing of USB ports that hangs while the adapter is lost (`docs/design/outputs.md`, "The bound").
- Not checked: a pseudo terminal on Linux, the plant patch, the mutants.

## The check of version 1

Report: `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/62d3da7d-a3a0-4799-901b-3f8b2dc75642/scratchpad/551-floor-check.md`. Experiment: `exp/crates/outputs/src/dmx_usb_pro/exp_551.rs` in the same folder (macOS). The five facts, each line number and each scene time were right.

| # | Finding | Now |
|---|---|---|
| 1 | The rule said "whole 500 ms after it was accepted, or lost", and S4 and S8 are whole later with the link up. The limit of 501 ms was false | the rule names the write that loses the link; no fixed limit; D11 keeps "not known" |
| 2 | No test killed the plant "`take` puts no time" | D6: one clock for `take` and the port thread; S1, S2, S5 go through `take` |
| 3 | No row for "time passes"; `Stalled` was left open and had no rows; L7 was in no list | L11; D5 decides; the red and green list |
| 4 | The scene test on one thread cannot run the find of S7 | S7 starts after the find; the note on `on_a_pseudo_terminal` |
| 5 | The reason of D2 was wrong: a part is normal while a good link empties its queue. A hiccup shortly before 500 ms becomes a loss | the reason of D2; rows 5 and 6 of the options table; R3 |
| 6 | The files table left out `finish_turn`, `step` and the texts that become wrong | the files table |
| 7 | "Each other frame is Dropped" was not exact; `write` and `cause` match `Stalled` too; 523 ms holds only at 44 frames in a second | fact 4, D5, the options table |
