# A-r2: UX and UI defects, catalog pages `#/top.*` (state 9f75f2a)

1. **Workspace tabs lose keyboard focus after one step.** Where: `#/top.workspaces`. Focus the Console tab, press Right arrow: Songs opens, focus falls to the page body, the next arrow does nothing. A mouse press on a tab drops focus the same way. Keys 1 to 6 outside a text field open nothing. Why: the page itself says "1 to 6 from anywhere outside a text field. In the tabs, arrows move and open". A keyboard user gets one step, then has to tab back in from the top. Sure.

2. **Indicators: "ready" and "on" look almost the same and read the same.** Where: `#/top.indicator.lock`, `.recording`, `.autopilot`, `.dj`, "Its states". The only visible difference is a 12 px lamp in rgb(196,187,173) against rgb(244,239,230), same word, same weight. Both carry `aria-pressed="true"`. Why: "is the lock (or the recording) in effect now, or only armed" hangs on two near-equal greys, colour alone. Sure.

3. **Show file menu never shows a menu and does not close as written.** Where: `#/top.show`. A press fills the button and nothing else appears: no name field, no New, Open, Save as. Escape and a press outside leave it open. The button uses `aria-pressed`, no `aria-expanded`, no `aria-haspopup` (`ui/src/kit/Button.tsx:140` gives `aria-expanded` only to the chevron mark). Why: the page says "Escape and a press outside close it too". A screen reader hears a toggle, not a menu. Sure.

4. **Escape does not end Learn.** Where: `#/top.learn`. Press Learn ("Pick a control"), press Escape, on the button or from the body: Learn stays on. Why: the page says "Escape ends Learn from anywhere", and `#/top.learn.cancel` is marked "remove" on the ground that Escape does this job. Sure.

5. **Space does not black out.** Where: `#/top.blackout`. With focus outside any field, Space held down sends nothing and the button stays "Blackout". Why: the page says "Space, outside a text field: dark while it is down". The panic key of the desk cannot be tried or reviewed. Sure on the page, likely for the product.

6. **A control that is off cannot be reached by keyboard, so its reason is skipped.** Where: `#/top.undo`, `#/top.redo`, `#/top.learn`, `#/top.live`, `#/top.blackout`, frames "Engine not connected", "Nothing to undo", "Locked while LIVE is on". The buttons are natively `disabled`: Tab jumps over them, the reason line lives inside the button. Why: a keyboard or screen reader user never learns why Blackout or Undo is missing mid show. Likely.

7. **"from Tap": the press removes the control and drops focus.** Where: `#/top.tempo.source`, Alone. Enter on "from Tap" sends ReleaseTempo, the stage then says "Not there" under a head that still says "works", focus is on the page body. Why: no word says where the beat went (the page promises "the words turn to the name of the feed"), and the keyboard user loses the place. Sure.

8. **An empty show name is taken.** Where: `#/top.show.name`. Clear the field, press Enter: "RenameShow" is sent with no name, no refusal, no hint. Why: the page says the name "is the name of its file too". AGENTS.md: "No invalid project state: a command that would make one is refused". Likely.

9. **Trouble mark appears without being announced, and its first frame contradicts itself.** Where: `#/top.trouble`. The mark has no `role="status"` or `aria-live`, though it "appears with the trouble". The "Alone" frame says the usual state (engine connected, lights patched) and shows "No lights connected", while "LIVE off" for the same state says "Not there, nothing is wrong". Why: a screen reader user misses "Output lost" mid show. The reader of the page cannot tell when the mark shows. Likely.

10. **Blackout uses one name for two states.** Where: `#/top.blackout`, "Its states" and "State machine". The frame headed "held" is machine state "flash" (finger down). The machine row "held" is Space down. Why: reviewer and builder read "held" and mean different states. `docs/coding.md`: state machines written down. Sure.

11. **Now strip shows things running in a state described as nothing running.** Where: `#/top.now-strip`, Alone and every situation. The frame text says "nothing held, no song, autopilot off", the strip shows Manual "Warm wash" and Show "Chase L-R" in all 14 situations alike. The whole strip is one button with no sign it can be pressed. Why: words and picture disagree, and "opens the Console" is not discoverable. Likely.

12. **Show file button says "Closed" under the show name, sometimes.** Where: `#/top.show`. First draw: "Friday at the Loft". After one open and close, and in the "closed" state frame: "Friday at the Loft / Closed". Why: the same state has two looks, and "Closed" under a show name reads as "the show file is closed", not "the menu is closed". Sure.

Minutes spent: 8
