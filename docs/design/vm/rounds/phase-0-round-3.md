# Phase 0, round 3: the answers (#519)

Round 3 was the last round of phase 0. It had one breaker: GPT 6.2 Astra, on commit `82a68bec`. It said BROKEN, with 32 breaks: 5 blockers, 25 major, 2 minor. This page has one answer for each break. The corrected pages are [contract.md](../contract.md) and [sources.md](../sources.md).

| | Breaks |
|---|---|
| All | 32 |
| Corrected: the page changed, nothing is open | 26 |
| Corrected with the proposed form of K7: closed when Q9 has the answer A | 5 (B02, B03, B05, B07, and the K7 part of B04) |
| Corrected in part, one part goes to the owner as Q10 | 1 (B01) |
| Refuted | 0 |

Report: `crew/reports/519-p0-r3-astra.md`. I counted 32 rows against the verdict.

## Rule K7 changed, the goal did not

The goal stays: each tap gives light, on the wire, and a bundle stays whole.

| | Round 2 | Round 3 |
|---|---|---|
| The release | waits and applies later | applies in its frame. No command waits |
| What keeps the light | the missing release | the source is in the written state `Lingering`: released for each command, and it still offers to the one Mixer |
| When it ends | each output had its frames | each attached output has its obligation `Met` or `Excused` |
| The stay time starts | at the handoff, t4 | at the return of the device write, w(o), which the port thread measures |
| A lost output | not said | `Excused` at once when its frame fails, and after 11 periods with no accepted frame. The tap is counted as not delivered there |
| The same replay, the same bytes | no: t4 was not an input | yes: the outcomes with w(o), stay(o) and the attachments are inputs of the wake |

## Questions for the owner

| # | Question | Options | Recommended |
|---|---|---|---|
| Q9 | The form of K7 | A: the source lingers in the one Mixer until each attached output has its stay time or is excused. All outputs show the linger. B: each output keeps only its own bytes of the tapped source for its own stay time. C: as round 2 (broken by B03 and B07) | **A**. The page has A |
| Q10 | The margin U for the DMX USB Pro: how much longer than one period of the widget a tap stays after the write | A: 25,000 µs, a tap stays 50 ms, safe while two messages differ by less than 25 ms on the way to the widget. B: 0. C: 50,000 µs | **A**. No spec and no instrument gives the real number. Phase 3 checks it at the real lights |

## The answers

