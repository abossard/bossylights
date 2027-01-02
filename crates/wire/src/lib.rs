//! The engine API as data: what a client sends and what it gets back, as JSON over
//! one WebSocket. `crates/engine-server` moves it; this crate says what it is. The core
//! knows only what a command carries (`engine_core::Command`, `Refusal`); the messages
//! around it live here.
//!
//! | Client sends | Engine answers |
//! |---|---|
//! | `{"Send": {"command": ...}}` | `"Accepted"`, `{"Patched": {"fixture": ...}}` for `Patch` and each other command that adds fixtures, with the number of the first, `{"Started": {"play": ...}}` for `StartStack`, `{"Grabbed": {"grab": ...}}` for a set, or `{"Refused": {"reason": ...}}`. `"Stopping"` once the engine stops: nothing changed. `"Failed"` when the server failed while working on it: the picture says what is live |
//! | `"Query"` | `{"Picture": ...}`: the state, the project, the patch, every level, the bytes of the last frame, every held light |
//! | `"Subscribe"` | `{"Picture": ...}`, then `{"Changed": ...}` for new frames |
//! | `"Alive"` | `"Alive"` at once, before the answers that still wait |
//! | `{"NewShow":{"path":"..."}}`, `{"OpenShow":{"path":"..."}}`, `{"OpenExample":{"path":"..."}}` or `{"RecoverCopy":{"copy":...,"path":"..."}}` | `"Accepted"`, `OpenFailed`, `SaveFailed`, `Refused` for a stale request, or `"Stopping"` |
//! | `"RetrySave"`, `{"RenameShow":{"name":"..."}}` or `{"SaveShowAs":{"path":"..."}}` | `"Accepted"` after the write, `{"SaveFailed":{"why":...}}`, `Refused` for a stale request, or `"Stopping"` |
//! | `"Stop"` | `"Stopping"`, then every connection closes with the code [`CLOSE_STOPPED`] and the engine process ends |
//! | `"StopAndKeep"` | as `"Stop"`, and the next start has `play_again` as after a fault |
//! | `"Types"` | `{"Types": {"types": [...]}}`: each type of the fixture library by maker and model, with its `kind`, its `modes` and in `mode` the place of the mode for a new fixture |
//! | `{"Fixture": {"maker": ..., "model": ...}}` | `{"Fixture": ...}`: its modes and channels, or `NoSuchFixture` |
//! | `{"FreeName": {"folder": ..., "name": "Garage"}}` | `{"FreeName": {"name": "Garage 2"}}`: the name, or the first of `name 2`, `name 3` and so on that no show file of the folder has |
//! | `"FxScripts"` | `{"FxScripts": {"scripts": [...], "failures": [...]}}`: the FX scripts that the engine reads from its script folders at this request, each with its `file`, its `name`, how many `colours` it takes and its `properties`, and each file that it cannot load, with its `path` and `why` |
//! | `{"AddFxScript": {"file": ..., "text": ...}}` | the answer of `"FxScripts"`: the engine stores the script in the folder of the operator. One that does not load is not stored, and it is in the failures as `file` |
//! | `"Bodies"` | `{"Bodies": {"bodies": [...]}}`: the form of each fixture of the patch, how many heads give light, its columns and what is an estimate |
//! | `"Lights"` | `{"Lights": {"fixtures": [...], "no_output": [7]}}`: the light of each fixture in the bytes of the last picture that this connection got (with no `Subscribe`, of the newest one), and where its heads point. `no_output` has the number of each fixture with a channel in a universe that no output sends |
//! | `{"Watch": {"topics": [{"id": 1, "light": {"Cue": {"stack": ..., "cue": ...}}, "at": {"After": [0, 2000]}}]}}` | `"Accepted"`: the connection watches these topics and no others, and an empty list ends all. `{"Refused": {"reason": {"NoSuchCue": ...}}}` for a cue that is not in the show: then the topics before go on. The light `{"Stack": {"stack": ...}}` is a press on the button of the cue stack. `"at": "Now"` is the light as it moves |
//! | nothing | `{"Light": {"id": 1, "at": [{"ms": 0, "fixtures": [...], "scripts": [...]}]}}`: the light of a topic of `Watch` at each of its times in ms after the press, as if nothing else plays, with full masters. It comes 1 time for each new topic, also before the answer to `Watch`, and again when the light changes. A topic with the same id and the same values in the next list is no new one. A topic at `Now` has 1 light, and another `ms` alone sends nothing. With the same id and other values it keeps its clock, and with a new id `ms` starts at 0. `at` is empty when the cue is no longer in the show |
//! | `{"Watch": {"topics": [{"id": 8, "choices": [{"kind": "Fixture", "id": 1}, {"kind": "Fixture", "id": 10, "part": 1027}, {"kind": "Group", "id": 0}]}]}}` | `"Accepted"`: the connection watches what the operator can set on these fixtures. 1 list can have topics of both kinds. `part` of a fixture is 0 for its own light, else 1 + the head, and on a pixel panel 1 + row x 1,024 + column. Group 0 is all fixtures, group n the n-th group of the patch, and its `part` the place in the order of the grid, from 1. `NotInShow` for a fixture or a group that is not there, `InvalidField` for another kind: then the topics before go on |
//! | nothing | `{"Choices": {"id": 8, "controls": [{"of": "Intensity", "name": "Intensity", "group": "Intensity", "unit": "%", "most": 100, "ranges": [], "has": 2, "from": 2, "now": {"Amount": {"of": "Intensity", "at": 100}}, "mixed": true, "held": true}, ...], "lost": [{"on": {"kind": "Fixture", "id": 5}, "row": 1, "why": "NotInShow"}]}}`: each control that a selected fixture has, by name, with the ranges that all types with it share. `what` of a range is a full value, and `now` has the same form: what the programmer holds, else the light before the masters and Blackout, of the first selected light with the control. It is `null` between 2 ranges. `mixed`: 2 lights differ. `held`: the programmer has a value for 1 or more. `has` and `from` count fixtures. With 1 type and mode each channel with no control is there as `{"Raw": 22}`. It comes 1 time for each new topic, also before the answer to `Watch`, and again only when it is another one |
//! | `{"Watch": {"topics": [{"id": 9, "cue": 12}]}}`, then nothing | `"Accepted"`, then `{"CueContents": {"id": 9, "lines": [{"kind": "Colour", "on": [{"kind": "Group", "id": 1}], "fixtures": 2, "is": {"Value": {"what": {"Colour": {"red": 100, "green": 0, "blue": 0}}}}}]}}`: each value and FX of the cue with the places that have it, again after each change. `NotInShow` for a cue that is not there |
//! | `"Load"` | `{"Load": {"outputs": [...], "playhead": ..., "playhead_error": ..., "fx": [...], "audio_hash": ..., "audio_input": ..., "controllers": [{"input": ..., "latency": ...}], "controller": ..., "song_data": ..., "link": {"latency": ..., "work": ..., "refused": 0}, "previews": {"watched": 0, "round": ..., "age": ..., "no_answer": 0}, "choices": ..., "visualizer": {"two_d": [...], "three_d": [...]}}}`: the `Summary` (count, mean, median, p95, p99, worst) of each running part, `null` for a part that has not run: the lateness and the press latency of each output, the Playhead, the audio hash, the audio input, the MIDI controller and the reading of the song data. Each output also has its live wait and its last gap. `link` is always there: the latency from the arrival of a message of VirtualDJ to the frame that uses its beat or its tempo, the work of the decoder for a message, and the number of messages that the decoder refused. `previews` is always there: the topics of `Watch` of all connections, the time of each round that calculated a light, how old each light was when it left, and the scripts that do not answer. `choices` is the time that the controls of 1 topic of `Watch` need for a picture. `GET /load` answers the same JSON |
//! | `{"Engine": {"since": ..., "at": ..., "part": ..., "text": ...}}` | `{"Engine": {"at": ..., "lost": ..., "as_of": ..., "needs": [...], "incidents": [...], "parts": [...], "lines": [...], "presses": [...], ...}}`: what is not as usual in the engine, its cause and what it reaches, the picture of the parts and the way of the last presses. With `since`, the `as_of` of the answer before, only the incidents and lines that changed after it. With `at`, the `as_of` of an answer from before, the answer of that time. With `part`, also the values of this part. With `text`, also the text of the rules |
//! | `{"SessionLog": {"Choice": "Off" / "Metrics" / "Traces"}}` or `{"SessionLog": {"Collector": "127.0.0.1:4318" / null}}` | `"Accepted"` when the engine wrote each line up to now in the file of the session log. At `Off`, and for the collector from before, no request starts after it. `"Failed"` when it could not write the file: then the choice is `Off` |
//! | `{"Doctor": {"Start": {"check": "blackout"}}}`, or another act of `DoctorAct` | `"Accepted"` when the engine wrote what it stores of it. `"Failed"` when it could not write. `DoctorReads` while PERFORM is on, `NotACommand` when the engine has no Doctor, no such check or no such limit |
//! | `{"MusickyFolder": {"folder": "..." / null}}` | `"Accepted"` when the engine has the folder, and the default one for `null`. It reads the folder within 1 s, and `musicky` of the picture says what it found. `"Failed"` when it could not write the setting: then the folder stays |
//! | `{"Pressed": {"ago": ..., "request": ...}}` | the answer to the `request`. `ago` is the time in the window before it, in µs |
//! | `{"Drew": {"at": ...}}` | `"Accepted"`: the desk window drew the `Changed` with the same `at`. A window sends it at most one time each second, and it runs no engine frame. The view Engine shows how late a window draws |
//! | `{"VisualizerDrew": {"draws": "2D" / "3D", "rate": {"frames_per_second": 44, "frame_time": 1200000}}}` | `"Accepted"`: the frames of the Visualizer, or of the pictures of the rig, of this window in the last second, and the mean time of one in ns. `Load` has the numbers of each window, in 2D and in 3D. `"rate": null` takes those of this way away, and the end of the connection takes both away |
//! | `{"Controls": {"fixture": ...}}` | `{"Controls": ...}`: every channel of the patched fixture in one control, in cells, each channel's rules, and its strobes and speeds, or `NotPatched` |
//! | `{"Places": {"of": {"Type": {"maker": ..., "model": ..., "mode": ...}}, "from": {"universe": ..., "address": ...}, "quantity": ...}}` | `{"Places": {"at": [{"universe": ..., "address": ...}, ...]}}`: where `quantity` such fixtures go, or `Panel`s, or a `CopyOf` some fixtures: the first one at the first free place from `from` on. With no `from`, a panel starts on an empty universe. Or the refusal that the command gives which adds them |
//! | `"RecordName"` | `{"RecordName": {"name": ...}}`: the name that Record gives a cue with the values of the programmer, or `{"Refused": ...}` when the programmer has no value |
//! | `"UpdateSources"` | `{"UpdateSources": {"sources": [...], "active": [...]}}`: each value that the programmer holds, a property of a light or raw channels of a fixture, with the cue that gives the value below the programmer and the name of the palette that the cue refers to for a colour or a position, or `null` when no cue controls it; and the cues that are active now |
//! | `{"AddFolder": {"path": ...}}` | `"Accepted"` when the engine read each file of the folder, or the file, or `{"AddFolderFailed": {"with": ...}}` when it could not read the folder, the file or one of the files of the folder. The engine adds each MP3 file of the folder, in the order of the file names, or the MP3 file at `path`, to the Song list (a drop of files on the Song list sends the path of each file), except a file with the audio hash of a song of the list. A file that it cannot read adds no song, and the other files are still added. The picture has the Song list in `songs`: for each song its path, its audio hash, its title (the title in the tag of the file, or the name of the file), its length in ms, its beat grids in `grids`, whether the operator must check the grid in `check_grid`, and in `data` what another program made for it: the grid and the phases, or why there are none |
//! | `{"OpenSong": {"song": ...}}` | `"Accepted"` when the Song list has a song at place `song`, counted from 0: it is the open song, with its Playhead at the start, and it replaces the open song before it. The show of the song before it ends, and the Playhead holds. Else `{"Refused": {"reason": "NotACommand"}}`. The picture has the open song in `open_song`: the place `song` of the open song, `None` while no song is open, the `playhead` in ms, `runs`, whether the Playhead runs, and `follows`, the deck of VirtualDJ that it follows while PERFORM is on, with `other_grid` when the grid of VirtualDJ is not the one on which the song counts. While PERFORM is on, the show of the song starts at once |
//! | `"PlaySong"` | `"Accepted"`: Play, the Playhead of the open song runs from its place on the engine time, and the show of the open song plays its cue at the Playhead (SONG-PLAY-RUN). `{"Refused": {"reason": "NotACommand"}}` while no song is open, `{"Refused": {"reason": "Perform"}}` while PERFORM is on and a deck plays. When no deck plays, PERFORM turns off first, but not while it waits (see `PerformSong`) |
//! | `"PauseSong"` | `"Accepted"`: Pause, the Playhead of the open song holds at its place, and so does the cue of its show. `{"Refused": {"reason": "NotACommand"}}` while no song is open, `{"Refused": {"reason": "Perform"}}` while PERFORM is on and does not wait |
//! | `{"SongSound": {"placed": ..., "at": ...}}` | `"Accepted"`: the sound of the song that plays is at `at` in ms. The window that plays it sends this while it plays. The sound is the clock of the player: the Playhead goes on from `at` when `placed` is the one of `open_song` and the Playhead runs on the desk. Else nothing moves. With no report the Playhead runs on the time of the engine |
//! | `{"StopSong": {"song": ...}}` | `"Accepted"`: at the song that plays, its show stops, the Playhead holds and PERFORM turns off. At another song of `playing_songs`, only its show stops. Each other cue stack plays on |
//! | `{"StopInSong": {"song": ..., "stack": ...}}` | `"Accepted"`: the cue stack that the show of this song plays ends in it, and the rest of the song goes on. A cue stack that the operator started plays on |
//! | `{"JumpSong": {"at": ...}}` | `"Accepted"`: Jump, the Playhead of the open song takes the song time `at` in ms at once, forward or back, and keeps its state: it runs on from there, or it holds there. The show of the open song plays its cue at the new Playhead, and the cues between the two places do not play (SONG-JUMP). `{"Refused": {"reason": "NotACommand"}}` while no song is open, `{"Refused": {"reason": "Perform"}}` while PERFORM is on and does not wait |
//! | `{"SongSpeed": {"speed": ...}}` | `"Accepted"`: the player of the desk plays with this speed, 1 at first, also the next songs. PERFORM sets it to 1. `{"Refused": {"reason": "NotACommand"}}` for 0, `{"Refused": {"reason": "Perform"}}` while PERFORM is on and does not wait |
//! | `{"PerformSong": {"on": ...}}` | `"Accepted"`: PERFORM turns `on` or off. While it is on, the Playhead of the open song follows the deck of VirtualDJ that has the song, its show gives light from the first run of the Playhead (SONG-FOLLOW), and Pause and Jump are refused (SONG-PERFORM). It also turns on while no song is open. While the player of the desk plays a song and no deck plays, PERFORM waits: the song goes on, and Play, Pause and Jump work, until a deck plays at a level above 0. When it turns off, the Playhead holds at its place, and the show of the song keeps its cue there |
//! | `{"RecordLive": {"on": ...}}` | `"Accepted"`: Record live turns `on` or off (RECORD-LIVE). While it is on and the Playhead of the open song runs, what each press does with a cue stack, a fader, a master, Blackout, a palette or a value of the programmer becomes an action of a take of the song, and `record_live` of the picture has it. The actions come into the take when the Playhead stops or jumps, and when Record live turns off. All that one use of Record live gives a song is 1 step of Undo |
//! | `{"PlayAgain": {}}` | `"Accepted"`: the cue stacks in `play_again` of the picture start again, with their active cue, the level of their fader and the Grand Master of the time when the engine ended without a normal `Stop` (A 213). `{"Refused": {"reason": "NotACommand"}}` while there are none |
//! | `{"ClosePlayAgain": {}}` | `"Accepted"`: nothing starts, and `play_again` of the picture is empty. So it is after a start of a cue stack, Play of a song, a change of show and `Stop` |
//! | `{"PutScreen": {"screen": ..., "name": ..., "data": ..., "quiet": ..., "step": ...}}` | `{"Screen": {"screen": ...}}`: the show has this name and this text for the screen with this id, or for a new one when `screen` is `null`. The engine never reads the text. With `quiet` it is no step of `Undo`, and Lock does not refuse it. Refused with `NoSuchScreen`, with `ScreensFull` when it makes the screens larger and all of them would be over the limit, with `Locked`, and with `Stale` for another show. `Undo` of a step that changed a screen has the same answer |
//! | `{"RemoveScreen": {"screen": ..., "step": ...}}` | `"Accepted"`: the show has no such screen any more. Refused with `NoSuchScreen`, `Locked` and `Stale` |
//! | `"Profiles"` | `{"Profiles": {"profiles": [{"name": ..., "maker": ...}]}}`: the MIDI profiles that the operator can select |
//! | `{"ProfileControls": {"input": ...}}` | `{"ProfileControls": {"controls": [...]}}`: the controls in the profile of this MIDI controller of the show, `null` for Generic MIDI. Refused with `NotInShow` |
//! | `"Things"` | `{"Things": {"show_id": ..., "all": true, "things": [{"id": 1, "is": {"Stack": {...}}}, {"id": 7, "is": {"Cue": {...}}}], "order": {"Cue": [7]}, "removed": []}}`: each thing of the show with its record, as the show file has it, and the ids of all cues in their order. Then the same with `"all": false` after each change, with only the things that changed, those that are gone in `removed`, and the full `order` only when it changed. Another show comes with `"all": true` again |
//! | `{"Change": {"edits": [{"Set": {"of": {"kind": "Stack", "id": 1}, "to": {"priority": "High"}}}], "step": ...}}` | `{"Made": {"made": []}}`: the show has all of `edits`, and `made` names the things that they made. The other edits are `{"Put": {"new": 1, "is": {"Cue": {"stack": 1}}}}`, `{"Remove": {"kind": "Cue", "id": 7}}`, `{"Order": {"of": ..., "before": ...}}` with `null` for the end of the cue stack, and `{"Do": {"Copy": ...}}`. `{"New": 1}` in the place of an id is the thing that the `Put` with `"new": 1` made in the same change. `to` and `is` have only the fields that are other. When one edit is refused, the show has none of them: `InvalidField` for a field that the record does not have or a value that does not fit, `NoSuchStack`, `NotInShow` for a cue that is not there, the reasons of the commands that do the same, and `Stale` for another show |
//! | `{"ShowPlace": {"layout": ..., "page": ..., "programs": ..., "turn": ...}}` | `"Accepted"`: the desk shows this layout and the page of Execute with this id, and the MIDI controller mirrors them. With `programs` the controller is the control surface of the programmer. `turn` is the one of the picture that the desk shows: with an older one the place does not change, because a later press on the controller won. The picture has both in `controller` with the name of the controller, `None` while none has its cable, and `turn`, which goes up each time that the controller shows another page: the desk then shows `page` |
//! | `{"Program": {"act": ..., "step": ...}}` | `"Accepted"`: what a hand did with a control of the programmer: moving heads that look at a point, or Confirm of Update. After a value the next press on a fixture starts a new selection, and after a refusal the selection stays |
//! | anything else | `{"Refused": {"reason": "NotACommand"}}` |

