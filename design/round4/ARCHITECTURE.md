# The architecture that this UX needs

The owner: "Performance comes from simple functional design with minimizing CPU operations, and stability comes through transparency, showing where latency and load come from."

| What must be true | Why the UX needs it | State on 30 December 2026 |
|---|---|---|
| **The engine calculates the DMX values in 1 place,** for the stage, for each preview and for the small pictures | The preview shows the same light that the stage will show | Done. The last faults of the previews are being repaired |
| **Every part of the show is a thing with an id:** cue stack, cue, button on a page, fixture, type, group, palette, output, controller, song, truss | Nothing depends on a fixed order, a new name breaks nothing, and 2 windows do not disturb each other | Cue stacks, cues and controllers are done. Buttons and outputs are in work. The others are open |
| **1 way to change the show.** Each change says what it changed | Undo, Redo, Accept and Reject, and "used in 2 cue stacks" | Undo and Redo are done. Accept and Reject are in work |
| **Values have a meaning,** for example "this gobo" or "20 to 80 %", and not a channel number | The same cue works on other fixture types, and an empty group can have light | Strobe by name and the list of what a fixture can do are done. The rest is open, with FX in the Programmer |
| **1 list of functions** for buttons, faders, pads and keys | Each control can do everything | In work |
| **1 list of devices,** with "Found", "Connected" and "No answer" | Adapters, WLED and controllers can come and go during a show | Network devices, adapters and controllers are done |
| **The engine decides, and the window shows the result.** The engine knows no layout and no widget | New layouts and widgets need no change of the engine | Done for the new window. Some decisions are still in the window: `harness/out/b4/missing-*.md` |
| **The thread that sends the DMX values never waits and never reserves memory.** Everything that it needs is ready before | The stage keeps its light when the window, a script or the disk has a problem | Done, and it stays true when the fixed limits go |
| **Each part measures its own latency and load** | The Engine page and the telemetry | Done for all parts of today. Each new part brings its own numbers |

The old window and its commands go when the new window can do everything that the mockup shows.
