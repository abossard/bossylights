# Problem: fill level of the three mixing tanks

Requirements drawn from the plant ops request, written before any design. Nobody has confirmed them yet. Plant ops own the need, and questions 1 to 6 below could change the requirements, so design should wait for those answers.

How to read this: a functional requirement (FR) says what the system must achieve and names no technology. Its design range says when it counts as met. A constraint bounds every solution. A parked means is a solution that the request proposed. It is kept as a candidate for the design step (a candidate DP, short for design parameter) and it is not a requirement unless plant ops say that it is mandatory.

## Needs

- CA1: "We need to always know the fill level of the three mixing tanks."
- CA2: "Right now operators walk over and read a sight glass"
- CA3: "last month tank 2 overflowed during a night shift"
- CA4: "The level reading has to refresh every 10 to 50 ms so the control loop can use it."
- CA5: "Should be cheap and reliable."

## Essential FRs

Status: unconfirmed (proposed on 2026-11-28, waiting for plant ops to confirm or correct)

| FR  | Statement | Design range | From | Basis |
|-----|-----------|--------------|------|-------|
| FR1 | Measure the fill level of each of the three mixing tanks continuously | The reading of each tank is renewed every 10 to 50 ms at the point where it is used for control. Accuracy: not given (question 4). Share of time the reading is available: not given (question 5). | CA1, CA4, CA5 | stated; accuracy and availability missing |
| FR2 | Give the operators on shift the current level of each tank without a walk to the tank | Readable from the place where the shift works, on every shift, nights included. What they read is at most 2 s old. The place is not given (question 3). | CA1, CA2 | need inferred, range guessed |
| FR3 | Keep each mixing tank from overflowing | 0 overflows on any shift. The level stays below a highest permitted level for each tank. These levels are not given (question 1). | CA3 | guessed |

FR3 rests on a guess about intent. The request asks to know the level, and it gives the overflow as the reason. Knowing the level does not stop an overflow unless a person or a machine acts on it, so the need behind CA3 is written as a requirement of its own. If stopping an overflow belongs to the existing control loop or to another project, FR3 leaves this list and becomes background.

FR2 rests on an inference. The request never says who "we" are. That operators must be able to read the level away from the tank follows from CA2 and from the fact that a dashboard was proposed.

## Constraints

- C1 (input, no bound yet): the whole solution is "cheap". No amount is given, so no design can be checked against it yet (question 8).

No other constraint is confirmed. The ultrasonic sensors, MQTT and Grafana are parked below. Each one becomes an input constraint only if plant ops say it is mandatory (question 7).

## Parked means

- "the ultrasonic sensors we already have in the warehouse": candidate DP for FR1. Radar, hydrostatic pressure and load cells are other candidates.
- "publish the values over MQTT": candidate DP for FR2, as the way the reading reaches the operators. Whether it can also carry the reading to the control loop inside the range of FR1 is a check for the design step.
- "the Grafana dashboard": candidate DP for FR2. It may hide a further need for the history of the level (question 6).
- "the control loop": if it is still to be built, it is a candidate DP for FR3. If it exists, it is a consumer outside this system, and the 10 to 50 ms of FR1 is what its input needs (questions 1 and 2).
- A warning to the shift when a tank is nearly full, and an automatic stop of the fill: not in the request. Both are candidate DPs for FR3 if FR3 stays.

None of the parked means has been checked against the design ranges. That check belongs to the design step.

## Open questions

Answers to these would change an FR:

1. Is stopping an overflow part of this job, or does the job end when the level is delivered? It helps to know what would have prevented the overflow of tank 2: was anybody able to see the level that night, and did a control loop exist then? If stopping an overflow is in scope, what is the highest permitted level of each tank? This decides whether FR3 stays.
2. Does the control loop exist today, and where does "10 to 50 ms" come from: the cycle time of a controller, or how fast a tank can fill? Is 10 ms a real lower limit, or does the range mean "at least every 50 ms"? This sets the range of FR1. It may also be the number that drives the cost, which matters for "cheap".
3. Who has to see the level, from where, and how fresh must it be? Who is on the night shift and where do they work? Does 10 to 50 ms apply to what people see, or only to the control loop? The range of FR2 is a guess.
4. How accurate must the reading be (in mm or in percent of the tank height), over which part of the tank, and with the mixer running? The range of FR1 has no accuracy yet.
5. What do "always" and "reliable" mean in numbers? Which share of the time must the level be available, and what must happen when it cannot be measured: who is told, and may the control loop carry on with the last value? This completes the range of FR1 and may add an FR.
6. Does anybody need the past levels, for trends or for looking back after an incident, or only the current value? A yes adds an FR.

