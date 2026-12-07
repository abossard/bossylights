# How does a UI button create DDP or DMX output? {#ui-output-map}

The UI sends a command. The output setup decides whether that command becomes DDP packets, DMX serial data, both, or no packet.

- A live pad sends `StartLook`, `EndFlash`, or `StopLook`. The Blackout button sends `Blackout` and `SetBlackoutLatch`.
- The engine resolves Look values, grabs, raw holds, Master, and Blackout into one shared channel frame.
- Each due output uses its route and kind to gather bytes and call one adapter.

@answer scope="Current source at revision f301b43316eea52157fef844f74516894a6a0a72. The live UI mounts Look pads, Blackout, and Show-file controls. The engine exposes DDP and DMX USB Pro output kinds. Art-Net, sACN, and IDN adapters exist, but the engine does not expose them."
@meta locale=en quality_profile=showcase style=product feedback_links=false repo_url=https://github.com/abossard/bossylights repo_revision=f301b43316eea52157fef844f74516894a6a0a72

## Where does a press travel? {#press-path}

@sequence id=button-to-wire title="One press from UI to output"
| actor ui | Live UI controls | frontend |
| actor engine | Engine process | backend |
| actor output | Output threads | messagebus |
| ui | engine | StartLook, stop, or Blackout | emphasis |
| engine | ui | Started, Accepted, or Refused | return |
| engine | output | one route frame when due |
| output | engine | Accepted, Dropped, or Failed | return |

@steps id=press-steps
| gesture | Read the gesture | Pointer down on an idle Look pad sends `StartLook` at once. A short release keeps it. A release at 350 ms or more sends `EndFlash`. A later press and release sends `StopLook`. Blackout holds on down and sets its latch on a short tap. | button-to-wire | ui |
| transport | Send one request | The UI sends a typed request when the WebSocket reports ready. Show-file buttons use `RetrySave` or `SaveShowAs` instead of an engine command. | button-to-wire | ui |
| server | Admit the command | The server decodes JSON and calls the engine front. The front checks the command. It sends a `Plan` for `StartLook`, Look edits, and Patch edits that change a playing plan. Stop, flash, and Blackout commands carry no plan. | button-to-wire | engine |
| tick | Build the frame | The next wake applies the command, samples active plays and grabs, selects one channel winner, and applies raw holds and modifiers. | button-to-wire | engine |
| output | Send current bytes | The tick gathers each due route and wakes that output's thread. Each output thread sends its newest frame. DMX USB Pro then uses one serial port thread. | button-to-wire | output |

## Which setting chooses DDP or DMX? {#protocol-choice}

A configured output already has one `OutputKind` and one universe run. The tick gathers that run only when the output is due. `Route::of_run` in `crates/engine/src/lane.rs` defines the span. `gather` in `crates/engine-core/src/output.rs` copies the bytes.

| Case | Result |
| --- | --- |
| One DDP output covers the channel | The output sends DDP packets. |
| One DMX USB Pro output covers the channel | The output sends one DMX USB Pro message. |
| Both kinds cover the channel | Both outputs send the same new channel value. |
| No output covers the channel | The channel changes in the engine, but no adapter sends it. |

## What changes at the tick? {#tick-steps}

| Step | The engine does | Source |
| --- | --- | --- |
| 1 | Reset patched channels and raw-held channels to their `rest` values. | `Channels::reset` |
| 2 | Offer Look values and active Grabs from one callback pass. | `Ticker::frame` |
| 3 | Use `FieldPlan` to map a light index to byte fields and 16-bit pairs. Offer those values to the Mixer. | `Targets::of` and `Words::offer` |
| 4 | Select one value for each channel by rank, Highest, and start order. | `Offers::offer` and `takes` |
| 5 | Apply raw holds, Master, and Blackout. | `Channels::apply_winners` |
| 6 | Gather each due route into that output's spare frame box. | `gather` and `Lane::hand` |

The output thread sends the newest box. The DMX adapter then gives the serial message to a separate port thread.

## How do DDP and DMX differ? {#protocol-table}

| Item | DDP | DMX USB Pro |
| --- | --- | --- |
| Exposed kind | `Ddp { address, color }` | `DmxUsbPro { adapter }` |
| Default rate | 60 Hz | 44 Hz |
| Route limit | Up to 64 universes, in whole 3-byte or 4-byte pixel units | At most one 512-byte universe |
| Transport | UDP socket with no wait | Serial TTY at 500,000 baud |
| Frame | 10-byte DDP header plus at most 1,440 data bytes | 518-byte message with label 6 |
| DMX data | Not used | One start code byte plus 512 channel bytes |
| Full send path | A busy UDP send drops that frame | A full one-slot serial queue drops the new frame |

The DDP code cuts the data on whole pixel units. `Pixels::frame` and `Pixels::packet` in `crates/outputs/src/ddp.rs` define the format. The DMX code writes start code `0`, then it pads the channel data to 512 slots. `message` in `crates/outputs/src/dmx_usb_pro.rs` defines that message.

## What can stop a press or a packet? {#stop-paths}

