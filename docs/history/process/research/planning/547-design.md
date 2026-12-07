# Floor: #547, two sACN outputs on one universe

Planner, nineteenth session, 3 Dec. Read on `main` at `365ea508`. Nothing was built or run. Version 2: an Opus checker read this floor against the code, and its 6 findings are in. For `dev-tools`, after #546 and #569. Not real-time core: `crates/outputs` and tests. **Decided by the lead, 3 Dec (mail 66): option B.** It is no owner choice: the owner sees no control for it. The two rows of L1 are boxes of #211 now.

```mermaid
flowchart LR
  O1["output 1<br/>universe 1, sequence 7, 8, 9"] --> R["one receiver<br/>one CID: one source"]
  O2["output 2<br/>universe 1, sequence 0, 1, 2"] --> R
  R --> D["sequence goes back:<br/>packets dropped (6.7.2)"]
```

## What exists

| Fact | Where |
|---|---|
| A `Discovery` holds one CID. Each output that `Discovery::open` opens gets it | `crates/outputs/src/sacn/discovery.rs:61-63, 71, 98-105` |
| No code makes or keeps a CID for the engine. Only tests call `Discovery::start`, with a CID of their own | grep: each caller is in `crates/outputs/tests/` |
| Each device has its own sequence counters, one for each universe of its route | `outputs/src/sacn.rs:241, 254, 305-307` |
| Each device has its own socket, and each output sends on its own thread | `outputs/src/udp.rs:186-190, 311-315`, `sacn.rs:398-402`, `engine/src/lane.rs:1-8` |
| The counter is taken in `packet()`. The send is a separate system call | `udp.rs:390-394` |
| The source name of a data packet is `Bossylights <output>`. The name of the discovery packet is `Bossylights` | `sacn.rs:153-155`, `discovery.rs:233` |
| Discovery: one list for the CID, the universes of each multicast output. Each output has its own place in a table of 16 | `discovery.rs:99-103, 120-124, 232-246`, `docs/design/outputs-sacn.md:104, 130` |
| The doc row of the CID: "one UUID per engine, kept", with the state "see the plan". The row of Discovery: "one stream per engine", as ETC | `outputs-sacn.md:125, 130` |
| A device learns the length of its route with each frame. `open` knows only the first universe | `sacn.rs:97-106, 270-276, 338-340` |
| A reroute of the same kind to a longer route reuses the open device: no `open` call | `engine-core/src/project.rs:261-281`, `engine/src/front.rs:1045-1059`, `front/opening.rs:83, 266-269` |
| sACN is no output kind. The project knows no destination and no first universe of an sACN output, so it cannot refuse one. #211 adds the kind | `engine-core/src/model/kinds.rs:12-22` |
| The opener of `Engine::start_with` gets the kind only, not the output number | `engine/src/front/opening.rs:9` |
| The most outputs: 16 | `engine-core/src/model/output.rs:7` |

Checked against E1.31-2025 on 3 Dec, 14:10 UTC (the owner gave the PDF; decision D128: clause numbers and our own words, no text of the standard). 6.7.2: a receiver discards a packet whose sequence is 0 to 19 behind the last one. The clause names the packet type and the universe; that the count is for each source comes from 3.5 (`outputs-sacn.md:64` has this row, from the ETC receiver). 5.6: the CID names the source component. That it stays for the life of the component is a "should", and a part that is made at run time may get a new CID: this supports option B. 6.2.2: the source name is for a person, to identify the source.

## Options

| | A: one counter for each universe of the engine | **B (recommended): one CID for each output** | C: refuse the second output |
|---|---|---|---|
| Change | the outputs of one engine share a table of counters | `Discovery::open` gives each output its own CID, made from the CID of the `Discovery` and the output number. Discovery sends one list for each output | a check when an output opens |
| A receiver drops no packet | **no**. Thread 1 takes sequence 5 and is paused, thread 2 takes 6 and sends, then 5 arrives after 6 and is discarded. Only a lock makes "take and send" one step, and the output thread takes no lock | yes: two sources, each with a rising sequence | yes, if the check is complete |
| Sound today, with no sACN kind | no | yes: all of it is in `crates/outputs` | **no**. A route can grow after the open with no `open` call, and only the project knows each run. A check in the device at frame time is "allow and flag". Complete only with #211 |
| Shared state between output threads | yes (atomic counters) | none | none |
| Two nodes that both listen on universe 1 (the factory setting), each by unicast | works | works | works only if the check reads the destination |
| Two outputs, one universe, one receiver | the receiver gets the frames of both in turn | the receiver sees two sources and merges them by its own rule | cannot occur |

B is the only option that is sound in the adapter today. One row stays open with B: who wins between two outputs at one receiver is then decided by the receiver, not in the Mixer table (`AGENTS.md`). That is a row for #211: the project refuses two sACN outputs that send one universe to one destination, and a route change that would make it so.

## Rows of B

