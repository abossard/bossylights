# How do Look, Show, and the other building blocks fit together? {#show-model-map}

A Show file saves Patch, Groups, Looks, Mixer rules, fixture Modes, and Output setups. The engine separates saved data, live state, and output actions.

- A `Look` has one of three kinds: `Step`, `Sequence`, or `Pattern`.
- Plays and Grabs supply values. Raw holds, Master, and Blackout then change channel results.
- The Mixer selects one value for each channel. Output threads send the final bytes.
- A Pad and a Hand are controls. The Mixer does not use them as values.

@answer scope="Current source at revision f301b43316eea52157fef844f74516894a6a0a72. The page separates the live UI, the engine API, and planned concepts. Source code defines current behavior. Design documents and UI metadata define planned behavior."
@meta locale=en quality_profile=showcase style=product feedback_links=false repo_url=https://github.com/abossard/bossylights repo_revision=f301b43316eea52157fef844f74516894a6a0a72

## What does a Show file save? {#show-file-tree}

@tree id=show-file-tree-map title="The saved Show model"
| show | Show file | - |
| patch | Patch | show |
| fixtures | Fixture refs | patch |
| groups | Groups | show |
| modes | Pinned fixture Modes | show |
| cells | Cells and beams | modes |
| looks | Looks | show |
| steps | Steps | looks |
| sequences | Sequences | looks |
| patterns | Patterns | looks |
| rules | Mixer rules | show |
| outputs | Output setups | show |

The file has six top-level keys. Each Patch row names a fixture, Mode, address, and first cell number. Each Mode keeps the cells and beams.

## Where does the system keep state? {#state-owners}

| Layer | Current owner and state |
| --- | --- |
| Live UI | The browser keeps gestures and form state. The engine sends Look state, Output status, and Show-file state. |
| Engine server | The server owns the keeper and fixture shelf. Each socket task owns its WebSocket and Hand guard. `Sender` gives each Hand its ID. |
| Engine front | `Sender` owns Patch, Looks, Project outputs, Play reservations, Grabs, and the Blackout latch and Hold set. |
| Tick thread | `Ticker` owns live Plays, Tempo, Master, Blackout state, raw holds, Grabs, FieldPlan, MixRules, and channel bytes. |
| Output thread | Each output keeps one adapter and sends route frames. The tick owns Output status and counters after the thread returns a result. |
| Show file | The disk task owns the selected path and the atomic save process. |

The server handles disk and API actions. The engine front handles authored state. The tick thread handles live state. The output thread handles one adapter.

## How does a Look become channel bytes? {#look-to-channels}

| Stage | Action |
| --- | --- |
| 1. Save | A `Step` stores target values. A `Sequence` stores Look references. A `Pattern` stores settings for a Wave. |
| 2. Compile | Look code builds a `Plan`. Rig code builds field words, pairs, rest values, dark values, and channel rules. |
| 3. Start | The API starts a Play. A live Pad starts a Look at Manual rank. |
| 4. Sample | The tick samples Plays and Grabs. Raw holds enter after normal mixing. |
| 5. Select | The Mixer applies rank, Highest, and order to each field. |
| 6. Change | Raw holds, Master, and Blackout update the winner values. |
| 7. Send | The tick gathers a due route. One output thread sends DDP or DMX data. |

A Look stores target values and Look references. It does not store output bytes or DMX addresses.

- Patch and Rig provide the current field map through `FieldPlan` and `Words` in `crates/rig/src/table.rs`.
- `Offers::offer` in `crates/engine-core/src/mix.rs` selects channel values.
- `Ticker::frame` in `crates/engine/src/tick.rs` calls the frame logic.

## Which building blocks exist now? {#building-status}

