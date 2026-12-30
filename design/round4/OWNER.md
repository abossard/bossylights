# No fixed order: each part is a tool of its own

The owner, 29 December 2026: "Someone might actually start building up the execute page and queues and groups without having any lights patched in, because maybe they have an idea or a concept that they want to prepare for. Another one might be testing a lot of inputs and outputs, mostly working on the input and output area to maybe set up or verify their MIDI or some lights that they just purchased. Whereas others work maybe intensively on the patching, and so there is not a fixed flow how someone starts with the empty application. Each of these features need to be usable and sensible, pretty independent of each other, and make a lot of sense already of each other."

This wins over the mockup. In the mockup of now, Show, groups, palettes and Record need a patched lamp first. That is wrong.

**The rule.** Each part is complete with an empty show. No part is off, hidden or a signpost ("Add fixtures in Patch") because another part is empty. What a part misses, he can make right there in 1 press, or leave open. When the missing thing comes later, all that waits for it works at once, with nothing to do again.

**1. The show with no lamp.** A person prepares an idea at home.
- He makes pages, cue stacks and cues, names them, gives them colours, times and an order, moves them, and plays them: the page, Go, the times and the MIDI lights work.
- He makes groups with a name and no lamp: "Front", "Movers", "LED wall". He selects a group in the Programmer and gives it intensity, colour, position, beam: the cue keeps the light for the group and not for lamps. An empty group shows as a stand-in in the picture of the rig, so he sees his idea.
- Palettes need no lamp.
- Later he patches lamps and puts them into the group: each cue has its light at once. A lamp takes only what it can do.

**2. The devices with no show.** A person checks a new controller, adapter or lamp.
- An input shows each message that comes in, live: which control, which value, what it does now or that it does nothing. He tries the LEDs of the controller. He learns a control for Blackout, a layout, the Grand Master or an empty cell, with no show.
- An output is tried with no patch and no universe set: pick the output, then faders for channels, 1 channel after the other, all at full, a range of channels. So he finds out what a lamp of unknown type does at its address, and if the cable, the adapter and the network work. He sees what arrives and how often.
- From there, 1 press makes a fixture at the channels that he found.

**3. The rig with no device and no show.** A person plans a patch at his table: lamps, addresses, universes, groups, panels, the list, with no output anywhere. The desk says nothing is wrong, because nothing is.

**4. Each part makes sense of the others.** The same groups, palettes, lamps and pages are in reach where he needs them, and can be made there: a new group from the page, a page cell from the Programmer, a line to an output from Patch.

# The fabric: the desk is made to change

The owner, 29 December 2026, after the part above: "The UI is already very adaptive, because the layout can be changed and so on. So what is important is that the underlying fabric of the whole UI is adaptable. So that when we discover new ideas and new ways of working and the whole interlocking of stuff, this can be changed and adapted. That's the whole point, why we separate backend from front end and have the API."

So round 4 of the mockup is the first use of the fabric and not the fabric itself. Build the fabric first, small, and then make each bench only from it. It must cost less code than separate screens.

**5 pieces, and nothing else joins the parts**

1. **Things.** What the desk has: fixture, group, fixture type, universe, output, input, control of a controller, palette, cue, cue stack, cell, page, song. A thing has a kind and an id. The engine owns it.
2. **Parts.** A part shows things: Map, List, Library, Channels, Board, Hand, Palettes, Page, Cue table, Rig, Devices, Messages, Timeline and so on. A part knows only the things that it shows, and never another part. Each part can stand in each layout, at each place, in each size, also 2 times. It works alone with an empty show.
3. **The selection and the held thing.** 1 selection of things for the window, and 1 thing in the hand of the mouse. This is how parts work together: one selects, the others follow; one gives a thing to the hand, another one takes it. A part says which kinds it takes. No part calls another one.
4. **Actions.** 1 table: name, key, the kinds of things that it works on, when it can work and else why not, and the command of the API that it sends. The action line, the keys, the menu, the search and Learn all read this table. A new action is 1 row. Details is the same idea: 1 description of the fields for each kind of thing.
5. **Layouts.** A layout is data: a tree of lines and parts with their sizes, in the show file. Patch, Programmer, I/O, Show, Stage and Song are only layouts that come with the desk. No code knows the name of a layout. The operator makes another way of working by changing the data on the screen.

