# Sources of the delay contract (#519, Phase 0)

Each number of [contract.md](contract.md), with its source. Read on 2 Dec 2026. "Primary" is the text of the standard or of the maker. "Secondary" is a source that repeats it. Arithmetic of ours is marked.

```mermaid
flowchart LR
  P["Primary<br/>the standard, the maker"] --> N["A number<br/>of the contract"]
  S["Secondary<br/>marked, to replace"] -.-> N
  C["The code<br/>file and line"] --> N
  M["A measurement<br/>device, method, date"] --> N
```

## Numbers without a primary source

| Number | Used in | Source now | What replaces it |
|---|---|---|---|
| DMX slot of 44 µs, 250 kbit/s, 513 slots | `DmxWire` | secondary: Wikipedia "DMX512", Open Lighting wiki "DMX" | E1.11 from ESTA: the owner gives a local path (Q3) |
| sACN: 638 bytes, 2.5 s data loss, sequence window of 20, 3 packets at the end | not in a budget | secondary: the ETC sACN library, commit `92cfafcc` | E1.31 from ESTA: the owner gives a local path (Q3) |
| USB speed of the APC mini mk2 | Before(MIDI) | not known | `system_profiler SPUSBDataType` on the device |
| Whether VirtualDJ sets `TCP_NODELAY`, and when it sends a beat | Before(OS2L) | not known | a capture of a real session |
| 30 µs for each WS2812B pixel | floor behind WLED | our arithmetic: 24 bits of 1.25 µs | |
| C = 2,000 µs at the size limit | K3 | the value that the tick tells the scheduler. Not measured at that size | a histogram in Phase 3 |

## The engine of today

Each fact has its file and line in [contract.md](contract.md). Measured values:

| Number | Value | Source |
|---|---|---|
| Worst interval at default priority, 44 a second, 2 minutes | 90.95 ms | `docs/spikes/dmx-timing.md:42` |
| Worst interval with the time-constraint policy | 22.77 ms, 0 of 5,279 off by more than 2 ms | `dmx-timing.md:46` |
| Worst interval under background policy | 1,043 to 1,364 ms | `dmx-timing.md:60` |
| The spike machine: the reference machine of K3 | MacBook Pro, Apple M1 Max, macOS 27.2 | `dmx-timing.md:3` |
| What the spike did not measure | the time on the DMX wire: it needs an analyser | `dmx-timing.md:16, 83` |

## Outputs

### DMX512-A and the DMX USB Pro

| Number | Value | Source | Kind |
|---|---|---|---|
| Message: `7E`, label, length, data, `E7`; data length 0 to 600 | | ENTTEC DMX USB Pro API v1.44, p.1, <https://cdn.enttec.com/pdf/assets/70304/70304_DMX_USB_PRO_API.pdf> | primary |
| Break | 9 to 127 units of 10.67 µs | API p.3: "DMX output break time in 10.67 microsecond units. Valid range is 9 to 127." | primary |
| Mark after break | 1 to 127 units of 10.67 µs | API p.3 | primary |
| Output rate | 1 to 40 a second, 0 = the fastest possible | API p.3: "Valid range is 1 to 40, or 0 for fastest rate possible" | primary |
| Label 6: the widget sends it again on its own timer | 25 to 513 bytes | API p.4: "periodically send a DMX packet ... at the configured DMX output rate" | primary |
| A newer message replaces the older one; the timer runs free | | ENTTEC support FAQ, as `docs/design/outputs-dmx-usb-pro.md:53-54` cites it | primary |
| The chip | FT245BM | API p.1 | primary |
| FTDI latency timer | 16 ms by default, 1 to 255 ms, for data from the device to the host only | FTDI AN232B-04, section 3.1 and 3.2, read on a mirror | primary, mirror |
| Bit time, slot | 4 µs, 44 µs (11 bits) | Wikipedia "DMX512"; Open Lighting wiki "DMX" | **secondary** |
| Break, minimum | 92 µs sent, 88 µs received | Wikipedia "DMX512", timing table | **secondary** |
| Mark after break, minimum | 12 µs sent, 8 µs received | the same | **secondary** |
| Slots in a packet | at most 513, with the start code | the same | **secondary** |
| Break to break | 1,204 µs to 1 s | the same; Open Lighting wiki | **secondary** |
| `SerialLink` | 11,396 µs = 518 bytes of 11 bits at 500,000 baud | `crates/outputs/src/dmx_usb_pro.rs:43-51`; the baud from `dmx-timing.md:91` | code, measured |
| `LINK_TIME` | 14,245 µs = `SerialLink` plus a quarter | `dmx_usb_pro.rs:48` | code |
| `DmxWire`, high | 22,679 µs = 9 × 10.67 + 1 × 10.67 + 513 × 44, rounded up | our arithmetic; the same as `outputs/src/lib.rs:300-308` | arithmetic |
| `AdapterFrame`, high | 25,000 µs = 1 s / 40 | our arithmetic | arithmetic |

