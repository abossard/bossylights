//! The show file: the patch, the groups, the palettes, the saved looks, the Mixer's settings and the outputs as JSON text, and back. A calculation: the
//! engine process reads and writes the file (`engine-server`).
//!
//! ```text
//! patch + looks + outputs --write--> text
//! text + an empty patch --read--> the patch with its fixtures and groups, the looks, the outputs | Unopened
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
//!     {"id":1,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"44","universes":{"first":1,"count":1}}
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
//! | `colour_palettes` | in the order they were made, each with its one general colour (M8). Only when there is one |
//! | `position_palettes` | in the order they were made, each with the position of each light that it holds, by light number (M8). Only when there is one |
//! | `looks` | each saved look by number: its name and a Wave or a cue. A cue stack has one row for each cue, one after the other, Cue 1 first, each with the number and the name of the cue stack. A cue holds an entry for each run of lights with the same values, in real units, and the slot of each gobo wheel in `gobos`. It holds a group entry in `groups` for each group that it refers to, with the name of the group in `group` and its values: no `groups` when there is none (M6). It also holds its Fade in in seconds in `fade_in`: 0 when there is none, its Hold in seconds in `hold`: 1 when there is none (A 49), and its note in `note`: empty when there is none (A 57). A cue that refers to a cue stack holds no entries, and the number of that cue stack in `refers_to` (A 60). The file holds at most `LOOKS` rows |
//! | `execute` | the button of each cue stack, by look: its page of Execute, the cell of its top left corner, its size in columns and rows, what a press does, how a held press plays (A 42), whether it is a button or a fader (A 44), and when a press starts its cue stack: Now, Beat or Bar (A 134). Only when Execute has a button |
//! | `controls` | each control in a cell of Execute that is not a cue stack, in the order of putting: its page, its cell and its kind: the group of a group master (A 138), the Tap of the tempo, written `"TapTempo"` (A 140), the group of an XY pad (A 143), the group of colour palettes, written `{"ColourPalettes":{"group":"Back"}}` (A 145), or the cue stack of a speed, written `{"Speed":{"look":1}}` (CELL-SPEED). Each group master, the Tap of the tempo, each XY pad, the colour palettes of each group and the speed of each cue stack have one at most, and the file holds at most 16 XY pads and 16 cells of colour palettes. Only when Execute has one |
//! | `priorities` | the priority level of each look that is not Normal, by look (M14, M16). Only when there is one |
//! | `fade_outs` | the Fade out of each look that is not 0, in seconds, by look (M21, A 40). Only when there is one |
//! | `solo_groups` | the solo group of each look in a solo group, by look (A 48). Only when there is one |
//! | `chase_orders` | the order of each cue stack that is not Loop, by look (A 52). Only when there is one |
//! | `timings` | the timing of each cue stack that is not Chase timing, by look (M3, A 54). Only when there is one |
//! | `speeds` | the Speed of each cue stack that is not Normal, by look (STACK-SPEED, A 132). Only when there is one |
//! | `time_units` | the Time unit of each cue stack that is not Seconds, by look (CHASE-BEATS). Only when there is one |
//! | `colours` | the colour of each cue stack for which the operator chose one, by look (STACK-COLOUR, A 242). Only when there is one: a cue stack with no row has the colour of its Cue 1 |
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
//! | `mappings` | what the operator gave the controls of the MIDI controllers with Learn (Q37), each with the names of its MIDI profile and its control, with Shift or without, and its settings: `null` when the MIDI profile, or the function for `colour`, decides. Only when there is one |
//! | `phases` | what the show file has for the phases of each song (SONG-SHOW), one entry for each phase label at most: the label in `label` (`"Intro"`, `"Buildup"`, `"Drop"`, `"Breakdown"` or `"Outro"`), the cue stacks that run through the phase in `cue_stacks`, and the cue stacks of the hit in `hit`, each by the number of its look, a later one above an earlier one. A look that is no cue stack makes the file not open. No `hit` is no hit. Only when a label has a cue stack or a hit. [`LIMIT`] reserves no room for them |
//! | `takes` | what the operator did while a song ran (RECORD-LIVE), one entry for each take: its number in `take`, its name, its `things` and its `actions`. A thing is `{"Stack": {"look": ..., "name": ...}}` for a cue stack, with no `look` when it is not in the show, `{"GroupMaster": ...}` with the name of the group, `"Grand Master"`, `"Blackout"`, `{"Palette": {"kind": ..., "name": ..., "target": ...}}` for a palette of the kind `"Colour"` or `"Position"` on the lights of `target`, `{"Programmer": {"target": ..., "property": ...}}` for the values of the programmer, or `"All"` for Release all. `target` is `{"Group": {"group": ...}}`, `{"Fixture": {"fixture": ...}}`, `{"Light": {"light": ...}}` or `{"Members": {"members": [...]}}` with a list of the last two. With no `target` it is each light, and with no `property` each property. An action has its song time in ms in `at`, the place of its thing in `thing`, counted from 0, and what the operator did in `did`: `{"On": {"age": ..., "cues": ..., "level": ..., "full": ...}}`, `{"Off": {"at_once": ...}}`, `{"Held": {"length": ..., "full": ..., "at_once": ...}}`, `{"Line": [[..., ...]]}`, `{"Go": {"row": ...}}`, `{"Back": {"row": ...}}`, `{"Apply": {"fade": ...}}`, `{"Values": [[..., ...]]}`, `"Release"` or `"Release all"`. `Values` has the values that the programmer held, each up to the next one: its time in ms after `at`, 0 for the first one, and the value as a command has it, for example `{"Intensity": 32768}`. `fade` is the Fade of the palette in ms. A `Line` is the level of a fader: each point has its time in ms after `at`, 0 for the first one, and its level from 0 to 255. `age` is the time in ms that the cue stack played before, `cues` the cue of each row of Go and Back and `level` the level of its fader at that time, `row` the row of Go and Back, counted from 0 as the cues, `full` the time in ms after the action at which its Fade in ends, and `length` the time in ms that the operator held it. `age`, `cues`, `level`, `row`, `full`, `fade` and `at_once` only when there is one. Only when there is a take. [`LIMIT`] reserves no room for them |
//! | `song_shows` | what the show has for each song (SONG-PLAY-RUN, A 168, SONG-SHOW): the audio hash of the song in `song`, as in `songs`, and its cues in `cues`, in the order of their numbers, each with its song time in ms in `time` and the cue in `cue`, as a row of `looks` holds it. A cue has its own values, or `refers_to` with the number of a cue stack or a Wave, and it plays for `length` ms. `phase` is the phase that the cue belongs to, `{"label": ..., "number": ..., "offset": ...}`: the cue plays `offset` ms after its start, also when the phase moves, and at `time` when `pinned` is `true` or the phase is not there. A cue with its own values and no `length` holds until the next such cue. `length`, `phase` and `pinned` only when there is one. `stacks` has what This song has for the phases, one entry for each `of` at most: `of` is `"Whole"` for the full song, `{"Each": {"label": ...}}` for each phase with the label or `{"One": {"label": ..., "number": ...}}` for one phase, counted from 1 among the phases with the label. `cue_stacks` and `hit` are as in `phases`, but an empty `hit` is no hit, and no `hit` or `null` leaves the hit of a wider `of` or of `phases`. With `instead` `true` the cue stacks of `phases` do not play there. `grid` is the beat grid that the operator selected for the song: `"Bossylights"`, `"Musicky"`, `"VirtualDj"`, `"Analysis"` or `"Tag"`. `corrections` has the corrections of the phases of the song that Save did not write (PHASE-SAVE), each with `start` and `end` in ms from the start of the song and its `label`: a later one wins. `changed` is `true` when the analysis in its time was another one than at its Save (PHASE-PROJECT), and it is only there then. An empty list says that the operator took all corrections away and did not save, and with no `corrections` the saved ones count. `takes` has the numbers of the takes of the song (RECORD-LIVE), and `plays` the one that plays. `stacks`, `grid`, `corrections`, `takes` and `plays` only when there is one. One entry for each song at most. A file with no `song_shows` key opens with no show. Only when there is one. [`LIMIT`] reserves no room for the shows, as for the songs |
//! | `songs` | the Song list in the order of adding (SONG-ADD-FOLDER): for each song its file path (a recording has no file and no `path`), its audio hash as 64 lowercase hex characters, its title, its length in ms (0 when the file has no `length`) and its beat grids in `grids`: an object with the keys `virtualdj`, `analysis` and `tag`, each `null` or missing, or a beat grid `{"bar_1_ms": ..., "period_ms": ...}`, the time of bar 1 in ms from the start of the song and the time between 2 beats in ms, more than 0 (SONG-GRID-SHAPE, A 187). A song with no beat grid has no `grids`. A song with the old key `beats`, a list of beat times, opens with no beat grid. A file with no `songs` key opens with no song. Only when there is one. [`LIMIT`] reserves no room for the songs: a Song list that would take the file over [`MOST_BYTES`] makes the save fail |
//! | `rules` | the Mixer's setting. A file that has the old key `brightness` opens: the desk ignores it, and the highest intensity wins |
//! | `modes` | each mode a fixture is patched in, with its maker and model, by key |
//! | `outputs` | each output as `SetOutput` sets it, with its rate: one entry for each output number |
//!
//! Reading checks what the commands check: a fixture is placed as patch places it, a
//! group is set as set group sets it, a colour palette as set colour palette sets it, and
//! each light of a position palette is patched. A cue refers to a palette by its number. A file that fails a check is not read at all.
//!
//! A file is at most [`MOST_BYTES`] long: one over it is not read, and neither is one
//! whose patch and looks would be written back over it. A patch kept in a file ([`LIMIT`])
//! reserves [`LOOKS_ROOM`] for look rows, settings, buttons, controls of Execute, priority levels, Fade outs, solo groups, orders, timings, Speeds, Time units, colours, the Default Fade out, the tempo, its source, the Beat offset, the switch Start on audio beats, the BPM range, layouts and mappings and [`OUTPUTS_ROOM`] for the outputs. Longer sequence and cue rows share the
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

