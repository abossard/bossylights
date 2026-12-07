1. **Where:** `#/top.workspaces` (`ui/src/catalog/Live.tsx:73,108`, `ui/src/kit/Picker.tsx:86`)
   - **What a person meets:** Focusing the `Console` tab and pressing `ArrowRight` selects `Songs` and immediately drops keyboard focus onto `document.body`. Pressing `ArrowRight` a second time does nothing.
   - **Why it is a defect:** `Live.tsx` creates fresh option objects on every render (`named(l().options)`), so Solid `<For>` destroys and recreates every `<button role="tab">` on selection change. That breaks WAI-ARIA tablist keyboard navigation and contradicts the control's gesture rule (`In the tabs, arrows move and open`).
   - **Certainty:** sure

2. **Where:** `#/top.blackout` (`ui/src/catalog/FrameView.tsx:37-45,70`)
   - **What a person meets:** Holding `Space` on `Blackout` enters `Blackout on / While held`. When the window loses focus (`blur` or `visibilitychange`), Blackout stays dark instead of releasing. Pressing `Space` in the frame outside the focused button does nothing.
   - **Why it is a defect:** Directly contradicts the Blackout state machine (`ui/src/controls/machines.ts:116,133`: `Leaving the window counts as Space up` and `Space goes down, outside a text field`). Switching windows while holding Space leaves every light stuck dark.
   - **Certainty:** sure

3. **Where:** `#/top.indicator.recording` (`ui/src/controls/rows/top.ts:72-76`, `ui/src/catalog/samples.ts:207`)
   - **What a person meets:** In `LIVE on` (no song plays), Recording shows a solid red lamp and red label identical to `Recording on`. In `No song plays`, whose caption says `On, and armed: it writes when a song starts. The lamp is red only while it writes`, the control renders as `ready` with a mute lamp (`Recording: ready, starts with LIVE`). The same `No song plays` mismatch occurs on `#/top.indicator.dj` (`On, and waiting`) and `#/top.indicator.autopilot` (`On: with no song it plays Never dark`).
   - **Why it is a defect:** Misleads a live operator into thinking Recording is actively writing when no song is playing, and fails to distinguish an armed indicator under `LIVE on` from a `ready` indicator waiting for `LIVE`.
   - **Certainty:** sure

4. **Where:** `#/top.indicator.dj`, `#/top.indicator.recording`, `#/top.indicator.autopilot`, `#/top.indicator.lock` (`ui/src/kit/Button.tsx:90-94,125`)
   - **What a person meets:** In `Engine not connected`, each disabled indicator visibly displays `Engine not connected`, yet `aria-label` overrides the accessible name to `<Name>: ready, starts with LIVE`. In every `ready` frame (LIVE off), the button also exposes `aria-pressed="true"`, identical to `on`.
   - **Why it is a defect:** Screen-reader users never hear why a disabled indicator cannot be pressed, and `aria-pressed="true"` falsely reports an inactive toggle as pressed (violating WAI-ARIA `aria-pressed` semantics and the catalog rule that an off control states why).
   - **Certainty:** sure

5. **Where:** `#/top.indicator.lock`, `#/top.indicator.dj`, `#/top.indicator.autopilot`, `#/top.indicator.recording` (`ui/src/kit/Button.tsx:139-145`, `ui/src/controls/machines.ts:183`)
   - **What a person meets:** `Lock` in `ready` (not locked) and `Lock` in `on` (locked) both draw a solid circular dot (`rgb(196, 187, 173)` vs `rgb(244, 239, 230)`) with no visible state word (`Ready` vs `On`). On `state:on`, `#/top.indicator.dj` draws a green lamp and `#/top.indicator.autopilot` draws a full marigold fill with a dark ink lamp while both frame captions still read `Paper lamp: in effect now. Recording is red`.
   - **Why it is a defect:** Distinguishing locked from unlocked by a small muted-vs-paper luminance shift alone fails under stage light and colour-vision deficiency, and the state caption contradicts the drawn control.
   - **Certainty:** sure

6. **Where:** `#/top.now-strip` (`ui/src/catalog/Live.tsx:156-158`, `ui/src/catalog/catalog.css:98`)
   - **What a person meets:** `Alone` (`nothing held, no song, autopilot off`), `LIVE off`, and `No song plays` all show `Manual: Warm wash` and `Show: Chase L-R`. `Autopilot on` shows `Autopilot: nothing` alongside `Warm wash` and `Chase L-R`. At 400 px viewport width, `.c-frames` forces 520 px columns (`scrollWidth: 536 > clientWidth: 400`), overflowing horizontally.
   - **Why it is a defect:** Hardcoded boolean sample lanes contradict nearly every situation's stated facts, and the fixed `minmax(520px, 1fr)` grid breaks narrow-viewport layout.
   - **Certainty:** sure

