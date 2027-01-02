# How the desk works, as in the mockup

How each part of the mockup works, for the builders of the real desk. Source: `theorylab/src/round4`.

Take the behavior from here, not the JavaScript. The engine owns the rules of the show.

## No fixed order

**The group is a target of light, also with no fixture.** This 1 rule makes Show, Programmer and Patch independent.

- A cue has values for a fixture, for a head or for a group. The hand, palettes, FX, Save, Save as new cue and Edit cue use the same values.
- All is a group that is always there. It has each fixture but the haze machines, and each group with no fixture yet.
- Selecting a group gives the values to the group. Selecting single fixtures gives them to the fixtures.
- In 1 layer (the hand, or 1 cue), the head wins, then the fixture, then the smallest group, then All. A newer layer wins over an older one. (`seek`)
- A new value for a group takes away the same value of its fixtures and of the groups inside it, in the same layer. So the last press wins. (`merge`)
- A fixture takes only what it can do (`takes`): a colour goes to RGB, RGBW, CMY or the nearest slot of the wheel. A wheel whose colours the library does not know stays open and gives white light, never black. A white fixture stays dark in Red and is on in White. A haze machine takes no intensity. A fixture with colours and no dimmer channel has a dimmer that dims its colours.
- "20 to 80" on a group stays a spread. It spreads again when fixtures come or go. An FX on a group also runs over its fixtures of now.
- A group takes each value, but Channels shows only what its fixtures have. A group with no fixture shows all common channels.
- The picture shows a group with no fixture in a dashed frame with "no fixture yet", as the kind and the quantity that it stands for. All shows so when the show has no fixture and no other group.

**How fixtures come into a group**
- Patch, before Add: "Group for the new fixtures". Patch, after Add: Details has a button for each group.
- By name: 2 or more fixtures of 1 type with 1 name are a group. Renaming fixtures to "Front 1 to 4" puts them in the group Front.
- Programmer: Save group, then a press on a group or on New group. New group on each screen saves the selected fixtures and opens the name, which says what the group has. With no fixture selected, it makes an empty one, and its button says "No fixtures".
- A group that he made stays when its last fixture goes. A group that came from a name goes with its last fixture or with the name, if no cue uses it.
- Remove group: its light stays on its fixtures. When it has no fixture and cues use it, Remove asks 1 time.
- A copy of a fixture goes in the same groups, and in each cue that has values for the first one.

**Show with no hand and no Programmer**
- A press on an empty place opens a name field in it. Enter makes the cue stack, also with no name. N adds an empty cue after the selected one, which looks like it, with its name open.
- Below the cues: Button (press, time unit, level) or Light (groups, colours, dimmer, FX, what is in the cue, Take out). Light changes the selected cues directly, for the selection, or for All with nothing selected.
- Fill the page takes the place of Page from the rig. Its buttons are for All and for each group with fixtures. It works with an empty rig, and fixtures that come later are in the buttons for All. It skips what the rig of now cannot do, and a group with no fixtures; the cells stay free. Fill the page says how many buttons it adds before the press, "26 buttons". When it has none to add, it is off, and a press says why: "All these buttons: on the page" or "Page: full".

**I/O with no show**
- A controller shows each message: control, note or CC, value, and what it does now, or "Nothing yet: place 1/12 is empty".
- The last control that he touched is the one that he sets. A right press, or a press on a row, selects a control and does not do its job. There is no Learn mode. Jobs: Place on the open page, Always the same place (page/place, also an empty one), Blackout, Stop all, Go, Tap, pages, screens, Grand Master, Nothing.
- Lights of the controller: The page, or Test (red, green, blue, white).
- **LEDs on The page:** while Save as new cue waits, each free cell pulses, and a cell with a cue stack is steady in its own colour. A Speed cell is steady at Normal, blinks quickly at Double and slowly at Half. The pads of a fader are dim above its level, so a group master at 0 stays dim. The button of the open page is always on, and the button of another page on which something plays only gives short flashes. Warm white and White have different colours. A function has 1 colour on its pad and in its cell: PERFORM and Auto-DJ yellow, Record live red, Save as new cue pink, Play and Blackout white. Its LED is dim while it is off, steady while it is on, and flashes while it waits and while Blackout is on. The LED of the control that he pressed changes first.
- A beat input shows its tempo and beat, also when the desk does not use it.

**Patch with no output**
- Nothing warns until 1 universe has an output. The status Rig says "No output in use" with a grey lamp. After that, a universe with fixtures and no output warns.
- Each universe has the choice of its output, in the map, in the list and in I/O.

## Light, buttons and keys

- **Light:** a colour always takes the dimmer, so each button gives its light alone. A new cue looks like the cue before it. When a cue gives no light or changes nothing, Save as new cue says it. When the cue stack has only 1 cue and it is empty, Save as new cue saves into this cue, also from a pad. With an empty cue that he selected, the window does the same. The button says "Save Cue 1". A cue that sets the intensity 0 is dark in Preview and in its picture. A cue that sets no intensity at all shows its colours and movements in white there, and Preview says "Shown: white".
- **Tracking:** a cue holds only what changes. The contents show its own lines, and below them, quieter, the lines from earlier cues, each with "From Cue 1": a press opens that cue. Release on a line ends the value from this cue on: a selected own line has it, and a line from an earlier cue has it under the pointer or the focus. The switch Tracking or Cue only is on the line of actions, and the line says what happens to the next cue. Without Edit cue, Save saves a value into the cue from which it comes, with Cue only into the cue that plays, and the button names that cue: "Cue 3" first, which is never cut, then the name of the cue stack. Running names all fixtures that the cue has, also from earlier cues. **D3**
- **Undo:** see the part "Undo and keys" at the end. It wins over the older text.
- **Buttons:** a button that newer ones cover completely stops. A part cover is darker. A press on a covered button brings it to the front. Press is Hybrid, Toggle, Flash, Go or Fader. The full button is the fader.
- **Selection:** a right press selects and plays nothing. A new page has nothing selected. 1 Space is 1 Go.
- **Remove:** 1 key for the smallest selected thing. What plays is not removed. Fixtures that are in buttons ask 1 time.
- **Action line:** each action has a fixed place, also while it is off, and an off action says why. Remove is alone at the right.
- **Save as new cue on a used place:** it says "Add cue 2", or with Replace "Replace cue 1". Edit cue takes a cue in the hand. Save says where the values go before the press.
- **Keys:** digits go to the value, the quantity or the address. Screens are Command 1 to 9.
- **Tempo:** in the bar with a beat and Tap. 4 taps in a regular tempo end Automatic. Before, the taps only count, and the marks of the beat show them. A Tap button of a page shows the count, "Tap 1 of 4", until the 4th tap or a pause of 2 s. Times are in seconds or beats.
- **FX:** Intensity (Chase, Wave, Pulse, Sparkle, Noise), Colour (Rainbow, Plasma), Position (Circle, Eight, Line), with beats, size and spread.
- **Palettes:** Save on an old one replaces it, and its cues follow. A position palette of a group keeps the spread.
- **Patch:** 1 address field "3/100", also for many fixtures. A drag goes to the nearest free place. Each move marks the new address until he accepts it. A new panel starts on an empty universe, and its default is full pixels. A new size keeps the picture in the cues. The library search finds makers first, and "6ch" finds types by channels.
- **Outputs:** an output that is full says what a new line replaces. A wrong network address is refused.

