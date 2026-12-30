//! The show file: the patch, the groups, the palettes, the saved cue stacks, the Mixer's settings and the outputs as JSON text, and back. A calculation: the
//! engine process reads and writes the file (`engine-server`).
//!
//! ```text
//! patch + show + outputs --write--> text
//! text + an empty patch --read--> the patch with its fixtures and groups, the show, the outputs | Unopened
//! ```
//!
//! What the text looks like. One line per fixture and per group, so moving one fixture
//! changes one line. Each mode is kept whole, with what each channel declares, so a show
//! opens without the library and lowers like the show that was saved.
//!
//! ```text
//! {
//!   "version": 1,
//!   "patch": [
//!     {"fixture":1,"name":"PAR 1","mode":"Generic / Generic RGB / RGB","at":{"universe":1,"address":37},"first":1}
//!   ],
//!   "groups": [
//!     {"name":"front","members":[{"Fixture":{"fixture":1}}]}
//!   ],
//!   "group_masters": [
//!     {"group":"front","level":128}
//!   ],
//!   "colour_palettes": [
//!     {"name":"Orange","colour":{"red":65535,"green":39321,"blue":0}}
//!   ],
//!   "position_palettes": [
//!     {"name":"Drums","heads":[{"light":1,"pan":60681,"tilt":51738}]}
//!   ],
//!   "looks": [
//!     {"look":1,"name":"Cue stack 1","cue":{"entries":[{"light":1,"count":1,"values":{"colour":{"red":100,"green":0,"blue":0}}}],"fade_in":1.5}}
//!   ],
//!   "execute": [
//!     {"look":1,"page":2,"cell":[3,2],"columns":2,"rows":1,"press":"Hybrid","held":"AtOnce","playback":"Button","start":"Now"}
//!   ],
//!   "controls": [
//!     {"page":1,"cell":[1,1],"control":{"GroupMaster":{"group":"front"}}}
//!   ],
//!   "priorities": [
//!     {"look":1,"priority":"High"}
//!   ],
//!   "fade_outs": [
//!     {"look":1,"seconds":2.5}
//!   ],
//!   "solo_groups": [
//!     {"look":1,"group":"Front"}
//!   ],
//!   "chase_orders": [
//!     {"look":1,"order":"PingPong"}
//!   ],
//!   "timings": [
//!     {"look":1,"timing":"Cue"}
//!   ],
//!   "speeds": [
//!     {"look":1,"speed":"Double"}
//!   ],
//!   "time_units": [
//!     {"look":1,"unit":"Beats"}
//!   ],
//!   "colours": [
//!     {"look":1,"colour":{"red":0,"green":0,"blue":65535}}
//!   ],
//!   "pages": [[8,8],[12,8,"Strobes"]],
//!   "default_fade_out": 2,
//!   "tempo": 128,
//!   "tempo_source": "Audio",
//!   "beat_offset": 40,
//!   "start_on_audio": true,
//!   "bpm_range": "From100To200",
//!   "audio_input": "BlackHole 2ch",
//!   "vdj_report_period": 20,
//!   "layouts": [
//!     {"name":"Gig stage","columns":12,"rows":8,"regions":[{"view":"Execute","at":[1,1,9,8]},{"view":"Running","at":[10,1,3,8]}]}
//!   ],
//!   "room": {"size":{"sides":[-2500,2500,-6000,6000],"height":2600},"haze":20,"things":[{"thing":1,"kind":"Booth","at":[1400,-2300],"turn":0,"size":[1800,1100,700]}]},
//!   "places": [
//!     {"fixture":1,"at":[-850,2580,-3500],"turn":[0,300,1800]}
//!   ],
//!   "strips": [
//!     {"fixture":6,"segments":80,"rows":1,"length":5000,"width":10,"row_spacing":0,"start":"Left","zigzag":false}
//!   ],
//!   "mappings": [
//!     {"profile":"APC mini mk2","control":"Pad 5, 5","shift":false,"action":{"Stack":{"look":1}},"press":"Flash","colour":null,"ready":null,"running":"Blink"}
//!   ],
//!   "songs": [
//!     {"path":"/music/Purple Hat.mp3","hash":"23f12d8c0764...","title":"Purple Hat","length":330000,"grids":{"virtualdj":null,"analysis":{"bar_1_ms":0,"period_ms":468.75},"tag":null}}
//!   ],
//!   "rules": {"other_end":"Reveal"},
//!   "modes": {
//!     "Generic / Generic RGB / RGB": {
//!       "maker": "Generic",
//!       "model": "Generic RGB",
//!       "mode": { "name": "RGB", "channels": [ ... ] }
//!     }
//!   },
//!   "outputs": [
//!     {"id":1,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"44","universes":[1]}
//!   ]
//! }
//! ```
//!
//! | Key | Holds |
//! |---|---|
//! | `version` | the show file format number. The desk opens version 1 and older files without this key (A 188) |
//! | `patch` | each fixture by number: its name, its mode (a key of `modes`), where, its first light, and its options when they are not the default |
//! | `groups` | in the order they were made, each member a light or a fixture, and the grid when it is not a list: its columns, its rows and the cell of each member |
//! | `group_masters` | the group masters of Masters in the order they were added, each with its group and its level from 0 to 255 (A 37). Only when there is one |
//! | `colour_palettes` | in the order they were made, each with its one general colour (M8), and in `parts` the value of each control that is a part of the colour (ALL-FADERS). Only when there is one |
//! | `position_palettes` | in the order they were made, each with the position of each light that it holds, by light number (M8). Only when there is one |
//! | `looks` | each saved cue stack by number: its name and a cue. A cue stack has one row for each cue, one after the other, Cue 1 first, each with the number and the name of the cue stack. A cue holds an entry for each run of lights with the same values, in real units, and the slot of each gobo wheel in `gobos`. It holds a group entry in `groups` for each group that it refers to, with the name of the group in `group` and its values: no `groups` when there is none (M6). It also holds its Fade in in seconds in `fade_in`: 0 when there is none, its Hold in seconds in `hold`: 1 when there is none (A 49), and its note in `note`: empty when there is none (A 57). A cue that refers to a cue stack holds no entries, and the number of that cue stack in `refers_to` (A 60). The file holds at most `CUES` rows |
//! | `execute` | the button of each cue stack, by cue stack: its page of Execute, the cell of its top left corner, its size in columns and rows, what a press does, how a held press plays (A 42), whether it is a button or a fader (A 44), and when a press starts its cue stack: Now, Beat or Bar (A 134). Only when Execute has a button |
//! | `controls` | each control in a cell of Execute that is not a cue stack, in the order of putting: its page, its cell and its kind: the group of a group master (A 138), the Tap of the tempo, written `"TapTempo"` (A 140), the group of an XY pad (A 143), the group of colour palettes, written `{"ColourPalettes":{"group":"Back"}}` (A 145), or the cue stack of a speed, written `{"Speed":{"look":1}}` (CELL-SPEED). Each group master, the Tap of the tempo, each XY pad, the colour palettes of each group and the speed of each cue stack have one at most, and the file holds at most 16 XY pads and 16 cells of colour palettes. Only when Execute has one |
//! | `priorities` | the priority level of each cue stack that is not Normal, by cue stack (M14, M16). Only when there is one |
//! | `fade_outs` | the Fade out of each cue stack that is not 0, in seconds, by cue stack (M21, A 40). Only when there is one |
//! | `solo_groups` | the solo group of each cue stack in a solo group, by cue stack (A 48). Only when there is one |
//! | `chase_orders` | the order of each cue stack that is not Loop, by cue stack (A 52). Only when there is one |
//! | `timings` | the timing of each cue stack that is not Chase timing, by cue stack (M3, A 54). Only when there is one |
//! | `speeds` | the Speed of each cue stack that is not Normal, by cue stack (STACK-SPEED, A 132). Only when there is one |
//! | `time_units` | the Time unit of each cue stack that is not Seconds, by cue stack (CHASE-BEATS). Only when there is one |
//! | `colours` | the colour of each cue stack for which the operator chose one, by cue stack (STACK-COLOUR, A 242). Only when there is one: a cue stack with no row has the colour of its Cue 1 |
//! | `pages` | the pages of Execute. Their number, for example `2`, when each page has 8 by 8 cells and no name. When a page has another size or a name: each page, Page 1 first, as `[columns, rows]` or `[columns, rows, name]`, for example `[[8,8],[12,8,"Strobes"]]`, with 4 to 12 columns and 4 to 12 rows (A 149, PAGE-NAMES). Only when Execute has more than Page 1, a page that is not 8 by 8 or a page with a name |
//! | `default_fade_out` | the Default Fade out in seconds: the Fade out of each new cue stack (M21, A 41). Only when it is not 0 |
//! | `tempo` | the tempo in beats a minute, from 30 to 300, that the operator set: the clock follows it after Open (Q30, Q33). Only when it is not 124 |
//! | `tempo_source` | the source of the tempo that the operator selected: `"Audio"` or `"VirtualDJ"`. The clock follows it after Open (M29). Only when it is not `"Number"` |
//! | `beat_offset` | the Beat offset of the source Audio in ms, from -200 to 200: a positive value moves the beats of the Tempo source Audio later. The clock follows it after Open. Only when it is not 0 |
//! | `start_on_audio` | the switch Start on audio beats: `true` when a button with Start Beat or Bar waits for the next beat or bar of Audio while the source is Audio. The clock follows it after Open. Only when it is `true` |
//! | `bpm_range` | the BPM range of the source Audio: `"From100To200"` for 100 to 200, which doubles a tempo of Audio below 100 BPM. The clock follows it after Open. Only when it is not `"From72To144"`, 72 to 144 |
//! | `audio_input` | the name of the audio input that the operator selected, of at most 128 bytes. The desk hears it after Open, when it finds a device with that name. Only when the operator selected one |
//! | `vdj_report_period` | the time between two reports of a deck that the desk asks VirtualDJ for, in ms from 1 to 1000. Only when it is not 10 |
//! | `layouts` | the layouts that the operator stored, in the order of storing, and the layouts of the desk that the operator stored in place (A 86), each with its name, its columns, its rows and its regions: a region holds a view and its place `[column, row, columns, rows]` (A 72, A 78). A layout with a list of `views` and no regions opens: it has 12 columns and 8 rows, and each view gets a region (A 78). A name of a built-in layout holds the regions that the operator stored for that layout (A 86). Only when there is one |
//! | `room` | the room of the Visualizer (VISUALIZER-ROOM): its left, right, back and front side and its height in mm, the haze of the picture in percent, and each wall and booth by number, with its middle, its angle in tenths of a degree and its width, height and depth. Only when the operator changed it. It has no `size` while the size follows the patch |
//! | `places` | the place of each fixture that the operator moved in the room, by fixture: its mounting point as X, Y and Z in mm, and its angles around X, Y and Z in tenths of a degree. A fixture with no row has its start place |
//! | `strips` | the real form of each LED strip and panel that has one, by fixture: the segments of a row, the rows, the length and the width of a row and the distance between rows in mm, where the first segment is, and if each second row goes back. All rows together have at most as many segments as a patch has lights |
//! | `mappings` | what the operator gave the controls of the MIDI controllers with Learn (Q37), each with the names of its MIDI profile and its control, with Shift or without, and its settings: `null` when the MIDI profile, or the function for `colour`, decides. Only when there is one |
//! | `phases` | what the show file has for the phases of each song (SONG-SHOW), one entry for each phase label at most: the label in `label` (`"Intro"`, `"Buildup"`, `"Drop"`, `"Breakdown"` or `"Outro"`), the cue stacks that run through the phase in `cue_stacks`, and the cue stacks of the hit in `hit`, each by its number, a later one above an earlier one. A cue stack that is no cue stack makes the file not open. No `hit` is no hit. Only when a label has a cue stack or a hit. [`LIMIT`] reserves no room for them |
//! | `takes` | what the operator did while a song ran (RECORD-LIVE), one entry for each take: its number in `take`, its name, its `things` and its `actions`. A thing is `{"Stack": {"look": ..., "name": ...}}` for a cue stack, with no `look` when it is not in the show, `{"GroupMaster": ...}` with the name of the group, `"Grand Master"`, `"Blackout"`, `{"Palette": {"kind": ..., "name": ..., "target": ...}}` for a palette of the kind `"Colour"` or `"Position"` on the lights of `target`, `{"Programmer": {"target": ..., "property": ...}}` for the values of the programmer, or `"All"` for Release all. `target` is `{"Group": {"group": ...}}`, `{"Fixture": {"fixture": ...}}`, `{"Light": {"light": ...}}` or `{"Members": {"members": [...]}}` with a list of the last two. With no `target` it is each light, and with no `property` each property. An action has its song time in ms in `at`, the place of its thing in `thing`, counted from 0, and what the operator did in `did`: `{"On": {"age": ..., "cues": ..., "level": ..., "full": ...}}`, `{"Off": {"at_once": ...}}`, `{"Held": {"length": ..., "full": ..., "at_once": ...}}`, `{"Line": [[..., ...]]}`, `{"Go": {"row": ...}}`, `{"Back": {"row": ...}}`, `{"Apply": {"fade": ...}}`, `{"Values": [[..., ...]]}`, `"Release"` or `"Release all"`. `Values` has the values that the programmer held, each up to the next one: its time in ms after `at`, 0 for the first one, and the value as a command has it, for example `{"Intensity": 32768}`. `fade` is the Fade of the palette in ms. A `Line` is the level of a fader: each point has its time in ms after `at`, 0 for the first one, and its level from 0 to 255. `age` is the time in ms that the cue stack played before, `cues` the cue of each row of Go and Back and `level` the level of its fader at that time, `row` the row of Go and Back, counted from 0 as the cues, `full` the time in ms after the action at which its Fade in ends, and `length` the time in ms that the operator held it. `age`, `cues`, `level`, `row`, `full`, `fade` and `at_once` only when there is one. Only when there is a take. [`LIMIT`] reserves no room for them |
//! | `song_shows` | what the show has for each song (SONG-PLAY-RUN, A 168, SONG-SHOW): the audio hash of the song in `song`, as in `songs`, and its cues in `cues`, in the order of their numbers, each with its song time in ms in `time` and the cue in `cue`, as a row of `looks` holds it. A cue has its own values, or `refers_to` with the number of a cue stack, and it plays for `length` ms. `phase` is the phase that the cue belongs to, `{"label": ..., "number": ..., "offset": ...}`: the cue plays `offset` ms after its start, also when the phase moves, and at `time` when `pinned` is `true` or the phase is not there. A cue with its own values and no `length` holds until the next such cue. `length`, `phase` and `pinned` only when there is one. `stacks` has what This song has for the phases, one entry for each `of` at most: `of` is `"Whole"` for the full song, `{"Each": {"label": ...}}` for each phase with the label or `{"One": {"label": ..., "number": ...}}` for one phase, counted from 1 among the phases with the label. `cue_stacks` and `hit` are as in `phases`, but an empty `hit` is no hit, and no `hit` or `null` leaves the hit of a wider `of` or of `phases`. With `instead` `true` the cue stacks of `phases` do not play there. `grid` is the beat grid that the operator selected for the song: `"Bossylights"`, `"Musicky"`, `"VirtualDj"`, `"Analysis"` or `"Tag"`. `corrections` has the corrections of the phases of the song that Save did not write (PHASE-SAVE), each with `start` and `end` in ms from the start of the song and its `label`: a later one wins. `changed` is `true` when the analysis in its time was another one than at its Save (PHASE-PROJECT), and it is only there then. An empty list says that the operator took all corrections away and did not save, and with no `corrections` the saved ones count. `saved_phases` says where each phase of the last Save is in these corrections, so that Discard gives it its cue stacks back: `{"Is": {"of": ..., "now": ...}}` with the phase of the last Save in `of` and the phase that it is now in `now`, or `{"Gone": ...}` with an entry as in `stacks` for a phase that is not there now. `takes` has the numbers of the takes of the song (RECORD-LIVE), and `plays` the one that plays. `stacks`, `grid`, `corrections`, `saved_phases`, `takes` and `plays` only when there is one. One entry for each song at most. A file with no `song_shows` key opens with no show. Only when there is one. [`LIMIT`] reserves no room for the shows, as for the songs |
//! | `songs` | the Song list in the order of adding (SONG-ADD-FOLDER): for each song its file path (a recording has no file and no `path`), its audio hash as 64 lowercase hex characters, its title, its length in ms (0 when the file has no `length`) and its beat grids in `grids`: an object with the keys `virtualdj`, `analysis` and `tag`, each `null` or missing, or a beat grid `{"bar_1_ms": ..., "period_ms": ...}`, the time of bar 1 in ms from the start of the song and the time between 2 beats in ms, more than 0 (SONG-GRID-SHAPE, A 187). A song with no beat grid has no `grids`. A song with the old key `beats`, a list of beat times, opens with no beat grid. A file with no `songs` key opens with no song. Only when there is one. [`LIMIT`] reserves no room for the songs: a Song list that would take the file over [`MOST_BYTES`] makes the save fail |
//! | `rules` | the Mixer's setting. A file that has the old key `brightness` opens: the desk ignores it, and the highest intensity wins |
//! | `modes` | each mode a fixture is patched in, with its maker and model, by key. A show that opens takes the data of the library where it fits ([`read_with_masters`]), and the next save writes that |
//! | `outputs` | each output as `SetOutput` sets it, with its rate: one entry for each output number |
//! | `screens` | each screen that a client stored, with its `id`, its `name` and its `data`, a text that the engine never reads: one entry for each id. Only when there is one. They do not count in [`MOST_BYTES`] |
//!
//! Reading checks what the commands check: a fixture is placed as patch places it, a
//! group is set as set group sets it, a colour palette as set colour palette sets it, and
//! each light of a position palette is patched. A cue refers to a palette by its number. A file that fails a check is not read at all.
//!
//! A file is at most [`MOST_BYTES`] long without its screens: one over it is not read, and neither is one
//! whose patch and cue stacks would be written back over it. A patch kept in a file ([`LIMIT`])
//! reserves [`CUES_ROOM`] for rows of the cues, settings, buttons, controls of Execute, priority levels, Fade outs, solo groups, orders, timings, Speeds, Time units, colours, the Default Fade out, the tempo, its source, the Beat offset, the switch Start on audio beats, the BPM range, layouts and mappings and [`OUTPUTS_ROOM`] for the outputs. Longer sequence and cue rows share the
//! remaining space with the patch. Edits on either side keep the next save in bounds.

