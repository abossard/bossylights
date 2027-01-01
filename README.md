<p align="center">
  <img src="docs/img/readme/header.svg" width="100%" alt="Bossylights: a live lighting desk for clubs, mobile rigs and DJ sets">
</p>

![Layout Stage: 3D Visualizer and Execute with cue stacks for colour, movement and pixel FX](docs/img/readme/busk.webp)

<p align="center"><sub>Layout Stage with a demo rig. The ring shows a press.</sub></p>

| Specification | |
|---|---|
| **DMX output** | ENTTEC DMX USB Pro, 44 frames per second |
| **Pixel output** | DDP, 60 frames per second |
| **Universes** | 8 |
| **Fixture library** | 1,782 fixture types from 147 manufacturers (QLC+ library) |
| **Controllers** | Akai APC mini mk2, Novation Launchpad Mini MK3 |
| **Tempo sources** | BPM number, tap tempo, audio input, VirtualDJ |
| **Software** | Engine and UI in separate processes. The DMX output continues when the UI fails. |
| **Platform** | macOS |
| **Licence** | GPL-3.0 |

> [!WARNING]
> Do not use this version for a paid show. The tests use simulated devices. A test with a full show on a real rig is not done. See [Status](#status).

**Contents:** [Patch](#patch) · [Programmer](#programmer) · [Playback](#playback) · [FX](#fx) · [Songs and VirtualDJ](#songs-and-virtualdj) · [Visualizer](#visualizer) · [Controllers](#controllers) · [Faults](#faults) · [Differences from other desks](#differences-from-other-desks) · [Equivalent terms](#equivalent-terms) · [Status](#status) · [Installation](#installation)

## Patch

- Universe grid with a check for address overlaps
- Automatic selection of the next free address
- Change of the fixture type or the mode. The address, the groups and the cues stay.
- Groups of fixtures or of single heads
- Grid for each group, for pixel FX and movement FX
- 16-bit pan, tilt and dimmer for fixtures with fine channels
- Options for each fixture:
  - Pan and tilt limits
  - Home values
  - Dimmer curve and maximum intensity
  - Exclusion from the Grand Master
  - Exclusion from Blackout

## Programmer

![Programmer: selection of 2 groups, intensity, colour palettes, position palettes, Record](docs/img/readme/record.webp)

- Selection of fixtures and groups
- Intensity: dimmer
- Colour: red, green, blue, white, amber, lime, UV, colour temperature
- Position: pan and tilt in degrees, XY pad
- Beam: zoom, focus, iris, frost, prism, gobo, strobe
- Channels: raw DMX values from 0 to 255
- Colour palettes and position palettes. A change of a palette changes each cue that uses it.
- Record options: changed attributes, touched fixtures, full output
- Update of the source cue or the source palette
- Release with a fade time
- Undo for each change of the show

## Playback

**Execute**

- Pages with a maximum of 12 × 12 cells
- Cell types: cue stack button, cue stack fader, group master, tap tempo, speed, XY pad, colour palettes
- Press: Hybrid, Toggle or Flash
- Start: Now, Beat or Bar

**Cue stacks**

- Cue timing: Go, Back, fade in and note for each cue
- Chase timing: loop, one time, ping-pong or random, in seconds or beats
- Fade out for each cue stack
- Speed: Half, Normal or Double
- Solo groups

**Priority**

1. The programmer has the highest priority.
2. Cue stacks have the priority level High, Normal or Low.
3. On the same level, intensity is HTP. All other attributes are LTP.

**Why** (sources of a value)

- All sources of a channel. The source in control is the first in the list.
- Reason, active time, cue stack, cue and palette for each source
- Masters with the value before and after
- Graph of the last 60 seconds

**Masters**

- Grand Master
- Group masters
- Blackout: sets the intensity to zero and turns off each laser. Haze, positions and wheels do not change.
- Release all: stops all cue stacks and releases the programmer

## FX

<img src="docs/img/readme/fx-scripts.webp" width="100%" alt="8 pixel FX on an LED wall with 32 × 24 pixels">

<p align="center"><sub>8 of the 70 scripts on a wall with 32 × 24 pixels. The picture uses the DMX values of the engine.</sub></p>

**Movement FX**

- Shapes: Circle, Eight, Line, Line 2, Diamond, Square, Square choppy, Square true, Leaf
- Parameters: width, height, turn, speed, size, spread

**Pixel FX**

- 70 scripts for LED panels, LED strips and rows of PARs
- 63 scripts that react to the audio input
- Changes on the beat: mirror, invert, dark
- Custom scripts in JavaScript, with no restart

**Layers**

- Modes: Normal, Mask, Add, Subtract
- Maximum of 8 FX in each cue
- Maximum of 8 FX at the same time

## Songs and VirtualDJ

![Layout Song: Timeline with waveform, phases and cues, Visualizer and Song list](docs/img/readme/song.webp)

- Synchronization with the song position in VirtualDJ, also for jumps, loops and pitch changes
- Light shows for 2 decks. The crossfader of VirtualDJ controls the level of each show.
- Cue stacks for each phase: Intro, Buildup, Drop, Breakdown, Outro
- Hit: a cue stack that starts one time at the start of a phase
- Timeline with cues: add, move, copy, pin
- Record live: records presses, faders, palettes and values with the song. The Timeline shows each action.

Limits:

- Audio files: MP3 only
- No song analysis. The phases come from the program Musicky or from manual entry on the Timeline.
- No SMPTE timecode and no MIDI timecode

## Visualizer

![3D Visualizer: 14 moving heads, LED wall, walls, booth and haze](docs/img/readme/room.webp)

- 2D view and 3D view of the DMX output
- Fixture placement: X, Y, Z and angle, in m, cm, mm and degrees
- Commands for many fixtures: Hang, Stand, Grid
- Room: dimensions, walls, booth, haze
- Beams that stop at walls and at the booth
- LED strips and pixel panels with real dimensions: length, width, row spacing, direction
- Full screen and separate window
- Distance measurement
- Estimated values: fixture size and beam angle

**Layouts**

- Layouts: Show, Programmer, Patch, Outputs, Stage, Song, Engine
- Custom layouts: position and size of each view
- Lock for the layout and for Execute

## Controllers

| | Akai APC mini mk2 | Novation Launchpad Mini MK3 |
|---|---|---|
| **Pads** | 8 × 8 cells of a page, in the colours of the cue stacks | The same |
| **Faders** | 8 for the page, 1 for the Grand Master, with pickup | None |
| **LED feedback** | Dim: ready. Bright: on. Blink: waits for the beat. | The same |
| **Programmer** | Faders for attributes, pads for colour | Pads for colour |
| **Learn** | Buttons and faders | Buttons |

Maximum: 1 controller at the same time.

## Faults

| Fault | Result |
|---|---|
| UI failure or closed window | The DMX output continues. |
| Engine failure | The show output stops. The app starts the engine again. The button Play again starts the same cue stacks. |
| Disconnected DMX USB Pro | The desk shows the output in each layout and connects again. The first frame after that is the newest frame. |
| Disconnected controller | The levels do not change. |
| Incorrect change of the show | Undo, or a copy of one of the last 10 states |

- **Engine:** shows each fault, its effect on the light, and the delay of the last press
- **Doctor:** checks the outputs and the lights before a show

> [!CAUTION]
> Only a channel value turns on a laser. Colour and intensity do not. The desk is not a laser safety system.

## Differences from other desks

- No tracking. All cues are cue only. A channel that is not in the cue goes back to the value below.
- No Blind and no edit mode
- 1 fade in for each cue, 1 fade out for each cue stack. No delay and no separate time for each attribute.
- No beam palettes and no intensity palettes
- No Highlight, no Park, no Redo

## Equivalent terms

The table gives the nearest term. A cell is empty if the official manual did not confirm a term.

| Bossylights | grandMA3 | Avolites Titan | ChamSys MagicQ | ETC Eos | QLC+ |
|---|---|---|---|---|---|
| Cue stack, Cue timing | Sequence | Cue List | Cue Stack | Cue List | Cue List |
| Cue stack, Chase timing | | Chase | Cue Stack, Chase Timing | | Chaser |
| Execute | | | Execute Window | Magic Sheet | Virtual Console |
| Palette | Preset | Palette | Palette | Palette | |
| Programmer | Programmer | Programmer | Programmer | | |
| Record | Store | Record | Record | Record | |
| Release the programmer | Clear | Clear | Clear | Sneak | |
| Go, Back | Go+, Go- | Go | Go, Pause | Go, Stop/Back | Next cue, Previous cue |
| Movement FX | Phaser | Shape | FX | Effect | EFX |
| Script | Bitmap | Pixel Mapper | Pixel Map FX | Pixel Map | RGB Matrix |
| Priority level | Priority | Priority | Playback Priority | Priority | |
| Solo group | | | Button (Solo) | | Solo Frame |

<sub>All product names belong to their owners. Bossylights has no connection to them. Sources: the online manuals of grandMA3, Titan and MagicQ, the Eos workbooks, and the QLC+ manual, read in December 2026.</sub>

## Status

38 of 43 packages of the plan are complete.

<img src="docs/img/readme/progress.svg" width="100%" alt="38 packages complete, 1 in part, 4 open">

- **Ready:** the function is built, and an end-to-end test passes. The test operates the UI and compares the DMX values at the output. The devices are simulated.
- **Last full test:** 28 December 2026. 625 browser tests and 871 Rust tests passed.

| Area | Functions | State | Test |
|---|---|---|---|
| Patch and groups | Universe grid, groups, change of the fixture type | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX, 7 rigs |
| Programmer and palettes | Selection, attributes, Record, Update, Release | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX |
| Cue stacks and Execute | Chase, Go, Flash, fades, solo groups, priority levels, masters, Blackout | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX, each frame |
| FX | 9 movement shapes, 70 scripts, layers | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX. Each script is compared with a reference. |
| Outputs | DMX USB Pro, DDP, reconnection, dark output at quit | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | Simulated devices |
| Tempo | Number, tap, VirtualDJ, audio input | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | Recordings and a test sound |
| Songs, takes and phases | Synchronization with VirtualDJ, 2 shows, Record live, cues | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX, and the real VirtualDJ. Scratch and Sync are not tested. |
| Controllers | APC mini mk2, Launchpad Mini MK3, Learn | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | Simulated MIDI ports |
| Visualizer | 2D view, 3D view, room, walls, booth | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | Comparison of the picture |
| Engine and Doctor | Fault list, check of the rig | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | Simulated faults. Real lights are not tested. |
| Faders for each attribute | White, amber, lime, UV, colour temperature, focus, iris, frost, prism | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX, 3 rigs |
| Why | All sources and masters of a channel, graph of 60 seconds | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX |
| LED strips | Real dimensions of LED strips and panels, full screen, separate window | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | Comparison of the picture |
| Channel fader, DMX monitor | 1 fader for a group of channels, live view of all channels | <img src="docs/img/readme/state-planned.svg" width="14" alt="">&nbsp;Planned |  |
| Larger rigs | Higher limits for fixtures and cues | <img src="docs/img/readme/state-planned.svg" width="14" alt="">&nbsp;Planned |  |
| Clear refusals | Reason and next step for each refused command | <img src="docs/img/readme/state-planned.svg" width="14" alt="">&nbsp;Planned |  |
| Art-Net, laser control | Art-Net output, control of a laser program | <img src="docs/img/readme/state-planned.svg" width="14" alt="">&nbsp;Planned | No date |
| **Full show on a real rig** | Manual operation for one full night with no fault | <img src="docs/img/readme/state-not-done.svg" width="14" alt="">&nbsp;**Not done** |  |

Not in the plan: autopilot, sACN, import of QLC+ workspaces, Windows, Linux.

## Installation

With [Homebrew](https://brew.sh), on a Mac with Apple Silicon or Intel:

```sh
brew install abossard/tap/bossylights && bossylights
```

- Update: `brew update && brew upgrade bossylights`
- Remove: `brew uninstall bossylights`

### Build from the source

Requirements:

- macOS
- [Node.js](https://nodejs.org) 24
- [Rust](https://rustup.rs). The first build installs the correct version.
- Xcode Command Line Tools: `xcode-select --install`

```sh
git clone https://github.com/abossard/bossylights.git
cd bossylights
npm install
npm run app
open target/release/bundle/macos/Bossylights.app
```

First show:

1. In **Outputs**, add the DMX USB Pro or the DDP device.
2. In **Patch**, add the fixtures.
3. In **Programmer**, select the fixtures and set the values.
4. Press **Record**.
5. In **Show**, press the cue stack.

VirtualDJ:

1. Connect the two computers to the same network, or use one computer.
2. In VirtualDJ, set the option `os2l` to Yes.
3. In VirtualDJ, set the option `os2lDirectIp` to `127.0.0.1:9996`. If VirtualDJ is on another computer, replace `127.0.0.1` with the IP address of the computer with Bossylights.
4. In Bossylights, set the **Tempo source** to VirtualDJ.

| Command | Function |
|---|---|
| `npm run dev` | Starts a development build of the app. The UI is also at `http://127.0.0.1:5174`. |
| `npm run engine` | Starts the engine only, at `127.0.0.1:7744` |
| `npm test` | Runs all tests |

## Architecture

```mermaid
flowchart LR
  subgraph app["App"]
    ui["UI<br>Execute, Programmer, Timeline"]
  end
  midi["MIDI controller"]
  vdj["VirtualDJ"]
  audio["Audio input"]
  subgraph engine["Engine (separate process)"]
    play["Programmer<br>Cue stacks, FX, songs"] --> mix["Priority levels<br>HTP and LTP"] --> master["Grand Master<br>Group masters<br>Blackout"]
  end
  ui <-->|"WebSocket"| play
  midi <-->|"pads, faders, LEDs"| play
  vdj -->|"OS2L"| play
  audio -->|"beat, level"| play
  master -->|"44 frames per second"| usb["DMX USB Pro"]
  master -->|"60 frames per second"| ddp["DDP pixels"]
  master -.->|"DMX values"| ui
```

- Engine: Rust. It contains all lighting rules.
- UI: TypeScript, SolidJS and three.js in a Tauri app. The connection to the engine is a WebSocket.
- FX scripts: a separate thread. A slow script does not delay the DMX output.
- Tests: virtual time. They compare the DMX values of each frame.

| Folder | Contents |
|---|---|
| `crates/` | Engine |
| `ui/`, `shell/` | UI and macOS app |
| `e2e/` | End-to-end tests |
| `fixtures/qlcplus/` | Fixture library |
| `fx-scripts/` | FX scripts |
| [`GLOSSARY.md`](GLOSSARY.md) | Definitions of all terms |

## Licence

[GPL-3.0](LICENSE)

- Fixture library: [QLC+](https://github.com/mcallegari/qlcplus), [Apache License 2.0](fixtures/qlcplus/LICENSE-QLCPLUS.txt)
- Parts of the FX scripts: [LedFx](https://github.com/LedFx/LedFx). Each file gives its source.
- Beat detection: [aubio](https://aubio.org)
