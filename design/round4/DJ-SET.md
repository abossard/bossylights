# The errors of the DJ set with VirtualDJ

This page has all known errors of the DJ set. It has no proposals. The owner wants a true document first, and then a design with states and events (`OWNER.md`, "How we work").

**Where each statement comes from**
- (report): the tester wrote it in `harness/out/desk-review-7/report.html`.
- (report 2): the tester wrote it in `harness/out/desk-review-8/report.html` or `features.csv`.
- (picture): a screenshot shows it. The name of the file is beside it. A name that starts with a time, for example `111917-set2-96283.jpg`, is in `harness/out/desk-review-8`. The others are in `harness/out/desk-review-7`.
- (errors): the engineer wrote it in `harness/out/engine/waiting/faults.md`, with the logs and scripts in that folder.
- (log), (test), (code): a log, a test or the code shows it. Line numbers are of commit b872d997, or of the commit that is named.
- (owner): the owner said it. (card): it is on the card with this number.

The harness folder is not in git. "Cause not known" means that no log, no test and no code proves a cause.

## The tests

**Test 1: the DJ set of the tester, 31 December 2026, 08:45 to 10:08.** The app was the build of commit 0f1717ce (card t197).

- Rig: 1 LED matrix of 32 x 16 pixels through DDP to a simulator, 4 moving heads and 4 washes. The heads and washes had no output (report).
- Controller: a virtual APC mini. The Mac also ran VirtualDJ with 2 decks (report).
- **First set**, 09:28:33 to 09:44:13: Dawn, I Never Knew, Your Mind, Malfunktion, with 3 transitions. PERFORM and Record live were on (report).
- **Second set**, 09:52:03 to 09:58:12, after a restart of both apps: Your Mind, Malfunktion, I Never Knew, Dawn. PERFORM was on, and Record live was off (report).
- **Song with no cues**, 09:58:15 to 09:59:16: The Pull, 2 times (report).
- **Short recording**, about 10:00 to 10:03: the order of the first set, with short mixes. PERFORM and Record live were on (report).

**What worked**

- In the second set each song played its recording, also in a mix and after a jump to a hotcue (report, `s2-line.jpg`, `s2-dawn-amber.jpg`).
- In the short recording all 4 songs got a new take, and the presses went into the correct song (report, `four-retakes.jpg`).
- The tester moved, shortened, removed and added cues in the take of Dawn. The second set played the changes (report, `s2-dawn-amber.jpg`, `s2-chase-end.jpg`).
- The corrected phases of 2 songs changed the light at the new place (report, `s2-boundary-cyan.jpg`, `outro-deck-after.jpg`).

"Worked" means that the picture of the rig in the desk was correct. The tester did not read the pixel values in the simulator (report).

**Later tests of the engineer, 31 December.** They used a simulated VirtualDJ and an engine with no app. They found the causes of 3 errors (errors).

**The owner, 31 December, 10:12.** The owner played a song in the screen Song (card t202).

**Test 2: the DJ set of the tester again, 31 December 2026, 10:33 to 11:23.** The app was built at 10:29, after commit 81dac2ea (time of the file). So it has the corrections 04cc1430, b84008ac and ff240a49. It does not have a1ab5b25.

- Rig: 1 LED matrix of 32 x 16 pixels through DDP to the simulator, 1 moving head, 2 washes and 2 VR8. Only the matrix had an output (report 2).
- **First set**, 11:11:24 to 11:15:00: parts of Dawn, Your Mind, I Never Knew and Malfunktion, with 3 transitions. PERFORM and Record live were on (report 2).
- **Second set**, 11:18:42 to 11:22:37: Your Mind, Malfunktion, Dawn, I Never Knew, and then The Pull 2 times. PERFORM was on, and Record live was off (report 2).

**What worked in test 2**