**The API.** The engine has the rules, the things and the commands, and says why a command is refused. The window has no rule of the show and no copy of one. So another front end, a second window, a controller or a tablet can use the same things and commands. When a bench needs a new command, make it for the thing and not for the screen.

**How to prove that it is adaptable** (the builder of the frame does the first 3, the checker of the remarks does all)
- A layout that nobody planned, for example Page, Map and Messages beside each other, works at once, made on the screen, with no code.
- An action moves to another place, or gets another key, with a change in 1 row.
- Take each part alone into an empty layout with an empty show: it works.
- Count what a new part costs: 1 file for the part and 1 row where the parts are named. If it needs more, the fabric has a hole: repair the hole.
- No file of a part imports another part, and a check in the repository refuses it.

Do not build a system for things that nobody needs yet: no plugin loader, no settings file for the fabric, no second language for layouts. 5 pieces, small, used by everything.

# The engine does not know the user experience

The owner, 29 December 2026: "Make sure that the engine is independent of the user experience, except in case there's a hard blocker. Besides that, you fully update the UI and also implement what you have in the mockup there. It's very important that there's an underlying structure that allows the UI and how the application feels is adaptable."

- **Change the engine only for a hard blocker:** something that no user interface could do with the API of today, whatever it looks like. Write each one down in `harness/out/o37/build4/engine-blockers.md` before you build it: what the operator cannot do, why no UI can solve it, and the smallest change of a thing or a command. The numbered list in an order is a list of candidates and not a list to build: leave out each one that the UI can do with the API of today.
- **No word of a screen in the engine:** no layout name, no zone, no part, no action line, no key, no colour of a button, nothing about how it feels. When the engine has such a thing today and round 4 touches it, it goes to the side of the UI. A layout is data that the engine only stores and does not understand.
- **The other way too:** the UI has no rule of the show.
- A bench that finds a new blocker in the middle adds it to the same file and makes the change in a commit of its own.

# The faults that the operators found last in the mockup

`harness/out/o37/build4/mockup-faults.md`, the parts "mockup 3". The mockup gets repairs for them while the desk is built: look at `git log -- theorylab/src/round4` and at the end of `harness/out/o37/build4/mockup-changes.md` before you build a bench. Do not build these faults into the real desk.

# Plain words on the screen

The owner, 29 December 2026, about the words "Make the light": "What kind of English is that? Can you 'make light'? Is light being 'made'?" It is wrong English. An operator **sets values** (intensity, colour, position) or **programs** fixtures. Do not write "make light", "take light" or "a group has light" on the screen or in the glossary. Write "Set values", "set the values of a group", "the cue stores the values of the group". A lamp gives light, and nothing else does. If you would not hear the words from a light operator, do not use them.
All agents: the part "English" in ~/.claude/CLAUDE.md is a rule of the owner for each text that a person reads.

# The purpose of the Programmer

The owner, 29 December 2026: "The purpose of the programmer is: group fixtures, configure them into cues, build up cue stacks." And: "Yes, to job 4 cue stack also in the programmer." So the layout Programmer also shows the part Cue stack: the operator records a cue, sees it in the table, sets its name, fade and next cue, and records the next one, with no change of layout. It is the same part as in the layout Show, built 1 time.

The words of the mockup were corrected on 29 December (commit ee8c9cca) against the MagicQ manual. Take the words of the screen from the mockup of now: for example "Programmer values" and not "In the hand", "Wait time" and not "After a time", "Create fixture" and not "Make a fixture". The full list with sources: `harness/out/o37/r4/words/words.md`. When you touch a view of the real desk that uses one of these older words, use the better one and change GLOSSARY.md in the same commit: Keep this -> Mark this moment; Light 8 lights -> Turn on 8 fixtures; Changes hands -> 2 cue stacks control the same fixtures; Controls no light -> The Programmer overrides it; Nothing new comes -> No new data; Data old -> Age of the data; Gets its data from / Gives its data to -> Input from / Output to; Goes out -> Outputs; Own window -> Separate window; Waits -> Waiting; strength (of a colour) -> Saturation; Earlier, Later (order of a cue) -> Move up, Move down.