#![cfg_attr(not(any(test, feature = "ts")), no_std)] // the TypeScript types may use std
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

use alloc::boxed::Box;
use alloc::collections::BTreeMap;
use alloc::format;
use alloc::string::String;
use alloc::vec::Vec;
use core::net::SocketAddrV4;

mod auto_dj;
mod changes;
mod controller;
mod controls;
mod doctor;
mod engine_view;
mod library;
mod load;
mod musicky;
mod output_device;
pub use output_device::{OutputDevice, OutputDeviceKind, OutputDeviceState};
mod lowering;
mod programmer;
mod room;
mod session_log;
mod song;
mod virtualdj;
mod watch;

pub use auto_dj::{
    AutoDj, Coming, EmptyBars, OwnTime, RuleNow, RulePiece, RuleState, RulesNote, SongRules,
};
pub use changes::{ChangeOf, ChangeUse, LostUse, WaitingChange};
pub use controller::{
    ControlFunction, ControlNow, Controller, ControllerLoad, ControllerTest, Device, DeviceState,
    FaderWaits, FunctionColour, FunctionNow, FunctionState, LedShown, PadNow, ProfileControl,
    ProfileKind, ProfileName,
};
pub use controls::{
    Axis, Band, Cell, Change, ChannelFollows, ChannelRange, ChannelRule, ChoiceItem, ColourPart,
    Control, ControlValue, Degrees, Direction, Does, Pace, RangeColour, Sense, SpeedChannel,
    SpeedFader, Ties, Turn,
};
pub use doctor::{
    Doctor, DoctorAct, DoctorAnswer, DoctorCheck, DoctorForm, DoctorFound, DoctorGroup,
    DoctorLater, DoctorLeft, DoctorLimit, DoctorNow, DoctorPart, DoctorPermit, DoctorQuestion,
    DoctorResult, DoctorRule, DoctorStep, DoctorStuck, DoctorTonight,
};
pub use engine_view::EngineView;
pub use library::{
    Asked, ChannelFunction, FixtureKind, FixtureType, LeftOutLayout, Library, ModeChannels,
    ModeSize, NamedChannel, function,
};
pub use load::{
    AllScriptsLoad, AudioHash, DrawRate, FxLoad, LinkLoad, Load, OutputLoad, PictureLoad,
    PreviewLoad, ScriptLoad, UndoLoad, VisualizerDrew, VisualizerLoad,
};
pub use lowering::{speeds, travel, with_cells};
pub use musicky::{DerivedFolder, DerivedSongs, Musicky};
pub use programmer::{
    Act, Attribute, ControlKind, ControlShown, HeldGroup, Linear, Programmer, Ring, Select,
    StepShown, Taken, UpdateLine, taken,
};
pub use room::RoomPicture;
pub use session_log::{LogChoice, LogSetting, SessionLog};
pub use song::{
    BarStems, CoveredStack, CueTime, Follows, LabelStacks, LeftOutCorrections, NamedTake,
    NotStored, OpenSong, OverriddenStack, Phase, PhaseStacks, PlayingSong, RecordLive, Recorded,
    ScopeStacks, Song, SongCueStack, SongCues, SongData, SongLight, SongParts, SongPhases,
    SongSource, SongStack, SongThatPlays, SourceGrid, Waveform,
};
pub use virtualdj::{Deck, Mixer, OnDeck, VirtualDj};
pub use watch::{ChoiceShown, ChoicesTopic, CueTopic, Watched};