| Break | Verdict | Answer | Where |
|---|---|---|---|
| B01 | Corrected in part, Q10 | True: the acceptance by the queue of the host proves nothing about the widget. The stay time now starts at the return of the device write, so the wait in the queue is no longer in it. What stays: the time from the write to the widget has no spec and no instrument (Q4). K7 says so, and it holds on the wire when two messages differ by less than the margin U. The size of U is Q10 | K7, Q10 |
| B02 | Corrected, Q9 | One obligation for each attached output. A failed frame, a removed or switched output, or 11 periods with no accepted frame excuse it, and the engine counts a tap that the output did not get. A dropped frame leaves it owed. A lost output holds a good one for 11 periods at most | K7, M1 |
| B03 | Corrected, Q9 | The whole bundle applies in frame N. The release is in the state at once. The shortest time of the light is the state `Lingering` of the source, in the one Mixer | K7, R1, M1 |
| B04 | Corrected | True: ENTTEC permits 1 to 40 frames a second, so a period is not shorter than 25,000 µs, and W(b, m) is not a period. At rate 0 the high end is not known from a spec, and the budget says so. K7 uses the larger of W(b, m) and 25,000 µs, plus U | row `AdapterFrame`, K7, `sources.md` |
| B05 | Corrected, Q9 | The attached outputs, stay(o), each outcome, w(o), t4 and the wake that took the outcome are inputs of a wake: for the interpreter (Phase 1, condition 1) and for the shadow (Phase 4, condition 1). A wake uses only the outcomes that it took at its cutoff | K7, Phase 1, Phase 4 |
| B06 | Corrected | An output entry has the start and the return of `take`. For a UDP output the wire is a branch from the start of `take`. No report adds a wire time to t4. The budget stays an upper sum | the paragraph after the path table |
| B07 | Corrected, Q9 | No release waits, so no saved "off" can apply after a newer "on". M1 has the test: Blackout on, off, on from one connection before one cutoff ends dark | K7, M1 |
| B08 | Corrected | New term `Wait`: the time to the tag of a bundle, or to the beat or bar of a start. The report shows it apart, and E(o) counts from the frame time at which the item can apply | the path formula |
| B09 | Corrected | The effective time of a live item is the clock value that its adapter read before the queue, and not less than that of the item before it in its queue. Equal times: beats, then the command queues by the number of their input, then the place in the queue. In the scenario the live command (9) applies before the bundle (10) | N5 |
| B10 | Corrected | The tag changes to engine time with the pair of clock values of the receipt, not with a later read of the wall clock. A stream has no such pair, and the report names that window | N8, OSC row, `sources.md` |
| B11 | Corrected | A wake takes 256 commands, 8 beats, 2 readings and the due bundles. The queues are apart. M2 has that wake | K4, M2 |
| B12 | Corrected | The work of `take` is a count of bytes read or copied, universes visited, destinations looked up and `send` calls tried. Sent packets are a different number | T(o), K2 |
| B13 | Corrected | "A program never makes a wake late" was false. A program makes the wake of another output late by at most Q = C − S, and by nothing when the time of the unit budget is at most S. In the scenario: 1,600 − 1,000 = 600 µs is the bound, 85 µs is inside it | K2 |
| B14 | Corrected | H(o) now has the `take` of the old adapter that runs, one more for the frame that waits, the finish time, and the 1,000 µs interval of the opener | H(o) |
| B15 | Corrected | The 500 ms count from the first time that the write before took no byte. From the queue there is no bound: the port thread measures it | row "Wait in the queue" |
| B16 | Corrected | A part is `Computed`, `Measured` or `NotKnown`. The DMX USB Pro has six parts. Today: five parts and two kinds, so "not built" | report table |
| B17 | Corrected | The work before the queue has a count: bytes, elements of a bundle, and the mapped methods that one pattern matches. M2 has a pattern that matches each method | N1, path formula, M2 |
| B18 | Corrected | OSC over a stream is in the page: a packet with its size in front (OSC 1.0) and SLIP (OSC 1.1). t1 is the read of the last byte, as for OS2L | OSC row |
| B19 | Corrected | True: Art-Net 4 says "either the Swin or Swout array". The destinations are the nodes that list the universe in one of them, each node once. M3 has that node | Art-Net row, M3 |
| B20 | Corrected | Two kinds of destination: found nodes, and the address that the user set, one `send` for each universe. The trace names the kind. Nothing proves that the set address listens | Art-Net row |
| B21 | Corrected | True: E1.31-2025, 9.4. The packets are counted for each enabled transport: 256 for both. M3 runs each transport and both | sACN row, M3 |
| B22 | Corrected | M3 compares the decoded discovery list with the set of all active universes, also those sent to one address | M3 |
| B23 | Corrected | 3 packets with `Stream_Terminated` for each universe that a new route removes, in n(o) and in M3 | sACN row, M3 |
| B24 | Corrected | A synchronized route adds one synchronization packet to n(o) and to M3 | sACN row, M3 |
| B25 | Corrected | One source CID has one stream and one sequence counter for each wire universe. Two outputs that name one universe are refused when the second is set | sACN row |
| B26 | Corrected | A message that makes no command has a trace entry with `Unmapped` or `Refused`, the wake that saw it, and no frame | P4 |
| B27 | Corrected | `NotCalled` has a reason: no spare box, passed by a newer frame, a held frame replaced, no device | P4 |
| B28 | Corrected | Each `send` that a UDP adapter tried has an entry: wire universe or offset, destination, result, frame, run of the route. M3 compares the capture with these entries | P4, M3 |
| B29 | Corrected | M5 also compares press to the return of `take`. Both engines get the same stamp at that edge in the test build | M5 |
| B30 | Corrected | The shadow compares each part of the API state that does not depend on the machine: Master, who holds Blackout, each play with its state, grabs, raw holds, the rules of the Mixer, the Clock | Phase 4, condition 2 |
| B31 | Corrected | Two rows. The limit of 44 is of Art-Net. E1.31 limits the source by the length of the packet | "Times behind a UDP output" |
| B32 | Corrected | t1 is the read of the whole text message. The limits of today are the defaults of the library: 16 MiB for a frame, 64 MiB for a message | API row, N1 |

## Findings in the engine of today

No fix in this track. Each is one line to the lead.

| # | Finding | Where | From |
|---|---|---|---|
| 13 | Art-Net reads `SwOut` only. A node that lists a universe in `SwIn` only gets no ArtDmx | `outputs/src/artnet/poll.rs:143-150`: read by me | B19 |
| 14 | sACN sends on IPv4 only. E1.31-2025, 9.4 asks a source for both, set by the user | `outputs/src/sacn.rs:86-94` | B21 |
| 15 | The sACN discovery list has no universe that is sent to one address | `outputs/src/sacn/discovery.rs:90-105` | B22 |
| 16 | A universe that a new route removes gets no termination packet. The receiver waits 2.5 s | `outputs/src/sacn.rs:270-285` | B23 |
| 17 | Two sACN outputs on one universe have one CID and two sequence counters. A receiver drops packets of the second | `outputs/src/sacn.rs:249-255`: read by me; `discovery.rs:98-105` | B25 |
| 18 | The API accepts a text message of 64 MiB: no limit is set | `engine-server/src/lib.rs:498-499` | B32 |
| 19 | The link timer of the DMX USB Pro starts at the first write that takes no byte, so a frame can wait longer than 500 ms in the queue and the link stays "up" | `outputs/src/dmx_usb_pro.rs:867-889, 977-1016` | B15 |

## Not checked

| What | Why |
|---|---|
| Nothing of the product was built or run | the round changed doc pages |
| The read checker of the writing skill | not run on the changed pages: my context is near its limit |
| `lane.rs:781-935`, `front.rs:934-959`, `health.rs:89-139`, `udp.rs:389-400`, `sacn.rs:86-94, 270-285, 394-399`, `sacn/discovery.rs:90-105`, `artnet.rs:64-75`, `dmx_usb_pro.rs:867-1016`, `engine-server/src/lib.rs:498-603` | the breaker cites them. I read `lane.rs:472-498`, `artnet/poll.rs:140-152` and `sacn.rs:249-255` only |
| E1.31-2025 4.3, 8.5, 11 and the count of 3 termination packets; RFC 6455; the XNU lines; OSC 1.1 section 4 | from the breaker. `sources.md` marks each |
| Whether one socket of macOS can give both clock values of a receipt | N8 says what happens if not |