7. **Where:** `#/top.trouble` (`ui/src/controls/rows/top.ts:103`, `ui/src/catalog/compose.ts:21-31`, `ui/src/catalog/frames.ts:31-35`)
   - **What a person meets:** None of the trouble frames (`No lights connected`, `Output lost`, `Engine not connected`) render a lamp, even though `On screen` specifies `Red outline, red lamp`. The `Alone` frame says `The usual state: LIVE off, engine connected, lights patched` yet displays `No lights connected` as an active button (`works`), contradicting the `LIVE off` frame below it (`Not there` / `Nothing is wrong`).
   - **Why it is a defect:** The rendered control omits part of its specified visual feedback and displays a false fault in the healthy baseline state.
   - **Certainty:** sure

8. **Where:** `#/top.learn` (`ui/src/catalog/FrameView.tsx:37-45`, `ui/src/kit/Button.tsx:114-121`, `ui/src/catalog/catalog.css:43,79`)
   - **What a person meets:** After clicking `Learn` (`Pick a control`), pressing `Escape` does nothing. Activating `Learn` with `Enter` or `Space` always reports `heldMs = 0`, so keyboard users cannot trigger the `> 350 ms` hold that maps Learn itself. At 1,280 px, the button (`271 px` wide due to `.k-ghost` for `Move a control on the hardware`) overflows its `256 px` `Alone` stage horizontally.
   - **Why it is a defect:** Violates the documented Escape exit (`top.ts:199`, `machines.ts:220`), locks keyboard users out of mapping Learn itself (`top.ts:198`), and causes horizontal scrolling on a single button at desktop width.
   - **Certainty:** sure

9. **Where:** `#/top.show` (`ui/src/controls/rows/top.ts:254-261`, `ui/src/catalog/Live.tsx:78-90`)
   - **What a person meets:** `Friday at the Loft` is specified to open the show-file menu (`New, Open, Save as`) and close on `Escape`, yet it renders with `aria-pressed="false"` (no `aria-haspopup="menu"`, no `aria-expanded`), pressing it only turns the button into a solid white box with no menu, and pressing `Escape` leaves it open.
   - **Why it is a defect:** Exposes toggle semantics instead of menu-trigger semantics to screen readers and omits both the menu and Escape dismissal specified by the row.
   - **Certainty:** sure

10. **Where:** `#/top.workspaces` (`ui/src/catalog/catalog.css:43,79`, `ui/src/kit/kit.css:276`)
    - **What a person meets:** At 1,280 px, the six workspace tabs (`440 px` wide) render inside a `256 px` (`Alone`) and `279 px` (situation) stage (`scrollWidth: 472`), clipping `Patch`, `DMX`, and `In/Out` past the right edge while `.k-pick[data-kind="tabs"]` hides scrollbars (`scrollbar-width: none`).
    - **Why it is a defect:** Half of the top-level workspace switcher is hidden at normal desktop width with no visual scroll indicator.
    - **Certainty:** sure

11. **Where:** `#/top.show.name` (`ui/src/kit/Field.tsx:56-74`)
    - **What a person meets:** Typing a new show name and clicking outside (`blur`) without pressing `Enter` leaves the edited text sitting in the input even though `RenameShow` was never sent. When `Engine not connected` disables the input, the reason `Engine not connected` has no `aria-describedby` association and the disabled input is removed from keyboard focus order.
    - **Why it is a defect:** Unsubmitted text looks saved after blur, misleading the operator, and keyboard or screen-reader users cannot focus the disabled input or hear its associated reason.
    - **Certainty:** sure

12. **Where:** `#/top.tap` and every `#/top.*` page (`ui/src/catalog/catalog.css:64`)
    - **What a person meets:** At 1,280 px, selecting a rating (`4`) squeezes the readout `4 of 5` into a `12 px` wide box stacked vertically across 3 lines (`50.7 px` tall: `4`, `of`, `5`).
    - **Why it is a defect:** `.c-rating-says` lacks `white-space: nowrap`, breaking single-line legibility of the review readout at standard desktop width.
    - **Certainty:** sure

5 minutes