#![no_std]
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

use alloc::collections::{BTreeMap, BTreeSet};
use alloc::format;
use alloc::string::{String, ToString};
use alloc::sync::Arc;
use alloc::vec::Vec;
use core::num::NonZeroU16;
use cue_stacks::{
    Action, Correction, DraftPhase, PhaseStacks, Screens, Show, SongCue, SongShow, SongStacks,
    Take, Thing, Unrestored,
};
use engine_core::room::{self, Place, Room, RoomSize, Strip};
use engine_core::{
    BeatGrids, BeatOffset, Bpm, BpmRange, Button, CUES, CellControl, ChannelNumbers, ChaseOrder,
    Command, Control, Controls, Cue, CuePhase, ExecuteControl, ExecutePage, FixtureOptions,
    GROUP_MASTERS, Grid, GridCell, Home, MAX_LIGHTS, MAX_OUTPUTS, Mapping, Member, Members,
    MixRules, OtherEnd, OutputKind, OutputNumber, PatchCommand, PhaseLabel, Position,
    PriorityLevel, Rate, Real, Refusal, ReportPeriod, Rgb, SavedCue, SavedTiming, SelectedGrid,
    SongScope, Speed, StackChaseOrder, StackColour, StackFadeOut, StackPriority, StackSoloGroup,
    StackSpeed, StackTimeUnit, StackTiming, StoredLayout, TempoSource, Text, TimeUnit, UniverseSet,
    Unopened, Wiring,
};
use fixture_library::{Fixture, Mode};
use rig::room::Venue;
use rig::{Limit, Patch, Placed, Unplaced};
use serde::de::{IgnoredAny, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};

const VERSION: u32 = 1;

/// The longest file, in bytes: 64 MiB. Far over any show, so no show meets it, and a file
/// of gigabytes is not read whole at start.
///
/// No count of the patch has a limit of its own: a mode's size comes from its definition,
/// and fixtures, modes and groups share the bytes. What holds it is [`LIMIT`]: each
/// command that changes the patch measures its file, and is refused at one byte over.
///
/// | Part of the file | Measured | Fits beside the rest |
/// |---|---|---|
/// | a fixture's line, a name of 128 bytes | 244 bytes | 16 384 lines, one per light: 4 MB |
/// | a mode, pretty | 0.2 to 17 KB (the test definitions) | 3 500 modes of 17 KB beside the lines |
/// | a group of 512 lights | 14 KB | 4 000 groups beside the lines |
pub const MOST_BYTES: usize = 64 * 1024 * 1024;

/// The longest file that is read: the screens are beside [`MOST_BYTES`], so that they never make a save
/// fail and take no room from the patch. Each of their bytes is 6 bytes at most, as `\u0001`, and the 64
/// bytes that each screen counts more are longer than the rest of its line.
pub const MOST_READ: usize = MOST_BYTES + 6 * Screens::MOST_AFTER_UNDO;