# Patch has the layout of QLC+

The owner, 29 December 2026, in a comment on the mockup: "Fixture library left and collapsable, dmx matches middle, details tight. Just do the same overall layout like qlcplus." So in Patch: the fixture library is on the left and collapses to a narrow strip, the DMX map is in the middle and gets the free space, and Details is narrow on the right. Cmd and K expands the library and goes to its search. In the mockup each panel of a layout can have `fold` (`Panes` in parts.jsx): build it 1 time in the frame, for each side panel of each layout. This wins over the older text "library beside the work, on the right". His checkout of QLC+ is in ~/Desktop/projects/qlcplus (qmlui/qml/fixturesfunctions): read it only.

# The whole UI is made of widgets on a grid (this wins over each older text about layouts, lines, regions and sizes)

The owner, 29 December 2026: "Don't hardcode any pixel width! Each screen has a grid and the grid can be changed (eg more fine grained). People can adjust every element then. Elements on the layout might have a minimum grid they require." And: "Like eg iPhone widgets." And: "The whole UI should be built like that."

- **Each layout is a grid of columns and rows that fills the window.** The operator changes the number of columns and rows of a layout, for example to a finer grid. The widgets then keep their place and size on the screen.
- **Everything on the screen is a widget on this grid:** fixture library, DMX map, patch list, details, rig, channels, selection, Programmer values, palettes, FX, cue stack, page, running, inputs, connections, messages, timeline, songs, Doctor and so on. A widget has a name, a place `[column, row, columns, rows]`, and the smallest number of cells that it needs. This minimum is written 1 time, beside the name of the widget.
- **The bar at the bottom is the dock of an iPhone:** it is the same in each layout, it is a grid too, and Blackout, the layouts, the tempo, Undo, the state of the rig, Stop all, Release and the Grand Master are widgets on it. The operator moves them and changes their size. Blackout cannot be removed. The line of actions is a widget too, and shows the actions of the widget that he used last.
- **Edit layout** is 1 mode for all of it, as on an iPhone: each widget can be dragged, the others make room, a handle changes its size cell by cell, a button removes it, and + opens the list of all widgets, each with a small preview. A size below the minimum is refused where he drags. Undo works. Done ends the mode, and nothing plays by accident while it is on.
- **Outside of that mode** he can drag the border between 2 widgets, also cell by cell, and collapse a widget at the side to a narrow strip. The widgets beside it use the free space.
- **A widget adapts to its size** (container queries): small shows the most important thing, large shows more. It does not know the layout, the window or its neighbours.
- **No width in pixels:** not for a widget, a panel, a column of a table, a button or a field. Use the cells of the grid, and inside a widget fr, %, ch, rem and container units. A line of 1 or 2 pixels and a least size for a finger are no widths of an element. A check of the repository refuses a new width in pixels.
- **The engine only stores the layout** (name, columns, rows, widgets with place). It does not know the names of the widgets.
- **Test of the idea:** he builds the layout Patch of QLC+ (library left, DMX map middle, narrow details right) from an empty layout with the mouse, on a grid of 12 x 8 and on one of 24 x 16.

# Safe editing: show what changes, then accept or reject

The owner, 29 December 2026, about "3 need new settings" and Accept in Patch: "I like it and that changes have to be accepted! This kind of showing what changes and allowing to accept/revert is key for safe editing." And: "there needs to be a reject button too. Where else could this feature be great to e.g. combine complex changes? Think hard and add it there for me to review as well."

- For the real desk now: each place that shows Was and Now for a fixture has Accept **and** Reject, for 1 and for many.
- The larger form (1 list of all changes of the show, changes that wait and go live together, Update that shows each cue before it writes) is in the mockup for the review of the owner. Do **not** build it in the real desk before he says yes. The builder of the frame leaves a place for it: 1 widget more, and the word for it is Changes.

# Patch shows the output of a universe, and I/O sets it

The owner, 29 December 2026: "In the Patch Screen itself, I don't need to be able to SET the output of a universe, it's nice to see in general though." So the DMX map and the patch list only show the output as text beside the universe. Only the widget Connections sets it. (This replaces "a line to an output from Patch" above.)