## Safety, names, empty groups, patch and devices

**Safety on the stage**
- **Blackout wins over all:** Highlight, Find, and each test of an output. While it is on, a test sends 0 on its channels.
- **A test hides the show, so each screen says it.** The status in the bar becomes orange, "Test on DMX USB Pro", and 1 press ends it. Stop all ends each test too. The status is never "All right" while a test runs.
- The Grand Master does not change a test. The text beside the test says so.
- **Highlight** goes off with a new selection, another screen and a new show. It stays on only for Previous and Next.
- Undo never starts a test. For all else, see the part "Undo and keys" at the end.

**Keys and names**
- **The keys that change the full stage or the show at once need Command**, because a person types letters in a name. Blackout is Command B, also while he types in a field. Stop all is Command period. Release is Command Backspace. Save is Command S. Fill the page is Command F. Tap stays T, and the tempo changes at the third tap. Stop (X) and Back (Z) for the selected cue stack stay single letters. Command N is New, Command O is Open and Shift Command S is Save as: each is a press on its row of the menu File, with the same Confirm.
- **The keys of Save** (2 January 2027). S is Save: the values go into the cue that they came from. On a screen where S makes a new FX, that button says Save too. Shift S is Save as new cue. Command S does what S does. In the layout Song, S stays Split phase: there C and Command S save the cue. R is only Record live. Shift R stays Replace, for a cue and now also for an FX, because Shift S is Save as new cue. Command U does nothing now.
- **1 way for all names:** a double press on the name, or the action Rename (W) for the selected thing: page, cue stack, cue, group, fixtures, output. A palette has only the double press. A button of the page gets its name in the title of Cue stack, because a press on it plays. A right press on a name does nothing special.
- A new thing opens its name field: a place on the page, a new group, a new cue, a new palette, a new type, a new fixture from I/O. The name of the show opens with 1 press in the top line.
- **1 field for the full desk (`Field`).** Enter on a wrong text: he stays in the field, the text is selected, the reason is below it. When he leaves a wrong text, the old one comes back and the line says why. In a table, Tab goes to the next field that he can type in, then to the next row, and Shift Tab goes back. In the last one Tab takes the value and goes on to the next field or part after the table, and Shift Tab in the first one to the field before it. Return takes the value and goes to the same field of the next row. In a field with a time, Space is still Go. In the patch as a table, Return on a selected row opens its name.

**A group with no fixture stands for something**
- Until fixtures come: Any fixture, Wash, Moving head or Pixel panel, with a quantity, or with columns and rows. The first value comes from the name: "LED wall" is a pixel panel, "Movers" are moving heads. (`standOf`)
- The picture draws it like that, and Channels shows only its channels. The cues stay for the group.
- A type in the library then offers the group that waits for it, with the quantity or the size. The choice is new for each type, so it never stays from the type before.
- When fixtures of a group cannot show a cue, Add and Details say which cues and why. (`misfits`, `lacks`)

**Show**
- **Light is a preview.** While Light is open, the picture and the dots of the groups show the cue that he changes, with "Preview of Intro, cue 2" in the title. The stage does not change. The desk selects a group that this cue uses. FX are there too. Running goes away for this time, because Light needs the room.
- **Cue table:** 1 press opens a time. The columns do not move. Next cue has 2 choices: Go, or After a time. The cue that plays has the fade as a bar in its row and "in 2 s" to the next cue. A press on a time keeps the selected cues, so the new time goes to all of them.
- **Colour of the button:** From the light, or 1 of the colour palettes. A button with many colours has its name on a dark ground. This is a value of the UI and not of the engine.
- **Fill the page:** a row of colours and a row of FX for All, then 1 row for each group with what it can do ("Red Movers", "Circle Movers"). It makes no button that the page has already.

**FX:** an FX keeps the colour or the colour FX that plays. White comes only when the group is dark. Sparkle always has 1 lamp on when it has 16 heads or fewer.

**Colour FX on a colour wheel:** on a fixture that mixes no colour, a colour FX turns the wheel to the slot that a palette selects, and never to a split or a spin range. The brightness of the colour dims the fixture, and a dark colour does not turn the wheel. The wheel turns only when another slot is clearly nearer, at most 2 times each second. When the FX asks for more, FX channels says "Colour wheel: slower than the FX". Rig, Preview and the DMX output show the same slot.

**Patch**
- **The line never names a different thing.** While a type of the library is selected, only Add, Place and Change type work, and Change type shows the fixtures that it changes. Remove shows what it removes. The question of Remove is in full at the left, and the button says "Press again".
- **New addresses:** each kind of move (drag, typed, mode, Close gaps) keeps the old address until Accept. Details has all of them in a table and says when the universe is another one. "16 new addresses" above the list is a filter. The status in the bar warns only when an output is in use.
- **Numbers:** First number for many fixtures, also before Add. After "Wash 101", the desk offers the numbers 101 to 112.
- **Place, Move and Copy take a typed address**, in the map and in the list. The quantity also counts for Copy. The quantity goes back to 1 after Add.
- **List:** a column Groups, a filter that finds groups and "new", "8 of 62 fixtures", Command A for the rows that show, arrow keys and Shift with an arrow. New rows come into view. The columns have fixed widths and stay in a small window.
- **Map:** the first channel of each row, the address under the mouse, and a press on the number of a universe selects its fixtures.
- **Groups in Details:** all, some ("6 of 12") or none. A group with no fixture has an × there. With nothing selected, Details has a table of the groups with their names and Remove.
- Mode is above the groups and the messages, so its buttons do not move.
- **Library:** "pixel", "matrix", "LED wall", "strip" and "40x10" find the pixel panel, and a size also fills its fields. "1ch" selects the mode with 1 channel. A generic Dimmer with 1 channel is new.
- **Make a type:** a name and a list of channels. The types are in the show, at the top of the library under Made here. A change of the channels goes to each fixture of this type.
- **The patch as a table** in the menu File: Export the patch as a table, Print the patch, Import a patch from a table. Columns: Number, Name, Address, Maker, Type, Mode, Channels, Groups. A wrong row does not come in, and the message says which row and why. Import is 1 step of Undo. (`plan.js`)
- **The name that the file selector proposes** for a new file (D3): the Garage example proposes "Garage", and its title is "Save a copy of the example Garage". A backup proposes the name of its show. When a show file in the folder has the name, the desk adds a number: "Garage 2". Save as proposes the name of the open show. New proposes "Show".