use alloc::collections::BTreeMap;
use alloc::format;
use alloc::string::{String, ToString};
use alloc::sync::Arc;
use alloc::vec::Vec;
use core::num::NonZeroU16;
use engine_core::{
    BeatGrids, BeatOffset, Bpm, BpmRange, Button, CellControl, ChannelNumbers, ChaseOrder, Command,
    Cue, CuePhase, ExecuteControl, ExecutePage, FixtureOptions, GROUP_MASTERS, Grid, GridCell,
    LOOKS, LookChaseOrder, LookColour, LookFadeOut, LookPriority, LookSoloGroup, LookSpeed,
    LookTimeUnit, LookTiming, MAX_OUTPUTS, Mapping, Member, Members, MixRules, OtherEnd,
    OutputKind, OutputNumber, PatchCommand, PhaseLabel, Position, PriorityLevel, Rate, Real,
    Refusal, ReportPeriod, Rgb, RunNumbers, SavedLook, SelectedGrid, SongScope, Speed, StackTiming,
    StoredLayout, TempoSource, Text, TimeUnit, Unopened,
};
use fixture_library::Mode;
use looks::{
    Action, Correction, Looks, PhaseStacks, SongCue, SongShow, SongStacks, Take, Thing, Unrestored,
};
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

/// The show file to keep a patch in ([`rig::Patch::kept_in`]): a change of the patch
/// whose file would be over [`MOST_BYTES`] is refused. A change sums the lengths of the
/// parts of its file and encodes none of a mode: each definition is encoded once, when its
/// fixture is patched ([`encode`]), and kept with the fixture. The save after the change
/// joins the same parts into the text.
pub const LIMIT: Limit = Limit {
    most: MOST_BYTES - LOOKS_ROOM - OUTPUTS_ROOM,
    fits,
    encode,
};