use core::num::NonZeroU16;
use cue_stacks::preview::TopicLight;
use cue_stacks::{Screen, ScreensChanged};
use engine_core::{
    Button, ButtonFunction, ChannelLevel, ChannelNumbers, ColourPalette, Command, ExecuteControl,
    ExecutePage, FxFault, GrabId, GroupMaster, Grouped, HeldLight, InputState, Levels, MadeType,
    Mapping, NewFixture, OutputNumber, PageSize, Patched, PlayId, PlaysChanged, PositionPalette,
    Project, Property, Real, RecordOption, Refusal, SavedCue, SavedTiming, ShowFile,
    StackChaseOrder, StackColour, StackFadeOut, StackPriority, StackSoloGroup, StackSpeed,
    StackTimeUnit, State, StoredLayout, Text, Unopened,
};
use measure::Summary;
use projection::Question;
use rig::GroupProperties;
use rig::choices::Lost;
use rig::contents::Line;
use rig::stage::{Body, Light};
use serde::{Deserialize, Serialize, Serializer};
use show::{Edit, Kind, Ref, Thing};

/// The version of this API. `GET /version` answers it as text. A client that speaks
/// another version does not talk to the engine. Raise it with every change a client of
/// the old version would get wrong.
pub const API_VERSION: u16 = 100;

/// The close code of each connection when the engine stops at a `Stop`, a `StopAndKeep` or a SIGTERM.
/// A fault gives another code, so a page tells a quit from a fault.
pub const CLOSE_STOPPED: u16 = 1001;

/// The lock file of the engine on `port`, to join to the home folder of the user. The engine
/// holds the lock for as long as its process runs, so a client on this machine can wait for
/// its end. It is not in a temp folder: other users can put a link there, and a terminal can
/// have its own `TMPDIR`.
pub fn engine_lock(port: u16) -> String {
    let folder = if cfg!(target_os = "macos") {
        "Library/Caches/Bossylights"
    } else if cfg!(windows) {
        "AppData/Local/Bossylights"
    } else {
        ".cache/bossylights"
    };
    format!("{folder}/engine-{port}.lock")
}

/// What the lock file of an engine holds once it ended after a `Stop`, a `StopAndKeep` or a SIGTERM. It is
/// empty while the engine runs, and after each other end.
pub const STOPPED: &str = "stopped";

/// The last change that `Undo` takes back and the one that `Redo` does again: `null` when there is none.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Steps {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub undo: Option<show::Did>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub redo: Option<show::Did>,
    /// `Undo` changes the light now.
    pub live: bool,
}

/// The fixtures that `Find` and `Highlight` light over each cue stack, by their ids.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct LitNow {
    pub find: Vec<u16>,
    pub highlight: Vec<u16>,
}

