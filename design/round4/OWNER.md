# What the owner decided

The rules that are true now, from the words of the owner. Old rules that he replaced and orders that are finished are not here: `git log -- design/round4/OWNER.md` has them. When this page and `BEHAVIOR.md` disagree, this page wins.

## Now in work

**Recording of a DJ set** (t158, design in `RECORDING.md`). "One song is always the "master" and recording goes into that. Of course it won't be perfect, that's fine. That's why it should be possible to manually adapt it."
- He turns Record live on 1 time and busks through 3 or 4 mixed songs. Each song gets what he played during it, and plays it again in any other set. He corrects it by hand, and he busks on top of it.
- The pattern is his fork of QLC+ (`../qlcplus`, read only).

**The contents of a cue** (t161 in the mockup, then t160 in the desk). "It needs to be very visible, which fixtures in the cue are affected by what. E.g. fix values, or fx." "Important is that it's clear what's in the cue and it's easy to edit it." "We have to strike a balance between precision and clarity. Think about fluid keyboard controls as well."
- Each cue shows which fixtures it has, and for each set of fixtures its values or its FX. 1 cue can have several sets, each with its own FX.
- A cue can contain cue stacks. He drags a cue stack from the Library onto the cue. The own values of the cue win, and a change of the cue stack changes each cue that contains it.
- He selects a cue stack in the Library and presses E to edit it, in Programmer and in Show (t187). "I should be able to edit a cue stack, e.g. select it and press E for edit."
- He saw Table and Sentences in the mockup: "It's too clunky and finicky." "It won't scale well, e.g. if we would have 100 intensity functions." Both are out. The next version is 1 simple one (t183): the cue stack shows large lines, and he edits in the Programmer. He said yes on 31 December 2026: the real desk gets the form of the mockup (t160).

**How a cue stack goes on.** "If it auto advances, or manual and which order e.g. once, or if it's at the end the first comes again, or reverse e.g. if it's at the end it steps back or random order." "It's fine to have the order stuff in the button." "It means the same stack can be used in different ways, that's good."
- Advance (Automatic or Go) and Order (Loop, Once, Ping-pong, Random) belong to the button, or to the cue that contains the cue stack. So 2 buttons can play 1 cue stack in different ways. Order also works with Go.
- Today both belong to the cue stack, and Order works only when all cues go on by themselves.

**Tracking** (2 January 2027: "Add tracking for the cues then, but have also the cue only option"; t336 the engine, t337 the window).
- A cue stores only what changes. A value stays on in the next cues of the cue stack until a later cue changes it or releases it.
- **Cue only** is the other option when he records or changes a cue: the change is in this cue only, and the next cue looks the same as before.
- The lead decided the details (D3): the order in the list counts and not the order in which the cues play, so a cue always looks the same. Cue 1 takes nothing from the last cue, also with Loop. Tracking is selected at the start.

**Auto-DJ** (approved in the mockup on 31 December 2026: "implement it"; t180 the engine, t181 the window). "It's a set of rules and if they match, they can select some cues that are assigned to the rules."
- He makes a rule visually: IN DROP or IN BUILDUP with a list of cues to choose from, FROM BUILDUP TO DROP, IN BUILDUP BEFORE DROP. Sliders limit a rule in bars: IN BUILDUP 4 BARS BEFORE DROP, IN DROP 2 BARS (the first 2 bars).
- "It needs to be dead simple to use, but also very expressive. Maybe with a node based editor, like e.g. the I/O module has a bit, or like the Engine page. Keep it cool, keep it powerful. Make it a bit library based, we might use these nodes and visual language and expression also in other places."
- Nothing specific for Haze: the rules have only cue stacks.
- **A song with own cues** (1 January 2027, he accepted the recommendation of the lead): while Auto-DJ is on, the rules also play in this song, in each bar in which no own cue of the song plays. An own cue wins. The rig does not go dark: an own cue that sets no intensity, for example with only a movement, does not stop the rules. This replaces the rule of the mockup, where a song with own cues gets no rule.
- Off and On are 2 words beside each other, and the filled one is the state now. While Auto-DJ is off, the screen says nothing about it. No text says that something "gives light": the desk plays cue stacks.
- "Auto-DJ has to be tested by Codex as well, also make sure it works in an empty show and add an item to the Guides."
- The Programmer screen has the Library, collapsed at the left.