Answers to these would change a constraint:

7. Are the ultrasonic sensors from the warehouse, MQTT and Grafana required, or were they named because they are there? Please answer for each one: mandatory, preferred if it meets the ranges, or only a suggestion. If one is mandatory, what is the reason: already paid for, a site standard, other systems that read from it? Each mandatory one becomes an input constraint. The others compete with the alternatives in the design step.
8. What is the ceiling for "cheap", counting purchase, installation and yearly upkeep? What did last month's overflow cost? This gives C1 its bound.
9. Do site rules limit what may be installed at the tanks: hazardous-area classification, hygiene or cleaning rules, the contents of the tanks, or safety rules that apply once a system is meant to stop an overflow? Each one adds an input constraint.

The work stops here until plant ops confirm or correct FR1 to FR3.

## Checks

Each FR against the six tests of the method:

| FR  | Identity | Neutral | Single | Independent | Bounded | Level |
|-----|----------|---------|--------|-------------|---------|-------|
| FR1 | Without it nothing knows the level. | Holds for any sensor and any network. | One activity. "Continuously" and the refresh rate qualify it. | Can be met while operators still walk and while a tank overflows. | Refresh rate stated. Accuracy and availability open (questions 4, 5). | Comes from CA1 and CA4, not from a solution. |
| FR2 | Without it operators still walk to the sight glass. | Names no screen and no place. | One activity. | Can be met with a reading that is too slow for the control loop. FR1 can be met while nobody can read the level. | Guessed (question 3). | Comes from CA1 and CA2. |
| FR3 | Open. Question 1 decides whether it belongs. | Holds for a warning, an automatic stop or a control loop. | One activity. | A tank can be kept from overflowing without a continuous reading, and it can overflow with one. | Limit levels not given (question 1). | Comes from CA3. |

Candidates that did not stay as FRs, which leaves the minimum set above:

- "Refresh the level reading for the control loop every 10 to 50 ms": not a second requirement. It says how well FR1 must be met, so it is the design range of FR1.
- "Warn the night shift when a tank is nearly full": follows from FR3 plus a solution, namely a person who acts on the warning. Parked.
- "Publish the level values to the dashboard": follows from FR2 plus a solution. Parked.
- "Report the level reliably": "reliably" has no range, and it describes how well FR1 is met. It is now the missing availability and accuracy in the range of FR1 (questions 4 and 5).
- "Be cheap": no single part delivers it and every part adds to it. Constraint C1.

Tool run: `adx.py frlint` on this file asks no question about FR1 to FR3. On the request turned into three requirements in its own wording it asks six: a means named twice ("using the ultrasonic sensors", "over MQTT to the Grafana dashboard"), a missing range, a statement that does not start with a verb, two requirements in one statement ("cheap and reliable") and a word without a range ("reliable"). The tool only sees that the range cell of FR1 is filled, so it does not notice that the accuracy is missing. The Bounded column above records that gap.

## How the request was sorted

| Words of the request | Tag | Where it went |
|----------------------|-----|---------------|
| "We need to always know the fill level of the three mixing tanks." | need | CA1, then FR1 and FR2. "Always" is written into FR1 as "continuously". |
| "Right now operators walk over and read a sight glass" | need | CA2, then FR2 |
| "last month tank 2 overflowed during a night shift" | need | CA3, then FR3 |
| "The level reading has to refresh every 10 to 50 ms so the control loop can use it." | need, with its bound | CA4, then the design range of FR1 |
| "Please use the ultrasonic sensors we already have in the warehouse" | means | Parked, question 7 |
| "publish the values over MQTT" | means | Parked, question 7 |
| "to the Grafana dashboard" | means | Parked, questions 6 and 7 |
| "Should be cheap" | input constraint | C1, question 8 |
| "and reliable" | unknown | Range of FR1, question 5 |
