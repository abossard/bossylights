1. **Where:** `#/console.pages`, `#/console.speed` (`ui/src/catalog/Live.tsx:73,108,110`, `ui/src/kit/Picker.tsx:86`)
   - **What a person meets:** Focusing the active tab (`Main`) on `#/console.pages` or the active segment (`normal`) on `#/console.speed` and pressing `ArrowRight` changes selection (`Movers` or `double`) and immediately drops keyboard focus onto `document.body`. Pressing `ArrowRight` a second time does nothing.
   - **Why it is a defect:** `Live.tsx` creates fresh option objects on every render (`named(l().options)`), so Solid `<For>` destroys and recreates every tab/radio `<button>` in the DOM when selection changes, breaking WAI-ARIA tablist and radiogroup keyboard navigation.
   - **Certainty:** sure

2. **Where:** `#/console.fader`, `#/console.xy` (`ui/src/catalog/FrameView.tsx:28-56`)
   - **What a person meets:** In the `Learn mode` frame, focusing the `Master` slider (`role="slider"`) or `Movers` XY pad (`role="application"`) and pressing `Enter` or `Space` sends nothing (`Nothing sent yet`).
   - **Why it is a defect:** `FrameView.tsx` intercepts only `pointerdown` and `click` in capture phase; `<div role="slider">` and `<div role="application">` generate no `click` on `Enter` or `Space`, locking keyboard users out of mapping faders and XY pads in Learn mode.
   - **Certainty:** sure

3. **Where:** `#/console.autopilot.on` (`ui/src/catalog/samples.ts:35,209`, `ui/src/kit/Button.tsx:90-94,125`)
   - **What a person meets:** In `LIVE on`, `Autopilot on`, `state:on` (filled marigold), and `state:off`, the button subtitle still reads `Waits for LIVE`. In `ready` frames (`Alone`, `LIVE off`, `state:waits for LIVE`), the button sets `aria-pressed="true"`. In `Engine not connected`, `aria-label="Autopilot: ready, starts with LIVE"` overrides the visible off reason `Engine not connected`.
   - **Why it is a defect:** Tells a live operator that an actively running (or explicitly turned-off) Autopilot is waiting for LIVE, misreports `ready` as pressed to screen readers, and hides why the disabled button cannot be pressed.
   - **Certainty:** sure

4. **Where:** `#/console.cue.add` (`ui/src/catalog/samples.ts:52`, `ui/src/kit/Picker.tsx:123-126`)
   - **What a person meets:** Opening `Add a look` lists `Pick a look` as a selectable `[role="option"]`; choosing it sends `SetCueList Pick a look`. After choosing `Warm wash`, the button stays on `Warm wash`, and picking `Warm wash` again sends nothing because `Picker.tsx:125` ignores choosing `props.picked`.
   - **Why it is a defect:** Placeholder copy is sent as a real cue name, and the operator cannot add the same look to a cue list twice.
   - **Certainty:** sure

5. **Where:** `#/console.fader` (`ui/src/kit/Fader.tsx:24,48-55`, `ui/src/kit/kit.css:187`)
   - **What a person meets:** Every slider omits `aria-orientation="vertical"`. When off (`Engine not connected`, `Edit surface`), `tabindex={-1}` removes the slider from Tab order and `.k-reason` has no `aria-describedby` link. At `0` and `100`, the `14 px` thumb protrudes `5 px` past the track border (`outBot: 5`, `outTop: 5`). Tapping the bottom of the Master track jumps the level straight from `62` to `10`, and scrolling the mouse wheel while focused does nothing.
   - **Why it is a defect:** Breaks WAI-ARIA vertical slider semantics and screen-reader access to the off reason, pushes the thumb outside its track at both limits, and creates a live-show jump hazard when tapping a Master fader.
   - **Certainty:** sure

6. **Where:** `#/console.xy` (`ui/src/kit/XY.tsx:59-67`, `ui/src/catalog/act.ts:110`)
   - **What a person meets:** In `Edit surface` and `Engine not connected`, `role="application"` has no `aria-disabled="true"`, loses keyboard focus (`tabindex={-1}`), and keeps `aria-label="Movers: pan 62, tilt 40. Arrows move"` with no `aria-describedby` linking the off reason. Clicking or dragging in `Alone` sends `SetPosition` (`pan 20, tilt 80`), yet the crosshair stays white (`is-held` remains false).
   - **Why it is a defect:** Tells screen-reader users that a disabled pad still moves with arrows without announcing why it is off, and omits the pink `held` feedback specified when a position is taken by hand (`console.ts:276`, `XY.tsx:22`).
   - **Certainty:** sure