/// The show file to keep a patch in ([`rig::Patch::kept_in`]): a change of the patch
/// whose file would be over [`MOST_BYTES`] is refused. A change sums the lengths of the
/// parts of its file and encodes none of a mode: each definition is encoded once, when its
/// fixture is patched ([`encode`]), and kept with the fixture. The save after the change
/// joins the same parts into the text.
pub const LIMIT: Limit = Limit {
    most: MOST_BYTES - CUES_ROOM - OUTPUTS_ROOM,
    fits,
    encode,
};

/// The longest line of the note of a cue, fully escaped (A 57).
const NOTE_MOST: usize = r#","note":""#.len() + 6 * Text::MOST;

/// The allowance per row, including its escaped name and the note of its cue.
const ROW_MOST: usize = 2048 + NOTE_MOST;

/// The longest text of the values of all controls of an entry: a step in each.
const CONTROLS_OF_AN_ENTRY: usize =
    r#","controls":{}"#.len() + r#","32":{"Step":255}"#.len() * Control::COUNT;

/// A full entry of a cue even with the longest valid values.
const ENTRY_MOST: usize = 264 + CONTROLS_OF_AN_ENTRY;

/// The 64 full entries of a cue.
const ENTRIES_MOST: usize = ENTRY_MOST * Cue::MOST;

/// The full group entries of a cue (M6): each takes under the bytes of a full entry and the
/// fully escaped name of its group.
const GROUP_ENTRIES_MOST: usize = (ENTRY_MOST + 6 * Text::MOST) * Cue::GROUPS;

/// The full channel values of a cue (PROGRAMMER-CHANNELS), with their key.
const CHANNELS_MOST: usize = r#","channels":[]"#.len()
    + r#"{"fixture":65535,"channel":65535,"count":65535,"value":255},"#.len() * Cue::MOST;

/// Room for a cue stack's escaped name and its longest definition: a cue.
pub const CUE_MOST: usize = ROW_MOST + ENTRIES_MOST + GROUP_ENTRIES_MOST + CHANNELS_MOST;

/// How much longer the line of the Mixer's settings may be than the defaults' line,
/// which a patch is measured with.
pub const RULES_MOST: usize = 128;

/// The longest line of a button of Execute.
const BUTTON_MOST: usize =
    r#"{"look":65535,"page":65535,"cell":[12,12],"columns":12,"rows":12,"press":"Hybrid","held":"FadeTimes","playback":"Button","start":"Beat"}"#.len();

/// The longest line of the pages of Execute: the size of each of the most pages, as the file
/// writes it when a page is not 8 by 8 (A 149).
const PAGES_MOST: usize = "\n  \"pages\": [],".len() + Button::PAGES as usize * "[12,12],".len();

/// The space guaranteed for the buttons: one button for each cue stack, the separators, and
/// the number of pages.
pub const EXECUTE_ROOM: usize =
    Parts::optional_len("execute", CUES, CUES * BUTTON_MOST) + PAGES_MOST;

/// The longest line of a control of Execute, with the fully escaped name of its group.
const CONTROL_MOST: usize =
    r#"{"page":65535,"cell":[12,12],"control":{"GroupMaster":{"group":""}}}"#.len()
        + 6 * Text::MOST;

/// How many controls of Execute the file holds at most, beside the speeds of the cue stacks: one
/// for each group master, one Tap of the tempo, the XY pads and the cells of colour palettes, as
/// each has one cell at most (A 138, A 140, A 143, A 145).
const CONTROLS_MOST: usize =
    GROUP_MASTERS + 1 + CellControl::XY_PADS + CellControl::COLOUR_PALETTES;

/// The longest line of the speed of a cue stack in a cell of Execute (CELL-SPEED).
const SPEED_CELL_MOST: usize =
    r#"{"page":65535,"cell":[12,12],"control":{"Speed":{"look":65535}}}"#.len();

/// The space guaranteed for the controls of Execute: one for each control that the desk
/// keeps, one speed for each cue stack, and the separators.
pub const CONTROLS_ROOM: usize = Parts::optional_len(
    "controls",
    CONTROLS_MOST + CUES,
    CONTROLS_MOST * CONTROL_MOST + CUES * SPEED_CELL_MOST,
);

/// The longest line of a priority level: the file has no line for Normal.
const PRIORITY_MOST: usize = r#"{"look":65535,"priority":"High"}"#.len();

/// The space guaranteed for the priority levels: one for each cue stack, and the separators.
pub const PRIORITIES_ROOM: usize = Parts::optional_len("priorities", CUES, CUES * PRIORITY_MOST);

/// The longest line of a Fade out: the file has no line for 0 s.
const FADE_OUT_MOST: usize = r#"{"look":65535,"seconds":429496.7295}"#.len();

/// The space guaranteed for the Fade outs: one for each cue stack, and the separators.
pub const FADE_OUTS_ROOM: usize = Parts::optional_len("fade_outs", CUES, CUES * FADE_OUT_MOST);

/// The longest line of a solo group, with its fully escaped name: the file has no line for
/// a cue stack in no solo group.
const SOLO_GROUP_MOST: usize = r#"{"look":65535,"group":""}"#.len() + 6 * Text::MOST;

/// The space guaranteed for the solo groups: one for each cue stack, and the separators.
pub const SOLO_GROUPS_ROOM: usize =
    Parts::optional_len("solo_groups", CUES, CUES * SOLO_GROUP_MOST);

/// The longest line of an order: the file has no line for Loop.
const CHASE_ORDER_MOST: usize = r#"{"look":65535,"order":"PingPong"}"#.len();

/// The space guaranteed for the orders: one for each cue stack, and the separators.
pub const CHASE_ORDERS_ROOM: usize =
    Parts::optional_len("chase_orders", CUES, CUES * CHASE_ORDER_MOST);

/// The longest line of a timing: the file has no line for Chase timing.
const TIMING_MOST: usize = r#"{"look":65535,"timing":"Cue"}"#.len();

/// The space guaranteed for the timings: one for each cue stack, and the separators.
pub const TIMINGS_ROOM: usize = Parts::optional_len("timings", CUES, CUES * TIMING_MOST);

/// The longest line of a Speed: the file has no line for Normal.
const SPEED_MOST: usize = r#"{"look":65535,"speed":"Double"}"#.len();

/// The space guaranteed for the Speeds: one for each cue stack, and the separators.
pub const SPEEDS_ROOM: usize = Parts::optional_len("speeds", CUES, CUES * SPEED_MOST);

/// The longest line of a Time unit: the file has no line for Seconds.
const TIME_UNIT_MOST: usize = r#"{"look":65535,"unit":"Beats"}"#.len();

/// The space guaranteed for the Time units: one for each cue stack, and the separators.
pub const TIME_UNITS_ROOM: usize = Parts::optional_len("time_units", CUES, CUES * TIME_UNIT_MOST);

/// The longest line of a colour: the file has no line for the colour of Cue 1.
const COLOUR_MOST: usize =
    r#"{"look":65535,"colour":{"red":65535,"green":65535,"blue":65535}}"#.len();

/// The space guaranteed for the colours: one for each cue stack, and the separators.
pub const COLOURS_ROOM: usize = Parts::optional_len("colours", CUES, CUES * COLOUR_MOST);

/// The longest line of the Default Fade out: the file has no line for 0 s.
const DEFAULT_FADE_OUT_MOST: usize = "\n  \"default_fade_out\": 429496.7295,".len();

/// The longest line of the tempo: the file has no line for 124 beats a minute.
const TEMPO_MOST: usize = "\n  \"tempo\": 300,".len();

/// The longest line of the source of the tempo: the file has no line for Number.
const TEMPO_SOURCE_MOST: usize = "\n  \"tempo_source\": \"VirtualDJ\",".len();

/// The longest line of the Beat offset: the file has no line for 0 ms.
const BEAT_OFFSET_MOST: usize = "\n  \"beat_offset\": -200,".len();

/// The longest line of the switch Start on audio beats: the file has no line for off.
const START_ON_AUDIO_MOST: usize = "\n  \"start_on_audio\": true,".len();

/// The longest line of the BPM range: the file has no line for 72 to 144.
const BPM_RANGE_MOST: usize = "\n  \"bpm_range\": \"From100To200\",".len();

/// The longest line of the audio input, with its fully escaped name: the file has no line for
/// no input.
const AUDIO_INPUT_MOST: usize = "\n  \"audio_input\": \"\",".len() + 6 * Text::MOST;

/// The longest line of the report period of VirtualDJ: the file has no line for 10 ms.
const VDJ_REPORT_PERIOD_MOST: usize = "\n  \"vdj_report_period\": 1000,".len();

/// The longest line of a stored layout, with its fully escaped name and a region for each view (A 78).
const LAYOUT_MOST: usize = r#"{"name":"","columns":255,"rows":255,"regions":[{"view":"Execute","at":[255,255,255,255]},{"view":"Masters","at":[255,255,255,255]},{"view":"Running","at":[255,255,255,255]},{"view":"Programmer","at":[255,255,255,255]},{"view":"Patch","at":[255,255,255,255]},{"view":"Outputs","at":[255,255,255,255]},{"view":"Show file","at":[255,255,255,255]},{"view":"Why","at":[255,255,255,255]},{"view":"Song list","at":[255,255,255,255]},{"view":"Attribute","at":[255,255,255,255]},{"view":"Fixture selection","at":[255,255,255,255]},{"view":"Phases","at":[255,255,255,255]},{"view":"Timeline","at":[255,255,255,255]},{"view":"Engine","at":[255,255,255,255]},{"view":"Visualizer","at":[255,255,255,255],"draws":"3D"}]}"#.len()
    + 6 * Text::MOST;

/// The space guaranteed for the stored layouts: [`StoredLayout::ROOM`] lines, and the
/// separators.
pub const LAYOUTS_ROOM: usize = Parts::optional_len(
    "layouts",
    StoredLayout::ROOM,
    StoredLayout::ROOM * LAYOUT_MOST,
);

/// The longest line of a mapping, with its 3 fully escaped names.
const MAPPING_MOST: usize = r#"{"profile":"","control":"","shift":false,"action":{"Level":{"GroupMaster":{"group":""}}},"press":"Hybrid","colour":{"red":65535,"green":65535,"blue":65535},"ready":"Bright","running":"Bright"}"#.len()
    + 3 * 6 * Text::MOST;

/// The space guaranteed for the mappings of the MIDI controllers: [`Mapping::MOST`] lines, and
/// the separators.
pub const MAPPINGS_ROOM: usize =
    Parts::optional_len("mappings", Mapping::MOST, Mapping::MOST * MAPPING_MOST);

