# Design matrix

Made by `node scripts/check-matrix.mjs --md` from `matrix.json`. Do not change it by hand.

## Level 1

| FR | DP |
|---|---|
| FR1 Keep the show valid and let the operator change it | DP1 Show model: one typed show value, changed only by checked edits, with an edit log |
| FR2 Give each channel one value in each frame | DP2 Mixer pipeline: a winner rule for each channel, then the modifiers once |
| FR3 Start and end content at the right time | DP3 Play scheduler: plays with a PlayId, a musical clock, an alignment for each item |
| FR4 Send the channel values to each output | DP4 Output modules: one adapter for each kind, its own settings, a health state machine |
| FR5 Show the operator the true state | DP5 Published snapshot: the engine publishes the frame and the state; the UI only draws it |
| FR6 Turn screen and physical input into actions | DP6 Input router: a map table and a pickup state for each control |
| FR7 Come back to the last state after a restart | DP7 Recovery journal: live state and unsaved edits, read again at start |

| | DP1 | DP2 | DP3 | DP4 | DP5 | DP6 | DP7 |
|---|---|---|---|---|---|---|---|
| FR1 | X | 0 | 0 | 0 | 0 | 0 | 0 |
| FR2 | X | X | X | 0 | 0 | 0 | 0 |
| FR3 | X | 0 | X | 0 | 0 | 0 | 0 |
| FR4 | X | X | 0 | X | 0 | 0 | 0 |
| FR5 | X | X | X | X | X | 0 | 0 |
| FR6 | X | X | X | 0 | 0 | X | 0 |
| FR7 | X | X | X | X | 0 | 0 | X |

Class: decoupled. Sequence: DP1, DP3, DP2, DP4, DP6, DP5, DP7.

- Why (FR2, DP1): The patch gives the channel types and the HTP setting.
- Why (FR2, DP3): The plays supply the values that compete for a channel.
- Why (FR3, DP1): A play runs a look from the show.
- Why (FR4, DP1): The show holds the outputs, their routes and their settings.
- Why (FR4, DP2): The output sends the frame that the Mixer makes.
- Why (FR5, DP1): The screen shows the show name, the refusals and the history.
- Why (FR5, DP2): The screen shows the value that is on the light.
- Why (FR5, DP3): The screen shows what plays.
- Why (FR5, DP4): The screen shows the output faults.
- Why (FR6, DP1): The maps and the console layout are part of the show.
- Why (FR6, DP2): Pickup compares a fader with the Master level.
- Why (FR6, DP3): Pickup compares a fader with the level of a play.
- Why (FR7, DP1): A restart opens the show first.
- Why (FR7, DP2): A restart sets Master, Blackout and the holds again.
- Why (FR7, DP3): A restart starts the plays again at the song position.
- Why (FR7, DP4): A restart shows which necessary output is missing.

## Level 2 under DP1

| FR | DP |
|---|---|
| FR1.1 Change the show only by checked edits: patch, mode, looks, maps, layout, settings | DP1.1 Engine front: one command queue for all inputs, and one check for each kind of edit; the types cannot hold an invalid show |
| FR1.2 Undo and redo one operator action | DP1.2 Edit log: each accepted operator action keeps its inverse edits as one entry, and a save mark; unsaved is a calculation from the mark |
| FR1.3 New, open, save and save as | DP1.3 Show file codec: typed read and write, all or nothing on open, no overwrite on save as |
| FR1.4 Autosave when the operator turns it on | DP1.4 Save target setting: after each accepted edit the codec writes the show file when autosave is on, else the draft file |
| FR1.5 Find a fixture and place it where it fits | DP1.5 Fixture index and a free-address finder |

| | DP1.1 | DP1.2 | DP1.3 | DP1.4 | DP1.5 |
|---|---|---|---|---|---|
| FR1.1 | X | 0 | 0 | 0 | 0 |
| FR1.2 | X | X | 0 | 0 | 0 |
| FR1.3 | X | 0 | X | 0 | 0 |
| FR1.4 | 0 | 0 | X | X | 0 |
| FR1.5 | X | 0 | 0 | 0 | X |

Class: decoupled. Sequence: DP1.1, DP1.2, DP1.3, DP1.5, DP1.4.

- Why (FR1.2, DP1.1): Undo applies the inverse edits through the same checks.
- Why (FR1.3, DP1.1): Open reads the file through the same checks as the edits.
- Why (FR1.4, DP1.3): Autosave writes with the show file codec.
- Why (FR1.5, DP1.1): To place a fixture is a Patch edit.

## Level 2 under DP2

| FR | DP |
|---|---|
| FR2.1 Choose the winner for each channel: the later value, or HTP when set | DP2.1 Rule table: LTP by default, HTP for each channel by setting, rank Manual > Show > Autopilot, ties by queue order; the hold store is the input of the Manual rank |
| FR2.2 Scale the intensity by Master | DP2.2 Master modifier: one byte, applied once, one rounding |
| FR2.3 Blackout, and back to the values before it | DP2.3 Blackout modifier: changes the output only, keeps the winner |