/// The longest line of the note of a cue, fully escaped (A 57).
const NOTE_MOST: usize = r#","note":""#.len() + 6 * Text::MOST;

/// The allowance per look row, including its escaped name and the note of its cue: a Wave
/// row fits it.
const ROW_MOST: usize = 2048 + NOTE_MOST;

/// The 64 full entries of a cue: each takes under 264 bytes even with the longest valid
/// values.
const ENTRIES_MOST: usize = 264 * Cue::MOST;

/// The full group entries of a cue (M6): each takes under the bytes of a full entry and the
/// fully escaped name of its group.
const GROUP_ENTRIES_MOST: usize = (264 + 6 * Text::MOST) * Cue::GROUPS;

/// The full channel values of a cue (PROGRAMMER-CHANNELS), with their key.
const CHANNELS_MOST: usize = r#","channels":[]"#.len()
    + r#"{"fixture":65535,"channel":65535,"count":65535,"value":255},"#.len() * Cue::MOST;

/// Room for a look's escaped name and its longest definition: a cue.
pub const LOOK_MOST: usize = ROW_MOST + ENTRIES_MOST + GROUP_ENTRIES_MOST + CHANNELS_MOST;

/// How much longer the line of the Mixer's settings may be than the defaults' line,
/// which a patch is measured with.
pub const RULES_MOST: usize = 128;

/// The longest line of a button of Execute.
const BUTTON_MOST: usize =
    r#"{"look":65535,"page":65535,"cell":[12,12],"columns":12,"rows":12,"press":"Hybrid","held":"FadeTimes","playback":"Button","start":"Beat"}"#.len();

/// The longest line of the pages of Execute: the size of each of the most pages, as the file
/// writes it when a page is not 8 by 8 (A 149).
const PAGES_MOST: usize = "\n  \"pages\": [],".len() + Button::PAGES as usize * "[12,12],".len();

/// The space guaranteed for the buttons: one button for each look, the separators, and
/// the number of pages.
pub const EXECUTE_ROOM: usize =
    Parts::optional_len("execute", LOOKS, LOOKS * BUTTON_MOST) + PAGES_MOST;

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
/// keeps, one speed for each look, and the separators.
pub const CONTROLS_ROOM: usize = Parts::optional_len(
    "controls",
    CONTROLS_MOST + LOOKS,
    CONTROLS_MOST * CONTROL_MOST + LOOKS * SPEED_CELL_MOST,
);

/// The longest line of a priority level: the file has no line for Normal.
const PRIORITY_MOST: usize = r#"{"look":65535,"priority":"High"}"#.len();

/// The space guaranteed for the priority levels: one for each look, and the separators.
pub const PRIORITIES_ROOM: usize = Parts::optional_len("priorities", LOOKS, LOOKS * PRIORITY_MOST);

/// The longest line of a Fade out: the file has no line for 0 s.
const FADE_OUT_MOST: usize = r#"{"look":65535,"seconds":429496.7295}"#.len();

/// The space guaranteed for the Fade outs: one for each look, and the separators.
pub const FADE_OUTS_ROOM: usize = Parts::optional_len("fade_outs", LOOKS, LOOKS * FADE_OUT_MOST);

/// The longest line of a solo group, with its fully escaped name: the file has no line for
/// a look in no solo group.
const SOLO_GROUP_MOST: usize = r#"{"look":65535,"group":""}"#.len() + 6 * Text::MOST;

/// The space guaranteed for the solo groups: one for each look, and the separators.
pub const SOLO_GROUPS_ROOM: usize =
    Parts::optional_len("solo_groups", LOOKS, LOOKS * SOLO_GROUP_MOST);

/// The longest line of an order: the file has no line for Loop.
const CHASE_ORDER_MOST: usize = r#"{"look":65535,"order":"PingPong"}"#.len();

/// The space guaranteed for the orders: one for each look, and the separators.
pub const CHASE_ORDERS_ROOM: usize =
    Parts::optional_len("chase_orders", LOOKS, LOOKS * CHASE_ORDER_MOST);

/// The longest line of a timing: the file has no line for Chase timing.
const TIMING_MOST: usize = r#"{"look":65535,"timing":"Cue"}"#.len();

/// The space guaranteed for the timings: one for each look, and the separators.
pub const TIMINGS_ROOM: usize = Parts::optional_len("timings", LOOKS, LOOKS * TIMING_MOST);

/// The longest line of a Speed: the file has no line for Normal.
const SPEED_MOST: usize = r#"{"look":65535,"speed":"Double"}"#.len();

/// The space guaranteed for the Speeds: one for each look, and the separators.
pub const SPEEDS_ROOM: usize = Parts::optional_len("speeds", LOOKS, LOOKS * SPEED_MOST);

/// The longest line of a Time unit: the file has no line for Seconds.
const TIME_UNIT_MOST: usize = r#"{"look":65535,"unit":"Beats"}"#.len();