Editions at ESTA on 2 Dec 2026: ANSI E1.11-2024 and ANSI E1.31-2025. The download asks for a sign-in with personal data, so nobody read the text for this page.

### DDP and WLED

| Number | Value | Source | Kind |
|---|---|---|---|
| Header | 10 bytes, 14 with a time code | <http://www.3waylabs.com/ddp/>: "All packets sent and received have a 10 or 14 byte header" | primary |
| Most data in a packet | 1,440 bytes | the same: "#define DDP_MAX_DATALEN (480*3)" | primary |
| Port | UDP 4048 | the same | primary |
| Push | "Sending the Push flag tells a device to display its data buffer immediately." | the same | primary |
| WLED: a push shows the frame | | WLED source `wled00/e131.cpp`, `handleDDPPacket`, at `0e1f77a8` | primary, behaviour only |
| WLED: a new frame only when more than 15 ms passed | | WLED source `wled00/udp.cpp`, `handleNotifications` | primary, behaviour only |
| WLED: back to its own effects | after 2,500 ms with no packet | WLED source `wled00/wled.h:430` | primary |
| WS2812B bit | 1.25 µs ± 600 ns; reset over 50 µs, over 280 µs for the V5 part | WorldSemi data sheet p.3, on the mirrors of Adafruit and Digi-Key | primary, mirror |

### Art-Net 4

Source: Art-Net 4 Protocol Release V1.4, revision 1.4dp, 23 Oct 2025, <https://art-net.org.uk/downloads/art-net.pdf>. Page numbers as printed.

| Number | Value | Page |
|---|---|---|
| Port | UDP `0x1936` | p.9 |
| Data length of ArtDmx | even, 2 to 512 | p.64 |
| Sequence | `0x01` to `0xff`, `0x00` disables | p.62 |
| Rate | "For a gateway outputting DMX512, this will always be the maximum rate of 44Hz." | p.33, p.64 |
| A node with no new data | "each DMX O/P port re-transmits the same frame continuously" | p.62 |
| Unchanged data | again after about 4 s; 800 to 1,000 ms recommended | p.62 |
| ArtDmx is unicast | "There are no conditions in which broadcast is allowed." | p.63 |
| ArtPoll | each 2.5 to 3 s; a node is gone after 3 s | p.16 |
| ArtSync | back to no sync after 4 s without one | p.67 |

### sACN

Nobody read the text of E1.31. Source for each row: the ETC sACN library, <https://github.com/ETCLabs/sACN>, commit `92cfafcc`. Kind: **secondary**.

| Number | Value | Where |
|---|---|---|
| Port | 5568 | `src/sacn/private/common.h` |
| Data packet | 638 bytes | `common.h`, `kSacnDataPacketMtu` |
| Data loss | 2,500 ms | `common.h` |
| Unchanged data | 4 packets, then one each 800 ms | `source_state.c:44`, `include/sacn/source.h` |
| Sequence | a packet 1 to 20 behind is dropped | `receiver_state.c`, `check_sequence` |
| End of a stream | 3 packets with the terminated flag | `source_state.c:404` |
| Priority | 0 to 200, default 100 | `source.h:144` |

## Inputs

### MIDI and USB