**A test with VirtualDJ:** record busking with MIDI over 3 or 4 mixed songs, correct the recording, play the songs in another order with PERFORM and busk on top, change the analysis of some songs and check them with VirtualDJ.

## How he works with the desk

- **No fixed order.** "There is not a fixed flow how someone starts with the empty application. Each of these features need to be usable and sensible, pretty independent of each other." Each part is complete with an empty show. Nothing is off or hidden because another part is empty. He makes what is missing in 1 press, or leaves it open, and it works when the missing thing comes.
  - With no fixture he makes pages, cue stacks, cues, palettes and groups. A cue keeps the values for a group, and the fixtures that he adds later take what they can do.
  - With no show he checks a controller: he sees each message, tries the LEDs and maps a control.
  - With no output he plans a patch, and the desk warns about nothing.
- **The purpose of the Programmer:** "group fixtures, configure them into cues, build up cue stacks." The widget Cue stack is there too.
- **1 screen, 1 job.** Patch shows the output of a universe, and I/O sets it. I/O has no Create fixture and no test of channels.
- **He sees the real thing:** gobo, prism, focus, zoom, iris, frost, beam, cable, colour and movement.
- **He selects by name or picture.** A slider is only for an amount. A channel with ranges (colour wheel, gobo, prism, shutter, programs) shows its ranges, and a slider only inside a range that has an amount.
- **He drags from the Library** onto a page, a phase, the timeline, a pad or a truss, or he selects the place and presses Enter. A wrong place says why.
- **Files and folders:** "wherever there's a path or file input, it needs to open an OS native file/folder selector." No field takes a typed path. The screen shows the name, and the tooltip shows the path. A drag from the Finder does the same.
- **Keys:** "mockup is the goal!!!" Space is Go, and Play with a Timeline on the screen. Command B is Blackout. `BEHAVIOR.md` has the others.

## Widgets on a grid

"Don't hardcode any pixel width! Each screen has a grid and the grid can be changed (eg more fine grained). People can adjust every element then." "Like eg iPhone widgets." "The whole UI should be built like that."
- Each screen is a grid that fills the window, and everything on it is a widget with a place and a smallest size. He can change the number of columns and rows.
- The dock at the bottom is the same on each screen and is a grid too. Blackout cannot be removed.
- **Edit screen** is 1 mode: drag, size, remove, + for the list of widgets. Outside of it, he drags the border between 2 widgets and collapses a widget at the side.
- A widget adapts to its size. No width in pixels: use the cells of the grid, fr, %, ch, rem and container units.
- **Test of the idea:** he builds the Patch screen of QLC+ from an empty screen with the mouse, on a grid of 12 x 8 and on one of 24 x 16.

## The screens

- **The words:** "dont use the term "Layout" for the different screens. Lets call them official "Screen"." "Within a screen some elements have pages." So Show, Programmer, Patch, I/O, Stage, Song and the others are screens. A page is a part of an element on a screen, for example a page of buttons. No text says "layout".
- **Patch:** "Fixture library left and collapsable, dmx matches middle, details tight. Just do the same overall layout like qlcplus."
- **A tap on a button with several cues** (1 January 2027, he accepted the recommendation of the lead): nothing changes. With Press Hybrid a second tap stops the cue stack, and with Press Go it starts the next cue.
- **Show:** each button shows its light in a small picture, and it moves only while it plays or under the mouse. The name is easy to read from 1 m. A button has a size in cells. A right press selects a button and shows its light in Preview, and the DMX output does not change. Running shows the level, the cue, the time to the next cue, the fixtures and what overrides them.
- **I/O:** inputs, wide universes, outputs, narrow details. The widgets Controller and Library are collapsed at the start, and the action "Map controls" opens and closes both.
  - **Found on the network:** only devices that are not in use, also several of 1 kind.
  - **A WLED device gives its own panel** (1 January 2027): "Can we get the panel config and stuff from an WLED endpoint? Autodetect?" and "If someone add ddp, it could eg scan the network and offer to create a fixture or something, right?" The desk reads the columns, the rows and RGB or RGBW from the device. When he adds the device, the desk offers the pixel panel that fits. He makes the output, the panel and the connection with 1 press. This is the exception to the rule that I/O has no Create fixture.
  - **Controllers:** found, then a profile, then in use. The desk proposes the profile that fits the name of the port. He can select another one, "Generic MIDI", or a file. Several controllers work at the same time, also 2 of the same kind. An unplugged controller keeps its mappings.
