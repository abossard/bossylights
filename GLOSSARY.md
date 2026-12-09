# Glossary

Plain words for the terms in reports and tickets. Update it when a new term shows up.

```mermaid
flowchart LR
  P["You press a pad"] --> E["The engine applies the press<br/>and works out every channel"]
  E --> S["One message per output"] --> L["Lights change"]
```

| Term | Plain meaning |
|---|---|
| Light | what you see and pick in the app: one lamp, moving head, strip or smoke machine at its place in the patch. A light is the channels its fixture file gives it |
| Fixture | the file that describes a kind of light: its maker, model, modes and channels. Only the file, never the lamp itself |
| Channel | one value, 0 to 255, that a light listens to (dimmer, red, pan). Two channels can move together as one finer value (coarse and fine) |
| Pair | a coarse and a fine channel that move as one finer value. Joined only when the fixture file makes it certain; otherwise you join them in Patch |
| Cell | one part of a light that makes its own light: one ball of the Beam Ball, one segment of a bar. The fixture file says which channels belong to it (QLC+ calls it a head). Never say "head" in the app or in docs for the owner |
| Segment | a group of cells addressed together, such as the left half of a bar |
| Rig | the part that turns a light and its fixture file into channels and their rules (which follow Master, which follow Blackout). It runs on every patch edit, also during a show, beside the part that drives the lights, never inside it |
| Master | one level that scales the brightness of every light that follows it. 50% Master makes a dimmer at 70% send 35% |
| Blackout | everything that gives light goes dark at once, until it is turned off |
| Raw hold | a channel set by hand on the DMX screen, by number. It wins over every look until you release it |
| Engine | the part that decides the value of every channel. It knows channels, not lights. It runs on its own and keeps going if the window closes |
| Output | one cable or network link that carries channel values to the lights (DMX adapter, network strip). A show can use up to 16 |
| Universe | one DMX line of 512 values. Patch shows where a channel is as universe and address. A DMX output carries one; a network strip takes a run of channels |
| Route | which channels an output sends, in order |
| Look | something you can play: a colour, a step, a sequence, a Wave |
| Step | a single saved look: a colour (and more) on some lights |
| Sequence | steps played one after the other, with timing |
| Wave | a colour that moves across a group of lights, such as a chase from left to right |
| Grab | a hold by hand: you take a light's channels and keep them until you let go |
| Mixer | the one place that decides who wins when two things want the same channel (a grab, a look, the autopilot). Each channel is decided on its own |
| Press | any command: a pad, a key, a fader move |
| Lateness | how late a light's message goes out compared with its planned moment. It is measured in microseconds (a millionth of a second). 1 000 microseconds is 1 millisecond |
| p99 | "99 out of 100 are better than this". The usual way to say how late the late ones are |
| Drop | a message that was skipped because a newer one replaced it. Zero is the goal |
| Input limit | a limit that keeps the desk from getting too slow or too big: how many presses it takes at once, how much a show may ask the engine to compute, how many plays run at once, how many outputs. Beyond a limit the desk refuses the input and says why |
| Milestone | a block of planned work. The first milestones were the engine, the patch and the show file; the third was Looks and who wins (steps, sequences, Waves, the Mixer, tempo, mover lights) |
| Scorecard | a measurement run that plays a heavy show for 60 seconds and reports lateness and drops per output |
| Catalog | the page of every control in every situation that you approved before the real screens are built |

## The tests, by name

| Test | What it proves, in plain words |
|---|---|
| `whole_performance` | a whole show night: a Wave under a sequence, a hand grab and release, then a restart that brings the show back |
| `stalled_free_thread_bounds` | the biggest show the desk admits: 32 plays finishing together, a full burst of presses, nothing leaks, too much is refused |
| `waves_on_the_wire`, `linked_sequences`, `saved_step_at_manual`, `who_wins_on_the_wire`, `launch_on_beat`, `mover_step_on_the_wire` | one feature each, checked on the real bytes sent to the lights |
| `no_alloc` | the engine does no memory work while lights are running |
| scorecard | plays a heavy show for 60 seconds on 16 outputs and reports lateness and drops per output |