# I/O and Programmer, the owner on the mockup, 29 December 2026

His words: "I/O: it's a great improvement, you adhered to all my feedback. I like that auto find on the network for e.g. the DDP, keep in mind that we might have multiple WLED devices and there should only show the ones not in use yet. In the I/O, no fixture editing is expected, so the Create Fixture button is misplaced. Also the Previous and Next Channel buttons are somehow irritating to me. If it's just to test, I don't think that's needed in general like that. Not on the output module. We can once do a generic DMX View across all universes, but not here in the I/O. Programmer: generally, prism, focus and gobo should of course show in the preview. If a slider is with categories like e.g. a color wheel or gobos, replace the slider with something to select the category. Same when it has e.g. 10 areas for different things. It's going somewhere, ok! Now only focus on making the mockups better to really showcase my feedback."

- **I/O:** no Create fixture, no Previous and Next channel, no test of channels in I/O. This replaces "devices with no show", point "An output is tried with no patch", for the widgets of I/O. A DMX view of all universes is an idea for later, as a widget of its own.
- **Found on the network:** each device that is not in use yet, also several of 1 kind. A device that is in use is not in this list.
- **Channels with ranges** (colour wheel, gobo, prism, shutter, programs): choose the range by its name, colour or picture. A slider only inside a range that has a real amount (speed, rotation).
- **The picture of the rig** shows gobo, prism, focus, zoom, iris and frost.

**Sparingly.** The owner, later on 29 December 2026: "Let's use the accept/reject sparingly. It should in general be a feature available for all changes (since we support IUndo)." So there is 1 general list of changes with Accept and Reject, from the same document that Undo uses. No action asks or shows a table before it happens. Buttons for it stand only in this list, and in Details for a fixture whose real lamp must be set by hand.

**Only for breaking and severe changes.** The owner, after that: "But let's only apply it for breaking and severe things." So the list holds only changes that break something or that the real rig must follow: address, mode or type of a fixture, the shape of a panel, a removed thing that others use, a universe that loses or changes its output, a palette with new values that several cue stacks use. 1 function decides what is severe. Everything else has only Undo. There is no Draft.

# I/O: the drawing of the controller is not in view at the start

The owner, 29 December 2026, on the early version of the overhaul: "I think we can't show the APC mini like that in I/O. Or at least it needs to be collapsible." So the layout I/O looks again as in the version that he praised: Inputs, wide universes with the names of the fixtures, outputs, narrow details. The widgets Controller and Library are in I/O only as collapsed strips. A press on a strip opens it, and an action "Map controls" of a selected controller opens both together, so that he can drag onto the pads. A second press closes both, and the universes get their width back. (This replaces "the library beside the drawing of the controller" in OVERHAUL.md as the first look of I/O.)
(Done in the mockup on 29 December: the strips and the first look of I/O. Still to do: the action "Map controls" that opens both and closes both.)

# Files and folders: always the selector of the system

The owner, 29 December 2026: "Also wherever there's a path or file input, it needs to open an OS native file/folder selector." So no field on the screen takes a typed path. Each place for a file or a folder is a button that opens the selector of macOS, with the correct kind of file already set, and the folder of last time. After that the screen shows the name of the file, and the full path only in a tooltip.
- Places: Open a show, Save as, a copy of a show, Import and Export of the patch, Add songs (several files), Add folder of songs, a song file that moved ("Find the file"), an FX script, a fixture file, a profile of a controller, a picture or a video for a panel, the folder for recordings and session logs.
- A drag of a file or folder from the Finder onto the widget does the same.
- **Mockup:** a page of claude.ai can open the selector for files (`<input type="file">`, `multiple`, `webkitdirectory` for a folder) but cannot save to the disk. Add songs and Add folder open it and put the names of the chosen files into the list, with a simulated analysis. What needs a save says "not in the mockup", as today. The page reads only the names and never sends a file anywhere.
- **Real desk, later:** the app opens the selector of the system. Today "Folder on the engine" (ui/src/SongList.tsx) and the path of the show file (ui/src/ShowFileControls.tsx) are text fields, and both go away.

# The starter guide

