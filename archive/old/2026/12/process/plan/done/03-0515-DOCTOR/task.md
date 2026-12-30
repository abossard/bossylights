Doctor checks the real rig with the operator: the desk decides what it can see, and asks 1 clear question for what only a person can see. (one work item)

Use `@DOCTOR` on each test. Add the tag of each part that the test covers.

The owner asked for it on 2026-12-24: "Do you remember the feature about assisted and half-automated testing in the app? Like as replacement for the MANUAL_REVIEW.md file from the qlcplus fork? I think it would be great to ultracode that and then keep it up to date with what has to be verified. With close guidance and connected to telemetry and so on." Then: "It should be a rule based engine, that allows to verify not too strict, but parametrizable" and "And auto collect results or show a prompt with rich interaction to give feedback". He decided on 2026-12-21: Doctor is passive during a live show, an active check needs his explicit permission in a rehearsal, it uses the real desk and the real controller with no trial page, it uses telemetry first, and "the checklist might not be indicative of what we really need in bossylight, it's more an example on what kind of tests a doctor should automate and assist through". He also said about an earlier review page: "I have 0 clue what I should to in the review page". So each step says what to do and what to look at.

The simulation is in the folder `simulation/` beside this file: open `index.html`. It is the reference for the words, the steps, the 6 prompts and the results. All its numbers are invented. `CONCEPT.md` has the design, and `checks-first.json` has the first 14 checks. The owner did not try the simulation yet.

`@DOCTOR-DESK` A check is a text file in `doctor/`, with steps, questions and rules. The parser and the comparisons are those of the view Engine, and there is no second rule engine. The button Doctor is in the line under the bar in each layout. It shows Ready, or the 1 thing that is open for tonight. Doctor opens in the region at the right edge, beside the desk that each step uses. The first 3 checks are: The show of tonight, Blackout on each light, and Cable of the DMX adapter. A step ends with the event of the desk, and not with a button Next. The result is Right, Not right, Good enough or Not known. A number outside its limit shows, and the operator can change the limit. A light or an output with no fact shows with its name. Before the first check that can take away light, sound or a connection, Doctor asks "Is this a rehearsal?". After each end, a line stays until the desk is as before, for example "Blackout is still on. Press Blackout."

`@DOCTOR-ALONE` The desk decides alone from the normal work: the last 10 presses to each output, and the full evening with its missed frames, late frames and lost records. It shows only a fault. A Blackout in the sound check, a lost cable in the show and a press on Keep this become a question for later. An answer gets old only when there is something new to see, or when Patch or the device changed. `scripts/check-doctor.mjs` in `npm run test:checks` refuses a new test tag or a changed test title when no check says what it means for the operator. `scripts/doctor.mjs` gives the results to the next agent in at most 20 lines, and the build names its commit.

`@DOCTOR-LIGHT` Doctor can light 1 light after the other, after a press on a button that names it. This light is not in the show and not in the programmer. A cue, Blackout, End step or a lost window ends it, and the desk refuses it while a cue stack plays or PERFORM is on. With it come Each light is the light in Patch, Order and light of the strips, and The light on the beat of the music, and the prompts compare, slider and tap.

`@DOCTOR-REST` After the owner used the first 3 parts, and in a package of its own: strips without power, the engine that ends and starts again, VirtualDJ, press to light. Blackout on the controller and The show follows the song need the command of a press and the error of a deck report from SESSION-LOG.

Decisions:

- The first value of a package decides from the start, and the result shows "first value". (D3)
- On a number there is only Allowed, with "Allow 31 ms". Good enough is only for an answer with no number. (D3)
- A limit has 1 place for the full desk. A change counts for each check that uses it. (D3)
- 1 late press of 10 is right. The operator can change both numbers. (D3)
- The answer to "Is this a rehearsal?" ends when the desk closes or PERFORM goes on. PERFORM alone does not show a set that he plays by hand. (D3)
- On a normal evening with the same Patch, Doctor asks nothing. It names the lights that nobody saw in Blackout. (D3)
- The taps with the light are compared with the taps with the music, and not with the beat of the desk, because the light follows that beat. (D3)
- Facts are on for the normal work, and a switch turns them off. Results, words and photos stay on the Mac of the operator. The repository is public. (D3)
- RIG-CHECK gets no paper. Its steps are the checks with `for RIG-CHECK`, and `scripts/doctor.mjs --release` names what is open before a release. (D3)

The end-to-end test does each check with a robot in the real UI on the garage rig, with the fake devices. The good run finds no fault. Each fault of a check gives the result Not right with the name of its rule. The DMX values before a check and after it are equal.

**The owner approved the simulation on 2026-12-25**: "Build it like this". It gives the words, the steps and the 6 types of question.

Done, 2026-12-26, with simulated devices. The owner does the first run on the garage rig, which is RIG-CHECK. The open points are in SMALL-REST, `@DOCTOR-REST`.

Proof: `e2e/workflows/doctor.spec.ts`.