**I/O**
- **Green is only for a device that answers.** Another sign, half orange, is for "No answer from 192.168.1.50". The desk sends, but it does not know if it arrives.
- **Add network output** puts the cursor in the address, and shows the devices that the desk found. Add beside the address, or Return, makes the output. Add is off while the address is not complete. A press on one takes its address and type. Type is DDP or Art-Net. Art-Net has a first universe at the receiver.
- **DDP has no gaps:** a universe goes out only up to its last channel in use, so the pixels follow each other. The table shows these channels: 1 to 510, 511 to 1020.
- **A USB adapter stays in the list** while it is connected. Disconnect takes its universe. Remove output is only for network outputs.
- **Test channels:** values 0 to 255, also typed. A press on a number holds this channel while he steps, for example the dimmer. By hand keeps the values, and the steps go on at the last channel. The channel of the step comes into view. The names also have Pan fine, Tilt fine and Not used. A name is a step of Undo.
- **Controller:** the drawing has all 90 controls of the APC mini mk2. Each control that arrived gets a dot, with "72 of 90 arrived" and Clear the dots. "Only shows" stops all jobs for a test. The table Your jobs has each job in 1 place. The drawing shows the light that the desk sends to each LED. The round buttons have 1 colour: green at the right, red below. Faders keep their last place.

**Room:** a line between 2 views stops where another view would get smaller than its least size. No view goes over the action line.

## Later rules

Where a part above is different, this part wins.

**Each test shows on each screen.** The orange status also counts Only shows, the light test of the controller and Find: "Test on APC mini mk2. Find on Wash 1 to 4". 1 press or Stop all ends all of it. (`tests`, `endTests`)

**Keys and fields**
- A list (`select`) keeps the keys until Enter, Escape, Tab or a press beside it. A letter in a list is never a command.
- Save as new cue puts the cursor in Name with the proposed name selected. While Save as new cue waits for a place, each letter goes in the name.
- A new page opens its name. In Patch, 1 press opens the name of a group.
- Tab goes from one time to the next time, also over a cue with Go. In the last time it stays, so no number is lost and Enter plays no cue.
- Escape with nothing that waits selects nothing. A press below the rows of the list does this too.
- An address for 2 or more fixtures shows its places in the map and asks 1 time. A second Enter does it.
- Another screen removes the message in the line. I/O keeps its selected output, because it has its own selection.

**No FX is a value.** (`NO_FX`)
- The FX panel shows what plays on the selection: pink from the hand, blue from a button.
- A second press on it, or No FX in its row, stops it. When a button gives the FX, the value No FX goes in the hand, and Save and Save as new cue keep it.
- An intensity FX with no light below it gives white light. So Sparkle and Chase alone are never dark.
- An FX gives a dark fixture the intensity 100. When the FX ends, this intensity goes with it in the same frame, and the DMX values are the same as before. It is the same when he selects other fixtures in FX preview while the FX plays live: the FX goes there, in 1 step of Undo. An intensity or a colour that the operator sets, before or during the FX, stays. Save as new cue saves this intensity in the cue, also when another cue stack lights the fixture at that moment. A cue that the same cue stack lights already keeps its intensity.

**Position and heads**
- Fan is beside Pan and Tilt. It opens the heads to both sides of their middle. A group keeps it as a spread.
- 1 button releases each value that the engine stores as 1: Release colour under the colour wheel, for the wheel and Red, Green and Blue, and Release position under the pad, for pan, tilt and Fan. White, Amber and UV keep their own.
- Each second works on a group with no fixture. The cue then has values for a place in the group (`g1/3`). The fixture that comes to this place takes them. For 1 pixel panel, the place is the pixel.
- Save of a position or a beam also puts the palette in the hand.
- Channels: the colour field follows each colour, also for a type with LEDs and a wheel.
- Each fixture shows its number. The field Numbers selects "1 to 4, 9".
- Palettes keep their places. The active attribute has a mark.

**Show**
- A press on a button, Go, Back and Go to cue close Light and show the stage again. A right press selects and keeps Light. Running is always in view.
- In Light, the cues are at the left with names only. Light also has the position and beam palettes, the pad and Fan.
- The cue list does not scroll while cues are selected or the mouse is on it.
- A new time to the next cue counts from the moment when he sets it.
- The other colours of the button are closed until he presses Another colour.

**Patch**
- "12 to set by hand" takes the place of "new addresses". It counts a new address, mode or type, and the table shows what was and what is. The old mode again takes the mark away. The filter word is "new".
- Close gaps works inside each universe. "Close the gaps over the universes too" is in Details, with the places in the map and 1 question.
- A copy goes only in the groups of its source, and gets the next free number after its source. Fixtures that he did not touch stay in their groups.
- A group that he selected or named himself is his: a later name of its fixtures makes no other group.
- Before Add: an address field, and a press on the number of a universe starts at its first free channel.
- The mode is a list in the row. A small window hides Output first, then the channels.
- The line of actions changes between Map and List, key V. The selected fixture then has the frame, and in the list with none the first one, so Enter opens its name. The selection stays.
- A new selection from a group and a change between Map and List show the first selected fixture. Map size S shows the number when the name does not fit.
- A colour that a wheel does not have: "Violet becomes Lavender", with the cues.
- The library says "1 result in All" when the kind hides it. New stays on the screen and empties the search.
- Import finds other titles (Unit, Fixture type, Universe in its own column). When it does not find them, he picks the columns. A row that is not in, and a number that changed, has its reason in Details. A type of the library can take the place of an unknown one. No name is needed.
- Print has the date, the page numbers and a column Was.

**I/O**
- The levels show what goes out with FX, Find and Highlight.
- In the steps, a value stays only while he is on the channel. Only a press on the number holds it. By hand starts with the values that are out.
- Colours: 1 channel of each pixel after the other, 1 second each, with a level (20 at first) and 3 or 4 channels for 1 pixel.
- He writes what the values of a channel do, in his words. The type takes this text.
- The first name of a made fixture is also the name of its type. 2 types never have 1 name. A channel with no name is Unknown.
- The devices found in the network are in Outputs. 1 press adds one.

## Cue stack in the Programmer

The owner said yes to it on 29 December. `Cues.jsx` is 1 part for 2 screens: Show puts the settings of the button or the light below the table, and the Programmer puts "Save as cue N", Edit, up, down and Remove there. A list in the heading selects the cue stack. With no cue stack, 1 press saves the values as a new one on the next free place of the page.

## Widgets on a grid

Code: `theorylab/src/round4/grid.js` (pure functions), `layouts.js` (data), `widgets.jsx` (the table), `Grid.jsx` (what the mouse does).

