<p align="center">
  <img src="docs/img/readme/header.svg" width="100%" alt="Artwork: the word Bossylights below a row of lamps. Flat beams in pink, blue, orange and green move slowly behind it.">
</p>

![The desk in the layout Stage. A hand presses cue stacks in Execute: the room changes from blue to magenta to violet, and 8 moving heads change from a circle to a figure of eight. The 3D Visualizer above shows each change.](docs/img/readme/busk.webp)

<p align="center"><sub>The real desk and the real engine, with a demo rig. The ring shows each press.</sub></p>

| At a glance | |
|---|---|
| **Outputs** | ENTTEC DMX USB Pro at 44 frames a second. DDP to LED pixels at 60 frames a second. 8 universes. |
| **Patch** | 1,782 fixture types from 147 makers: the QLC+ library. |
| **Controllers** | Akai APC mini mk2 and Novation Launchpad Mini MK3, with LED feedback. |
| **Follows** | The decks of VirtualDJ, an audio input, tap tempo, or a BPM number. |
| **The UI fails** | The engine is a separate process. It continues to send DMX. |
| **Runs on** | macOS. One app, one operator. Free software, GPL-3.0. |

> [!IMPORTANT]
> Do not use this version on a paid show. Tests with simulated devices and with the real VirtualDJ show that a press in the UI gives the correct DMX values. Nobody has used the desk for a full night on a real rig yet. [See what is ready](#what-is-ready).

**Jump to:** [Patch and program](#patch-and-program) · [Busk](#busk-and-play-back) · [FX](#fx) · [Songs and VirtualDJ](#songs-and-virtualdj) · [Visualizer](#see-the-rig) · [Controllers](#controllers) · [Faults](#faults) · [Words on other desks](#words-on-other-desks) · [Install](#install-and-run)

## Patch and program

![A hand selects the group Beams, moves the intensity fader up, applies the palettes Cyan and Fan out, does the same for the group Washes in magenta, and presses Record. The new cue stack plays at once.](docs/img/readme/record.webp)

- **Patch** on a universe grid. The desk finds the next free address, and it refuses an overlap.
- **Change the type or the mode** of a fixture. It keeps its address, its groups and its cues.
- **Group** fixtures or single heads. Each group is a grid, so a pixel FX follows the real order of your lights.
- **Select**, then set intensity, colour, pan and tilt in degrees, zoom, focus, iris, frost, prism, strobe and gobos. Amber, white and UV have their own faders. Or set raw channels from 0 to 255.
- **Store palettes** for colour and position. Change a palette, and each cue that uses it follows.
- **Record** the changed attributes, the touched fixtures, or the full output. The light does not change when you press Record.
- **Update** a held value into its cue or into its palette. The desk names each target before you confirm.
- **Undo** a change of the show file, also during the show.

Each fixture has its own options: pan and tilt limits, home values, dimmer curve, maximum intensity, and exclusion from the Grand Master or from Blackout. Pan, tilt and dimmers use 16 bits when the fixture has a fine channel.

## Busk and play back

**Execute** has pages of buttons and faders, up to 12 by 12 cells. You put each control in the cell that you want.

| You want to | You do |
|---|---|
| Start a cue stack | **Tap** its button. It can start now, on the next beat, or on the next bar. |
| Flash it | **Hold** the button. The cue stack plays until you release it. |
| Control its level | Give it a **fader**. The fader scales its intensity. |
| Run cues by hand | Set **Cue timing**, then press **Go** or **Back**. Each cue has a fade in and a note. |
| Run a chase | Set **Chase timing**: loop, one time, ping-pong or random, in seconds or in beats. |
| Let one cue stack replace another | Put cue stacks in a **solo group**. One starts, and the others stop with their fade out. |
| Dim a part of the rig | Use a **group master**, or the **Grand Master** for the full rig. |
| Go dark | **Black out** with a tap or a hold. Haze, positions and wheels stay as they are. |
| Clear the programmer | **Release** the programmer with a fade, or **Release all**. |

**Priority:** the programmer is on top. Below it are 3 priority levels for cue stacks: High, Normal and Low. On one level, intensity is HTP, and all other attributes are LTP. The view **Why** names the cue stack, the cue and the palette behind a value.

**Tempo:** all cue stacks use one tempo. Each one can run at half, normal or double speed.

## FX

<img src="docs/img/readme/fx-scripts.webp" width="100%" alt="8 of the 70 FX scripts on an LED wall with 32 by 24 pixels: a spiral, a diagonal rainbow, soft bars, flowing lines, rings, colour stripes, falling drops, and cells that come and go.">

<p align="center"><sub>8 of the 70 scripts on a wall of 32 by 24 pixels, drawn from the DMX values that the engine sent.</sub></p>

- **Movement FX** in 9 shapes, such as circle, eight and leaf. Set the width, height, turn and speed, and spread the heads along the shape.
- **70 pixel FX** for LED panels, strips and rows of PARs. 63 of them follow the sound of the audio input.
- **Layers:** one script can mask, brighten or darken the FX below it. A cue holds up to 8 FX, and 8 FX run at the same time.
- **On the beat**, a script can mirror, invert, or go dark.
- **Your own scripts:** put a JavaScript file in the script folder, and it shows in the list with no restart.

An FX belongs to a cue. It fades, starts and stops with that cue.

## Songs and VirtualDJ

![The Timeline of a song. The Playhead runs from the buildup into the drop, and the light changes from violet to magenta and cyan with a rainbow on the LED wall. Below the waveform are the phases and the cues.](docs/img/readme/song.webp)

- **Follow a deck:** turn PERFORM on, and the show runs at the song time that VirtualDJ reports. A jump, a loop or a pitch change moves the light too.
- **Mix 2 shows:** the crossfader of the DJ sets the level of the light show of each deck.
- **Phases:** intro, buildup, drop, breakdown and outro each have their own cue stacks. A hit fires one time when the phase starts.
- **Record live:** busk with the song, and the desk records your presses and fader moves as a take. You can edit the take on the Timeline.
- **Place cues** at a bar, move them, copy them to the next phase, or pin them to a time.

Good to know: the Song list takes MP3 files. The desk does not analyse a song. It reads the phases from the analysis of another program, Musicky, or you mark them on the Timeline. The desk reads no SMPTE timecode and no MIDI timecode.

## See the rig

![The 3D Visualizer turns slowly around a club: 8 beams and 6 washes hang from 2 trusses, an LED wall stands behind the booth, and 2 walls stop the light of the beams.](docs/img/readme/room.webp)

- The **Visualizer** shows the light from the DMX values that go out, in 2D and in 3D.
- **Edit room:** hang moving heads, stand PARs on the floor, and place walls and the DJ booth to scale.
- Beams stop at a wall and at the booth. Set the haze that you expect.
- **Layouts:** each layout is a grid of views. You can move and resize the views, and store the layout.

The size and the beam of a fixture are estimates, and the picture says so.

## Controllers

| | Akai APC mini mk2 | Novation Launchpad Mini MK3 |
|---|---|---|
| **Pads** | A page of 8 by 8 cells, in the colours of your cue stacks | The same |
| **Faders** | 8 for the page, 1 for the Grand Master, with pickup | None |
| **LED feedback** | Dim is ready, bright is running, a blink waits for the beat | The same |
| **Programmer** | Faders set attributes, and pads are a colour field | Pads are a colour field |
| **Learn** | Yes, for buttons and faders | Yes, for buttons |

The desk uses 1 controller at a time. When the controller disconnects, the levels stay.

## Faults

- **The window closes or the UI stops:** the engine continues to send DMX.
- **The engine stops:** this ends the show output. The app starts the engine again, and you press **Play again** to start the same cue stacks.
- **The USB cable comes out:** the desk names the output in each layout and connects again. It sends the newest frame first, and never an old one.
- **A wrong change in the show:** use Undo, or open one of the copies of the last 10 states. The desk saves each change.
- **To find the cause:** the view **Engine** shows what failed, what it reaches, and the delay of your last press.
- **Before the show:** **Doctor** checks the rig with you: it lights one fixture after the other and asks what you see.

A colour or an intensity never turns a laser on. Only you do, with a channel value. Blackout turns each laser off. This is not a laser safety system.

## Differences from other desks

- **No tracking.** Each cue is cue only. A channel that the new cue does not hold goes back to the value below.
- **No Blind and no edit mode.** The desk is always live.
- **One fade in for each cue, and one fade out for each cue stack.** There is no delay, and no separate time for each attribute.
- **Palettes hold colour and position.** There are no beam palettes and no intensity palettes.
- **The programmer has priority over everything**, also over a cue stack on the level High.
- **No Highlight, no Park, no Redo.**

## Words on other desks

The nearest word on each desk. An empty cell means that we did not confirm a word in the official manual.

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

## What is ready

**37 of the 43 packages in the current plan are built.** The row counts packages, not hours of work.

<img src="docs/img/readme/progress.svg" width="100%" alt="43 squares: 37 are full, 2 are in work, 4 are empty.">

**Ready** means: it is built, and an end-to-end test passes. The test presses the real UI and compares the DMX values at the output, with simulated devices. Ready does not mean that a real show proved it. In the last full test run, on 27 December 2026, 589 browser tests and 855 Rust tests passed.

| Area | What you can do | State | How it is proven |
|---|---|---|---|
| Patch and groups | Patch from the QLC+ library, make groups, change a fixture type | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX, on 7 different rigs |
| Programmer and palettes | Select, set, record, update, release | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX |
| Cue stacks and Execute | Chase, press Go, flash, fade, solo, priority levels, masters, Blackout | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX, frame by frame |
| FX | Movement in 9 shapes, 70 scripts, layers | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX, and each script against a reference |
| Outputs | DMX USB Pro and DDP, lost cable, dark at quit | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | Simulated devices |
| Tempo | Tap, number, VirtualDJ, audio input | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | Recordings and a test sound |
| Songs, takes and phases | Follow a deck, mix 2 shows, record live, place cues | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX, and the real VirtualDJ. Scratch and Sync are not tested. |
| Controllers | APC mini mk2, Launchpad Mini MK3, Learn | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | Simulated MIDI ports |
| Visualizer | 2D, 3D, your room with walls and a booth | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | Tests read the picture |
| Engine view and Doctor | See a fault and its cause, check the rig | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | Simulated faults, no real lights yet |
| Faders for each attribute | Amber, white, UV, focus, iris, frost, prism, colour temperature | <img src="docs/img/readme/state-ready.svg" width="14" alt="">&nbsp;Ready | UI to DMX, on 3 rigs |
| Why, with each source | See each source of a value, and each master | <img src="docs/img/readme/state-in-work.svg" width="14" alt="">&nbsp;In work | |
| LED strips | See strips at their real size, open a second Visualizer window | <img src="docs/img/readme/state-in-work.svg" width="14" alt="">&nbsp;In work | |
| Channel group, DMX monitor | Put fog or strobe on 1 fader, see each channel live | <img src="docs/img/readme/state-planned.svg" width="14" alt="">&nbsp;Planned | |
| Larger rigs | Play shows that the desk refuses today | <img src="docs/img/readme/state-planned.svg" width="14" alt="">&nbsp;Planned | |
| Clear refusals | Read the reason and the next step in 1 sentence | <img src="docs/img/readme/state-planned.svg" width="14" alt="">&nbsp;Planned | |
| Art-Net, laser control | Send Art-Net, and control a laser program from the desk | <img src="docs/img/readme/state-planned.svg" width="14" alt="">&nbsp;Planned | No date |
| **A full night on a real rig** | Busk one whole night by hand, with no fault | <img src="docs/img/readme/state-not-done.svg" width="14" alt="">&nbsp;**Not done** | |

Not in the plan: autopilot, sACN, import of QLC+ workspaces, Windows, Linux.

## Install and run

There is no download yet. You build the app on your Mac.

You need macOS, [Node.js](https://nodejs.org) 24, [Rust](https://rustup.rs), and the Xcode Command Line Tools (`xcode-select --install`). The first build also gets the correct version of Rust.

```sh
git clone https://github.com/abossard/bossylights.git
cd bossylights
npm install
npm run app
open target/release/bundle/macos/Bossylights.app
```

1. Open the layout **Outputs** and add your DMX USB Pro or your DDP device.
2. Open **Patch** and add your fixtures.
3. Open **Programmer**, select a light, set it, and press **Record**.
4. Open **Show** and press your first cue stack.

For VirtualDJ, start both programs on the same network. With its option `os2lDirectIp` on Auto, VirtualDJ finds the desk. Then select VirtualDJ as the **Tempo source**.

| Task | Command |
|---|---|
| Start a development build of the app | `npm run dev` |
| Use the desk in a browser too | `npm run dev`, then open `http://127.0.0.1:5174` |
| Start only the engine, on `127.0.0.1:7744` | `npm run engine` |
| Run all tests | `npm test` |

## How it is made

```mermaid
flowchart LR
  subgraph app["The app"]
    ui["UI<br>Execute, Programmer, Timeline"]
  end
  midi["MIDI controller"]
  vdj["VirtualDJ"]
  audio["Audio input"]
  subgraph engine["The engine: a process of its own"]
    play["Programmer<br>Cue stacks, FX, songs"] --> mix["Priority levels<br>HTP and LTP"] --> master["Grand Master<br>Group masters<br>Blackout"]
  end
  ui <-->|"WebSocket"| play
  midi <-->|"pads, faders, LEDs"| play
  vdj -->|"OS2L"| play
  audio -->|"beat, level"| play
  master -->|"44 frames a second"| usb["DMX USB Pro"]
  master -->|"60 frames a second"| ddp["DDP pixels"]
  master -.->|"the light that goes out"| ui
```

- The engine is written in Rust. It has all the lighting rules. The UI only sends what your hand did.
- The UI is TypeScript with SolidJS and three.js, in a small Tauri app.
- An FX script runs on its own thread. A slow script drops its own pictures, and the output keeps its frames.
- The tests run in virtual time, so they compare the exact DMX value of each frame of a fade.

| Folder | What it holds |
|---|---|
| `crates/` | The engine |
| `ui/`, `shell/` | The UI, and the macOS app around it |
| `e2e/` | The tests from a press to the DMX values |
| `fixtures/qlcplus/`, `fx-scripts/` | The fixture library and the FX scripts |
| [`GLOSSARY.md`](GLOSSARY.md) | The words of the desk, and what each one means |

## Licence and thanks

Bossylights is free software under the [GPL-3.0](LICENSE).

- The fixture library comes from [QLC+](https://github.com/mcallegari/qlcplus) under the [Apache License 2.0](fixtures/qlcplus/LICENSE-QLCPLUS.txt).
- Many FX scripts have parts from [LedFx](https://github.com/LedFx/LedFx). Each of these files names its source.
- The beat detection has code from [aubio](https://aubio.org).
