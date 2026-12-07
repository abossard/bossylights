# Patch pages (#/patch.*): UX and UI defects, round 1

1. **#/patch.grid.light** (Light in the grid). Keyboard: focus the "PAR 3 / 17 to 23" block, press Left, Right, Up, Down. Nothing moves and nothing is sent. The Gestures table on the same page promises "Left and right move it by one address, up and down by a row of 32". So the only way to readdress from the grid is a mouse drag. Why it's a defect: the stated keyboard gesture does nothing, and the grid is unusable without a pointer. Sure.

2. **#/patch.universes.search**. The field on the "Search universes" page is labelled "Search lights". The row says it narrows by universe number or panel name. So the person and the screen reader get the wrong noun, and a light name typed there finds nothing. It also has no placeholder. Why: the words are wrong (plain words rule, AGENTS.md). Sure.

3. **#/patch.details.move-to-free**. The button reads "Move to a free address". The row says it names its target ("Move to 37"). So the person can't tell where the light will land before pressing, on a command that moves a light mid-show. Why: feedback before an edit that makes the light jump. Sure.

4. **#/patch.add.next**. The "Alone" frame and every situation show a bare "Next", although the frame sits in step 2. The row and the states section say "Next: address". The "off on a clash" state is drawn in step "mode", where no address exists yet. Its reason reads "On a clash", not the promised "Pick a free address". Why: the label doesn't say where it goes, and the off reason doesn't tell the person what to do. Sure.

5. **#/patch.add.confirm** against the state machine "Add lights" (shown on every patch.add.* page). In state flash, `yes` goes "to find" (step 1 of 4), i.e. the flow stays open at the start. The row says the light is selected and "The flow closes". The person sees the flow restart at "Find the light in the library" instead of their new light. Why: the written state machine contradicts the behaviour the control promises (docs/coding.md, state machines written down). Likely.

6. **#/patch.add.next**, "LIVE off" cell. It says "Works. It changes only what this screen shows". The Sends row says `Identify`, and in step 3 the press makes a real light flash. Why: the situation text hides that a light in the room moves when LIVE is off. Likely.

7. **#/patch.details.address** and **#/patch.add.address**. The steps show "Address 17" (and 33) with no end. The row promises "with where it ends". The add step promises "the switches to set on the light are drawn under it", and there are none. Pressing "Lower" sends `SetAddress`, but the shown number stays 17, and the sent line reads "Lower" instead of an address. Why: the person can't see the run of channels the light takes or the new value after a press. Sure (no end shown), likely (stale number).

8. **#/patch.panel.size** and **#/patch.panel.start**. "Columns and rows" is one free-text field holding "16 x 16", not two number fields. Typing "0" and Enter is taken with no message. "Start universe" takes "-" with no message. The rows say "a number, 1 or more". Why: an invalid draft gets no refusal and no reason (AGENTS.md: "No invalid project state ... refused"). Likely.

9. **#/patch.universes.panel**. The folded panel row reads "Universes 4". The count sits in the reason slot (`k-reason`) and the panel's name is missing. A screen reader hears "Universes 4, collapsed", and with two panels both rows read alike. Why: the row doesn't say which panel it is. Sure.

10. **#/patch.fixtures.order**. The grip is a focusable `role="separator"` labelled "Drag, or use the arrows". ArrowUp, ArrowDown and Enter each send `ReorderFixture`. The Gestures row says keyboard "None: the two arrows beside it do it". So there are two keyboard paths for one action, and the separator role describes a divider, not a draggable grip. Why: the role is wrong and the page contradicts itself, and the row is already marked `remove` but is still drawn and reachable. Likely.

11. **#/patch.add.model** and **#/patch.add.mode**. The model cards show only a name: no picture, no type, no maker (the row says "by picture, name and type"). The first card, "LED PAR 64", is drawn filled as if picked in step 1 before any pick. The three cards have three different looks (filled, bright border, dim border). The mode cards read only "7 channels" / "4 channels", with no mode name (the row says "Each says its name and what it gives"). Why: the person can't tell similar models or modes apart, and the picked state is unclear. Likely.

12. **#/patch.details.name**. Clearing the name and pressing Enter sends `RenameFixture` "PAR 3" (the old name), and nothing on screen says the empty name was refused. Why: there's no feedback on a refused value, and a no-op command that counts as one Undo step ("Undo: Yes. One step in Undo"). Unsure.

Minutes spent: 15
