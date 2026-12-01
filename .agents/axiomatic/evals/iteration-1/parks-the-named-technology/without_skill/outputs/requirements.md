# Mixing tank level monitoring: requirements

**Status:** Draft 0.1 for team review, 2026-11-28. Not yet confirmed by plant ops.
**Source:** the plant ops message quoted below. Nothing else was used. Anything that is not in that message is marked as derived or proposed.

## 1. The request

> We need to always know the fill level of the three mixing tanks. Right now operators walk over and read a sight glass, and last month tank 2 overflowed during a night shift. The level reading has to refresh every 10 to 50 ms so the control loop can use it. Please use the ultrasonic sensors we already have in the warehouse and publish the values over MQTT to the Grafana dashboard. Should be cheap and reliable.

## 2. What this is for

**Problem.** The level of the three mixing tanks is only known when an operator walks to a tank and reads the sight glass. Last month tank 2 overflowed during a night shift.

**Goals.**

- **G1.** The level of each tank is known continuously, without anyone walking to it.
- **G2.** A tank does not overflow again, including when nobody is nearby. Plant ops did not say this in so many words; it is implied by the incident and needs their confirmation.
- **G3.** The control loop gets a level signal it can use.
- **G4.** Low cost and dependable operation.

## 3. Five things to settle before design

The request mixes what is needed with how to build it, and some parts do not fit together. The requirements in section 4 are written around these points.

1. **Two different consumers are bundled together.** The 10 to 50 ms figure is for the control loop. MQTT and Grafana serve people looking at a screen. A screen does not need millisecond updates, and a message path through a broker does not guarantee when a value arrives, so it should not be assumed for control loop feedback. Section 4 treats these as two separate outputs (R5 to R7 and R8 to R11).

2. **The requested rate may be beyond the requested sensors.** An ultrasonic sensor has to wait for an echo: about 6 ms for every metre between sensor and liquid, before any averaging. Depending on the model, ultrasonic level sensors update anywhere from several times a second to once every few seconds. Whether the warehouse sensors can deliver a value every 50 ms is unknown until we have the model number (Q4). If they cannot, either the rate or the sensor choice has to change.

3. **The rate needs a source.** Tank level normally changes over seconds or minutes, so 10 to 50 ms is unusually fast for level control. We do not know which control loop is meant, whether it exists today, or where the figure came from. It is also unclear whether "10 to 50 ms" means "at least every 50 ms" or something else. R5 carries the figure as stated and marks it for confirmation (Q2).

4. **Nothing in the request would have prevented the overflow.** A dashboard helps only when someone is looking at it, and the incident happened on a night shift. The request asks for neither an alarm nor an automatic stop. R12 to R14 add them as derived or proposed requirements. We also do not know what actually caused the overflow (Q1).

5. **"Always", "cheap" and "reliable" cannot be tested as written.** Each needs a number or a definition (Q7, Q8).

## 4. Requirements

How to read the tables:

- **Origin.** S = stated by plant ops. D = derived, it follows from something they said. P = proposed by us, and does not count until plant ops agrees.
- **Priority** is our suggestion, to be confirmed in review.
- **[TBC, Qn]** means the value is missing and question n in section 6 asks for it.

### 4.1 Measurement

| ID | Requirement | Origin | Priority | How we check it |
|---|---|---|---|---|
| R1 | The system shall measure the fill level of each of the three mixing tanks continuously and automatically. No operator action is needed to obtain a reading. | S | Must | Demonstration on all three tanks over a full batch cycle |
| R2 | The measurement shall cover each tank from [TBC, Q6] up to and including its overflow level, with no blind zone near full. | D | Must | Fill test up to high level, compared against a reference |
| R3 | The reading shall be accurate to within ±[TBC, Q6] under all normal operating conditions, including with the mixer running and during filling and emptying. | D | Must | Comparison against a reference at several levels, mixer on and off |
| R4 | Each reading shall carry the tank identity, the unit ([TBC, Q6]: for example mm, % of capacity or litres), the time of measurement and a valid/invalid status. | D | Must | Inspection of the delivered data |

### 4.2 Control loop feed

