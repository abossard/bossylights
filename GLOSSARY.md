# Glossary

Product terms only. A term is here when the operator sees it in the UI. Each term has one meaning. Use these terms in the UI, in tests and in documents.

| Term | Meaning | QLC+ word |
|---|---|---|
| Address | The first channel of a fixture in its universe. | Address |
| Attribute | One kind of control on a fixture: intensity, colour, position, beam or gobo. | Channel type |
| Blackout | The intensity of all fixtures goes to zero. Fog, positions and wheels stay as they are. | Blackout |
| Button | A control in Playback that starts a look. | Button |
| Channel | One DMX value from 0 to 255 that a fixture reads. | Channel |
| Channel group | A named set of channels that one fader controls. | Channel Group |
| Chaser | Looks that play one after the other, with timing. | Chaser |
| Cue list | A list of looks that waits for Go at each step. | Cue List |
| DMX monitor | The view with the live value of each DMX channel. | DMX Monitor |
| Effect | A look that changes values in time over a group. | EFX, RGB Matrix |
| Fade | The time that a value takes to reach its target. | Fade In, Fade Out |
| Fader | A control that sets a value from 0 to 100%. | Slider |
| Fixture | One unit in your rig, at a universe and an address. | Fixture |
| Fixture type | The library entry for one model: its modes and channels. | Fixture definition |
| Flash | A look plays only while you hold its button. | Flash |
| Grand Master | One fader that scales the intensity of the full rig. | Grand Master |
| Group | A named grid of fixtures or heads. A list is a grid with one row. | Fixture Group |
| Group master | One fader that scales the intensity of a set of fixtures. | none |
| Head | One part of a fixture that you control separately, for example one cell of an LED bar. | Head |
| HTP | Highest takes precedence. The highest value has priority. It is the rule for intensity. | HTP |
| Intensity | How much light a fixture gives, from 0 to 100%. | Intensity |
| Learn | Map a hardware control to a control in the UI: press Learn, touch the control, move the hardware. | Auto Detect |
| LED feedback | The LEDs of the MIDI controller show the state of the desk. | Feedback |
| Lock | A control that prevents a change of the layout. | none |
| Look | A thing that you can play: a scene, a chaser, an effect or a cue list. | Function |
| LTP | Latest takes precedence. The newest value has priority. It is the rule for colour, position and wheels. | LTP |
| MIDI controller | A hardware unit with pads and faders. You use it to operate the desk. | Input |
| Mode | One channel layout of a fixture type. | Mode |
| Output | One connection that sends universes to the rig, for example a USB DMX interface. | Output line |
| Pad | A control on a MIDI controller. | none |
| Page | One set of controls in Playback. A MIDI controller shows one page at a time. | Frame page |
| Palette | A named colour or position that many looks use. | Palette |
| Patch | The list of your fixtures with universe and address. Also the view where you change this list. | Fixture Manager |
| Pickup | A hardware fader gets control only when it reaches the current value. | Catch up |
| Pixel panel | A grid of pixels with columns and rows. | RGB Panel |
| Playback | The view for the show: pages of buttons and faders that you arrange. | Virtual Console |
| Priority | The rule that selects one value when two or more looks set the same channel. | HTP, LTP |
| Programmer | The values that you set by hand. They have priority over all looks until you release them. | Simple Desk |
| Record | Store the values of the programmer as a look. | DMX Dump |
| Release | Remove a value from the programmer. The looks below get control again. | Reset |
| Release all | Stop each look that you started, and release each value in the programmer. | Stop All Functions |
| Running | The list of all looks that play now. | none |
| Scene | A stored set of values for one or more fixtures. | Scene |
| Show file | The file that holds one show: patch, looks, Playback and outputs. | Workspace |
| Solo group | A set of looks. When one look of the set starts, the others stop. | Solo Frame |
| Tap tempo | Press Tap on each beat to set the tempo. | Tap |
| Tempo | The speed of the music in beats per minute. Chasers and effects follow it. | BPM |
| Universe | One DMX line with 512 channels. | Universe |
| Update | Store the values of the programmer into the look that runs. | none |
| Visualizer | The 3D view of your rig that shows the light beams live. | 3D view |
| XY pad | A square control that sets pan and tilt with one finger. | XY Pad |

## Words that must not be in the UI

Words from the code, the tests or the old process: slice, slot, port, rank, frame view, offer, cutover, admission, rest value, tick, lane, light (for a head), step (for a scene), sequence (for a chaser), pattern, wave, row (for a priority level), who wins, held by hand, Master (for Grand Master), Console, Rig viewer.
