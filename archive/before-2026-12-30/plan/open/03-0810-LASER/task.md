The looks of a laser follow the beat of the desk, and the operator controls the looks from the desk. **It has no place in the order yet.** (owner, 2026-12-24: "artnet and laser output should go into the plan, not prioritized yet") It comes after ART-NET.

**The desk only controls the laser program** (owner, 2026-12-25). It gives the looks and the beat, and the laser program sends to the laser. The desk sends nothing to a laser.

Use `@LASER` on each test. Add the tag of each part that the test covers.

The desk controls a laser application, and this application sends to the laser. The first step is the design: `axiomatic-decompose` on the requirements below, and `axiomatic-select` for the link of the beat. It says for each part which program builds it. (request of the lead of the laser application, 2026-12-24)

Requirements. The needs are words of the owner. The numbers are guesses of an agent, so the owner confirms them before the design:

- `@LASER-BEAT` Each look moves on the beat that the desk follows: 20 ms apart or less, with the same first beat of the bar, and again after 1 beat when the tempo changes. (need: "it should have beat integration, e.g. BPM integration from bossylight", owner, 2026-12-23) Work in both programs.
- `@LASER-LOOK` A press at the desk shows a look that a person prepared, or no look. The light changes 50 ms or less after the press. Work in the desk: it needs the Art-Net output.
- `@LASER-FORM` The operator changes the form and the colours of a look from the desk while it plays: size, amount, spread, count, speed, turn, spin, side, height, a palette and a hue. (need: "fully adaptible viausally, including colors and eerything", owner, 2026-12-24) Work in the laser application. The desk needs only controls for the new channels.
- `@LASER-SETUP` A person makes the desk ready for the laser with no typed number. (need: "very easy and flexibel to setup", owner, 2026-12-23) Work in both programs.
- A look goes on at the last tempo while the desk hears no beat. Work in the laser application.

Limits: only a person at the laser application turns the laser light on, and the desk can make it dark at each moment. The light goes dark 2.5 seconds after the desk is gone. A look flashes 3 times each second or less. All that a desk can do with the laser application today stays possible, also for a desk of another maker. No code of the laser application goes into this repository.

Candidates for the link of the beat, and not decisions: OS2L from the desk to the laser application (one message has the tempo and the number of the beat, but it is a second connection to prepare), or the beat and the tempo in channels of the same universe (one connection, but large steps).

Open questions for the owner:

1. Does the desk only control the laser application, or must it also send to a laser itself? The recorded words of the owner name only control. Recommendation: only control, because the limits and the rule for the light are in the laser application.
2. Can the fixture file of the laser application, and its name, go into the public library of the desk? The laser application is private today. Until a yes, the operator loads the file with `--fixtures`.
3. Is each number above correct, and does the operator need all 9 values of the form at the desk?
4. Which palettes count: the ones of the desk, or the ones of the laser application?