| ID | Requirement | Origin | Priority | How we check it |
|---|---|---|---|---|
| R5 | The system shall deliver each tank's level to the control loop with a new value at least every 50 ms. Stated as "every 10 to 50 ms"; read here as "50 ms at the slowest, no need to go faster than 10 ms". Figure and meaning [TBC, Q2]. | S | Must, pending Q2 | Timing measurement at the control loop input |
| R6 | The delay between the level being measured and the value being available to the control loop shall not exceed [TBC, Q2] ms. | D | Must | Step test with timing measurement |
| R7 | The system shall signal to the control loop, within [TBC, Q2] ms, when a tank's value is invalid or has stopped updating. | D | Must | Fault injection: disconnect a sensor, interrupt the data path |

### 4.3 Operator view

| ID | Requirement | Origin | Priority | How we check it |
|---|---|---|---|---|
| R8 | Operators shall be able to see the current level of all three tanks at [locations TBC, Q5] without going to the tanks. | S | Must | Demonstration |
| R9 | The operator view shall update at least every [TBC, Q5] seconds. This is separate from R5; a display for people does not need the control loop rate. | D | Must | Timing measurement |
| R10 | The operator view shall show clearly when a reading is invalid or out of date. It shall never present an old value as current. | D | Must | Fault injection |
| R11 | Level history for each tank shall be kept for [TBC, Q5] and be viewable as a trend. | P | Should | Inspection |

### 4.4 Overflow protection

| ID | Requirement | Origin | Priority | How we check it |
|---|---|---|---|---|
| R12 | The system shall raise an alarm when any tank reaches a high-level threshold set for that tank, below its overflow level. The alarm shall reach the responsible operator on every shift, including nights, without relying on anyone watching a screen. | D | Must | Simulated high level on each tank; confirm the operator receives the alarm |
| R13 | When a tank reaches a second, higher threshold, filling of that tank shall stop automatically, with no operator action. | P | Decision needed (Q3) | Functional test on each tank |
| R14 | A failure of the operator view, or of whatever carries data to it, shall not stop the control loop feed (R5 to R7), the alarm (R12) or the automatic stop (R13) from working. | P | Must | Disable the operator view path, then repeat the R5, R12 and R13 tests |

### 4.5 Availability and faults

| ID | Requirement | Origin | Priority | How we check it |
|---|---|---|---|---|
| R15 | The system shall run 24 hours a day on all shifts, with availability of at least [TBC, Q7]. | S ("always", "reliable") | Must | Record kept over an acceptance period |
| R16 | Sensor, power and communication faults shall be detected and announced to operators within [TBC, Q7]. | D | Must | Fault injection |
| R17 | A fault affecting one tank's measurement shall not stop measurement on the other two. | P | Should | Fault injection |
| R18 | After a power interruption the system shall resume by itself, with no manual steps. | P | Should | Power-cycle test |
| R19 | It shall be possible to check each tank's reading against an independent reference, for example the existing sight glass. | P | Should | Demonstration of the check procedure |

### 4.6 Cost and installation

| ID | Requirement | Origin | Priority | How we check it |
|---|---|---|---|---|
| R20 | The total cost of hardware, installation and commissioning shall not exceed [budget TBC, Q8]. Equipment the plant already owns shall be used wherever it meets R1 to R19 and R21. | S ("cheap", "sensors we already have") | Must | Cost review |
| R21 | All equipment at the tanks shall be suitable for the tank contents and the area it is installed in: chemical compatibility, temperature, cleaning regime and any hazardous-area classification [TBC, Q9]. | D | Must | Datasheet and certificate review |

## 5. Technologies named in the request (parked as design inputs)

Plant ops named three technologies. They are recorded here and deliberately kept out of section 4, because each one is a way of meeting a need, and we do not yet know that it meets it. They are the first options to evaluate in design and the default choice if they pass. If plant ops says any of them is a hard constraint (Q10), it moves into section 4 as a constraint, and any requirement it cannot meet has to be renegotiated with them.