/// What a client sends. A key it does not know, here or in any type it carries, refuses
/// the request: a misspelled field would otherwise be ignored without a word.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[expect(
    clippy::large_enum_variant,
    reason = "a client's command has no heap: `Patch` carries its four names in place, `SetGroup` its members. Moved once per request, off the tick thread"
)]
pub enum Request {
    /// Change the state. Answered at once, before the frame that carries it.
    /// A view names its show so a late edit cannot affect another show. The edits that a
    /// connection sends one after the other with one number in `step` are one change for `Undo`:
    /// the stores of one Confirm, one take or one drag. Values of the programmer with no number are 1
    /// step while they change the same property of the same lights.
    Send {
        command: Command,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
        #[cfg_attr(feature = "ts", ts(optional))]
        step: Option<u32>,
    },
    /// Does `request`, which is no `Pressed`, and has its answer. The operator made the press for it
    /// in the window `ago` whole microseconds before the window sent it: only the records have this
    /// time.
    Pressed { ago: u32, request: Box<Self> },
    /// The whole picture, once.
    Query,
    /// The whole picture, then what changed with every frame.
    Subscribe,
    /// Whether the engine works. Its answer passes the answers that still wait, so a slow save does
    /// not look like an engine that is gone.
    Alive,
    /// Stop the engine in an orderly way: answer, close every connection, end.
    Stop,
    /// `Stop`, but the next start offers Play again: macOS ends the app, not the operator.
    StopAndKeep,
    /// Write the current show to its active file, even without a further edit.
    RetrySave,
    /// Looks for the devices on the network now. The search ends when `searching` of a picture is `false`
    /// again.
    SearchNetwork,
    /// Give the show file the name `name` in its folder. Its copies and what `PlayAgain` starts go with
    /// it, and the show goes on.
    RenameShow {
        name: String,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// Write the current show to this file on the engine and autosave there. The file of the show is
    /// only saved. This and each other request for a new file replace a file that is there: the file
    /// selector asks the operator before.
    SaveShowAs {
        path: String,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// Start an empty show in a new file.
    NewShow {
        path: String,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// Replace the current show with an existing file and autosave there.
    OpenShow {
        path: String,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// Write the example show Garage to a fresh file and autosave there.
    OpenExample {
        path: String,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// Open the copy of the time `copy`, of `copies` of the picture, in the new file `path`
    /// and autosave there. The show file from before and the copy stay.
    RecoverCopy {
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        copy: u64,
        path: String,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// A name for a new file in `folder`: `name`, or `name 2`, `name 3` and so on when a show file there
    /// has the name.
    FreeName { folder: String, name: String },
    /// Each type of the library, with the mode for a new fixture.
    Types,
    /// One fixture of the library: its modes, each channel by name and function.
    Fixture {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        maker: Text,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        model: Text,
    },
    /// The FX scripts of the script folders, read at this request (HUE-SCRIPTS-RUN).
    FxScripts,
    /// Stores the FX script `text` as `file` in the folder of the operator, in place of a script of his
    /// with this name. The answer is that of `FxScripts`. A script that does not load is not stored, and it is
    /// in the failures as `file`.
    AddFxScript { file: String, text: String },
    /// What stands on the stage for each fixture of the patch (VISUALIZER-LIVE).
    Bodies,
    /// The light of each fixture in the bytes of the newest frame, after the Grand Master and
    /// Blackout. A client asks when it shows light: nothing goes to the other ones.
    Lights,
    /// What the client shows and wants the light of: `topics` and nothing else, so an empty list ends
    /// all. The light of a topic comes as [`Reply::Light`], and the controls of the selected fixtures as
    /// [`Reply::Choices`].
    Watch {
        #[cfg_attr(feature = "ts", ts(inline))]
        topics: Vec<Watched>,
    },
    /// The load of each running part: its lateness and press latency for each output, the
    /// Playhead, the audio hash and the link to VirtualDJ (LOAD-SUMMARY, VDJ-LINK-LATENCY).
    Load,
    /// What is not as usual in the engine (ENGINE-VIEW).
    Engine(#[cfg_attr(feature = "ts", ts(inline))] Question),
    /// What the engine writes of this session from now on (SESSION-LOG). The answer comes when the
    /// file has each line up to now.
    SessionLog(#[cfg_attr(feature = "ts", ts(inline))] LogSetting),
    /// What the hand did in Doctor (DOCTOR). The answer comes when the file has the results.
    /// `NotACommand` when the engine has no Doctor.
    Doctor(#[cfg_attr(feature = "ts", ts(inline))] DoctorAct),
    /// The Musicky folder of this computer, as the operator typed or selected it (SETTINGS). `None`:
    /// the default folder.
    MusickyFolder { folder: Option<String> },
    /// The desk window drew the changes that the engine sent at `at` ([`Reply::Changed`]).
    Drew {
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        at: u64,
    },
    /// How this window drew the Visualizer in the last second, for the load.
    VisualizerDrew(#[cfg_attr(feature = "ts", ts(inline))] VisualizerDrew),
    /// The controls of patched fixture `fixture`, from the newest patch.
    Controls { fixture: u16 },
    /// Where `quantity` times `of` would go: the first one at the first free place from `from` on. With no
    /// `from`, a pixel panel starts on an empty universe. The command that then adds them at the first of
    /// these places puts them there.
    Places {
        of: NewFixture,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(optional))]
        from: Option<ChannelNumbers>,
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        quantity: NonZeroU16,
    },
    /// How many buttons Fill the page puts on the page `page` now.
    Fills { page: u32 },
    /// The debug mode of `output`: the last bytes that its device took (Q50).
    Sent { output: OutputNumber },
    /// The name that Record gives a cue with the values of the programmer.
    RecordName,
    /// The cue that gives each value that the programmer holds its value below the
    /// programmer: the list of Update (UPDATE-CUE).
    UpdateSources,
    /// Adds each audio file of the folder at `path`, or the audio file at `path`, to the Song list
    /// (SONG-ADD-FOLDER, SONG-DROP).
    AddFolder {
        path: String,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// Opens the song at place `song` of the Song list, counted from 0, with its Playhead at the
    /// start (SONG-OPEN).
    OpenSong {
        song: u32,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// Play: the Playhead of the open song runs from its place on the engine time, and the show
    /// of the open song plays its cue at the Playhead (SONG-PLAY-RUN).
    PlaySong,
    /// Pause: the Playhead of the open song holds at its place (SONG-PLAY-RUN).
    PauseSong,
    /// Stop in Running at the song at place `song` of the Song list, counted from 0. The show of the song that
    /// plays ends as Stop all ends it, and PERFORM turns off. Another song gives no light until it is the
    /// song that plays or its deck gets another one, and PERFORM stays on. Each other cue stack plays on.
    StopSong { song: u32 },
    /// Stop in Running at the cue stack `stack` that the show of the song at place `song` of the Song list plays:
    /// this cue stack ends in the show, and the rest of the song goes on. It plays again at the next Play of the
    /// song, after a jump, and at its next start in the song.
    StopInSong { song: u32, stack: u16 },
    /// Jump: the Playhead of the open song takes the song time `at` in ms at once, forward or
    /// back, and keeps its state: it runs on or it holds (SONG-JUMP).
    JumpSong { at: u32 },
    /// The sound of the song that plays is at `at` in ms: the Playhead with this `placed`
    /// ([`OpenSong::placed`]) goes on from there.
    SongSound { placed: u32, at: u32 },
    /// The player of the desk plays with `speed`, for example 8 to look at a song in a short time. 1 is
    /// normal. PERFORM sets it to 1.
    SongSpeed { speed: u8 },
    /// PERFORM: turns `on` or off. The Playhead of the open song holds at its place. While it is
    /// on, Play, Pause and Jump are refused (SONG-PERFORM).
    PerformSong { on: bool },
    /// Record live turns `on` or off: while the Playhead of the open song runs, what each press
    /// does becomes an action of a take (RECORD-LIVE).
    RecordLive { on: bool },
    /// The cue stacks that played before the engine ended start again (A 213).
    PlayAgain {
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// Leaves nothing to play again, and starts nothing.
    ClosePlayAgain {
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// Stores the name and the text `data` of a screen, or of a new one with `None`. The engine never
    /// reads the text. A `quiet` change is no step of `Undo`, and Lock does not refuse it.
    PutScreen {
        screen: Option<u32>,
        name: String,
        data: String,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(optional, as = "Option<bool>"))]
        quiet: bool,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
        /// As in `Send`.
        #[cfg_attr(feature = "ts", ts(optional))]
        step: Option<u32>,
    },
    RemoveScreen {
        screen: u32,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
        /// As in `Send`.
        #[cfg_attr(feature = "ts", ts(optional))]
        step: Option<u32>,
    },
    /// The things of the show, now and after each change ([`Reply::Things`]).
    Things,
    /// The MIDI profiles that the operator can select ([`Reply::Profiles`]).
    Profiles,
    /// The controls of the MIDI controller `input` of the show ([`Reply::ProfileControls`]).
    ProfileControls { input: u32 },
    /// A press on a button with this function, as a control of a MIDI controller does it.
    Do {
        #[cfg_attr(feature = "ts", ts(inline))]
        function: ButtonFunction,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// Tests the MIDI controller `input` of the show, or ends the tests.
    TestController {
        input: u32,
        functions_off: bool,
        leds: bool,
    },
    /// Makes all of `edits`, or none of them.
    Change {
        #[cfg_attr(feature = "ts", ts(inline))]
        edits: Vec<Edit>,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
        /// As in `Send`.
        #[cfg_attr(feature = "ts", ts(optional))]
        step: Option<u32>,
    },
    /// The desk shows this layout and this page of Execute: the MIDI controller mirrors them
    /// (Q37).
    ShowPlace {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        layout: Text,
        /// The id of the page ([`ShownPage`]).
        page: u32,
        /// While the layout shows, a controller is the control surface of the programmer.
        programs: bool,
        /// The `turn` of the picture that the desk shows. The place is not mirrored when the
        /// controller showed another page since.
        turn: u32,
    },
    /// The desk has this group selected, else these fixtures in this order: the programmer and the MIDI
    /// controller have the same selection.
    Selected {
        fixtures: Vec<u16>,
        #[cfg_attr(feature = "ts", ts(type = "string | null"))]
        group: Option<Text>,
        /// The `selected` of the picture that the desk shows ([`Controller`]). The selection does not count
        /// when the controller selected something since.
        seen: u32,
    },
    /// The desk turned Record on or off: while it is on, a pad of the MIDI controller records too.
    Recording {
        waits: bool,
        /// The name for a new cue stack. With an empty one the name follows the contents.
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        /// The `recorded` of the picture that the desk shows ([`Controller`]). Nothing changes when the
        /// controller turned it on or off since.
        seen: u32,
    },
    /// The operator selected this cue stack: Go, Back and Stop work on it ([`Controller::go`]).
    SelectStack {
        stack: u16,
        /// The show of the window that got the press.
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
    },
    /// What a hand did with a control of the programmer. The engine takes it on the selection of the
    /// moment when its turn comes, after each request before it. All its stores with one number in
    /// `step` are one change for `Undo`, as in `Send`.
    Program {
        #[cfg_attr(feature = "ts", ts(inline))]
        act: Act,
        #[cfg_attr(feature = "ts", ts(optional))]
        show_id: Option<u32>,
        #[cfg_attr(feature = "ts", ts(optional))]
        step: Option<u32>,
    },
}

/// Why the show could not be written where requested.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum SaveFailure {
    ChooseFile,
    InvalidPath,
    AlreadyExists,
    CannotWrite,
    EmptyName,
    SlashInName,
}

/// A page of Execute in a picture: its columns and rows, its id, and its name when the operator gave
/// it one. The id stays while the show is open, and a later page has a higher id. The number of a
/// page is its place in the list, and it goes down when a page before it goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(
    feature = "ts",
    derive(ts_rs::TS),
    ts(type = "[columns: number, rows: number, id: number, name?: string]")
)]
pub struct ShownPage {
    pub page: ExecutePage,
    pub id: u32,
}

impl Serialize for ShownPage {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let PageSize(columns, rows) = self.page.size;
        match self.page.name {
            Some(name) => (columns, rows, self.id, name).serialize(s),
            None => (columns, rows, self.id).serialize(s),
        }
    }
}

/// The copies of the show file: its last saved states (SHOW-COPIES).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ShowCopies {
    /// The time of each copy in ms since 1970, the newest first. The time is also the name
    /// of the copy on the wire.
    #[cfg_attr(feature = "ts", ts(type = "Array<number>"))]
    pub times: Vec<u64>,
    /// The engine could not write the copy of the last saved state.
    pub failed: bool,
}

/// The levels of a universe. The list is empty for a universe that nothing uses.
#[derive(Clone, Copy, Debug)]
pub struct Row<'a>(pub Option<&'a Levels>);

impl Serialize for Row<'_> {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_seq(self.0.into_iter().flat_map(|levels| &levels.0))
    }
}

/// What the engine sends back.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Reply<'a> {
    /// The command is queued for the very next frame.
    Accepted,
    /// `Undo` or `Redo` is done, but a part that somebody changed later stays as it is.
    Kept,
    /// The fixture is patched as `fixture`; its writers are queued for the very next frame.
    Patched {
        fixture: u16,
        /// All of them, when the command added more than 1.
        #[serde(skip_serializing_if = "Vec::is_empty")]
        #[cfg_attr(feature = "ts", ts(as = "Option<Vec<u16>>", optional))]
        fixtures: Vec<u16>,
    },
    /// The copies are patched as these fixtures, and `cues` cues use them.
    Copied { fixtures: Vec<u16>, cues: usize },
    /// The cue stack plays as `play` from the very next frame.
    Started { play: PlayId },
    /// The grab holds from the very next frame.
    Grabbed { grab: GrabId },
    /// The heads look at the point from the very next frame. `far` of them cannot reach it, and they
    /// are at the end of their travel.
    Aimed { far: u16 },
    /// `PutScreen` stored this screen, or `Undo` took back a change of it: then it can be gone.
    Screen { screen: u32 },
    /// The `Change` is done, and it made these things, in the order of its edits.
    Made {
        #[cfg_attr(feature = "ts", ts(inline))]
        made: Vec<Ref>,
    },
    /// All things of the show `show_id`, or those that changed since the last message.
    Things {
        show_id: u32,
        all: bool,
        #[cfg_attr(feature = "ts", ts(inline))]
        things: Vec<Thing>,
        /// The ids of a kind that has an order of its own.
        #[cfg_attr(feature = "ts", ts(inline))]
        order: BTreeMap<Kind, Vec<u32>>,
        #[cfg_attr(feature = "ts", ts(inline))]
        removed: Vec<Ref>,
    },
    /// The answer to `Profiles`.
    Profiles {
        #[cfg_attr(feature = "ts", ts(inline))]
        profiles: Vec<ProfileName>,
    },
    /// The answer to `ProfileControls`. `None` for Generic MIDI: each message is a control, and the
    /// message is its name.
    ProfileControls {
        #[cfg_attr(feature = "ts", ts(inline))]
        controls: Option<Vec<ProfileControl>>,
    },
    /// The engine works. It answers `Alive` and no other request.
    Alive,
    /// The engine stops: every connection closes, then the process ends.
    Stopping,
    /// The server failed while working on it. The picture says what is live.
    Failed,
    /// The command was not taken. Nothing changed.
    Refused { reason: Refusal },
    /// The state, the project, the held levels of every universe and the held parts of
    /// every light.
    Picture {
        /// On the heap, because it has 86 KB and each reply moves through many tasks.
        state: Box<State>,
        project: Box<Project>,
        library: Library,
        /// The number of the last DMX USB Pro that the engine finds now, 0 when there is none: its place in
        /// the order of the USB serial numbers of all adapters that are found or in the show.
        adapters: u8,
        /// The IP address of each DDP device that the engine finds now, with its port, in
        /// order: for example `"192.168.1.50:4048"`.
        #[cfg_attr(feature = "ts", ts(type = "Array<string>"))]
        ddp: &'a [SocketAddrV4],
        /// The devices that an output can send to: those of the outputs by number, then the others.
        devices: &'a [OutputDevice],
        /// A search that a client asked for with [`Request::SearchNetwork`] runs.
        searching: bool,
        /// The audio inputs that the engine finds now, the one that the operator selected, and
        /// its state (AUDIO-INPUT-DEVICE).
        #[cfg_attr(feature = "ts", ts(inline))]
        audio_input: AudioInput<'a>,
        /// The decks of VirtualDJ, and the time between two of their reports (VDJ-DECKS).
        #[cfg_attr(feature = "ts", ts(inline))]
        virtualdj: VirtualDj<'a>,
        /// Every patched fixture, by number.
        patch: &'a [Patched<'a>],
        /// The fixtures that are no LED pixel fixtures, by id: a channel of their mode sets no red,
        /// green, blue or white, so an output for LED pixels shows it as a colour.
        no_led: &'a [u16],
        /// Every group, in the order they were made.
        groups: &'a [Grouped<'a>],
        /// What a value can set on each group, in the order of the groups.
        #[cfg_attr(feature = "ts", ts(inline))]
        group_properties: &'a [GroupProperties<'a>],
        /// Every group master of Playback, in the order they were added (A 37).
        group_masters: &'a [GroupMaster<'a>],
        /// Every colour palette, in the order they were made.
        palettes: &'a [ColourPalette<'a>],
        /// Every position palette, in the order they were made.
        position_palettes: &'a [PositionPalette<'a>],
        /// Every fixture type that the operator made, in the order that he made them.
        types: &'a [MadeType<'a>],
        /// Every saved cue stack, by number.
        cues: &'a [SavedCue],
        /// Every button of Execute, by cue stack.
        buttons: &'a [Button],
        /// Every control in a cell of Execute that is not a cue stack, in the order of
        /// putting (A 138).
        #[cfg_attr(feature = "ts", ts(inline))]
        controls: &'a [ExecuteControl],
        /// The size, the id and the name of each page of Execute, Page 1 first: at least 1 page (A 149,
        /// PAGE-NAMES).
        #[cfg_attr(feature = "ts", ts(inline))]
        pages: &'a [ShownPage],
        /// Whether Execute is locked (Q23).
        locked: bool,
        /// What `Undo` and `Redo` do next.
        steps: Steps,
        /// The fixtures of Find and Highlight.
        lit: LitNow,
        /// The cue stack that the last Record made, `null` when there is none, once the programmer
        /// holds a value again and once the show does not have it (RECORD-RESULT).
        recorded: Option<u16>,
        /// Whether the switch "Cue only" is on ([`Command::SetCueOnly`]).
        cue_only: bool,
        /// The priority level of every saved cue stack, by cue stack.
        priorities: &'a [StackPriority],
        /// The Fade out of every saved cue stack, by cue stack.
        fade_outs: &'a [StackFadeOut],
        /// The solo group of each saved cue stack in a solo group, by cue stack (A 48).
        solo_groups: &'a [StackSoloGroup],
        /// The order of each saved cue stack, by cue stack (A 52).
        chase_orders: &'a [StackChaseOrder],
        /// The timing of each saved cue stack, by cue stack (A 54).
        timings: &'a [SavedTiming],
        /// The Speed of each saved cue stack, by cue stack (A 132).
        #[cfg_attr(feature = "ts", ts(inline))]
        speeds: &'a [StackSpeed],
        /// The Time unit of each saved cue stack, by cue stack (CHASE-BEATS).
        #[cfg_attr(feature = "ts", ts(inline))]
        time_units: &'a [StackTimeUnit],
        /// The cue stacks of the phases, in the show file and in This song (SONG-SHOW).
        #[cfg_attr(feature = "ts", ts(inline))]
        phase_stacks: PhaseStacks<'a>,
        /// The cue stacks of the show of the open song that sound now, from the lowest level.
        /// None while the show does not play (SONG-SHOW).
        #[cfg_attr(feature = "ts", ts(inline))]
        song_stacks: &'a [SongStack],
        /// The songs that give light now, the one that plays first.
        #[cfg_attr(feature = "ts", ts(inline))]
        playing_songs: &'a [PlayingSong],
        /// The cue stacks that wait under a newer one.
        #[cfg_attr(feature = "ts", ts(inline))]
        covered: &'a [CoveredStack],
        /// The cue stacks that others override now, fully or partly.
        #[cfg_attr(feature = "ts", ts(inline))]
        overridden: &'a [OverriddenStack],
        /// The colour of each saved cue stack that has one, by cue stack (A 242).
        #[cfg_attr(feature = "ts", ts(inline))]
        colours: &'a [StackColour],
        /// The cue stacks whose light flashes: a song gives a new cue of one at most 2 bars.
        flashes: &'a [u16],
        /// The Default Fade out: the Fade out of each new cue stack, in seconds (M21).
        default_fade_out: Real,
        /// The layouts that the operator stored, in the order of storing (A 72).
        layouts: &'a [StoredLayout],
        /// The screens that clients stored, in the order of their ids.
        #[cfg_attr(feature = "ts", ts(inline))]
        screens: Vec<&'a Screen>,
        /// The room of the Visualizer with the place of each fixture (VISUALIZER-ROOM).
        room: &'a RoomPicture,
        /// The mappings of the controls of the MIDI controllers (Q37).
        mappings: &'a [Mapping],
        /// The changes that wait until the operator accepts or rejects them.
        waiting: &'a [WaitingChange],
        /// The cues of the show of each song that has one.
        #[cfg_attr(feature = "ts", ts(inline))]
        song_cues: &'a [SongCues],
        /// The phases of each song that has only those of the operator (PHASE-EDIT): the desk has no
        /// data of it. For each other song, `songs` has them with his corrections.
        #[cfg_attr(feature = "ts", ts(inline))]
        song_phases: &'a [SongPhases],
        #[cfg_attr(feature = "ts", ts(inline))]
        auto_dj: &'a AutoDj,
        /// What the rules of Auto-DJ select in each song of the Song list, also while it is off.
        #[cfg_attr(feature = "ts", ts(inline))]
        song_rules: Vec<&'a SongRules>,
        /// Every song of the Song list, in the order of adding.
        #[cfg_attr(feature = "ts", ts(inline))]
        songs: &'a [Song<'a>],
        /// The open song of the layout Song and its Playhead (SONG-OPEN).
        #[cfg_attr(feature = "ts", ts(inline))]
        open_song: OpenSong,
        /// The song that plays: the header of the Timeline, the Song list, the sound and Record live read it.
        #[cfg_attr(feature = "ts", ts(inline))]
        song_that_plays: SongThatPlays,
        /// Record live of the open song (RECORD-LIVE).
        #[cfg_attr(feature = "ts", ts(inline))]
        record_live: RecordLive<'a>,
        /// The MIDI controller, and what it mirrors (Q37).
        #[cfg_attr(feature = "ts", ts(inline))]
        controller: Controller<'a>,
        /// The choice for the session log, and its file (SESSION-LOG).
        #[cfg_attr(feature = "ts", ts(inline))]
        session_log: &'a SessionLog,
        /// The Musicky folder, and what the desk reads below it (SETTINGS).
        #[cfg_attr(feature = "ts", ts(inline))]
        musicky: &'a Musicky,
        /// Doctor. `None` when the engine has none (`--doctor-checks`, `--doctor`).
        #[cfg_attr(feature = "ts", ts(inline))]
        doctor: Option<&'a Doctor>,
        /// The attribute that shows and the selection.
        #[cfg_attr(feature = "ts", ts(inline))]
        programmer: Programmer<'a>,
        /// Whether the patch, the groups and the cue stacks are kept in a show file.
        show: ShowFile,
        /// Whether changes are lost when the engine stops now. The question before a quit says it.
        lost_at_quit: bool,
        show_id: u32,
        /// The name of the show file without its extension. `None` while the show has no file,
        /// and until the engine tells the file of a new show.
        show_name: Option<&'a str>,
        /// The folder of the show file. `None` as `show_name`.
        show_folder: Option<&'a str>,
        recent_files: &'a [String],
        /// The copies of the show file. `None` while the show has no file or the engine keeps
        /// no copies, and until the engine tells the file of a new show.
        #[cfg_attr(feature = "ts", ts(inline))]
        copies: Option<&'a ShowCopies>,
        /// The files and the folders that the engine waits for: macOS asks the operator whether the
        /// app may use a folder, or a disk is slow or gone. The oldest wait is first.
        file_waits: Vec<&'a str>,
        /// The cue stacks that `PlayAgain` starts, by cue stack, in the order of their starts.
        /// Empty when there is nothing to play again.
        play_again: &'a [u16],
        /// The levels that the raw channels hold, universe by universe.
        #[cfg_attr(feature = "ts", ts(type = "Array<Array<number>>"))]
        universes: Vec<Row<'a>>,
        /// The bytes of the last frame, every universe: what the outputs send.
        #[cfg_attr(feature = "ts", ts(type = "Array<Array<number>>"))]
        frame: Vec<Row<'a>>,
        /// Every light that holds a part, by number.
        lights: &'a [HeldLight],
        /// Every channel that the programmer holds in Channels, as runs of held channels
        /// (PROGRAMMER-CHANNELS).
        #[cfg_attr(feature = "ts", ts(inline))]
        held_channels: &'a [HeldChannels],
        /// The Record option of the programmer (A 126).
        #[cfg_attr(feature = "ts", ts(inline))]
        record_option: RecordOption,
        /// The work of the running parts of the engine.
        #[cfg_attr(feature = "ts", ts(inline))]
        load: Box<Load>,
    },
    /// A new frame: the state, its bytes, and the channels and the lights whose held
    /// values changed since the last message.
    Changed {
        /// The engine time at which the engine sent it, in ns since the engine started: `Drew`
        /// gives it back.
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        at: u64,
        /// It has no plays: `plays` has those that changed.
        state: Box<State>,
        /// The running cue stacks that changed since the last message, and those that ended.
        #[serde(skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional, inline))]
        plays: Option<PlaysChanged>,
        project: Box<Project>,
        library: Library,
        /// The number of the last DMX USB Pro that the engine finds now, 0 when there is none: its place in
        /// the order of the USB serial numbers of all adapters that are found or in the show.
        adapters: u8,
        /// The IP address of each DDP device that the engine finds now, with its port, in
        /// order: for example `"192.168.1.50:4048"`.
        #[cfg_attr(feature = "ts", ts(type = "Array<string>"))]
        ddp: &'a [SocketAddrV4],
        /// The devices that an output can send to: those of the outputs by number, then the others.
        #[serde(skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        devices: Option<&'a [OutputDevice]>,
        /// A search that a client asked for with [`Request::SearchNetwork`] runs.
        searching: bool,
        /// The audio inputs that the engine finds now, the one that the operator selected, and
        /// its state (AUDIO-INPUT-DEVICE).
        #[cfg_attr(feature = "ts", ts(inline))]
        audio_input: AudioInput<'a>,
        /// The decks of VirtualDJ, and the time between two of their reports, when they changed
        /// since the last message, else `None` (VDJ-DECKS).
        #[cfg_attr(feature = "ts", ts(inline))]
        virtualdj: Option<VirtualDj<'a>>,
        /// The whole patch when it changed since the last message, else `None`.
        patch: Option<&'a [Patched<'a>]>,
        /// The fixtures that are no LED pixel fixtures when the patch changed since the last message,
        /// else `None`.
        no_led: Option<&'a [u16]>,
        /// Every group when the patch changed since the last message, else `None`.
        groups: Option<&'a [Grouped<'a>]>,
        /// What a value can set on each group when the patch changed since the last message, else
        /// `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        group_properties: Option<&'a [GroupProperties<'a>]>,
        /// Every group master of Playback when the patch changed since the last message,
        /// else `None`.
        group_masters: Option<&'a [GroupMaster<'a>]>,
        /// Every colour palette when the patch changed since the last message, else `None`.
        palettes: Option<&'a [ColourPalette<'a>]>,
        /// Every position palette when the patch changed since the last message, else
        /// `None`.
        position_palettes: Option<&'a [PositionPalette<'a>]>,
        /// Every fixture type that the operator made, when the patch changed since the last message,
        /// else `None`.
        types: Option<&'a [MadeType<'a>]>,
        /// Every saved cue stack when they changed since the last message, else `None`.
        cues: Option<&'a [SavedCue]>,
        /// Every button of Execute when the show changed since the last message, else
        /// `None`.
        buttons: Option<&'a [Button]>,
        /// Every control in a cell of Execute that is not a cue stack when the show changed
        /// since the last message, else `None` (A 138).
        #[cfg_attr(feature = "ts", ts(inline))]
        controls: Option<&'a [ExecuteControl]>,
        /// The size, the id and the name of each page of Execute when the show changed since the last
        /// message, else `None` (A 149, PAGE-NAMES).
        #[cfg_attr(feature = "ts", ts(inline))]
        pages: Option<&'a [ShownPage]>,
        /// Whether Execute is locked (Q23) when it changed since the last message, else
        /// `None`.
        locked: Option<bool>,
        /// What `Undo` and `Redo` do next when it changed since the last message, else `None`.
        steps: Option<Steps>,
        /// The fixtures of Find and Highlight when they changed since the last message, else `None`.
        lit: Option<LitNow>,
        /// The cue stack that the last Record made, or `null`, when it changed since the last
        /// message. No key when it did not.
        #[serde(skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional, as = "Option<Option<u16>>"))]
        recorded: Option<Option<u16>>,
        /// `cue_only` when it changed since the last message, else `None`.
        cue_only: Option<bool>,
        /// Whether a MIDI controller of the show was pressed or moved since the last message. The
        /// window then shows its texts at once.
        controller_input: bool,
        /// The priority level of every saved cue stack when the show changed since the last
        /// message, else `None`.
        priorities: Option<&'a [StackPriority]>,
        /// The Fade out of every saved cue stack when the show changed since the last message,
        /// else `None`.
        fade_outs: Option<&'a [StackFadeOut]>,
        /// The solo group of each saved cue stack in a solo group when the show changed since
        /// the last message, else `None` (A 48).
        solo_groups: Option<&'a [StackSoloGroup]>,
        /// The order of each saved cue stack when the show changed since the last
        /// message, else `None` (A 52).
        chase_orders: Option<&'a [StackChaseOrder]>,
        /// The timing of each saved cue stack when the show changed since the last
        /// message, else `None` (A 54).
        timings: Option<&'a [SavedTiming]>,
        /// The Speed of each saved cue stack when the show changed since the last message,
        /// else `None` (A 132).
        #[cfg_attr(feature = "ts", ts(inline))]
        speeds: Option<&'a [StackSpeed]>,
        /// The Time unit of each saved cue stack when the show changed since the last message,
        /// else `None` (CHASE-BEATS).
        #[cfg_attr(feature = "ts", ts(inline))]
        time_units: Option<&'a [StackTimeUnit]>,
        /// The cue stacks of the phases when they changed since the last message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        phase_stacks: Option<PhaseStacks<'a>>,
        /// The cue stacks of the show of the open song when they changed since the last
        /// message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        song_stacks: Option<&'a [SongStack]>,
        /// The songs that give light now, when they changed since the last message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        playing_songs: Option<&'a [PlayingSong]>,
        /// The cue stacks that wait under a newer one, when they changed since the last message, else
        /// `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        covered: Option<&'a [CoveredStack]>,
        /// The cue stacks that others override now, when they changed since the last message, else
        /// `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        overridden: Option<&'a [OverriddenStack]>,
        /// The colour of each saved cue stack that has one when the show changed since the
        /// last message, else `None` (A 242).
        #[cfg_attr(feature = "ts", ts(inline))]
        colours: Option<&'a [StackColour]>,
        /// The cue stacks whose light flashes when the show changed since the last message, else
        /// `None`.
        flashes: Option<&'a [u16]>,
        /// The Default Fade out when the show changed since the last message, else `None`.
        default_fade_out: Option<Real>,
        /// The stored layouts when the show changed since the last message, else `None`
        /// (A 72).
        layouts: Option<&'a [StoredLayout]>,
        /// The screens that changed since the last message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        screens: Option<ScreensChanged<'a>>,
        /// The room of the Visualizer when it changed since the last message, else `None`.
        room: Option<&'a RoomPicture>,
        /// The mappings when the show changed since the last message, else `None` (Q37).
        mappings: Option<&'a [Mapping]>,
        /// The changes that wait when the list changed since the last message, else `None`.
        waiting: Option<&'a [WaitingChange]>,
        /// The cues of the show of each song when the show changed since the last message,
        /// else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        song_cues: Option<&'a [SongCues]>,
        /// These phases when they changed since the last message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        song_phases: Option<&'a [SongPhases]>,
        /// Auto-DJ when it changed since the last message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        auto_dj: Option<&'a AutoDj>,
        /// What the rules select in each song when the Song list changed since the last message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        song_rules: Option<Vec<&'a SongRules>>,
        /// What the rules select in each song in which it changed since the last message, while the Song list
        /// has the same songs.
        #[cfg_attr(feature = "ts", ts(inline))]
        changed_song_rules: Vec<&'a SongRules>,
        /// Every song of the Song list when it changed since the last message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        songs: Option<&'a [Song<'a>]>,
        /// The open song and its Playhead when they changed since the last message, else `None`
        /// (SONG-OPEN).
        #[cfg_attr(feature = "ts", ts(inline))]
        open_song: Option<OpenSong>,
        /// The song that plays when it changed since the last message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        song_that_plays: Option<SongThatPlays>,
        /// Record live when it changed since the last message, else `None` (RECORD-LIVE).
        #[cfg_attr(feature = "ts", ts(inline))]
        record_live: Option<RecordLive<'a>>,
        /// The MIDI controller, and what it mirrors, when they changed since the last message,
        /// else `None` (Q37).
        #[cfg_attr(feature = "ts", ts(inline))]
        controller: Option<Controller<'a>>,
        /// The choice for the session log, and its file, when they changed since the last message,
        /// else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        session_log: Option<&'a SessionLog>,
        /// The Musicky folder when it, or what the desk reads below it, changed since the last
        /// message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        musicky: Option<&'a Musicky>,
        /// Doctor when it changed since the last message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        doctor: Option<&'a Doctor>,
        /// The attribute that shows and the selection when they changed since the last message,
        /// else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        programmer: Option<Programmer<'a>>,
        /// Whether the patch, the groups and the cue stacks are kept in a show file.
        show: ShowFile,
        /// Whether changes are lost when the engine stops now. The question before a quit says it.
        lost_at_quit: bool,
        show_id: u32,
        /// The name of the show file when it changed since the last message, else `None`.
        show_name: Option<&'a str>,
        /// As `show_name`.
        show_folder: Option<&'a str>,
        recent_files: Option<&'a [String]>,
        /// The copies of the show file when the files of the show changed since the last
        /// message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        copies: Option<&'a ShowCopies>,
        /// As in the picture, when they changed since the last message, else `None`.
        file_waits: Option<Vec<&'a str>>,
        /// The cue stacks that `PlayAgain` starts when they changed since the last message,
        /// else `None`.
        play_again: Option<&'a [u16]>,
        channels: &'a [ChannelLevel],
        /// The bytes of this frame, every universe: the whole frame each time, never a
        /// change (DP5.1).
        #[cfg_attr(feature = "ts", ts(type = "Array<Array<number>>"))]
        frame: Vec<Row<'a>>,
        /// Every light whose held parts changed, as it holds them now: a part let go is
        /// `None`.
        lights: &'a [HeldLight],
        /// Every channel that the programmer holds in Channels when one more or one less is held
        /// since the last message, else `None`. The value of each is in `channels`.
        #[cfg_attr(feature = "ts", ts(inline))]
        held_channels: Option<&'a [HeldChannels]>,
        /// The Record option of the programmer when it changed since the last message, else
        /// `None` (A 126).
        #[cfg_attr(feature = "ts", ts(inline))]
        record_option: Option<RecordOption>,
        /// The work of the running parts of the engine when it changed since the last
        /// message, else `None`.
        #[cfg_attr(feature = "ts", ts(inline))]
        load: Option<Box<Load>>,
    },
    /// The answer to `Types`, by maker and model. Empty while the library is not read.
    Types {
        #[cfg_attr(feature = "ts", ts(inline))]
        types: &'a [FixtureType<'a>],
    },
    /// The answer to `Fixture`.
    Fixture {
        maker: &'a str,
        model: &'a str,
        kind: FixtureKind<'a>,
        modes: &'a [ModeChannels<'a>],
        /// The properties that a value can set on the fixture in each of `modes`.
        #[cfg_attr(feature = "ts", ts(inline))]
        takes: &'a [Vec<Taken>],
    },
    /// The answer to `FreeName`.
    FreeName { name: String },
    /// The answer to `FxScripts`, in the order of the files' names.
    FxScripts {
        #[cfg_attr(feature = "ts", ts(inline))]
        scripts: &'a [FxScript],
        #[cfg_attr(feature = "ts", ts(inline))]
        failures: &'a [FxFailure],
    },
    /// The answer to `Bodies`, in the order of the patch.
    Bodies { bodies: &'a [Body] },
    /// The answer to `Lights`, in the order of the patch: the light in the bytes of the
    /// last picture that the connection got.
    Lights {
        fixtures: &'a [Light],
        /// Each fixture with a channel in a universe that no output sends.
        no_output: &'a [u16],
    },
    /// The light of a topic of `Watch`. It answers no request: it comes when the light is another one,
    /// and it can come before the answer to `Watch`.
    Light(#[cfg_attr(feature = "ts", ts(inline))] &'a TopicLight),
    /// The controls of the selected fixtures of a topic of `Watch`, and what is `lost` of the selection.
    /// `slower` says that the colour wheel of one of them is slower than its FX.
    /// It answers no request, as `Light`: it comes when a control or its value is another one.
    Choices {
        id: u32,
        #[cfg_attr(feature = "ts", ts(inline))]
        controls: &'a [ChoiceShown<'a>],
        #[cfg_attr(feature = "ts", ts(inline))]
        lost: &'a [Lost],
        #[serde(skip_serializing_if = "core::ops::Not::not")]
        #[cfg_attr(feature = "ts", ts(optional, as = "Option<bool>"))]
        slower: bool,
    },
    /// The lines of the cue of a topic of `Watch`. It answers no request, as `Light`: it comes when a line is
    /// another one. A cue that is not in the show has none.
    CueContents {
        id: u32,
        #[cfg_attr(feature = "ts", ts(inline))]
        lines: &'a [Line],
        /// Whether the cue shows something other than the cue before it.
        changes: bool,
    },
    /// The answer to `Load` and `GET /load`: completed samples from the picture (A 185)
    /// and the wait for each output at the time of the request.
    Load {
        #[cfg_attr(feature = "ts", ts(inline))]
        outputs: &'a [OutputLoad],
        #[cfg_attr(feature = "ts", ts(inline))]
        playhead: Option<Summary>,
        #[cfg_attr(feature = "ts", ts(inline))]
        playhead_error: Option<Summary>,
        /// Each FX that runs, with its work and the pictures of its script.
        #[cfg_attr(feature = "ts", ts(inline))]
        fx: &'a [FxLoad],
        #[cfg_attr(feature = "ts", ts(inline))]
        all_scripts: AllScriptsLoad,
        /// The script of each FX that runs, and each script that does not answer a preview.
        #[cfg_attr(feature = "ts", ts(inline))]
        scripts: &'a [ScriptLoad],
        #[cfg_attr(feature = "ts", ts(inline))]
        audio_hash: Option<Summary>,
        /// The work of the audio input on each push of samples of the device.
        #[cfg_attr(feature = "ts", ts(inline))]
        audio_input: Option<Summary>,
        /// The latency of each MIDI controller of the show, from its message to the command.
        #[cfg_attr(feature = "ts", ts(inline))]
        controllers: Vec<ControllerLoad>,
        /// The work of the midi thread on each read of bytes of a controller.
        #[cfg_attr(feature = "ts", ts(inline))]
        controller: Option<Summary>,
        #[cfg_attr(feature = "ts", ts(inline))]
        song_data: Option<Summary>,
        /// The time of each calculation of the light of a song for its waveform.
        #[cfg_attr(feature = "ts", ts(inline))]
        song_light: Option<Summary>,
        #[cfg_attr(feature = "ts", ts(inline))]
        link: LinkLoad,
        #[cfg_attr(feature = "ts", ts(inline))]
        previews: PreviewLoad,
        /// The time of each round that calculated the controls of a topic of `Watch`, for 1 picture.
        #[cfg_attr(feature = "ts", ts(inline))]
        choices: Option<Summary>,
        /// How each window draws the Visualizer or the pictures of the rig.
        #[cfg_attr(feature = "ts", ts(inline))]
        visualizer: VisualizerLoad,
    },
    /// The answer to `Engine`.
    Engine(#[cfg_attr(feature = "ts", ts(inline))] &'a EngineView),
    /// The answer to `Controls`: the fixture's own cell first, then its cells in order.
    Controls {
        fixture: u16,
        cells: &'a [Cell<'a>],
        /// Its channels with strobes or speeds, as the attribute Beam shows them.
        #[cfg_attr(feature = "ts", ts(inline))]
        speeds: &'a [SpeedChannel<'a>],
        /// How far it pans and tilts: 0 on an axis that it does not have.
        travel: Degrees,
        /// The properties that a value can set on it.
        #[cfg_attr(feature = "ts", ts(inline))]
        takes: &'a [Taken],
    },
    /// The answer to `Places`: the address of each fixture.
    Places { at: Vec<ChannelNumbers> },
    /// The answer to `Fills`.
    Fills {
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        buttons: usize,
    },
    /// A requested show save did not complete.
    SaveFailed { why: SaveFailure },
    /// The show did not open. The current show stays live.
    OpenFailed { why: Unopened },
    /// The answer to `Sent`: the last bytes that the output's device took, from address 1
    /// of universe `first`. Empty until the device takes a frame.
    Sent {
        output: u8,
        /// Each universe in the bytes, one after the other, and how many of its channels. In a test
        /// the first 512 bytes are the channels of the test, whatever the universes are.
        universes: Vec<(u16, usize)>,
        bytes: &'a [u8],
    },
    /// The answer to `RecordName`.
    RecordName { name: String },
    /// The answer to `UpdateSources`, from the newest frame: each value that the programmer
    /// holds, with the cue that gives the value below it, and the cues that are active. The
    /// values with a cue come first, in the order of the cue stacks and of their cues.
    UpdateSources {
        #[cfg_attr(
            feature = "ts",
            ts(
                type = "Array<{ held: { Light: { light: number, property: Property } } | { Channels: { fixture: number, first: number, last: number } }, cue: { stack: number, cue: number, palette: string | null } | null }>"
            )
        )]
        sources: &'a [UpdateSource],
        #[cfg_attr(feature = "ts", ts(type = "Array<{ stack: number, cue: number }>"))]
        active: &'a [ActiveCue],
    },
    /// The answer to `AddFolder` when the engine could not read the folder or one of its
    /// files, `with` the system's error number when it gave one. It added the songs of the
    /// files that it could read.
    AddFolderFailed { with: Option<i32> },
}

