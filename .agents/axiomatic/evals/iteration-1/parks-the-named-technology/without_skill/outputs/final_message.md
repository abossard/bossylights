I wrote the requirements up as `requirements.md`: 21 requirements, but 13 of them still have a missing value and one needs a scope decision, so this is a draft to take back to plant ops, not a baseline to design from.

The request mixes what they need with how to build it, so I handled it this way:

- **Ultrasonic sensors, MQTT and Grafana are parked as design inputs, not requirements.** Each is recorded with the need behind it and what we have to check. They are the first options to evaluate, and the default if they pass.
- **The control loop and the dashboard are split into two outputs.** The 10 to 50 ms figure only makes sense for the loop, and MQTT to a dashboard is not a path to feed a control loop from.
- **I added a high-level alarm and, as a proposal, an automatic fill stop.** Nothing in the request would have prevented the night-shift overflow, since a dashboard only helps when someone is watching it.
- **Only 5 of the 21 requirements are things plant ops actually said.** 10 are derived from what they said and 6 are my proposals. Each is labelled, so plant ops can strike what they don't want.

Questions for plant ops that block the most (the file has all 11):

1. What caused the tank 2 overflow, and what is supposed to stop a fill today?
2. Which control loop is meant, and where does "10 to 50 ms" come from? That is unusually fast for tank level, and the warehouse sensors may not be able to do it.
3. Should the system stop the fill automatically at high level, or only alarm?
4. Which ultrasonic sensors are in the warehouse (model, quantity)?
5. Are ultrasonic, MQTT and Grafana hard constraints or preferences?
6. What is in the tanks? If it is hazardous, overflow protection may need a separate safety review.

Also missing: a budget figure for "cheap" and an acceptable outage for "reliable".