- All 4 songs got a take in 1 recording, with VirtualDJ on 2 decks: 5, 24, 13 and 21 actions (show file "Review8 Set One").
- In the second set all 4 songs played their take, also on the other deck and after an edit (report 2, `112010-set2-96283.jpg`).
- The recorded Grand Master went to 60 % and back to 100 % at its place (report 2, `112133-set2-96283.jpg`).
- In the simulator, 60 of 60 pictures of the first set had light, and 55 of 55 of the 4 songs in the second set (report 2). So this test looked at the pixels, but only each 3 to 4 seconds.

## What test 2 says about the errors of test 1

| Error of test 1 | Test 2 |
|---|---|
| The desk stops recording after the first transition | It did not come again. The desk recorded in all 3 transitions |
| A second connection stops the first one | Nobody saw it. The code did not change |
| 1 song file stops the data of all songs | Nobody saw it. All 10 songs had phases. The code did not change |
| A song with no cues, and the rig is dark | **It came again**, 2 times |
| Running shows the name of the wrong song | **It came again**, in both sets. The tester did not report it, but the pictures show it |
| The sound of a song is not smooth | Not tested. The cause is known now (card t202) |
| The buttons PERFORM and Record live look the same | Not tested: no page had these buttons |
| A look from the middle of the song after its end | Not tested: no song played to its end |
| VirtualDJ does not connect with `os2l` Auto | **It connected.** Its settings file, stored at 10:05, has `auto` and no address |

**Did 04cc1430 work with the real VirtualDJ?** The set worked, but the case that it corrects did not come. At the start, deck 1 had "111 (Extended Mix)", and its file is in OneDrive (VirtualDJ `database.xml`). From 10:29 to 11:23 the log of macOS has no question to the operator about OneDrive (log). So no read of a song file waited for an answer.

## The errors of states, the worst first

### The desk stops recording, and the light of the song goes out, after the first transition

- **Did:** The operator turned on PERFORM and Record live, and mixed 4 songs on 2 decks (report).
- **Saw:** After the crossfader passed the centre, the Timeline said "Waiting: the desk reads the song file". It said so in all 3 transitions (`mix1-70-desk.jpg`, `mix2-owner.jpg`, `mix3-final-desk.jpg`). When Dawn stopped, the rig was dark and Running was empty (`mix1-select-b.jpg`). PERFORM and Record live off and on again did not help (`mix1-rearmed.jpg`). Only Dawn got a take (report).
- **Expected:** The desk records into the song that the audience hears, and this song plays its cues (report).
- **During a show:** Critical (report). The operator loses the recording of all songs after the first one, and must set the light by hand. The controller still worked (report).
- **Time:** 09:32, 09:36 and 09:40.
- **State directly before the first transition** (`load2.jpg`, `mix1-50.jpg`):
  - VirtualDJ: connected, `os2l` Yes, address 127.0.0.1:9996. Decks: Dawn on deck 1 and I Never Knew on deck 2 play.
  - Song file: the desk still waits for "1,2 Step", which was on deck 2 at 09:28:08. The screen does not say this.
  - PERFORM on, Record live on and recording into Dawn. Player of the desk: stopped. Open song: Dawn. Running: Dawn and Chase Pixel panel.
- **Cause, proved by a log and a test:** 1 thread read the song files of all decks, one after the other. "1,2 Step" is in OneDrive. At 09:28:08.040 macOS asked the operator if Bossylights can read OneDrive (`macos-asks.txt`). The read waited for the answer, so the desk read no later song file. Code of 0f1717ce: `deck_songs.rs:121` (the thread), `deck_songs.rs:103` and `hashes.rs:81` (the read), `deck_songs.rs:81` (the state "reading" for each song that the thread did not reach).
- **Corrected:** yes, in 04cc1430. A test with a simulated VirtualDJ fails before it and passes after it (`test-before.log`, `after.log`). In test 2 the set worked with the real VirtualDJ, but macOS asked nothing, so this case is still not tested (log).

### A second connection of VirtualDJ stops the first one

