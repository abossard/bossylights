use engine_core::health::{AfterHandoff, HandoffPart, HandoffSpan};
use engine_core::{
    Adapter, AuthoredStep, BestEffort, BlackoutHold, Bpm, Brightness, ChannelNumbers, Color,
    Counters, Gobo, Layout, Light, Member, MixRules, OpenFailure, OtherEnd, Output, OutputKind,
    OutputNumber, Palette, Pattern, Pixels, Play, PlayState, Position, Priority, ProjectOutput,
    Property, Rank, Rate, Reading, Repeat, Rgb, Run, RunNumbers, Sequence, SequenceItem, Speed,
    Status, Step, Swatches, Target, Unopened, Use, Value, WaveTarget, Wheel, When,
};
use engine_core::{
    ChannelLevel, Command, GrabId, Grouped, HeldLight, Levels, Patched, PlayId, Project, Refusal,
    SavedLook, ShowFile, State,
};
use engine_core::{Percent, Period, Width};
use fixture_library::{Problem, Refused};
use ts_rs::{Config, TS};
use wire::*;

/// Expected answers: docs/engine.md command rows (spread and transition 0 to 100,
/// width at least one sixteenth, period 1 to 32 beats). A number out of range is no
/// command at all.
#[test]
fn a_timing_number_out_of_range_is_no_command() {
    let start = |spread: u32| {
        format!(
            r#"{{"Send":{{"command":{{"StartLook":{{"look":1,"use":{{"spread":{spread}}}}}}}}}}}"#
        )
    };
    let item = |field: &str, value: u32| {
        format!(
            r#"{{"Send":{{"command":{{"PutSequence":{{"look":3,"name":"s","sequence":{{"items":[{{"look":1,"{field}":{value}}}]}}}}}}}}}}"#
        )
    };
    let wave = |period: u32| {
        format!(
            r#"{{"Send":{{"command":{{"PutPattern":{{"look":7,"name":"w","pattern":{{"Wave":{{"target":{{"Matrix":{{"fixture":1}}}},"period":{period},"palette":{{"Step":{{"look":3}}}}}}}}}}}}}}}}"#
        )
    };
    let cases = [
        (start(0), true),
        (start(100), true),
        (start(101), false),
        (item("width", 0), false),
        (item("width", 1), true),
        (item("width", 65_535), true),
        (item("transition", 100), true),
        (item("transition", 101), false),
        (wave(0), false),
        (wave(1), true),
        (wave(32), true),
        (wave(33), false),
    ];
    for (text, command) in cases {
        assert_eq!(
            serde_json::from_str::<Request>(&text).is_ok(),
            command,
            "{text}"
        );
    }
}

/// The UI's types for the engine API, generated from these types and the core's.
const TYPESCRIPT: &str = "../../ui/src/engine-api.ts";

#[test]
fn typescript_types_match_the_rust_types() {
    let config = Config::default();
    let generated = format!(
        "// Generated from crates/wire. Do not edit.\n\
         // Update: UPDATE_TS=1 cargo test -p wire\n\n\
         {}",
        [
            Request::decl(&config),
            Command::decl(&config),
            ChannelNumbers::decl(&config),
            RunNumbers::decl(&config),
            OutputNumber::decl(&config),
            OutputKind::decl(&config),
            Adapter::decl(&config),
            Color::decl(&config),
            Rate::decl(&config),
            Reply::decl(&config),
            SaveFailure::decl(&config),
            Health::decl(&config),
            OutputRow::decl(&config),
            AfterHandoff::decl(&config),
            HandoffPart::decl(&config),
            HandoffSpan::decl(&config),
            OutputHealth::decl(&config),
            OutputHealthState::decl(&config),
            OutputMeasurement::decl(&config),
            LatenessWindow::decl(&config),
            PressWindow::decl(&config),
            LateReason::decl(&config),
            RecoveredReason::decl(&config),
            OutputHealthEvent::decl(&config),
            HealthEvent::decl(&config),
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
            Step::decl(&config),
            AuthoredStep::decl(&config),
            Swatches::decl(&config),
            Pattern::decl(&config),
            WaveTarget::decl(&config),
            Palette::decl(&config),
            SavedLook::decl(&config),
            Sequence::decl(&config),
            SequenceItem::decl(&config),
            Use::decl(&config),
            Percent::decl(&config),
            Width::decl(&config),
            Period::decl(&config),
            Speed::decl(&config),
            Repeat::decl(&config),
            PlayId::decl(&config),
            Play::decl(&config),
            Rank::decl(&config),
            PlayState::decl(&config),
            When::decl(&config),
            Bpm::decl(&config),
            Reading::decl(&config),
            MixRules::decl(&config),
            Brightness::decl(&config),
            OtherEnd::decl(&config),
            Output::decl(&config),
            Run::decl(&config),
            Status::decl(&config),
            Counters::decl(&config),
            Library::decl(&config),
            Match::decl(&config),
            ModeSize::decl(&config),
            ModeChannels::decl(&config),
            LeftOutLayout::decl(&config),
            NamedChannel::decl(&config),
            Failure::decl(&config),
            Why::decl(&config),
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
            Layout::decl(&config),
            Member::decl(&config),
            Grouped::decl(&config),
            ShowFile::decl(&config),
            Unopened::decl(&config),
        ]
        .map(|declaration| format!("export {declaration}\n"))
        .join("\n"),
    ) + &format!("\nexport const API_VERSION = {API_VERSION};\n");
    if std::env::var_os("UPDATE_TS").is_some() {
        std::fs::write(TYPESCRIPT, &generated).expect("write the TypeScript types");
    }
    let committed = std::fs::read_to_string(TYPESCRIPT).unwrap_or_else(|_| String::new());
    assert_eq!(
        committed, generated,
        "{TYPESCRIPT} is out of date: UPDATE_TS=1 cargo test -p wire"
    );
}