/// The space guaranteed for the room: its size, its haze, and [`Room::THINGS`] walls and booths.
pub const ROOM_MOST: usize = "\n  \"room\": ,".len()
    + r#"{"size":{"sides":[-100000,-100000,-100000,-100000],"height":100000},"haze":100,"things":[]}"#.len()
    + Room::THINGS
        * r#"{"thing":65535,"kind":"Booth","at":[-100000,-100000],"turn":-1800,"size":[100000,100000,100000]},"#.len();

/// The most fixtures of a patch: each has one light at least.
const FIXTURES: usize = MAX_LIGHTS as usize;

/// The space guaranteed for the places of the fixtures: a line for each fixture.
pub const PLACES_ROOM: usize = Parts::optional_len(
    "places",
    FIXTURES,
    FIXTURES
        * r#"{"fixture":65535,"at":[-100000,-100000,-100000],"turn":[-1800,-1800,-1800]}"#.len(),
);

/// The space guaranteed for the forms of the strips: a line for each fixture.
pub const STRIPS_ROOM: usize = Parts::optional_len(
    "strips",
    FIXTURES,
    FIXTURES
        * r#"{"fixture":65535,"segments":65535,"rows":65535,"length":100000,"width":100000,"row_spacing":100000,"start":"Right","zigzag":false}"#.len(),
);

/// The space guaranteed beside the rows of the cues: settings, buttons, controls of Execute,
/// priority levels, Fade outs, solo groups, orders, timings, Speeds, Time units, colours, the
/// Default Fade out, the tempo, its source, the stored layouts, the mappings, and the room with its
/// places and strips.
pub const BESIDE_ROWS_ROOM: usize = RULES_MOST
    + EXECUTE_ROOM
    + CONTROLS_ROOM
    + PRIORITIES_ROOM
    + FADE_OUTS_ROOM
    + SOLO_GROUPS_ROOM
    + CHASE_ORDERS_ROOM
    + TIMINGS_ROOM
    + SPEEDS_ROOM
    + TIME_UNITS_ROOM
    + COLOURS_ROOM
    + DEFAULT_FADE_OUT_MOST
    + TEMPO_MOST
    + TEMPO_SOURCE_MOST
    + BEAT_OFFSET_MOST
    + START_ON_AUDIO_MOST
    + BPM_RANGE_MOST
    + AUDIO_INPUT_MOST
    + VDJ_REPORT_PERIOD_MOST
    + LAYOUTS_ROOM
    + MAPPINGS_ROOM
    + ROOM_MOST
    + PLACES_ROOM
    + STRIPS_ROOM;

/// The space guaranteed for every cue stack row and its line separator, and for the rest of the
/// parts of the show ([`BESIDE_ROWS_ROOM`]).
pub const CUES_ROOM: usize = CUES * (ROW_MOST + 6) + BESIDE_ROWS_ROOM;

/// The longest line of an output: DDP to `255.255.255.255:65535`, RGBW, 64 universes.
pub const OUTPUT_MOST: usize = 320;

/// The space guaranteed for the outputs: each output number with the longest line, and
/// the separators. So a change of the outputs never takes the file over its most bytes.
pub const OUTPUTS_ROOM: usize = MAX_OUTPUTS * (OUTPUT_MOST + 6) + 10;

fn fits(patch: &Patch, cues: &mut dyn Iterator<Item = &SavedCue>) -> bool {
    let Some(room) = parts(patch, &[u8::MAX; GROUP_MASTERS]).and_then(|mut parts| {
        // the keys that each file has beside those of its patch, with the least in each
        parts.always("looks", core::iter::empty::<&SavedCue>())?;
        parts.value("rules", &MixRules::default())?;
        parts.always("outputs", core::iter::empty::<OutputRow>())?;
        LIMIT.most.checked_sub(parts.len())
    }) else {
        return false;
    };
    // Most patches have room for all the longest cues without measuring a row.
    if room >= CUES * (CUE_MOST - ROW_MOST) {
        return true;
    }
    cues.map(|cue| Some(line(cue)?.len().saturating_sub(ROW_MOST)))
        .try_fold(room, |left, beside| left.checked_sub(beside?))
        .is_some()
}

/// The text of a definition as the file has it, under the key of its mode, indented to sit
/// in the file.
fn encode(maker: &str, model: &str, mode: &Mode) -> Option<Arc<str>> {
    let text = serde_json::to_string_pretty(&Definition { maker, model, mode }).ok()?;
    Some(Arc::from(text.replace('\n', "\n    ")))
}

/// The parts of a file: each key with its value, and its modes' texts, before they are joined.
struct Parts {
    /// Each key and its value, in the order of the file. `modes` is not in it: it goes before
    /// `outputs`.
    keys: Vec<(&'static str, String)>,
    /// The text of a mode is shared with the patch: [`Self::len`] does not copy it.
    modes: Vec<Mode3>,
}

type Mode3 = (String, String, Arc<str>);

impl Parts {
    const fn join_len(count: usize, sum: usize) -> usize {
        if count == 0 {
            2
        } else {
            sum + 6 * (count - 1) + 10
        }
    }

    /// The bytes that the key `key` takes with a value of `value` bytes.
    const fn key_len(key: &str, value: usize) -> usize {
        key.len() + 8 + value
    }

    /// The length of the key `key` with `count` lines of `sum` bytes in all: 0 with no lines.
    const fn optional_len(key: &str, count: usize, sum: usize) -> usize {
        if count == 0 {
            0
        } else {
            Self::key_len(key, Self::join_len(count, sum))
        }
    }

    /// The key `key` with a line for each of `rows`, also with none.
    fn always<T: Serialize>(
        &mut self,
        key: &'static str,
        rows: impl IntoIterator<Item = T>,
    ) -> Option<()> {
        let lines = (rows.into_iter())
            .map(|row| line(&row))
            .collect::<Option<Vec<_>>>()?;
        self.keys.push((key, list(&lines, '[', ']')));
        Some(())
    }

    /// The key `key` with a line for each of `rows`: no key when there are none.
    fn rows<T: Serialize>(
        &mut self,
        key: &'static str,
        rows: impl IntoIterator<Item = T>,
    ) -> Option<()> {
        let mut rows = rows.into_iter().peekable();
        if rows.peek().is_some() {
            self.always(key, rows)?;
        }
        Some(())
    }

    /// The key `key` with `value` on its line.
    fn value<T: Serialize + ?Sized>(&mut self, key: &'static str, value: &T) -> Option<()> {
        self.keys.push((key, line(value)?));
        Some(())
    }

    /// The key `key` with `value` on its line: no key when it is the default.
    fn changed<T: Serialize + Default + PartialEq>(
        &mut self,
        key: &'static str,
        value: &T,
    ) -> Option<()> {
        if !is_default(value) {
            self.value(key, value)?;
        }
        Some(())
    }

    /// The text of a file with `keys` after its version, each as `,\n  "key": value`.
    fn frame(keys: &str) -> String {
        format!("{{\n  \"version\": {VERSION}{keys}\n}}\n")
    }

    /// The length of the file: the same as `self.text().len()`, without making it.
    fn len(&self) -> usize {
        let modes = Self::join_len(
            self.modes.len(),
            self.modes
                .iter()
                .map(|(_, k, t)| k.len() + 2 + t.len())
                .sum(),
        );
        (self.keys.iter())
            .map(|(key, value)| Self::key_len(key, value.len()))
            .sum::<usize>()
            + Self::key_len("modes", modes)
            + Self::frame("").len()
    }