- **Did:** No person did this. A test played 4 songs on 2 decks and pressed 1 cue stack in each song, with Record live on (errors).
- **Saw:** All 4 presses went into the take of Dawn, also after Dawn had stopped. In the next set no recording played (`before.log`). When a second connection opens and sends nothing, I/O shows no deck, but Record live still records into Dawn (`two-before.log`).
- **Expected:** Each press goes into the song of the master deck (errors).
- **During a show:** Nobody saw it with the real VirtualDJ. If it occurs, all later presses go into the wrong song (`before.log`).
- **Time:** about 09:50, in 1 of 6 runs. The engineer then repeated it with a second connection each time (errors, card t198).
- **State directly before:** VirtualDJ: connected. Decks: Dawn plays on deck 1. Song files: read. PERFORM on, Record live on and recording into Dawn. Player of the desk: stopped. Open song and Running: not in the log.
- **Cause, proved by a test:** the desk uses only the newest open connection, also when it sends nothing. Code: `connect` in `crates/beat-input/src/decks.rs:559`, `show` in `decks.rs:583`, `view` in `decks.rs:489`. The decks keep the state that the first connection sent last, so Dawn goes on.
- **Cause not known:** who opened the second connection in the run at 09:50 (errors).
- **Corrected:** yes, in 4faeb9fc, with table 1 of `DJ-STATES.md`. A script with 2 simulated connections and the real engine passes (test). Nobody tried it with the real VirtualDJ.
- **Picture:** none.

### 1 song file that does not come stops the data of all songs

- **Did:** No person did this. A test added 2 songs to the Song list. The disk did not give a file that the data of the second song needs (errors).
- **Saw:** After 10 s, neither song had a beat grid or phases. The window did not say that the desk waits. When all files come, both songs have their data after 0.4 s (`songdata.log`).
- **Expected:** The other song has its data, and the window names the file (errors).
- **During a show:** No operator reported it. A new song has no phases then, so it has no cue stacks of phases (from the code).
- **Time:** the log has no time of day.
- **State directly before:** the desk reads the data of the Song list. VirtualDJ, decks, PERFORM, Record live, player, open song and Running have no part in this test.
- **Cause, proved by a test:** 1 thread makes the data of all songs, and gives it to the desk only after the last song. Code: `crates/engine-server/src/song_facts.rs:492` (the thread), `song_facts.rs:629` and `hashes.rs:81` (the read).
- **Corrected:** yes, with table 3 of `DJ-STATES.md`. The other song has its data, and the window names the file (test).
- **Picture:** none.

### A song with no cues becomes the master song, and the rig is dark without a warning

- **Did:** With PERFORM on, the operator stopped the other deck and started The Pull, which had no cue stacks and no recording (report).
- **Saw:** The Timeline said "The Pull (Original Mix) has no recording". Running was empty, and the rig was dark. The same words were there for Dawn at 09:25, when the phases of Dawn had cue stacks and the rig was blue (`unscored-a.jpg`, `perform-dawn.jpg`). It happened 2 times.
- **Expected:** The desk says before the change that this song has no cues at all (report).
- **During a show:** High (report). The rig is dark until the operator starts a cue stack. Cyan by hand worked (`unscored-cyan.jpg`).
- **Time:** 09:58:29 and 09:58:52.
- **State at the first time** (`unscored-a.jpg`): VirtualDJ connected. Deck 1 plays The Pull, and deck 2 is stopped. Song file: read, because the Song list shows The Pull on deck 1. PERFORM on, Record live off. Player of the desk: stopped. Open song: Dawn, paused at 2:51.8. Running: empty.
- **Cause of the missing warning, from the code:**
  - The text of the Timeline looks only if the song has a take (`ui/src/fabric/song.ts:326`).
  - The engine reports "no cues" only for the open song or for a song that plays cue stacks (`crates/engine-server/src/lib.rs:3112`, `crates/engine-core/src/lib.rs:628`). The Pull was neither.
