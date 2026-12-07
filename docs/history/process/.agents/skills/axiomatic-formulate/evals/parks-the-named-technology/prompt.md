---
tags: [axiomatic]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

ok so plant ops sent this over and I need to turn it into requirements for the team before we start designing anything:

"We need to always know the fill level of the three mixing tanks. Right now operators walk over and read a sight glass, and last month tank 2 overflowed during a night shift. The level reading has to refresh every 10 to 50 ms so the control loop can use it. Please use the ultrasonic sensors we already have in the warehouse and publish the values over MQTT to the Grafana dashboard. Should be cheap and reliable."

Can you write up the requirements? Save them as requirements.md.
