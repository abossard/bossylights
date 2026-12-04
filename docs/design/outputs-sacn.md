# sACN (ANSI E1.31): the wire

Status: bytes and device built (`crates/outputs/src/sacn.rs`, #290), discovery built (`crates/outputs/src/sacn/discovery.rs`, #292); not in the app until the wiring ticket (#211). This page is our summary, in our words. The standard sits behind a sign-in, so every row below is checked against ETC's Apache-2.0 reference library and the Wireshark decoder, not against the standard's text. Rows nothing confirmed are marked ❔.

```mermaid
flowchart LR
  F[("Frame")] --> R["Route<br/>spans joined"] --> C["Cut into universes<br/>512 slots each"] --> D["Data packet per universe<br/>multicast 239.255.hi.lo<br/>UDP 5568"] --> N["Node<br/>DMX512 out"]
  C -. "every 10 s" .-> U["Discovery packet<br/>universe 64214"]
```

## Source

| | |
|---|---|
| Official | ANSI E1.31-2025, approved 2026-01-05 (adds IPv6 to its summary), from [ESTA's published documents](https://tsp.esta.org/tsp/documents/published_docs.php). E1.31-2018 is superseded |
| Licence | free download after an email sign-in, under [ESTA's EULA](https://tsp.esta.org/tsp/documents/docs/EULA.pdf): one copy on one computer, no passing on. **Never commit the PDF or its text.** No patent flag on ESTA's list |
| Checked against | [ETC sACN library](https://github.com/ETCLabs/sACN/tree/92cfafccc9a9a22efa404a068da8940657939f64) (Apache-2.0, implements 2018), [EtcPal](https://github.com/ETCLabs/EtcPal/tree/da14d39a1d1a2d47a481288dd2f9826aaab0cf88) (its ACN root layer), [ETC's docs](https://etclabs.github.io/sACNDocs/head/index.html), [Wireshark's decoder](https://gitlab.com/wireshark/wireshark/-/blob/master/epan/dissectors/packet-acn.c) (GPL: read for field order only) |
| Not checked | what the 2025 edition changes on the wire |

## Addressing

| | Value |
|---|---|
| Port | UDP 5568 |
| Universes | 1 to 63,999. 0 and 64,000 and up are refused by ETC (❔ the word "reserved") |
| Multicast, IPv4 | `239.255.{universe high byte}.{universe low byte}` |
| Multicast, IPv6 | `ff18::8300:{universe in hex}` |
| Unicast | allowed by ETC beside or instead of multicast (❔ the standard's wording) |
| Discovery universe | 64,214, so `239.255.250.214` |

## A data packet: 126 bytes, then the slots (638 for 512)

All numbers big endian. "Flags and length" is `0x7` in the top 4 bits, then the length from that field to the end of the packet.

| Byte | Field | Value |
|---|---|---|
| 0 to 1 | preamble size | `0x0010` |
| 2 to 3 | postamble size | `0x0000` |
| 4 to 15 | packet id | `ASC-E1.17` and three `0x00` |
| 16 to 17 | root flags and length | `0x726E` for 512 slots |
| 18 to 21 | root vector | `0x00000004`: data |
| 22 to 37 | CID | the sender's 16-byte UUID |
| 38 to 39 | framing flags and length | `0x7258` for 512 slots |
| 40 to 43 | framing vector | `0x00000002`: data packet |
| 44 to 107 | source name | UTF-8, ends with a zero, 64 bytes |
| 108 | priority | 0 to 200, default 100 |
| 109 to 110 | sync address | 0: not synchronised |
| 111 | sequence | per universe, +1 per packet, wraps |
| 112 | options | `0x80` preview, `0x40` stream terminated, `0x20` force sync |
| 113 to 114 | universe | 1 to 63,999 |
| 115 to 116 | DMP flags and length | `0x720B` for 512 slots |
| 117 | DMP vector | `0x02`: set property |
| 118 | address and data type | `0xA1` |
| 119 to 120 | first address | `0x0000` |
| 121 to 122 | address increment | `0x0001` |
| 123 to 124 | value count | slots + 1 (the start code) |
| 125 | start code | `0x00` |
| 126 on | slots | 0 to 512 |

## Rules

| Rule | Value | Confirmed by |
|---|---|---|
| Sequence, receiver | drops a packet whose number is 0 to 19 behind the last (a repeat too) | ETC receiver |
| Data loss | no packet for 2.5 s: the source is gone | ETC (names the standard's constant) |
| Unchanged data | keep sending. ETC: 4 packets after a change, then one every 800 ms (❔ the standard's numbers) | ETC source |
| Stop | 3 packets with "stream terminated", then silence. The receiver drops the source at once | ETC source and receiver |
| Rate | no limit found (❔). ETC sends every 23 ms | ETC |
| Priority | a higher priority wins. Equal priority: ETC merges highest level wins (❔ whether the standard says so) | ETC docs |
| Preview bit | for visualisers, not for live output | ETC quotes the standard |
| Discovery | every 10 s, to universe 64,214: pages of up to 512 universes, sorted (❔ whether every source must) | ETC source |
| CID | a 16-byte UUID that identifies the source component. It should stay the same for the life of that component | E1.31-2025, 5.6 |

Sync packet (49 bytes, root vector `0x00000008`, vector `0x00000001`, sequence, sync address) is in the ETC sources above. ETC leaves sync sending unfinished.

## A discovery packet: 120 bytes, then 2 per universe (1,144 for 512)

Read from ETC's `pdu.c` and `source_state.c` (pinned commit above). Bytes 0 to 15 and the CID as in a data packet.

| Byte | Field | Value |
|---|---|---|
| 16 to 17 | root flags and length | `0x7000` + 104 + 2n: `0x706A` for 1 universe, `0x7468` for 512 |
| 18 to 21 | root vector | `0x00000008`: extended |
| 38 to 39 | framing flags and length | `0x7000` + 82 + 2n: `0x7054`, `0x7452` |
| 40 to 43 | framing vector | `0x00000002`: universe discovery |
| 44 to 107 | source name | as a data packet |
| 108 to 111 | reserved | `0x00000000` |
| 112 to 113 | discovery flags and length | `0x7000` + 8 + 2n: `0x700A`, `0x7408` |
| 114 to 117 | discovery vector | `0x00000001`: universe list |
| 118 | page | 0 first |
| 119 | last page | (N - 1) / 512, N the universes of all pages |
| 120 on | universes | 2 bytes each, ascending, at most 512 per page |

| Discovery rule | Value | ETC |
|---|---|---|
| Where | universe 64,214 (`239.255.250.214`), port 5568, multicast only | `sacn_send_multicast(kSacnDiscoveryUniverse)` |
| Every | 10 s, all pages back to back | `kSacnUniverseDiscoveryInterval` |
| Listed | universes with data that are not unicast-only; a terminating one until it ends | `IS_PART_OF_UNIVERSE_DISCOVERY` |
| None listed | nothing sent | `send_universe_discovery` loop |
| Sequence | none | |

## The discovery sender

One `Discovery` per engine (`sacn/discovery.rs`). Each multicast output it opened stores what it sends in its own place of a table of 16 atomics, every frame: its first universe and how many: up to the last universe that still sends a packet, data or terminated (a stopped output with no rounds left stores none). A dropped output clears its place. The output thread only stores. The discovery thread reads the table and gives each place its own sender. Each sender lists only its output's universes, in ascending order, with the CID and name from that output's data packets.

| state \ tick | before `until` | due, list empty | due, list has universes |
|---|---|---|---|
| Due | (always due) | Due, nothing sent | Waiting{now + 10 s}, pages sent |
| Waiting{until} | Waiting{until} | Due, nothing sent | Waiting{now + 10 s}, pages sent |

The thread sleeps until the next send or, while a place is empty and Due, looks again in 100 ms. An unused place can keep that 100 ms wake for the life of the engine.

Known limit: when a reroute opens a new device, the old device can clear the place until the new device sends its next frame. If the list is due in that gap, the sender skips the list and sends it after that next frame. If it is not due, the schedule does not change. The gap does not affect another output's list.

## What we will send

| | Ours | Spec |
|---|---|---|
| Data packet | one per universe of the route, every frame | ✅ |
| Cut | the joined route in 512-slot universes; the last may be shorter | ✅ any count 0 to 512 |
| Universe | the output's first universe, then +1; 1 to 63,999 | ✅ others refused |
| Where | multicast by default; unicast to a typed address as the other choice | ✅ |
| Sequence | one counter per universe | ✅ |
| Rate | 44, or lower. Every frame is sent, so unchanged data repeats at the rate | ✅ far inside 2.5 s |
| Priority | 100 | ✅ default |
| Source name | `Bossylights` and the output's number | ✅ |
| CID | one stable UUID per output number. XOR the engine CID's last byte with the output number (1 to 16). The UUID variant and version stay the same. How the engine gets and keeps its CID is part of #211 | ✅ one CID per source (E1.31-2025, 5.6) |
| Sequence start | 0, then +1, 255 wraps to 0 | ✅ as the `sacn` crate |
| Stop | 3 rounds of terminated packets, start code only, per universe of the last frame, back to back; a universe that already closes sends only its rounds left (E1.31-2025, 6.2.6). Best effort: a busy socket drops the rest of a round | ✅ as the `sacn` crate |
| Reroute | the device moves with its output, its counters carry on. A universe that a shorter route leaves gets 3 rounds of terminated packets, one with each of the next 3 frames, then nothing (E1.31-2025, 6.2.6; without them a receiver holds the last look 2.5 s, 6.7.1). A longer route sends it data again (#546) | ✅ |
| End | the engine calls `terminate` when the output is removed, when the engine stops, and when a reroute to another kind replaces the device, before the new device sends. Not on a reroute that keeps the device: its frames close the universes it leaves (row Reroute). Not on a reroute that opens a device of the same kind after a late probe: then the universes that a shorter route leaves get no rounds, and a receiver holds the last look 2.5 s (6.7.1). Not after a failed tick or a signal that ends the process. Not for a device that the engine reopens: sACN reconnects itself, so the engine does not reopen it; a device that does not reconnect itself gets no terminate when its output is removed while its reopened device waits (#546) | ✅ |
| Multicast interface | the one of the default route, TTL 1 (one network). A lighting network without a gateway has no route, so multicast cannot leave there. Choosing the interface: the wiring ticket | ❔ needed on most desks |
| Discovery | one list per multicast output, with its CID, name `Bossylights <output>`, and universes. First when that output sends, then every 10 s. Unicast outputs are not listed until #548 | One list per source, as in ETC and E1.31-2025, section 8 |
| Sync, preview | not sent | optional |

## The universe machine

One function in `sacn.rs`, every pair walked by a table test. One rule: a universe that leaves the stream gets 3 rounds of terminated packets, one with each frame. `terminate` is called off the output thread when the output is removed, when the engine stops, or when a reroute to another kind replaces the device (row End): every universe leaves, and it sends the closing frames itself. After it, the output sends no data for good.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Silent
  Silent --> Sent: in frame
  Sent --> Closing2: not in frame (round 1)
  Sent --> Closing3: terminate
  Closing3 --> Closing2: not in frame (round 1)
  Closing2 --> Closing1: not in frame (round 2)
  Closing1 --> Silent: not in frame (round 3)
  Closing3 --> Sent: in frame
  Closing2 --> Sent: in frame
  Closing1 --> Sent: in frame
```

| place \ event | in frame | not in frame | terminate |
|---|---|---|---|
| Silent | Sent, data | Silent, nothing | Silent |
| Sent | Sent, data | Closing 2, terminated | Closing 3 |
| Closing n (3, 2) | Sent, data | Closing n-1, terminated | the same |
| Closing 1 | Sent, data | Silent, terminated | the same |

"In frame" cannot occur after `terminate`. A frame sends its data packets first, then its terminated packets, each by universe. A frame after the last round sends nothing (the engine is told Accepted: nothing failed; unreachable, the output is gone).

## Checked by hand

`multicast_sends_each_universe_to_its_own_group` probes first. Linux CI sends and loops multicast back, so there it must pass. A Mac often lets the test binary through only now and then, a CI Mac sends no multicast at all: there the test says so and checks nothing. Then: receiver joined to `239.255.0.1` on another machine (or Wireshark), one output of 2 universes from universe 1: only universe 1 arrives.
