I wrote the request up as three proposed requirements with their open questions and saved it here:

/tmp/claude-0/-home-user/71edb29e-c92d-5604-8c35-544a5e20d011/scratchpad/evalruns/iteration-1/parks-the-named-technology/with_skill/outputs/requirements.md

The status is **unconfirmed**. Plant ops own the need, and several answers below could change a requirement, so the team should not start designing until plant ops have confirmed or corrected FR1 to FR3.

## Questions for plant ops

These would change a requirement:

1. Is stopping an overflow part of this job, or does the job end when the level is delivered? Would a level on a screen have prevented the overflow of tank 2 that night, and did a control loop exist then? If it is in scope, what is the highest permitted level of each tank?
2. Does the control loop exist today, and where does "10 to 50 ms" come from: the cycle time of a controller, or how fast a tank can fill? Is 10 ms a real lower limit, or does the range mean "at least every 50 ms"?
3. Who has to see the level, from where, and how fresh must it be? Does 10 to 50 ms apply to what people see, or only to the control loop?
4. How accurate must the reading be, over which part of the tank, and with the mixer running?
5. What do "always" and "reliable" mean in numbers, and what must happen when the level cannot be measured?
6. Does anybody need past levels (trends, looking back after an incident), or only the current value?

These would change a constraint:

7. Are the ultrasonic sensors from the warehouse, MQTT and Grafana mandatory, preferred if they meet the ranges, or only suggestions? Please get an answer for each one, with the reason if it is mandatory.
8. What is the ceiling for "cheap", counting purchase, installation and yearly upkeep?
9. Do site rules limit what may be installed at the tanks (hazardous area, hygiene, tank contents, safety rules for a system that is meant to stop an overflow)?

## The proposed requirements

| FR  | What the system must do | Met when | Basis |
|-----|-------------------------|----------|-------|
| FR1 | Measure the fill level of each of the three mixing tanks continuously | The reading of each tank is renewed every 10 to 50 ms at the point where it is used for control. Accuracy and availability are not given yet. | stated |
| FR2 | Give the operators on shift the current level of each tank without a walk to the tank | Readable from where the shift works, nights included, and at most 2 s old. The place is not given. | need inferred, range guessed |
| FR3 | Keep each mixing tank from overflowing | 0 overflows on any shift. The limit levels are not given. | guessed |

Two of these rest on my reading of the intent:

- **FR3 is a guess.** The request asks to know the level and gives the overflow as the reason. Knowing the level does not stop an overflow unless a person or a machine acts on it, so I wrote that need as its own requirement. If stopping an overflow belongs to the existing control loop or to another project, FR3 comes out (question 1).
- **FR2 is inferred** from the sight-glass sentence and from the fact that a dashboard was proposed. Its 2 s is my number, not theirs (question 3).

## What I kept out of the requirements

- **The ultrasonic sensors, MQTT and Grafana** are solutions, so they are parked as candidates for the design step: the sensors for FR1, MQTT and Grafana for FR2. Each becomes a constraint only if plant ops say it is mandatory (question 7).
- **"Cheap"** is a constraint on the whole solution. It has no amount yet, so nothing can be checked against it (question 8).
- **"Reliable"** and **"always"** have no numbers. They are recorded as the missing availability and accuracy in the range of FR1 (questions 4 and 5).

I have not checked whether the parked technologies can meet the 10 to 50 ms range. That check belongs to the design step, and it is one reason why questions 2 and 7 matter before anybody commits to them.

The file also holds the needs in plant ops' own words, the checks each requirement passed, and a table that shows where each sentence of the request went.

Can you confirm or correct FR1 to FR3, or pass the questions on to plant ops? I have stopped here and done no design.
