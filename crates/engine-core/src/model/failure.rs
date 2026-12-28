//! Rejected input and output-opening failures, shared at checked boundaries.

use super::model_light::Property;
use super::model_output::Rate;
use super::model_text::Text;
use serde::Serialize;

/// Why the engine cannot load a file of a script folder, or why a script draws no new picture. The
/// UI has the words: `text` is only the start of the message of the script or of the engine that
/// runs it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FxFault {
    /// `with` is the system's error number when it gave one.
    CannotRead { with: Option<i32> },
    /// A folder, a pipe or a device with the name of a script.
    NotAFile,
    /// The text is not JavaScript.
    Syntax {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        text: Text,
    },
    /// The script does not do what the engine needs from a script.
    Contract {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        text: Text,
    },
    /// The script threw an error when it started, so it draws nothing.
    ThrownAtStart {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        text: Text,
    },
    /// The script threw an error when it drew a frame.
    Thrown {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        text: Text,
    },
    /// The script needs too much work or memory.
    Limit,
    /// The script does not take the setting `name`. It draws with the other ones.
    Setting {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
}

/// Why an output's device could not be opened ([`Refusal::CannotOpen`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum OpenFailure {
    /// The device or socket refused, `with` the system's error number when it gave one.
    Device { with: Option<i32> },
    /// The output's thread could not start.
    Thread,
    /// Nothing could be opened now: the engine stopped, or the old device was not given
    /// back in time.
    Unavailable,
}

