1. **Where:** `#/patch.grid.light` (`ui/src/catalog/Live.tsx:168`, `ui/src/controls/rows/patch.ts:103-113`)
   - **What a person meets:** Focusing the `PAR 3` grid block and pressing `ArrowRight` or `ArrowDown` sends nothing (`Nothing sent yet`) and leaves the address at `17 to 23`.
   - **Why it is a defect:** `Live.tsx:168` renders `Block kind="bar"` without `onNudge`, breaking the control's documented keyboard behaviour (`Left and right move it by one address, up and down by a row of 32`) and leaving keyboard users with no way to reposition a light in the grid.
   - **Certainty:** sure

2. **Where:** `#/patch.details.flash`, `#/patch.add-panel` (`ui/src/catalog/look.ts:78-81`, `ui/src/controls/rows/patch.ts:88,185`)
   - **What a person meets:** On both pages, `state:off` renders the toggle's normal inactive state as a disabled, unclickable button (`disabled: true`, `data-is="off"`, dashed border) labelled `Flash it / Off` and `Add a pixel panel / Off`.
   - **Why it is a defect:** `look.ts:79` treats `off` as a toggle state only when the control also has a state literally named `on`. Controls with `states: ["off", "flashing"]` or `states: ["off", "form shown"]` therefore display their normal unpressed state as disabled.
   - **Certainty:** sure

3. **Where:** `#/patch.add.model`, `#/patch.add.mode`, `#/patch.panel.wiring`, `#/patch.panel.pixel` (`ui/src/catalog/Live.tsx:73,110-115`, `ui/src/kit/Picker.tsx:86`)
   - **What a person meets:** Focusing an option on any of these four radio groups and pressing `ArrowRight` selects the next option and immediately drops keyboard focus onto `document.body`. Pressing `ArrowRight` a second time does nothing.
   - **Why it is a defect:** `Live.tsx` creates fresh option objects on every render (`named(l().options)`), causing Solid `<For>` to destroy and recreate every `<button role="radio">` DOM node on selection change and breaking WAI-ARIA radiogroup keyboard navigation.
   - **Certainty:** sure

4. **Where:** `#/patch.details.address`, `#/patch.fixtures.move` (`ui/src/kit/Field.tsx:41-43`, `ui/src/controls/rows/patch.ts:141-162`)
   - **What a person meets:** In `Engine not connected`, both buttons of `Field.steps` (`Lower`/`Higher` and `Earlier`/`Later`) embed `Engine not connected` inside each button (`["Engine not connected", "Engine not connected"]`), pushing `.c-stage` to `406 px` inside a `279 px` frame (`127 px` horizontal overflow). Even when active, `#/patch.details.address` (`270 px`), `#/patch.add.address` (`270 px`), and `#/patch.fixtures.move` (`263 px`; `285 px` in `state:last`) overflow their stages, and `#/patch.details.address` omits the end address (`with where it ends`) and its boundary off states (`First address`, `Last address that fits`).
   - **Why it is a defect:** Duplicates the off reason twice on one control, severely breaks horizontal layout at 1,280 px, and omits specified address range and boundary feedback.
   - **Certainty:** sure

5. **Where:** `#/patch.details.mode` (`ui/src/catalog/look.ts:81`, `ui/src/controls/rows/patch.ts:337-345`)
   - **What a person meets:** In `state:off: no room at this address`, the entire `Mode` dropdown trigger button is disabled (`disabled: true`, `Mode / 7 channels / No room at this address`), preventing the user from opening the list at all.
   - **Why it is a defect:** Contradicts the control's specification (`A mode that does not fit at this address is off and says so`): only the oversized mode option inside the list should be off so the operator can still choose a mode that fits.
   - **Certainty:** sure

6. **Where:** `#/patch.add.next`, `#/patch.add.nothing-flashed` (`ui/src/catalog/look.ts:78-81`, `ui/src/controls/rows/patch.ts:229-260`)
   - **What a person meets:** On `#/patch.add.next`, `state:off on a clash` displays the off reason `On a clash` instead of the specified `Pick a free address`, and `Alone` shows bare `Next` instead of `Next: address`. On `#/patch.add.nothing-flashed`, the button stays enabled (`works`, `"it is the screen's own state"`) in `Engine not connected` even though it sends `Identify`.
   - **Why it is a defect:** Shows an ungrammatical parsed reason instead of the specified operator instruction on a clash, and leaves a command-sending button enabled when the engine is disconnected.
   - **Certainty:** sure

7. **Where:** `#/patch.add.model`, `#/patch.add.mode`, `#/patch.panel.wiring`, `#/patch.add.address` (`ui/src/catalog/Live.tsx:110-126`, `ui/src/catalog/samples.ts:132-140`, `ui/src/controls/rows/patch.ts:206-225,276`)
   - **What a person meets:** `#/patch.add.model` renders plain text cards (`LED PAR 64`, `Moving head 250`, `Strobe 1500`) with zero pictures (`svg`) and zero type subtitles despite specifying `by picture, name and type`. `#/patch.add.mode` renders only `7 channels` / `4 channels` with no summary of what each mode gives. `#/patch.panel.wiring` renders text-only `Snake` / `Zigzag` with no path drawing (`A small drawing shows the path`). `#/patch.add.address` draws no DIP switches (`The switches to set on the light are drawn under it`).
   - **Why it is a defect:** All four guided setup controls omit the visual identification aids promised by their rows.
   - **Certainty:** sure