| Block | Current job | Scope |
| --- | --- | --- |
| Show file | Saves Patch, Groups, Looks, Mixer rules, Modes, and Output setups. | Disk plus the live save controls. |
| Show | Names the saved show and one playback rank. | A Show timeline does not exist. |
| Patch and Group | Places fixture refs, checks overlap, and orders each Group. | Engine API and Show file. |
| Fixture, Mode, and Cell | Describes channels and divides a fixture into cells. | QLC+ fixtures and synthetic generic strips. |
| Rig and FieldPlan | Maps one cell field to one byte or one coarse and fine pair. | Calculation plus the engine API. |
| Look | Stores one `Step`, `Sequence`, or `Pattern` definition. | Engine API, Show file, and live Look pads. |
| Play and Pad | Starts, flashes, latches, stops, and ranks a Look. | The live UI starts only Manual Plays. The API can use other ranks. |
| Hand and Blackout | Tracks a client and its Blackout Hold. | A Hand owns no direct Grab. Grabs survive a client disconnect. |
| Grab and raw hold | Sets fixture properties or exact channel bytes. | Engine API only. No live control exists in the current UI. |
| Mixer and MixRules | Selects winners by rank, Brightness rule, and start order. | Engine API and tick. |
| Release | Removes one Play, Grab, raw hold, or tempo source. | Engine API and tick. |
| Master and virtual dimmers | Scales follower channels. | Master works. Slots 2 to 7 have no current command. |
| Tempo | Sets the beat grid and play start time. | Internal tempo and tap work. External feeds do not enter the engine API. |
| Output and route | Sends one output run at one output rate. | DDP and DMX USB Pro work. Art-Net, sACN, and IDN are not output kinds. |
| Show rank and Autopilot rank | Competes with Manual Plays. | Ranks exist. A Show timeline and Autopilot rules do not exist. |
| Song, Cue, and Console | Adds desk actions and pages. | These parts appear in plans. The engine has no command model for them. |
| Identify, LIVE, recording, DJ link, and controller learn | Adds test, show, recording, and controller actions. | These parts exist only in plans. |

The live UI mounts only Show-file controls and Playback controls. The engine API has more commands, and the UI command map marks many controls as planned.

## How do live parts start and end? {#lifecycle}

| Part | Start and change | End or result |
| --- | --- | --- |
| Show file | `None`, `Kept`, `NotSaved`, or `LeftAlone` controls autosave. `RetrySave` retries a failed write. | `SaveShowAs` selects a new path and keeps the show open. |
| Look | Save one Step, Sequence, or Pattern. A later edit compiles new plans. | Remove only when no Play or parent Look uses it. A Kept Play keeps its frozen sample. |
| Play | `Now` starts in Playing. `Beat` or `Bar` starts in Waiting. | Stop cancels Waiting. A Playing Show or Autopilot Play can enter Kept under Stay. |
| Grab | Start with Live values. A new Grab can take the same property. | End keeps the values. Release, replacement, or Unpatch removes the Grab. A client disconnect does not remove it. |
| Raw hold | Set one exact channel. The tick records the held channels in a `ChannelSet`. | Release the channel or all raw holds. The hold wins after normal mixing. |
| Blackout | One latch and zero or more Hand Holds keep the dark state. | Remove all Holds and the latch. Dropping a Hand removes only that Hand's Hold. |
| Tempo | Start at 124 BPM feed. Tap once or twice, or set an internal BPM. | One tap returns to feed after 2 seconds. Release returns tapped tempo to feed. |
| Output | Start in NotFound. Move to Connecting, Running, or Reconnecting. | Remove the output or stop the app. Runtime status does not save. |

`ShowFile` in `crates/engine-core/src/show.rs` defines the save states. `Grabs` in `crates/engine/src/grabs.rs` defines Grab state. `Blackout` in `crates/engine/src/blackout.rs` defines dark state. `Clock` in `crates/engine-core/src/clock.rs` defines Tempo state.

## What does the Show file save? {#persistence}

| The file saves | The file does not save |
| --- | --- |
| Patch, Groups, Looks, Mixer rules, pinned Modes, and Output setups | Live Plays, Grabs, raw holds, Master, Blackout, Tempo, output status, counters, and `acceptable_delays_us` |
| A copy of each used Mode | Planned Override, virtual dimmer, Look Group, page, Song, and Cue data |

