Prove that the light follows the operator in every order of events at an output. (one work item)

Use `@OUTPUT-MODEL` on each test. Add the tag of each part that the test covers.

`@OUTPUT-MODEL` A TLA+ model covers the path from a press and from Blackout to the frame that a device takes: the commands, the tick, the lane of an output, the change of its route, the loss and the return of its device, the opening of a new device, and the stop of the engine. The model checker tries every order of these events. It proves these rules, or shows the order of events that breaks one:
- After a device took a dark frame of a Blackout, it takes no lit frame until the operator releases Blackout. This also holds after a loss, a return and a change of route.
- The first frame that a device takes after its return is the newest one.
- At a normal stop, the last frame of each device that is there is dark.
- One device has at most one lane that writes to it, and an old lane never writes after its successor.
- The desk applies the presses in their order, and loses none. When the device is there, each press reaches it at some time.
- A UI, a save, an edit or an opening of a device that never ends does not stop the frames of another output.
- No order of events leaves the engine waiting without end.
(owner, 2026-12-22: "not just as trial, but covering a real and most critial part where it will add real value")

`@REPLUG-FRESH` After a loss, a DMX USB Pro first sends the newest frame. Today it sends the old one that it could not write, and it can throw away a frame that it had accepted after the return (`crates/outputs/src/dmx_usb_pro.rs`, `unsent`, `finish_turn`). To throw both away when the port is found again ended these faults in the check. After a write error the desk looks for the adapter at once, and not only after 0.5 s. (D3, lead 24, 2026-12-23)

`@REPLUG-ALWAYS` A cable that is pulled while the desk opens the adapter never makes the desk refuse this adapter for ever. Today a read error at the question for the settings is ignored (`try_ask`, `after_try`). (D3, lead 24, 2026-12-23)

The state of the work: the crate `output-orders` in the checkout `road-to-8`, with its notes in `harness/out/model/`. It finds these faults by itself. Its last form did not run, `scripts/check-timing.mjs` refuses the clock of its test, and it has about 5,300 lines. Review its size first. The owner decides if all outputs go dark when the desk quits normally: ask before you build that rule. A real DMX USB Pro is available for the proof, and `harness/out/batch-1/usb-eio/tools/usb_pull` records a pulled cable.

The model has value only while it is true. So a check compares it with the real engine: the state machines in Rust (`crates/engine/src/cutover.rs`, `recovery.rs`) run through every order of their events with the same rules, and the events of a real engine from the existing trace are a path of the model. This check runs with the other checks of the project.