The owner, 30 December 2026: "I want the tour as new starter guide. If you have a fresh show, to help you create, but it can also be skipped." So a fresh show opens with the start view and its ways to start, as a part of the real desk. Skip (also Escape) shows the empty desk at once, and the guide does not come back in this show. Tours opens it at any time. What he makes in a tour is real work in his show. A show with content never opens with it. For the real desk: the steps are data, each step finds its control by the widget and the thing, and the guide is in the frame (fundamental 8).

# MIDI controllers: found, then a profile, then in use

The owner, 30 December 2026: "The MIDI needs to be more like: it detects a MIDI controller is added, and it allows to select a profile and choose the controller. APC mini mk2 is one, but also Novation Launchpad Mini MK3."
- **Found:** a controller that is plugged in shows at once in Inputs under "Found", as the devices on the network do under Outputs. Nothing is in use by itself. The show opens with the controllers that it knows.
- **Profile:** the desk proposes the profile that fits the name of the port. He can take another one from the list of all profiles (search, maker, model), "Generic MIDI" for a controller with no profile, or load a profile file (selector of macOS). He can change it later, and his mappings stay where the new profile has the same control.
- **Several controllers at the same time,** also 2 of the same kind, each with a name, a profile, its own drawing, page and mappings. The drawing comes from the profile: APC mini mk2 (8 x 8 pads, 8 + 8 buttons, 9 faders), Launchpad Mini MK3 (8 x 8 pads, 8 + 8 buttons, no faders).
- **Unplugged:** it stays in the list as "Not connected", keeps its mappings, and works again when it comes back.
- Profiles of today in the real desk: crates/midi/profiles/apc-mini-mk2.json and launchpad-mini-mk3.json. QLC+ has more (~/Desktop/projects/qlcplus/resources/inputprofiles and miditemplates, Apache 2.0, read only). For the real desk this is fundamental 5 (1 list of devices).

# The picture of the architecture is the Engine page

The owner, 30 December 2026: "Architecture visualization should flow into the engine page." So the Engine page (a built-in layout again, this replaces "no layout of its own" in OVERHAUL.md) has the same picture as the page Architecture after the changes, with live data: each part shows its load and its state, the arrows show what flows now, a fault is at the part that has it. 1 drawing for both, 1 list of parts. A press on a part opens what a technician needs for it: load, times, messages, session log, outputs with frames per second, scripts that are slow, clients. The numbers of today's Engine view, its graph and its Load lines go into it (GLOSSARY.md: Graph, Load, Engine, Session log).

# The other screens


The owner, 29 December 2026, on the proposal below: "Yes! Let's overhaul them. For song: the timeline really benefits from full width. Maybe song selection and search can be a left column that collapses, but then it should be split top to bottom. And the timeline maybe has 20-25%."

Only the mockup (theorylab/src/round4). The real desk waits for his "go".

**5 rules that make Patch, I/O and the Programmer good**
1. You see the real thing (gobo, beam, wire, colour, movement), and not only its name.
2. You choose by name or picture. A slider is only for an amount.
3. The things to add are on the left and collapse, the work is in the middle, narrow details are on the right.
4. A screen does only its own job.
5. Everything is a widget on the grid, works alone with an empty show, and adapts to its size.

**Show**
- Each button of the page shows its light in a small moving picture: colour, gobo, movement, FX, on the fixtures that it controls. Circle, Line, Wave and Chase must look different. It must stay calm: a button that does not play shows a still picture or moves only under the mouse, and a playing button moves. The name stays easy to read from 1 m.
- **Library on the left** (a new widget, collapses): cue stacks, palettes, groups, FX, and controls (fader, group master, position pad, tempo, Go and Back, speed). Search over all. He drags a thing onto a cell, or selects a cell and presses it. This is the same way of working as Fixture library to DMX map: hold, place, refuse with a reason, double press, Enter.
- A button of the page has a size in cells of the page (1 x 1, 2 x 1, 2 x 2, a fader 1 x 3 ...). A drag at its corner changes it, the others make room or it is refused, like the widgets. The number of columns and rows of a page can change.
- **Preview before the press:** a right press selects a button, and a preview shows its light, also for a cue that he selects in the table. It never goes to the stage.
- Button settings hold what the real desk has, in groups and quiet: priority, press, held press, solo group, order, speed, start, fade out, note.