| | DP2.1 | DP2.2 | DP2.3 |
|---|---|---|---|
| FR2.1 | X | 0 | 0 |
| FR2.2 | X | X | 0 |
| FR2.3 | X | 0 | X |

Class: decoupled. Sequence: DP2.1, DP2.2, DP2.3.

- Why (FR2.2, DP2.1): Master scales the winner value.
- Why (FR2.3, DP2.1): Blackout hides the winner value and keeps it.
- Link to another branch (FR2.1, DP1.1): The patch gives the channel types and the HTP setting.
- Link to another branch (FR2.1, DP3.1): The plays supply the values.
- Link to another branch (FR2.2, DP1.1): The patch says which channels are intensity.
- Link to another branch (FR2.3, DP1.1): The patch says which channels give light.

## Level 2 under DP3

| FR | DP |
|---|---|
| FR3.1 Start content at the press | DP3.1 Play slots with PlayId {slot, generation}; a play starts in the frame of its command |
| FR3.2 Align beat-aligned content, eager or late | DP3.2 Alignment setting for each item, and a time warp of the play to the beat grid |
| FR3.3 End content; an end for content that already ended changes nothing | DP3.3 End by PlayId; a stale generation is a no-op |
| FR3.4 Play a song: the playhead starts and ends its items | DP3.4 Song timeline: items at song times, compiled into a plan that the tick reads |
| FR3.5 Keep a musical clock; only an operator action changes its source | DP3.5 Clock: tempo and beat grid, one source chosen by the operator |

| | DP3.1 | DP3.2 | DP3.3 | DP3.4 | DP3.5 |
|---|---|---|---|---|---|
| FR3.1 | X | 0 | 0 | 0 | 0 |
| FR3.2 | X | X | 0 | 0 | X |
| FR3.3 | X | 0 | X | 0 | 0 |
| FR3.4 | X | 0 | X | X | X |
| FR3.5 | 0 | 0 | 0 | 0 | X |

Class: decoupled. Sequence: DP3.1, DP3.5, DP3.2, DP3.3, DP3.4.

- Why (FR3.2, DP3.1): Alignment changes the time of a play.
- Why (FR3.2, DP3.5): Alignment needs the beat grid.
- Why (FR3.3, DP3.1): An end names a play slot and its generation.
- Why (FR3.4, DP3.1): The playhead starts plays.
- Why (FR3.4, DP3.3): The playhead ends plays.
- Why (FR3.4, DP3.5): A song time is in beats and bars.
- Link to another branch (FR3.1, DP1.1): A play runs a look from the show.
- Link to another branch (FR3.4, DP1.1): The songs are part of the show.

## Level 2 under DP4

| FR | DP |
|---|---|
| FR4.1 Send each frame to each output at its own rate | DP4.1 One adapter for each kind over one channel space, with a route |
| FR4.2 Find and report an output fault | DP4.2 Health state machine for each output: ok, lost, back |
| FR4.3 Bring an output back when its device returns | DP4.3 Reconnect search for each adapter |
| FR4.4 Stop all output | DP4.4 Stop sequence for each module, with its setting 'black frame on Stop' (off) |
| FR4.5 Keep output when the window closes or stops | DP4.5 Engine process apart from the window |

| | DP4.1 | DP4.2 | DP4.3 | DP4.4 | DP4.5 |
|---|---|---|---|---|---|
| FR4.1 | X | 0 | 0 | 0 | 0 |
| FR4.2 | X | X | 0 | 0 | 0 |
| FR4.3 | X | X | X | 0 | 0 |
| FR4.4 | X | 0 | 0 | X | 0 |
| FR4.5 | 0 | 0 | 0 | 0 | X |

Class: decoupled. Sequence: DP4.1, DP4.5, DP4.2, DP4.4, DP4.3.

- Why (FR4.2, DP4.1): The adapter reports the result of each send.
- Why (FR4.3, DP4.1): The adapter opens the device again.
- Why (FR4.3, DP4.2): The health state says when the output is lost.
- Why (FR4.4, DP4.1): Stop ends the send of each adapter.
- Link to another branch (FR4.1, DP1.1): The show holds the outputs and their routes.
- Link to another branch (FR4.1, DP2.3): The output sends the last stage of the Mixer.
- Link to another branch (FR4.4, DP1.1): The show holds the Stop setting of each output.

## Level 2 under DP5

| FR | DP |
|---|---|
| FR5.1 Show the value that is on the light | DP5.1 Full frame of the last tick in each snapshot, no deltas |
| FR5.2 Show what plays, Master, Blackout and holds | DP5.2 State fields that the Mixer and the plays supply in the snapshot |
| FR5.3 Show connections, faults, and what a restart misses | DP5.3 Health fields that the outputs supply, with necessary and optional hardware |
| FR5.4 Show why the engine refused an action | DP5.4 Typed refusal that the edit checks supply: the command and one reason |
| FR5.5 Show the history of actions | DP5.5 History fields that the edit log supplies |

