# The states of a DJ set

The lead read this design on 31 December 2026 and said yes, with changes. The changes are in it. The table of the steps says what is built. The design comes from `DJ-SET.md` (the errors), `RECORDING.md` (the rules) and the code of 31 December 2026. **D3** is an assumption, to look at again after a real set.

## What a person expects

- The DJ plays songs on decks, and does nothing for the light. The light operator sees 1 name for the song that plays, the same one on each screen.
- PERFORM plays the cues and the recording of the song that the people hear. A song with no cues does not make the rig dark.
- Record live stores each press, from the moment that it is on. When it cannot, the operator sees it at once.
- A player plays a song to its end, or until a person does something. A song, a file or a program with an error stops nothing else. The same events in the same order give the same states and the same DMX values.

## The parts that have a state

| Part | The question that it answers | Its table |
|---|---|---|
| Connection | Which connection of VirtualDJ counts? | 1 |
| Deck, 1 for each deck | Which song is on it, where is it, and does it play? | 2 |
| File, 1 for each file | Which song is in this file? | 3 |
| Master song | Which deck do the people hear? | 4 |
| Player with PERFORM | What does the desk play by itself? | card t204 |
| Look | Which song gives the light? | 5 |
| Record live | What did the operator press? | 6 |

- **1 owner and 1 queue.** The output thread has all 7 states, and only this thread changes them. Each event gets its engine time and its number when it comes, and the owner takes the events in this order.
- **1 pure calculation:** `step(state, show, event) -> (state, actions)`. It reads no clock, no file and no lock. The time is in the event.
- **3 actions only:** read a file, ask VirtualDJ for reports, store a take. Other threads do them. Each result comes back as an event, so no table waits for an answer. A new frame is an event too: "the time is now t". The state after it is the same with 1 frame or 10 frames in between.

![The states and what goes from one to the next](dj-states.svg)

In each table, "=" means that nothing changes. "-" means that the event cannot come in this state. If it comes, nothing changes, and the desk writes it in the list of events. An event that a table does not name changes nothing in this table.

## Table 1: the connection

A connection is silent when it sent nothing for 1 s, or when it never sent. **D3** When all decks stand, VirtualDJ has nothing to send. So a silent connection keeps its place until another one sends.

| Event | No connection | C counts and sends | C counts and is silent |
|---|---|---|---|
| D opens | D counts, with no deck yet | =, D waits | =, D waits |
| C sends values | - | The decks get them | The decks get them, C sends |
| D sends values | - | The desk stores them for D only | D counts, and the decks get all its values |
| C closes | - | The connection that sent last counts, else No connection | The same |
| D closes | - | = | = |

When another connection counts, its values go through table 2 as normal events. Its beats count from then on too. When C closes or is silent while a deck plays, the text is "VirtualDJ sends nothing".

## Table 2: 1 deck

All values that come in 1 read are 1 event, with the song first. So their order inside VirtualDJ does not count.

| Event | Empty | Stands | Plays |
|---|---|---|---|
| It gets song S. Action: read the file | Stands at 0, or plays from 0, as VirtualDJ says | Stands at 0 | Plays S from 0 |
| It ejects, or VirtualDJ has fewer decks | = | Empty | Empty |
| It plays | = | Plays from its place | = |
| It stops | = | = | Stands at its place |
| VirtualDJ says the place t | = | Stands at t | Plays from t |
| Speed, loop, reverse, a hand on the jog wheel | = | = | Plays on, with another course |
| Volume, crossfader, master deck | The value is stored | The value is stored | The value is stored |
| It comes to the end of the song | - | - | Stands at the end |
| The connection closes or is silent | = | = | Plays on, up to the end of the song |

The place between 2 reports is the calculation of `engine-core/src/decks/track.rs`. A deck that starts and gets no place in 1 s plays from its old place. VirtualDJ gives the length in whole seconds, so with no connection the end can come up to 1 s late.

## Table 3: 1 file

The same table is for the song file of a deck and for the data of a song (beat grid, phases). A read that has no answer after 0.5 s does not hold the next read, and the files of the decks come first. An answer counts only for the version of the file that the desk asked for. When 2 reads of this version run, the first answer counts.