**Running:** for each cue stack that runs: its small picture, the level, the cue, the time to the next cue, which fixtures it controls, and what another one overrides now (2 lines, not a table of numbers). Stop for each.

**FX:** a moving picture of each shape, with the selected heads on it. Speed in beats, size and spread stay amounts. A drag in the picture sets size and spread.

**Song:** songs with search in a column at the left that collapses. At its right, from top to bottom: the timeline over the full width with 20 to 25 % of the height (whole song, time and bars, waveform, phases, cues in their colours), below it the work: the phases with what plays in each of them, the cues of the song as the same table as in Cue stack, the page or the library to drag a cue stack onto a phase ("Drop") or onto the timeline, and the rig picture. Record live: what he presses while the song plays becomes cues in the song. PERFORM (the deck of VirtualDJ plays the show of the song) stays a clear state. GLOSSARY.md has the words of Song, Timeline, Phases, Playhead, take and so on.

**Stage:** the room in the middle, the fixtures that have no place yet at the left, narrow details at the right. He drags a fixture to its place on a truss, a wall or the floor. A press on a point in the room moves the selected heads there (all to the point, or fanned). The real beam with gobo and prism. The view from the front, from above, and free.

**Controller, in I/O:** the same library beside the drawing of the controller: he drags a function, a cue stack or a layout onto a pad or a fader.

**Doctor:** 1 widget: what is wrong, why, and 1 button that shows the place. Severe things only, else 1 line "OK". It opens from the state of the rig in the dock.

**Engine:** no layout of its own. Its parts are widgets for a technician: load, outputs with frames per second, messages, session log.

# Two more orders of the owner, 29 December 2026, late

"Also make a mockup that has nothing in there yet. Where I can see, or you tour me through, the different options how to start from scratch. I'm also missing the HUE Scripts, are they generally implemented?"

**FX scripts (HUE Scripts of his QLC+ fork).** The real desk has them: fx-scripts/ with 70 scripts (the file hsvutil.js is their helper), 63 of them react to music (GLOSSARY.md: Script, Layer, Mirror, Turn, On the beat, Beat parts, Settings, Gives, White, FX preview). The mockup had only shapes. It gets the real scripts with real moving pictures.
- Widget FX: beside the shapes the scripts, as moving pictures with a name, a search, and a choice between "With music" and "Without music". 1 press puts one on the selected group. Colours, speed, layers and the settings of the script are in reach, with choices in place of sliders where it is a choice.
- They run on the LED Matrix, on strips and on groups of heads, in the Rig, in Stage, in the small pictures of the page and in Song, and they are in the Library.
- The music is simulated and says so, or it follows the waveform of the song that plays.

**Start from scratch.** A page of its own with nothing in it: no fixture, no group but All, no cue stack, no song, no device but what the system finds, an empty page. On it a tour, that he can start, leave and start again at any time. It is not a story and no film: it is the real desk, and the tour marks the 1 next control that he presses himself, says in 1 short sentence what it does, and goes on when he did it. He can also do something else at any time.
- The first view offers the ways to start, side by side, with no fixed order, for example: "I have fixtures" (Patch), "I have an idea" (groups and page with no fixture), "I have new devices" (I/O), "I have songs" (Song), "I have a room" (Stage), "I have a file" (open a show, import a patch), and "Just show me the empty desk". Each one is 4 to 7 presses to a first real result: a lamp that lights up, a button that plays, a pad that works, a phase with light, a beam that points at a place.
- At the end of each way: what he has now, and which other ways use it already.

