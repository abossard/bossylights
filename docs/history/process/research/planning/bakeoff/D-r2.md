# D-r2: defects on the 36 `#/patch.*` catalog pages

Checked in a headless browser at 1280 and 1500 px wide: text, accessibility tree, sizes, colours, presses and keys on the "Alone" specimen of each page.

1. **A toggle is dead after one on and off.**
   - Where: `#/patch.details.flash`, `#/patch.add-panel` (state "off" and the live "Alone" specimen). Source: `ui/src/catalog/look.ts:99-103`.
   - Meets: the state "off" is drawn as a disabled button that reads "Flash it / Off" ("Add a pixel panel / Off"). Press the live one on, then off: it turns into that disabled button and cannot be pressed again.
   - Why: "off" of a toggle means not pressed, not unavailable. "Off" is not a reason. A light cannot be flashed twice.
   - Sure.

2. **Arrow keys in a picker throw the keyboard focus away.**
   - Where: `#/patch.add.model`, `#/patch.add.mode`, `#/patch.panel.wiring` (tried). `#/patch.panel.pixel` is the same primitive (not tried). Source: `ui/src/kit/Picker.tsx:67-72`.
   - Meets: focus on the picked option, Arrow Right: the pick moves to the next option, the focus lands on the page body. The next arrow does nothing, Tab starts from the top of the page.
   - Why: the Gestures table says "Tab to the group, arrows move and pick". A keyboard or screen reader user can make exactly one step.
   - Sure.

3. **The keyboard rows of the two drag controls do not match what the keys do.**
   - Where: `#/patch.grid.light`, `#/patch.fixtures.order`.
   - Meets: grid light: the page says "Left and right move it by one address, up and down by a row of 32". With focus on the light, the arrows send nothing and nothing moves. Order grip: the page says keyboard "None", yet Arrow Down on it sends `ReorderFixture`. Its name says "Drag, or use the arrows" (keys or the Earlier and Later buttons, which are words, not arrows), and its role is `separator`.
   - Why: moving a light by keys is promised and absent. On the grip the page, the name and the behaviour say three different things.
   - Sure for what the keys do. Likely that the grid specimen is meant to answer keys.

4. **States the row itself decided on are not drawn.**
   - Where: `#/patch.details.address` (off at "First address", "Last address that fits"), `#/patch.details.move-to-free` (the name "Move to 37", off with "No free place in this universe", there only on a clash), `#/patch.panel.add` (off with the taken universe, "Save" when a panel is changed), `#/patch.add.back` (gone in step 1), `#/patch.add-lights` ("Continue adding (step 2 of 4)" reads only "Continue adding").
   - Meets: no "Its states" section on four of these pages. 20 presses on "Lower" leave "17" and never reach an off button. "Move to a free address" is there in every situation, clash or not.
   - Why: AGENTS.md gate for the real UI: "every element, in every situation". The states that carry a reason are the ones that cannot be approved here.
   - Sure.

5. **"Next" on a clash gives a reason that is none.**
   - Where: `#/patch.add.next`, state "off on a clash".
   - Meets: a disabled "Next" with "On a clash" under it.
   - Why: the row says the reason is "Pick a free address". "On a clash" does not say what to do, and the button loses the step it names ("Next: flash it").
   - Sure.

6. **A mode that does not fit turns the whole Mode list off.**
   - Where: `#/patch.details.mode`, state "off: no room at this address".
   - Meets: the list button itself is disabled with "No room at this address". In the open list of the live specimen all three modes are on, none is off with a reason.
   - Why: the row says "A mode that does not fit at this address is off and says so": one entry, not the list. Drawn like this, a person cannot pick the modes that do fit.
   - Likely.

7. **The Clash and Pixels marks are cut off.**
   - Where: `#/patch.universe` (states "has a clash", "pixels"), `#/patch.fixtures.light` (state "clash").
   - Meets: the row is wider than its stage, the mark at the right shows as "Cl" or "Pi". On `#/patch.universe` the "pixels" row also says "15 lights", and "Nothing patched" says "Universe 1 is there, empty" over a row that says "15 lights".
   - Why: the one word that names the trouble cannot be read. The numbers contradict the situation.
   - Sure.

8. **The universe search is labelled "Search lights".**
   - Where: `#/patch.universes.search`. Source: `ui/src/catalog/samples.ts:114`.
   - Meets: visible label and accessible name "Search lights" on a field that "narrows the list to a universe number or the name of a pixel panel".
   - Why: the label names another list. A person types a light name and gets nothing.
   - Sure.

9. **Fields take anything and say nothing.**
   - Where: `#/patch.panel.size`, `#/patch.panel.start`, `#/patch.details.name`.
   - Meets: "Columns and rows" is one text field holding "16 x 16", while the row says two numbers and the keyboard row says "Type a number, 1 or more". It takes "abc" and "0", "Start universe" takes "-5": no mark, no reason, no error state on the page. "Name of the light" emptied plus Enter sends `RenameFixture` with an empty name.
   - Why: docs/coding.md "errors as states", AGENTS.md "No invalid project state: refused, never allow and flag". No refused look exists to approve.
   - Sure for what happens. Likely for the empty name being wrong.

10. **A clash in the grid is told by colour only.**
    - Where: `#/patch.grid.light`, state "clash".
    - Meets: a red edge and a red bar. The text and the accessible name stay "PAR 3, 17 to 23".
    - Why: red on dark is the only signal. The list row of the same light carries the word "Clash", the grid does not. A screen reader hears no clash.
    - Likely.

11. **"Remove light" and "Remove panel" look and act like any quiet button.**
    - Where: `#/patch.details.remove`, `#/patch.panel.remove`.
    - Meets: one press sends `RemoveFixture` at once. Same plain look as "Change panel" beside it. LIVE on: "Its channels go to zero in the next frame".
    - Why: one slip mid-show darkens a light, with nothing that sets the button apart or slows the press. Undo is the only way back.
    - Unsure (may be the owner's choice, no rule found).

12. **Situation lines that are wrong for the control.**
    - Where and what:
      - `#/patch.fixtures.order` and `#/patch.details.mode`, LIVE on: "The light answers at its new place at once: it will jump". Neither changes the address.
      - `#/patch.details.remove`, Something held: "Works. What you hold stays on top", against "Its channels go to zero in the next frame".
      - `#/patch.add-lights`, Nothing patched: "It is the paper button: the one thing to do", drawn quiet like everywhere else. The paper look is on "Continue adding" instead.
    - Why: the line under a specimen is what the owner approves. These describe another control or another look.
    - Sure for the words. Likely for the paper look.

Minutes spent: 7