| Event | Not read | Reads since t | Known | Not known, with the reason |
|---|---|---|---|---|
| A deck or the Song list gets it | Reads. A type that is not MP3: Not known | =. When a deck gets it and the read is older than 0.5 s, the desk starts a new read | = | Reads |
| The song comes | Known | Known | Known | Known |
| An error comes | Not known | Not known | = | = |
| No answer | - | =, after 0.5 s the text names the file | - | - |
| No deck has it now | = | =, the answer counts later | = | = |
| The file changes on the disk | = | Reads again | Reads again, and the old song counts until then | Reads |
| 0.5 s after an error, while a deck has it | - | - | - | Reads |
| 10 s after an error, while no deck has it and Record live waits for it. **D3** | - | - | - | Reads |

## Table 4: the master song

A deck is **heard** when it plays and its volume and its side of the crossfader are above 0.

| Event | None | On deck n | Last heard: song and place |
|---|---|---|---|
| Deck m is heard now | On deck m | On deck m, if VirtualDJ calls m the master deck, else = | On deck m |
| VirtualDJ calls m the master deck | = | On deck m, if m is heard, else = | = |
| Deck n is not heard now | - | On the other deck that is heard (master deck first, then the lowest number), else Last heard | - |
| Deck n jumps, or changes its speed | - | On deck n, at the new place | = |
| Deck n gets another song and plays on | - | On deck n, with the new song | - |
| Another deck gets a song, ejects or jumps | = | = | = |
| The file of the song is known now, or an error | = | =, and the song has its name and its cues | = |
| Another show opens | On deck m, if m is heard, else = | On deck m, if m is heard, else None | On deck m, if m is heard, else None |
| PERFORM, Record live, Play, another open song | = | = | = |

The state has the song and not only the number of the deck. So a song that the DJ loads for later never becomes the master song. When 1 report stops the deck and moves it, the stop counts first.

In "Last heard" the light stays at the last place that the people heard. The DJ can move this deck, and the light changes when it plays again. **D3**

Record live still stores each press into the song that was heard last (the lead, 31 December 2026: "A press is never lost"):

| In "Last heard" | The place of the press |
|---|---|
| Its deck still plays the song forward, with its volume or its side of the crossfader at 0 | The place of the deck |
| Its deck stands, plays in reverse, or has another song | The place that the people heard last |

On a deck that the people hear, Record live also stores each press during reverse and with a hand on the jog wheel. The place of the press is the furthest place that the song had before it went back. When the song goes forward again more than 250 ms before this place, that is a jump (rule 10 of `RECORDING.md`). What he starts and stops while the song does not go forward has no length in the song, so the take does not contain it. Backspin sends no reverse: a deck that plays and says a place less than 250 ms before the last one goes back too, and it holds there **D3**

## Table 5: the look

A song **has cues** when it has a cue, a phase with a cue stack, or a recording. With Auto-DJ on, a rule that fits the song counts too. The look is the song that plays (see below), or the last one that had cues. The owner decided this on 31 December 2026 (`OWNER.md`).

| Event | No look | The look is song S |
|---|---|---|
| Song T plays now, and has cues | The look is T | The look is T |
| Song T plays now, and has no cues, or its file is not known | =, the text says it | =, S stays on, and the text says it |
| T gets cues, or its file is known now, while it plays | The look is T | The look is T |
| The deck of S stops, ejects S, gets another song, or is not heard | - | =, S stands at the place that the people heard last |
| S is heard again | - | S goes on at the place of its deck |
| Stop at S in Running, while S only stays on for T | - | No look, up to the next song with cues. PERFORM stays on |
| Stop at S in Running, while S plays | - | PERFORM goes off, as in the table of t204 |
| Stop at the song on the other deck in Running | = | =, and the cues of the other song give no light until it is the song that plays, or its deck gets another song |
| Stop all | PERFORM goes off | No look, and PERFORM goes off. The next song that plays gives no light until he turns PERFORM on **D3** |
| A press of the operator, Release all | = | =, his presses are on top of the look |
| The operator removes the cues of S | - | No look |
| PERFORM goes on or off, or another show opens | The song that plays now, if it has cues | The song that plays now, if it has cues, else No look |

S has the full level while T plays, because the crossfader is at the side of T. Its FX go on at the tempo of T. Record live does not store the look of S into T, because the operator did not press it.

## Table 6: Record live

Record live stores 1 list: each press with its time, and each change of the song that plays. The takes are a pure calculation from this list, with the rules 5 to 10 of `RECORDING.md`. The desk writes the list to the show file each 0.5 s, as today. The list has the path of the file, so a press during a slow read is not lost. When VirtualDJ is connected and the player stands, the press on Record live is 2 events: Record live on, and PERFORM on.