8. **Where:** `#/patch.add-lights` (`ui/src/catalog/samples.ts:205-221`, `ui/src/catalog/look.ts:52,99`, `ui/src/controls/rows/patch.ts:75-83`)
   - **What a person meets:** In `Nothing patched` (`empty`), whose caption reads `Works. It is the paper button: the one thing to do in an empty show file`, the button renders as an unfilled dark outline (`rgb(28, 26, 23)`). In `state:Continue adding`, the button renders as a filled paper slab (`rgb(244, 239, 230)`) and omits the step count (`Continue adding (step 2 of 4)`).
   - **Why it is a defect:** Fails to emphasize the primary onboarding action when the show is empty, while inadvertently filling `Continue adding` because `ON_WORDS` in `look.ts:52` matches `Continue`.
   - **Certainty:** sure

9. **Where:** `#/patch.details.move-to-free` (`ui/src/controls/rows/patch.ts:163-173`)
   - **What a person meets:** The button renders as active (`works`) with generic label `Move to a free address` in `Alone`, `LIVE off`, `LIVE on`, `Something held`, and other non-clash situations. It never shows the promised target-address label (`Move to 37`) or its disabled state (`No free place in this universe`).
   - **Why it is a defect:** Directly contradicts its own rule (`There only while the light clashes`, `names it: 'Move to 37'`, `off then and says 'No free place in this universe'`).
   - **Certainty:** sure

10. **Where:** `#/patch.universe`, `#/patch.fixtures.light`, `#/patch.universes.panel` (`ui/src/kit/kit.css:142,324`)
    - **What a person meets:** At 1,280 px, `.k-item[data-kind="row"] { width: 280px }` causes horizontal overflow (`scrollWidth: 312`) inside every single frame on `#/patch.universe` (all 18 frames) and `#/patch.fixtures.light` (all 16 frames) against `256 px` (`Alone`) and `279 px` (situation/state) stages. `.k-btn[data-mark="chevron"] { min-width: 240px }` overflows `#/patch.universes.panel` `Alone` (`272 px > 256 px`).
    - **Why it is a defect:** Fixed component widths exceed their standard desktop containers across 35 frames, producing horizontal scrollbars around single list rows.
    - **Certainty:** sure

11. **Where:** `#/patch.panel.wiring`, `#/patch.panel.pixel`, `#/patch.panel.order`, `#/patch.details.mode`, `#/patch.details.group` (`ui/src/kit/kit.css:235`, `ui/src/kit/Picker.tsx:148-153`, `ui/src/catalog/samples.ts:138`)
    - **What a person meets:** On `#/patch.panel.wiring` and `#/patch.panel.pixel`, segment buttons (`Snake`, `Zigzag`, `RGB`, `RGBW`) measure `40 px` tall (`min-height: calc(var(--target) - 4px)`), below `44 px`. Opening `Picker.list` on `#/patch.panel.order`, `#/patch.details.mode`, or `#/patch.details.group` sets `aria-activedescendant` on a plain `<button>` without `role="combobox"`. `#/patch.panel.order` also offers only 3 of its 6 documented colour orders (`RGB, GRB, BRG`, omitting `BGR, GBR, RBG`).
    - **Why it is a defect:** Violates the `44 px` touch-target minimum, emits invalid WAI-ARIA on list triggers, and omits half of the documented colour-order options.
    - **Certainty:** sure

12. **Where:** `#/patch.panel.size`, `#/patch.panel.name`, `#/patch.panel.start`, `#/patch.details.name`, `#/patch.fixtures.order` (`ui/src/kit/Field.tsx:56-74`, `ui/src/catalog/samples.ts:137`, `ui/src/controls/rows/patch.ts:116-127,264-272`)
    - **What a person meets:** `#/patch.panel.size` collapses two numeric inputs (`Columns and rows`, `a number, 1 or more`) into one text field holding `"16 x 16"` with no universe-count readout under it (`The line under the form says how many universes that needs`). Across the Patch `Field.text` controls, blurring after typing leaves unsubmitted text in the field with no feedback, and disabled `Engine not connected` reasons have no `aria-describedby`. On `#/patch.fixtures.order`, `Handle.edge` announces `Drag, or use the arrows` and fires `ReorderFixture` on `ArrowRight` despite `gestures.keyboard` specifying `None: the two arrows beside it do it`.
    - **Why it is a defect:** Forces free-text parsing of two dimensions without required validation or universe feedback, leaves unsubmitted edits looking saved, drops screen-reader off reasons, and contradicts the handle's documented keyboard behaviour.
    - **Certainty:** sure

3 minutes
