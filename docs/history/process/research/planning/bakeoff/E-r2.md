# E-r2: defects on the `#/console.*` catalog pages (state 9f75f2a)

Checked in a headless Chromium at 1400 x 1000: all 30 pages read, 80 single frames looked at, keyboard played on fader, XY, tabs, speed, lists, fields, pad, widget frame and corner.

1. **The reason a button is off cannot be read.**
   - Where: `#/console.running.release` and `#/console.running.stop`, frame "Engine not connected". Rule at `ui/src/kit/kit.css:113`.
   - Meets: a dashed "Release" (or "Stop") with an empty second line. The line holds "Engine not connected" in ink `rgb(28, 26, 23)` on the dark stage, contrast 1:1.
   - Why: the only word that says why the control is dead is invisible. The button keeps `is-filled` while off, so the reason takes the ink colour without the fill behind it.
   - Sure.

2. **Autopilot on or off says "Waits for LIVE" in every state.**
   - Where: `#/console.autopilot.on`, frames "on", "off", "LIVE on", "Lock on", "Recording on", "Autopilot on", and "Alone" after a press.
   - Meets: filled yellow and running, it still reads "Waits for LIVE". Turned off, it reads "Waits for LIVE" and looks the same as "waits for LIVE" (outline only). The caption of "off" promises "Empty lamp, word struck through", none is drawn. The caption of "on" says "Recording is red".
   - Why: the row says "Its word and the indicator's lamp change together". Off and ready cannot be told apart, so a person cannot see whether the autopilot will start with LIVE.
   - Sure.

3. **One arrow key and the keyboard is out of the tabs and the speed switch.**
   - Where: `#/console.pages` and `#/console.speed`, frame "Alone". Key handler at `ui/src/kit/Picker.tsx:67` picks and never focuses.
   - Meets: focus on "Main", ArrowRight selects "Movers", focus drops to the page body. The next arrow does nothing. A mouse click on a tab loses focus the same way.
   - Why: tabs and radios must carry focus with the selection. A keyboard or screen reader user has to tab back from the top of the page after every step.
   - Sure.

4. **"It is the first" next to "Cue 2 of 4".**
   - Where: `#/console.cue.move` and `#/console.page.move`, state frames "first: no 'earlier'" and "last: no 'later'".
   - Meets: Earlier is off with "It is the first" while the place between the buttons reads "Cue 2 of 4". Later is off with "It is the last" beside "Page 2 of 3".
   - Why: the reason and the place contradict each other in the same control.
   - Sure.

5. **A page can be named with nothing.**
   - Where: `#/console.page.name` and `#/console.widget.words`, frame "Alone". `ui/src/kit/Field.tsx:56`.
   - Meets: empty text or three spaces plus Enter sends `RenamePage` (and `SetWidgetWords`). 80 characters are taken too, there is no limit.
   - Why: a tab with no name cannot be read or told from its neighbour. AGENTS.md: "No invalid project state: a command that would make one is refused".
   - Likely (the engine may refuse it, the screen does not).

6. **Typed text that was never saved stays in the field.**
   - Where: `#/console.page.name`, frame "Alone". `ui/src/kit/Field.tsx:56-57`.
   - Meets: type "Other", press Tab. Nothing is sent, the field keeps showing "Other" and no sign says it is not saved.
   - Why: the field shows a name the page does not have. Only Enter saves, and nothing on screen says so.
   - Likely.

7. **Running always counts 3.**
   - Where: `#/console.running.fold`, every frame.
   - Meets: "Running 3" in "Alone" (its own text: nothing held, no song, autopilot off), in "Nothing patched" (no looks at all) and in "Something held". Folded and unfolded differ only by the chevron.
   - Why: the count contradicts the situation written above it, so the page cannot be reviewed for what the count means. A bare "3" also has no word: a screen reader says "Running 3".
   - Sure (the contradiction), likely (the bare number).

8. **The autopilot button has three different spoken names.**
   - Where: `#/console.autopilot.on`. `ui/src/kit/Button.tsx:142`.
   - Meets: ready state is announced "Autopilot: ready, starts with LIVE", the screen says "Waits for LIVE". States "on" and "off" have no `aria-label`, so off is announced "Autopilot Waits for LIVE, not pressed".
   - Why: the spoken name differs from the visible words in one state and is wrong in the others.
   - Sure.

9. **Arranging by keyboard gives nothing back.**
   - Where: `#/console.widget.resize` and `#/console.widget.frame`, frame "Alone".
   - Meets: the corner is a focusable `role="separator"` with no `aria-valuenow`. Each arrow sends `PlaceWidget where it landed`, five ArrowLeft in a row too, and nothing on screen or in the name changes. On the frame, Shift and arrows leaves "4 x 3" as it was, Delete sends `RemoveWidget` and the widget stays.
   - Why: a keyboard user cannot tell the size, whether the smallest size was hit, or that the widget is gone. A focusable separator needs a value (ARIA).
   - Likely (part may be the catalog specimen not following the command).

10. **"Pick a look" is one of the looks.**
    - Where: `#/console.cue.add`, frame "Alone".
    - Meets: the open list offers "Pick a look" as its first option, marked selected. After adding "Warm wash" the button reads "Warm wash" like a setting, not an add that is ready for the next look.
    - Why: a hint is offered as a choice, and the control looks as if it holds a value. Adding the same look twice in a row has no visible way.
    - Likely.

11. **"Surprise me" page: half a sentence, and the button does nothing.**
    - Where: `#/console.surprise`. `ui/src/controls/rows/console.ts:166-177`.
    - Meets: "Sends: Nothing. It changes" and under each frame "Sends nothing: it changes", both end without an object. The gesture says "Starts a random look", a press sends no command. The description starts "In the mockup:".
    - Why: broken words, and a play button that fires nothing while "On screen" promises a pressed look and engine state.
    - Sure (the cut sentence), likely (the rest: the control is marked "remove").

12. **Learn mode is only a dashed outline.**
    - Where: `#/console.pad`, `#/console.fader`, `#/console.cue.go`, frame "Learn mode".
    - Meets: the pad is announced "Warm wash, not pressed" as in the usual state. Enter sends `StartLearn console.pad`, the pad shows nothing new.
    - Why: a screen reader user is never told that the press will map the pad and not play it, and nobody gets feedback that it was picked.
    - Likely.

Minutes spent: 8
