use engine_core::Changed;
use engine_core::health::{AfterHandoff, HandoffPart, HandoffSpan};
use engine_core::room::{
    Look, Place, PlaceAct, Room, RoomEdit, Strip, StripAct, Surface, Thing, Truss,
};
use engine_core::{
    Adapter, ArtNetUniverse, BestEffort, BlackoutHold, Bpm, BpmRange, BpmState, Button,
    ButtonFunction, ChannelNumbers, ChaseOrder, Color, Counters, Cue, CueColour, CueEntry,
    CuePosition, CueValues, DimmerCurve, FixtureOptions, FxJoin, Gobo, Grid, GridCell, HeldPress,
    Home, InputState, Layout, Light, Limits, Mapping, MappingAction, Member, MixRules, OpenFailure,
    OtherEnd, Output, OutputKind, OutputNumber, Pixels, Play, Playback, Position, Press, Priority,
    PriorityLevel, ProjectOutput, Property, Rate, Reading, ReadyLed, RecordOption, Rgb, RunningLed,
    SavedTiming, Speed, StackChaseOrder, StackFadeOut, StackPriority, StackSoloGroup, StackTiming,
    Status, StoredLayout, Target, TempoSource, Text, TimeUnit, Unopened, Value, View, Wheel, When,
};
use engine_core::{Along, ChannelRun, Corner, NewFixture, Panel, PixelOrder, Split, Wire, Wiring};
use engine_core::{BeatOffset, Percent, Real, ReportPeriod};
use engine_core::{
    ChannelLevel, ColourPalette, Command, CueShows, GrabId, GroupMaster, Grouped, HeldLight,
    Levels, Patched, PlayId, PositionPalette, Project, Refusal, SavedCue, ShowFile, State,
};
use fixture_library::{Problem, Refused};
use rig::stage::{Aim, Body, Estimate, Form, GoboPicture, Light as StageLight};
use serde_json::json;
use show::Draws;
use ts_rs::{Config, TS};
use wire::*;

/// The UI's types for the engine API, generated from these types and the core's.
const TYPESCRIPT: &str = "../../ui/src/engine-api.ts";

/// The values of each enum that the window compares or lists, from its type, so that a new value is
/// in each check of the window.
fn values() -> String {
    let config = Config::default();
    // The variants of this enum have data, so its type is in the reading of the clock.
    let reading = Reading::inline(&config);
    let (_, source) = reading.split_once(" source: ").expect("a source");
    let (source, _) = source.split_once(',').expect("the end of the source");
    let types = [
        ("BpmRange", BpmRange::inline(&config)),
        ("BpmState", BpmState::inline(&config)),
        ("ChaseOrder", ChaseOrder::inline(&config)),
        ("Color", Color::inline(&config)),
        ("DimmerCurve", DimmerCurve::inline(&config)),
        ("HeldPress", HeldPress::inline(&config)),
        ("InputState", InputState::inline(&config)),
        ("Playback", Playback::inline(&config)),
        ("Press", Press::inline(&config)),
        ("PriorityLevel", PriorityLevel::inline(&config)),
        ("RecordOption", RecordOption::inline(&config)),
        ("Source", source.to_owned()),
        ("Speed", Speed::inline(&config)),
        ("StackTiming", StackTiming::inline(&config)),
        ("TempoSource", TempoSource::inline(&config)),
        ("TimeUnit", TimeUnit::inline(&config)),
        ("When", When::inline(&config)),
        ("Wire", Wire::inline(&config)),
        ("Split", Split::inline(&config)),
        ("PixelOrder", PixelOrder::inline(&config)),
        ("Corner", Corner::inline(&config)),
        ("Along", Along::inline(&config)),
    ];
    let lines = types.map(|(name, union)| {
        let values: Vec<String> = (union.split(" | "))
            .map(|value| serde_json::from_str(value).expect("a value of the enum is a text"))
            .collect();
        format!("  {name}: {},\n", json!(values))
    });
    format!(
        "\nexport const VALUES = {{\n{}}} as const;\n",
        lines.concat()
    )
}

/// The colours that the window has in FX settings when the show has no palette.
fn basic_colours() -> String {
    let colours = rig::BASIC_COLOURS.map(|(name, [red, green, blue])| {
        format!(
            "  {{ name: \"{name}\", colour: {{ red: {red}, green: {green}, blue: {blue} }} }},\n"
        )
    });
    format!(
        "\nexport const BASIC_COLOURS = [\n{}] as const;\n",
        colours.concat()
    )
}