    fn text(&self) -> String {
        let modes: Vec<String> = self
            .modes
            .iter()
            .map(|(_, k, t)| format!("{k}: {t}"))
            .collect();
        let modes = list(&modes, '{', '}');
        let keys: String = (self.keys.iter())
            .flat_map(|(key, value)| {
                let before = (*key == "outputs").then_some(("modes", &modes));
                before.into_iter().chain([(*key, value)])
            })
            .map(|(key, value)| format!(",\n  \"{key}\": {value}"))
            .collect();
        Self::frame(&keys)
    }
}

/// The text of `patch`, `looks` and `outputs`: its fixtures, their modes, its groups, the
/// saved cue stacks, the buttons of Execute and the outputs in the order given. `None` when it would be over
/// [`MOST_BYTES`] without its screens: that file would not open.
pub fn write(patch: &Patch, show: &Show, outputs: &[SavedOutput]) -> Option<String> {
    write_with_masters(patch, show, outputs, &[u8::MAX; GROUP_MASTERS], &[])
}

/// [`write`], with the level of each group master of `patch`, by slot, and the Song list. A
/// level takes 3 digits at most: the room that [`LIMIT`] keeps for the group masters is the
/// room of every level.
pub fn write_with_masters(
    patch: &Patch,
    show: &Show,
    outputs: &[SavedOutput],
    levels: &[u8; GROUP_MASTERS],
    songs: &[Song],
) -> Option<String> {
    let mut parts = parts(patch, levels)?;
    parts.always("looks", show.rows())?;
    parts.rows("execute", show.buttons())?;
    parts.rows("controls", show.controls())?;
    let priorities = show.priorities();
    parts.rows(
        "priorities",
        priorities.filter(|row| row.priority != PriorityLevel::Normal),
    )?;
    let fade_outs = show.fade_outs();
    parts.rows(
        "fade_outs",
        fade_outs.filter(|row| row.seconds != Real::default()),
    )?;
    parts.rows("solo_groups", show.solo_groups())?;
    let orders = show.chase_orders();
    parts.rows(
        "chase_orders",
        orders.filter(|row| row.order != ChaseOrder::Loop),
    )?;
    let timings = show.timings();
    parts.rows(
        "timings",
        timings.filter(|row| row.timing != StackTiming::Chase),
    )?;
    let speeds = show.speeds();
    parts.rows("speeds", speeds.filter(|row| row.speed != Speed::Normal))?;
    let units = show.time_units();
    parts.rows(
        "time_units",
        units.filter(|row| row.unit != TimeUnit::Seconds),
    )?;
    let colours = show.colours(patch).filter(|row| row.set);
    parts.rows(
        "colours",
        colours.map(|StackColour { stack, colour, .. }| ColourRow { stack, colour }),
    )?;
    // each page, or only how many there are when none has its own size or name
    let pages: Vec<ExecutePage> = show.execute_pages().collect();
    if pages.iter().any(|page| !is_default(page)) {
        parts.value("pages", &pages)?;
    } else if pages.len() > 1 {
        parts.value("pages", &pages.len())?;
    }
    parts.changed("default_fade_out", &show.default_fade_out())?;
    parts.changed("tempo", &show.tempo())?;
    parts.changed("tempo_source", &show.tempo_source())?;
    parts.changed("beat_offset", &show.beat_offset())?;
    parts.changed("start_on_audio", &show.start_on_audio())?;
    parts.changed("bpm_range", &show.bpm_range())?;
    parts.changed("audio_input", &show.audio_input())?;
    parts.changed("vdj_report_period", &show.vdj_report_period())?;
    parts.rows("layouts", show.layouts())?;
    let venue = show.venue();
    let room = RoomRow {
        size: venue.room().size,
        haze: venue.room().haze,
        things: venue.things().to_vec(),
    };
    parts.changed("room", &room)?;
    let places = venue.places();
    parts.rows(
        "places",
        places.map(|(fixture, place)| FixtureRow { fixture, of: place }),
    )?;
    let strips = venue.strips();
    parts.rows(
        "strips",
        strips.map(|(fixture, strip)| FixtureRow { fixture, of: strip }),
    )?;
    parts.rows("mappings", show.mappings())?;
    parts.rows("songs", songs.iter().map(SongRow::of))?;
    let takes = show.takes();
    parts.rows(
        "takes",
        takes.map(|(number, take)| TakeRow::of(number, take)),
    )?;
    let shows = show.song_shows();
    parts.rows(
        "song_shows",
        shows.map(|(song, show)| SongShowRow::of(song, show)),
    )?;
    parts.rows("phases", show.phases().map(PhaseRow::from))?;
    parts.value("rules", &show.rules())?;
    parts.always("outputs", outputs.iter().map(OutputRow::of))?;
    if parts.len() > MOST_BYTES {
        return None;
    }
    parts.rows("screens", show.screens().iter())?;
    Some(parts.text())
}

fn parts(patch: &Patch, levels: &[u8; GROUP_MASTERS]) -> Option<Parts> {
    // each different mode under its own key, in the order the fixtures name them
    let mut modes: Vec<Mode3> = Vec::new();
    let mut rows = Vec::new();
    for fixture in patch.fixtures() {
        let text = match patch.definition_text(fixture.fixture) {
            Some(text) => Arc::clone(text),
            None => encode(fixture.maker, fixture.model, patch.mode(fixture.fixture)?)?,
        };
        let same = modes
            .iter()
            .find(|(_, _, t)| Arc::ptr_eq(t, &text) || **t == *text)
            .map(|(key, ..)| key.clone());
        let key = match same {
            Some(key) => key,
            None => {
                let key = free_key(&modes, fixture.maker, fixture.model, fixture.mode);
                modes.push((key.clone(), line(&key)?, text));
                key
            }
        };
        rows.push(line(&Row {
            fixture: fixture.fixture,
            name: fixture.name,
            mode: &key,
            at: At {
                universe: fixture.universe,
                address: fixture.address,
            },
            first: fixture.first,
            wiring: fixture.panel.map(|panel| panel.wiring).unwrap_or_default(),
            options: fixture.options,
        })?);
    }
    modes.sort_unstable_by(|(a, ..), (b, ..)| a.cmp(b));
    let mut parts = Parts {
        keys: alloc::vec![("patch", list(&rows, '[', ']'))],
        modes,
    };
    parts.always(
        "groups",
        patch.groups().iter().map(|g| Group {
            name: g.name,
            members: g.members,
            grid: (!g.grid.is_list()).then_some(g.grid),
        }),
    )?;
    parts.rows("group_masters", patch.group_masters(levels).iter())?;
    parts.rows(
        "colour_palettes",
        (patch.palettes().iter())
            .zip(patch.colour_parts_of_palettes())
            .map(|(p, parts)| ColourPalette {
                name: p.name,
                colour: p.colour,
                parts,
            }),
    )?;
    let positions = patch.position_heads().into_iter();
    parts.rows(
        "position_palettes",
        positions.map(|(name, heads, other)| PositionPalette {
            name,
            heads: heads
                .into_iter()
                .map(|(light, at)| Head {
                    light,
                    pan: at.pan,
                    tilt: at.tilt,
                })
                .collect(),
            other,
        }),
    )?;
    Some(parts)
}

/// The patch, the show and the outputs of `text`: `empty` with the file's fixtures and
/// groups, the file's cue stacks and buttons, each checked as the engine checks a cue stack it saves and a
/// button it moves, and the file's outputs
/// in file order, or why not. Two cue stacks of one number that are not the rows of one cue
/// stack: `StackTaken`. Two outputs of one
/// number: `Broken`. `empty`
/// is the engine's patch with nothing in it, so the file is checked against its
/// universes and lights. A file whose patch would be written back over [`MOST_BYTES`]
/// (one with less space in it than this engine writes) is too big too: it could not be
/// saved.
pub fn read(text: &str, empty: &Patch) -> Result<(Patch, Show, Vec<SavedOutput>), Unopened> {
    read_with_masters(text, empty, &[]).map(|shown| (shown.patch, shown.show, shown.outputs))
}

/// What a show file holds, as [`read_with_masters`] reads it.
pub struct Shown {
    pub patch: Patch,
    pub show: Show,
    pub outputs: Vec<SavedOutput>,
    /// The level of each group master of the patch, by slot: full where the patch has none.
    pub group_masters: [u8; GROUP_MASTERS],
    /// The Song list, in the order of the file: empty for a file with no `songs` key.
    pub songs: Vec<Song>,
    /// Why the show does not open with the data of the library: then each fixture has its saved data.
    pub only_saved_data: Option<Unopened>,
    /// The channels that lost their home value, because they drive a laser today.
    pub dark_lasers: Vec<DarkLaser>,
}

/// A channel that drives a laser in the library of today, and had another use in the show file. Its
/// home value went, so it rests dark.
pub struct DarkLaser {
    pub fixture: u16,
    pub name: String,
    pub home: Home,
    /// Each cue that drove the channel with the saved data: the name of its cue stack, and its
    /// number from 1.
    pub cues: Vec<(Text, usize)>,
}

/// [`read`], with the level of each group master of the patch, by slot, and the Song list. Each
/// fixture has the data of `library` where that fits it ([`Placed::of_today`]). A show that does
/// not open so opens with its saved data, or says why that does not open.
pub fn read_with_masters(
    text: &str,
    empty: &Patch,
    library: &[Fixture],
) -> Result<Shown, Unopened> {
    match read_with(text, empty, library) {
        Err(why) if !library.is_empty() => Ok(Shown {
            only_saved_data: Some(why),
            ..read_with(text, empty, &[])?
        }),
        Ok(mut shown) if !shown.dark_lasers.is_empty() => {
            let saved = read_with(text, empty, &[])?;
            for laser in &mut shown.dark_lasers {
                laser.cues = driven_by(&saved, laser.fixture, laser.home.channel);
            }
            Ok(shown)
        }
        read => read,
    }
}

/// The cues of the cue stacks of `saved` with a value of a light that drives the channel `channel` of
/// `fixture`.
fn driven_by(saved: &Shown, fixture: u16, channel: u16) -> Vec<(Text, usize)> {
    let rows: Vec<&SavedCue> = saved.show.rows().collect();
    (rows.chunk_by(|one, next| one.stack == next.stack))
        .flat_map(|stack| stack.iter().zip(1..))
        .filter(|(row, _)| saved.patch.lights_on(&row.cue, fixture, channel))
        .map(|(row, cue)| (row.name, cue))
        .collect()
}

/// The maker and the model of each mode of `text`, each pair one time: what a reader of the
/// library looks for before [`read_with_masters`]. None for a file that cannot be read.
pub fn types(text: &str) -> BTreeSet<(String, String)> {
    if text.len() > MOST_READ {
        return BTreeSet::new();
    }
    serde_json::from_str(text).map_or_else(
        |_| BTreeSet::new(),
        |Types { modes }| {
            (modes.into_values())
                .map(|mode| (mode.maker, mode.model))
                .collect()
        },
    )
}

/// The show of `text` with the data of `library`, or why it does not open so.
fn read_with(text: &str, empty: &Patch, library: &[Fixture]) -> Result<Shown, Unopened> {
    let too_big = Unopened::TooBig {
        most: u32::try_from(MOST_BYTES).unwrap_or(u32::MAX),
    };
    if text.len() > MOST_READ {
        return Err(too_big);
    }
    let Counts {
        cues: cue_count,
        screens,
    } = serde_json::from_str(text).map_err(broken)?;
    if text.len() > MOST_BYTES && screens.is_empty() {
        return Err(too_big);
    }
    if cue_count > CUES {
        return Err(Unopened::Refused {
            reason: Refusal::TooManyCues { most: CUES as u16 },
        });
    }
    let File {
        version: (),
        patch,
        groups,
        group_masters,
        colour_palettes,
        position_palettes,
        cues: saved,
        execute,
        controls,
        priorities,
        fade_outs,
        solo_groups,
        chase_orders,
        timings,
        speeds,
        time_units,
        colours,
        pages,
        default_fade_out,
        tempo,
        tempo_source,
        beat_offset,
        start_on_audio,
        bpm_range,
        audio_input,
        vdj_report_period,
        layouts,
        screens,
        room,
        places,
        strips,
        mappings,
        songs,
        takes,
        song_shows,
        phases,
        rules,
        modes,
        outputs,
    } = serde_json::from_str(text).map_err(broken)?;
    let mut travels = Vec::new();
    let mut dark_lasers = Vec::new();
    let placed = patch
        .into_iter()
        .map(|row| {
            let definition = modes.get(&row.mode).ok_or(Unopened::Refused {
                reason: Refusal::NoSuchMode,
            })?;
            let saved = Placed {
                fixture: row.fixture,
                name: row.name.as_str().to_string(),
                maker: definition.maker.as_str().to_string(),
                model: definition.model.as_str().to_string(),
                mode: definition.mode.clone(),
                at: row.at,
                wiring: row.wiring,
                first: row.first,
                options: row.options,
            };
            let (placed, travel, homes) = saved.of_today(library);
            travels.extend(travel);
            dark_lasers.extend(homes.into_iter().map(|home| DarkLaser {
                fixture: row.fixture.get(),
                name: placed.name.clone(),
                home,
                cues: Vec::new(),
            }));
            Ok(placed)
        })
        .collect::<Result<Vec<_>, Unopened>>()?;
    let mut patch = empty.restore(placed).map_err(|(fixture, why)| match why {
        Unplaced::Taken => Unopened::Taken { fixture },
        Unplaced::Refused(reason) => Unopened::Refused { reason },
    })?;
    for group in groups {
        let set = PatchCommand::SetGroup {
            name: group.name,
            members: group.members,
        };
        let (changed, _) = patch
            .update(set, &[])
            .map_err(|reason| Unopened::Refused { reason })?;
        if let Some(changed) = changed {
            patch = changed;
        }
        if let Some(grid) = group.grid {
            let grid = Grid {
                columns: grid.columns,
                rows: grid.rows,
                cells: &grid.cells,
            };
            patch = patch
                .arranged(group.name.as_str(), grid)
                .map_err(|reason| Unopened::Refused { reason })?;
        }
    }
    let mut levels = [u8::MAX; GROUP_MASTERS];
    for master in group_masters {
        let add = PatchCommand::AddGroupMaster {
            group: master.group,
        };
        let (changed, _) = patch
            .update(add, &[])
            .map_err(|reason| Unopened::Refused { reason })?;
        if let Some(changed) = changed {
            patch = changed;
        }
        let slot = patch
            .group_master_slot(master.group.as_str())
            .map_err(|reason| Unopened::Refused { reason })?;
        if let Some(level) = levels.get_mut(slot) {
            *level = master.level;
        }
    }
    for palette in colour_palettes {
        let set = PatchCommand::StoreColourPalette {
            name: palette.name,
            colour: palette.colour,
            parts: palette.parts,
        };
        let (changed, _) = patch
            .update(set, &[])
            .map_err(|reason| Unopened::Refused { reason })?;
        if let Some(changed) = changed {
            patch = changed;
        }
    }
    for palette in position_palettes {
        let heads: Vec<(u16, Position)> = palette
            .heads
            .iter()
            .map(|head| {
                let at = Position {
                    pan: head.pan,
                    tilt: head.tilt,
                };
                let turned = travels
                    .iter()
                    .find_map(|travel| travel.turned(head.light, at));
                (head.light, turned.unwrap_or(at))
            })
            .collect();
        patch = patch
            .restored_position_palette(palette.name.as_str(), &heads, palette.other)
            .map_err(|reason| Unopened::Refused { reason })?;
    }
    let show = Show::restore(
        saved,
        rules.into(),
        execute,
        controls,
        pages.each(),
        priorities,
        fade_outs,
        solo_groups,
        chase_orders,
        timings,
        speeds,
        default_fade_out,
        tempo,
        tempo_source,
        beat_offset,
        start_on_audio,
        layouts,
        &patch,
    )
    .map_err(|why| match why {
        Unrestored::Taken(stack) => Unopened::StackTaken { stack },
        Unrestored::Refused(reason) => Unopened::Refused { reason },
    })?;
    let show = show
        .with_bpm_range(bpm_range)
        .with_audio_input(audio_input)
        .with_vdj_report_period(vdj_report_period)
        .with_screens(screens);
    let settings = Room {
        size: room.size,
        haze: room.haze,
    };
    let venue = Venue::restored(
        settings,
        room.things,
        places
            .into_iter()
            .map(|row| (row.fixture, row.of))
            .collect(),
        strips
            .into_iter()
            .map(|row| (row.fixture, row.of))
            .collect(),
        &patch,
    )
    .map_err(|reason| Unopened::Refused { reason })?;
    let show = show.with_venue(venue);
    let show = colours
        .into_iter()
        .try_fold(show, |show, row| {
            show.with_colour(row.stack, Some(row.colour))
        })
        .and_then(|show| {
            time_units.into_iter().try_fold(show, |show, row| {
                show.with_time_unit(row.stack, row.unit, &patch)
            })
        })
        .and_then(|show| {
            mappings
                .into_iter()
                .try_fold(show, |show, row| show.with_mapping(row, &patch))
        })
        .and_then(|show| show.with_takes(takes.into_iter().map(TakeIn::take)))
        .and_then(|show| show.with_song_shows(song_shows.into_iter().map(SongShowIn::show), &patch))
        .and_then(|show| show.with_phases(phases.into_iter().map(PhaseRow::stacks), &patch))
        .map_err(|reason| Unopened::Refused { reason })?;
    let songs: Vec<Song> = songs.into_iter().map(Song::from).collect();
    write_with_masters(&patch, &show, &outputs, &levels, &songs)
        .map(|_| Shown {
            patch,
            show,
            outputs,
            group_masters: levels,
            songs,
            only_saved_data: None,
            dark_lasers,
        })
        .ok_or(too_big)
}

/// One song of the Song list (SONG-ADD-FOLDER): an audio file that the desk knows, or a recording.
#[derive(Clone, Debug, PartialEq)]
pub struct Song {
    /// The path of the audio file on the engine. Empty for a song with no file: ask [`Self::file`].
    pub path: String,
    /// The audio hash of the file: two files with the same audio are one song.
    pub hash: [u8; 32],
    /// The title in the tag of the file, or the name of the file when the tag has no title.
    pub title: String,
    /// The length of the audio in ms.
    pub length: u32,
    /// The beat grid of each source that has one. A song has none until a source stores one.
    pub grids: BeatGrids,
}

impl Song {
    /// The recording with the number `number`, from 1 (SONG-CUES): a song with no file. Its hash
    /// is its number after zeros, which no audio has.
    pub fn recording(number: u32) -> Self {
        let mut hash = [0; 32];
        hash[28..].copy_from_slice(&number.to_be_bytes());
        Self {
            path: String::new(),
            hash,
            title: format!("Recording {number}"),
            length: 0,
            grids: BeatGrids::default(),
        }
    }