| | DP5.1 | DP5.2 | DP5.3 | DP5.4 | DP5.5 |
|---|---|---|---|---|---|
| FR5.1 | X | 0 | 0 | 0 | 0 |
| FR5.2 | 0 | X | 0 | 0 | 0 |
| FR5.3 | 0 | 0 | X | 0 | 0 |
| FR5.4 | 0 | 0 | 0 | X | 0 |
| FR5.5 | 0 | 0 | 0 | 0 | X |

Class: uncoupled. Sequence: DP5.1, DP5.2, DP5.3, DP5.4, DP5.5.

- Link to another branch (FR5.1, DP2.3): The screen shows the last stage of the Mixer.
- Link to another branch (FR5.2, DP2.2): The screen shows the Master level.
- Link to another branch (FR5.2, DP2.3): The screen shows the Blackout state.
- Link to another branch (FR5.2, DP3.1): The screen shows what plays.
- Link to another branch (FR5.3, DP4.2): The screen shows the health state.
- Link to another branch (FR5.4, DP1.1): The refusals come from the edit checks.
- Link to another branch (FR5.5, DP1.2): The history window shows the edit log.

## Level 2 under DP6

| FR | DP |
|---|---|
| FR6.1 Map and unmap a physical control; a new map replaces the old one | DP6.1 Map table in the calc crate input: one call takes a MIDI event and gives an engine command; insert replaces |
| FR6.2 A physical fader takes over only when it reaches the value; again after a page change | DP6.2 Pickup state machine for each control (away, with) in the crate input; it reads the target parameter, not the mixed value |
| FR6.3 Choose and arrange the controls on the console | DP6.3 Console layout: pages, a 12 by 12 grid, widget kinds from fixture metadata |
| FR6.4 Read physical controls | DP6.4 MIDI input in the engine process: 16 channels, 7-bit data |

| | DP6.1 | DP6.2 | DP6.3 | DP6.4 |
|---|---|---|---|---|
| FR6.1 | X | 0 | 0 | X |
| FR6.2 | X | X | X | X |
| FR6.3 | 0 | 0 | X | 0 |
| FR6.4 | 0 | 0 | 0 | X |

Class: decoupled. Sequence: DP6.3, DP6.4, DP6.1, DP6.2.

- Why (FR6.1, DP6.4): A map names a physical control by its MIDI address.
- Why (FR6.2, DP6.1): The map gives the target parameter of the fader.
- Why (FR6.2, DP6.4): Pickup reads the position of the physical fader.
- Why (FR6.2, DP6.3): A page change starts the pickup again.
- Link to another branch (FR6.1, DP1.1): A map is a checked edit of the show.
- Link to another branch (FR6.2, DP2.2): Pickup compares a fader with the Master level.
- Link to another branch (FR6.2, DP3.1): Pickup compares a fader with the level of a play.
- Link to another branch (FR6.3, DP1.1): A layout change is a checked edit of the show.

## Level 2 under DP7

| FR | DP |
|---|---|
| FR7.1 Restore the live state after a restart | DP7.1 Live-state journal: plays, holds, Master, Blackout, song position, tempo and clock source; read again at start |
| FR7.2 Restore unsaved edits after a crash; the show file does not change | DP7.2 Draft file: the whole show value, written by the show file codec; a save deletes it |
| FR7.3 Find what blocks the restore | DP7.3 Hardware list of the show: required or optional, compared with health |

| | DP7.1 | DP7.2 | DP7.3 |
|---|---|---|---|
| FR7.1 | X | X | 0 |
| FR7.2 | 0 | X | 0 |
| FR7.3 | 0 | 0 | X |

Class: decoupled. Sequence: DP7.2, DP7.3, DP7.1.

- Why (FR7.1, DP7.2): A play can use a look from an unsaved edit.
- Link to another branch (FR7.1, DP1.1): A restart opens the show first.
- Link to another branch (FR7.1, DP2.2): A restart sets the Master level again.
- Link to another branch (FR7.1, DP2.3): A restart sets Blackout again.
- Link to another branch (FR7.1, DP3.1): A restart starts the plays again.
- Link to another branch (FR7.1, DP3.4): A restart goes back to the song position.
- Link to another branch (FR7.1, DP3.5): The song position is in beats, so the clock must return first.
- Link to another branch (FR7.2, DP1.1): The draft edits go through the same checks.
- Link to another branch (FR7.2, DP1.3): The codec writes the draft, and a save deletes it.
- Link to another branch (FR7.2, DP1.4): The save target setting selects the draft file.
- Link to another branch (FR7.3, DP4.2): The health state says which output is missing.

## Build lanes

- Lane 0: DP1.1, DP3.5, DP4.5, DP6.4
- Lane 1: DP1.2, DP1.3, DP1.5, DP3.1, DP5.4, DP6.1, DP6.3
- Lane 2: DP1.4, DP2.1, DP3.2, DP3.3, DP5.5
- Lane 3: DP2.2, DP2.3, DP3.4, DP7.2
- Lane 4: DP4.1, DP5.1, DP5.2, DP6.2, DP7.1
- Lane 5: DP4.2, DP4.4
- Lane 6: DP4.3, DP5.3, DP7.3