- **Test 2:** it came again at 11:21:54 and 11:22:21, from I Never Knew on deck 2 to The Pull on deck 1. The matrix was dark in 8 of the 72 pictures of the set (report 2, `112159-noshow-96325.jpg`). This time The Pull was the open song, so Running said "No cues for this song" before the change. The Timeline still said only "has no recording" (`112158-noshow-96283.jpg`).
- **The dark rig is an error now.** At the time of both tests, `RECORDING.md` said that the light goes off. On 31 December 2026 the owner decided that the look of the song before stays on (`OWNER.md`).
- **Corrected:** no.

### Running shows the name of the wrong song during a mix

- **Did:** With PERFORM on, the operator moved the crossfader past the centre to the new song. The old song stayed open in the Song list (report).
- **Saw:** The Timeline said "Malfunktion (Original Mix) plays Take 1". Running had 1 line with the name Your Mind and the cue stacks Tide and Cyan, which are in the take of Malfunktion (`s2-mal-cyan.jpg`). The next transition showed the same: the Timeline named I Never Knew, and Running named Malfunktion with cue stacks of I Never Knew (`s2-never-layers.jpg`). When the operator opened the new song, the names agreed (`s2-never-open.jpg`).
- **Expected:** Each line of Running has the name of the song that plays its cue stacks (report).
- **During a show:** High (report). The operator can edit or stop the wrong song. The tester did not press Stop on this line.
- **Time:** 09:53:03 and 09:54:10.
- **State at the first time:** VirtualDJ connected. Your Mind plays on deck 1, and Malfunktion on deck 2 is the master song. Song files: read. PERFORM on, Record live off. Player of the desk: stopped. Open song: Your Mind. Running: 1 line.
- **Cause, from the code:** Running takes the name and the cue stacks from 2 different places.
  - The name is that of the open song while it still plays cue stacks at a level above 0, also when it is not the master song (`crates/engine-core/src/lib.rs:628`, `ui/src/fabric/today-show.ts:206`).
  - The list has the cue stacks of all songs that play (`today-show.ts:207`, `crates/engine-server/src/song_show.rs:179`).
  - Both pictures agree with this. No test shows it.
- **Test 2:** it came again, in both directions.
  - 11:19:17, with Malfunktion open: the Timeline said "Your Mind plays Take 1", and Running had 1 line with the name Malfunktion (`111917-set2-96283.jpg`).
  - 11:14:12, during the recording: the target was Malfunktion, and the line had the name I Never Knew with 4 cue stacks. Cyan is from the Intro of Malfunktion, and the others are from the Drop of I Never Knew (`111412-set1-96283.jpg`, report 2).
- **Corrected:** no.

### The sound of a song in the screen Song is not smooth

- **Did:** The owner played a song in the screen Song (owner).
- **Heard:** "It didn't play smooth at all." The owner means the audio output itself (owner).
- **Expected:** Not said. The song plays with no gaps (assumed).
- **During a show:** Not known. The sound of the player of the desk was not part of the DJ set.
- **Time:** about 10:12, build 0f1717ce (card t202).
- **State directly before:** the player of the desk played a song in the screen Song. The connection of VirtualDJ, the decks, the song file, PERFORM, Record live, the open song and Running are not known.
- **Known:** at 10:13 the load of the Mac was 41 on 10 cores. Builds, a measurement and a browser ran at the same time (card t202).
- **Cause, proved by a measurement** (`harness/out/ui/sound/sound.md`): the sound and the Playhead have 2 different clocks. The window changes the speed of the sound or jumps when they are apart. In WebKit each change stops the sound for 0.3 to 0.5 s, and this causes the next change. It is not proved that the owner heard exactly this.
- **Corrected:** no, card t204 works on it. **Picture:** none.

### The buttons PERFORM and Record live on a page look the same when they are on