| Stage | Condition | Result |
| --- | --- | --- |
| UI | The socket reports not ready | The control does not send a command. |
| Gesture | Pointer cancel or window loss occurs | A Look flash ends. Blackout drops its temporary Hold. An active latch does not change. |
| Engine front | The queue, play limit, work budget, or Look check fails | The engine refuses the command and keeps the old state. |
| Route check | A multi-universe fixture has no one covering run | The engine returns `NotStreamed`. |
| Route check | A fixture lands in trailing bytes that DDP cannot send | The engine returns `NotSent`. |
| Output thread | A newer box arrives, or all three boxes are busy | One output thread sends only its newest box. A full box pool drops the new frame. |
| DDP | UDP reports a busy send | The adapter drops that frame. UDP is one-way, so silence alone does not prove that the target is absent. |
| DDP | UDP reports a broken route or host error | The adapter enters Proving or Reopening. |
| DMX USB Pro | No normal port exists | The adapter returns `Failed`. The port thread searches again every 500 ms. |
| DMX USB Pro | The link state is NotAPro | The adapter returns `Failed`. The port thread does not look again. |
| DMX USB Pro | The port waits for label 3, or the serial queue is full | The adapter returns `Dropped`. |
| DMX USB Pro | Label 3 has no answer twice | The port thread closes the port, sets NotAPro, and stops later lookups. Later sends return `Failed`. |

- UI: `connectEngine` in `ui/src/engine.ts`; `padGesture` and `blackoutGesture` in `ui/src/controls/machines.ts`.
- Engine: `Sender::admit_as` in `crates/engine/src/front.rs`; `Patch::unstreamed` in `crates/rig/src/patch.rs`.
- Output: `Lane::hand` and `lane::run` in `crates/engine/src/lane.rs`.
- Adapter: `outcome` in `crates/outputs/src/udp.rs`; `DmxUsbPro::take`, `PortThread::refuse`, and `next` in `crates/outputs/src/dmx_usb_pro.rs`.

## What proves the path? {#proof-path}

| Check | What it proves |
| --- | --- |
| Look pad and disabled controls in a browser | A real browser sends Look commands. A lost connection sends no command. |
| Blackout in a browser | A short tap keeps Blackout after the window closes until the later release. |
| Blackout channel rules | The test `blackout_moves_only_the_channels_its_rules_name` in `crates/engine-server/tests/scenarios/wire/blackout_on_the_wire.rs` checks which fixture channels change. |
| DMX API path | WebSocket commands select channel bytes in a real DMX USB Pro stream. The test uses a pseudo-terminal. |
| DDP and DMX format | Loop tests check DDP headers, chunks, and the 518-byte DMX serial message. |

`e2e/live-press.spec.ts` covers the browser cases. `rank_stop_and_release_decide_each_light_on_dmx` in `crates/engine-server/tests/scenarios/wire/who_wins_on_the_wire.rs` covers DMX API delivery. `every_byte_arrives_as_wled_expects` tests DDP. `every_frame_is_one_send_dmx_message` tests DMX.

## What did Archify find about the UI? {#archify-ui}

@facts id=archify-ui-facts
| TypeScript files in scope | 66 |
| Archify items | 21 |
| Error items | 0 |
| Warning items | 5 |
| Information items | 16 |

The main structure item comes from one type-only import. The repository layer check still keeps the `view -> kit -> controls -> data` order. `UI_FILES` and `uiViolations` in `scripts/layers.mjs` show the order. The import is in `ui/src/controls/commands.ts`.

This scan reports structure and size. The browser and protocol tests prove runtime behavior.

## Source map {#source-map}

| Question | Main source |
| --- | --- |
| UI gesture | `ui/src/controls/machines.ts`: `padGesture`, `pressUp`, `blackoutGesture` |
| UI request | `ui/src/engine.ts`: `connectEngine` and `Engine.command` |
| Server request | `crates/engine-server/src/lib.rs`: `take`, `send`, and `serve_socket` |
| Front admission and Plan handoff | `crates/engine/src/front.rs`: `Base::prepare`, `Sender::admit_as`, and `Sender::publish` |
| Tick and output service | `crates/engine/src/tick.rs`: `Ticker::run`, `Ticker::serve`, and `Ticker::frame` |
| Mixer and channels | `crates/engine-core/src/mix.rs`: `Offers::offer` and `takes`; `crates/engine-core/src/channel.rs`: `Channels::reset` and `Channels::apply_winners` |
| Route and lane | `crates/engine-core/src/output.rs`: `gather`; `crates/engine/src/lane.rs`: `Lane::hand`, `Lane::start`, and `lane::run` |
| Output kinds and limits | `OutputKind` in `crates/engine-core/src/model/kinds.rs`; `outputs::open` and `Limits` in `crates/outputs/src/lib.rs` |
| DDP | `Pixels::frame` and `Pixels::packet` in `crates/outputs/src/ddp.rs`; `Udp::send` and `outcome` in `crates/outputs/src/udp.rs` |
| DMX USB Pro | `DmxUsbPro::take`, `PortThread::refuse`, `PortThread::step`, and `next` in `crates/outputs/src/dmx_usb_pro.rs` |