**A screen is data:** `{ name, columns, rows, widgets: [{ widget, at: [column, row, columns, rows], closed? }] }`. The dock has the same form, with 48 x 2 cells. The 4 built-in screens have 24 x 16 cells. No code has the name of a screen: `check.mjs` refuses it, and also a size in pixels and a widget that imports another widget.

**The table has 1 row for each widget:** name, component, minimum, and the actions that it brings. A widget with `hand` changes the values of the Programmer. `stays` is only on Blackout.

| Minimum in cells of 12 x 8 | Widgets |
|---|---|
| 2 x 1 | Programmer values, Running, Inputs |
| 2 x 1.5 | Rig, Palettes, FX, Button settings |
| 3 x 1 | Selection |
| 3 x 1.5 | Cue stack, Messages |
| 3 x 2 | DMX map (map and list) |
| 2 x 3 | Fixture library, Fixture details |
| 2.5 x 3 | I/O details |
| 4 x 2 | Connections (universes, lines and outputs) |
| 4 x 2.5 | Channels |
| 4 x 4 | Page |

In a finer grid the minimum is `ceil(minimum x columns / 12)`. In cells of the dock (48 x 2): Actions 20, Screens 9, Undo and Redo 4, Blackout, State of the rig and Grand Master 3, Tempo, Stop all and Release 2, all 1 row high.

**Rules of the functions.** A function gives a new screen, or `why` ("small" or "full"), the widget and what it needs. The words for it are in the UI.
- `place` (move, size, new with a drag): a widget below it goes to the free place that keeps the most of its cells, then to the nearest one. The largest widget goes first. If a small one then has no space, the smallest goes first.
- `add` (a press in the list): the largest free place in full, else a half of the widget that is the most above its minimum.
- `remove` and `collapse`: the widgets of 1 side take the cells when they cover that side exactly. The order is right, left, below, above.
- `expand`: neighbours first give back cells of their own, so the old places come back. A side widget with no space left collapses. So Palettes and FX can have the same cells, and 1 press changes between them.
- A widget can collapse when it touches the left or the right edge and is not wider than half of the grid.
- `moveBorder`: all widgets that touch along the line are 1 border. It stops at the first minimum and says which widget it is.
- `regrid`: each edge goes to the nearest line. Do not round the sizes: then gaps appear.
- **Narrow window (less than 64rem, for example beside VirtualDJ):** the screen Song shows the Rig and Cues of the song collapsed, so that the page buttons keep room for their names. He can expand each one, and the stored layout does not change. A collapsed screen of this kind has no borders to drag. The screen buttons in the dock show no keys. A name gets smaller letters and then "…", and a word does not break. **D3**

**What the window does**
- The widget in use is the last one that he pressed or that has the keyboard. It sets the actions and the keys. A new screen starts with its largest widget that has actions. Rig and the dock bring no actions, so the last ones stay.
- `look(widget)` replaces "go to the Patch screen": it stays when this screen has the widget, else it opens the first screen that has it. It also expands a collapsed widget.
- Values of a cue: the button Values in the Cue stack. While it is on, a press in Channels, Palettes, FX or Programmer values closes it, and the value goes to the Programmer.
- Save as new cue on a screen with no Page: the page covers the largest widget and what is below it, until he presses a cell.
- Undo goes back to the screen of the step.
- Changes of screens are steps of Undo too, but to open or collapse a panel is no step. In Edit screen, Undo works only on these steps.

**What is not in the text of the owner**
- The Cue stack was 2 parts with other tools in Show and in Programmer. As 1 widget, its row of buttons went to the actions, and the settings of the button are a widget of their own.
- Put `container: widget / size` on a box inside the grid cell. A menu cannot be inside this box, because the box cuts it: the menu of the screens is outside.
- Take the cell of the first press at the press itself and not at the first move, else the widget jumps.
- While Edit screen is on, `inert` on each widget stops the mouse, the keyboard and Tab. A cover on top takes the drag.
- The pictures in the list are the real widgets at a third of their size. So style only the direct buttons of a menu, or the style also changes the pictures.
- A widget for values needs "Select All" in its heading while nothing is selected. Without it, Palettes alone on a screen can do nothing.

After the widgets: Command B switches Blackout also in Edit screen, because he always needs it. The buttons of the screens in the dock make their letters smaller until all of them are in view, and then they take 2 rows. A low cell of a group master shows only its name and its level. In a narrow State of the rig the error comes before the name.

# Changes, Accept and Reject

The owner, 29 December 2026: "Let's use the accept/reject sparingly", and "let's only apply it for breaking and severe things." So the desk accepts each normal change at once, and Undo takes it back. Only severe changes wait in a list.

**What is severe.** 1 function decides it: `severe` in `changes.js`, with the comment THE LIMIT. To move the limit, change only this function.
- A fixture has another address, type or mode, or a panel has another size, colour order or wire.
- He removed a fixture, a group, a palette or a cue stack that something else uses. A cue for All also uses each fixture that is in All. The list says what uses it, for example "used in 3 cue stacks".
- A palette has new values, and 2 or more cue stacks use it.
- A universe with fixtures lost an output, or he removed an output that has universes.

**In the window**
- The line at the top shows "2 changes to accept". It shows nothing when the list is empty. A press opens the list over the screen.
- The widget Changes shows the same list. No screen has it at first.
- Each entry shows Was and Now, with Accept and Reject. Fixtures with the same name and the same kind of change are 1 entry.
- After a new type or mode, the entry also shows what the cues use and the fixture does not have, for example "Pan and tilt (2 cues)".
- Fixture details has Reject beside Accept, for 1 fixture and for many.
- In Palettes, Edit shows an × on each palette to remove it. The mockup had no way to remove a palette before.

**How it works**
- The show has a part `base`: the show that he accepted. Undo and Redo keep it with the show, so they also work for Accept and Reject.
- Before each step, all changes that are not severe go into `base`.
- Reject changes only the severe fields. A new name, a new time or a new cue stays.
- When he did not change the values after the severe change, the cues get exactly their old values back. When he did, his later values stay.
- When an address or a cell is not free, Reject changes nothing and says why.
- The marks `was` and `old` of a fixture are gone. "Needs new settings" compares the fixture with `base`.
- Each cue has an id. Without it, nobody can compare a cue after he moves it.

**An idea for later: Draft.** The stage keeps the accepted show while he changes the show, and Accept brings all changes to the stage with a fade. It is not in the mockup, because a list with only severe changes does not show all of them.
The engine would need 2 shows at the same time, a command for the changes that go to the stage, and a fade between the 2 shows.
Go, the page, Blackout and the Grand Master would work on the show of the stage, and the engine would find the active cue in the new show by its id.

# Choices and the real beam

Code: `ranges.js` (what the values of a channel do), `Choices.jsx` (the control), `beam.js` (the drawing).