| Event | Off | On | Off, and song S waits for its file |
|---|---|---|---|
| Record live on | On. The list starts with all that is on | = | On, and S still waits |
| Record live off | = | Off. Action: a take for each song that is known. The others wait | = |
| A press | = | It goes into the list. When the people hear no deck, table 4 says which place it has. A stop or a release also goes into the song of before in a mix, while the people hear it (rule 8) | = |
| The song that plays changes, jumps, starts or stops | = | It goes into the list | = |
| A file is known now | = | =, a part that waits from before gets its take | Action: the take of S. Then Off |
| A file has an error | = | =, and the text says it | =, and the text names S |
| The show refuses a take | The text names the song. The other takes go on | The same | The same |
| PERFORM on or off | = | = | = |
| Another show opens, or the app closes | = | As Record live off, and the parts that wait go into the show file | The parts that wait go into the show file |

## What all other places read

**The song that plays** is a calculation from tables 2, 3, 4 and the player. It gives the song, the deck, the place and the tempo. The engine sends it as 1 value in each picture, and the window calculates nothing of it.

| PERFORM | Decks | Player | The song that plays |
|---|---|---|---|
| Off | any | any | The song of the player |
| On | A master deck | any. A song that runs pauses | The song on the master deck |
| On | No deck is heard | Runs | The song of the player |
| On | No deck is heard | Stands | The song that was heard last, else the open song |

| Place | What it reads |
|---|---|
| Header of the Timeline | The song that plays, its deck, the state of its file, and if Record live stores |
| Timeline | The open song, at the place of its own deck |
| Running | 1 line for each song that gives light. The name and the cue stacks of a line come from the same song. The look of a song that does not play has the text "stays on" |
| Page and pads | What is on, by the operator or by a song. PERFORM and Record live |
| Song list | The deck of each song, and "No cues" as soon as such a song is on a deck |
| Tempo in the dock, FX | The tempo and the beat of the song that plays, from its place and its beat grid. With no such song, the last tempo goes on |
| DMX values | The look with its recording, the cues of the songs on the other decks at their level, and the presses of the operator on top |

A test needs 3 things to play a set again: the list of events, the show file at its start, and the beats of the audio input. The test compares the states and the DMX values. FX with random numbers already use a stored seed.

### The tempo and its source

The dock always names the source of the tempo that the FX use. The desk decides it: VirtualDJ while it is connected, and else the Audio input. PERFORM does not change it. After a tap, the source is Tap until the operator presses Automatic in Tempo.

| Event | Tap is the source | VirtualDJ is the source | Audio is the source |
|---|---|---|---|
| The operator presses Tap | The tempo of the taps | The tempo of the taps, from Tap | The tempo of the taps, from Tap |
| The operator presses Automatic | The last tempo goes on until VirtualDJ or Audio gives one | = | = |
| VirtualDJ connects | = | = | The last tempo goes on until VirtualDJ gives one |
| VirtualDJ disconnects | = | The last tempo goes on until Audio gives one | = |
| SYNC in VirtualDJ, or the pitch of the master song changes | = | The new tempo of the master song | = |
| SYNC at another deck | = | = | = |
| The place of the master song jumps | = | The beat of the new place | = |

The beat grid of the song in the desk counts, because the operator can select it. A song with no such grid has the grid that VirtualDJ gives for its deck. While the people hear no deck, the last tempo goes on, and after 2 s the desk says "No beat".

SYNC is a button of VirtualDJ. The desk gets only its result, as a new speed and a new place of the deck.

## Each documented error, and the row that answers it

| Error in `DJ-SET.md` | Answer |
|---|---|
| The desk stops recording after the first transition | Table 3, "No answer": only this file waits. Table 6, "A press": it goes into the list |
| A second connection stops the first one | Table 1, "D opens" and "D sends values", while C sends |
| 1 song file stops the data of all songs | Table 3 also has the data of a song. Each file has its own read |
| A song with no cues, and the rig is dark without a warning | Table 5, "Song T plays now, and has no cues": the look stays. The Song list says "No cues" before the change |
| Running shows the name of the wrong song | "What all other places read", line Running |
| The sound of a song is not smooth | The table of the player (t204) |
| The buttons PERFORM and Record live look the same | Line "Page and pads". Corrected in ff240a49 |
| A look from the middle of the song after its end | Table 4, "Last heard", and table 2, "It comes to the end". Not certain: no log shows what VirtualDJ sent |
| The tempo of the FX does not follow the deck | "The tempo and its source": 1 way for the place and the tempo |
| Tap changes the tempo while the dock says VirtualDJ | "The tempo and its source", "The operator presses Tap" |
| No connection at first after a restart | Table 1, "D opens". The cause is not known, and the list of events will show it |
| The next song on a deck that stopped becomes the master song (code) | Table 4 has the song and not the deck number |
| After the end of the connection a deck plays with no end (code) | Table 2, "It comes to the end of the song" |
| New and Open wait for the recorder (code) | Table 6, "Another show opens" |