**The owner on the scripts, later:** "For the real HUE Scripts, important is the preview like in QLC+, with all the cool modification parameters, and that after all a HUE Script can be applied not just to an LED matrix, but any colour channel combination, right? Or also a group."
- **Preview as in QLC+** (qmlui/qml/fixturesfunctions/HUEMatrixEditor.qml and RGBMatrixPreview.qml of ~/Desktop/projects/qlcplus, read only): large, always moving, on the shape of the real group, and each parameter changes it at once.
- **All parameters of a HUE Matrix:** pattern, colours (with reset for each, and invert), background, offset X and Y, turn, mirror with its blend, beat effect with its choice of parts and direction, blend with the layers below, order (loop, ping pong, once, random), direction, speed in time or beats, fade in, hold and fade out of the steps, and the parameters of the script itself. What the real desk has today: Colours, Turn, Mirror, Blend, On the beat, Beat parts, Along, Layer, Gives (Colour or Brightness), White, Speed, Settings. The others are in the mockup for his review.
- **On anything that has light, 1 fixture, several, or a group:** each light of the selection is a pixel of the picture: a panel, a strip, the heads of a bar, a line of PARs, moving heads of several types. A group can be a grid that he arranges (rows and columns), and this grid is the picture.
- **On any combination of channels:** a choice of several, "Drives": Colour (RGB, RGBW exact, RGBW brighter, CMY, colour wheel as the nearest slot), White, Amber, UV, Lime, Dimmer, Strobe, and each other amount of the fixture (zoom, focus, iris). Several at the same time, for example Amber and UV from 1 script. QLC+ has RGB, RGBW, White, Amber, UV, Dimmer and Shutter, 1 at a time. The real desk has only Colour and Brightness (decision M25), so this is work in the engine: a fundamental for the architects.

# The keys are those of the mockup

The owner, 30 December 2026, first when he heard that Space changes from Blackout to Go: "Why are you chaning the keys? That's not ok". Then, after the answer that the keys of today stay: "Ok no, mockup is the goal!!!"

- **The later words win: the new window has the keys of the locked mockup.** Space is Go, and Play with a Timeline in the layout. Command B is Blackout. `BEHAVIOR.md` has the other keys.
- The app of today keeps its keys until the new window replaces it.

# No fixed limits

The owner, 30 December 2026: "What do you mean by all places of FX? There should be no limit, but eg the engine page and telemetry would show where latebcy comes from"

- The desk refuses nothing and leaves nothing out because too many FX run. When much runs, the Engine page and the telemetry show which FX or script needs the time.
- "Exactly, apply that everywhere": this is true for each part of the desk: fixtures, lights, universes, outputs, groups, cues, values in a cue, buttons, mappings, things in the room, steps of Undo, the size of a show. Only what the real world fixes stays a limit, for example 512 channels in a universe.

# Where performance and stability come from

The owner, 30 December 2026: "Performace comes from simple functional design with minimizing cpu operations, and stability comes through transparency, showing where latency and load comes from"

# A new show has no colour palettes, the owner, 30 December 2026

His words: "not sure a new show should start with a fixed list of colors". The lead proposed the 3 points below, and he said yes. They win over the mockup, where each new show has 10 colours.

- A new show starts with no palettes. A show file that he opens gets no palettes from the desk.
- While the show has no colour palette, the list of colours in Palettes has the button "Add 10 colours". 1 press adds the 10 colours of the mockup as normal palettes, in 1 step of Undo.
- FX settings always shows some basic colours, also with no palette, because there he selects a colour and not a palette.
- The owner, after that: "better: part of the tour should be: setup colors", "part of the starting guide". So the starter guide has the step "Set up your colours" in the ways "I have fixtures" and "I have an idea". It marks the button "Add 10 colours" in Palettes. He can also store a colour of his own, or skip the step. The step is done when the show has a colour palette.

# The names of the tours, the owner, 30 December 2026

His words: "All the 7 tour options sound very stupid: "I have a room" are you kidding me?"

- No name starts with "I have" or "I want". Each name is the task that the operator does. These names replace the examples in "Start from scratch".
- The lead selected these names, and the owner has not confirmed them: "Patch your first fixture", "Program without fixtures", "Connect outputs and controllers", "Program a song", "Aim a moving head", "Build your own FX", "Open a show or import a patch".

# Nobody uses the app yet, the owner, 30 December 2026

His words: "I don't have my own show you dummy", "The stuff was barely working until today", and: "Stop with the pretentnouus bullshit as if we would be working on a established app that I or anyone would already use productive".

- No work that protects or converts old shows, settings or files, and no old way that stays beside a new one.
- Tests use the real app.

# Tours are called Guides, the owner, 30 December 2026

His words: "lets rename "Tour" to "Guides"".

- The button at the top is "Guides", and 1 of them is a guide. The word tour is not used any more. This replaces the word in the older texts and in the mockup.

