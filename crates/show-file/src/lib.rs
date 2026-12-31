//! The show file: the patch, the groups, the palettes, the saved cue stacks, the Mixer's settings and the outputs as JSON text, and back. A calculation: the
//! engine process reads and writes the file (`engine-server`).
//!
//! ```text
//! patch + show --write--> text
//! text + an empty patch --read--> the patch with its fixtures and groups, the show | Unopened
//! ```
//!
//! What the text looks like. One line per fixture and per group, so moving one fixture
//! changes one line. Each mode is kept whole, with what each channel declares, so a show
//! opens without the library and lowers like the show that was saved.
//!
//! ```text
//! {
//!   "version": 2,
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
//!   "things": [
//!     {"id":1,"is":{"Stack":{"name":"Cue stack 1","priority":"High","fade_out":2.5,"solo_group":"Front","order":"PingPong","speed":"Double","unit":"Beats","colour":null}}},
//!     {"id":7,"is":{"Cue":{"stack":1,"name":"Drop","fade_in":1.5,"hold":1,"values":{"rows":[{"on":[{"kind":"Fixture","id":1}],"what":{"Colour":{"red":100,"green":0,"blue":0}}}]}}}}
//!   ],
//!   "order": {"Cue":[7]},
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
//! | `version` | the show file format number. The desk opens versions 1 and 2, and older files without this key (A 188). It writes version 2 |
//! | `patch` | each fixture by number: its name, its mode (a key of `modes`), where, its first light, and its options when they are not the default |
//! | `groups` | in the order they were made, each member a light or a fixture, and the grid when it is not a list: its columns, its rows and the cell of each member |
//! | `group_masters` | the group masters of Masters in the order they were added, each with its group and its level from 0 to 255 (A 37). Only when there is one |
//! | `types` | the fixture types that the operator made, each with its name and what each of its channels does. Only when there is one |
//! | `colour_palettes` | in the order they were made, each with its one general colour (M8), and in `parts` the value of each control that is a part of the colour (ALL-FADERS). Only when there is one |
//! | `position_palettes` | in the order they were made, each with the position of each light that it holds, by light number (M8), and with `look`, where they look in the room. Only when there is one |
//! | `looks` | the cues of a file of before `things`, and never written: one row for each cue, those of one cue stack one after the other, Cue 1 first, each with the number and the name of the cue stack in `look` and `name`. A cue holds an entry for each run of lights with the same values, in real units, and the slot of each gobo wheel in `gobos`. It holds a group entry in `groups` for each group that it refers to, with the name of the group in `group` and its values: no `groups` when there is none (M6). It also holds its Fade in in seconds in `fade_in`: 0 when there is none, its Hold in seconds in `hold`: 1 when there is none (A 49), and its note in `note`: empty when there is none (A 57). A cue that refers to a cue stack holds no entries, and the number of that cue stack in `refers_to` (A 60). The file holds at most `CUES` rows |
//! | `things` | each thing with its `id` and its record, by kind and id: the cue stacks, the cues, the controllers, the outputs, the pages, and the cells with what is on the pages. The number of a cue stack is its id. The `values` of a cue are its rows and its FX, by fixture and by group, and its Fade in, its Hold and the cue stacks that it contains are fields of the record. A field that is not there has the value of a new thing. At most `CUES` cues. Only when there is one |
//! | `order` | the ids of the cues of all cue stacks in `Cue`, in their order. Only when there is one |
//! | `next_ids` | the id of the next new thing of a kind, so that no new thing gets the id of a removed one. Only for a kind whose last thing was removed |
//! | `execute`, `controls`, `pages` | only in a file of before the pages were things, and never written: the button of each cue stack, the controls that are no cue stack, and the pages. They are read as `Page` and `Cell` of `things` when it has no page. The pages get the ids 1, 2, 3 .. in their order, and the cells first those of `execute`, then those of `controls` |
//! | `priorities`, `fade_outs`, `solo_groups`, `chase_orders`, `timings`, `speeds`, `time_units`, `colours` | only in a file of version 1: one setting of each cue stack that has another value than a new one, by cue stack |
//! | `default_fade_out` | the Default Fade out in seconds: the Fade out of each new cue stack (M21, A 41). Only when it is not 0 |
//! | `tempo` | the tempo in beats a minute, from 30 to 300, that the operator typed or tapped: the clock follows it after Open (Q30, Q33). Only when it is not 124 |
//! | `tempo_source` | the source of the tempo that the operator selected: `"Audio"` or `"VirtualDJ"`. The clock follows it after Open (M29). Only when it is not `"Number"` |
//! | `beat_offset` | the Beat offset of the source Audio in ms, from -200 to 200: a positive value moves the beats of the Tempo source Audio later. The clock follows it after Open. Only when it is not 0 |
//! | `start_on_audio` | the switch Start on audio beats: `true` when a button with Start Beat or Bar waits for the next beat or bar of Audio while the source is Audio. The clock follows it after Open. Only when it is `true` |
//! | `bpm_range` | the BPM range of the source Audio: `"From100To200"` for 100 to 200, which doubles a tempo of Audio below 100 BPM. The clock follows it after Open. Only when it is not `"From72To144"`, 72 to 144 |
//! | `audio_input` | the name of the audio input that the operator selected, of at most 128 bytes. The desk hears it after Open, when it finds a device with that name. Only when the operator selected one |
//! | `vdj_report_period` | the time between two reports of a deck that the desk asks VirtualDJ for, in ms from 1 to 1000. Only when it is not 10 |
//! | `layouts` | the layouts that the operator stored, in the order of storing, and the layouts of the desk that the operator stored in place (A 86), each with its name, its columns, its rows and its regions: a region holds a view and its place `[column, row, columns, rows]` (A 72, A 78). A layout with a list of `views` and no regions opens: it has 12 columns and 8 rows, and each view gets a region (A 78). A name of a built-in layout holds the regions that the operator stored for that layout (A 86). Only when there is one |
//! | `room` | the room of the Visualizer (VISUALIZER-ROOM): its left, right, back and front side and its height in mm, the haze of the picture in percent, each wall and booth by number, with its middle, its angle in tenths of a degree and its width, height and depth, and each truss by number, with its height and its Z. Only when the operator changed it. It has no `size` while the size follows the patch |
//! | `places` | the place of each fixture that the operator moved in the room, by fixture: its mounting point as X, Y and Z in mm, and its angles around X, Y and Z in tenths of a degree. A fixture with no row has its start place |
//! | `strips` | the real form of each LED strip and panel that has one, by fixture: the segments of a row, the rows, the length and the width of a row and the distance between rows in mm, where the first segment is, and if each second row goes back. All rows together have at most as many segments as a patch has lights |
//! | `mappings` | what the operator gave the controls of the MIDI controllers with Learn (Q37), each with the id of its controller in `things`, the name of its control, with Shift or without, and its settings: `null` when the MIDI profile, or the function for `colour`, decides. Only when there is one |
//! | `phases` | what the show file has for the phases of each song (SONG-SHOW), one entry for each phase label at most: the label in `label` (`"Intro"`, `"Buildup"`, `"Drop"`, `"Breakdown"` or `"Outro"`), the cue stacks that run through the phase in `cue_stacks`, and the cue stacks of the hit in `hit`, each by its number, a later one above an earlier one. A cue stack that is no cue stack makes the file not open. No `hit` is no hit. Only when a label has a cue stack or a hit. |
//! | `takes` | what the operator did while a song ran (RECORD-LIVE), one entry for each take: its number in `take`, its name, its `things`, its `actions`, and in `recorded` the time of its last pass in ms after 1970. A thing is `{"Stack": {"look": ..., "name": ...}}` for a cue stack, with no `look` when it is not in the show, `{"GroupMaster": ...}` with the name of the group, `"Grand Master"`, `"Blackout"`, `{"Palette": {"kind": ..., "name": ..., "target": ...}}` for a palette of the kind `"Colour"` or `"Position"` on the lights of `target`, `{"Programmer": {"target": ..., "property": ...}}` for the values of the programmer, or `"All"` for Release all. `target` is `{"Group": {"group": ...}}`, `{"Fixture": {"fixture": ...}}`, `{"Light": {"light": ...}}` or `{"Members": {"members": [...]}}` with a list of the last two. With no `target` it is each light, and with no `property` each property. An action has its song time in ms in `at`, the place of its thing in `thing`, counted from 0, and what the operator did in `did`: `{"On": {"age": ..., "cues": ..., "level": ..., "full": ...}}`, `{"Off": {"at_once": ...}}`, `{"Held": {"length": ..., "full": ..., "at_once": ...}}`, `{"Line": [[..., ...]]}`, `{"Go": {"row": ...}}`, `{"Back": {"row": ...}}`, `{"Apply": {"fade": ...}}`, `{"Values": [[..., ...]]}`, `"Release"` or `"Release all"`. `Values` has the values that the programmer held, each up to the next one: its time in ms after `at`, 0 for the first one, and the value as a command has it, for example `{"Intensity": 32768}`. `fade` is the Fade of the palette in ms. A `Line` is the level of a fader: each point has its time in ms after `at`, 0 for the first one, and its level from 0 to 255. `age` is the time in ms that the cue stack played before, `cues` the cue of each row of Go and Back and `level` the level of its fader at that time, `row` the row of Go and Back, counted from 0 as the cues, `full` the time in ms after the action at which its Fade in ends, and `length` the time in ms that the operator held it. `age`, `cues`, `level`, `row`, `full`, `fade` and `at_once` only when there is one. Only when there is a take. |
//! | `late_takes` | what Record live stored for the files whose song the desk did not know yet, one entry for each file: its path in `file`, and in `passes` each run of its song, with its `start` and its `end` in ms, whether the song `jumped` at the end, and its `things`, `actions` and `recorded` as in `takes`. The song gets its take when the desk knows it |
//! | `song_shows` | what the show has for each song (SONG-PLAY-RUN, A 168, SONG-SHOW): the audio hash of the song in `song`, as in `songs`, and its cues in `cues`, in the order of their numbers, each with its song time in ms in `time` and the cue in `cue`, as a row of `looks` holds it. A cue has its own values, or `refers_to` with the number of a cue stack, and it plays for `length` ms. `phase` is the phase that the cue belongs to, `{"label": ..., "number": ..., "offset": ...}`: the cue plays `offset` ms after its start, also when the phase moves, and at `time` when `pinned` is `true` or the phase is not there. A cue with its own values and no `length` holds until the next such cue. `length`, `phase` and `pinned` only when there is one. `stacks` has what This song has for the phases, one entry for each `of` at most: `of` is `"Whole"` for the full song, `{"Each": {"label": ...}}` for each phase with the label or `{"One": {"label": ..., "number": ...}}` for one phase, counted from 1 among the phases with the label. `cue_stacks` and `hit` are as in `phases`, but an empty `hit` is no hit, and no `hit` or `null` leaves the hit of a wider `of` or of `phases`. With `instead` `true` the cue stacks of `phases` do not play there. `grid` is the beat grid that the operator selected for the song: `"Bossylights"`, `"Musicky"`, `"VirtualDj"`, `"Analysis"` or `"Tag"`. `corrections` has the corrections of the phases of the song that Save did not write (PHASE-SAVE), each with `start` and `end` in ms from the start of the song and its `label`: a later one wins. `changed` is `true` when the analysis in its time was another one than at its Save (PHASE-PROJECT), and it is only there then. An empty list says that the operator took all corrections away and did not save, and with no `corrections` the saved ones count. `saved_phases` says where each phase of the last Save is in these corrections, so that Discard gives it its cue stacks back: `{"Is": {"of": ..., "now": ...}}` with the phase of the last Save in `of` and the phase that it is now in `now`, or `{"Gone": ...}` with an entry as in `stacks` for a phase that is not there now. `takes` has the numbers of the takes of the song (RECORD-LIVE), and `plays` the one that plays. `stacks`, `grid`, `corrections`, `saved_phases`, `takes` and `plays` only when there is one. One entry for each song at most. A file with no `song_shows` key opens with no show. Only when there is one |
//! | `songs` | the Song list in the order of adding (SONG-ADD-FOLDER): for each song its file path (a recording has no file and no `path`), its audio hash as 64 lowercase hex characters, its title, its length in ms (0 when the file has no `length`) and its beat grids in `grids`: an object with the keys `virtualdj`, `analysis` and `tag`, each `null` or missing, or a beat grid `{"bar_1_ms": ..., "period_ms": ...}`, the time of bar 1 in ms from the start of the song and the time between 2 beats in ms, more than 0 (SONG-GRID-SHAPE, A 187). A song with no beat grid has no `grids`. A song with the old key `beats`, a list of beat times, opens with no beat grid. A file with no `songs` key opens with no song. Only when there is one. |
//! | `rules` | the Mixer's setting. A file that has the old key `brightness` opens: the desk ignores it, and the highest intensity wins |
//! | `modes` | each mode a fixture is patched in, with its maker and model, by key. A show that opens takes the data of the library where it fits ([`read_with_masters`]), and the next save writes that |
//! | `outputs` | only in an old file: each output as `SetOutput` sets it, with its rate. A new file has the outputs in `things` |
//! | `screens` | each screen that a client stored, with its `id`, its `name` and its `data`, a text that the engine never reads: one entry for each id. Only when there is one. |
//! | `waiting` | each change that waits until the operator accepts or rejects it: the thing in `of`, its `name` before the change, whether it is `removed`, what `used` it, and in `was` and `now` what the change changed, before it and after it. Both have the keys of this table, their fixtures name the modes of `modes`, and `cues` has the order of the cues of each cue stack. Only when there is one |
//!
//! Reading checks what the commands check: a fixture is placed as patch places it, a
//! group is set as set group sets it, a colour palette as set colour palette sets it, and
//! each light of a position palette is patched. A cue refers to a palette by its number. A file that fails a check is not read at all.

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
use core::num::{NonZeroU16, NonZeroU32};
use cue_stacks::{
    Action, Correction, DraftPhase, Pass, PhaseStacks, Screens, Show, SongCue, SongShow,
    SongStacks, Take, Thing, Used, Waiting, Waits,
};
use engine_core::room::{self, Place, Room, RoomSize, Strip};
use engine_core::{
    BeatGrids, BeatOffset, Bpm, BpmRange, Button, Changed, ChannelNumbers, Controls, Cue, CuePhase,
    ExecuteControl, ExecutePage, FixtureOptions, Grid, GridCell, Home, MadeChannel, MadeChannels,
    Mapping, MappingAction, Member, Members, MixRules, OtherEnd, OutputKind, OutputNumber,
    PatchCommand, PhaseLabel, Position, Press, Rate, ReadyLed, Real, Refusal, ReportPeriod, Rgb,
    RunningLed, SavedCue, SavedTiming, SelectedGrid, SongScope, StackChaseOrder, StackFadeOut,
    StackPriority, StackSoloGroup, StackSpeed, StackTimeUnit, StackTiming, StoredLayout,
    TempoSource, Text, UniverseSet, Unopened, Wiring,
};
use fixture_library::{Fixture, Mode};
use rig::room::Venue;
use rig::{Patch, Placed, Unplaced};
use serde::de::{IgnoredAny, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use show::{Contained, Input, Next, Record, Stack};

const VERSION: u32 = 2;

/// The text of a definition as the file has it, under the key of its mode, indented to sit
/// in the file.
fn encode(definition: &Definition<'_>) -> Option<String> {
    let text = serde_json::to_string_pretty(definition).ok()?;
    Some(text.replace('\n', "\n    "))
}

/// The parts of a file: each key and its value, in the order of the file, before they are joined.
struct Parts(Vec<(&'static str, String)>);

impl Parts {
    /// The key `key` with a line for each of `rows`, also with none.
    fn always<T: Serialize>(
        &mut self,
        key: &'static str,
        rows: impl IntoIterator<Item = T>,
    ) -> Option<()> {
        let lines = (rows.into_iter())
            .map(|row| line(&row))
            .collect::<Option<Vec<_>>>()?;
        self.0.push((key, list(&lines, '[', ']')));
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
        self.0.push((key, line(value)?));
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

    fn text(&self) -> String {
        let keys: String = (self.0.iter())
            .map(|(key, value)| format!(",\n  \"{key}\": {value}"))
            .collect();
        Self::frame(&keys)
    }
}

/// The text of `patch` and `show`: its fixtures, their modes, its groups, the
/// things of the show. `None` when a value has no
/// JSON.
pub fn write(patch: &Patch, show: &Show) -> Option<String> {
    write_with_masters(patch, show, &[], &[], &[], &Waiting::new())
}

/// [`write`], with the level of each group master of `patch`, by slot, the Song list, what Record live has for
/// files whose song the desk does not know, and the changes that wait until the operator accepts or rejects
/// them.
pub fn write_with_masters(
    patch: &Patch,
    show: &Show,
    levels: &[u8],
    songs: &[Song],
    late_takes: &[LateTake],
    waiting: &Waiting,
) -> Option<String> {
    let mut modes = Vec::new();
    let mut parts = patch_parts(patch, levels, &mut modes)?;
    show_parts(&mut parts, show, songs, patch.next_group())?;
    let waiting = (waiting.iter())
        .map(|(of, waits)| waiting_row(of, waits, &mut modes))
        .collect::<Option<Vec<_>>>()?;
    parts.0.push(("modes", modes_text(modes)?));
    parts.rows("screens", show.screens().iter())?;
    parts.rows("late_takes", late_takes)?;
    if !waiting.is_empty() {
        parts.0.push(("waiting", list(&waiting, '[', ']')));
    }
    Some(parts.text())
}

/// The change `waits` of the thing `of`, which waits, on its line of the file. Its modes go into `modes`, so
/// the file has each mode 1 time.
fn waiting_row<'a>(of: &Changed, waits: &'a Waits, modes: &mut Modes<'a>) -> Option<String> {
    let mut version = |place: usize| {
        let mut parts = match waits.patch.as_ref().and_then(|patch| patch.get(place)) {
            Some(patch) => patch_parts(patch, &[], modes)?,
            None => Parts(["patch", "groups"].map(|key| (key, "[]".into())).into()),
        };
        let show = waits.show.get(place)?;
        show_parts(&mut parts, show, &[], None)?;
        parts.changed("cues", show.things().cue_lists())?;
        parts.0.push(("modes", "{}".into()));
        parts.rows("screens", show.screens().iter())?;
        // without the line ends between its keys and its rows: a text never has one
        Some(parts.text().replace('\n', ""))
    };
    let (was, now) = (version(0)?, version(1)?);
    Some(format!(
        r#"{{"of":{},"name":{},"removed":{},"used":{},"was":{was},"now":{now}}}"#,
        serde_json::to_string(of).ok()?,
        line(&waits.name)?,
        waits.removed,
        line(&waits.used)?,
    ))
}

/// The parts of `show` and of the Song list, all but the screens.
/// `next_group`: the id of the next new group, when no group tells it.
fn show_parts(
    parts: &mut Parts,
    show: &Show,
    songs: &[Song],
    next_group: Option<u32>,
) -> Option<()> {
    // each thing has the form of a message, and not the old key of [`line`]
    let things = show
        .things()
        .things()
        // a show opens with an empty Programmer
        .filter(|of| !matches!(&*of.is, show::Record::Hand(_)))
        .map(|is| serde_json::to_string(&is).ok());
    let things = things.collect::<Option<Vec<_>>>()?;
    if !things.is_empty() {
        parts.0.push(("things", list(&things, '[', ']')));
    }
    parts.changed("order", &show.things().order())?;
    let mut next_ids = show.things().next_ids();
    next_ids.extend(next_group.map(|id| (show::Kind::Group, id)));
    parts.changed("next_ids", &next_ids)?;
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
        trusses: venue.trusses().to_vec(),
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
    parts.value("rules", &show.rules())
}

/// Each different mode under its own key, in the order the fixtures name them.
type Modes<'a> = Vec<(String, Definition<'a>)>;

/// The value of `modes`.
fn modes_text(mut modes: Modes<'_>) -> Option<String> {
    modes.sort_unstable_by(|(a, ..), (b, ..)| a.cmp(b));
    let modes = (modes.iter())
        .map(|(key, definition)| Some(format!("{}: {}", line(key)?, encode(definition)?)))
        .collect::<Option<Vec<_>>>()?;
    Some(list(&modes, '{', '}'))
}

/// The parts of `patch`. Its modes go into `modes`.
fn patch_parts<'a>(patch: &'a Patch, levels: &[u8], modes: &mut Modes<'a>) -> Option<Parts> {
    let mut rows = Vec::new();
    for fixture in patch.fixtures() {
        let definition = Definition {
            maker: fixture.maker,
            model: fixture.model,
            mode: patch.mode(fixture.fixture)?,
        };
        let same = modes.iter().find(|(_, of)| *of == definition);
        let key = match same {
            Some((key, _)) => key.clone(),
            None => {
                let key = free_key(modes, fixture.maker, fixture.model, fixture.mode);
                modes.push((key.clone(), definition));
                key
            }
        };
        rows.push(line(&Row {
            fixture: fixture.fixture,
            number: Some(fixture.number).filter(|number| *number != u32::from(fixture.fixture)),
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
    let mut parts = Parts(alloc::vec![("patch", list(&rows, '[', ']'))]);
    parts.always(
        "groups",
        (1..).zip(patch.groups()).map(|(place, g)| Group {
            id: (g.id != place).then_some(g.id),
            name: g.name,
            members: g.members,
            grid: (!g.grid.is_list()).then_some(g.grid),
        }),
    )?;
    parts.rows("group_masters", patch.group_masters(levels).iter())?;
    parts.rows(
        "types",
        patch.types().into_iter().map(|of| MadeTypeOut {
            id: of.id,
            name: of.name,
            channels: of.channels,
        }),
    )?;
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
        positions.map(|(name, heads, other, look)| PositionPalette {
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
            look,
        }),
    )?;
    Some(parts)
}

/// The patch and the show of `text`: `empty` with the file's fixtures and
/// groups, the file's cue stacks and buttons, each checked as the engine checks a cue stack it saves and a
/// button it moves, or why not. Two cue stacks of one number that are not the rows of one cue
/// stack: `StackTaken`. Two outputs of one
/// number: `Broken`. `empty`
/// is the engine's patch with nothing in it, so the file is checked against its
/// universes and lights.
pub fn read(text: &str, empty: &Patch) -> Result<(Patch, Show), Unopened> {
    read_with_masters(text, empty, &[]).map(|shown| (shown.patch, shown.show))
}

/// What a show file holds, as [`read_with_masters`] reads it.
pub struct Shown {
    pub patch: Patch,
    pub show: Show,
    /// The level of each group master of the patch, by slot.
    pub group_masters: Vec<u8>,
    /// The Song list, in the order of the file: empty for a file with no `songs` key.
    pub songs: Vec<Song>,
    pub late_takes: Vec<LateTake>,
    /// The changes that wait until the operator accepts or rejects them.
    pub waiting: Waiting,
    /// Why the show does not open with the data of the library: then each fixture has its saved data.
    pub only_saved_data: Option<Unopened>,
    /// The channels that lost their home value, because they drive a laser today.
    pub dark_lasers: Vec<DarkLaser>,
    /// The file has the format from before [`VERSION`], and the next save writes the new one.
    pub old_format: bool,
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
    let things = saved.show.things();
    (things.stacks())
        .flat_map(|(stack, of)| things.cues(stack).zip(1..).map(move |cue| (of.name, cue)))
        .filter(|(_, ((id, _), _))| {
            let light = saved.show.light_of(*id);
            saved.patch.lights_on(light, fixture, channel)
        })
        .map(|(name, (_, number))| (name, number))
        .collect()
}

/// The maker and the model of each mode of `text`, each pair one time: what a reader of the
/// library looks for before [`read_with_masters`]. None for a file that cannot be read.
pub fn types(text: &str) -> BTreeSet<(String, String)> {
    serde_json::from_str(text).map_or_else(
        |_| BTreeSet::new(),
        |Types { modes }| {
            (modes.into_values())
                .map(|mode| (mode.maker, mode.model))
                .collect()
        },
    )
}

/// `text` with the timing of each cue stack in the `next` of its cues, as the files of 29 and 30 December
/// 2026 do not have it. `None` for each other file.
fn without_timings(text: &str) -> Option<String> {
    let mut file: Value = serde_json::from_str(text).ok()?;
    let things = file.get_mut("things")?.as_array_mut()?;
    let mut timings = BTreeMap::new();
    for thing in things.iter_mut() {
        let id = thing.get("id")?.as_u64()?;
        if let Some(stack) = thing.get_mut("is")?.get_mut("Stack")
            && let Some(timing) = stack.as_object_mut()?.remove("timing")
        {
            timings.insert(id, timing);
        }
    }
    let cues = things.iter_mut().filter_map(|thing| {
        let cue = thing.get_mut("is")?.get_mut("Cue")?.as_object_mut()?;
        let timing = timings.get(&cue.get("stack")?.as_u64()?)?;
        Some((cue, timing == "Cue"))
    });
    for (cue, waits) in cues {
        cue.insert("next".into(), if waits { "Go" } else { "Hold" }.into());
    }
    (!timings.is_empty()).then(|| file.to_string())
}

/// The show of `text` with the data of `library`, or why it does not open so.
fn read_with(text: &str, empty: &Patch, library: &[Fixture]) -> Result<Shown, Unopened> {
    let File {
        version,
        patch,
        groups,
        group_masters,
        types,
        colour_palettes,
        position_palettes,
        old_cues,
        things,
        order,
        mut next_ids,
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
        late_takes,
        song_shows,
        phases,
        rules,
        modes,
        outputs,
        cues: _,
        waiting,
    } = match serde_json::from_str(text) {
        Ok(file) => file,
        Err(error) => match without_timings(text) {
            Some(text) => return read_with(&text, empty, library),
            None => return Err(wrong_thing(text, broken(error))),
        },
    };
    let mut travels = Vec::new();
    let mut dark_lasers = Vec::new();
    let mut placed = |rows: Vec<RowIn>, dark_lasers: &mut Vec<DarkLaser>| {
        let rows = rows.into_iter().map(|row| {
            let definition = modes.get(&row.mode).ok_or(Unopened::Refused {
                reason: Refusal::NoSuchMode,
            })?;
            let saved = Placed {
                fixture: row.fixture,
                user_number: row.number.unwrap_or(row.fixture.into()),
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
        });
        rows.collect::<Result<Vec<_>, Unopened>>()
    };
    let fixtures = placed(patch, &mut dark_lasers)?;
    let waiting = (waiting.into_iter())
        .map(|mut row| {
            // the fixtures of now say which channels lost their home value
            let mut fixtures =
                |version: &mut File| placed(core::mem::take(&mut version.patch), &mut Vec::new());
            let fixtures = [fixtures(&mut row.was)?, fixtures(&mut row.now)?];
            Ok((row, fixtures))
        })
        .collect::<Result<Vec<_>, Unopened>>()?;
    let patch = empty
        .restore(fixtures)
        .map_err(|(fixture, why)| match why {
            Unplaced::Taken => Unopened::Taken { fixture },
            Unplaced::Refused(reason) => Unopened::Refused { reason },
        })?;
    let types = types.into_iter().map(MadeTypeIn::parts);
    let mut patch = (patch.with_types(types)).map_err(|reason| Unopened::Refused { reason })?;
    let ids: Vec<u32> = ids_of(&groups);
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
    let next_group = next_ids.remove(&show::Kind::Group);
    patch = patch.with_group_ids(&ids, next_group.unwrap_or(1));
    let mut levels = alloc::vec![u8::MAX; group_masters.len()];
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
    let heads_of = |palette: &PositionPaletteIn| -> Vec<(u32, Position)> {
        let heads = palette.heads.iter().map(|head| {
            let at = Position {
                pan: head.pan,
                tilt: head.tilt,
            };
            let turned = travels
                .iter()
                .find_map(|travel| travel.turned(head.light, at));
            (head.light, turned.unwrap_or(at))
        });
        heads.collect()
    };
    for palette in position_palettes {
        let heads = heads_of(&palette);
        patch = patch
            .restored_position_palette(palette.name.as_str(), &heads, palette.other, palette.look)
            .map_err(|reason| Unopened::Refused { reason })?;
    }
    let mut stacks: BTreeMap<u16, Stack> = BTreeMap::new();
    let mut last = None;
    for SavedCue { stack, name, .. } in &old_cues {
        // the rows of a cue stack follow each other, each with its name
        let goes_on = |of: &Stack| last == Some(*stack) && of.name == *name;
        if stacks.get(stack).is_some_and(|of| !goes_on(of)) {
            return Err(Unopened::StackTaken { stack: *stack });
        }
        stacks.entry(*stack).or_default().name = *name;
        last = Some(*stack);
    }
    for row in priorities {
        stacks.entry(row.stack).or_default().priority = row.priority;
    }
    for row in fade_outs {
        stacks.entry(row.stack).or_default().fade_out = row.seconds;
    }
    for row in solo_groups {
        let group = Some(row.group).filter(|group| !group.as_str().is_empty());
        stacks.entry(row.stack).or_default().solo_group = group;
    }
    for row in chase_orders {
        stacks.entry(row.stack).or_default().order = row.order;
    }
    let waits: BTreeSet<u16> = (timings.iter())
        .filter(|row| row.timing == StackTiming::Cue)
        .map(|row| row.stack)
        .collect();
    for row in speeds {
        stacks.entry(row.stack).or_default().speed = row.speed;
    }
    for row in time_units {
        stacks.entry(row.stack).or_default().unit = row.unit;
    }
    for row in colours {
        stacks.entry(row.stack).or_default().colour = Some(row.colour);
    }
    let old = (stacks.into_iter()).map(|(stack, of)| (stack.into(), Arc::new(Record::Stack(of))));
    // a cue of an old file has its values by light
    let cues = old_cues.iter().map(|row| {
        let (fade_in, hold, name, refers) = row.cue.own();
        show::Cue {
            stack: row.stack,
            name,
            fade_in,
            hold,
            next: if waits.contains(&row.stack) {
                Next::Go
            } else {
                Next::Hold
            },
            contains: refers.map(Contained::plain).into_iter().collect(),
            values: show::Values {
                rows: rig::contents::rows_of(&row.cue, &patch),
                fx: Vec::new(),
            },
            old_fx: row.cue.fx().to_vec(),
        }
    });
    let cues = (1..).zip(cues.map(|cue| Arc::new(Record::Cue(cue))));
    let used = (things.iter()).filter(|thing| matches!(*thing.is, Record::Input(_)));
    let last = used.map(|thing| thing.id).max().unwrap_or(0);
    let (mappings, inputs) = MappingIn::with_inputs(mappings, last);
    let mut records = show::Show::empty();
    for (id, is) in (things.into_iter().map(|thing| (thing.id, thing.is)))
        .chain(old)
        .chain(cues)
        .chain(inputs)
    {
        if !records.add(id, is) {
            return Err(Unopened::StackTaken {
                stack: u16::try_from(id).unwrap_or(u16::MAX),
            });
        }
    }
    for output in &outputs {
        records.add_output(output.record());
    }
    records.sort(&order);
    if records.pages().next().is_none() {
        records.add_pages(pages.each(), execute, controls);
    }
    records.number_from(&next_ids);
    let show = Show::restore(
        Arc::new(records),
        rules.into(),
        default_fade_out,
        tempo,
        tempo_source,
        beat_offset,
        start_on_audio,
        layouts,
        &patch,
    )
    .map_err(|reason| wrong_thing(text, Unopened::Refused { reason }))?;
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
        room.trusses,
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
    let show = mappings
        .into_iter()
        .try_fold(show, |show, row| show.with_mapping(row, &patch))
        .and_then(|show| show.with_takes(takes.into_iter().map(TakeIn::take)))
        .and_then(|show| show.with_song_shows(song_shows.into_iter().map(SongShowIn::show), &patch))
        .and_then(|show| show.with_phases(phases.into_iter().map(PhaseRow::stacks), &patch))
        .map_err(|reason| Unopened::Refused { reason })?;
    let songs: Vec<Song> = songs.into_iter().map(Song::from).collect();
    let waiting = (waiting.into_iter())
        .map(|(row, [was, now])| {
            let (patch_was, was) = row.was.version(was, empty, heads_of)?;
            let (patch_now, now) = row.now.version(now, empty, heads_of)?;
            let waits = Waits {
                name: row.name,
                removed: row.removed,
                used: row.used,
                patch: patch_was.step_to(&patch_now),
                show: [was, now],
            };
            Ok((row.of, Arc::new(waits)))
        })
        .collect::<Result<_, _>>()
        .map_err(|reason| Unopened::Refused { reason })?;
    Ok(Shown {
        patch,
        show,
        group_masters: levels,
        songs,
        late_takes,
        waiting,
        only_saved_data: None,
        dark_lasers,
        old_format: version < VERSION,
    })
}

/// What Record live has for the file of a deck while the desk does not know its song: the song gets it as a
/// take later.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LateTake {
    /// The path of the file.
    pub file: String,
    /// In the order of the recording.
    pub passes: Vec<Pass>,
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
    /// The artist in the tag of the file. Empty when the tag has none, and for a song of an old file.
    pub artist: String,
    /// The length of the audio in ms.
    pub length: u32,
    /// The beat grid of each source that has one. A song has none until a source stores one.
    pub grids: BeatGrids,
}

impl Song {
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
    #[serde(skip_serializing_if = "str::is_empty")]
    artist: &'a str,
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
            artist: &song.artist,
            length: song.length,
            grids: &song.grids,
        }
    }
}

/// An audio hash as 64 lowercase hex characters, as the file has it.
fn hex(hash: &[u8; 32]) -> String {
    hash.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// What the show file has for the phases with one label, as the file has it (SONG-SHOW). With no
/// `label`: the cue stacks under all phases.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct PhaseRow {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    label: Option<PhaseLabel>,
    #[serde(default)]
    cue_stacks: Vec<u16>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    hit: Vec<u16>,
}

impl From<(Option<PhaseLabel>, &PhaseStacks)> for PhaseRow {
    fn from((label, stacks): (Option<PhaseLabel>, &PhaseStacks)) -> Self {
        let PhaseStacks { cue_stacks, hit } = stacks.clone();
        Self {
            label,
            cue_stacks,
            hit,
        }
    }
}

impl PhaseRow {
    fn stacks(self) -> (Option<PhaseLabel>, PhaseStacks) {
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
    #[serde(skip_serializing_if = "Option::is_none")]
    recorded: Option<u64>,
}

impl<'a> TakeRow<'a> {
    fn of(take: u16, of: &'a Take) -> Self {
        Self {
            take,
            name: &of.name,
            things: &of.things,
            actions: &of.actions,
            recorded: of.recorded,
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
    recorded: Option<u64>,
}

impl TakeIn {
    fn take(self) -> (u16, Take) {
        let take = Take {
            name: self.name,
            things: self.things,
            actions: self.actions,
            recorded: self.recorded,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    fade_in: Option<Real>,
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
                    fade_in: each.fade_in,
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
    #[serde(default)]
    fade_in: Option<Real>,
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
                fade_in: each.fade_in,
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
    artist: String,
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
            artist: song.artist,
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

/// An output of an old file: the shape of `SetOutput`, with its rate.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SavedOutput {
    pub id: OutputNumber,
    pub kind: OutputKind,
    pub rate: Rate,
    pub universes: UniverseSet,
}

impl SavedOutput {
    /// The output of the show. Its name is the one of a new output.
    fn record(&self) -> show::Output {
        show::Output {
            number: self.id,
            device: Some(self.kind),
            universes: self.universes.clone(),
            rate: Some(self.rate),
            ..show::Output::default()
        }
    }
}

/// A fixture as the file has it.
#[derive(Serialize)]
struct Row<'a> {
    fixture: u16,
    /// The number that the operator sees, when it is not `fixture`.
    #[serde(skip_serializing_if = "Option::is_none")]
    number: Option<u32>,
    name: &'a str,
    mode: &'a str,
    at: At,
    first: u32,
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
    /// `None` when it is the place of the group in the list, from 1.
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<u32>,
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
    /// Where the heads look, also after a change of the room.
    #[serde(skip_serializing_if = "Option::is_none")]
    look: Option<room::Look>,
}

/// The position of one light of a position palette, the light by its number from 1.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Head {
    light: u32,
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

/// A mapping as it is read. In an old file it has the name of a MIDI profile in place of a controller.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MappingIn {
    #[serde(default)]
    input: u32,
    profile: Option<Text>,
    control: Text,
    shift: bool,
    action: MappingAction,
    press: Option<Press>,
    colour: Option<Rgb>,
    ready: Option<ReadyLed>,
    running: Option<RunningLed>,
}

impl MappingIn {
    /// The mappings of `rows`, and the new controllers that they need, with their ids: 1 with no port
    /// for each profile that a row names. `last` is the last id of a controller in the file.
    fn with_inputs(rows: Vec<Self>, last: u32) -> (Vec<Mapping>, Vec<(u32, Arc<Record>)>) {
        let mut profiles: Vec<Text> = Vec::new();
        let mut input_of = |profile: Text| {
            let at = (profiles.iter().position(|each| *each == profile)).unwrap_or_else(|| {
                profiles.push(profile);
                profiles.len() - 1
            });
            last + 1 + u32::try_from(at).unwrap_or(0)
        };
        let mappings = rows.into_iter().map(|row| Mapping {
            input: row.profile.map_or(row.input, &mut input_of),
            control: row.control,
            shift: row.shift,
            action: row.action,
            press: row.press,
            colour: row.colour,
            ready: row.ready,
            running: row.running,
        });
        let mappings = mappings.collect();
        let input = |profile| Input {
            name: profile,
            profile,
            ..Input::default()
        };
        let inputs = profiles
            .into_iter()
            .map(|each| Arc::new(Record::Input(input(each))));
        (mappings, (last + 1..).zip(inputs).collect())
    }
}

/// The things of a file that does not open, each as it is. All other fields are skipped.
#[derive(Deserialize)]
struct Things {
    #[serde(default)]
    things: Vec<Value>,
}

/// The whole file as it is read, each cue stack an `L`. A key it does not know: the file is
/// broken.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    #[serde(default = "first_version", deserialize_with = "known_version")]
    version: u32,
    patch: Vec<RowIn>,
    groups: Vec<GroupIn>,
    #[serde(default)]
    group_masters: Vec<GroupMasterIn>,
    #[serde(default)]
    types: Vec<MadeTypeIn>,
    #[serde(default)]
    colour_palettes: Vec<ColourPaletteIn>,
    #[serde(default)]
    position_palettes: Vec<PositionPaletteIn>,
    /// The cues of a file of before the things.
    #[serde(default, rename = "looks")]
    old_cues: Vec<SavedCue>,
    #[serde(default)]
    things: Vec<show::Thing>,
    #[serde(default)]
    order: BTreeMap<show::Kind, Vec<u32>>,
    #[serde(default)]
    next_ids: BTreeMap<show::Kind, u32>,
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
    mappings: Vec<MappingIn>,
    #[serde(default)]
    songs: Vec<SongIn>,
    #[serde(default, deserialize_with = "one_take_each")]
    takes: Vec<TakeIn>,
    #[serde(default)]
    late_takes: Vec<LateTake>,
    #[serde(default, deserialize_with = "one_show_each")]
    song_shows: Vec<SongShowIn>,
    #[serde(default, deserialize_with = "one_label_each")]
    phases: Vec<PhaseRow>,
    rules: RulesIn,
    modes: BTreeMap<String, DefinitionIn>,
    #[serde(default, deserialize_with = "one_entry_each")]
    outputs: Vec<SavedOutput>,
    /// The order of the cues of each cue stack, in a version of a change that waits.
    #[serde(default)]
    cues: BTreeMap<u16, Vec<u32>>,
    #[serde(default)]
    waiting: Vec<WaitsIn>,
}

/// A fixture type that the operator made. Its kind follows from its channels.
#[derive(Serialize)]
struct MadeTypeOut<'a> {
    id: u32,
    name: &'a str,
    channels: &'a [MadeChannel],
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MadeTypeIn {
    id: u32,
    name: Text,
    channels: MadeChannels,
}

impl MadeTypeIn {
    fn parts(self) -> (u32, Text, MadeChannels) {
        (self.id, self.name, self.channels)
    }
}

/// A change that waits. `was` and `now` have only what it changed, before it and after it, and their
/// fixtures name the modes of the file.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WaitsIn {
    of: Changed,
    name: String,
    removed: bool,
    used: Used,
    was: File,
    now: File,
}

impl File {
    /// The patch and the show of this version of a change that waits, with the fixtures `placed`.
    fn version(
        self,
        placed: Vec<Placed>,
        empty: &Patch,
        heads_of: impl Fn(&PositionPaletteIn) -> Vec<(u32, Position)>,
    ) -> Result<(Patch, Show), Refusal> {
        let ids = ids_of(&self.groups);
        let groups = self.groups.iter().zip(ids).map(|(group, id)| {
            let grid = group.grid.as_ref().map(|grid| Grid {
                columns: grid.columns,
                rows: grid.rows,
                cells: &grid.cells,
            });
            (id, group.name.as_str(), group.members.as_slice(), grid)
        });
        let masters = self.group_masters.iter();
        let palettes = self.colour_palettes.iter();
        let positions = self.position_palettes.iter();
        let patch = empty.version(
            placed,
            groups,
            masters.map(|master| master.group.as_str().into()).collect(),
            palettes.map(|of| (of.name.as_str(), of.colour, of.parts)),
            positions.map(|of| (of.name.as_str(), heads_of(of), of.other, of.look)),
        )?;
        let patch = patch.with_types(self.types.into_iter().map(MadeTypeIn::parts))?;
        let room = Room {
            size: self.room.size,
            haze: self.room.haze,
        };
        let places = self.places.into_iter().map(|row| (row.fixture, row.of));
        let strips = self.strips.into_iter().map(|row| (row.fixture, row.of));
        let settings = Show::new()
            .with_rules(self.rules.into())
            .with_default_fade_out(self.default_fade_out)
            .with_tempo(self.tempo)
            .with_tempo_source(self.tempo_source)
            .with_beat_offset(self.beat_offset)
            .with_start_on_audio(self.start_on_audio)
            .with_bpm_range(self.bpm_range)
            .with_audio_input(self.audio_input)
            .with_vdj_report_period(self.vdj_report_period)
            .with_screens(self.screens)
            .with_venue(Venue::version(
                room,
                self.room.things,
                self.room.trusses,
                places.collect(),
                strips.collect(),
            ));
        let show = settings.version(
            show::Show::version(self.things, self.cues, &self.order),
            MappingIn::with_inputs(self.mappings, 0).0,
            self.takes.into_iter().map(TakeIn::take),
            self.song_shows.into_iter().map(SongShowIn::show),
            self.phases.into_iter().map(PhaseRow::stacks),
        );
        Ok((patch, show))
    }
}

fn one_screen_each<'de, D: Deserializer<'de>>(d: D) -> Result<Screens, D::Error> {
    Screens::restored(Vec::deserialize(d)?)
        .ok_or_else(|| serde::de::Error::custom("two screens with one id"))
}

/// The id of each group: its place in the list, when the file does not have it.
fn ids_of(groups: &[GroupIn]) -> Vec<u32> {
    let ids = (1..).zip(groups);
    ids.map(|(place, group)| group.id.unwrap_or(place))
        .collect()
}

/// The version of a file with no `version` (A 188).
const fn first_version() -> u32 {
    1
}

fn known_version<'de, D: Deserializer<'de>>(d: D) -> Result<u32, D::Error> {
    let version = u32::deserialize(d)?;
    if (first_version()..=VERSION).contains(&version) {
        Ok(version)
    } else {
        Err(serde::de::Error::custom("unsupported show file version"))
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
    #[serde(skip_serializing_if = "Vec::is_empty")]
    trusses: Vec<room::Truss>,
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
    let fit = room.fits()
        && row.things.iter().all(room::Thing::fits)
        && row.trusses.iter().all(room::Truss::fits);
    let twice = (row.things.iter().enumerate())
        .any(|(at, thing)| (row.things.iter().take(at)).any(|each| each.thing == thing.thing))
        || (row.trusses.iter().enumerate())
            .any(|(at, one)| (row.trusses.iter().take(at)).any(|each| each.truss == one.truss));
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
#[derive(Deserialize)]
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
    #[serde(default)]
    number: Option<NonZeroU32>,
    name: Text,
    mode: String,
    at: ChannelNumbers,
    first: u32,
    #[serde(default)]
    wiring: Wiring,
    #[serde(default)]
    options: FixtureOptions,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct GroupIn {
    #[serde(default)]
    id: Option<u32>,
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
    #[serde(default)]
    look: Option<room::Look>,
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
fn free_key(modes: &[(String, Definition<'_>)], maker: &str, model: &str, mode: &str) -> String {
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

/// `why` the show of `text` does not open, or the thing that is wrong in it.
fn wrong_thing(text: &str, why: Unopened) -> Unopened {
    let read = serde_json::from_str(text).ok();
    read.and_then(|Things { things }| show::wrong(&things))
        .unwrap_or(why)
}

/// Where the text stopped being a show file.
fn broken(error: serde_json::Error) -> Unopened {
    Unopened::Broken {
        line: u32::try_from(error.line()).unwrap_or(u32::MAX),
        column: u32::try_from(error.column()).unwrap_or(u32::MAX),
    }
}