**In the window**
- A channel with ranges shows buttons: gobos with their picture, colours with their colour, and prism, shutter and programs with their name. If the range has an amount, 1 slider beside the buttons sets it.
- A channel with only 1 amount, or with a row of numbers such as 0.1 s to 25 s, stays a slider.
- A press on the name of the channel, or on Beam or Colour at the left, shows all choices large. "Between 2 slots" adds the split colours and the split gobos.
- With several types selected, a channel shows the choices that all of them have. Each type gets its own DMX value. "mixed" shows when the fixtures have different choices.
- The value field takes the name or the number of a choice.
- The value field always sets a channel that the tab of Channels shows: the channel that he used last, or else the first one of the tab. Back on All, it sets the same channel. The name of this channel is underlined.
- Rig draws the beam of each head with gobo, prism, focus, zoom, iris, frost, wheel colour and rotation. For a selected fixture with light and a gobo or a prism, a wide Rig shows the beam on a wall beside the picture.
- I/O has no channel test. "Found on the network" lists each device that no output uses, and he can add several at once.
- A WLED device gives its size and its colours. "Add with panel" makes the output, the pixel panel that fits and the connection in 1 step of Undo. The panel goes to the next universes that no fixture and no other output uses. "Add" makes only the output, and then I/O details offers "Add panel". When the only panel of an output has another number of columns or rows, or other colours, than its device says, Doctor and I/O details show "Panel 32 x 10 RGBW" and "Device 32 x 16 RGB" with the button "Set panel to 32 x 16 RGB". The button changes this panel, keeps its wiring, and gives the output its universes of then, in 1 step of Undo. It waits for Accept as each new size of a panel does. Several panels on 1 output are no error.

**How it works**
- Each wheel, prism, rotation, shutter and program channel has a key: `G`, `G2`, `G3`. The best channel is first. The heads of 1 fixture share a key.
- A choice is stored by its meaning (the gobo picture, the colour, the name) and an amount from 0 to 1, not as a percent. So it still works after a change of type or mode, in a copy, in a palette and in a group.
- When a type does not have the choice, it keeps its own value. Changes and Fixture details say what is missing, for example "Gobo 6".
- An old percent still works, and goes to the best channel.
- A shutter that nobody set is open, also when DMX 0 is closed.
- Wheels, prisms and shutters change at the start of a fade. Zoom, focus, iris and frost fade.
- The 2 lamps of the Hero have different colours: the wheel colours the spot, and red, green, blue and white colour the wash. A colour palette sets both.

**What the engine of the real desk already has** (read in the code, not tested)
- `crates/fixture-library/src/capability.rs` reads the ranges: open, closed, colour, 2 colours, gobo with its picture, shake, prism with its facets, rotation and strobe.
- The Programmer has a gobo as a property of its own, and `crates/rig` finds the slot of a colour or a gobo.
- A range with no preset in the file has only its text there. `make_ranges.py` has the rules for these texts, and most ranges need them.
- I did not find: a prism as a value by its meaning, and the search for the same gobo on another wheel.

# Show, Song, Stage, Controller, Doctor

**The 6 screens:** Show, Programmer, Patch, I/O, Stage and Song. All are in view in the dock at 1280 points.

**1 way to hold and place a thing** (`things.js`)
- Cue stacks, palettes, gobos, FX, groups, functions and fixtures are things. The page, the timeline, the phases, the controller and the stage are targets.
- A target says which kinds it takes, what a drop does, and why it refuses. The Library shows only what a target on the screen takes.
- A drag, P and a press, a double press, Enter, and a press with a free place selected do the same at each target, also in Stage. In a search, the first Enter only selects the first result, and the next Enter adds it. Escape gives up.
- Shift and Command select several things. 1 drag or 1 Enter then puts all of them in a row, and 1 Undo takes all of them back. After Enter the keys stay in the Library: Down, Enter adds the next one.
- With no result, the search says so and offers the next step. In Programmer and Stage, Command K goes to a field of this screen.
- **Gobos** come from the patch (`gobosOf` in `store.js`). Nobody has to store them. A gobo with no picture in the fixture file shows its number in a broken ring, in each place: button, Rig, Stage and page.
- **Strobe** is an FX with 4 flashes in each beat. In the real desk, the engine must use the shutter of a fixture that has one.

**Show**
- **A long name on a button:** the start of the name is always in view. On a button that is 1 cell high, the name has 2 lines at most and ends with "...", the line below it is complete, and the picture keeps a third of the button. The tooltip has the complete name. **D3**
- **A low page:** a row is never lower than 1 line of a name. When the page has no room for all rows, it scrolls, and it opens at its first row with a button. A low button has only the name and the state, and no picture. **D3**
- **A covered button comes back.** A button that another one covers fully waits under it, and Running says "Then Red". When the new one stops, the old one plays again. Stop all also stops those that wait. A Solo group still stops the others.
- **Stop all is the same as Stop in each line of Running.** It stops the cue stacks and the songs and turns PERFORM off, with the deck playing or paused, so Running is empty after it. Record live and the values of the Programmer stay. A deck that plays then starts no show until he turns PERFORM on. **D3**
- Backspace removes only a button that he selected with a right-click. It does not remove a button that he only played.
- A drag with the right button moves a button. In Edit page, no press plays, and each drag moves. Another screen ends Edit page.
- Fill the page makes only colours that the fixtures have. It leaves out a group with the same fixtures as All, and it adds Strobe and a row of gobos.
- A palette, a gobo or an FX works only on the fixtures that can take it, and Running has their names. When a group cannot take it, the button is off and says why.
- **Each small picture shows the real rig.** Fixtures that get no light are there too, and dark. The picture has the level of the cue stack, and a button with a level below 100 says it.
- A cue stack at level 0 gives nothing and takes nothing from the others.
- A button that waits under another one has a dashed frame and the word Waiting.
- Fill the page uses short names: Red Pars, Circle Spots. A name that he gave to a group stays.
- A circle with a line through it shows a button with no light of its own, for example Circle. A flash shows a strobe.
- A new fader is empty, and it takes a cue stack from the Library. It shows "Off" while its cue stack is off.
- Button settings has 4 tabs that are always in view. In a narrow widget each setting is 1 line with a list.
- In Running, 4 cue stacks are in view at each size. A drag on the number changes the level.

**Programmer**
- Beam starts with gobo, prism, focus and zoom. Channels for a time and Autofocus are in Other. The name of a wheel stays in view. Each tab opens at the top.
- Save makes a palette with 1 press. The name and the picture come from the gobo or the colour. Edit gives palettes new values or removes them.
- After Save, the new palette is in view and has a light frame, also when the filter hid it. The next palette that he applies removes the frame. With the same values as an existing palette, Save makes no copy: the existing palette is in view with the frame, and the desk says "Already saved". A new group and a new saved FX are in view too.
- A name that does not fit keeps the number at its end: only the text before the number is cut.
- Palettes and FX show 1 attribute or all of them. On a screen with the Stage they start with Position.
- Programmer values has a row of its own for a group.
- The beam of the selected head stands beside the Rig, and only when it has light.