| Number | Value | Source | Kind |
|---|---|---|---|
| MIDI 1.0 on a cable | 31.25 kbaud ± 1 %, 10 bits for each byte: 320 µs | MIDI Association CA-033, p.2: "a total of 10 bits for a period of 320 microseconds per serial byte" | primary |
| Note On, Note Off, Control Change | 3 bytes | <https://midi.org/summary-of-midi-1-0-messages> | primary |
| Timing Clock `F8` | 24 for each quarter note | the same | primary |
| USB-MIDI event packet | 32 bits: cable number, code index number, 3 MIDI bytes | USB Device Class Definition for MIDI Devices 1.0 (1999), section 4, read on a mirror | primary, mirror |
| USB-MIDI 1.0 endpoints | "MIDI endpoints, which all use bulk transfers to exchange MIDI data with the Host" | the same, section 3.2.1 | primary, mirror |
| USB frame | 1 ms at full speed, 125 µs at high speed | USB 2.0, section 5.3.3 | primary |
| USB bulk transfer | "Guaranteed delivery of data but no guarantee of bandwidth or latency" | USB 2.0, section 5.8 | primary |
| Bulk packet at full speed | at most 64 bytes: 16 event packets | USB 2.0, section 5.8.3; 16 is our arithmetic | primary |
| CoreMIDI stamp | "If receiving MIDI data, this property represents the time at which the events occurred." | <https://developer.apple.com/documentation/coremidi/midipacket/timestamp> | primary |
| Unit of the stamp, who writes it | `mach_absolute_time()`; "the driver or virtual source is responsible for putting proper timestamps in the packets" | <https://developer.apple.com/documentation/coremidi/miditimestamp>, `midireceived(_:_:)` | primary |
| A number for the delay of the MIDI server | none: Apple documents none | | |
| UMP | 32, 64, 96 or 128 bits | M2-104-UM v1.1.1, section 2.1.4 | primary |
| Tick of a JR Timestamp | 1/31,250 s = 32 µs, 16 bits | M2-104-UM v1.1.1, section 7.2.2 | primary |
| MIDI 2.0 velocity, Control Change | 16 bits, 32 bits | M2-104-UM v1.1.1, section 7.4.6 | primary |
| USB-MIDI 2.0 endpoints | bulk or interrupt | USB Device Class Definition for MIDI Devices 2.0 (2020), section 3.3.2, read on a mirror | primary, mirror |

### APC mini mk2

| Fact | Value | Source | Kind |
|---|---|---|---|
| Needs no driver | "The APC mini mk2 is class compliant and does not require any drivers." | Akai support, article 69000826280 | primary |
| Pads | notes `0x00` to `0x3F`, `0x00` at the bottom left | Akai, "APC mini mk2 Communications Protocol v1.0", p.2; the same in the real capture | primary, capture |
| Track buttons, scene buttons, Shift | notes `0x64` to `0x6B`, `0x70` to `0x77`, `0x7A` | protocol p.2, p.15, p.16; the same in the capture | primary, capture |
| Faders 1 to 9 | Control Change `0x30` to `0x38`, absolute | protocol p.16; the same in the capture | primary, capture |
| Pad LED | the channel of a Note On sets brightness, pulse or blink; the velocity is a colour of a fixed palette | protocol p.3, p.4; the owner saw it (`research/386-apc-midi/ref/apc/owner-led-notes.md`) | primary, owner |
| The real capture | 847 messages, no time stamps | `research/386-apc-midi/ref/apc/controls-live.log` | capture |
| Rate limits or times | none in the protocol | | |

### OSC

| Fact | Value | Source |
|---|---|---|
| One packet is one datagram | | OSC 1.0, "OSC Packets", <https://opensoundcontrol.stanford.edu/spec-1_0.html> |
| Time tag | NTP format, 64 bits, "a precision of about 200 picoseconds" | OSC 1.0, "Temporal Semantics" |
| A message with no bundle | "should invoke the correponding OSC Methods immediately" | the same |
| A tag in the past | "should invoke the methods immediately (unless the user has configured the OSC Server to discard messages that arrive too late)" | the same |
| A tag in the future | "must store the OSC Bundle until the specified time and then invoke" | the same |
| Messages of one bundle | "invoked in immediate succession as if no other processing took place", in packet order | the same |
| Order between packets, a reply | nothing in the spec | the same |
| OSC 1.1: time tags | "we have decided to embrace all of them by simply not specifying time tag semantics at all in OSC 1.1" | Freed and Schmeder, NIME 2009, section 3.6, <https://opensoundcontrol.stanford.edu/files/2009-NIME-OSC-1.1.pdf> |
| OSC 1.1: why | "the sender of OSC messages cannot know how far ahead in time to schedule OSC messages" | the same |
| OSC 1.1: streams | SLIP (RFC 1055) with a double END | the same, section 4 |

### OS2L and TCP