    /// The path of the audio file on the engine: `None` for a recording.
    pub fn file(&self) -> Option<&str> {
        Some(self.path.as_str()).filter(|path| !path.is_empty())
    }
}

/// A song as the file has it: its hash is 64 lowercase hex characters.
#[derive(Serialize)]
struct SongRow<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<&'a str>,
    hash: String,
    title: &'a str,
    length: u32,
    #[serde(skip_serializing_if = "no_grids")]
    grids: &'a BeatGrids,
}

/// Whether a song has no beat grid: its row then has no `grids`.
fn no_grids(grids: &&BeatGrids) -> bool {
    **grids == BeatGrids::default()
}

impl<'a> SongRow<'a> {
    fn of(song: &'a Song) -> Self {
        Self {
            path: song.file(),
            hash: hex(&song.hash),
            title: &song.title,
            length: song.length,
            grids: &song.grids,
        }
    }
}

/// An audio hash as 64 lowercase hex characters, as the file has it.
fn hex(hash: &[u8; 32]) -> String {
    hash.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// What the show file has for the phases with one label, as the file has it (SONG-SHOW).
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct PhaseRow {
    label: PhaseLabel,
    #[serde(default)]
    cue_stacks: Vec<u16>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    hit: Vec<u16>,
}

impl From<(PhaseLabel, &PhaseStacks)> for PhaseRow {
    fn from((label, stacks): (PhaseLabel, &PhaseStacks)) -> Self {
        let PhaseStacks { cue_stacks, hit } = stacks.clone();
        Self {
            label,
            cue_stacks,
            hit,
        }
    }
}

impl PhaseRow {
    fn stacks(self) -> (PhaseLabel, PhaseStacks) {
        let Self {
            label,
            cue_stacks,
            hit,
        } = self;
        (label, PhaseStacks { cue_stacks, hit })
    }
}

/// What This song has for the phases `of`, as the file has it (SONG-SHOW).
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct SongStacksRow {
    of: SongScope,
    #[serde(default)]
    cue_stacks: Vec<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    hit: Option<Vec<u16>>,
    #[serde(default, skip_serializing_if = "is_default")]
    instead: bool,
}

impl From<(&SongScope, &SongStacks)> for SongStacksRow {
    fn from((of, stacks): (&SongScope, &SongStacks)) -> Self {
        let SongStacks {
            cue_stacks,
            hit,
            instead,
        } = stacks.clone();
        Self {
            of: *of,
            cue_stacks,
            hit,
            instead,
        }
    }
}

impl SongStacksRow {
    fn stacks(self) -> (SongScope, SongStacks) {
        let Self {
            of,
            cue_stacks,
            hit,
            instead,
        } = self;
        let stacks = SongStacks {
            cue_stacks,
            hit,
            instead,
        };
        (of, stacks)
    }
}

/// Where a phase of the last Save is in the draft of a song, as the file has it.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
enum SavedPhaseRow {
    Is { of: SongScope, now: SongScope },
    Gone(SongStacksRow),
}

impl From<(&SongScope, &DraftPhase)> for SavedPhaseRow {
    fn from((of, phase): (&SongScope, &DraftPhase)) -> Self {
        match phase {
            DraftPhase::Is(now) => Self::Is { of: *of, now: *now },
            DraftPhase::Gone(stacks) => Self::Gone((of, stacks).into()),
        }
    }
}

impl From<SavedPhaseRow> for (SongScope, DraftPhase) {
    fn from(row: SavedPhaseRow) -> Self {
        match row {
            SavedPhaseRow::Is { of, now } => (of, DraftPhase::Is(now)),
            SavedPhaseRow::Gone(row) => {
                let (of, stacks) = row.stacks();
                (of, DraftPhase::Gone(stacks))
            }
        }
    }
}

/// What the show has for a song, as the file has it (SONG-PLAY-RUN, A 168, SONG-SHOW).
#[derive(Serialize)]
struct SongShowRow<'a> {
    song: String,
    cues: Vec<SongCueRow<'a>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    stacks: Vec<SongStacksRow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    grid: Option<SelectedGrid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    corrections: Option<Vec<CorrectionRow>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    saved_phases: Vec<SavedPhaseRow>,
    #[serde(skip_serializing_if = "<[u16]>::is_empty")]
    takes: &'a [u16],
    #[serde(skip_serializing_if = "Option::is_none")]
    plays: Option<u16>,
}

/// A take as the file has it (RECORD-LIVE).
#[derive(Serialize)]
struct TakeRow<'a> {
    take: u16,
    name: &'a Text,
    things: &'a [Thing],
    actions: &'a [Action],
}

impl<'a> TakeRow<'a> {
    fn of(take: u16, of: &'a Take) -> Self {
        Self {
            take,
            name: &of.name,
            things: &of.things,
            actions: &of.actions,
        }
    }
}

/// A take as a file holds it.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TakeIn {
    take: u16,
    name: Text,
    things: Vec<Thing>,
    actions: Vec<Action>,
}

impl TakeIn {
    fn take(self) -> (u16, Take) {
        let take = Take {
            name: self.name,
            things: self.things,
            actions: self.actions,
        };
        (self.take, take)
    }
}

fn one_take_each<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<TakeIn>, D::Error> {
    one_each(d, |take: &TakeIn| take.take, "two takes with one number")
}

/// A correction of the phases of a song, as the shared file `song-corrections/1` has it: its time
/// in ms and its label.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct CorrectionRow {
    start: u32,
    end: u32,
    label: PhaseLabel,
    #[serde(default, skip_serializing_if = "core::ops::Not::not")]
    changed: bool,
}