- **Did:** The operator put PERFORM and Record live from the Library on a page, and pressed them 2 times (report).
- **Saw:** The Timeline showed that both were on. The buttons on the page did not change (`transport-on2.jpg`, `transport-off2.jpg`).
- **Expected:** The button shows that the function is on (report).
- **During a show:** High (report). An operator who only wants to check Record live can turn it off with this press.
- **Time:** 09:06:46 and 09:06:58.
- **State directly before:** VirtualDJ: not connected. No deck and no song file. PERFORM off, Record live off. Player of the desk: stopped. Open song: none, because the Song list was empty. Running: not on this screen. The cue stack Plasma Pixel panel was on.
- **Cause, from the code:** in 0f1717ce the page got no state of a function, so it had nothing to show. The change in `ui/src/widgets/Page.tsx` and `ui/src/fabric/today-show.ts` of ff240a49 adds it.
- **Corrected:** yes, in ff240a49. Card t194 waits for its check. The DJ set did not run with this commit.

### After the end of a song, the desk shows a look from the middle of the song

- **Did:** The operator let Dawn play to its end on deck 2 (report).
- **Saw:** 6 s earlier the Timeline was at 4:25.8 in the Outro, with a blue rig. Then it was at 2:51.8 in Drop 2, and Running said "Paused". The heads were blue and the matrix was dark (`s2-end.jpg`, `s2-ended.jpg`). 2:51.8 is the time of the last hotcue (report). The input record has no press between the 2 pictures (report).
- **Expected:** The tester did not say it, and did not call this an error, because it was not repeated.
- **During a show:** Not known. A part of the rig is dark until the next song or a press.
- **Time:** 09:58:15.
- **State directly before** (`s2-end.jpg`, 09:58:09): VirtualDJ connected. Dawn plays on deck 2 with 1.7 s left, and The Pull is stopped on deck 1 (`s2-end-dj.jpg`). Song file: read. PERFORM on, Record live off. Player of the desk: stopped. Open song: Dawn. Running: Dawn with Sparkle and Blue.
- **Cause not known.** No log has the reports of VirtualDJ at this moment. 2 facts are known:
  - At 09:58:30 deck 2 was at the same place in VirtualDJ (`unscored-a-dj.jpg`: 2:45.1 at a pitch of +4.1 %). So the desk and VirtualDJ agreed.
  - The light of the master song stays when its deck does not play (`crates/engine-core/src/lib.rs:529`, `RECORDING.md`, rule 2). The rule does not name the end of a song.
- **Corrected:** no.

### The tempo of the FX does not follow the deck

- **Did:** The operator selected VirtualDJ as the tempo source, turned on PERFORM and played Dawn at 120 BPM. Later the operator changed the pitch (report 2).
- **Saw:** I/O showed 120.0 BPM for both decks, and also "No beat". The dock showed "VirtualDJ 125" (`110332-beat1-96283.jpg`). It was the same after a pause and a jump (`110357-sync-96283.jpg`). Later the dock showed 120. After the change of the pitch the decks were at 126.80 BPM, and the dock still showed 120 (`111448-set1-96283.jpg`).
- **Expected:** The dock shows the tempo of the deck, or says that there is no beat (report 2).
- **During a show:** High, if an FX uses the wrong tempo (report 2). FX and cue stacks with the time unit Beats use the tempo that the dock shows (code). The place in the song was correct (report 2).
- **Time:** 11:03:32, 11:03:57 and 11:14:48.
- **State at the first time:** VirtualDJ connected. Dawn plays on deck 1, and Your Mind is stopped on deck 2. PERFORM on, Record live off. Open song: Dawn. Running: Digital rain, Intensity and Dawn (report 2).
- **Cause, from the code:** the tempo and the place in the song come on 2 different ways. The place comes from the reports of the deck. The tempo comes only from the beat messages of VirtualDJ (`crates/engine-core/src/clock.rs:1561` of 81dac2ea). With no beat message the old tempo stays, also when the deck reports another BPM.
- **Cause not known:** why no beat message came in the 2 s before the pictures.
- **Corrected:** no.

