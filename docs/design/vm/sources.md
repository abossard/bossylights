# Sources of the delay contract (#519, Phase 0)

Each number of [contract.md](contract.md), with its source. Read on 2 Dec 2026. Round 1 read E1.11-2024, E1.31-2025, the ENTTEC API, OSC 1.0, the OSC 1.1 paper, Art-Net 4, the Apple pages and the WLED source again, each in its own text. "Primary" is the text of the standard or of the maker. "Secondary" is a source that repeats it. Arithmetic of ours is marked.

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
| `SerialLink` of the DMX USB Pro: 11,396 µs | not in a budget: `NotKnown` | an assumption of the code: 11 bits for each byte at the baud that the host sets. ENTTEC calls that baud "a dummy value" (API p.1). The spike saw the baud limit the link at 57,600 (`docs/spikes/dmx-timing.md:91`) | the time to drain 1,000 messages to the real widget at 500,000 baud |
| Defaults of the DMX USB Pro: break 9, mark 1, rate 40 | the row "(9, 1, 40)" | `docs/design/outputs-dmx-usb-pro.md:50-52` names the manual of the widget, p.6. The API text does not state them. Nobody read the manual for this page | the manual, or the answer of the real widget to label 3 |
| Bit time of the DMX USB Pro | `DmxWire` | none: ENTTEC states no tolerance. The page uses the range of E1.11 | nothing: no instrument (Q4) |
| USB speed of the APC mini mk2 | Before(MIDI) | not known | `system_profiler SPUSBDataType` on the device |
| Whether VirtualDJ sets `TCP_NODELAY`, and when it sends a beat | Before(OS2L) | not known | a capture of a real session |
| 30 µs for each WS2812B RGB pixel | nominal time behind WLED | our arithmetic: 24 bits of 1.25 µs. The data sheet was read on a mirror by a search agent, not again in round 1 | |
| C = 1,000 µs | the tables of E(o) | the tick tells the scheduler 2,000 µs for "sleep, then spin the last millisecond, then compute the frame" (`rt-thread/src/lib.rs:121-135`); the spin is 1,000 µs (`SPIN`). Not a proven bound, not measured | the unit budget of Phase 2 and its time in Phase 3 (K3) |
| T(o), B(o) | E(o) | none | Phase 3 |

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
| The baud of the virtual COM port | "a dummy value and does not control the USB communication speed" | API p.1 | primary |
| Bit rate | 245 to 255 kbit/s, typical 250 | E1.11-2024, table 6 (transmitter) and table 7 (receiver) | primary |
| Bit time | 3.92 to 4.08 µs, typical 4. A slot has 11 bits: 43.12 µs at the fast end. At the slow end we count 11 bits at 245 kbit/s: 44.90 µs, because the table rounds the bit time | E1.11-2024, table 6; the slot is our arithmetic | primary |
| Break | at least 92 µs sent, typical 176; at least 88 µs received | E1.11-2024, table 6 and 7, row 1 | primary |
| Mark after break | at least 12 µs sent, less than 1 s; at least 8 µs received | E1.11-2024, table 6 and 7, row 2 | primary |
| Mark between two slots, mark before break | 0 to less than 1 s | E1.11-2024, table 6, rows 9 and 10 | primary |
| Break to break | 1,204 µs to 1 s sent; 1,196 µs to 1.25 s received | E1.11-2024, table 6 and 7, row 11 | primary |
| A packet of 513 slots | typical: 22.7 ms, 44 a second. It is not a limit: at 255 kbit/s, with a break of 92 µs, a mark of 12 µs and no gaps, it takes 22,233 µs | E1.11-2024, table 6, column "Typical"; the second number is our arithmetic | primary |
| Refresh rate of a transmitter | "in the range of 1 Hz to approximately 830 Hz" | E1.11-2024, table 7, note 1 | primary |
| `SerialLink` | 11,396 µs = 518 bytes of 11 bits at 500,000 baud: what the engine of today reports. An assumption, see the first table | `crates/outputs/src/dmx_usb_pro.rs:43-51` | code |
| `LINK_TIME` | 14,245 µs = `SerialLink` plus a quarter. The port thread sleeps that long after each write | `dmx_usb_pro.rs:48, 742-750` | code |
| `DmxWire`, high | W(b, m) = (b + m) × 10.67 + 513 × 11 / 0.245. 23,140 µs at (9, 1); 25,743 µs at (127, 127). Rounded up | our arithmetic. The engine of today counts 44 µs for a slot: 22,679 µs (`outputs/src/dmx_usb_pro.rs:54`) | arithmetic |
| `DmxWire`, low | (b + m) × 10.67 + 2 × 43.12: 192 µs at (9, 1). Rounded down | our arithmetic | arithmetic |
| `AdapterFrame`, high | 1,000,000 / r µs: 25,000 at r = 40, 1,000,000 at r = 1 | our arithmetic | arithmetic |

