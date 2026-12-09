# Cockpit

Made by `npm run cockpit` from `matrix.json`, `proof.json` and the result files. Do not change it by hand. [cockpit.md](../cockpit.md) tells how.

## Latest results

| Result | Value | Source | When |
|---|---|---|---|
| npm test | fail, exit 1, 0 min | `target/cockpit/runs.json` | 2026-12-09 00:52 UTC |
| Contract tests | pass 91 | `target/contract.xml` | 2026-12-09 00:36 UTC |
| Model check | pass: 2,565,961 states, depth 16 | `target/tlc-slice.txt` | 2026-12-09 00:52 UTC |
| Simulation harness | pass 3 | `target/cockpit/simulation.log` | 2026-12-09 00:52 UTC |
| Mutation score | 86%: 32 caught, 5 missed, 6 unviable, 0 timeouts | `target/cockpit/mutants/mutants.out/outcomes.json` | 2026-12-09 01:02 UTC |
| App tests | pass 22 | `test-results/results.json` | 2026-12-09 00:37 UTC |

## Level 1

| FR | DP | Reached |
|---|---|---|
| FR1 Keep the show valid and let the operator change it | DP1 | Spec |
| FR2 Give each channel one value in each frame | DP2 | Simulation |
| FR3 Start and end content at the right time | DP3 | Spec |
| FR4 Send the channel values to each output | DP4 | Spec |
| FR5 Show the operator the true state | DP5 | Spec |
| FR6 Turn screen and physical input into actions | DP6 | Spec |
| FR7 Come back to the last state after a restart | DP7 | Spec |

## Level 2

| FR | DP | Spec | Model | Contract | Simulation | Mutants | App | Rig | Reached |
|---|---|---|---|---|---|---|---|---|---|
| FR1.1 Change the show only by checked edits: patch, mode, looks, maps, layout, settings | DP1.1 | pass | pass 3 | pass 2 | pass 65 | none | none | none | Simulation |
| FR1.2 Undo and redo one operator action | DP1.2 | pass | none | none | none | none | none | none | Spec |
| FR1.3 New, open, save and save as | DP1.3 | pass | none | none | none | none | none | none | Spec |
| FR1.4 Autosave when the operator turns it on | DP1.4 | pass | none | none | none | none | none | none | Spec |
| FR1.5 Find a fixture and place it where it fits | DP1.5 | pass | none | none | none | none | none | none | Spec |
| FR2.1 Choose the winner for each channel: the later value, or HTP when set | DP2.1 | pass | pass 1 | pass 4 | pass 65 | pass 6 | none | none | Mutants |
| FR2.2 Scale the intensity by Master | DP2.2 | pass | pass 2 | pass 6 | pass 65 | fail 2 of 12 | pass 2 | none | Simulation |
| FR2.3 Blackout, and back to the values before it | DP2.3 | pass | pass 2 | pass 8 | pass 65 | fail 2 of 17 | pass 2 | none | Simulation |
| FR3.1 Start content at the press | DP3.1 | pass | pass 2 | pass 4 | pass 65 | fail 1 of 2 | pass 2 | none | Simulation |
| FR3.2 Align beat-aligned content, eager or late | DP3.2 | pass | none | none | none | none | none | none | Spec |
| FR3.3 End content; an end for content that already ended changes nothing | DP3.3 | pass | none | none | none | none | none | none | Spec |
| FR3.4 Play a song: the playhead starts and ends its items | DP3.4 | pass | none | none | none | none | none | none | Spec |
| FR3.5 Keep a musical clock; only an operator action changes its source | DP3.5 | pass | none | none | none | none | none | none | Spec |
| FR4.1 Send each frame to each output at its own rate | DP4.1 | pass | none | pass 1 | none | none | none | none | Spec |
| FR4.2 Find and report an output fault | DP4.2 | pass | none | none | none | none | none | none | Spec |
| FR4.3 Bring an output back when its device returns | DP4.3 | pass | none | none | none | none | none | none | Spec |
| FR4.4 Stop all output | DP4.4 | pass | none | none | none | none | none | none | Spec |
| FR4.5 Keep output when the window closes or stops | DP4.5 | pass | none | none | none | none | none | none | Spec |
| FR5.1 Show the value that is on the light | DP5.1 | pass | pass 2 | pass 3 | pass 65 | none | pass 2 | none | Simulation |
| FR5.2 Show what plays, Master, Blackout and holds | DP5.2 | pass | none | none | none | none | none | none | Spec |
| FR5.3 Show connections, faults, and what a restart misses | DP5.3 | pass | none | none | none | none | none | none | Spec |
| FR5.4 Show why the engine refused an action | DP5.4 | pass | none | none | none | none | none | none | Spec |
| FR5.5 Show the history of actions | DP5.5 | pass | none | none | none | none | none | none | Spec |
| FR6.1 Map and unmap a physical control; a new map replaces the old one | DP6.1 | pass | none | none | none | none | none | none | Spec |
| FR6.2 A physical fader takes over only when it reaches the value; again after a page change | DP6.2 | pass | none | none | none | none | none | none | Spec |
| FR6.3 Choose and arrange the controls on the console | DP6.3 | pass | none | none | none | none | none | none | Spec |
| FR6.4 Read physical controls | DP6.4 | pass | none | none | none | none | none | none | Spec |
| FR7.1 Restore the live state after a restart | DP7.1 | pass | none | none | none | none | none | none | Spec |
| FR7.2 Restore unsaved edits after a crash; the show file does not change | DP7.2 | pass | none | none | none | none | none | none | Spec |
| FR7.3 Find what blocks the restore | DP7.3 | pass | none | none | none | none | none | none | Spec |