7. **Where:** `#/console.pad` (`ui/src/kit/Pad.tsx:63-66`)
   - **What a person meets:** In `Edit surface` and `Engine not connected`, `aria-label="Warm wash"` overrides the visible off reason (`Being arranged: its edit frame covers it`, `Engine not connected`). In `state:run by the show` and `state:run by the autopilot`, the pad exposes `aria-pressed="true"` even though pressing it starts a manual look rather than toggling it off.
   - **Why it is a defect:** Screen-reader users never hear why a disabled pad cannot be pressed, and `aria-pressed="true"` on a show-run or autopilot-run pad contradicts the pad state machine (`ui/src/controls/machines.ts:57`: `for the hand, a pad run by others is off`).
   - **Certainty:** sure

8. **Where:** `#/console.autopilot.style`, `#/console.widget.plays`, `#/console.widget.moves`, `#/console.cue.add` (`ui/src/kit/Picker.tsx:148-153`)
   - **What a person meets:** Opening any `Picker.list` sets `aria-activedescendant` on a plain `<button type="button" aria-haspopup="listbox">` that has no `role="combobox"`.
   - **Why it is a defect:** `aria-activedescendant` is not a permitted ARIA attribute on a generic `button` role, risking silent arrow-key option traversal in screen readers.
   - **Certainty:** sure

9. **Where:** `#/console.speed` (`ui/src/kit/kit.css:235`, `ui/src/controls/rows/console.ts:304-315`)
   - **What a person meets:** All three radio segments (`half`, `normal`, `double`) measure `40 px` high (`min-height: calc(var(--target) - 4px)`), below `44 px`, and no line under the control displays the resulting tempo despite `On screen` stating `The line under it says the tempo that results`.
   - **Why it is a defect:** Falls below the `44 px` live touch target size promised by the control's gesture table and omits specified visual feedback.
   - **Certainty:** sure

10. **Where:** `#/console.drawer.add`, `#/console.running.fold`, `#/console.page.move`, `#/console.cue.move` (`ui/src/kit/kit.css:142,324`, `ui/src/kit/Field.tsx:41-43`)
    - **What a person meets:** At 1,280 px, controls overflow their `256 px` (`Alone`) and `279 px` (situation) stages horizontally (`console.drawer.add`: `312 px` in `Alone` and `Edit surface`; `console.running.fold`: `272 px` in `Alone`; `console.page.move`: `263 px` in `Alone`, `285 px` in `state:last`; `console.cue.move`: `271 px` in `Alone`, `285 px`/`293 px` in `state:first`/`state:last`). On `Field.steps`, placing `It is the first` / `It is the last` inside the disabled side button expands that button asymmetrically and pushes the stepper past its container.
    - **Why it is a defect:** Causes horizontal scrollbars around single controls at standard desktop width and breaks stepper alignment whenever one limit is reached.
    - **Certainty:** sure

11. **Where:** `#/console.cue.back`, `#/console.running.release` (`ui/src/controls/rows/console.ts:299`, `ui/src/catalog/samples.ts:190`, `ui/src/catalog/Live.tsx:76`)
    - **What a person meets:** On `#/console.cue.back`, `off("Not started")` is attached only to `live-off`, so `Alone` and `LIVE off` are disabled (`Back / Not started`) while `LIVE on`, `Something held`, `Autopilot on`, and `A song plays` all render `Back` enabled with no cue subtitle. On `#/console.running.release`, `state:pad off, still held` sets `variant: "dashed"` (`samples.ts:190`), which `Live.tsx` ignores, drawing a solid outline border instead of dashed.
    - **Why it is a defect:** Contradicts the control's own rule (`Off ... before the first Go. It says 'Not started'`) across situations and drops the dashed distinction specified for a pad-off hold chip.
    - **Certainty:** sure

12. **Where:** `#/console.done-editing`, `#/console.pages.add`, `#/console.widget.*`, `#/console.page.*`, `#/console.cue.{add,move,take-out}`, `#/console.drawer.add`, `#/console.running.{release,stop}` (`ui/src/catalog/frames.ts:27,31-35`)
    - **What a person meets:** All 13 edit-only controls appear active (`works`) in `Alone` right under `The usual state: LIVE off, engine connected, lights patched, nothing held, no song, autopilot off`, contradicting `LIVE off` directly below (`Not there` / `It appears with Edit surface` or `Not editing`). Similarly, `#/console.running.release` and `#/console.running.stop` show active `Release Warm wash` and `Stop Chase L-R` under `nothing held, no song, autopilot off`.
    - **Why it is a defect:** Displays active controls under a state description that explicitly states their preconditions are false, misleading reviewers verifying when controls appear.
    - **Certainty:** sure

4 minutes