**Song**
- **The light follows the song that plays, and never the song that he looks at.** This is the same for Play and for PERFORM. The header says "Light: Titan", and a press on it shows this song again. `run` in `song-store.js` is the song that gives the light, and `open` is the song on the screen.
- **With PERFORM on, the open song changes with the master song.** This starts when PERFORM goes on, also from a button or a controller, and also while another song is open. The Timeline, Cues of the song and Auto-DJ then show the new master song, and the Timeline says "Follows the master". When the operator opens another song after that, it stays open until he presses the name of the master song, or turns PERFORM off and on. During a drag, while he types in a field, and for 10 seconds after he changed a selected cue or phase, the open song does not change. This is a rule of the window. **D3**
- **A narrow Timeline** leaves out complete facts and never cuts into the next one. They go in this order: the names of the stems, Auto-DJ, the phase, the buttons for the zoom, the deck with the song, Play, and the bar. The time, Record live and PERFORM stay. **D3**
- Space is always Play and Pause while the Timeline is on the screen. Go has the key G there. R is always Record live there, and Save for the values has the key C. Save as new cue stays Shift S. While the song plays, a press on a page button does not change the line of actions.
- Record live also records a press that stops a light. The timeline shows "Wave off" up to the end of the phase.
- When Record live goes off, and when a show opens, each take loses what is left of an older take for under a quarter of a beat at the edge of a new part. The light before the edge goes on up to the next entry. A press of the operator stays, also a short one.
- While Record live is on, a red button in the dock says on each screen into which song the desk records: "Record live" and the name of the song, or what Record live waits for, with the words of the Timeline. The name changes when the other song becomes the master. A press opens Song with this song. (D3)
- Add songs opens the selector of the system for files or for a folder. A drop from the Finder does the same. The mockup reads only the names, and the list says "simulated analysis".
- Near the start of a phase, a drag goes to this start and says "Start of Drop 2". A cue with a strobe starts with 2 bars.
- 1 bar later, 1 bar earlier and the arrow keys move a cue by exactly 1 bar, and Shift with an arrow key by exactly 1 beat. A cue between 2 bars stays between 2 bars. A phase starts only on a bar. Only a drag goes to the lines of the bars.
- Cues of the song has the pictures and the selection of Cue stack. A new time goes to all selected cues. The length is also in the line of actions.
- Fill the phases is a line above the list, for this song or for all songs. The Library is in the left column with the Song list, and 1 of them is open.
- Each line of the waveform has the colours of the stems of its bar, each in the proportion of its level: kick and bass in the middle, then instruments, then vocal, and hihat at the two ends. The height is the peak. The tooltip says the bar and the level of each stem. A strip below the waveform has the colour of the light of most fixtures, and a light of fewer fixtures is a thin line in it.

**Stage**
- While heads are selected, a press on a panel aims them. Shift, the list, or a press with no head selected selects the panel.
- "A person" gives the point a height of 1.6 m, and a figure shows the depth.
- A position palette that he saves after Point keeps the point in the room. When the truss, the room or a fixture moves, the heads get new pan and tilt for it, also in the cues.
- Panels stand beside each other when he puts several of them on 1 carrier, and in several lines when 1 line has no room. Width and height go to all selected panels. Space evenly works for panels and for lamps, each with their own sort.
- Room and Clear selection are always 1 press away. A drag moves the truss: up and down from the front, to the front and the back from above. This works while no head is selected.
- New heads go to the free places of a truss. "Space all on the truss" uses the full length.
- A fixture with no output has an orange mark in the picture and in the list. A panel stays inside the walls. Pan and tilt are in degrees.
- Light of 1 colour keeps its colour where beams overlap.

**I/O**
- The first look has wide universes. Controller and Library are strips. Map controls (M) of the selected controller opens both, and a second press closes both.
- He drags a cue stack, a palette, a gobo, an FX, a group, a function or a screen to a control. Play, Record live, PERFORM and Release are functions too.
- 1 thing is selected: an input, an output, or universes. Connect works from both ends: from a universe it asks for the output, and from an output it asks for the universe.
- A pad with no colour of its own shows the picture of its light. A place on a page has the words "row 4, button 7".
- VirtualDJ shows the song, the time and the tempo of the deck from the clock of Song. The tempo comes from it while it is connected.

**Doctor** opens from the state of the rig in the dock. It shows what is wrong, why, and 1 button that shows the place or repairs it. Blackout and a master below 10 are reasons too. The load is 1 line. `faults()` in `store.js` decides what it shows.

**Grand Master:** only a drag moves it, and a press alone does nothing.

**Undo:** to open or collapse a panel is no step. For all else, see the part "Undo and keys" at the end.

**Engine** has no screen. Load, Output rates, Messages and Session log are widgets. Load starts with 1 line, and Details has the times. Output rates says "Simulated".

**Edit screen:** the list of widgets opens at the top and stays open until he closes it. `bring` in `parts.jsx` scrolls only 1 box. Do not use scrollIntoView in a widget: it also scrolls the list with the small pictures.

**Remove a cue stack** in the Library says what uses it: buttons, controls of the controller and songs. When a control or a song uses it, the removal is in Changes, and Reject puts it back in each cell.

**Speed** (1728 x 1000, headless Chromium, M1 Max, page from this computer): each screen shows 60 pictures each second with the Garage.
- For the real desk: calculate the values of a fixture 1 time and not for each pixel, when no pixel has values of its own.
- For the real desk: a queue of pictures must draw at least 1 in each frame. With a limit from the start of the frame, the pictures stay empty when the rest of the frame is slow.

**Not done, with the reason**
- Rekordbox and players on the network as a source for PERFORM: PRODUCT.md has only VirtualDJ. I/O shows them as not available.
- The words Doctor, Phases and Fill the phases stay. The owner and GLOSSARY.md use them.
- Pin, takes and Compare in Song are not in the mockup. The Preview does not show the light of a function. The desk has no real MIDI and no sound.

# FX scripts and Start from scratch

Code: `scripts.js` (1 script), `shapes.js` (the shapes in the same form), `fxrun.js` (layers, order, fades, rows and columns), `music.js` (simulated music), `Fx.jsx` (the 5 widgets), `tours.js` (the ways as data), `Tour.jsx`.

**The FX screen**
- Widgets: FX library, FX preview, Drives, Layers, FX settings. The 70 scripts and the 11 shapes are the same kind of thing.
- An FX has layers, drives and a name. A saved FX is in the Library as each other thing. When he replaces it, each cue with it gets the new values. A press on another script or shape for the selected layer makes it a new FX: Save then proposes the name of this script, and a number only when the name is taken. A saved FX with changed settings gets its own name with a number.
- Each light of the selection is a point of the picture. 1 fixture has its own shape, bars of 1 size stand below each other, a panel gives its size to the others, and all else is a line. In Arrange he sets rows and columns, and drags a light to its place. A group keeps this grid.
- On stage puts the FX into the Programmer. While it is there, each change goes to the stage.
- FX preview shows the FX before it is on the stage, as if nothing else plays. While the FX that is open plays live on the fixtures in For, FX preview shows what these fixtures get in the output. A panel with rows keeps its form, as in the Rig. **D3**
- A new colour takes the place of an FX that drives colour. A dark fixture gets its dimmer at 100, but only a fixture that the FX drives.

