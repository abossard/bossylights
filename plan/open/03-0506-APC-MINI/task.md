Control Execute and the Programmer from the APC mini mk2. (one work item)

`@APC-MINI` and Learn are built and on `main` (2026-12-23). What is left is `@APC-PROGRAMMER`: PROGRAMMER-LAYOUT is on `main` too, so it can start.

Use `@APC-MINI` on each test. Add the tag of each part that the test covers.

`@APC-MINI` APC mini mk2: the built-in profile mirrors a page, pickup, LED feedback, Learn. Learn also maps each layout button, with LED feedback: a layout button has no fixed place on the APC mini mk2. The test uses a fake MIDI controller, as the fake adapter of `e2e/widget.ts`. It sends pad and fader input and records the LED feedback of the engine. (Q37, Q38, Q39; the layout buttons: owner, 2026-12-14; desk layout round 3)

Use a MIDI profile. The APC mini mk2 is one built-in profile. Do not put code specific to the APC mini mk2 in the desk. The profile describes each key, button, pad, knob and fader on the controller and its physical position. The engine uses this layout to map a page of Execute or the Programmer. The profile sets the default behavior and LED feedback for each state, including ready and running. Let the operator configure the behavior and colours. Each new mapping inherits its behavior from the profile. Use the colour of the associated function unless the operator sets a different colour for that mapping. (owner, 2026-12-21)

Check this in the same garage workflow. Change the position of a control in the profile, not the code. Verify the mapping and LED feedback at the new position. Compare the inherited colour with a colour set for one mapping. Check that this changes the LED feedback but not the DMX values for the same action.

For owner review, use the physical APC mini mk2 only. Guide one action at a time. Let the owner press a pad or move a fader and see the actual response on the controller. Do not use a web page or an image of the controller for this review. The automated test checks the MIDI messages. Only the real controller shows whether the owner can see the colours, brightness and changes clearly. (owner, 2026-12-21)

With session tracing on, follow a pad press or fader change from the MIDI input to the engine command, LED feedback and the first affected DMX frame. Check the trace against the controller and output records of the same test. (owner, 2026-12-20)

`@APC-PROGRAMMER` While the layout Programmer shows, the whole APC mini mk2 is a control surface for it. The 8 buttons at the right select the attribute: 7 attributes, and Record. The 8 buttons below select the fixtures: they are the first 8 buttons of the Fixture selection, in the order of the screen. Shift and a button below go to the next 8 buttons of the Fixture selection. Faders 1 to 8 set the linear values of the attribute that shows, with pickup. Fader 9 stays the Grand Master. In Colour, the pads are a field of colours: the columns are the hue and the rows are the saturation. A press on one pad gives each selected fixture that colour. A press on 2 pads at the same time spreads the colours between them over the selection. The LED of each pad shows its colour. A ring on the screen marks the control of the last change. (owner, 2026-12-11; desk layout round 2; owner, 2026-12-14; desk layout round 3)