impl From<Correction> for CorrectionRow {
    fn from(
        Correction {
            start,
            end,
            label,
            changed,
        }: Correction,
    ) -> Self {
        Self {
            start,
            end,
            label,
            changed,
        }
    }
}

impl From<CorrectionRow> for Correction {
    fn from(
        CorrectionRow {
            start,
            end,
            label,
            changed,
        }: CorrectionRow,
    ) -> Self {
        Self {
            start,
            end,
            label,
            changed,
        }
    }
}

/// A cue of the show of a song as the file has it: its song time in ms, its length in ms, its
/// phase, Pin and the cue.
#[derive(Serialize)]
struct SongCueRow<'a> {
    time: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    length: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    phase: Option<CuePhase>,
    #[serde(skip_serializing_if = "is_default")]
    pinned: bool,
    cue: &'a Cue,
}

impl<'a> SongShowRow<'a> {
    fn of(song: &[u8; 32], show: &'a SongShow) -> Self {
        Self {
            song: hex(song),
            stacks: show.stacks.iter().map(SongStacksRow::from).collect(),
            grid: show.grid,
            corrections: (show.corrections.as_ref())
                .map(|draft| draft.iter().copied().map(Into::into).collect()),
            saved_phases: show.saved_phases.iter().map(Into::into).collect(),
            takes: &show.takes,
            plays: show.plays,
            cues: (show.cues.iter())
                .map(|each| SongCueRow {
                    time: each.time,
                    length: each.length,
                    phase: each.phase,
                    pinned: each.pinned,
                    cue: &each.cue,
                })
                .collect(),
        }
    }
}

/// What the show has for a song, as a file holds it.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SongShowIn {
    #[serde(deserialize_with = "hash_of")]
    song: [u8; 32],
    cues: Vec<SongCueIn>,
    #[serde(default, deserialize_with = "one_scope_each")]
    stacks: Vec<SongStacksRow>,
    #[serde(default)]
    grid: Option<SelectedGrid>,
    #[serde(default)]
    corrections: Option<Vec<CorrectionRow>>,
    #[serde(default)]
    saved_phases: Vec<SavedPhaseRow>,
    #[serde(default)]
    takes: Vec<u16>,
    #[serde(default)]
    plays: Option<u16>,
}

/// A cue of the show of a song as a file holds it.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SongCueIn {
    time: u32,
    #[serde(default)]
    length: Option<u32>,
    #[serde(default)]
    phase: Option<CuePhase>,
    #[serde(default)]
    pinned: bool,
    cue: Cue,
}

impl SongShowIn {
    /// The audio hash of the song and what the show has for it.
    fn show(self) -> ([u8; 32], SongShow) {
        let cues = (self.cues.into_iter())
            .map(|each| SongCue {
                time: each.time,
                length: each.length,
                phase: each.phase,
                pinned: each.pinned,
                cue: each.cue,
            })
            .collect();
        let show = SongShow {
            cues,
            stacks: self.stacks.into_iter().map(SongStacksRow::stacks).collect(),
            grid: self.grid,
            corrections: (self.corrections)
                .map(|draft| draft.into_iter().map(Into::into).collect()),
            saved_phases: self.saved_phases.into_iter().map(Into::into).collect(),
            takes: self.takes,
            plays: self.plays,
        };
        (self.song, show)
    }
}

/// The rows of a list, each with another `key`. 2 rows with one key break the file with `why`, as
/// [`one_entry_each`] says for the outputs.
fn one_each<'de, D: Deserializer<'de>, T: Deserialize<'de>, K: PartialEq>(
    d: D,
    key: impl Fn(&T) -> K,
    why: &str,
) -> Result<Vec<T>, D::Error> {
    let rows = Vec::<T>::deserialize(d)?;
    let keys: Vec<K> = rows.iter().map(key).collect();
    let twice = (keys.iter().enumerate()).any(|(at, key)| keys.iter().take(at).any(|k| k == key));
    if twice {
        return Err(serde::de::Error::custom(why));
    }
    Ok(rows)
}

fn one_show_each<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<SongShowIn>, D::Error> {
    one_each(d, |show: &SongShowIn| show.song, "a song with two shows")
}

fn one_label_each<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<PhaseRow>, D::Error> {
    one_each(
        d,
        |row: &PhaseRow| row.label,
        "a phase label with two entries",
    )
}

fn one_scope_each<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<SongStacksRow>, D::Error> {
    one_each(
        d,
        |row: &SongStacksRow| row.of,
        "a song with two entries for one phase",
    )
}

/// A song as a file holds it.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SongIn {
    #[serde(default)]
    path: String,
    #[serde(deserialize_with = "hash_of")]
    hash: [u8; 32],
    title: String,
    #[serde(default)]
    length: u32,
    #[serde(default, deserialize_with = "grids_of")]
    grids: BeatGrids,
    /// The list of beat times that a file of before SONG-GRID-SHAPE holds. A file with it opens, and
    /// its song has no beat grid (A 187).
    #[serde(rename = "beats", default)]
    _beats: Option<IgnoredAny>,
}

impl From<SongIn> for Song {
    fn from(song: SongIn) -> Self {
        Self {
            path: song.path,
            hash: song.hash,
            title: song.title,
            length: song.length,
            grids: song.grids,
        }
    }
}

/// The beat grids of a song as a file holds them. The time between 2 beats of a grid is more than 0.
fn grids_of<'de, D: Deserializer<'de>>(d: D) -> Result<BeatGrids, D::Error> {
    let grids = BeatGrids::deserialize(d)?;
    let each = [grids.virtualdj, grids.analysis, grids.tag];
    if each.into_iter().flatten().all(|grid| grid.period_ms > 0.0) {
        Ok(grids)
    } else {
        Err(serde::de::Error::custom(
            "the time between 2 beats of a beat grid is more than 0 ms",
        ))
    }
}

/// An audio hash of 64 hex characters, as a file holds it.
fn hash_of<'de, D: Deserializer<'de>>(d: D) -> Result<[u8; 32], D::Error> {
    let text = String::deserialize(d)?;
    let mut hash = [0; 32];
    let mut digits = text.chars().map(|digit| digit.to_digit(16));
    for byte in &mut hash {
        let (Some(Some(high)), Some(Some(low))) = (digits.next(), digits.next()) else {
            return Err(serde::de::Error::custom(
                "an audio hash has 64 hex characters",
            ));
        };
        *byte = u8::try_from(high * 16 + low).unwrap_or(u8::MAX);
    }
    if digits.next().is_some() {
        return Err(serde::de::Error::custom(
            "an audio hash has 64 hex characters",
        ));
    }
    Ok(hash)
}

/// An output as the file keeps it: the shape of `SetOutput`, with its rate.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SavedOutput {
    pub id: OutputNumber,
    pub kind: OutputKind,
    pub rate: Rate,
    pub universes: UniverseSet,
}

impl SavedOutput {
    /// The command that sets this output as the file keeps it.
    pub const fn command(&self) -> Command {
        Command::SetOutput {
            output: self.id,
            kind: self.kind,
            universes: self.universes,
            rate: Some(self.rate),
        }
    }
}

#[derive(Serialize)]
struct OutputRow<'a> {
    id: usize,
    kind: &'a OutputKind,
    rate: Rate,
    universes: UniverseSet,
}

impl<'a> OutputRow<'a> {
    fn of(output: &'a SavedOutput) -> Self {
        Self {
            id: output.id.slot() + 1,
            kind: &output.kind,
            rate: output.rate,
            universes: output.universes,
        }
    }
}

/// A fixture as the file has it.
#[derive(Serialize)]
struct Row<'a> {
    fixture: u16,
    name: &'a str,
    mode: &'a str,
    at: At,
    first: u16,
    /// The wiring of a pixel panel.
    #[serde(skip_serializing_if = "is_default")]
    wiring: Wiring,
    #[serde(skip_serializing_if = "is_default")]
    options: FixtureOptions,
}

fn is_default<T: Default + PartialEq>(value: &T) -> bool {
    *value == T::default()
}

#[derive(Serialize)]
struct At {
    universe: u16,
    address: u16,
}

#[derive(Serialize)]
struct Group<'a> {
    name: &'a str,
    members: &'a [Member],
    /// `None` for a list.
    #[serde(skip_serializing_if = "Option::is_none")]
    grid: Option<Grid<'a>>,
}

/// A colour palette as the file has it: its one general colour (M8), and the value of each control
/// that is a part of the colour, by its number and in percent (ALL-FADERS).
#[derive(Serialize)]
struct ColourPalette<'a> {
    name: &'a str,
    colour: Rgb,
    #[serde(skip_serializing_if = "Controls::is_empty")]
    parts: Controls,
}

/// A position palette as the file has it: the position of each light that it holds (M8).
#[derive(Serialize)]
struct PositionPalette<'a> {
    name: &'a str,
    heads: Vec<Head>,
    /// The position of each other head.
    #[serde(skip_serializing_if = "Option::is_none")]
    other: Option<Position>,
}

/// The position of one light of a position palette, the light by its number from 1.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Head {
    light: u16,
    pan: u16,
    tilt: u16,
}

/// A mode as the file keeps it, with its fixture's maker and model.
#[derive(Serialize, PartialEq, Eq)]
struct Definition<'a> {
    maker: &'a str,
    model: &'a str,
    mode: &'a Mode,
}

/// Count the show before reading them. All other fields are skipped during this pass,
/// so an oversized list of cues never materializes a typed project.
#[derive(Deserialize)]
struct Counts {
    #[serde(rename = "looks", deserialize_with = "count_cues")]
    cues: usize,
    #[serde(default)]
    screens: Vec<IgnoredAny>,
}

fn count_cues<'de, D: Deserializer<'de>>(d: D) -> Result<usize, D::Error> {
    struct Count;
    impl<'de> Visitor<'de> for Count {
        type Value = usize;
        fn expecting(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
            f.write_str("an array of saved cue stacks")
        }
        fn visit_seq<A: SeqAccess<'de>>(self, mut rows: A) -> Result<usize, A::Error> {
            let mut count = 0;
            while rows.next_element::<IgnoredAny>()?.is_some() {
                count += 1;
            }
            Ok(count)
        }
    }
    d.deserialize_seq(Count)
}

/// The maker and the model of each mode. All other fields are skipped.
#[derive(Deserialize)]
struct Types {
    modes: BTreeMap<String, TypeIn>,
}

#[derive(Deserialize)]
struct TypeIn {
    maker: String,
    model: String,
}