/// A reply goes through many tasks, and a build with no optimization keeps each of its moves on the stack: a
/// large part of it is on the heap.
const _: () = assert!(size_of::<Reply<'_>>() <= 4 * 1024);

/// An FX script that the engine can load: its file, the name that the script gives, how many
/// colours it takes, and its settings.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FxScript {
    pub file: String,
    pub name: String,
    pub colours: u8,
    /// It follows the music.
    pub music: bool,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub properties: Vec<FxProperty>,
}

/// A setting of an FX script: the name that the script has for it, the name for the operator, the
/// values that it takes, and its value while the operator gives it no other one.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FxProperty {
    pub name: String,
    pub display: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub kind: FxPropertyKind,
    pub value: String,
    /// The setting changes the picture only while all of these are met.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub needs: Vec<FxNeed>,
}

/// What a setting needs of another setting of its script, by the name that the script has for it: 1 of
/// `values`, or with no value a number above 0.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FxNeed {
    pub name: String,
    pub values: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxPropertyKind {
    /// One of these texts.
    List(Vec<String>),
    /// A whole number from `min` to `max`.
    Range {
        min: i32,
        max: i32,
    },
    /// A number, with its limits when the script gives them.
    Float {
        limits: Option<(f64, f64)>,
    },
    Text,
}