| ID | Named in the request | The need behind it | Why it is not a requirement yet | What we need to find out |
|---|---|---|---|---|
| D1 | Ultrasonic sensors from the warehouse | Keep cost down by using stock (R20) | Unknown whether they meet R2, R3, R5 or R21. Ultrasonic sensors have a dead zone directly below the sensor, which is the near-full region that matters most for overflow. Foam, vapour, a stirred surface and mixer internals can disturb the echo. The update rate may be too slow (section 3, point 2). | Model and datasheet, how many work, whether there are spares. Then check them against R2, R3, R5 and R21. |
| D2 | MQTT | Get readings to the dashboard, presumably over infrastructure that already exists | Transport is a design decision. It is a reasonable candidate for the operator view (R8 to R11). It should not be assumed for the control loop feed (R5 to R7), because delivery through a broker has no guaranteed timing. | Is there a broker and a network at the tanks today, and who runs them? Is that why MQTT was named? |
| D3 | Grafana dashboard | Operators see the level without walking to the tank (R8) | The display tool is a design decision, and a dashboard on its own does not meet R12. | Does the dashboard exist already? Where are the screens, and who looks at them at night? |

## 6. Open questions

For plant ops unless another owner is named. Design should not start on the affected requirements until these are answered.

| ID | Question | Affects |
|---|---|---|
| Q1 | What caused the tank 2 overflow? Was the level known but not acted on, was nobody there, or did a valve or pump fail to stop? What is supposed to stop a fill today? | R12 to R14, G2 |
| Q2 | Which control loop is meant? Does it exist today, what does it run on, and what does it control (fill valve, pump)? Where does "10 to 50 ms" come from, and does it mean "at least every 50 ms"? What is the fastest a tank can fill, and how much headroom is there at the normal maximum level? Those two numbers set the rate that is really needed. Owner: plant ops with the controls engineer. | R5 to R7 |
| Q3 | At high level, should the system stop the fill automatically or only raise an alarm? If automatic, is that part of this project? | R13, scope |
| Q4 | Which ultrasonic sensors are in the warehouse: model, quantity, condition? | D1 |
| Q5 | Where does the level need to be visible (control room, at the tank, on a phone)? How often should the display update? How much history is wanted? | R8, R9, R11 |
| Q6 | Tank dimensions and overflow height for each tank, the accuracy needed, and the unit operators want to see. | R2 to R4 |
| Q7 | What does "always" and "reliable" mean in practice? For example, is an hour without readings on one tank acceptable if operators fall back to the sight glass? How quickly must a fault be noticed? | R15, R16 |
| Q8 | Is there a budget figure, and does it include installation labour? | R20 |
| Q9 | What is in the tanks, and under what conditions: foam, vapour, temperature, open or closed, hazardous-area classification, cleaning? Can the tanks be modified or taken out of service for installation? | R3, R21, D1 |
| Q10 | Are ultrasonic sensors, MQTT and Grafana hard constraints or preferences? What is the reason for each? | Section 5 |
| Q11 | Who receives alarms on a night shift, and how are they reached today (horn, beacon, phone, radio)? | R12 |

## 7. Scope and assumptions

**In scope:** level measurement on mixing tanks 1 to 3, delivery of the level to the control loop, the operator view, and the high-level alarm.

**Undecided until Q3 is answered:** the automatic fill stop (R13).

**Out of scope:** the control loop itself, beyond supplying its level input; any other tanks; removal of the sight glasses.

**Assumptions, none verified:**

- The sight glasses stay in place as a manual fallback and as a reference for checking readings.
- The three tanks are similar enough for one solution.
- "The control loop" means automatic control of tank filling.

**Flag:** if the tank contents are hazardous, overflow protection may fall under functional-safety or regulatory rules that this document does not cover. Q9 decides whether a separate safety review is needed.

## 8. Traceability

Every part of the request and where it ended up.

| Phrase in the request | Captured in |
|---|---|
| "always know the fill level of the three mixing tanks" | R1 to R4, R15 |
| "operators walk over and read a sight glass" | G1, R8, R19 |
| "tank 2 overflowed during a night shift" | G2, R12 to R14, Q1 |
| "refresh every 10 to 50 ms so the control loop can use it" | R5 to R7, Q2 |
| "use the ultrasonic sensors we already have in the warehouse" | D1, R20, Q4 |
| "publish the values over MQTT" | D2, Q10 |
| "to the Grafana dashboard" | D3, R8 to R11, Q10 |
| "cheap" | R20, Q8 |
| "reliable" | R15 to R18, Q7 |