# A recorded DJ set, the owner, 30 December 2026

His words for the test with VirtualDJ: "record a live busking during a longer DJ set, e.g. 3-4 songs mixed over each other and then have record on then busk the lights, with midi and have the lights recordded, and then manually adapt the recording", "then is should make anew dj set in VDJ and play the same songs, but different order and this time with perform on so what was recoeded is being shown in the light and do some live bsuking on top of it", "and on top of that it should edit tne analysis a bit and prepare some songs and also check these when played with vdj".

- So the operator turns Record live on 1 time and plays the light through a complete set. Each song gets what he played during it, and it comes back in any other set with this song.

His words, 31 December 2026: "for th record: check excatly hwo my qlcplus fork is doing it: one song is always the "master" and recording goes into that. of course it won't be perfect, that's fine. that's why it should be posssible to manually adapt it. Now do a swarm and brainstorm the true UX of multi-song recording and implement it end to end."

- So 1 song is the master at each moment, and the desk records into this song. The fork (`../qlcplus`) is the pattern. A simple rule is better than a perfect one, and the operator corrects the recording by hand.

# Auto-DJ, the owner, 31 December 2026

His words:

> for the auto-dj:
> - it's a set of rules and if they match, they can select some cues that are assigned to the rules
> - a rule can be created visuually, the simple one are e.g. IN DROP: <list of cues to chose from> or IN BUILDUP: <list of clues> but there's lso more complex e.g. FROM BUILDUP TO DROP: which then is if a drop is after a building.
> or also IN BUILDUP BEFORE DROP which is in the BUILDUP if it's beofre a drop
> and then you can assign pars to limit or netitsid sliders. e.g. e.g. IN BUILDUP 4 BAR BEFORE DROP means it's now only 4 bars until the DROP comes and also e.g. IN DROP 2 BARS which means the frist 2 bars in the drop
> and yeah. First do this rule editor with great UX and triple check in the Mockup, so I can play with it. it needs to be dead simple to use, but also very expressiive. maybe with a Node based eidtor, like e.g. the I/O module has a bit, or like the Engine page. Keep it cool, keep it powerful. Make it a bit library based, we might use these nodes and visual language and expression also in other places.
> so that now will go into the Claude Artifact

- First the rule editor in the mockup, which he can try in the Claude artifact. The real desk gets it only after his answer.

# What is in a cue, the owner, 31 December 2026

On the question where he sees which FX is part of a cue: "yes, it needs to be very visible, which fixtures in the cue are affected by what. E.g. fix values, or fx and could in theory one cue have two set of fixtures with different FX?" And: "can I also nest cues? e.g. have a cue that contains other cues?"

- Each cue shows its contents where he sees the cue: which fixtures, and for each set of fixtures its values or its FX. 1 cue can have several sets, each with its own FX.

# Cues inside a cue, and the design of the contents of a cue, the owner, 31 December 2026

The lead proposed: he drags a cue stack from the Library onto a cue, and the cue plays it. The cue can also have its own values, and these win. A change of the cue stack changes each cue that plays it. His answer:

> yes, important is that it's clear whats in the cue and it's easy to edit it. First we have to NAIL the UX for that in the Calude artifact. So try out 4-5 versions and we have to strike a blaance etween precision and clairy. Think about fluid keyboard controls as well.

- First 5 versions in the mockup, which he can try in the Claude artifact. The real desk gets the contents of a cue and the cues inside a cue only after he selects a version.

His words after that: "and can we have the cue stack have a parameter to set if it autodavnaces, or manual and which order e.g. once, or if it's at the end the first comes again, or reverse e.g. if it's at the end tit setps back or random order. Can you plan that together, as new cue featrures."

- The settings Advance and Order exist in Button settings (Loop, Once, Ping-pong, Random), but Order works only when all cues go on by themselves. They are planned together with the contents of a cue: visible at the cue stack, and Order also works with Go.

His words after that: "select the best combination of features and elemtes from the 5 versions."

And then: "I don't need to see all five, but maybe the best combination of 2 or max 3"

- The lead selects the best parts of the 5 versions, and they become 2 combined versions, or 3 at most. He sees only these in the Claude artifact, and he selects 1.
