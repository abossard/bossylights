# Doctor

(1) a test of the simulation, (2) a log or a count, (3) read in the code. The rest is a proposal (D3). Nothing is built in the desk.

## The idea

- A **check** is a text file with steps, questions and rules. It is data, not code.
- The desk stores **facts**, and who gave them. A calculation makes the result each time.
- The desk sees up to its outputs. Only you see the light. So Doctor asks only for that.
- Your normal work gives most facts. On a normal evening Doctor shows **Ready**, and asks nothing.

## 3 moments

|Moment|What it has|Where it shows|
|-|-|-|
|`show`|The show of tonight, Blackout|The button Doctor: Ready, or the 1 thing that is open|
|`rehearsal`|Checks with a cable, a light of Doctor, music or the end of the engine|Only when you open Rehearsal, 1 at a time|
|`memory`|A lost cable or a press on Keep this, from the show|From the show, later|

A check with no moment has no question. The desk decides it alone and shows only a fault, for example "4 of 10 presses came late".

## One check

`doctor/adapter-cable.check`, 1 file for each thing that you see:

```
check adapter-cable "Cable of the DMX adapter"
for RIG-CHECK asks lights wrong "First try with the real adapter"
for OUTPUT-WAIT robot "The desk opens the adapter again alone"
tests 3fa9c1
on output dmx-usb-pro
when rehearsal memory
takes connection
do "Pull the USB cable of {it} out of the Mac."
look "The lights on DMX, not this screen."
until it is lost
ask lights choice kept dark flicker because real-light "What did the lights do?"
rule Not kept at it when lights is not kept says "the lights did not keep their light"
do "Put the USB cable in again."
look "The same lights."
until it is ok
never "did not come back"
rule Late back at it when back > back-in says "came back late"
after it is ok "{it} is not connected. Put the USB cable in."
breaks adapter-silent finds never
breaks adapter-slow finds Late back
breaks light-goes-dark finds Not kept
```

`checks-first.json` has the first 14 checks. A script read each rule, each limit and each fault with no error (2).

- `for ... asks NAME`: this question sees the new thing. A new line makes the old answer old. `robot`: only the robot runs again.
- `takes`: what the check can take away: light, sound or connection.
- `never`: the step waits for a return. "Nothing changed" is then Not right.
- `after`: what must be true at each end.
- `breaks`: a fault, and the rules that find it. A rule with no fault goes out.
- A `do` text names a control in brackets, or a cable. The desk fills `{stack}` from the open show. When light is on, the desk does not ask for this step.

## A rule and its number

`rule NAME at PARTS when MEASURE > LIMIT [x usual] [except N of M] says "TEXT"`

- The parser and the comparisons are those of the view Engine (3, `crates/projection/src/rules.rs`). There is no second engine.
- `limits.rules` has each limit 1 time for the full desk: `allow split 25 ms from 5 to 200`.
- The first value of the package decides from the start. The result shows "first value".
- You change the number in the result, with the slider or with "Allow 31 ms". Each check with this limit then uses it.
- `except late-presses of 10`: 1 late press of 10 is right, 2 are a fault. The result shows the worst press beside the middle one (1).
- A new number or a new rule judges the old facts again (1).

|Measure|It is|
|-|-|
|`level`|Percent of a light at the output, above its rest in Blackout|
|`moved`|The difference to the last frame before the check took the light away|
|`back`|From the adapter in the list of the Mac to its first good frame|
|`gone`|From lost to ok. It has the time of your hand, so a rule reads it only for the engine|
|`after`, `apart`|From 1 press to 1 output, and between the outputs of 1 press|
|`beat - music`|Your taps with the light against your taps with the music. So your hand does not count|

## Results

- **Right**: each expected fact is there, and no rule finds a fault.
- **Not right**: a rule finds a fault, or the return did not come. The number and Allowed show.
- **Good enough**: you accepted an answer that has no number, for example "Ball glows".
- **Not known**: a fact is missing, with the name of its part.

At the start a check lists each rule with each part that must have a fact. A light that was dark before Blackout gives "Strobe: it was dark before Blackout". A rule that the rig cannot use shows "Not used here" and does not block Right.

