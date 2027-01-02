# Record live through a DJ set

The owner, 31 December 2026: "one song is always the "master" and recording goes into that. of course it won't be perfect, that's fine. that's why it should be possible to manually adapt it."

**D1** is decided by information. **D3** is an assumption, to look at again after the first real set. This design comes from reading the code. Rules 1 to 9, his presses on top of a recording, and what PERFORM does with Play, Stop all, Release all and another open song are in the engine and have tests. The table "What he sees" and the edits ran in the desk with the mouse. The DMX values are correct in a second set in another order, after an edit of a take, after Undo, after Release all, and after a stop by force during a recording of 3 songs. This ran with a simulated VirtualDJ and a simulated controller. **Corrected** marks a line that changed when the code was written.

## The job

| When | He presses | What happens |
|---|---|---|
| Before the set | **Record live**, 1 time | PERFORM goes on too. The pad blinks, because no deck plays |
| Song A plays, and he busks | Cue stacks, palettes, faders | The pad is bright. Each press goes into A |
| VirtualDJ makes B the master deck | Nothing | What he has on stays on. The next press goes into B |
| The set ends | **Record live**, 1 time | Each song has a new take. The pad is dark |
| At home | **Release all**, a song, **Play** | The song plays its take, and he edits it on the Timeline |
| The next set, in another order | **PERFORM**, 1 time | Each song plays its recording while it is the master song. He busks on top |

## The rules

1. **Master song.** It is the song on the deck that VirtualDJ calls the master deck. Only a deck that plays with its volume and its side of the crossfader above 0 can have it. **D1**, as in the fork. The check of the volume is new, because a song in the headphones must not become the master song.
2. **When no such deck plays,** the master song stays, and its light stays too.
3. **The recording goes into the master song only,** with no delay.
4. **With PERFORM on, only the master song plays its recording,** at the recorded level. **D1**, as in the fork. The crossfader and the volume set only the level of the cues and phases of each song.
5. **The songs get their new takes when Record live goes off.** Up to then each song plays the take that it had before. So the desk does not repeat his flash in a loop. **D3**
6. **The last time counts.** When a part of a song plays 2 times in 1 recording, the take has what he did the last time. This includes a loop and a jump back. What stays on while the song jumps back is 1 entry, which starts where he pressed it. It gets a new start only when it shows another cue then, and a level that he moved is a level of the same entry. 2 entries of a cue stack that touch are 1 in the list and on the Timeline **D3**
7. **What he has on goes into the next song too:** cue stacks, held buttons, Blackout, and the palettes, values and masters that he set since Record live went on. Each one starts at the place where B was when he pressed it. If B did not play then, it starts where B started. So B also has the drop look that he pressed before the change.
8. **The old song keeps its look.** His cue stacks get no Off in A at the change, so A has light when it plays longer next time. Held buttons and Blackout end in A at the change. While the people still hear A (its deck plays and its level is above 0), what he stops or releases also ends in A, at the place where A is then: a cue stack, a palette, a value, and a master that he puts back to full. After the people hear A no more, A keeps its look. What he starts goes only into the master song. The take does not keep a move of a master that ends at 0. The lead decided this on 31 December 2026 **D3**
9. **When a song comes back,** it gets Off for each cue stack that he turned off in between.
10. **When the song jumps while Record live is on,** the recording ends each cue stack, palette and value at the place where the song jumps away, and starts it again at the place where it lands. A level that he moved goes back there to the level of the take of before, or to the level that it had before he moved it. So the bars that he jumped over have nothing from him. A jump back works in the same way, and so do Pause, a jump and Play. Pause and Play at the same place end nothing. A cue stack that he starts less than 100 ms before the jump is only at the place where the song lands. **D3**

## His presses on top of a recording

From the top: Programmer, his cue stacks, the cues of the master song that he added or moved after the recording, the recording, the other cues and the phases of the master song, those of the other song. So in Cues of the song, the entry that he added last wins. A new recording over the place of a cue wins over this cue.

| He presses | Result |
|---|---|
| A bright pad | The cue stack stops, also when the recording started it. It stays off up to its next recorded On |
| The same pad, less than 1 beat after its recorded On | It stays on, and it is his now. He pressed it for the same drop |
| The same pad, less than 1 beat after its recorded Off | It stays off |
| A fader | His level counts up to the next recorded action on it |
| **Release all** | His cue stacks stop, and his values go. The recording has everything again |
| **Stop all** | The songs stop too, with their recording, their cues and their phases, and PERFORM goes off **D3** |