**Start from scratch:** a second page with the same code and `data-start="empty"`. It differs from the first page only in its songs and in the devices on the network. See also "The starter guide" at the end. A step is a sentence, a place (widget and thing) and a question to the store. A step with `keep` comes back after Undo. The button Guides is at the top of both pages.

**What the engine of the real desk needs** (read in the code, not tested)
- **Drives:** `FxGives` has Colour or Brightness, 1 at a time. It must be a set of channels: Colour, White, Amber, UV, Lime, Dimmer, Strobe, Zoom, Focus, Iris. A channel that is not in the set keeps its value.
- Each channel gets the brightest of red, green and blue. The engine now takes a grey (`brightness` in `layers.rs`), so a pure blue picture gives only 11 % to Amber.
- Strobe goes to the range Strobe of the shutter, and below 5 % the shutter is open.
- A wheel goes to the nearest slot. A fixture with only a wheel also gets its dimmer from the picture.
- **Grid of a group:** columns, rows, and the cell of each head. Also for a selection with no group.
- **Several layers in 1 FX** with a name, on, level and mix. Now each layer is an FX of the cue, and its Size is the level.
- **New for each layer:** background, offset X and Y, invert, order, direction, length of 1 round, fade in, hold, fade out.
- Order and Backward work for each script: the engine keeps the pictures of 1 round (8 for each beat) and plays them again. A script cannot run backward itself.
- **Speed** must also change the time of the script (`Frame.time`), and not only `elapsed`. Without it, only 16 of 70 scripts take a speed. With it, 58 do, and the other 12 only follow the sound or stand still. "Follows Tempo" also multiplies it with tempo / 120.
- **Preview without the stage:** the engine must draw an FX that is not in a cue, for a selection, and send the picture to the window.
- A movement (Circle, Eight, Line) can be a layer, so pan and tilt belong to the same FX.

**Not in the mockup:** a script that he adds does not run. Text, image and animation of the QLC+ RGB Matrix. A range for each channel, for example Zoom from 20 to 60.

# Undo and keys

This part has the 2 rules that the real desk needs.

**Undo: a step has the whole desk as it was before it**
- It has the show, the values of the Programmer, the levels, what plays, what is selected, and the screen. Undo gives all of it back together. There is no list of special cases.
- Each change of a level is a step: a cue stack, a group master, the Grand Master, and a fader of the controller. 1 drag is 1 step.
- A step that changes nothing is no step, and it does not empty Redo.
- A cue plays by its id and not by its number. So Remove cue, Move cue and their Undo never change the light. Edit cue also keeps the id of its cue.
- Go, Stop and a press on a button are no steps. What he started or stopped after a step stays when he presses Undo. The same is true for a tempo that he taps, and the show saves this tempo as whole BPM. Blackout and Highlight are no steps.
- "Undo live" compares what gives the light now with what gives it after the press. The button shows it only when they are different.
- New show and Open are steps with a name, "Open Garage". Undo comes to them only after all later steps. The numbers of things go on over all shows, so a thing of the old show is never taken for one of the new show.
- A step must start before anything else changes. When a function first clears the selection and then changes the show, Undo gives back the wrong selection.
- For the engine: cues need an id in playback, levels need a command that Undo knows, and "what did this step start or stop" must be in the answer of a command.

**Keys: 1 rule for all widgets** (`keys.js`)
- Tab goes to the next widget, and Shift and Tab to the one before. Each widget is 1 stop. The dock is 1 stop too.
- The arrows go through the things of the widget, to the nearest one in this direction. At the end of a line they go to what is inside of the thing, for example the times of a cue, and then to the next line.
- The thing with the frame is the one that Enter presses. A typed number goes to it when it is a slider or a fader: a small field opens over it.
- A key that the dock shows works. After a press with the mouse, an arrow runs the action of the dock that has this arrow as its key. In a text field, and while the arrows go through things, the dock does not show the keys that do something else there.
- An arrow also selects the thing when the actions work on the selected thing: a button of the page, a cue, a universe, an output, a fixture type. Enter then plays the button, goes to the cue, connects the universe or takes the type.
- Space is always Go, also while a button has the frame. With a Timeline on the screen it is Play.
- While Save as new cue waits, the arrows go through the cells, and Enter saves. After the name, the frame is on the next free cell.
- A command that waits for a place says both ways, for example "Save: click a cell, or Return". Enter on a cell also puts down what Place of the Library holds. While Save group waits, the arrows go past the fixtures to a group and select nothing, and Enter on the group saves them.
- A field for 2 values, for example Pan and tilt or the colour wheel, takes the arrows only after a click in it or after Enter. An arrow moves the point by 1, and Shift and an arrow by 10. Enter, Escape or Tab ends it.
- New keys: Alt and an arrow moves a cue up or down. Page Up and Page Down change the page.
- The mouse leaves no frame. After a press with the mouse, the first arrow starts at the selected thing.
- A widget does nothing for this. Its buttons and fields are in reach as they are. Only a thing that is no button, or that the arrows also select, says it with `item`.
- A flash never takes the selection: Flash, and also a long press on Hybrid.

**2 errors of Solid that a builder can make again**
- A text with a condition in a prop (`value={a ? b : c}`) is a computation. Read in an event, it has no owner, so it stays after the widget is gone and stops the desk later. Read it in the component with createMemo, and use this in the event. `verdict-1/orphans.sh` finds them.
- `<Show keyed>{() => ...}</Show>` with no argument makes all of its content again at each change. A press on such a button gets lost. Write `{(_) => ...}`.

**Decisions** (assumed, to look at again)
- What he started after a step stays at Undo. The other way, an Undo of an old name would stop the light of now.
- N with values in the Programmer saves them, for a new cue stack and for a new cue.
- Enter on a fixture in the DMX map opens its name.
- Only level 0 takes nothing from the others. The decision for the desk (highest intensity on 1 priority level, Q24) is not in the mockup: there, the newest cue stack still gives the intensity.
- With no choice of his own, the desk selects the last mode with a dimmer, colour, pan and tilt, gobo, strobe and zoom, in this order of weight.
- A panel has at most 1024 columns, 1024 rows and 8192 pixels.
- Open: does an FX go on over a new steady look? The owner decides it. Nothing changed here.

# The starter guide

The owner: "I want the tour as new starter guide. If you have a fresh show, to help you create, but it can also be skipped."