The first line says how far the proof goes, and on which build: "Up to the output. Nobody looked at the lights."

## 6 prompts

|Prompt|You do|
|-|-|
|picture|Press lights in a picture of the rig, with names and no colour|
|choice|Press 1 of 2 to 5 answers|
|compare|Look at 2 things side by side|
|slider|Move it to what you see|
|tap|Tap 8 times. When the taps are too far from each other: "Tap again"|
|words|A sentence or a photo, in "Say more". It decides nothing|

- Each step has 1 question at most, and says Do and Look at.
- Each prompt also has "I did not see this".
- The desk shows its own values only after your answer.

## How a step waits

- The step shows "The desk waits for: DMX USB Pro not connected". The event ends it. No button Next, no timer.
- A different event shows "Not this one".
- An event that comes during a question ends the next step only while its state is still true (1).
- "Nothing changed" says what is missing, and what to try.

## Permission

- Doctor never opens itself. While PERFORM is on, it only reads.
- PERFORM does not show a set that you play by hand (3, `GLOSSARY.md`). So before the first check with `takes`, Doctor asks 1 time: **Is this a rehearsal?** It also shows what plays now. The answer ends when the desk closes or PERFORM goes on.
- With No, such a check does not start.
- The button names the effect: "2 cue stacks play. End the engine".
- The desk refuses the light of Doctor while a cue stack plays. Blackout, a cue, End step or a lost window ends this light. It is not in the show and not in the programmer.
- After each end, Doctor compares the desk with `after`. A line stays until it is repaired: "Blackout is still on. Press Blackout."

## When an answer gets old

- A new `for ... asks` line, a changed step or question, a rule with no fact, or a change of Patch, output, device, address or mode.
- After a change of Patch, only the changed lights.
- Not old: a new evening, a new build, a `robot` line.
- Each light keeps its own answer. A Blackout of your normal work with new lights on asks 1 question.

## Place at 1280 x 800

- The buttons Doctor and Keep this are in the line under the bar, in each layout.
- Doctor opens the region at the right edge, 269 px wide (3, `.options-edge`). A tool or the tempo can take this region. The button then shows "Step 1 of 2".

## A package brings its checks

`scripts/check-doctor.mjs` runs in `npm run test:checks`:
- `tests` is the hash of the titles of all tests with a tag of a `for` line. A changed title is refused until the package adds a `for` line, or a line `same HASH "reason"`.
- A new tag needs a `for` line, or a line in `doctor/none.txt`. When its test also has a tag of a check, the script names this check, and the line must name it too.
- `doctor/start.txt` has the tags of the first day. It only gets shorter.
- Each `do`, `look`, `because` and `breaks` must be there. No private data.

A robot does each check in the real UI, with fake devices. The good run finds nothing. The run with each fault of `breaks` finds its rules.

`harness/run.mjs` locks `doctor/`, so no build agent makes a limit wide.

## Back to the agents

- The desk adds a line to `doctor/results.jsonl` in its data folder: check, part, facts, who gave them, your words, build, Patch.
- `scripts/doctor.mjs` prints at most 20 lines: faults, accepted, old. A start hook runs it in each session on this Mac.
- The lead makes an item. First a test shows the fault, then comes the repair with `for ITEM asks NAME "Repaired: ..."`.
- `--release` names each check that is open, old or only simulated, and each line of `none.txt` since the last release. This replaces the paper of RIG-CHECK.
- The build must name its commit. Today the version is 0.0.0 (3).
- Results, words, photos, names of songs and places, addresses and serial numbers stay on this Mac.

## Words for GLOSSARY.md

**Doctor**, **Check**, **Allowed**, **Result**, **Before the show**, **Rehearsal**, **From the show**, **Keep this**, **First value**.

## Weak

- The desk cannot know if you or an agent answered.
- An agent can still write a weak reason. The script only makes it visible.
- A lamp that is slow, or a strip controller that hangs, gives no record. Only you see it.
- 100 fixtures do not fit at the edge: groups come first.
- The Mac can go to sleep during a show: no code stops this (3). Doctor cannot repair it. It needs an item of its own.
