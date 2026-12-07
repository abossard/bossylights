# #404 design: controllers, and a fader that never jumps

Planner, 2026-12-01. The floor for `plans/404.md`, not a script. Lane B, after #396. Read with `lanes.md`.

**Status:** not started. Nothing of it exists in `crates/` or `ui/src` today.

## The one picture

```mermaid
flowchart LR
  D["Controller<br/>(APC mini mk2)"] -- "MIDI bytes" --> IO["midi-io<br/>opens the port"]
  IO --> S["surface, a calculation<br/>profile: bytes to controls<br/>pick-up: move or not"]
  S -- "the same commands<br/>the screen sends" --> FR["Engine front"] --> T["Tick<br/>unchanged"]
  FR -- "picture" --> S
  S -- "lamp bytes" --> IO --> D
  S -- "controllers and<br/>where each fader stands" --> UI["Screen<br/>ghost on the fader"]
```

A controller is one more writer of commands, like the screen (theory, idea 7). It runs in the engine process, so it keeps working when the window is closed.

## Where I differ from the issue

| The issue asks | This design | Why |
|---|---|---|
| The pick-up state machine in `engine-core` | in a new calculation crate, `surface`, run by `engine-server`, off the tick | the core knows channels only (theory, "who knows what"). A fader that waits is no channel. Nothing new on the tick |
| A new command `SnapFader` | none | one rule does it: a fader is caught whenever the value and the thumb agree. To bring the value to the fader, anyone sets the value to where the thumb stands, with the command that exists |
| States unknown, uncaught, caught | Unknown, Away, With | the words that both #386 prototypes arrived at. `GLOSSARY.md` gets "pick-up" and "ghost" |

## State machine 1: one fader

`t` is the value the fader is bound to (Master, a group level), in the fader's 127 steps. `p` is where the thumb stands. `near` means at most 2 steps apart. `crossed` means the last and the new position lie on both sides of `t`.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Unknown
  Unknown --> Away: first move, far from the value
  Unknown --> With: first move, on the value
  Away --> With: the thumb reaches or crosses the value
  Away --> With: the value comes to the thumb
  With --> Away: someone else moves the value away
  With --> With: move, the value follows
  Away --> Unknown: device lost
  With --> Unknown: device lost