| Fact | Value | Source |
|---|---|---|
| Transport, who listens | TCP; the DMX software listens and registers `_os2l._tcp` | <https://www.os2l.org/>, "Network communication" |
| Messages | `btn` (name, page, state), `cmd` (id, param), `beat` (change, pos, bpm, strength), `feedback` | os2l.org, "Messages format" |
| When a beat is sent | "send synchronisation messages on each beat position (even if there is no audible beat)" | the same |
| A time stamp in a message | none | the same |
| Frame format | none in the spec. The reference code parses the objects of one read and does not join an object that two reads split | <https://www.os2l.org/OS2L.cpp> |
| Nagle in the reference code | not switched off | the same |
| `os2lBeatOffset` of VirtualDJ | "Apply a correction (in milliseconds) to the time beats are send to os2l, to correct sync issues" | <https://virtualdj.com/manuals/virtualdj/appendix/optionslist.html> |
| Nagle is in the sender | "the sending TCP buffers all user data (regardless of the PSH bit), until the outstanding data has been acknowledged" | RFC 1122, 4.2.3.4 |
| Delayed ACK | "the delay MUST be less than 0.5 seconds" | RFC 1122, 4.2.3.2 |
| Delayed ACK on macOS | "the delayed ack timer will fire some where between 100 and 200 ms" | xnu, `bsd/netinet/tcp_timer.c` |
| A measured delay or jitter of OS2L | none found | |

## Measurements by others

| What | Value | Source |
|---|---|---|
| USB-MIDI in, audio out, on a Mac, end to end | 5.1 ms mean at best (Max/MSP, block of 32); 9.0 ms mean with Pure Data (block of 64) | McPherson, Jack, Moro, NIME 2016, section 4.1, <https://www.nime.org/proceedings/2016/nime2016_paper0005.pdf> |
| Jitter of the same | 1.5 ms at best, over 1 ms in each case | the same |
| Method | about 1,000 trials, a jig that is exact to ± 1 µs | the same, section 3 |

The audio buffer is in each of these numbers. They are no budget: they show the size of the machine share on a Mac.

## Earlier work, ideas only

No code of these goes into the product, whatever its licence (`AGENTS.md`: Apache-2.0 only).

| Work | Idea for Phase 1 and 2 | Source |
|---|---|---|
| Lustre | a program is equations over streams; it reacts in zero logical time; each loop has a `pre`; a clock for each expression; one step function with bounded memory and time | Halbwachs, Caspi, Raymond, Pilaud, Proc. IEEE 79(9), 1991 |
| Synchronous languages, SCADE | "block diagrams contain no zero-delay loops"; a code generator that certification authorities accept | Benveniste and others, Proc. IEEE 91(1), 2003 |
| Synchronous data flow | a schedule and buffer sizes at compile time; a deadlock is found at compile time | Lee and Messerschmitt, IEEE Trans. Computers C-36(1), 1987 |
| Faust | five ways to compose blocks; recursion has a delay of one sample; "The DSP memory footprint is perfectly known at compile time" | <https://faustdoc.grame.fr/manual/syntax/>, `/manual/faq/` |
| scsynth | a tree of nodes gives the order; memory for the real-time thread comes from a pool that is made at boot; a new node can replace a node | <https://doc.sccode.org/Reference/Server-Architecture.html>, Server Command Reference |
| Pure Data | "Messages are never passed to objects during a DSP tick; the ticks are atomic"; logical time; a change of the graph sorts it again | Pd manual, chapter 2.6 |
| TouchDesigner | a pull system: a node cooks only when another node asks for its data | <https://docs.derivative.ca/Cook> |
| ChucK | new code enters "without stopping, restarting, or interrupting" the machine | Wang and Cook, ICMC 2003 |
| Real-time audio rule | no allocation and no free on the audio thread; commands through queues without locks | Bencina, "Real-time audio programming 101", 2011 |
| Eos, grandMA, Titan | latest wins by default, highest for intensity as a choice, priority levels above both | ETC "Control Philosophy" white paper; MA help "DMX priorities"; Avolites manual "Cue playback" |
| Worst-case execution time | "recursion is not allowed or explicitly bounded as are the iteration counts of loops" | Wilhelm and others, ACM TECS 7(3), 2008 |
| eBPF verifier | a program is checked before it is loaded: no unbounded loop, at most 1,000,000 instructions | <https://docs.kernel.org/bpf/verifier.html> |

## Tools

| Tool | Use | Licence |
|---|---|---|
| `loom` | each order of the threads of a small test, under the C11 memory model. It does not try every execution | MIT |
| Kani | bounded proof of no panic and no overflow | Apache-2.0 or MIT, from the repository data |
| TLA+ and TLC | a model of the swap and the queues | MIT |
| HdrHistogram | a histogram that does not allocate when it records | CC0; the Rust crate: Apache-2.0 or MIT, from the repository data |
| Perfetto | the trace viewer. It opens its own protobuf format and Chrome JSON | Apache-2.0 |
