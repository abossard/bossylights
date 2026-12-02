# UX/UI defects: `#/console.*` catalog pages (30)

1. **Arrow keys and clicks drop the focus in segments and tabs**
   - Where: `#/console.speed`, `#/console.pages`. Code: `ui/src/kit/Picker.tsx:67-72` (`key` calls `onPick` and never moves focus).
   - What a person meets: on Speed, focus "normal" and press ArrowRight. `SetSpeed double` is sent, but focus jumps to `<body>`. Clicking the "Movers" tab also leaves focus on `<body>`. On Pages, ArrowRight moves focus off the tab and selects nothing, and Enter after it does nothing.
   - Why: the gesture row says "Tab to the group, arrows move and pick". A keyboard user loses their place after every step and has to Tab back in from the top of the page.
   - Sure (measured with Playwright).

2. **The autopilot toggle says "Waits for LIVE" in every state**
   - Where: `#/console.autopilot.on`. Code: `ui/src/catalog/samples.ts:36`, `ui/src/catalog/look.ts:114`.
   - What a person meets: the states "on" and "off" and the cards LIVE on, Lock on, Recording on and Autopilot on all read "Waits for LIVE". Off and on differ only by fill. The Alone card says "autopilot off" but shows the button pressed and in the "ready" look.
   - Why: in "LIVE on" the words say the opposite of what is happening. Off cannot be told from ready by its words (rule: errors and states are stated plainly, state shown in words).
   - Sure.

3. **The autopilot button's spoken name differs from its visible words**
   - Where: `#/console.autopilot.on`. Code: `ui/src/kit/Button.tsx:71`.
   - What a person meets: the screen reader says "Autopilot: ready, starts with LIVE" while the screen says "Waits for LIVE". It says the same "ready" name for a disabled button that reads "Engine not connected". The "off" state is still announced with the visible "Waits for LIVE".
   - Why: the visible label is not part of the accessible name (WCAG 2.5.3). Voice-control users cannot say what they see.
   - Likely.

4. **Surprise me does nothing, and its description is cut off**
   - Where: `#/console.surprise`.
   - What a person meets: Enter, Space and click all leave "Sent on this page" empty. The Sends row reads "Nothing. It changes" (an unfinished sentence). The gesture row says "Starts a random look", and the situations say "written into the Recorded row".
   - Why: a press with no feedback and no command. The words contradict themselves. AGENTS.md says nothing half-working is reachable.
   - Sure.

5. **"While editing" controls show as working in the Alone state, but the LIVE off card says they are not there**
   - Where: `#/console.widget.frame`, `.widget.resize`, `.widget.remove`, `.widget.plays`, `.widget.moves`, `.widget.words`, `.cue.move`, `.cue.add`, `.cue.take-out`, `.page.delete`, `.page.name`, `.page.move`, `.pages.add`, `.drawer.add`, `.done-editing`.
   - What a person meets: the Alone card says "usual state: LIVE off…" and shows the control as "works". The LIVE off card on the same page says "Not there. It appears with Edit surface" (Done editing: "Not editing").
   - Why: the same state is drawn two ways on one page, so the reviewer cannot tell which one is true.
   - Sure.

6. **The Running controls show running or held things when nothing runs**
   - Where: `#/console.running.release`, `#/console.running.stop`, `#/console.running.fold`.
   - What a person meets:
     - Alone ("nothing held, no song, autopilot off") shows a "Release Warm wash" chip, a "Stop Chase L-R" chip and "Running 3".
     - "Nothing patched" (no looks) still shows "Running 3".
     - Release all in the same Alone state says "Nothing held" and is off.
   - Why: the count and chips contradict the stated state and the sibling control.
   - Sure.

7. **Edit surface drops the focus when pressed**
   - Where: `#/console.edit-surface`.
   - What a person meets: Enter on "Edit surface" replaces it with "Done editing", and focus falls to `<body>`.
   - Why: a keyboard or screen reader user is thrown to the top of the page. Done editing, in the same place, is the natural next focus.
   - Sure (measured).

8. **Go and Back disagree about where the cue list is**
   - Where: `#/console.cue.go`, `#/console.cue.back`.
   - What a person meets: in Alone and LIVE off, Back is off with "Not started", while Go shows no position. In LIVE on, Lock on and the other cards, Back is on with no position, though nothing about the list changed. Go only shows a position under "Its states".
   - Why: switching LIVE does not move a cue list. Nobody can see which cue Go will start next.
   - Likely.

9. **The promised tempo line under Speed is missing**
   - Where: `#/console.speed`.
   - What a person meets: "On screen" says "The line under it says the tempo that results". No card shows such a line, only the three segments.
   - Why: the feedback for the choice (the resulting tempo) is missing everywhere.
   - Likely.

10. **The resize handle gives a screen reader nothing to hear**
    - Where: `#/console.widget.resize`.
    - What a person meets: a focusable `role=separator` "Corner of Pads. Drag, or use the arrows", with no `aria-valuenow` and no `aria-valuetext`. Arrow keys send `PlaceWidget`, but the name never says a size.
    - Why: a focusable separator needs a value. The size change is invisible to a screen reader, while the edit frame does say "4 x 3".
    - Likely.

11. **Fold Running contradicts itself on Learn**
    - Where: `#/console.running.fold`.
    - What a person meets: "On a controller: None" sits next to "Learn: Yes. A button or a value: one mapping". In the Alone card, the "Running 3" bar runs to the right edge of the preview, while the other cards keep a margin.
    - Why: a control cannot be learnable and have no controller mapping. The Alone layout differs from its siblings.
    - Likely (Learn), unsure (edge).

12. **Page tabs point at no panel**
    - Where: `#/console.pages`.
    - What a person meets: a `tablist` of Main, Movers and Pixels. Tabs have no `aria-controls`, and no `tabpanel` exists.
    - Why: a screen reader announces tabs but cannot reach or name what each one opens.
    - Unsure (the panel may live outside the catalog specimen).

Minutes spent: 6