ANSI E1.11-2024 (CP/2023-1011r2a, 50 pages) and ANSI E1.31-2025 (CP/2014-1009r8, 40 pages) are public files at `https://tsp.esta.org/tsp/documents/docs/`, with the names `ANSI E1.11 - 2024.pdf` and `ANSI E1.31-2025.pdf`. No form, no sign-in. Their settings permit a copy of the text. Read on 2 Dec 2026; the files are not in the repo.

### DDP and WLED

| Number | Value | Source | Kind |
|---|---|---|---|
| Header | 10 bytes, 14 with a time code | <http://www.3waylabs.com/ddp/>: "All packets sent and received have a 10 or 14 byte header" | primary |
| Most data in a packet | 1,440 bytes | the same: "#define DDP_MAX_DATALEN (480*3)" | primary |
| Port | UDP 4048 | the same | primary |
| Push | "Sending the Push flag tells a device to display its data buffer immediately." | the same | primary |
| WLED: a push shows the frame | | WLED source `wled00/e131.cpp`, `handleDDPPacket`, at `0e1f77a8` | primary, behaviour only |
| WLED: a new frame only when its millisecond clock moved by more than 15 | `millis() - strip.getLastShow() > 15`, in whole milliseconds: 16 ms or more always passes, 15 to 16 ms by the phase of the clock | WLED source `wled00/udp.cpp:477` on `main`, read 2 Dec 2026 | primary, behaviour only |
| WLED: back to its own effects | after 2,500 ms with no packet | WLED source `wled00/wled.h:430` | primary |
| WS2812B bit | 1.25 µs ± 600 ns; reset over 50 µs, over 280 µs for the V5 part. So 480 RGB pixels take 7,488 to 21,312 µs by the tolerance, 14,400 µs nominal, plus the reset | WorldSemi data sheet p.3, on the mirrors of Adafruit and Digi-Key; the sums are our arithmetic | primary, mirror |

### Art-Net 4

Source: Art-Net 4 Protocol Release V1.4, revision 1.4dp, 23 Oct 2025, <https://art-net.org.uk/downloads/art-net.pdf>. Page numbers as printed.

| Number | Value | Page |
|---|---|---|
| Port | UDP `0x1936` | p.9 |
| Data length of ArtDmx | even, 2 to 512 | p.64 |
| Sequence | `0x01` to `0xff`, `0x00` disables | p.62 |
| Rate that a gateway accepts | "The ArtPollReply-RefreshRate defines the maximum refresh rate that a gateway can accept ArtDmx packets. For a gateway outputting DMX512, this will always be the maximum rate of 44Hz." It is the rate of ArtDmx into the gateway. It says nothing about when the gateway sends DMX | p.33, p.64 |
| A node with no new data | "each DMX O/P port re-transmits the same frame continuously" | p.62 |
| Unchanged data | again after about 4 s; 800 to 1,000 ms recommended | p.62 |
| ArtDmx is unicast | "There are no conditions in which broadcast is allowed." | p.63 |
| ArtPoll | each 2.5 to 3 s; a node is gone after 3 s | p.16 |
| ArtSync | back to no sync after 4 s without one | p.67 |

### sACN

Source: ANSI E1.31-2025, read on 2 Dec 2026. Kind: primary.

| Number | Value | Where |
|---|---|---|
| Port | 5568 | appendix A, `ACN_SDT_MULTICAST_PORT` |
| Data packet with a full universe | 638 bytes | 6.1 |
| Data loss | 2.5 s | 6.7.1; appendix A, `E131_NETWORK_DATA_LOSS_TIMEOUT` |
| Rate | "shall not transmit packets for a given universe number at a rate which exceeds the maximum refresh rate specified in E1.11 [DMX] unless configured by the user to do so" | 6.6.1 |
| Unchanged data | 3 packets, then one each 800 to 1,000 ms. A source "shall transmit Null START Code data only when that data changes", with these two exceptions | 6.6.2 |
| Sequence | "If, using signed 8-bit binary arithmetic, B - A is less than or equal to 0, but greater than -20, then the packet containing sequence number B shall be deemed out of sequence and discarded." So a packet 0 to 19 behind is dropped: a duplicate too. A packet 20 behind is accepted | 6.7.2 |
| End of a stream | "Three packets containing this bit set to 1 shall be sent" | 6.2.6 |
| Priority | 0 to 200, default 100 | 6.2 |