## Design review words

These words are on the design review page (`docs/design/axiomatic/`). The page links each word to its meaning here.

| Term | Plain meaning |
|---|---|
| Acceptance test | A test of the whole system or of one requirement. It proves a design range, but it is not a requirement |
| Adapter | A device between the computer and the lights, such as a USB to DMX device |
| Ahead | Place: the reference desk does this better than Bossylights now |
| API | The messages between the UI and the engine. All commands go through it |
| Attractive | Kano class: users do not expect it. When it is there, they are very satisfied. When it is not there, they are not unhappy |
| Autopilot | The source of looks that play with no operator. It has the lowest rank in the Mixer |
| axe-core | A tool that finds accessibility errors in a web page |
| Bar | A group of beats in music, usually 4 |
| Beat | One count of the tempo of the music |
| Behind | Place: the reference desk does this less well than Bossylights now |
| Chaser | A list of steps that a desk plays one after the other. Bossylights calls it a Sequence |
| Clash | Two fixtures that use the same channel address. The engine refuses it with Overlaps |
| Client | A program that connects to the engine, such as the UI |
| Cold start | The first start of a program after the computer starts, when no data of the program is in the memory |
| Console | A lighting desk as hardware, with its own keys and faders |
| Constraint | A limit that each design must obey. It has no row of its own in the design matrix |
| Contract suite | One table of tests that runs against each engine behind the engine port. Each engine must give the same frame bytes (`contract/`) |
| Control character | A text character that you cannot see, such as a new line or a tab |
| Cue | A saved state of the lights that a desk can play |
| Cue Stack | The MagicQ list of cues that play one after the other |
| Dark value | The value of a channel at which it gives no light. The fixture data gives this value |
| DBO | Dead blackout on MagicQ: a key that makes all lights dark immediately |
| DDP | A network protocol that sends channel values to LED strips (for example WLED) as one stream |
| Design matrix | A table that shows which part of the design satisfies which requirement (FR). It comes from axiomatic design |
| Design range | The values that are good enough for one requirement, such as "60 s or less". You confirm each range or change it |
| Dimmer | The channel for the intensity of a light |
| DMX | The usual signal for stage lights: up to 512 channel values on one cable |
| DMX USB Pro | A USB device from Enttec that sends DMX on one cable. It sends the last frame again and again until a new frame comes |
| Drawer | A side panel in the app that lists the controls that you can add |
| EFX | A QLC+ function that moves lights in a shape, such as a circle |
| Encoder | A knob that turns with no end stop |
| Engine port | The one way to the engine: requests go in, replies and pictures come out, in order. The UI uses only the port. The Rust engine and the in-browser engine are behind it (`docs/design/port.md`) |
| Executor | A grandMA3 control: a fader or a key on a page that plays one sequence |
| Fade | A smooth change from one value to a different value, over a time |
| Fader | A slide control for a level |
| Flash | A look that plays only while you push its pad. The release ends it |
| Flow layout | A layout in which the controls fill the screen in order, line after line, with no fixed positions |
| FR | Functional requirement: one function that the design must do. Each FR has one row in the design matrix |
| Frame | One full set of channel values that the engine sends to one output at one time |
| Frame bytes | The values of all channels in one frame, after the Mixer, Master and Blackout. The outputs send these bytes. Each picture carries all of them |
| Frame view | The part of the screen that shows the frame bytes. It shows one cell for each channel, and shows each channel that is not at 0 as text |
| FX | MagicQ effects that change values over time, such as a circle or a chase |
| GDTF | An open file format for fixture definitions. GDTF Share is its library on the internet |
| Generation | A number that increases each time the engine uses a play slot again. With it, an old release cannot stop a newer play |
| Grand Master | The master level on other desks. Bossylights calls it Master |
| grandMA3 | A lighting desk from MA Lighting. grandMA3 onPC is the version for a usual computer |
| Group | A list of fixtures, in an order, with a name. A look can use the group and its order |
| Hash | A short number that a program calculates from a large set of data. When the data does not change, the hash does not change |
| Haze | A machine that makes a thin smoke, so that the light beams show |
| Health | Messages from the engine about the state of each output: it works, it is lost, or it is back |
| HID | Human Interface Device: a USB input device, such as a keyboard or a game controller |
| Hold | A channel value that the operator keeps by hand until the release |
| HTP | Highest takes precedence: when two values want one channel, the higher value wins |
| Human threshold | A limit of the human senses or attention, from a standard or from research. Example: people see a light that is 45 ms late |
| Identify | A function that sets one fixture to full intensity and colour, so that you can find it in the room. No other channel changes |
| Idle | The engine runs, but no look plays and no hold is active |
| In-browser engine | The engine core, compiled to WebAssembly, that runs in the web page with no engine process. It gets the time from the page |
| IDN | ILDA Digital Network: the ILDA protocol suite that sends laser frames over UDP. IDN-Hello finds units, IDN-Stream carries the points. The rig server simulates one unit, port 7255 |
| ILDA file | A `.ild` file of laser frames in the ILDA image data transfer format |
| Indifferent | Kano class: users do not care if it is there or not |
| Intensity | How bright a light is |
| Kano | A method that sorts requirements by their effect on the satisfaction of the user. The classes are must-be, one-dimensional, attractive, indifferent and reverse. ![Kano classes](docs/images/glossary/kano.svg) |
| Kill | A sudden stop of a process by the operating system. The process cannot save its data first |
| Kit | The set of UI parts, such as buttons and faders, that all screens use |
| Lab | Short name for the Theory Lab: a simulation of the engine in JavaScript, in `theorylab/`. We use it to test design ideas |
| Laser frame | One picture of a scanning laser: a list of points with x, y and red, green and blue power. The laser draws it again and again until the next frame comes |
| Laser scene | A named laser animation that makes one laser frame for each point in time. `laser-scenes.mjs` has 10. The IDN sender sends them, and the stage laser plays them when no IDN source sends |
| LED Matrix | The four LED strips on the garage ceiling as one surface: 4 lines of 80 RGBW pixels, line 1 at the front |
| Live state | The values of a show that change while it plays: the looks that play, holds, Master, Blackout and the beat position |
| Lock | A desk state that stops changes to what a press does. Bossylights has no Lock (principle P6) |
| LTP | Latest takes precedence: when two values want one channel, the latest value wins |
| Marker | A raw hold on channel 512 that the contract suite sends after its commands. A picture that shows the marker includes all commands before it |
| Show | The project file: patch, looks, songs, controls and outputs. Opening a show changes no light |
| Song | One piece of music in a show, with its own timeline |
| Playhead | The current time in a song. When it reaches an item, that item starts |
| Eager | An alignment setting: the item starts at the press, plays faster until the next beat, then it is on the beat |
| Late | An alignment setting: the item starts at the press, its first beat is longer, and the second beat is on the beat |
| Functional requirement | What the operator does and sees. It has no numbers |
| Non-functional requirement | How fast, how big or how robust. The design lead sets it |
| Macro channel | A channel that starts a function inside the fixture, such as an automatic program |
| MagicQ | A lighting desk program from ChamSys |
| Map | A link from a physical control, such as a MIDI pad or fader, to a show action |
| Merge | The operation that makes one value for each channel from the values of all sources |
| MiB | 1 048 576 bytes |
| MIDI | A standard for messages from music hardware, such as keys, pads and faders. It has 16 channels and values from 0 to 127 |
| Mode | One channel layout of a fixture. A fixture file can have many modes. Other desks also use the word for a state of the desk, such as Design mode |
| Must-be | Kano class: users expect it. When it is not there, they are not satisfied. When it is there, they do not praise it |
| Node | A network device that changes network data into DMX for the lights |
| One-dimensional | Kano class: more of it gives more satisfaction, and less of it gives less satisfaction |
| Oops | The grandMA3 name for its Undo list |
| OSC | Open Sound Control: a network message format for music and show control |
| Output thread | The part of the engine that sends the frames. It must not wait for other parts (block or lock), and must not ask for new memory (allocate) |
| p95 | "95 out of 100 are better than this" |
| Pad | A button in the app or on a MIDI controller. Usually it plays a look |
| Palette | A saved value, such as a colour or a position, that cues use by reference. A change to the palette changes each cue that uses it |
| Pan | The horizontal turn of a moving light |
| Par | Place: the reference desk and Bossylights do this equally well |
| Patch | The list that gives each fixture its universe and address. To patch a fixture is to put it in this list. Unpatch removes it |
| Pattern | The engine name of a Wave: a look that moves values across the fixtures of a group, in the group order |
| Period | The time between two frames of one output. At 44 Hz, one period is 22.7 ms |
| Phase 0 | The first part of the design matrix work: the list of requirements and a design range for each |
| Physical control | A key, pad, fader or pedal on hardware, not on the screen |
| Pickup | A rule for a fader without a motor. The fader changes the show value only after it reaches or crosses that value, so the light does not jump. ![Pickup](docs/images/glossary/pickup.svg) |
| Picture | The state message that the engine sends to the UI, so that the UI can show the show state |
| Place | How a reference desk compares with Bossylights for one requirement: ahead, par or behind. A dot means that the desk does not have the function |
| Playback | A fader or a key that plays a look or a list of cues |
| PlayId | The name of one play in the engine: its slot and its generation |
| Playwright | A tool that controls a web browser to test the UI |
| Preset | A saved value, such as a colour or a position, that cues use by reference. grandMA3 uses this word |
| Property test | A test that tries many generated inputs and checks one rule for all of them |
| QLC+ | A free lighting desk program. QLC+ 5 is its new version |
| Rank | One of three levels in the Mixer: Manual, Show and Autopilot. Manual wins over Show, and Show wins over Autopilot |
| Rate | The number of frames that one output sends each second (Hz). Each output has its own rate |
| Redo | Do again an action that Undo removed. A new change clears the Redo list |
| Reference desk | One of the three lighting desks that we compare with Bossylights: QLC+ 5, grandMA3 onPC and MagicQ |
| Reference model | A simple model of the engine that gives the expected bytes. Tests compare the real engine with it |
| Refusal | The answer of the engine when it does not do a command. It gives one reason, and nothing changes |
| Reverse | Kano class: users are less satisfied when it is there |
| sACN | A network protocol that sends DMX universes over Ethernet (E1.31) |
| Scene | The QLC+ name of a saved set of channel values. Bossylights calls it a Step |
| Shell | The desktop program (Tauri) that shows the UI in a window. It does not stop the engine |
| Shutter | The part of a light that opens and closes the beam |
| Slice model | The output that every engine must show after a list of slice commands. The latest pad press wins, Master scales with one rounding, and Blackout is dark. `contract/slice.mjs` and `crates/browser-engine/tests/slice.rs` |
| Simulation | The harness that runs the real core from a seed: a script of commands, times and faults, a simulated clock, and the invariants of `model/Slice.tla` as checks after each tick. `crates/simulation`, its files in `target/simulation/`. It is not the Theory Lab |
| Runner | One way that the simulation plays a script on the real code. Runner 1: the in-browser engine, native. Runner 2: its WebAssembly build, which must give the trace of runner 1 |
| Slider | The QLC+ name of a fader |
| Slot | One numbered position: an address in a universe, or a position in a table of the engine |
| Snapshot | The state of all values at one moment. The screen and the wire use the same snapshot |
| Soak test | A long test on the real rig, for example 6 hours, that finds faults that occur only rarely |
| Source (Lab) | What gives the Lab stage its DMX bytes: the Lab show, or one desk page of the bake-off |
| Spec | A written rule of how Bossylights must work: an owner rule, a design document, a constant in the code or an issue text |
| Stage (Lab) | The 3D garage in the Theory Lab. It draws the bytes of the selected source with haze and beams. Made from `research/rig-viz` |
| Strobe | A channel that makes the light flash quickly |
| Sync | An order to the operating system to write all data to the disk now |
| Table test | A test that checks a list of inputs, each with the result that it expects |
| Tap tempo | You tap a key on each beat, and the desk calculates the tempo |
| Test output | A function on other desks that sends raw values to a fixture to test it. Bossylights does not have it (C7) |
| Test point | One case that a test checks: an input and the result that it expects |
| Theory Lab desk | One desk page of the #386 bake-off (Fable or Gemini) inside the Lab. It sends its DMX to the Lab stage |
| Theory Lab | A simulation of the engine in JavaScript, in `theorylab/`. We use it to test design ideas |
| Tie | Two values with the same rank that start at the same time. Decision D3 says which one wins |
| Tilt | The vertical turn of a moving light |
| Touch target | The area of a control that operates on a touch or a click. It must be at least 44 by 44 px |
| UI | The screens of the app |
| Undo item | One complete operator action. One Undo removes one Undo item |
| UTF-8 | The usual method to store text as bytes |
| WebAssembly | A format of compiled code that a web browser can run. The in-browser engine is the Rust engine core in this format |
| Widget | A control on the screen, such as a button or a slider. The DMX USB Pro widget is a device |
| Wire | The bytes that really go out on an output. "On the wire" means what the lights receive |
| WLED | Free software for LED strips. It can receive DDP |
| XY | One control for two values, such as pan and tilt |

