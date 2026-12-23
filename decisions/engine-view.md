# Engine view

- After a restart, the engine tries to reach its last state again, always in the same way, and the engine page shows it: also hardware that the show needs and that is not connected. Some hardware is optional, for example a MIDI input, and some is not, for example a DMX output. (owner, 2026-12-08, answer D2)
- The desk gets a health monitor that always gives the same result for the same data. It shows conflicts, delays and irregularities in relation to what they reach, as a graph with a timeline. It costs almost nothing and calculates only when somebody asks. The rules and the views are configuration and can change step by step. Tests can read the same data. (owner, 2026-12-23)
- The simulation of 2026-12-24 is approved: "the artifact looks good, yes. we can do that. make sure it's very efficient and that it will scale also with eg 100 fixtures, 1000 cues and so on. the the underlying graph engine needs to be very efficient and non-blokcing, but it also means it can be lazy/delayed." (owner, 2026-12-24)
- The work follows the number of new records, and not the size of the show. A sketch with 100 fixtures and 1000 cues decided this: `plan/open/03-0512-ENGINE-VIEW/simulation/scale.mjs`. (D1)
- The colour says how far a fault goes: a light, the show, or only the desk. (D3)
- "Usual" is the middle value of the same part from before. There is no fixed limit in ms, as the standing rule on load says. (D3)
- The view is a layout of its own, Engine, in the bar of the desk. (D3)
- A full ring loses records and never stops a thread. The view names the number of lost records. (D3)
- "Not steady" is the distance from a beat of the source to the nearest beat of the tempo that runs. When the source stops, the tempo runs on, so the input has a finding and no light has one. (D3, brief of ENGINE-VIEW, 2026-12-24)
- The operator edits the rules in the page, as in the simulation. The own file replaces the default, and "Default rules" removes it. (D3)