The ETC sACN library (<https://github.com/ETCLabs/sACN>, commit `92cfafcc`, `src/sacn/receiver_state.c`, `check_sequence`) does the same for the sequence. It sends 4 packets of unchanged data, not 3.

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
| CoreMIDI stamp | "If receiving MIDI data, this property represents the time at which the events occurred." "A value of 0 means “now.” The time stamp applies to the first byte or word in the packet." The same text for `MIDIPacket.timeStamp` (the old API) and `MIDIEventPacket.timeStamp` (UMP) | <https://developer.apple.com/documentation/coremidi/midieventpacket/timestamp> | primary |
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
| Receive stamp of a datagram on macOS | `SO_TIMESTAMP_MONOTONIC`: "Monotonically increasing timestamp on rcvd dgram", read as `SCM_TIMESTAMP_MONOTONIC` (uint64_t) | macOS SDK, `sys/socket.h:139, 683` |
| Time tag | NTP format, 64 bits, "a precision of about 200 picoseconds" | OSC 1.0, "Temporal Semantics" |
| A message with no bundle | "should invoke the correponding OSC Methods immediately" | the same |
| A tag in the past | "should invoke the methods immediately (unless the user has configured the OSC Server to discard messages that arrive too late)" | the same |
| A tag in the future | "must store the OSC Bundle until the specified time and then invoke" | the same |
| Messages of one bundle | "invoked in immediate succession as if no other processing took place", in packet order | the same |
| A bundle in a bundle | "the OSC Time Tag of the enclosed bundle must be greater than or equal to the OSC Time Tag of the enclosing bundle. The atomicity requirement for OSC Messages in the same OSC Bundle does not apply to OSC Bundles within an OSC Bundle." | the same |
| The tag "immediately" | 63 zero bits, then a one | the same |
| Order between packets, a reply | nothing in the spec | the same |
| OSC 1.1: time tags | "we have decided to embrace all of them by simply not specifying time tag semantics at all in OSC 1.1" | Freed and Schmeder, NIME 2009, section 3.6, <https://opensoundcontrol.stanford.edu/files/2009-NIME-OSC-1.1.pdf> |
| OSC 1.1: why | "the sender of OSC messages cannot know how far ahead in time to schedule OSC messages" | the same |
| OSC 1.1: three uses of the tag | run in the future (OSC 1.0), the time of the sender, and "time tags are simply ignored and all message processing is “immediately on receipt”" | the same |
| OSC 1.1: its standing | "neither the resources nor formal structure are currently in place to carry OSC forward as a standard" | the same, section 2.4 |
| OSC 1.1: streams | SLIP (RFC 1055) with a double END | the same, section 4 |
| A sender that schedules ahead | SuperCollider sends a bundle with "the clock's current logical time plus the time argument"; the example uses 0.25 s | <https://doc.sccode.org/Guides/ServerTiming.html> |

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
| `serde` 1.0.229 | a dependency of `reference/oracle` only: the Clock source file of `engine-core` names it. The same version that `engine-core` has. Not new in the lock file | MIT or Apache-2.0, from `Cargo.toml` of the crate, read on 3 Dec |

## Sources added in round 3

| Source | What it says | Where |
|---|---|---|
| ENTTEC DMX USB Pro data sheet (70304), p.1 and p.2 | "Output refresh rate configurable from 1 to 40 FPS"; "Max. output refresh rate 40FPS". Read on 3 Dec | <https://cdn.enttec.com/pdf/assets/70304/70304_DMX_USB_PRO_DATASHEET.pdf> |
| ENTTEC API, p.4 | the rate: "Valid range is 1 to 40, or 0 for fastest rate possible". Read | the API file of the list above |
| Art-Net 4, the part about unicast | "Subscribed means any universes listed in either the Swin or Swout array." "If there are no subscribers to a universe, the controller shall not send ArtDmx." Read | the Art-Net file of the list above |
| E1.31-2025, 9.4 | "E1.31 Sources shall be able to operate on both IPv4 and IPv6 networks, possibly simultaneously." The user sets which. Read | the E1.31 file of the list above |
| E1.31-2025, 6.2.6 | the bit `Stream_Terminated` ends a stream or a universe synchronization. Read: the first lines. The count of 3 packets, 4.3, 8.5 and 11: from the breaker, not read again by me | the same |
| RFC 6455, 5.4 | a WebSocket message can come in more than one frame. From the breaker, not read by me | <https://www.rfc-editor.org/rfc/rfc6455#section-5.4> |
| XNU `bsd/netinet/ip_input.c:3389-3408` | the system can give the wall clock and the monotonic clock of a receipt. From the breaker, not read by me. If one socket cannot have both, the adapter reads the pair after its read, and the report names that window | Apple open source |