/// The space guaranteed for the Time units: one for each look, and the separators.
pub const TIME_UNITS_ROOM: usize = Parts::optional_len("time_units", LOOKS, LOOKS * TIME_UNIT_MOST);

/// The longest line of a colour: the file has no line for the colour of Cue 1.
const COLOUR_MOST: usize =
    r#"{"look":65535,"colour":{"red":65535,"green":65535,"blue":65535}}"#.len();

/// The space guaranteed for the colours: one for each look, and the separators.
pub const COLOURS_ROOM: usize = Parts::optional_len("colours", LOOKS, LOOKS * COLOUR_MOST);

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

/// The space guaranteed beside the look rows: settings, buttons, controls of Execute,
/// priority levels, Fade outs, solo groups, orders, timings, Speeds, Time units, colours, the
/// Default Fade out, the tempo, its source, the stored layouts and the mappings.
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
    + MAPPINGS_ROOM;

/// The space guaranteed for every look row and its line separator, and for the rest of the
/// parts of the looks ([`BESIDE_ROWS_ROOM`]).
pub const LOOKS_ROOM: usize = LOOKS * (ROW_MOST + 6) + BESIDE_ROWS_ROOM;

/// The longest line of an output: DDP to `255.255.255.255:65535`, RGBW, 64 universes.
pub const OUTPUT_MOST: usize = 128;

/// The space guaranteed for the outputs: each output number with the longest line, and
/// the separators. So a change of the outputs never takes the file over its most bytes.
pub const OUTPUTS_ROOM: usize = MAX_OUTPUTS * (OUTPUT_MOST + 6) + 10;

fn fits(patch: &Patch, looks: &mut dyn Iterator<Item = &SavedLook>) -> bool {
    let Some(room) = parts(patch, &[u8::MAX; GROUP_MASTERS])
        .and_then(|parts| LIMIT.most.checked_sub(parts.len()))
    else {
        return false;
    };
    // Most patches have room for all the longest cues without measuring a row.
    if room >= LOOKS * (LOOK_MOST - ROW_MOST) {
        return true;
    }
    // Even four swatches and two fully escaped names fit the guaranteed room of a Wave row.
    looks
        .filter(|look| matches!(look.definition, engine_core::Definition::Cue(_)))
        .try_fold(room, |left, look| {
            left.checked_sub(line(look)?.len().saturating_sub(ROW_MOST))
        })
        .is_some()
}

/// The text of a definition as the file has it, under the key of its mode, indented to sit
/// in the file.
fn encode(maker: &str, model: &str, mode: &Mode) -> Option<Arc<str>> {
    let text = serde_json::to_string_pretty(&Definition { maker, model, mode }).ok()?;
    Some(Arc::from(text.replace('\n', "\n    ")))
}

/// The parts of a file: its lines and its modes' texts, before they are joined.
struct Parts {
    rows: Vec<String>,
    groups: Vec<String>,
    /// The group masters of Playback: the file has no `group_masters` key when there are
    /// none.
    group_masters: Vec<String>,
    /// The colour palettes and the position palettes: the file has no key for a kind
    /// with none.
    colour_palettes: Vec<String>,
    position_palettes: Vec<String>,
    looks: Vec<String>,
    /// The buttons of Execute: the file has no `execute` key when there are none.
    execute: Vec<String>,
    /// The controls of Execute that are not a cue stack: the file has no `controls` key
    /// when there are none.
    controls: Vec<String>,
    /// The priority level of each look that is not Normal: the file has no `priorities`
    /// key when there are none.
    priorities: Vec<String>,
    /// The Fade out of each look that is not 0: the file has no `fade_outs` key when there
    /// are none.
    fade_outs: Vec<String>,
    /// The solo group of each look in a solo group: the file has no `solo_groups` key when
    /// there are none.
    solo_groups: Vec<String>,
    /// The order of each cue stack that is not Loop: the file has no `chase_orders` key
    /// when there are none.
    chase_orders: Vec<String>,
    /// The timing of each cue stack that is not Chase timing: the file has no `timings`
    /// key when there are none.
    timings: Vec<String>,
    /// The Speed of each cue stack that is not Normal: the file has no `speeds` key when
    /// there are none.
    speeds: Vec<String>,
    /// The Time unit of each cue stack that is not Seconds: the file has no `time_units` key
    /// when there are none.
    time_units: Vec<String>,
    /// The colour of each cue stack for which the operator chose one: the file has no
    /// `colours` key when there are none.
    colours: Vec<String>,
    /// The pages of Execute as a line of the file: empty when Execute has only Page 1 with 8 by
    /// 8 cells.
    pages: String,
    /// The Default Fade out as a line of the file: empty when it is 0 s.
    default_fade_out: String,
    /// The tempo as a line of the file: empty when it is 124 beats a minute.
    tempo: String,
    /// The source of the tempo as a line of the file: empty when it is Number.
    tempo_source: String,
    /// The Beat offset as a line of the file: empty when it is 0 ms.
    beat_offset: String,
    /// The switch Start on audio beats as a line of the file: empty when it is off.
    start_on_audio: String,
    /// The BPM range as a line of the file: empty when it is 72 to 144.
    bpm_range: String,
    /// The audio input as a line of the file: empty when the operator selected no input.
    audio_input: String,
    /// The report period of VirtualDJ as a line of the file: empty when it is 10 ms.
    vdj_report_period: String,
    /// The layouts that the operator stored: the file has no `layouts` key when there are
    /// none.
    layouts: Vec<String>,
    /// The mappings of the MIDI controllers: the file has no `mappings` key when there are none.
    mappings: Vec<String>,
    /// The Song list: the file has no `songs` key when there is no song.
    songs: Vec<String>,
    /// The takes: the file has no `takes` key when there is none.
    takes: Vec<String>,
    /// The show of each song: the file has no `song_shows` key when no song has a show.
    song_shows: Vec<String>,
    /// The cue stacks and the hit of each phase label: the file has no `phases` key when no label
    /// has one.
    phases: Vec<String>,
    /// The Mixer's settings, one line: the defaults while only the patch is measured.
    rules: String,
    /// Each different mode, sorted by key.
    modes: Vec<Mode3>,
    outputs: Vec<String>,
}