/// The names on the screen of the scripts that come with the desk, by their files, and the movements by their
/// names.
fn fx_names() -> String {
    let scripts = Draws::SCRIPTS.map(|(file, name)| format!("  {file}: {},\n", json!(name)));
    let movements =
        Draws::MOVEMENTS.map(|(name, shape)| format!("  {}: {},\n", json!(name), json!(shape)));
    format!(
        "\nexport const SCRIPTS = {{\n{}}} as const;\n\nexport const MOVEMENTS = {{\n{}}} as const;\n",
        scripts.concat(),
        movements.concat()
    )
}

/// The limits of the engine, the layouts of the desk in the order of their buttons, and whether each
/// join of a script hides the layers below it: the window reads them, so that each of them has one
/// place. A pair is the least and the most.
fn limits() -> String {
    let limits = [
        ("angle", json!([-Place::TURN, Place::TURN])),
        ("art_net_universe", json!([0, ArtNetUniverse::LAST])),
        ("beat_offset", json!([BeatOffset::LEAST, BeatOffset::MOST])),
        ("coordinate", json!([Place::LEAST, Place::MOST])),
        ("fixture_number", json!([1, u32::MAX])),
        ("fx_offset", json!([i32::MIN, i32::MAX])),
        ("grid_cells", json!(Grid::MOST)),
        ("haze", json!([0, Room::HAZE_MOST])),
        (
            "layout_columns",
            json!([
                StoredLayout::COLUMNS_BETWEEN.start(),
                StoredLayout::COLUMNS_BETWEEN.end()
            ]),
        ),
        (
            "layout_rows",
            json!([
                StoredLayout::ROWS_BETWEEN.start(),
                StoredLayout::ROWS_BETWEEN.end()
            ]),
        ),
        ("name_bytes", json!(Text::MOST)),
        (
            "report_period",
            json!([ReportPeriod::LEAST, ReportPeriod::MOST]),
        ),
        ("room_side", json!([Room::SIDE_LEAST, Room::SIDE_MOST])),
        ("seconds", json!([0, Real::MOST_WHOLE])),
        // A time in a song, in ms.
        ("song_time", json!([0, u32::MAX])),
        ("strip_length", json!([Strip::LEAST, Strip::MOST])),
        ("strip_row_spacing", json!([0, Strip::MOST])),
        // All rows together.
        (
            "strip_segments",
            json!([1, engine_core::room::Strip::SEGMENTS]),
        ),
        ("tempo", json!([Bpm::LEAST, Bpm::MOST])),
        ("thing_size", json!([Thing::LEAST, Thing::MOST])),
        ("truss_least", json!(Truss::LEAST)),
    ];
    let joins = [FxJoin::Normal, FxJoin::Mask, FxJoin::Add, FxJoin::Subtract];
    let hides = joins.map(|join| format!("  {join:?}: {},\n", join.hides()));
    let lines = limits.map(|(name, limit)| format!("  {name}: {limit},\n"));
    format!(
        "\nexport const LIMITS = {{\n{}}} as const;\n\nexport const LAYOUTS = {} as const;\n\nexport const JOIN_HIDES = {{\n{}}} as const;\n",
        lines.concat(),
        json!(StoredLayout::BUILT_IN),
        hides.concat(),
    )
}

