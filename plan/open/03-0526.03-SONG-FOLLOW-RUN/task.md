Follow the playing deck and measure the error of the Playhead. (one work item)

Use `@SONG-FOLLOW-RUN` on each test. Add the tag of each part that the test covers.

`@SONG-FOLLOW-RUN` While a deck plays the open song, the playhead is a pure function of the reports: the last song time plus the wall time times the pitch, it takes the first report after play and only the last value of a burst, and no beat or bar moves it, so the DMX output shows the cue of the song time that the recordings `play`, `tempo-change` and `late-reports` report (FSM T13, T14, T16, T17 tempo, T22; requirements Q7, Q10, Q11 on the DP9 playhead with the DP5 reports as input).

`@SONG-FOLLOW-LOAD` The engine reports the error between its playhead and each song time report of the followed deck as a load value with no limit, and the Load line of the open song shows it while the recordings play (requirement Q17 on DP10 monitoring, read only from the DP9 playhead).

Include the playhead error in session metrics. With tracing on, link the deck report to the playhead update and the first DMX frame that uses it. Check those links with the existing recordings. (owner, 2026-12-20)