/// A file of a script folder that the engine cannot load, and why.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FxFailure {
    /// The full path of the file, or of the folder when the engine cannot read the folder.
    pub path: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub why: FxFault,
}

/// The audio input, as the picture has it.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct AudioInput<'a> {
    /// The name of each audio input that the engine finds, in the order of the system.
    #[cfg_attr(feature = "ts", ts(type = "Array<string>"))]
    pub devices: &'a [Text],
    /// The name that the operator selected, or `None` for no input. The engine may not find it.
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub chosen: Option<Text>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub state: InputState,
    /// The level of the sound in dB, from -60 to 0.
    pub level: i8,
}

/// One value that the programmer holds, and the cue that gives the value below the
/// programmer, `None` when no cue controls it (UPDATE-ADD).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct UpdateSource {
    pub held: HeldValue,
    pub cue: Option<SourceCue>,
}

/// A value that the programmer holds: `property` of the light `light`, the raw channels
/// `first` to `last` of the fixture `fixture`, each counted from 1, or its FX with this key.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub enum HeldValue {
    Light { light: u32, property: Property },
    Channels { fixture: u16, first: u16, last: u16 },
    Fx { key: u32 },
}

/// The cue `cue` of the cue stack `stack`, counted from 1. `palette` is the name of the
/// palette that the cue refers to for a colour or a position, else `None`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SourceCue {
    pub stack: u16,
    pub cue: u16,
    pub palette: Option<Text>,
}

/// A cue that is active now: the cue `cue` of the cue stack `stack`, counted from 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ActiveCue {
    pub stack: u16,
    pub cue: u16,
}

/// Channels one after the other in a universe that the programmer holds: `count` channels from
/// `address`, counted from 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct HeldChannels {
    pub universe: u16,
    pub address: u16,
    pub count: u16,
}