The file keeps a copy of each used Mode. A later library change does not change that copy. Current source rejects fields that are not in the six-key schema.

## Where is the model incomplete? {#gaps}

| Gap | Current evidence |
| --- | --- |
| Design and file format differ | The design lists 10 sections. The file reads and writes 6 keys. It rejects unknown keys. |
| The channel model is not complete | The code still uses `Light`, `FieldPlan`, and `HeldLight` beside the channel model. |
| Universe limits differ | The design states 1,024. The core has 64 universes and 32,768 channels. |
| Held value output is narrow | Grabs can hold seven property kinds. `HeldLight` reports only intensity and colour. |
| Separate crates do not connect to the engine | Effects and audio input are separate crates. The engine API does not call them. |
| Output adapters do not appear in the API | Art-Net, sACN, and IDN are modules in `crates/outputs`. `OutputKind` does not expose them. |
| Higher desk parts are missing | Songs, Show timelines, Cues, and Console pages exist only in plans. Identify, LIVE, recording, DJ link, and controller learn also exist only in plans. |

The main sources are `docs/design/show-file-format.md`, `docs/design/channel-model.md`, `Property` in `crates/engine-core/src/model/light.rs`, `Grabs::held_lights` in `crates/engine/src/grabs.rs`, and the `effects` and `audio-in` crate roots.

## What did Archify find? {#archify-findings}

@facts id=rust-analysis-facts
| Rust files in scope | 95 |
| Archify items | 49 |
| Error items | 0 |
| Warning items | 12 |
| Information items | 37 |
| First result | `Project::update` has complexity 51. |
| Second result | `crates/engine-core/src/health.rs` has 1,511 lines. |
| Second complexity result | `Sender::admit_as` has complexity 49. |

The Rust scan excluded test and generated files. It reports structure, size, and risk. It does not prove a defect.

The UI scan covered 66 TypeScript files. It reported 21 items and no errors. One type-only import closes its package group. The repository layer check keeps an acyclic order.

The Mixer test checks rank and release behavior on DMX. The layer check enforces the allowed dependency order. `rank_stop_and_release_decide_each_light_on_dmx` is in `crates/engine-server/tests/scenarios/wire/who_wins_on_the_wire.rs`. `crateViolations` and `uiViolations` are in `scripts/layers.mjs`.

## Source map {#source-map}

| Question | Main source |
| --- | --- |
| Show data | `File`, `read`, and `write` in `crates/show-file/src/lib.rs` |
| Show disk state | `open` and `keep` in `crates/engine-server/src/show.rs` |
| Patch and Rig | `Patch` and `unstreamed` in `crates/rig/src/patch.rs`; `FieldPlan` and `Words` in `crates/rig/src/table.rs` |
| Fixture and Mode | `Fixture`, `Mode`, `Mode::check`, and `Channel` in `crates/fixture-library/src/model.rs` |
| Look and Play | `Definition`, `SavedLook`, and `HeldLight` in `crates/engine-core/src/api.rs`; `Plays`, `Play`, and `PlayState` in `crates/engine-core/src/playback.rs` |
| Mixer and channels | `Offers::offer` and `takes` in `crates/engine-core/src/mix.rs`; `Channels`, `Pair`, and `ChannelSet` in `crates/engine-core/src/channel.rs` |
| Front and tick owners | `Sender` in `crates/engine/src/front.rs`; `Ticker::run` and `Ticker::frame` in `crates/engine/src/tick.rs` |
| Hand, Grab, and Blackout | `Grabs::hold`, `Grabs::end`, and `Grabs::held_lights` in `crates/engine/src/grabs.rs`; `Blackout` in `crates/engine/src/blackout.rs` |
| Output kinds and adapters | `OutputKind` and `Color` in `crates/engine-core/src/model/kinds.rs`; `outputs::open`, `Device`, and `Limits` in `crates/outputs/src/lib.rs` |
| Live UI scope | `ui/src/main.tsx` mounts `ShowFileControls` and `PlaybackControls` |
