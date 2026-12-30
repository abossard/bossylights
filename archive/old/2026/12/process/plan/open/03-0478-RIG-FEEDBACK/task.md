The operator tests the desk on the real rig, the desk records what happened, and the operator says what was right and wrong at that moment. (one work item)

Use `@RIG-FEEDBACK` on each test. Add the tag of each part that the test covers.

The owner asked for it on 2026-12-28: "Next should be things that help testing the software on the real rig and collect traces and data and be able to [g]ive feedback." It comes directly after OLD-WORDS.

What the desk has today: the checks of Doctor, the button Keep this with 4 answers (Too dark, Late, Wrong light, My mistake), the tab Session log with the choice Metrics and traces, and `scripts/doctor.mjs` for the next agent. What is missing: Keep this has no comment and no photo, and stores only the last frame of each output. The session log starts at Off, so a fault on the rig usually has no trace. Nothing puts an answer and the trace of its time together. No tool plays a recorded evening again.

`@RIG-RECORD` One press in Doctor starts a test on the rig, and one press ends it. During the test the desk writes the session log with metrics and traces, each input with its time (MIDI, presses in the window, reports of the decks), and what each output sends. It keeps a copy of the show with it. The button shows that the desk records. The recording is work beside the output path: when it is late, it counts the lost records, and the output goes on. All files stay on this Mac. Without the press the session log stays at Off, as the owner decided on 2026-12-20.

`@KEEP-COMMENT` Keep this marks its moment in the recording. The operator can say at once or later what he saw: Good, one of the 4 answers of today, a comment in his words, or a photo. While PERFORM is on, one press is enough, and Doctor asks after it.

`@RIG-REPORT` `scripts/doctor.mjs` gives the next agent one report of a test on the rig: for each marked moment the answer, the comment, the photo, the cue stacks that played, the way of the presses before it, the values at each output, the faults that the desk found alone, and the build. The report and its files stay on this Mac, because the repository is public.

`@RIG-EYES` Checks of Doctor for what only a person can judge, with Good, Not good and a comment: an FX on the real lights, a fade, and the Visualizer beside the real rig. A new feature that a person sees brings such a check.

`@RIG-GEAR` Checks of Doctor for the gear that has none: the MIDI controller and its LEDs, VirtualDJ, strips without power, the hazer, the engine that ends and starts again, and a laser that is dark in Blackout. They take the list of `@DOCTOR-REST` in SMALL-REST. Doctor gives no light to a laser.

`@RIG-REPLAY` A recording plays again in the engine with no hardware, in virtual time, and the values at the outputs are compared with the recorded ones. So a fault from the rig becomes a red test before its repair.

The owner on 2026-12-28, to a smaller first part before his next evening: "Regardless when the next evening is, any f[ea]ture should be buil[t] end to end." So all 6 parts are in this item, and no date makes it smaller.

Order (D3, lead 37, 2026-12-28): step 1 is the thinnest way through all of it, on the garage rig in the simulation. The operator starts the test, presses a cue stack, presses Keep this and writes a comment. He ends the test, the report has the moment with its comment and its trace, and the replay gives the same values at both outputs. The next steps make each part complete: all inputs and the photo, then the gear, then the checks for the eye. Each step ends with a test from the press to the report and to the DMX values. RIG-CHECK, the first evening of the owner on the garage rig, uses the finished item.