- **Song:** the songs are in a column at the left that collapses. The timeline has the full width beside it and 20 to 25 % of the height, and the work is below it.
- **The colours of the waveform** (31 December 2026): "I have another change for the Song view, especially the waveform: how hard would it be to have a colorful waveform with colors for the different stems? [...] or also e.g. a frequency analysis, so that we see if there's bass and so on? Just check what's in the json already and then let's show that." The analysis has the level of 5 stems in each bar and no spectrum, so the waveform shows the stems.
- **Stage:** the room in the middle, fixtures with no place at the left, narrow details at the right. A press on a point in the room moves the selected heads there.
- **FX, with the scripts of his QLC+ fork:** a large moving preview on the shape of the real group, as in QLC+. All parameters of an HUE Matrix are there. An FX works on 1 fixture, several, or a group, and on any combination of channels: colour, white, amber, UV, lime, dimmer, strobe, zoom and others.
- **Engine:** the picture of the architecture with live data: load, state and what flows now. A press on a part shows its times, messages and errors.
- **Doctor:** what is wrong, why, and 1 button that shows the place. Only severe things, else 1 line "OK".
- **Later, an idea:** a DMX view of all universes, as its own widget.

## Changes, Accept and Reject

- Each change happens at once, and Undo takes it back. No action asks before it happens.
- "Let's use the accept/reject sparingly", "only for breaking and severe things": the address, mode or type of a fixture, the shape of a panel, a removed thing that others use, a universe that loses or changes its output, a palette with new values that several cue stacks use. 1 function decides what is severe.

## A new show and the guides

- "If you have a fresh show, to help you create, but it can also be skipped." A fresh show opens with the start view. Skip or Escape shows the empty desk, and the guide does not come back in this show.
- A guide marks the next control in the real desk, and he presses it. What he makes is real work in his show. The steps are data.
- They are called **Guides**, not tours. A name says the task, and never starts with "I have" or "I want". The names of now: "Patch your first fixture", "Program without fixtures", "Connect outputs and controllers", "Program a song", "Aim a moving head", "Build your own FX", "Open a show or import a patch". (The lead selected them, D3.)
- **No colour palettes in a new show.** While there is none, Palettes has the button "Add 10 colours", 1 step of Undo. The guide has the step "Set up your colours". FX settings always shows some basic colours.

## The words

- **Save, and Record only for a recording** (2 January 2027): "Record is now used for two different things. One of them should be called Save. Eg changes to a cue." "Record is either an ongoing recording of activities or a single item (record) produced during a Record session." So the operator saves values: Save for the changes of a cue, Save as new cue, and Save for palettes, groups, positions and FX (before: Update, Record and Store). Only Record live records, and its result is a take.
- **"Error", never "fault"** (31 December 2026): "I dont like the word "fault". Error is better, or issue, or yeah". Each text on the screen, the glossary, the documents, the cards and the chat say "error".
- "Why do you want to write a little story?" A message on the screen is a few words. No explanation that he does not need for his next press.
- "Why not just have a confirm button, that's it." New, Open and Quit show the button Confirm while something plays or the Programmer has values, and no text. A switch in Settings turns Confirm off or on.
- "What kind of English is that? Can you 'make light'?" An operator sets values and programs fixtures. Use the words of light operators from `GLOSSARY.md`, and the manual of MagicQ for a new one. The part English in ~/.claude/CLAUDE.md is a rule for each text that a person reads.