/// The whole file as it is read, each cue stack an `L`. A key it does not know: the file is
/// broken.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    #[serde(default, deserialize_with = "check_version")]
    version: (),
    patch: Vec<RowIn>,
    groups: Vec<GroupIn>,
    #[serde(default)]
    group_masters: Vec<GroupMasterIn>,
    #[serde(default)]
    colour_palettes: Vec<ColourPaletteIn>,
    #[serde(default)]
    position_palettes: Vec<PositionPaletteIn>,
    #[serde(rename = "looks")]
    cues: Vec<SavedCue>,
    #[serde(default)]
    execute: Vec<Button>,
    #[serde(default)]
    controls: Vec<ExecuteControl>,
    #[serde(default)]
    priorities: Vec<StackPriority>,
    #[serde(default)]
    fade_outs: Vec<StackFadeOut>,
    #[serde(default)]
    solo_groups: Vec<StackSoloGroup>,
    #[serde(default)]
    chase_orders: Vec<StackChaseOrder>,
    #[serde(default)]
    timings: Vec<SavedTiming>,
    #[serde(default)]
    speeds: Vec<StackSpeed>,
    #[serde(default)]
    time_units: Vec<StackTimeUnit>,
    #[serde(default)]
    colours: Vec<ColourRow>,
    #[serde(default = "one_page")]
    pages: PagesIn,
    #[serde(default)]
    default_fade_out: Real,
    #[serde(default)]
    tempo: Bpm,
    #[serde(default)]
    tempo_source: TempoSource,
    #[serde(default)]
    beat_offset: BeatOffset,
    #[serde(default)]
    start_on_audio: bool,
    #[serde(default)]
    bpm_range: BpmRange,
    #[serde(default)]
    audio_input: Option<Text>,
    #[serde(default)]
    vdj_report_period: ReportPeriod,
    #[serde(default)]
    layouts: Vec<StoredLayout>,
    #[serde(default, deserialize_with = "one_screen_each")]
    screens: Screens,
    #[serde(default, deserialize_with = "room_that_fits")]
    room: RoomRow,
    #[serde(default, deserialize_with = "one_place_each")]
    places: Vec<FixtureRow<Place>>,
    #[serde(default, deserialize_with = "one_strip_each")]
    strips: Vec<FixtureRow<Strip>>,
    #[serde(default)]
    mappings: Vec<Mapping>,
    #[serde(default)]
    songs: Vec<SongIn>,
    #[serde(default, deserialize_with = "one_take_each")]
    takes: Vec<TakeIn>,
    #[serde(default, deserialize_with = "one_show_each")]
    song_shows: Vec<SongShowIn>,
    #[serde(default, deserialize_with = "one_label_each")]
    phases: Vec<PhaseRow>,
    rules: RulesIn,
    modes: BTreeMap<String, DefinitionIn>,
    #[serde(deserialize_with = "one_entry_each")]
    outputs: Vec<SavedOutput>,
}

fn one_screen_each<'de, D: Deserializer<'de>>(d: D) -> Result<Screens, D::Error> {
    Screens::restored(Vec::deserialize(d)?)
        .ok_or_else(|| serde::de::Error::custom("two screens with one id"))
}

fn check_version<'de, D: Deserializer<'de>>(d: D) -> Result<(), D::Error> {
    match u32::deserialize(d)? {
        VERSION => Ok(()),
        _ => Err(serde::de::Error::custom("unsupported show file version")),
    }
}

/// The room of the Visualizer as the file has it (VISUALIZER-ROOM). It has no `size` while the room
/// has its start size.
#[derive(Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, default)]
struct RoomRow {
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<RoomSize>,
    #[serde(skip_serializing_if = "is_default")]
    haze: u8,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    things: Vec<room::Thing>,
}

/// The place of a fixture, or the form of its strip, as the file has it.
#[derive(Serialize, Deserialize)]
struct FixtureRow<T> {
    fixture: u16,
    #[serde(flatten)]
    of: T,
}

/// The room, when a command could make it. Another one breaks the file.
fn room_that_fits<'de, D: Deserializer<'de>>(d: D) -> Result<RoomRow, D::Error> {
    let row = RoomRow::deserialize(d)?;
    let room = Room {
        size: row.size,
        haze: row.haze,
    };
    let fit = room.fits() && row.things.iter().all(room::Thing::fits);
    let twice = (row.things.iter().enumerate())
        .any(|(at, thing)| (row.things.iter().take(at)).any(|each| each.thing == thing.thing));
    if !fit || twice || row.things.len() > Room::THINGS {
        return Err(serde::de::Error::custom("a room that no command can make"));
    }
    Ok(row)
}

fn one_place_each<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<FixtureRow<Place>>, D::Error> {
    one_fixture_each(
        d,
        Place::fits,
        "2 places of a fixture, or one outside the limits",
    )
}

fn one_strip_each<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<FixtureRow<Strip>>, D::Error> {
    one_fixture_each(
        d,
        Strip::fits,
        "2 forms of a strip, or one outside the limits",
    )
}

/// A row for each fixture, with a value that a command could make.
fn one_fixture_each<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
    fits: fn(&T) -> bool,
    why: &str,
) -> Result<Vec<FixtureRow<T>>, D::Error> {
    let rows = one_each(d, |row: &FixtureRow<T>| row.fixture, why)?;
    if rows.iter().all(|row| fits(&row.of)) {
        Ok(rows)
    } else {
        Err(serde::de::Error::custom(why))
    }
}

/// The colour that the operator chose for a cue stack, as the file has it (A 242).
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct ColourRow {
    #[serde(alias = "look")]
    stack: u16,
    colour: Rgb,
}

/// The Mixer's setting as a file holds it. An older file also has `brightness`: the highest
/// intensity wins now, so its value counts for nothing.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RulesIn {
    #[serde(default, rename = "brightness")]
    _brightness: Option<IgnoredAny>,
    other_end: OtherEnd,
}

impl From<RulesIn> for MixRules {
    fn from(rules: RulesIn) -> Self {
        Self {
            other_end: rules.other_end,
        }
    }
}

/// The pages of Execute as a file holds them: their number, when each has 8 by 8 cells and no
/// name, or the size and the name of each page, Page 1 first (A 149, PAGE-NAMES).
#[derive(Deserialize)]
#[serde(untagged)]
enum PagesIn {
    Count(u16),
    Each(Vec<ExecutePage>),
}

impl PagesIn {
    fn each(self) -> Vec<ExecutePage> {
        match self {
            Self::Count(count) => alloc::vec![ExecutePage::default(); usize::from(count)],
            Self::Each(pages) => pages,
        }
    }
}

/// The pages of Execute when the file has no `pages` key: Page 1.
const fn one_page() -> PagesIn {
    PagesIn::Count(1)
}

/// The outputs of a file, each number once. A second entry of one number breaks the file:
/// serde names a check of the whole list just after the entry that follows it, or where
/// the list ends.
fn one_entry_each<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<SavedOutput>, D::Error> {
    struct Entries;
    impl<'de> Visitor<'de> for Entries {
        type Value = Vec<SavedOutput>;
        fn expecting(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
            f.write_str("an array of outputs")
        }
        fn visit_seq<A: SeqAccess<'de>>(self, mut rows: A) -> Result<Self::Value, A::Error> {
            let mut outputs: Vec<SavedOutput> = Vec::new();
            while let Some(output) = rows.next_element::<SavedOutput>()? {
                if outputs.iter().any(|seen| seen.id == output.id) {
                    return Err(serde::de::Error::custom("an output number twice"));
                }
                outputs.push(output);
            }
            Ok(outputs)
        }
    }
    d.deserialize_seq(Entries)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RowIn {
    fixture: NonZeroU16,
    name: Text,
    mode: String,
    at: ChannelNumbers,
    first: u16,
    #[serde(default)]
    wiring: Wiring,
    #[serde(default)]
    options: FixtureOptions,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct GroupIn {
    name: Text,
    members: Members,
    /// `None` for a list.
    #[serde(default)]
    grid: Option<GridIn>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct GroupMasterIn {
    group: Text,
    level: u8,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ColourPaletteIn {
    name: Text,
    colour: Rgb,
    #[serde(default)]
    parts: Controls,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PositionPaletteIn {
    name: Text,
    heads: Vec<Head>,
    #[serde(default)]
    other: Option<Position>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct GridIn {
    columns: u16,
    rows: u16,
    cells: Vec<GridCell>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DefinitionIn {
    maker: Text,
    model: Text,
    #[serde(deserialize_with = "whole_heads")]
    mode: Mode,
}

/// A saved mode gets the check a read one does (`Mode::check`: heads and `ActsOn` in the
/// mode, a place for each head, no shifted cells; Q18, #395). Named beam sections must
/// agree with the channels pinned in the show.
fn whole_heads<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Mode, D::Error> {
    let mode = Mode::deserialize(deserializer)?;
    if let Err(problem) = mode.check() {
        return Err(serde::de::Error::custom(problem));
    }
    if !mode.valid_beams() {
        return Err(serde::de::Error::custom(
            "the saved beam sections disagree with the pinned mode",
        ));
    }
    Ok(mode)
}

/// `maker / model / mode`, with ` (2)`, ` (3)` and on when another mode has it: the
/// library may have changed between two patches of one fixture.
fn free_key(modes: &[Mode3], maker: &str, model: &str, mode: &str) -> String {
    let base = format!("{maker} / {model} / {mode}");
    let mut key = base.clone();
    let mut n = 2_u32;
    while modes.iter().any(|(k, ..)| *k == key) {
        key = format!("{base} ({n})");
        n = n.saturating_add(1);
    }
    key
}

/// `value` as JSON on one line. The number of a cue stack has the key `look` in a file, so an older
/// desk opens it too: the rows read it with an alias. A setting of an FX script can have the name
/// `stack` too and keeps it: its value is a text, and the number of a cue stack is none.
fn line<T: Serialize + ?Sized>(value: &T) -> Option<String> {
    let text = serde_json::to_string(value).ok()?;
    let mut parts = text.split(r#""stack":"#);
    let first = String::from(parts.next()?);
    Some(parts.fold(first, |line, rest| {
        let key = if rest.starts_with('"') {
            "stack"
        } else {
            "look"
        };
        line + "\"" + key + "\":" + rest
    }))
}

/// `lines` between `open` and `close`, one per line, or `[]` when there are none.
fn list(lines: &[String], open: char, close: char) -> String {
    if lines.is_empty() {
        return format!("{open}{close}");
    }
    format!("{open}\n    {}\n  {close}", lines.join(",\n    "))
}

/// Where the text stopped being a show file.
fn broken(error: serde_json::Error) -> Unopened {
    Unopened::Broken {
        line: u32::try_from(error.line()).unwrap_or(u32::MAX),
        column: u32::try_from(error.column()).unwrap_or(u32::MAX),
    }
}