/// A mode's key, the key as a line of JSON, and its text.
type Mode3 = (String, String, Arc<str>);

impl Parts {
    const fn join_len(count: usize, sum: usize) -> usize {
        if count == 0 {
            2
        } else {
            sum + 6 * (count - 1) + 10
        }
    }

    /// The length of `Self::optional(key, lines)`, without making it.
    const fn optional_len(key: &str, count: usize, sum: usize) -> usize {
        if count == 0 {
            0
        } else {
            key.len() + 8 + Self::join_len(count, sum)
        }
    }

    /// The key `key` with its list `lines` as a line of the file, empty when there are no
    /// lines.
    fn optional(key: &str, lines: &[String]) -> String {
        if lines.is_empty() {
            String::new()
        } else {
            format!("\n  \"{key}\": {},", list(lines, '[', ']'))
        }
    }

    /// The length of the file: the same as `self.text().len()`, without making it.
    fn len(&self) -> usize {
        let base = Self::frame(
            "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "",
            "", "", "", "", "", "", "", "", "", "", "", "",
        )
        .len();
        let optional = |key: &str, lines: &[String]| {
            Self::optional_len(key, lines.len(), lines.iter().map(String::len).sum())
        };
        base + self.rules.len()
            + Self::join_len(
                self.rows.len(),
                self.rows.iter().map(String::len).sum::<usize>(),
            )
            + Self::join_len(
                self.groups.len(),
                self.groups.iter().map(String::len).sum::<usize>(),
            )
            + Self::join_len(
                self.looks.len(),
                self.looks.iter().map(String::len).sum::<usize>(),
            )
            + optional("group_masters", &self.group_masters)
            + optional("colour_palettes", &self.colour_palettes)
            + optional("position_palettes", &self.position_palettes)
            + optional("execute", &self.execute)
            + optional("controls", &self.controls)
            + optional("priorities", &self.priorities)
            + optional("fade_outs", &self.fade_outs)
            + optional("solo_groups", &self.solo_groups)
            + optional("chase_orders", &self.chase_orders)
            + optional("timings", &self.timings)
            + optional("speeds", &self.speeds)
            + optional("time_units", &self.time_units)
            + optional("colours", &self.colours)
            + self.pages.len()
            + self.default_fade_out.len()
            + self.tempo.len()
            + self.tempo_source.len()
            + self.beat_offset.len()
            + self.start_on_audio.len()
            + self.bpm_range.len()
            + self.audio_input.len()
            + self.vdj_report_period.len()
            + optional("layouts", &self.layouts)
            + optional("mappings", &self.mappings)
            + optional("songs", &self.songs)
            + optional("takes", &self.takes)
            + optional("song_shows", &self.song_shows)
            + optional("phases", &self.phases)
            + Self::join_len(
                self.modes.len(),
                self.modes
                    .iter()
                    .map(|(_, k, t)| k.len() + 2 + t.len())
                    .sum::<usize>(),
            )
            + Self::join_len(
                self.outputs.len(),
                self.outputs.iter().map(String::len).sum::<usize>(),
            )
    }

    /// The text of the file. `masters`, `palettes`, `positions`, `execute`, `controls`, `priorities`,
    /// `fade_outs`, `solo_groups`, `chase_orders`, `timings`, `speeds`, `time_units`, `colours`, `layouts`, `mappings`, `songs`, `takes`, `song_shows` and `phases` are lines of [`Self::optional`], and `pages`, `default_fade_out`, `tempo`, `tempo_source`, `beat_offset`, `start_on_audio`, `bpm_range`, `audio_input` and `vdj_report_period` are
    /// each empty or a line.
    #[expect(
        clippy::too_many_arguments,
        reason = "one argument for each key of the file"
    )]
    fn frame(
        patch: &str,
        groups: &str,
        masters: &str,
        palettes: &str,
        positions: &str,
        looks: &str,
        execute: &str,
        controls: &str,
        priorities: &str,
        fade_outs: &str,
        solo_groups: &str,
        chase_orders: &str,
        timings: &str,
        speeds: &str,
        time_units: &str,
        colours: &str,
        pages: &str,
        default_fade_out: &str,
        tempo: &str,
        tempo_source: &str,
        beat_offset: &str,
        start_on_audio: &str,
        bpm_range: &str,
        audio_input: &str,
        vdj_report_period: &str,
        layouts: &str,
        mappings: &str,
        songs: &str,
        takes: &str,
        song_shows: &str,
        phases: &str,
        rules: &str,
        modes: &str,
        outputs: &str,
    ) -> String {
        format!(
            "{{\n  \"version\": {VERSION},\n  \"patch\": {patch},\n  \"groups\": {groups},{masters}{palettes}{positions}\n  \"looks\": {looks},{execute}{controls}{priorities}{fade_outs}{solo_groups}{chase_orders}{timings}{speeds}{time_units}{colours}{pages}{default_fade_out}{tempo}{tempo_source}{beat_offset}{start_on_audio}{bpm_range}{audio_input}{vdj_report_period}{layouts}{mappings}{songs}{takes}{song_shows}{phases}\n  \"rules\": {rules},\n  \"modes\": {modes},\n  \"outputs\": {outputs}\n}}\n",
        )
    }

    fn text(&self) -> String {
        let modes: Vec<String> = self
            .modes
            .iter()
            .map(|(_, k, t)| format!("{k}: {t}"))
            .collect();
        Self::frame(
            &list(&self.rows, '[', ']'),
            &list(&self.groups, '[', ']'),
            &Self::optional("group_masters", &self.group_masters),
            &Self::optional("colour_palettes", &self.colour_palettes),
            &Self::optional("position_palettes", &self.position_palettes),
            &list(&self.looks, '[', ']'),
            &Self::optional("execute", &self.execute),
            &Self::optional("controls", &self.controls),
            &Self::optional("priorities", &self.priorities),
            &Self::optional("fade_outs", &self.fade_outs),
            &Self::optional("solo_groups", &self.solo_groups),
            &Self::optional("chase_orders", &self.chase_orders),
            &Self::optional("timings", &self.timings),
            &Self::optional("speeds", &self.speeds),
            &Self::optional("time_units", &self.time_units),
            &Self::optional("colours", &self.colours),
            &self.pages,
            &self.default_fade_out,
            &self.tempo,
            &self.tempo_source,
            &self.beat_offset,
            &self.start_on_audio,
            &self.bpm_range,
            &self.audio_input,
            &self.vdj_report_period,
            &Self::optional("layouts", &self.layouts),
            &Self::optional("mappings", &self.mappings),
            &Self::optional("songs", &self.songs),
            &Self::optional("takes", &self.takes),
            &Self::optional("song_shows", &self.song_shows),
            &Self::optional("phases", &self.phases),
            &self.rules,
            &list(&modes, '{', '}'),
            &list(&self.outputs, '[', ']'),
        )
    }
}