## Other errors: texts, instructions, speed

- **I/O does not say how VirtualDJ connects.** It said only "VirtualDJ is not connected", and Connect was off (report, `link-retry.jpg`, `direct-check.jpg`). High (report). The text was missing in the code. Corrected in b84008ac: I/O shows the 2 options of VirtualDJ. Card t193 waits for its check.
- **VirtualDJ does not connect with `os2l` Auto.** It failed at 09:03 with no address, and at 09:19 with the address 127.0.0.1:9996. It connected at 09:25 with Yes and this address (report). In test 2 it connected with Auto and no address (settings file of VirtualDJ, `105323-look-96283.jpg`). The desk also announces itself on the network (code, `crates/beat-input/src/link.rs:3`), so Auto should find it. Cause not known. Nobody tried Yes with no address.
- **After a restart, I/O showed no connection at first.** The deck appeared while a song played (report). The report has no time and no picture of it. Cause not known.
- **1 press on the controller also changes VirtualDJ.** A pad started a cue stack and also set Cue 6 on a deck (report, `deck-b-cue.jpg`). VirtualDJ has its own mapping for this controller (report, manual of VirtualDJ). It stopped when the tester set `disableBuiltInDefinitions` to Yes. The desk does not mention it (report).
- **A screen with no Timeline does not show if Record live stores.** The tester built such a screen for playing by hand, and had to change the screen to see it (report, `mix2-wait.jpg`). Since ff240a49 a Record live button on the page shows it (code).
- **There is no control for the width and height of an FX on a page.** The tester found them only in the FX editor (report).
- **A new Strobe button does not flash.** The tester had to change it from Hybrid to Flash (report).
- **This song in Phases takes cue stacks that are not on the open page.** The page Accents was open with 6 cue stacks. The Intro got Blue and Wave, which are on Page 1. It happened for 2 songs (report 2, `110658-never-fill-96283.jpg`).
- **The list of widgets opens slowly.** The tester used a tool that reads the screen, and could not say if the tool or the app was slow (report). No time was measured.

## What the tester tried that did not break

All points come from the report.

- White held on the controller covered the recorded chase. After the release, the chase went on at its correct place.
- The 3 own screens changed during a song. The light, the song and the cue stacks went on.
- The pitch went up to +4.1 %, a loop ran and ended, and 2 jumps to a hotcue worked. The desk followed the song.
- A song that the tester loaded on the stopped deck did not change the light.
- A manual cue stack worked during the full wait of the first error.
- No take, Take 1 and Take 2 of a song changed correctly, and no take was lost.
- 4 takes were still there after Save, close and open.
- The Grand Master went to 73 % with the fader and back to 100 %.
- The app did not crash. The output ran at 60 frames per second in the samples.

## What nobody has tested

**About the errors**
- The correction 04cc1430 with the real VirtualDJ while macOS asks the operator about a folder.
- A second connection from the real VirtualDJ, and a lost connection in the middle of a mix.
- Songs on both decks whose files do not come.
- Stop on the line of Running that has the wrong name.
- The end of a song a second time, and with the other deck playing.

**About the set**
- A recording of 4 full songs. The recordings that work have only parts of each song.
- Quick cuts, a backspin, and an external mixer (`RECORDING.md`, "Still open").
- Automix, more than 2 decks, and the same song on 2 decks.
- A jump back while Record live is on and the desk records. In test 2 a loop in Malfunktion repeated during the recording, and the take has 21 actions (report 2).
- Auto-DJ together with VirtualDJ. The build of the test did not have it.

**About the output**
- The DMX values during the real set. In test 2 the tester read the pixels of the simulator, but not each frame.
- The time from a beat of the music to the light, and light in each frame. The pictures are only samples.
- The sound of VirtualDJ, and the sound of the desk, under a high load.
