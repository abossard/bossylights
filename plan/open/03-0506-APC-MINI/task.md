Control Execute and the Programmer from the APC mini mk2. (one work item)

Use `@APC-MINI` on each test. Add the tag of each part that the test covers.

`@APC-MINI` APC mini mk2: the built-in profile mirrors a page, pickup, LED feedback, Learn. Learn also maps each layout button, with LED feedback: a layout button has no fixed place on the APC mini mk2. The test uses a fake MIDI controller, as the fake adapter of `e2e/widget.ts`. It sends pad and fader input and records the LED feedback of the engine. (Q37, Q38, Q39; the layout buttons: owner, 2026-12-14; desk layout round 3)

With session tracing on, follow a pad press or fader change from the MIDI input to the engine command, LED feedback and the first affected DMX frame. Check the trace against the controller and output records of the same test. (owner, 2026-12-20)

`@APC-PROGRAMMER` While the layout Programmer shows, the whole APC mini mk2 is a control surface for it. The 8 buttons at the right select the attribute: 7 attributes, and Record. The 8 buttons below select the fixtures: they are the first 8 buttons of the Fixture selection, in the order of the screen. Shift and a button below go to the next 8 buttons of the Fixture selection. Faders 1 to 8 set the linear values of the attribute that shows, with pickup. Fader 9 stays the Grand Master. In Colour, the pads are a field of colours: the columns are the hue and the rows are the saturation. A press on one pad gives each selected fixture that colour. A press on 2 pads at the same time spreads the colours between them over the selection. The LED of each pad shows its colour. A ring on the screen marks the control of the last change. (owner, 2026-12-11; desk layout round 2; owner, 2026-12-14; desk layout round 3)