## Evidence words

The words of the raw evidence in `docs/design/axiomatic/evidence/`. Many are names of functions of other desks.

<details>
<summary>210 words</summary>

| Term | Plain meaning |
|---|---|
| Garage scene | the 3D model of the owner's garage rig in `research/rig-viz`. It shows the lights from the channel values. |
| activation threshold | The fader level above which a playback becomes active. |
| allocation | One request by the program for new memory. |
| archive | A set of older show file copies that the operator can restore. |
| assertion | A line in a test that makes sure that a value is correct. |
| atomic | An operation that changes all items or no item, never only a part. |
| attribute | One property of a fixture that the desk controls, for example dimmer, pan or colour. |
| auto backup | A copy of the show that MagicQ writes without a command from the operator. |
| Auto Detect | A QLC+ option that maps the next input that arrives to the widget. |
| Automation | A MagicQ map from an input event to a show function. |
| autosave | A save that the desk or the engine does by itself, after a change or at a set interval. |
| backup | An additional copy of the show file that the desk keeps, so that the operator can load an earlier state. |
| batch | A group of actions that undo and redo handle as one item. |
| bench pad | A pad on the lab bench page. |
| binding | The link between a look and the lights of a group, in their order. |
| Black | The grandMA3 function that holds a master at zero while the operator pushes its key. |
| Blind | A mode where programmer changes do not go to the output. |
| Blind mode | A mode where an edit does not go to the output. |
| bounce | A second tap that comes too fast, less than 200 ms after the first; the engine ignores it. |
| boundary | The exact time of a beat or a bar. |
| BPM | Beats per minute: the number of beats in one minute. |
| break | The low signal at the start of a DMX frame. |
| broadcast | Network data sent to all receivers on the network. |
| catch | To take control of a value with a physical fader, as in pickup. |
| catch up | A slider option that ignores a hardware fader until it comes near the slider value. |
| CC | A MIDI control change message, with a number and a 7 bit value. |
| channel damping | A delay that smooths fast changes of a channel value. |
| chase | A Cue Stack that steps through its cues at a speed. |
| chunk | One part of a large message that the engine sends in many parts. |
| clean frame | A frame that an output sends with no error. |
| cold file cache | A state where the computer has not yet kept the files in memory, so the first read is slow. |
| Collection | A QLC+ function that starts a list of other functions together. |
| command line | The text field where the operator types commands and the desk shows errors. |
| compile | To change a saved look into a plan that the engine can play. |
| core timer | The QLC+ clock that makes one frame for all universes at each tick. |
| crossfader | A fader that the operator moves to run a fade by hand. |
| crossing | The moment when the clock goes past a beat or bar boundary. |
| cutoff | The last time at which a press can change the next frame. |
| cutover | The change from an old set of output routes to a new set, or the stop of all outputs, with no gap. |
| debounce | A wait after a change before the engine starts a save, so that many changes become one save. |
| debug build | A version of the program that the compiler makes without speed improvements, for tests. |
| Design mode | The QLC+ mode where the operator edits the project. |
| desk lock | A grandMA3 state that blocks input from keys and faders. |
| detach | To remove the map from a key or an input source to a widget. |
| DMX Dump | A QLC+ tool that makes a Scene from the current output values. |
| DMX-key | A small grandMA3 USB device that unlocks parameters for onPC and gives one DMX output. |
| e2e | A test that starts the real app and uses it as a person does. |
| EFX head list | The list of cells that an EFX moves, with an index for each. |
| end-to-end test | A test that starts the real app and uses it as a user does. |
| enum | A data type that has a fixed list of possible values. |
| error band | The largest difference between the value that you expect and the value that the engine sends. |
| Execute Window | A MagicQ window with a grid of controls that the operator arranges. |
| fade out | The time for HTP channels to go to zero when a function stops. |
| Failure Mode | A DMX port setting that tells how long the port keeps the last output after a software crash. |
| feed | A source of tempo from outside, for example VirtualDJ or audio. |
| fine fader | A fader that moves through a small part of the range for more exact control. |
| fixture definition | The QLC+ file that describes a fixture. |
| fixture group | A named set of fixtures on a grid of cells. |
| flash button | A button that sets a playback to full only while the operator holds it. |
| follower | A channel that follows Master or Blackout and moves toward its dark value. |
| frame period | The time from one frame to the next frame. |
| frame rate | The number of frames that an output sends each second. |
| function | In QLC+, one item of content that can run, such as a Scene, Chaser or EFX. |
| Function Manager | The QLC+ list of all functions in a project. |
| garage pad | A pad on the lab garage show page. |
| generic dimmer | A QLC+ fixture with only dimmer channels, used when a definition is missing. |
| group master | A master that scales the intensity of the fixtures in one group. |
| head | The MagicQ word for one fixture in the patch. |
| header | The first bytes of a packet that tell the receiver about the data that follows. |
| health grid | The time step, 500 ms, at which the engine records the health of each output. |
| Highest | A channel rule: at equal rank, the value that is farthest from dark wins. |
| Highlight | A temporary function that sets the selected fixtures to bright values, so that the operator can find them. |
| hot takeover | A function where a second console sends the output when the first console stops. |
| hotplug | The connection or disconnection of a device while the computer runs. |
| in progress | Started, but not yet complete. |
| input profile | A QLC+ file that names the controls of an external input device. |
| Intensity Master | A Cue Stack that scales the intensity of one Group of channels. |
| inventory row | A row in the Theory Lab list that names one capability and its status. |
| jitter | The difference between the planned time and the real time of a wake. |
| jump channel | A channel that cannot fade. It goes to its new value in one step. |
| keeper | The engine part that writes the show file to the disk after each change. |
| keyword | A word that the grandMA3 command line knows as a command, for example Store or Off. |
| lane | The engine part that sends the frames of one output on its own thread. In the lab, one Run panel row for one play. |
| lapse | The time after which the engine forgets old taps. |
| latch | A state that stays on after a press, until a second press or a command releases it. |
| latency | The time between a send and the arrival of the data. |
| Latest | A channel rule: at equal rank, the value with the latest start wins. |
| Layout | A grandMA3 view where the operator puts fixtures and pool objects at free positions, or a recorded arrangement of windows. |
| Learn | A mode where the next press on a physical control makes a map and does not fire an action. |
| life machine | The engine states from start to end: Running, OutputsStopped, Ended and TickFailed. |
| Limit | A Grand Master mode that does not let a value go above the Grand Master level. |
| Live Edit | A QLC+ 4 tool that changes a function during Operate mode. |
| Live Patch | A patch mode that changes addresses while the show runs, but cannot add or remove fixtures. |
| Locate | A function that sets a head to a known state: open shutter, full dimmer, centre position. |
| locator | A small file that tells the engine which show file to open at start. |
| look graph | All saved looks and the links between them, for example a sequence that uses a step. |
| Look Stack | The lab view that shows each offer for a channel and which one wins. |
| macro | A recorded list of commands that the desk runs in sequence when one button is pressed. |
| mark after break | The high signal after the break in a DMX frame. |
| Master React | A fixture setting that tells which masters change the fixture: None, Group or Grand. |
| MIDI Learn | A mode that assigns the next received MIDI message to the selected control. |
| mock frame | A frame that a test catches in place of a real output. |
| modifier | A QLC+ curve that changes a channel value after the Grand Master. |
| modifier slot | One of eight levels that scale a follower channel. Slot 0 is Master and slot 1 is Blackout. |
| momentary | A button that works only while the operator holds it. |
| Monitoring | A button state that shows its function runs because another widget started it. |
| morph | A MagicQ change of the head type of patched heads. |
| motor fader | A hardware fader that a motor moves to show the current value. |
| motorised fader | A fader with a motor that moves it to the current level. |
| motorized fader | A fader with a motor that moves it to the value of the show. |
| offer | A value that a source gives for a channel before the Mixer selects the winner. |
| on the wire | In the bytes that the engine sends to an output. |
| Operate mode | The QLC+ mode for a show, where the operator plays content and cannot edit the project. |
| operator | The person who controls the lights at the desk during a show. |
| output patch | The link from a QLC+ universe to one output plugin and line. |
| overlap | Two fixtures that use one or more of the same DMX addresses. |
| override | A value that wins for a time over the normal value, and goes away when the function stops. |
| packet | One network message that carries output bytes, for example in DDP. |
| page | One screen of widgets on the console. |
| parameter | One controllable value of a fixture; onPC limits the number of these values. |
| payload | The data inside a message or a file, without its wrapper. |
| personality | The MagicQ file that describes the channels and modes of a head type. |
| phase | The position inside the current beat. |
| phaser | The grandMA3 effect engine that moves values in a pattern over time. |
| pick-up | A rule that a physical fader has no effect until its position gets to the current value. |
| pixel | One small light of a strip that the engine controls on its own. |
| plan | The compiled form of a look that the engine can play without more work. |
| planted break | A bug put into the code on purpose, to show that a test finds it. |
| play | One look that runs now on the lights, with its own slot and rank. |
| plugin | A QLC+ part that connects the engine to one kind of input or output. |
| pool object | A stored item in a numbered list of the desk, for example a preset, a group or a macro. |
| pop-up | A small window that opens on the screen and asks the operator for a decision. |
| prefix | The first letters of a word. |
| previsualisation | A 3D view of the rig on a screen, without real lights. |
| priority | A rank that decides which source wins when two sources set the same channel. |
| priority layer | A rank above HTP and LTP that lets one source win over the others. |
| probe | A target for Identify that gives a mode and an address before the fixture is in the patch. |
| process | One program that runs on the computer with its own memory. |
| programmer | The work area of the desk that holds the values that the operator sets now, before the operator records them. |
| programming | The cues, palettes and other content that the operator recorded. |
| project | One QLC+ show file with its fixtures, functions and Virtual Console. |
| quantise | To move a start to the next beat or bar. |
| quantised start | A start that waits for the next beat or bar. |
| queue | The list of commands that wait for the engine to do them, in their order. |
| RDM | Remote Device Management: a protocol that lets the desk talk to fixtures on the DMX line. |
| Reduce | A Grand Master mode that multiplies each value by the Grand Master level. |
| refresh | A new send of the same values so that the receiver keeps them. |
| refresh rate | How many times each second the desk sends the full set of channel values. |
| Relative input | An input mode where each value moves the widget from its current position. |
| release time | The time in which a playback fades out when it ends. |
| remote input | A line that connects an outside signal (MIDI, DMX or DC) to a desk action. |
| rename | To give a new name to a fixture or a show. |
| resolution | The number of bits that hold one value. |
| rest | The output values when no look plays and no hold is set. |
| retransmission | A data packet that the network sends again because the first one did not arrive. |
| Reveal | An end rule: a stopped Show or Autopilot play goes away and shows the lower source. |
| reverse dimmer | A dimmer channel that is dark at 255 and gives full light at 0. |
| revision | One saved state of the look graph after an edit. |
| RGB Matrix | A QLC+ function that plays colour patterns on a grid of cells. |
| rounding | The change of a result with a fraction to the nearest whole number. |
| run | A sequence of channels, one after the other, that the engine sends as one block. |
| runtime | The time while the engine runs, after the start. |
| Save as | The command that writes the show to a new file and then continues to save there. |
| scenario | One test case that plays a set of commands and examines the bytes on the wire. |
| scrub | A fast move of the show time to another point, forward or back. |
| seek | A jump of the show time or the lab clock to a selected point. |
| session | A group of grandMA3 devices on the network that share one show. |
| Show Manager | The QLC+ timeline where functions run at set times. |
| Simple Desk | A QLC+ screen with one fader for each DMX channel. |
| slot time | The time that one DMX channel value takes on the line. |
| snap | An option that moves a widget to the nearest grid point. |
| snapshot time travel | A Lab feature that keeps old copies of the state, so the user can go back to them. |
| soak | A long test run that shows if a desk stays stable and correct for many hours. |
| soft button | A button on the screen or console whose function changes with the window. |
| Solo Frame | A Virtual Console frame where a start of one function stops the other functions of the frame. |
| speed master | A master that sets the speed of the chases and effects that follow it, in beats per minute. |
| stall | A time when an output thread does not run and frames become late. |
| station | One grandMA3 device in a session, for example a console or an onPC computer. |
| Stay | An end rule: a stopped Show or Autopilot play keeps its values. |
| stepped clock | A test clock that moves forward only when the test tells it to. |
| store | The desk action that saves the programmer values into a cue, a preset or a group. |
| Sub Master | A master fader that scales the HTP output of the playbacks. |
| Submaster | A slider that scales the level of the widgets in its frame. |
| symptom | What a user sees when something is wrong. |
| tap | A press that you make on the beat to set the tempo. |
| Tap to Time | A button that the operator taps to set a speed from the time between taps. |
| Tardis | The QLC+ 5 change history that undo and redo use. |
| temp file | A file that holds data only until the final file is ready. |
| thread | One part of a program that runs at the same time as other parts. |
| threshold | The value that an input must reach before an action starts or stops. |
| tick | One step of the engine or lab clock, when the program reads commands and calculates the next channel values. |
| tick thread | The engine thread that does the tick. |
| timecode | A time signal that starts show actions at set times. |
| timeline | The ordered list of lab snapshots that the user can move through. |
| timeout | The time after which the desk stops an action or declares a connection lost. |
| toast | A short message that shows for a short time in the window and then goes away. |
| toggle | A button mode where one press starts the function and the next press stops it. |
| touch minimum | The smallest size of a control that a finger must press, 44 px. |
| tray | The small icon area of the operating system that gives control of an app with no window. |
| typo | A wrong letter, a missing letter or an extra letter in a word that the user types. |
| Undo | A command that cancels the last change and goes back to the state before it. |
| unicast | Network data that goes to one receiver only. |
| unpatched | A head in the show that has no output address. |
| VC | Short for Virtual Console. |
| view | A stored arrangement of windows on the screen. |
| Virtual Console | The QLC+ screen where the operator puts buttons, sliders and other controls for a show. |
| wake | One time that an engine thread starts to do its work, for example to send frames. |
| wing | An extra hardware panel with playbacks or executors that connects to a console or to onPC. |
| World master | A master that limits the intensity of the fixtures in one world. |
| Z-index | A number that sets which widget shows on top when widgets overlap. |

</details>