PERFORM and Record live stay on after Release all, and when he opens another song. After Stop all, only Record live stays on.

## Cases at the edge

| Case | What happens |
|---|---|
| The master song changes in the second set, and B has cues or a take | The recording of A ends at once. B starts with what is on at this place in its take **D3** |
| Another song is open beside the master song | It gives no light, also when nothing else gives light. Before the first master song, the open song keeps its light, as today. **Corrected, D3** |
| 2 decks on 1 side of the crossfader play | Only the song of the master deck gives light on this side. **Corrected, D3** |
| The new master song has cues in its phases, but no recording | The recorded light goes off, its cues play, and he busks on top. Look at this first on a stage **D3** |
| The new master song has no cues at all | The look of the song before stays on, also when its deck stops, until he or another song changes it. The rig does not go dark. The owner decided it on 31 December 2026 (`OWNER.md`). The table is in `DJ-STATES.md` |
| A song is the master for less than 4 beats, and he presses nothing | The desk does not store this part |
| The people hear no deck, because the DJ stopped it or closed its volume | The desk stores each press into the song that they heard last. While its deck still plays it, the press has the place of the deck, else the place that they heard last |
| A hand on the jog wheel, or reverse | The desk stores his presses at the place where the song stopped going forward. What he starts and stops there is not in the take **D3** |
| Pause in the player of the desk | His presses work, and the desk does not store them. What is on when he presses Play goes into the take |
| An MP3 file that is not in the Song list | The desk adds it when it becomes the master song while Record live is on **D3** |
| He presses while the desk still reads the file of the master song | The desk stores the press. The song gets its take when the desk knows it, also when the file left its deck or Record live is off by then |
| Another type of file | The desk stores nothing and says why. **D1**: 366 of the 374 songs with a play in his VirtualDJ database are MP3 files |
| Play, while PERFORM is on and no deck plays | PERFORM goes off, and the open song plays. Record live stays on, and stores his presses into this song |
| PERFORM, while the open song plays in the desk and no deck plays | The song plays on, and Play, Pause and a jump work. When a deck plays at a level above 0, the deck has the song **D3** |
| He turns PERFORM off | Record live stays on. With no song in the player of the desk, the desk stores nothing **D3** |
| Release all, while PERFORM is off | The light of the song ends too, but the new take has the recording again after it, as in a set **D3** |

## What he sees

| Place | What it shows |
|---|---|
| Pad and button Record live | Dark: off. Blinks: on, but the desk stores nothing now. Bright: the desk stores his presses |
| Pad of a cue stack | Bright when he or the master song has it on |
| Pad **Release all** (new) | Bright while he has a cue stack or a value on |
| Header of the Timeline | "Deck 1: Titan" beside the button Recording, "Waiting: no deck plays" or "Not recorded: the desk reads only MP3 files". A press opens this song. The desk never opens it by itself. While the desk does not know the song yet, the text has the title that VirtualDJ gives |
| The same place, with PERFORM only | "Take 1: Titan", "No recording: Titan" or "No cues: Titan". The title is last, because a narrow Timeline cuts the end of the text |
| Song list | "Take 1" at each song that plays a take, and the deck of each song that is on one. "No cues" at a song on a deck in which nothing plays, so he sees it before the mix. The sort order **Last recorded** puts the songs of the last set at the top |

## The edits

| He wants | He does |
|---|---|
| To move actions | He selects them and drags. The first one goes to a bar, or to a beat with Shift. The others keep their distance |
| To stop a cue stack earlier | He drags its right edge. If it has no Off, the drag adds one |
| To start a held press later | He drags its left edge. The release stays |
| To remove actions | Backspace |
| To correct a fader | He drags a point of its line. A double press adds a point, and Backspace removes it. Points that are close together share 1 handle, and the drag moves all of them |
| To record a part again | Record live, Play, the presses, Record live |
| The version before | He selects it in the list Take. The old take always stays |

1 drag is 1 step of Undo. 1 recording is 1 step for each song.

## What we do not build

- 2 recordings that play at the same time, and the full set as 1 timeline.
- A pad to select the master song by hand.
- A list of old sets, Compare, a separate take for the edits, and files that are not MP3.
- After the first real set, if he misses them: a drag of 10 ms, and another cue stack for selected actions.

## Still open

- When VirtualDJ changes the master deck in quick cuts and in a backspin, and which volume it sends with an external mixer. In a stored trace, the master deck changes with the crossfader between 50 % and 75 %.
- He starts a cue stack of a Solo group, and the recorded one of this group stops. After he stops his own, both are off, as without a recording. Release all brings the recorded one back. **D3**
