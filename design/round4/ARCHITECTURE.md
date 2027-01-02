# The architecture that this UX needs

The owner: "Performance comes from simple functional design with minimizing CPU operations, and stability comes through transparency, showing where latency and load come from."

| What must be true | Why the UX needs it | State on 31 December 2026 |
|---|---|---|
| **The engine calculates the DMX values in 1 place,** for the stage, for each preview and for the small pictures | The preview shows the same light that the stage will show | Done |
| **Every part of the show is a thing with an id:** cue stack, cue, button on a page, fixture, type, group, palette, output, controller, song, truss | Nothing depends on a fixed order, a new name breaks nothing, and 2 windows do not disturb each other | Done for cue stacks, cues, buttons, pages, fixtures, groups, palettes, controllers, outputs, trusses and FX. The desk finds a song by its audio, also when the file has another name. A type has no id: the show finds it by manufacturer, model and mode |
| **1 way to change the show.** Each change says what it changed | Undo, Redo, Accept and Reject, and "used in 2 cue stacks" | Undo and Redo are done, also for Edit cue and for the FX of the Programmer. Accept and Reject are in the engine |
| **Values have a meaning,** for example "this gobo" or "20 to 80 %", and not a channel number | The same cue works on other fixture types, and an empty group can have light | Done for values, palettes and FX in the Programmer. |
| **1 list of functions** for buttons, faders, pads and keys | Each control can do everything | Built. Nobody has tried Blackout, Grand Master and the screens from Functions in the app yet (t84, t52) |
| **1 list of devices,** with "Found", "Connected" and "No answer" | Adapters, WLED and controllers can come and go during a show | Done for network devices with Art-Net, adapters and controllers |
| **The engine decides, and the window shows the result.** The engine knows no screen and no widget | New screens and widgets need no change of the engine | Done for the new window. Some decisions are still in the window: `harness/out/b4/missing-*.md` |
| **The thread that sends the DMX values never waits and never reserves memory.** Everything that it needs is ready before | The stage keeps its light when the window, a script or the disk has a problem | Done, but it still reserves memory when more FX run than the estimate. The steps 8 to 14 of t86 change this |
| **Each part measures its own latency and load** | The Engine screen and the telemetry | Done for the parts of today. The times of the parts of a frame add up to the work of the frame |
| **No fixed limits:** the desk refuses nothing because there is too much of it | A large show works like a small one, and the operator sees what needs the time | Steps 1 to 4, 7 and 8 of 15 are done: the load test, with 0.36 ms for each frame with 512 FX, the times that add up, the load of the engine in percent with a warning above 70 %, and few records with many FX. All scripts of the stage share the threads that the computer has for them: 23 threads in all, with 64 and with 1,024 FX. Plan: `harness/out/engine/plan-no-fixed-limits.md`, card t86 |

The names in the code stay Record, Update and Store. Only a text on the screen has the new words: Save and Save as new cue, and only Record live records.

The app opens the new window. 18 commands of the old window are still in the engine, and only tests send them (t125).