| Point | Row | Source |
|---|---|---|
| The CID of an output | a calculation from the CID of the `Discovery` and the output number. The same input gives the same CID. Two outputs never have one CID. No new dependency: the plan says how. A floor: the output number in one of the bytes 9 to 15, which hold no version bit (byte 6, high half) and no variant bit (byte 8, top 2 bits) | E1.31-2025 5.6, which cites RFC 4122. RFC 9562 replaces RFC 4122 and keeps the variant and version bits (4.1.1, 4.1.3) |
| Where the engine's CID comes from, and that it stays after a restart | not in #547: no code makes one today. #211 | |
| The source name | `Bossylights <output>` stays, in the data packets and in the list of that output | 6.2.2 |
| Sequence | one counter for each universe of the output, as today | 6.7.2 |
| Discovery | one list for each output that is listed, with the CID and the name of that output: its universes, sorted, in its own pages. The first when it sends, then each 10 s. The table of 16 places has the data already | E1.31 section 8 (the plan cites the clause) |
| Which outputs are listed | no change in #547: the multicast outputs. **#548 changes this next** (section 8: a source lists each universe that it sends, also to one address) | #548 |
| An output that is opened again (a reroute to a new device, a reopen) | the same CID. The sequence starts at 0, as today | #546 part 2 holds what a receiver sees then |
| `sacn::open` with a CID from the caller | no change | |

## Expected answers, from outside the code

| Claim | From |
|---|---|
| Two outputs on universe 1 to one receiver: no packet is discarded | a receiver model of 6.7.2 by hand in the test: for each (CID, universe), a packet is discarded when `sequence - last`, as a signed byte, is in -19 to 0. Today the test is red (seen red first) |
| The bytes 22 to 37 of each data packet | the hand value of the CID calculation for outputs 1 and 2 |
| The discovery packets: one list for each multicast output, each with its own CID and name | the byte table of `outputs-sacn.md`, and the `sacn` crate reader that `tests/common/sacn.rs` uses |

## Tests

| Test | Rows |
|---|---|
| Table test of the CID calculation | outputs 1, 2 and 16: each differs, version and variant bits as the input CID, the same value on a second call |
| `sacn_loopback.rs`: two devices of one `Discovery`, both first universe 1, one receiver | the 6.7.2 model discards 0 packets. With one CID (today): more than 0 |
| `sacn_discovery.rs`, tests of today that change | `the_first_list_names_the_universes_an_output_sends` (`:61-76`: it expects the CID of the `Discovery` and the name `Bossylights`). `ten_seconds_later_the_list_follows_the_outputs_in_pages` (`:93-146`: one joined list of 627 universes in 2 pages becomes one list for each output). The helper `one_list` (`:52-58`) reads pages back to back: it must group the pages by CID, because the lists of two sources can mix |
| `discovery.rs`, unit test `listed` (`:390-401`) | it joins the outputs today |
| New in `sacn_discovery.rs` | two multicast outputs: two lists. An output that stops leaves only its own list |
| Scenario (box 2 of the issue) | the opener of `start_with` owns one `Discovery` and maps the DDP address of the kind to an output number (two outputs, two addresses), because the opener gets no output number. Both outputs send universe 1 to one loopback receiver: the model discards 0 packets, and the bytes of each CID are those of its engine universe. `Open` does not change |

## Files and order

| File | Change |
|---|---|
| `crates/outputs/src/sacn/discovery.rs` | the CID of an output, one list for each output, the module docs (`:1-4, 59-60, 90`), the test `listed` |
| `crates/outputs/src/sacn.rs` | the module doc (`:5-6`), and `opened` only if it needs both CIDs. #546 part 1 and #536 change `Streams::frame` in this file: B does not |
| `crates/outputs/tests/sacn_loopback.rs`, `sacn_discovery.rs`, `tests/common/sacn.rs` | the rows above |
| `crates/engine-server/tests/scenarios/...` | the scenario. It uses `Discovery::open`; the scenario of #546 part 2 uses `sacn::open` with a CID of its own |
| `docs/design/outputs-sacn.md` | rows CID (`:125`), Discovery (`:104, 130`), the known limit at `:111` (it is then true for the list of one output), each with its clause |

Order in area F: #546 part 1, #569, #546 part 2 (the scenario with a real sACN device), then #547, #548 (the same file, it adds the unicast outputs to the lists), #536.

## Risks

| Risk | What to do |
|---|---|
| The doc row of Discovery, "one stream per engine", was written "as ETC" | the plan says why it changes: an output is the source here. The builder reads the pinned ETC source again (from the checker's memory, not checked: ETC has one CID for a source object and refuses a universe that is added two times, which is option C) |
| A receiver has a limit for the sources of one universe | one output for each universe is one source: no change. Two outputs on one universe are two sources, which is the case that #211 refuses |
| A discovery reader shows one source for each output, not one for the engine | it agrees with the output list of the app. The plan shows one capture |
| The discovery thread sends more packets | one list for each listed output each 10 s. One thread and one socket stay |
| #548 flips the row "a unicast output is not listed" | #547 writes no new test for it. `a_unicast_output_is_never_listed` stays as it is until #548 |

## Open for the lead (closed, mail 66)

| # | Point |
|---|---|
| L1 | #211 gets two rows: (1) two sACN outputs with one universe at one destination are refused, with a reason, and a route change that would make it so: who wins stays in the Mixer table; (2) where the engine's CID comes from and that it stays after a restart |
| L2 | The choice between A, B and C changes the doc row of Discovery. If this is an owner choice, it goes on the decisions page before the plan |

## Not checked

- The clause numbers of E1.31-2025 and the text of 6.2.2, 5.6 and section 8: from memory, and the repository has no copy.
- What the pinned ETC source does with two source objects in one program.