## The structure

- **The UI is made to change.** "The underlying fabric of the whole UI is adaptable. So that when we discover new ideas and new ways of working, this can be changed and adapted. That's the whole point, why we separate backend from front end and have the API."
  - Things (from the engine), widgets, 1 selection with 1 held thing, 1 table of actions, screens as data. No widget knows another widget, and no code knows the name of a screen. A new widget is 1 file and 1 row.
  - Build nothing for needs that nobody has: no plugin loader and no second language for screens.
- **The engine does not know the UX.** It has no word of the window: no screen, widget, key or colour of a button. The UI has no rule of the show. The engine gets a new command for a thing, and not for a screen.
- **No fixed limits.** "There should be no limit, but eg the engine page and telemetry would show where latency comes from." "Exactly, apply that everywhere." Only what the real world fixes stays a limit, for example 512 channels in a universe.
- "Performance comes from simple functional design with minimizing cpu operations, and stability comes through transparency, showing where latency and load comes from."

## How we work

- **A song with no cues in a mix** (approved on 31 December 2026): the look of the song before stays on until the operator or another song changes it. The rig does not go dark.
- **While he is away** (31 December 2026, for 10 hours): the agents can click Allow when macOS asks if Bossylights may use the microphone or the local network, refuse all other questions of macOS, and stop test programs of this project that an agent left running.
- **The first use comes first** (31 December 2026): "Imagine someone who uses the desk for the first time, that's what we focus on mostly at the beginning." Codex tests until it has the confidence that all features on the screen work, and writes a structured report. "some stuff might be bugs, some might be UX issues and some might be a misunderstanding, so best to categorize it and fix bugs and blatant UX issues."
- **First report and document, then think, then change** (31 December 2026, about the DJ set with VirtualDJ): "please repeat the tests, but the goal is first to report and document and then think about fundamental and how to make FSM and the right changes." An FSM is a finite state machine: a list of states, and which event changes which state. So nobody corrects single errors of the DJ set now. The tests run again, all errors go in 1 document, then 1 design has the states and events of the decks, the song files, PERFORM, Record live and Running, and then the code changes. The purpose: "to make sure that we build a robust, deterministic system" with predictable behavior: the same events in the same order always give the same states and the same DMX values.
- **The source of the tempo** (31 December 2026): "if vdj is connected: vdj, if not aubio". The operator does not select it any more. For the sound: "Why don't you use aubio similar to how the qlcplus fork uses it?" and "For aubio, tune it to be close to VDJ." The BPM of VirtualDJ is the reference. The desk has no beat tracker of its own. aubio is tuned to it: in 90 starts of the 10 songs, the BPM is at most 0.1 from VirtualDJ in 93 % of the time after 8 s.
- **Beat 1 from the sound** (1 January 2027): "if aubio doesn't support detecting beat 1, then lets scrap that idea". The desk does not look for beat 1 in the sound. VirtualDJ gives it, and with another source the operator can set it with the button Beat 1 in Tempo.
- **The BPM tag is no source of the beat grid** (1 January 2027): the owner said yes to "Do you want me to remove the BPM tag as a source of the beat grid?" A tag has only a tempo, and does not say where bar 1 is. The beat grid of a song comes from VirtualDJ, or from the song data: the corrections, and the analysis of Musicky.
- **A list or a table, no sentences** (1 January 2027, about a text that said where the beat grid comes from and its BPM): "I don't like these sentences, better a table or list. Generally not only there." So the window shows facts as names with values, in a list or a table.
- **Nobody uses the app yet.** No work that protects or converts old shows, settings or files, and no old way beside a new one. Tests use the real app.
- **Nothing runs on GitHub** (1 January 2027): "I dont want or need any tests or actions running on Github". GitHub only stores the code. GitHub Actions is off for the repository, and nobody adds a workflow. All tests run on this computer.