#[test]
fn typescript_types_match_the_rust_types() {
    let config = Config::default();
    let generated = format!(
        "// Generated from crates/wire. Do not edit.\n\
         // Update: UPDATE_TS=1 cargo test -p wire\n\n\
         {}",
        [
            Request::decl(&config),
            Steps::decl(&config),
            LitNow::decl(&config),
            WaitingChange::decl(&config),
            Changed::decl(&config),
            Command::decl(&config),
            ChannelNumbers::decl(&config),
            OutputNumber::decl(&config),
            OutputKind::decl(&config),
            Adapter::decl(&config),
            OutputDevice::decl(&config),
            OutputDeviceKind::decl(&config),
            OutputDeviceState::decl(&config),
            Color::decl(&config),
            Rate::decl(&config),
            Reply::decl(&config),
            SaveFailure::decl(&config),
            AfterHandoff::decl(&config),
            HandoffPart::decl(&config),
            HandoffSpan::decl(&config),
            Refusal::decl(&config),
            OpenFailure::decl(&config),
            State::decl(&config),
            BlackoutHold::decl(&config),
            Priority::decl(&config),
            BestEffort::decl(&config),
            Levels::decl(&config),
            ChannelLevel::decl(&config),
            HeldLight::decl(&config),
            Rgb::decl(&config),
            Light::decl(&config),
            Position::decl(&config),
            Gobo::decl(&config),
            Wheel::decl(&config),
            Property::decl(&config),
            Value::decl(&config),
            GrabId::decl(&config),
            SavedCue::decl(&config),
            CueShows::decl(&config),
            StackPriority::decl(&config),
            StackFadeOut::decl(&config),
            StackSoloGroup::decl(&config),
            ChaseOrder::decl(&config),
            StackChaseOrder::decl(&config),
            StackTiming::decl(&config),
            SavedTiming::decl(&config),
            View::decl(&config),
            StoredLayout::decl(&config),
            PlaceAct::decl(&config),
            StripAct::decl(&config),
            RoomEdit::decl(&config),
            RoomPicture::decl(&config),
            Surface::decl(&config),
            Look::decl(&config),
            ButtonFunction::decl(&config),
            Mapping::decl(&config),
            MappingAction::decl(&config),
            ControlFunction::decl(&config),
            ControlNow::decl(&config),
            PadNow::decl(&config),
            ReadyLed::decl(&config),
            RunningLed::decl(&config),
            Cue::decl(&config),
            show::Values::decl(&config),
            show::FxRow::decl(&config),
            show::Ref::decl(&config),
            show::Fx::decl(&config),
            show::Layer::decl(&config),
            CueEntry::decl(&config),
            CueValues::decl(&config),
            CueColour::decl(&config),
            CuePosition::decl(&config),
            Real::decl(&config),
            Percent::decl(&config),
            Speed::decl(&config),
            PlayId::decl(&config),
            Play::decl(&config),
            PriorityLevel::decl(&config),
            When::decl(&config),
            Bpm::decl(&config),
            Reading::decl(&config),
            MixRules::decl(&config),
            OtherEnd::decl(&config),
            Output::decl(&config),
            Status::decl(&config),
            Counters::decl(&config),
            Library::decl(&config),
            ModeSize::decl(&config),
            ModeChannels::decl(&config),
            LeftOutLayout::decl(&config),
            NamedChannel::decl(&config),
            Asked::decl(&config),
            Cell::decl(&config),
            Control::decl(&config),
            ColourPart::decl(&config),
            ControlValue::decl(&config),
            Axis::decl(&config),
            Degrees::decl(&config),
            ChoiceItem::decl(&config),
            Band::decl(&config),
            Sense::decl(&config),
            Does::decl(&config),
            RangeColour::decl(&config),
            Direction::decl(&config),
            Pace::decl(&config),
            Turn::decl(&config),
            ChannelRule::decl(&config),
            Change::decl(&config),
            Ties::decl(&config),
            ChannelFollows::decl(&config),
            Problem::decl(&config),
            Refused::decl(&config),
            FixtureKind::decl(&config),
            ChannelFunction::decl(&config),
            Project::decl(&config),
            ProjectOutput::decl(&config),
            Target::decl(&config),
            Patched::decl(&config),
            Pixels::decl(&config),
            engine_core::Naming::decl(&config),
            NewFixture::decl(&config),
            engine_core::MadeType::decl(&config),
            engine_core::MadeChannel::decl(&config),
            engine_core::Work::decl(&config),
            Panel::decl(&config),
            PixelOrder::decl(&config),
            Wiring::decl(&config),
            Corner::decl(&config),
            Wire::decl(&config),
            Along::decl(&config),
            Split::decl(&config),
            ChannelRun::decl(&config),
            HeldGroup::decl(&config),
            Layout::decl(&config),
            FixtureOptions::decl(&config),
            Home::decl(&config),
            Limits::decl(&config),
            DimmerCurve::decl(&config),
            Member::decl(&config),
            GridCell::decl(&config),
            Button::decl(&config),
            Press::decl(&config),
            HeldPress::decl(&config),
            Playback::decl(&config),
            Grid::decl(&config),
            Grouped::decl(&config),
            GroupMaster::decl(&config),
            ColourPalette::decl(&config),
            PositionPalette::decl(&config),
            ShowFile::decl(&config),
            Unopened::decl(&config),
            Waveform::decl(&config),
            SongLight::decl(&config),
            BarStems::decl(&config),
            Body::decl(&config),
            Form::decl(&config),
            Estimate::decl(&config),
            StageLight::decl(&config),
            Aim::decl(&config),
            GoboPicture::decl(&config),
        ]
        .map(|declaration| format!("export {declaration}\n"))
        .join("\n"),
    ) + &format!(
        "\nexport const API_VERSION = {API_VERSION};\n\nexport const CLOSE_STOPPED = {CLOSE_STOPPED};\n"
    ) + &basic_colours()
        + &fx_names()
        + &limits()
        + &values();
    if std::env::var_os("UPDATE_TS").is_some() {
        std::fs::write(TYPESCRIPT, &generated).expect("write the TypeScript types");
    }
    let committed = std::fs::read_to_string(TYPESCRIPT).unwrap_or_else(|_| String::new());
    assert_eq!(
        committed, generated,
        "{TYPESCRIPT} is out of date: UPDATE_TS=1 cargo test -p wire"
    );
}
