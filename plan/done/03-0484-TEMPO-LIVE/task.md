Chases, Tap and the desk follow the beat of the music. (one work item)

Use `@TEMPO-LIVE` on each test. Add the tag of each part that the test covers.

Build the parts in this order. After each part, run only the tests that this part changes. Extend the existing workflows and share their steps, so that one test proves more than one part where the actions follow each other. The full check runs one time, at the end.

`@CHASE-BEATS` The Cue stack options have one choice for the times of a cue stack: Seconds or Beats. Seconds is the first value, and each show from before keeps its seconds. With Beats, the Fade in and the Hold of each cue count beats of the desk, and parts of a beat are possible. The chase follows each change of the tempo from Number, Tap, VirtualDJ and Audio, also in the middle of a Hold and of a fade, with no jump of a value. A chase that starts on the beat stays on the beat. The Speed (Half, Normal, Double) works on both. The show file keeps the choice. Decision Q17 asks for this. (owner, 2026-12-22; product audit)

Do the work on the beat clock of the engine (`crates/engine-core/src/clock.rs`), as BUTTON-START does for the start, and not with seconds that are computed again for each new tempo. Add the words of the choice to `GLOSSARY.md` first. FX-ITEM and FX-2D bring the beat to FX and do not cover this.

Extend `e2e/workflows/chase.spec.ts`. Set Beats for a chase of 3 cues and compare the engine frames at which the DMX values change at one tempo and at 2 times that tempo: the beats between 2 changes are equal. With Seconds, a new tempo changes nothing. Change the tempo in the middle of a Hold. Save, open and play it again.

`@TAP-AVERAGE` The tempo comes from the average of the taps in one series, up to the last 8 taps, and not from the last 2 only (`crates/engine-core/src/clock.rs`, `tap`). So one early or late tap moves the tempo only a little. Two taps still set a tempo at once. A pause that ends a series today still ends it, and the next series starts from new taps only. A tap that is clearly a new tempo starts a new series, so the operator does not wait 8 taps for a new song. Each tap still sets the beat, and only VirtualDJ sets the bar. The Tap in a cell of Execute does the same. The Lab already takes the average (`theorylab/src/concepts/engine.js`). (owner, 2026-12-22; product audit)

Extend `e2e/workflows/tempo.spec.ts`. Tap a series with one early tap: the field Tempo stays nearer to the tempo of the series than the last interval gives, and the DMX values of the Wave show it. Then tap a clearly different tempo: the desk takes it.

`@BEAT-MARKS` Beside Tap, 4 marks show the 4 beats of a bar, and the mark of the current beat is lit. They follow the beat clock of the engine for each Tempo source, also in a cell of Execute with Tap. When VirtualDJ or Audio is selected and sends no beat, the desk says "No beat" beside the Tempo source. When a press on Tap has no effect because the Tempo source is not Number, the button says so. Add the new words to `GLOSSARY.md` first. The approved Lab has these marks. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/beat-input.spec.ts`. With VirtualDJ and its beats, the lit mark moves with each beat, and a button with Start Bar gives its DMX values when the first mark lights. Stop the messages: "No beat" shows. Press Number: the text goes and Tap works.