"(code)" means that the error follows from the code, and nobody saw it. The other errors in `DJ-SET.md` are texts, mappings and controls. They have no state, so they have no row.

## The way from the code of today

Each step is useful alone, and goes on main alone. Its test has 1 case for each cell of its table. Steps 5 to 10 start after t204, because they change the same files. Step 6 comes before the steps that need a test of the DMX values.

| Step | What the operator or the tester gets | What it removes |
|---|---|---|
| 1. The desk writes the list of events, and a test plays a list again. Built | The next error has a log. The order of the values at the end of a song is known | The guesses about what VirtualDJ sends |
| 2. Running gets 1 line for each song, with its own name. Built | The name is always right in a mix | `light_beside` for Running, and `songPlays` in `today-show.ts` |
| 3. Table 1. Built | A second connection stops nothing | The rule "the newest connection counts" in `decks.rs` |
| 4. Table 3, first for the decks, then for the song data. Built | 1 file stops nothing. The text names it | 3 of the 4 copies of the state of a file, and the 1 thread for all song data |
| 5. Tables 2 and 4. Built | The next song on a deck changes no light and no recording | The master as a deck number and as a side |
| 6. All events in 1 queue. Built for the decks: the output thread has their states, and it takes their events and the commands in the order of their times. The list also has the requests of the window and the presses on a MIDI controller, and a test plays it again and compares the DMX values of each frame. The front keeps the value of PERFORM that it sent last, because it answers the next request before the output thread has the command. Only its own commands change this value **D1** | The same list gives the same DMX values in each case | The lock around the decks |
| 7. Table 5. Built | A song with no cues does not make the rig dark | The rule that a master song with no cues ends the light, in `lit` |
| 8. The tempo comes from the song that plays. Built | FX follow the pitch and the jump | The beat messages of VirtualDJ in `clock.rs`. The desk only measures them now **D3** |
| 9. The song that plays is 1 value for all places (`song_that_plays`). Built | "No cues" comes before the change. All names agree | `stores`, `leads`, `playhead` and `light_beside` as 4 answers to 1 question. PERFORM that waits for the first deck stays a stored value (`perform_waits`): PERFORM is off, waits or is on, and no other value says that the operator pressed it while the player played **D1** |
| 10. Table 6. Built: PERFORM on or off changes nothing, and a press while the desk reads the file goes into the take of its song, also when Record live is off by then. The show file has the parts that wait in `late_takes`, so another show and a quit lose none. It also stores the presses during reverse and with a hand on the jog wheel | A press is never lost, and a slow file delays only its own take | Nothing. The passes in `record_live.rs` stay, because a picture that the recorder does not get can only hide a jump that is shorter than the time between 2 pictures **D1** |

The tables are private parts of 1 module in `engine-core`. The module has 2 functions: `step`, and the calculation of the song that plays. The threads for VirtualDJ and for files only send events. Until step 6, the order of a press and a report in the same moment can differ. So before it, a test can repeat the states but not always each DMX value.

## Assumptions to look at first

The lead decided the first 4 on 31 December 2026. Look at them again after a real set.

- **D3** PERFORM off does not turn Record live off. With PERFORM off and no song in the player, the desk stores nothing in any case, and this removes 2 exceptions in the code.
- **D3** In a mix, Running has 2 lines of songs. Stop at the song that plays turns PERFORM off. Stop at another song ends only this song, and PERFORM stays on. The song gives light again when it is the song that plays, when its deck gets another song and then this one again, or when PERFORM goes off and on.
- **D3** A recording with only 1 short flash counts as cues. So the look of the song before ends, and the rig is dark after the flash.
- **D3** 1 s of silence is enough to use another connection.
- **D3** A song has its full level only from the moment that it stays on. While it is still the master song, its light goes down with the crossfader, also when the next song has no cues. When VirtualDJ calls the next song the master deck late, the light goes down and then comes back.
- **D3** The beat grid has 1 tempo for the full song. In a song with a tempo that changes, the beat of the desk can be wrong after the change. The beat messages of VirtualDJ followed such a song.
- Quick cuts and an external mixer stay open, as in `RECORDING.md`.
- **D3** A press during reverse gets the place where the song turned, and not the place of the deck. The take plays forward, so a press and its release in reverse have no length there.
