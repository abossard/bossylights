# UX/UI defects, `#/top.*` catalog pages (20 pages)

1. **`#/top.workspaces`: arrow keys drop keyboard focus.** Focus a tab, press ArrowRight: the selection moves to Songs, but focus goes to `<body>`. A keyboard user is thrown out of the tab row after every arrow press. The page's own keyboard row says "In the tabs, arrows move and open". Sure.

2. **`#/top.trouble`, `#/top.learn.cancel`, `#/top.now-strip`: the Alone frame contradicts its own state.** Alone means "engine connected, lights patched, nothing held, no song". Still, Trouble shows a red "No lights connected" chip (the LIVE off frame next to it says "Not there, Nothing is wrong"). Cancel Learn shows a Cancel button while Learn is off (every situation says "Not there, Learn is off"). Now strip shows Manual "Warm wash" and Show "Chase L-R" running. A reviewer approves a picture of a state that cannot happen. Sure.

3. **`#/top.indicator.dj`, `.recording`, `.autopilot`, `.lock`: "ready" is announced as pressed.** In the ready state (mute lamp, "starts with LIVE", nothing in effect) the button has `aria-pressed=true`, the same as "on". A screen reader user hears "Recording, pressed" while nothing is recorded, and cannot tell ready from on except through the name text. Likely.

4. **`#/top.indicator.recording`, LIVE on and Lock on frames (`ui/src/catalog/samples.ts:190`): red "Recording: on" with no song.** These situations have no song playing. The page says recording happens only "while LIVE is on and a song plays". The lamp claims recording when nothing is written. Likely.

5. **`#/top.show`: the show file menu is a pressed toggle, not a menu.** Click: `aria-pressed` flips to true, no menu appears, and there is no `aria-expanded` or `aria-haspopup`. Escape does not close it (it stays pressed). The "closed" state's accessible name is "Friday at the Loft Closed", which reads as if the show file is closed. A screen reader user is not told a menu opened, and the name is wrong. Likely.

6. **`#/top.show.name`: an empty or spaces-only name is accepted.** Clear the field (or type three spaces) and press Enter: `RenameShow` is sent. There is no `aria-invalid` and no message. Rule (AGENTS.md, "No invalid project state"): a command that would make an invalid state is refused. Likely.

7. **`#/top.undo`, `#/top.redo`, `#/top.workspaces`: the "What it does" table contradicts itself.** "On a controller: None", then "Learn: Yes. A button or a value: one mapping". If it can be learned, a controller can drive it. One of the two rows is wrong. Sure.

8. **`#/top.blackout`: one word for two different states.** Under "Its states", the frame titled "held" is the machine state `flash` (finger down). The state machine table below has a separate `held` row, which means Space is down. A reader cannot match the frames to the table. Sure.

9. **`#/top.learn`: Escape does not end Learn. `#/top.workspaces`: digit keys do nothing.** After a click, Learn stays "Pick a control" and pressed after Escape. The keyboard row says "Escape ends Learn from anywhere". Pressing "3" outside a field leaves Songs selected. The row says "1 to 6 from anywhere". The keyboard paths the pages promise cannot be tried. Unsure (catalog frames may not bind global keys).

10. **`#/top.tempo.source`: the name does not say what a press does.** Visible and accessible name: "from Tap". A press gives the beat back to the feed, but nothing on the control says so. The page marks it "keep. It says what it is and what a press does", which it does not. Rule: AGENTS.md "Plain words", plus the page's own function-first test. Likely.

11. **`#/top.trouble`, `#/top.now-strip`, `#/top.show`: state frames have no description.** Under "Its states" ("no lights", "output lost", "no engine", "something runs", "nothing runs", "closed", "open"), the line that says what the person sees is an empty paragraph. The Blackout and indicator pages fill that line. A state goes to review without the words that define it. Likely.

12. **`#/top.indicator.dj`, `.autopilot`, `.lock`: Recording's wording copied onto them.** The "on" state text reads "Paper lamp: in effect now. Recording is red" on the DJ link, Autopilot and Lock pages. Also `#/top.learn.cancel`: its description starts "In the mockup: ends Learn", which talks about the mockup, not the control. Wrong or stray words on screen. Sure.

Minutes spent: 3 (sandbox wall clock, start to report)