```

| State | Moved to `p` | The value is now `t` (any writer, or a new binding) | Device lost |
|---|---|---|---|
| **Unknown** | `near(p, t)`: With, send `p`. Else Away at `p`, **send nothing** | Unknown | Unknown |
| **Away** at `q` | `crossed(q, p, t)` or `near(p, t)`: With, send `p`. Else Away at `p`, send nothing | `near(q, t)`: With. Else Away at `q` | Unknown |
| **With** at `q` | With at `p`, send `p` | `near(q, t)`: With. Else Away at `q` | Unknown |

- 9 cells, one test case each. The function is a calculation: state, event and `t` in, new state and "send" out.
- "Send `p`" is the normal command of the binding: `SetMaster { level: round(p x 255 / 127) }`. So a recording keeps it, and who wins is decided where it always is.
- A page switch is the middle column with the new `t`. So is a controller lens that puts another value under the fader. No extra event.
- A move that does not send is not recorded and changes no byte.

### A run, worked by hand

Master is at 80% (byte 204, step 102). The fader stands at 10%.

| # | What happens | State after | Sent | Master byte |
|---|---|---|---|---|
| 0 | the controller connects | Unknown | nothing | 204 |
| 1 | first message: the fader is at step 13 | Away at 13 | nothing | 204 |
| 2 | move to step 64 (50%) | Away at 64 | nothing | 204 |
| 3 | fast move to step 110: it crossed 102 | With at 110 | `SetMaster 221` | 221 |
| 4 | move to step 90 | With at 90 | `SetMaster 181` | 181 |
| 5 | the screen sets Master to 51 (step 25) | Away at 90 | nothing | 51 |
| 6 | move to step 60: still above 25 | Away at 60 | nothing | 51 |
| 7 | someone sets Master to 120 (step 60): it came to the thumb | With at 60 | nothing | 120 |
| 8 | move to step 61 | With at 61 | `SetMaster 122` | 122 |
| 9 | the cable is pulled | Unknown | nothing. What this controller held is let go | 122 |

Row 3 shows the one jump that can happen: a fast move that skips steps catches at the thumb, past the value by what it skipped. It goes the way the hand moves.

## State machine 2: one controller

| State | Event | Next | What happens |
|---|---|---|---|
| **Absent** | a port matches a profile | Ready | the profile's "enter" bytes are sent. Every fader starts Unknown. Lamps are drawn |
| **Ready** | bytes arrive | Ready | decoded by the profile, pick-up decides, commands go to the front |
| **Ready** | the device says it left its mode (APC: Shift and a green button switch it to Drum mode) | Wrong mode | input is ignored, never guessed. The screen says how to get back |
| **Wrong mode** | the device is back in its mode | Ready | every fader Unknown again |
| **Ready**, **Wrong mode** | the port goes away, or a send fails | Absent | every finger hold of this controller (a flashed pad, a held Blackout) is let go in the next frame, as for a dropped connection (`docs/design/channel-model.md:395`). A latch stays |
| **Absent** | the engine stops | end | "leave" bytes cannot be sent: nothing to do |

## A profile is data

One file per kind of device, read at start like the fixture folder. A new controller is a file, never code.

| Part of a profile | Holds | APC mini mk2 (from Akai's protocol document and the owner's recording) |
|---|---|---|
| match | the name of its port | `APC mini mk2 Control` |
| enter, leave | bytes sent on connect and on leave | none. The Introduction message may have left the owner's pads dead: no SysEx on connect |
| controls | a name, a kind (pad, fader, button) and its message | 64 pads: notes 0 to 63. 9 faders: controllers 48 to 56. Track, scene and Shift buttons: check the notes in `research/386-apc-midi/ref/apc/controls.jsonl` |
| grid | which pads form the grid, where its first pad is | 8 by 8 |
| lamps | per control what it can show, and one table from a meaning (off, saved, on stage, held by hand, "you", refused) to bytes | brightness and blinking by the channel of the Note On, colour by velocity. Only the 7 hues and the warm white that the owner can tell apart (`ref/apc/owner-led-notes.md`) |
| positions | can the faders be asked where they stand | no: start Unknown |
| mode watch | the bytes that say the device left its mode | `F0 47 7F 4F 62 00 01 <mode> F7` |
| fixed roles | controls that do the same on every page | fader 9: Master. One button: Blackout |

- The message of a control is one typed value: channel 1 to 16, kind (note, controller of 7 bits, controller of 14 bits, relative encoder, pitch bend) and number. **This is the same type that #405 needs for mappings.** It is defined here, in slice 1, once.
- A profile is not in the show file: it describes a device, like a fixture file. What a pad is mapped to is show data, and comes with Learn (#405, #215).
- "Loading a second profile needs no code" is the test of generality: the plan names the second real device (the Launchpad Mini MK3 or the MIDImix of #214) and writes its file from its maker's reference. If a field is missing, the schema grows before slice 2.

## Guard and the lens: spec in this ticket, built later

| From #386 | Rule for `docs/design/controllers.md` | Built |
|---|---|---|
| Guard: strobe, macro, sound, haze and reset on their own page | the controls that #396 marks guarded get their own page on a controller, and are never under a fader that starts Unknown without pick-up | with the lens |
| Haze cap: the fader only caps down, never makes haze from 0 | pick-up already gives this: a bumped fader sends nothing until it is on the value | slice 2 |
| Reset only in Patch | a profile cannot bind a maintenance channel | with the lens |
| Fixture lens: the pads become the controls of one light | compiled from `Controls` (#396), the same four kinds as the step editor (#397) | after #396 and #397 |
| The companion screen of the prototype fails the size rules (246 texts under 13 px, 99 of 107 targets under 44 px) | it does not graduate. The product shows controllers with the kit, by the catalog rows | slice 3 |

## Module edges

| Crate | Kind in `scripts/layers.mjs` | May depend on | Holds |
|---|---|---|---|
| `surface` (new) | calc | `serde` | the profile types, bytes to controls and back, pick-up. No engine type: it says "this binding, this value", the server makes the command |
| `midi-io` (new) | action | `surface` | opens and watches ports. The only place that knows the operating system's MIDI |
| `engine-server` | action | adds `surface`, `midi-io` | runs one controller task per device, off the tick. Gives it the front's sender and the pictures |
| `wire` | calc | unchanged | its own plain types for the picture, in a new file |
| `engine-core`, `engine`, `rt-thread`, `outputs` | | **no change** | the tick is untouched: `no_alloc` and every byte test stay as they are |

The MIDI library must pass `scripts/check-licences.mjs` (MIT or Apache-2.0, no LGPL crate) and be vetted before it is added. Name it in the plan.

## Expected answers, from outside the code

| What | Source |
|---|---|
| Every message of the APC | Akai's "APC mini mk2 Communication Protocol", and the owner's own recordings: `research/386-apc-midi/ref/apc/controls.jsonl`, `led-tour.jsonl` |
| Which lamps the owner can tell apart | `ref/apc/owner-led-notes.md` |
| The pick-up rule | Ableton Live manual, Takeover Mode: "Moving the physical control has no effect until it reaches the value of its destination parameter" (quoted in `research/386-apc-midi/fable/concept.md:567`), and the desk manuals named at `:568` |
| What must never happen | the duel findings: a first fader message moved Master from 255 to 2 (`fable/duel.md:46`), a tap blasted UV from 0 to 255 (`gemini/duel.md:30`). Both are test rows |
| The run above | worked by hand, in this file |
| Bytes | a test feeds MIDI bytes at the seam of `midi-io` (no real port on a CI runner), with a dimmer patched under Master, and reads the DMX output: rows 1 and 2 change no byte, row 3 does |

## Slices

| # | Slice | Dark or on | Proves |
|---|---|---|---|
| 0 | `docs/design/controllers.md`: both state tables, the profile parts, the Guard rules. It is the spec that #214 owes | docs | the tables exist before code |
| 1 | `surface`: types, the APC profile and a second device as data, decode, encode, pick-up. `scripts/layers.mjs` first | dark | 9 cells, the worked run, both profiles load with no code between them. #405 may start after this |
| 2 | `midi-io` and the controller task in the server, started only with a `--controllers` flag that the desktop app does not pass yet. Fixed roles only: Master and Blackout | dark | the DMX test above. A lost device lets its holds go |
| 3 | The picture carries the controllers and each fader's state and position. `Fader` in the kit draws the ghost. Catalog rows: controllers on In/Out, the Away state on a fader | on, in the catalog | the ghost stands where the bytes say. Takes the next API version |
| 4 | Lamps: the pads above a moving fader show the value and the thumb. The desktop app passes the flag | on: this switches it on | plug in, move fader 9: the lights follow only after the catch, and the device shows why |

Slice 4 is the first one that a person can reach, and it is complete: Master with pick-up and Blackout on a real device, with its feedback. Pads that play looks, pages and the lens are the next tickets, cut from `controllers.md`.

## Risks

| Risk | What to do |
|---|---|
| The plan touches the server and adds two crates, but it must add nothing on the tick | say so in the plan. The planner reads it. Check: no diff in `engine-core`, `engine`, `rt-thread`, `outputs` |
| No MIDI device on a CI runner | test at the byte seam. Opening a real port is a hands-on check for the owner |
| Sending SysEx may leave the pads dead | no SysEx for the APC until the owner's recording task says which message did it (`fable/concept.md:409-410`) |
| Pick-up with no feedback looks like a dead fader | never switch it on (slice 4) before the device shows the thumb and the value |
| Two controllers on one value, or the screen and a controller | each fader has its own state. The middle column of the table covers it: the other one goes Away |
| LIVE and Lock also lock controllers | not here. It waits for #406, decision 3 |
| `rows/inout.ts` and `rows/console.ts` are shared with lane C | slice 3 merges `main` first, edits only the controller rows and the fader row, and regenerates the docs |