/// Why a command was not taken.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Refusal {
    /// Not one of the listed requests or commands, or not in their shape.
    NotACommand,
    /// This engine's universes are 1 to `universes`.
    NoSuchUniverse {
        universes: u16,
    },
    /// Addresses are 1 to 512.
    NoSuchAddress,
    /// More commands are waiting than the engine takes in one frame. Send again.
    QueueFull,
    /// The tick thread failed. This engine can no longer apply a command.
    TickFailed,
    /// The output's device or socket could not be opened, and why.
    CannotOpen {
        why: OpenFailure,
    },
    /// The library has no fixture of that maker and model.
    NoSuchFixture,
    /// The output's device is being opened. Send again once it is open.
    Opening,
    /// This kind of output sends at most `most` frames a second (a USB DMX adapter 44).
    TooFast {
        most: Rate,
    },
    /// This kind of output takes at most `most` universes.
    TooManyUniverses {
        most: u16,
    },
    /// The fixture has no mode of that name.
    NoSuchMode,
    /// The mode's `channels` run past the engine's last universe from there.
    PastTheEnd {
        channels: u16,
    },
    /// The fixture would run over universes `first` to `last`, and no output streams
    /// them all as one run.
    NotStreamed {
        first: u16,
        last: u16,
    },
    /// Output `output` streams the fixture's channel at `universe`, `address` and never
    /// sends it: its run ends in channels that make no whole unit (a pixel, for some kinds).
    NotSent {
        output: u8,
        universe: u16,
        address: u16,
    },
    /// Then fixture `fixture` would lose a channel: no output would stream every universe
    /// it runs over, or an output would stream one of its channels and never send it.
    StreamsFixture {
        fixture: u16,
    },
    /// The fixture would be on a channel of fixture `fixture`: no two fixtures share one.
    Overlaps {
        fixture: u16,
    },
    /// The fixture's lights do not fit in the lights the engine has left.
    NoLightsLeft,
    /// No fixture is patched with that number.
    NotPatched,
    /// No patched fixture has that light.
    NoSuchLight,
    /// The fixture has no channel of that number.
    NoSuchChannel,
    /// A pan or tilt limit is outside the travel of the fixture, or its minimum is above
    /// its maximum.
    OutsideTravel,
    /// A maximum intensity is above 100%.
    AboveFull,
    /// No group has that name.
    NoSuchGroup,
    /// No palette has that name.
    NoSuchPalette,
    /// A group has at most `most` members ([`crate::Members::MOST`] says why).
    TooManyMembers {
        most: u16,
    },
    /// The desk has at most `most` group masters ([`crate::GROUP_MASTERS`]).
    TooManyGroupMasters {
        most: u16,
    },
    /// The desk has at most `most` XY pads in Execute ([`crate::CellControl::XY_PADS`]).
    TooManyXyPads {
        most: u16,
    },
    /// The desk has at most `most` cells of colour palettes in Execute
    /// ([`crate::CellControl::COLOUR_PALETTES`]).
    TooManyColourPalettes {
        most: u16,
    },
    /// The desk stores at most `most` layouts ([`crate::StoredLayout::MOST`]).
    TooManyLayouts {
        most: u16,
    },
    /// The desk stores at most `most` mappings of MIDI controllers ([`crate::Mapping::MOST`]).
    TooManyMappings {
        most: u16,
    },
    /// The desk stores no layout of that name that can have another name: a layout of the desk
    /// keeps its name.
    NoSuchLayout,
    /// The new name of a layout is empty, or a layout of the desk or a stored layout has it.
    InvalidLayoutName,
    /// The new name of a cue stack is empty, or another cue stack has it (A 152).
    InvalidStackName,
    /// The new name of a group or of a palette is empty, or another one of its kind has it.
    InvalidName,
    /// Another page of Execute has the new name of a page, or can show it as its number, for
    /// example "Page 3" (PAGE-NAMES).
    InvalidPageName,
    /// Execute keeps its only page (CELL-REMOVE).
    LastPage,
    /// A grid has 1 to `most` cells ([`crate::Grid::MOST`]). For Add page: Execute has
    /// `most` pages ([`crate::Button::PAGES`]).
    GridSize {
        most: u16,
    },
    /// A member of the group would have no cell in its grid. Or a button of Execute is
    /// not on a page of Execute, fills no cell, or fills a cell past the columns or the rows
    /// of its page. Or a page of Execute is not there.
    OutsideGrid,
    /// A page has `least` to `most` columns ([`crate::PageSize::check`]).
    PageColumns {
        least: u16,
        most: u16,
    },
    /// A page has `least` to `most` rows ([`crate::PageSize::check`]).
    PageRows {
        least: u16,
        most: u16,
    },
    /// A button or a control of Execute fills a cell in the last column of its page: fewer
    /// columns would cut it.
    ControlInLastColumn,
    /// A button or a control of Execute fills a cell in the last row of its page: fewer rows
    /// would cut it.
    ControlInLastRow,
    /// Another member of the group is on that cell. Or the button of Execute fills a
    /// cell that another button on its page fills. For Record: each cell of each page of
    /// Execute is filled.
    CellTaken,
    /// Execute is locked: the layout does not change, and no cue stack and no cue goes (Q23).
    Locked,
    /// PERFORM is on: Doctor only reads, and starts no check (DOCTOR).
    DoctorReads,
    /// Doctor gives no light: a cue stack plays, the Grand Master is not at full, Blackout is on or
    /// PERFORM is on (DOCTOR-LIGHT).
    DoctorNeedsQuiet,
    /// The cue is the only one of its cue stack: `RemoveStack` takes the full cue stack.
    LastCue,
    /// The group has no such member.
    NotInGroup,
    /// Then the show file would be longer than its `most` bytes, and would not open.
    ShowFileFull {
        most: u32,
    },
    /// No cue stack is saved with that number.
    NoSuchStack,
    /// No output is set with that number.
    NoSuchOutput,
    /// The cue stack would refer to itself through its references: a loop (A 61).
    StackCycle,
    WorkLimit,
    /// Cue stack `stack` uses it: a saved cue stack's target, or a play of the cue stack.
    StackInUse {
        stack: u16,
    },
    /// At most `most` cue stacks are saved.
    TooManyCues {
        most: u16,
    },
    /// Record: the programmer holds no value.
    EmptyProgrammer,
    /// `Undo`: no change is there to take back (UNDO).
    NothingToUndo,
    /// Record: a cue has at most `most` entries ([`crate::Cue::MOST`]).
    TooManyEntries {
        most: u16,
    },
    /// Every play slot is taken. Release a play first.
    PlayFull,
    /// Light `light` (counted from 1) has a wheel for `property` but no slot that shows
    /// the value: a gobo that the wheel does not have. Or a fixture mixes colour beside a
    /// colour wheel that has no neutral slot to hold.
    Unsupported {
        light: u16,
        property: Property,
    },
    /// Another change came first: the command was checked against the project, the
    /// patch or the show as they were before it. Nothing changed. Send it again.
    Stale,
    /// The group has no members: a saved cue stack's target names at least one light.
    EmptyGroup,
    /// The grabs keep `most` runs of lights. Release a grab first.
    GrabFull {
        most: u32,
    },
    /// At most `most` edits and saves of one connection wait for their replies. Send it
    /// again after a reply.
    TooManyEdits {
        most: u16,
    },
    /// At most `most` replies of one connection wait. Send it again after a reply.
    TooManyWaiting {
        most: u16,
    },
    /// PERFORM is on: the Playhead follows VirtualDJ, so Play, Pause and Jump of the open song
    /// move nothing (SONG-PERFORM, A 175).
    Perform,
    /// The song has no later phase with the label of the phase of the cue (SONG-CUES).
    NoNextPhase,
    /// The next phase with that label ends before the place of the copy (SONG-CUES).
    NoRoomInPhase,
    /// A place in the room is at most `most` mm from its middle, on each axis
    /// ([`crate::room::Place::MOST`]).
    OutsideTheRoom {
        most: i32,
    },
    /// An angle of a place is at most `most` tenths of a degree to each side
    /// ([`crate::room::Place::TURN`]).
    OverHalfTurn {
        most: i32,
    },
    /// The room is from `least` to `most` mm wide, deep and high
    /// ([`crate::room::Room::SIDE_LEAST`]).
    RoomLength {
        least: i32,
        most: i32,
    },
    /// A wall or a booth is from `least` to `most` mm wide, high and deep
    /// ([`crate::room::Thing::LEAST`]).
    ThingLength {
        least: i32,
        most: i32,
    },
    /// No fixture of the selection is a strip or a panel (STRIPS).
    NoPixels,
    /// This length of a strip or a panel is from `least` to `most` mm ([`crate::room::Strip::LEAST`]).
    StripLength {
        least: i32,
        most: i32,
    },
    /// All rows of a strip or a panel together have from 1 to `most` segments.
    StripSegments {
        most: u16,
    },
    /// The haze of the picture is at most `most` percent ([`crate::room::Room::HAZE_MOST`]).
    TooMuchHaze {
        most: u8,
    },
    /// The room has at most `most` walls and booths ([`crate::room::Room::THINGS`]).
    TooManyThings {
        most: u16,
    },
    /// The room has no wall or booth of that number.
    NoSuchThing,
    /// The act needs a group, and no button of a group made the selection.
    NoGroupSelected,
    /// 8 FX run at the same time, and the command needs one more (FX-ITEM).
    NoFreeFx,
    /// Another connection draws the Visualizer in its own window.
    VisualizerIsOpen,
}