- A fresh show opens with the start view "Where do you want to start?": at the first start, and after New in the menu File. This is the same on both pages. A show with something in it never opens it.
- The start view is over the widgets. The menu, the line of actions and the dock stay in view. Undo, Blackout and all other keys work.
- **Skip** is at the top right, and Escape does the same. After Skip, the guide does not come back in this show. Another screen, or the first thing in the show, also ends it.
- Guides at the top opens the start view at any time. The same button then says "Back to the desk". The card "Show me the empty desk" is gone.
- What he creates in a guide stays in his show. A way that he finished has "✓ Done", and the end of a guide offers the other ways.
- There is no question: no "Do not show again", and no "Start a new show first".
- The show keeps the state of the guide: `guide: { seen, done }`. It is no step of Undo. Undo of New brings the old show back with its own state.

# MIDI controllers

Code: `profiles.js` (calculations), `make_profiles.py`, `Midi.jsx` (drawing, details, messages), "the controllers" in `store.js`.

- **Found** is 1 part for inputs and outputs. Add puts a controller in use, with the profile that fits the name of its port. When he plugs one in, the line of actions says "Launchpad Mini MK3 found" on each screen, with the button Add.
- **A controller in the show** is a name, a port and a profile. A mapping belongs to 1 controller and 1 control. The mockup gives the 1 controller of an old show its old mappings.
- **Another profile:** with 2 drawings, a mapping stays at its place. Else it stays with its message (Note or CC). The line says "Kept 6 of 7 mappings". Only Undo brings the others back.
- **Page:** each controller follows the open page, or keeps 1 page. Then Next page and the buttons Page 1 to 8 of its profile change only its own page. Each screen says in Edit screen what the pads do: Play the page, or Set values. The screen Programmer has Set values at first, and each other screen and each new screen has Play the page. With Set values, a controller sets the values of the Programmer: the keys at the right select the attribute, the keys below select groups and fixtures, and the pads do not play the page. The widget Page then says "Pads set values". The release of a pad ends what its press started, also after another screen shows. In Note Mode, the pads of the APC mini mk2 send on its port Notes, and the desk says how to leave Note Mode.
- **Not connected:** he can still give functions to its controls. Doctor shows it. Remove a controller with mappings is in Changes.
- **A profile with no drawing** shows its controls by kind. 32 profiles come from QLC+, and the notice is below the list of profiles.

**What the engine needs, more than fundamental 5** (read in the code, not tested)
- `midi/src/port.rs` opens only the first profile that has its port. It must open each controller in use, and tell the names of all ports, also of those with no profile.
- 2 controllers of 1 kind have the same port name. CoreMIDI gives each one a number (`unique_id`), and the show must keep it. When the number is new, the name decides, and he can take another port in the details.
- `Mapping` (`engine-core/src/api.rs`) has the name of a profile and of a control. It needs the controller.
- Generic MIDI: a control is a message with its MIDI channel. A CC that sends only 0 and 127 is a button. The mockup shows each CC as a fader.
- A profile without a drawing, without LEDs or without a function at the start must be valid. The channels of QLC+ need a reader: 0 is a CC, 128 a Note, and each 4096 is the next MIDI channel.
- The page of a controller, Functions off and the LED test belong to 1 controller. When the cable goes out, a button that he holds must end.

# Auto-DJ

**The bars of a rule** (widget Rule)
- A rule plays in All bars, the First N bars or the Last N bars of a phase.
- Only an end that moves has a handle. With All, both ends have one. With First N only the right end has one, and with Last N only the left end.
- To change from First N to Last N with a handle, the operator first drags the handle back to All. No drag changes First N to Last N in 1 step. The buttons under the bars select First 2, First 4, Last 4, Last 2 or All directly.
- A drag over the bars of a First N rule moves only its end, and a drag over the bars of a Last N rule moves only its start. With All, the drag selects the first bars or the last bars, from the nearer end.
- Keys: the arrows go to a handle. There, the left and right arrows move it by 1 bar, and with Shift by 10 bars. Home and End move it as far as it goes. A typed number is the bar where it goes. 1 bar always stays.

**Own cues of a song while Auto-DJ is on**
- An own cue or a recorded cue stack that sets an intensity wins while the desk plays it. In all other times the rules play.
- An own cue with no intensity, for example with only a Circle, does not stop the rules. The rule plays below it, and the values of the own cue win. In a cue stack with more than 1 cue, the cue that plays now counts. A cue that contains cue stacks sets an intensity when 1 of them does. With no rule there, the bar counts as empty. **D3**
- The operator stops a recorded cue stack: the rule plays from this moment, at the place where it would be, with its Fade in. At the next play of the song, and after a jump, the recorded cue stack plays again.
- In Running, each cue stack that a song plays has its own line below the song, with "Cue of this song" or its rule, and its Stop. This Stop ends only this cue stack. The button of the song says "Stop song". **D3**
- In a mix, only the master song plays its recording. In the other song, the rules also play in the times of its recording.
- Stop all also stops the rules.

# Engine screen

The owner: "Architecture visualization should flow into the engine page."

- **1 drawing, 2 uses.** `MapPicture.jsx` draws the parts and the ways from `architecture.json`. The page Architecture explains with it. The widget **Engine map** (`Engine.jsx`) shows with it what each part does now. `engine.js` has the numbers, `load.js` the times.
- **Engine screen** (Command 8): Engine map, Engine details, Session log, Messages. The widgets Load and Output rates are gone, because the map and its details show more.
- **A press** runs through the parts to the light 1 time. The entrance says the last command and who sent it: the mouse, the keys, or the name of the controller.
- **An error** is red at its part. Orange is what he did himself (Blackout, Grand Master below 10, an address to set) or a script that is too slow. The map, Doctor and the dock read 1 list, `faults()`. Each error now has its part.
- **Doctor also says** "The light comes late" (longer than 1 frame) and "<name of the script> is too slow" (it misses frames).
- **The session log** also has Blackout, and each error of an output or of the light when it starts and ends ("Solved: ...").
- **Real in the mockup:** frames, times, commands, answer to a press, widgets, pictures, size of the show, missed frames, messages. **Simulated,** and the map says it 1 time: outputs, controllers, storage.

**What the real engine reports today** (read, not run): `crates/projection` answers with parts, their state and readings, incidents with cause and reach, and the last press with its times and its output (`Answer`, `PartNow`, `Press`, `Incident`). `HealthSample` (engine-core/health.rs) has the frames, late frames and outages of an output. The windows, VirtualDJ, audio, presses, frame, outputs and FX are parts of it.
**What it must report too:** the command and its sender by name; commands in 1 second; the previews with their time; the size of the show and if all changes are stored; and for each of these numbers the last 5 minutes, also before somebody looks. It must name the 10 parts of `architecture.json`, or the window must translate its own parts to them. `api.rs` has none of these numbers.

