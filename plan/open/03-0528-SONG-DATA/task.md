Read the beat grid, the phases and the events of a song from Musicky. (one work item)

Use `@SONG-DATA` on each test. (owner, 2026-12-23: "Phases and that stuff, is now with musicky or will come from some external tool, yes")

`@SONG-DATA` The desk reads the data of a song that another tool made, and makes no analysis of its own. When the operator opens a song, the desk finds its data, and the Song list shows the phases as a strip and says "No phases" when there is none. The desk reads the files and never changes them. It works when Musicky does not run. Musicky owns the format and describes it in `docs/song-data.md` of its repository; the facts for us are in `harness/out/waves/MUSICKY.md`.

- One small reader with one place for the format. It reads `~/Library/Application Support/QLC+/edm-analysis/final/<id>.json` and `index.json` now, and can change to the planned file with our audio hash later. It refuses a `schema` that it does not know, and says so.
- Today it matches a song by its path, with the length as a check. When a file has our audio hash (`crates/song-fingerprint`), the hash wins.
- The data are the first downbeat, the tempo, the beats in a bar, the phases with their label, start, end and confidence, the events, and the energy of each bar. A confidence of 50 means unknown. A buildup is often wrong: the desk shows the confidence, and the operator sets what a buildup starts.
- Reading a file never waits on the output path, and a missing, broken or new file stops nothing.
- A test uses small files that it writes itself in the known form, never the library of the owner. It opens a song, sees its phases, and a cue stack that starts on a bar of the grid gives its DMX values at that bar.

SONG-SHOW-LOOKS, SONG-SHOW-CUES, SONG-FOLLOW and DECK-SHOWS use this in place of PHASE-ANALYSE and PHASE-FUSION, which are stopped. PHASE-EDIT, PHASE-SAVE and PHASE-PROJECT stay.