/// The text of `patch`, `looks` and `outputs`: its fixtures, their modes, its groups, the
/// saved looks, the buttons of Execute and the outputs in the order given. `None` when it would be over
/// [`MOST_BYTES`]: that file would not open.
pub fn write(patch: &Patch, looks: &Looks, outputs: &[SavedOutput]) -> Option<String> {
    write_with_masters(patch, looks, outputs, &[u8::MAX; GROUP_MASTERS], &[])
}

/// [`write`], with the level of each group master of `patch`, by slot, and the Song list. A
/// level takes 3 digits at most: the room that [`LIMIT`] keeps for the group masters is the
/// room of every level.
pub fn write_with_masters(
    patch: &Patch,
    looks: &Looks,
    outputs: &[SavedOutput],
    levels: &[u8; GROUP_MASTERS],
    songs: &[Song],
) -> Option<String> {
    let mut parts = parts(patch, levels)?;
    parts.looks = looks.rows().map(line).collect::<Option<Vec<_>>>()?;
    parts.execute = looks
        .buttons()
        .map(|button| line(&button))
        .collect::<Option<Vec<_>>>()?;
    parts.controls = looks
        .controls()
        .map(|control| line(&control))
        .collect::<Option<Vec<_>>>()?;
    parts.priorities = looks
        .priorities()
        .filter(|row| row.priority != PriorityLevel::Normal)
        .map(|row| line(&row))
        .collect::<Option<Vec<_>>>()?;
    parts.fade_outs = looks
        .fade_outs()
        .filter(|row| row.seconds != Real::default())
        .map(|row| line(&row))
        .collect::<Option<Vec<_>>>()?;
    parts.solo_groups = looks
        .solo_groups()
        .map(|row| line(&row))
        .collect::<Option<Vec<_>>>()?;
    parts.chase_orders = looks
        .chase_orders()
        .filter(|row| row.order != ChaseOrder::Loop)
        .map(|row| line(&row))
        .collect::<Option<Vec<_>>>()?;
    parts.timings = looks
        .timings()
        .filter(|row| row.timing != StackTiming::Chase)
        .map(|row| line(&row))
        .collect::<Option<Vec<_>>>()?;
    parts.speeds = looks
        .speeds()
        .filter(|row| row.speed != Speed::Normal)
        .map(|row| line(&row))
        .collect::<Option<Vec<_>>>()?;
    parts.time_units = looks
        .time_units()
        .filter(|row| row.unit != TimeUnit::Seconds)
        .map(|row| line(&row))
        .collect::<Option<Vec<_>>>()?;
    parts.colours = looks
        .colours(patch)
        .filter(|row| row.set)
        .map(|LookColour { look, colour, .. }| line(&ColourRow { look, colour }))
        .collect::<Option<Vec<_>>>()?;
    let pages: Vec<ExecutePage> = looks.execute_pages().collect();
    if pages.iter().any(|page| *page != ExecutePage::default()) {
        parts.pages = format!("\n  \"pages\": {},", line(&pages)?);
    } else if pages.len() > 1 {
        parts.pages = format!("\n  \"pages\": {},", pages.len());
    }
    let default_fade_out = looks.default_fade_out();
    if default_fade_out != Real::default() {
        parts.default_fade_out = format!("\n  \"default_fade_out\": {},", line(&default_fade_out)?);
    }
    let tempo = looks.tempo();
    if tempo != Bpm::default() {
        parts.tempo = format!("\n  \"tempo\": {},", line(&tempo)?);
    }
    let tempo_source = looks.tempo_source();
    if tempo_source != TempoSource::default() {
        parts.tempo_source = format!("\n  \"tempo_source\": {},", line(&tempo_source)?);
    }
    let beat_offset = looks.beat_offset();
    if beat_offset != BeatOffset::default() {
        parts.beat_offset = format!("\n  \"beat_offset\": {},", line(&beat_offset)?);
    }
    if looks.start_on_audio() {
        parts.start_on_audio = String::from("\n  \"start_on_audio\": true,");
    }
    let bpm_range = looks.bpm_range();
    if bpm_range != BpmRange::default() {
        parts.bpm_range = format!("\n  \"bpm_range\": {},", line(&bpm_range)?);
    }
    if let Some(audio_input) = looks.audio_input() {
        parts.audio_input = format!("\n  \"audio_input\": {},", line(&audio_input)?);
    }
    let vdj_report_period = looks.vdj_report_period();
    if vdj_report_period != ReportPeriod::default() {
        parts.vdj_report_period =
            format!("\n  \"vdj_report_period\": {},", line(&vdj_report_period)?);
    }
    parts.layouts = looks
        .layouts()
        .map(|row| line(&row))
        .collect::<Option<Vec<_>>>()?;
    parts.mappings = looks
        .mappings()
        .map(|row| line(&row))
        .collect::<Option<Vec<_>>>()?;
    parts.songs = songs
        .iter()
        .map(|song| line(&SongRow::of(song)))
        .collect::<Option<Vec<_>>>()?;
    parts.takes = looks
        .takes()
        .map(|(number, take)| line(&TakeRow::of(number, take)))
        .collect::<Option<Vec<_>>>()?;
    parts.song_shows = looks
        .song_shows()
        .map(|(song, show)| line(&SongShowRow::of(song, show)))
        .collect::<Option<Vec<_>>>()?;
    parts.phases = looks
        .phases()
        .map(|row| line(&PhaseRow::from(row)))
        .collect::<Option<Vec<_>>>()?;
    parts.outputs = outputs
        .iter()
        .map(|output| line(&OutputRow::of(output)))
        .collect::<Option<Vec<_>>>()?;
    parts.rules = line(&looks.rules())?;
    (parts.len() <= MOST_BYTES).then(|| parts.text())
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
            options: fixture.options,
        })?);
    }
    let groups = patch
        .groups()
        .iter()
        .map(|g| {
            line(&Group {
                name: g.name,
                members: g.members,
                grid: (!g.grid.is_list()).then_some(g.grid),
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let group_masters = (patch.group_masters(levels).iter())
        .map(line)
        .collect::<Option<Vec<_>>>()?;
    let colour_palettes = patch
        .palettes()
        .iter()
        .map(|p| {
            line(&ColourPalette {
                name: p.name,
                colour: p.colour,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let position_palettes = patch
        .position_heads()
        .into_iter()
        .map(|(name, heads)| {
            line(&PositionPalette {
                name,
                heads: heads
                    .into_iter()
                    .map(|(light, at)| Head {
                        light,
                        pan: at.pan,
                        tilt: at.tilt,
                    })
                    .collect(),
            })
        })
        .collect::<Option<Vec<_>>>()?;
    modes.sort_unstable_by(|(a, ..), (b, ..)| a.cmp(b));
    Some(Parts {
        rows,
        groups,
        group_masters,
        colour_palettes,
        position_palettes,
        looks: Vec::new(),
        execute: Vec::new(),
        controls: Vec::new(),
        priorities: Vec::new(),
        fade_outs: Vec::new(),
        solo_groups: Vec::new(),
        chase_orders: Vec::new(),
        timings: Vec::new(),
        speeds: Vec::new(),
        time_units: Vec::new(),
        colours: Vec::new(),
        pages: String::new(),
        default_fade_out: String::new(),
        tempo: String::new(),
        tempo_source: String::new(),
        beat_offset: String::new(),
        start_on_audio: String::new(),
        bpm_range: String::new(),
        audio_input: String::new(),
        vdj_report_period: String::new(),
        layouts: Vec::new(),
        mappings: Vec::new(),
        songs: Vec::new(),
        takes: Vec::new(),
        song_shows: Vec::new(),
        phases: Vec::new(),
        rules: line(&MixRules::default())?,
        modes,
        outputs: Vec::new(),
    })
}

/// The patch, the looks and the outputs of `text`: `empty` with the file's fixtures and
/// groups, the file's looks and buttons, each checked as the engine checks a look it saves and a
/// button it moves, and the file's outputs
/// in file order, or why not. Two looks of one number that are not the rows of one cue
/// stack: `LookTaken`. Two outputs of one
/// number: `Broken`. `empty`
/// is the engine's patch with nothing in it, so the file is checked against its
/// universes and lights. A file whose patch would be written back over [`MOST_BYTES`]
/// (one with less space in it than this engine writes) is too big too: it could not be
/// saved.
pub fn read(text: &str, empty: &Patch) -> Result<(Patch, Looks, Vec<SavedOutput>), Unopened> {
    read_with_masters(text, empty).map(|shown| (shown.patch, shown.looks, shown.outputs))
}

/// What a show file holds, as [`read_with_masters`] reads it.
pub struct Shown {
    pub patch: Patch,
    pub looks: Looks,
    pub outputs: Vec<SavedOutput>,
    /// The level of each group master of the patch, by slot: full where the patch has none.
    pub group_masters: [u8; GROUP_MASTERS],
    /// The Song list, in the order of the file: empty for a file with no `songs` key.
    pub songs: Vec<Song>,
}

/// [`read`], with the level of each group master of the patch, by slot, and the Song list.
pub fn read_with_masters(text: &str, empty: &Patch) -> Result<Shown, Unopened> {
    let too_big = Unopened::TooBig {
        most: u32::try_from(MOST_BYTES).unwrap_or(u32::MAX),
    };
    if text.len() > MOST_BYTES {
        return Err(too_big);
    }
    let Counts { looks: look_count } = serde_json::from_str(text).map_err(broken)?;
    if look_count > LOOKS {
        return Err(Unopened::Refused {
            reason: Refusal::TooManyLooks { most: LOOKS as u16 },
        });
    }
    let File {
        version: (),
        patch,
        groups,
        group_masters,
        colour_palettes,
        position_palettes,
        looks: saved,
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
        mappings,
        songs,
        takes,
        song_shows,
        phases,
        rules,
        modes,
        outputs,
    } = serde_json::from_str(text).map_err(broken)?;
    let placed = patch
        .into_iter()
        .map(|row| {
            let definition = modes.get(&row.mode).ok_or(Unopened::Refused {
                reason: Refusal::NoSuchMode,
            })?;
            Ok(Placed {
                fixture: row.fixture,
                name: row.name.as_str().to_string(),
                maker: definition.maker.as_str().to_string(),
                model: definition.model.as_str().to_string(),
                mode: definition.mode.clone(),
                at: row.at,
                first: row.first,
                options: row.options,
            })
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
        let set = PatchCommand::SetColourPalette {
            name: palette.name,
            colour: palette.colour,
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
                (
                    head.light,
                    Position {
                        pan: head.pan,
                        tilt: head.tilt,
                    },
                )
            })
            .collect();
        patch = patch
            .restored_position_palette(palette.name.as_str(), &heads)
            .map_err(|reason| Unopened::Refused { reason })?;
    }
    let looks = Looks::restore(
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
        Unrestored::Taken(look) => Unopened::LookTaken { look },
        Unrestored::Refused(reason) => Unopened::Refused { reason },
    })?;
    let looks = looks
        .with_bpm_range(bpm_range)
        .with_audio_input(audio_input)
        .with_vdj_report_period(vdj_report_period);
    let looks = colours
        .into_iter()
        .try_fold(looks, |looks, row| {
            looks.with_colour(row.look, Some(row.colour))
        })
        .and_then(|looks| {
            time_units.into_iter().try_fold(looks, |looks, row| {
                looks.with_time_unit(row.look, row.unit, &patch)
            })
        })
        .and_then(|looks| {
            mappings
                .into_iter()
                .try_fold(looks, |looks, row| looks.with_mapping(row, &patch))
        })
        .and_then(|looks| looks.with_takes(takes.into_iter().map(TakeIn::take)))
        .and_then(|looks| {
            looks.with_song_shows(song_shows.into_iter().map(SongShowIn::show), &patch)
        })
        .and_then(|looks| looks.with_phases(phases.into_iter().map(PhaseRow::stacks), &patch))
        .map_err(|reason| Unopened::Refused { reason })?;
    let songs: Vec<Song> = songs.into_iter().map(Song::from).collect();
    write_with_masters(&patch, &looks, &outputs, &levels, &songs)
        .map(|_| Shown {
            patch,
            looks,
            outputs,
            group_masters: levels,
            songs,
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
    pub universes: RunNumbers,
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
    universes: Universes,
}

#[derive(Serialize)]
struct Universes {
    first: u16,
    count: u16,
}

impl<'a> OutputRow<'a> {
    fn of(output: &'a SavedOutput) -> Self {
        Self {
            id: output.id.slot() + 1,
            kind: &output.kind,
            rate: output.rate,
            universes: Universes {
                first: output.universes.first,
                count: output.universes.count,
            },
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

/// A colour palette as the file has it: its one general colour (M8).
#[derive(Serialize)]
struct ColourPalette<'a> {
    name: &'a str,
    colour: Rgb,
}

/// A position palette as the file has it: the position of each light that it holds (M8).
#[derive(Serialize)]
struct PositionPalette<'a> {
    name: &'a str,
    heads: Vec<Head>,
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

/// Count the looks before reading them. All other fields are skipped during this pass,
/// so an oversized look list never materializes a typed project.
#[derive(Deserialize)]
struct Counts {
    #[serde(deserialize_with = "count_looks")]
    looks: usize,
}

fn count_looks<'de, D: Deserializer<'de>>(d: D) -> Result<usize, D::Error> {
    struct Count;
    impl<'de> Visitor<'de> for Count {
        type Value = usize;
        fn expecting(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
            f.write_str("an array of saved looks")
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

/// The whole file as it is read, each look an `L`. A key it does not know: the file is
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
    looks: Vec<SavedLook>,
    #[serde(default)]
    execute: Vec<Button>,
    #[serde(default)]
    controls: Vec<ExecuteControl>,
    #[serde(default)]
    priorities: Vec<LookPriority>,
    #[serde(default)]
    fade_outs: Vec<LookFadeOut>,
    #[serde(default)]
    solo_groups: Vec<LookSoloGroup>,
    #[serde(default)]
    chase_orders: Vec<LookChaseOrder>,
    #[serde(default)]
    timings: Vec<LookTiming>,
    #[serde(default)]
    speeds: Vec<LookSpeed>,
    #[serde(default)]
    time_units: Vec<LookTimeUnit>,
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

fn check_version<'de, D: Deserializer<'de>>(d: D) -> Result<(), D::Error> {
    match u32::deserialize(d)? {
        VERSION => Ok(()),
        _ => Err(serde::de::Error::custom("unsupported show file version")),
    }
}

/// The colour that the operator chose for a cue stack, as the file has it (A 242).
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct ColourRow {
    look: u16,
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
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PositionPaletteIn {
    name: Text,
    heads: Vec<Head>,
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

/// `value` as JSON on one line.
fn line<T: Serialize + ?Sized>(value: &T) -> Option<String> {
    serde_json::to_string(value).ok()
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
