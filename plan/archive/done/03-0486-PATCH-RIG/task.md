Set up and change the rig in Patch. (one work item)

Use `@PATCH-RIG` on each test. Add the tag of each part that the test covers.

Build the parts in this order. After each part, run only the tests that this part changes. Extend the existing workflows and share their steps, so that one test proves more than one part where the actions follow each other. The full check runs one time, at the end.

`@PATCH-QUANTITY` Beside Address there are the fields Name and Quantity. One press adds that number of fixtures one after the other, with the names "Dimmer 1", "Dimmer 2" and so on. If one of them does not fit, the desk adds none and says why. After Add fixture, the address moves to the next free place. The name of a fixture can change in the Fixture options, and each view shows it. (owner, 2026-12-22; product audit, selected from the list)

`@FIXTURE-REMOVE-ASKS` The first press on Remove fixture changes the button to a text with the name of the fixture and the number of its cues. The second press removes it. A press on another place cancels it. The decision that Remove fixture also takes it out of each cue stays. (owner, 2026-12-22; product audit, selected from the list)

`@OPTIONS-FOLLOW` While the Fixture options are open, they show the fixture that is selected on the grid, with its name and address as the title. A second press on Fixture options closes them. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/patch-and-program.spec.ts`, `patch-grid.spec.ts` and `fixture-options.spec.ts`. Add 4 dimmers with one press, and set the third to full: only its channel is 255 at the output. Open the options of a dimmer, select the Mover and set Maximum intensity to 50%: the Mover gives half, and the dimmer keeps its value. Press Remove fixture once: the DMX values stay. Press again: the values at its channels go to 0.

`@PANEL-RGBW` Add pixel panel has the choice RGB or RGBW. The engine already has PatchStrip with RGBW, but the UI does not send it. With this the operator can patch the garage rig with its 4 RGBW strips from an empty show, with no show file from before. (owner, 2026-12-22; product audit, selected from the list)

`@DDP-COLOUR` Add output has the choice RGBW or RGB for DDP, with RGBW first. The engine accepts both. RGB can send only 510 of the 512 channels of a universe, so the desk says which channels do not go out when a fixture uses them. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/output-setup.spec.ts` and `e2e/workflows/show-file.spec.ts`. Patch the 4 RGBW strips of the garage rig in the UI from New, set one pixel to white, and check its 4 bytes at the DDP device. Add a DDP output with RGB: the packets have the type RGB, and pixel 2 in red gives 255, 0, 0 at channels 4 to 6.

`@FIXTURE-MODE` The Fixture options show the modes of the fixture type. A press changes the mode and keeps the fixture, its name, its groups, its options and its cues. A cue stores values by attribute, so the values go to the channels of the new mode. When the new mode needs channels that are in use, the desk refuses it as for Add fixture. (owner, 2026-12-22; product audit, selected from the list)

`@FIXTURE-TYPE` The operator can change a fixture to another type from the library, for a rented fixture on another night. The attributes that both types have keep their values. The desk names the attributes that the new type does not have before the second press. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/patch-grid.spec.ts`. Record a cue with a fixture in one mode and change its mode: the cue gives the same intensity and colour at the channels of the new mode. Do the same with another type. Save and open.
