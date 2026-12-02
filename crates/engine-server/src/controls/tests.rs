use super::cells;
use engine_core::ChannelNumbers;
use fixture_library::{Byte, Channel, Function, Layout, Mode, parse};
use std::path::{Path, PathBuf};
use wire::{Axis, Cell, Control, ControlValue, Degrees};

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn mode(file: &str, name: &str) -> Mode {
    let bytes = std::fs::read(root().join(file)).expect("the fixture file reads");
    let fixture = parse(file, &bytes).expect("the fixture parses");
    fixture
        .modes
        .into_iter()
        .find(|m| m.name == name)
        .expect("the mode is in the file")
}

fn at(c: ChannelNumbers) -> String {
    if c.universe == 1 {
        c.address.to_string()
    } else {
        format!("{}.{}", c.universe, c.address)
    }
}

fn value(v: ControlValue) -> String {
    match v {
        ControlValue::Byte { channel } => at(channel),
        ControlValue::Word { coarse, fine } => format!("{}+{}", at(coarse), at(fine)),
    }
}

fn axis(a: &Axis) -> String {
    format!(
        "{} {}-{} beyond {}",
        value(a.value),
        a.travel.low,
        a.travel.high,
        a.beyond.len()
    )
}

fn guard(guarded: bool) -> &'static str {
    if guarded { " guarded" } else { "" }
}

/// One line per run of cells: who, count and stride, then each control in short.
fn lines(cells: &[Cell]) -> Vec<String> {
    cells
        .iter()
        .map(|cell| {
            let who = cell.cell.map_or("own".into(), |c| format!("cell {c}"));
            let controls: Vec<String> = cell
                .controls
                .iter()
                .map(|control| match control {
                    Control::Colour { parts } => {
                        let parts: Vec<String> = parts
                            .iter()
                            .map(|p| format!("{} {}", p.label, value(p.value)))
                            .collect();
                        format!("Colour [{}]", parts.join(", "))
                    }
                    Control::Position { pan, tilt, .. } => {
                        format!("Position pan {} tilt {}", axis(pan), axis(tilt))
                    }
                    Control::Choice {
                        label,
                        value: v,
                        guarded,
                        choices,
                    } => format!(
                        "Choice {label} {} ({}){}",
                        value(*v),
                        choices.len(),
                        guard(*guarded)
                    ),
                    Control::Level {
                        label,
                        value: v,
                        guarded,
                        ..
                    } => format!("Level {label} {}{}", value(*v), guard(*guarded)),
                })
                .collect();
            format!(
                "{who} x{} /{}: {}",
                cell.count,
                cell.stride,
                controls.join("; ")
            )
        })
        .collect()
}

fn roles(mode: &Mode) -> Vec<Function> {
    mode.channels.iter().map(Channel::role).collect()
}

fn answer(mode: &Mode, first: u32, universes: u32) -> Vec<String> {
    let lowered = rig::channels::lower(mode, first, universes * 512).expect("it fits");
    lines(&cells(mode, &roles(mode), &lowered).expect("every channel has numbers"))
}

/// Expected answers: the maker's DMX charts, as the `.qxf` files in
/// `research/rig-viz/fixtures` and `fixtures/qlcplus` write them.
#[test]
fn the_controls_of_the_owners_fixtures_follow_their_charts() {
    let eurolite = "research/rig-viz/fixtures/Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf";
    let hazer = "research/rig-viz/fixtures/Stairville/Stairville-Hz-200-DMX.qxf";
    let cases: [(&str, &str, &[&str]); 3] = [
        (
            "fixtures/qlcplus/ETC/ETC-s4-Lustr2.qxf",
            "RGB Plus 7",
            // ten colour channels, more than a compound holds: a Level each (#393)
            &[
                "own x1 /0: Choice Fan Control 6 (2) guarded; Choice Plus 7 Control 8 (2); Level Red Additive XF 1; Level Green Additive XF 2; Level Blue Additive XF 3; Level No function 4; Level Strobe 5 guarded; Level No function (Plus 7) 7; Level Red 9; Level Green 10; Level Blue 11; Level Lime 12; Level Amber 13; Level Cyan 14; Level Indigo 15",
            ],
        ),
        (
            eurolite,
            "7 Channel",
            // both whites are colour parts (#393)
            &[
                "own x1 /0: Colour [Red 1, Green 2, Blue 3, Warm white 4, Cold white 5]; Choice Strobe 6 (2) guarded; Level Frost 7 guarded",
            ],
        ),
        (
            hazer,
            "Default",
            // each one range over every byte: faders
            &["own x1 /0: Level Haze 1 guarded; Level Fan Speed 2 guarded"],
        ),
    ];
    for (file, name, expected) in cases {
        assert_eq!(answer(&mode(file, name), 0, 1), expected, "{file} {name}");
    }
}

/// A strip as `PatchStrip` makes it: one cell per pixel, red, green and blue.
fn strip(pixels: u16) -> Mode {
    let channel = |function: Function| {
        let mut channel = Channel {
            name: format!("{function:?}"),
            declared: Default::default(),
            byte: Byte::Coarse,
            default: None,
            direction: None,
            ranges: vec![],
        };
        channel.declared.colour = Some(function);
        channel
    };
    Mode {
        name: format!("{pixels} pixels"),
        channels: (0..pixels)
            .flat_map(|_| [Function::Red, Function::Green, Function::Blue].map(channel))
            .collect(),
        pixels: (0..pixels).map(|p| (p * 3..p * 3 + 3).collect()).collect(),
        beams: vec![],
        layout: Some(Layout {
            width: pixels,
            height: 1,
        }),
        degrees: None,
    }
}

/// Expected answers, hand-worked: 170 pixels of 3 channels fill 510 of 512 addresses, and a
/// strip takes the channels that follow, over the end of a universe.
#[test]
fn neighbours_that_differ_only_in_their_addresses_are_one_run_in_one_universe() {
    let cases: [(u16, u32, &[&str]); 3] = [
        (170, 0, &["cell 0 x170 /3: Colour [Red 1, Green 2, Blue 3]"]),
        (
            200,
            0,
            &[
                "cell 0 x170 /3: Colour [Red 1, Green 2, Blue 3]",
                // a strip runs on over the end of a universe: pixel 170 is in both
                "cell 170 x1 /0: Colour [Red 511, Green 512, Blue 2.1]",
                "cell 171 x29 /3: Colour [Red 2.2, Green 2.3, Blue 2.4]",
            ],
        ),
        // from 508: pixel 1 runs over the end of universe 1, pixel 2 starts in universe 2
        (
            3,
            507,
            &[
                "cell 0 x1 /0: Colour [Red 508, Green 509, Blue 510]",
                "cell 1 x1 /0: Colour [Red 511, Green 512, Blue 2.1]",
                "cell 2 x1 /0: Colour [Red 2.2, Green 2.3, Blue 2.4]",
            ],
        ),
    ];
    for (pixels, first, expected) in cases {
        assert_eq!(
            answer(&strip(pixels), first, 2),
            expected,
            "{pixels} at {first}"
        );
    }
}

/// Expected answers: the files' own channel lists and heads. Beam Ball tilt: positions up
/// to 191, endless rotation above (`rig/tests/mover_properties_to_bytes.rs`). Elation EVC
/// MH: 16-bit pan, tilt and focus, the fine byte of focus inside its choice.
#[test]
fn positions_words_and_cells_keep_every_channel_once() {
    let cases: [(&str, &str, &[&str]); 2] = [
        (
            "research/rig-viz/fixtures/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf",
            "15-Channel",
            &[
                "own x1 /0: Position pan 1 0-255 beyond 0 tilt 2 0-191 beyond 3; Choice Strobe 5 (2) guarded; Choice Scenes/Programmes 14 (18) guarded; Choice Microphone Sensitivity 15 (1) guarded; Level Pan/Tilt Speed 3; Level Master Dimmer 4",
                // the names differ: two rows, cell 1 never takes the names of cell 0
                "cell 0 x1 /0: Colour [Red Side A 6, Green Side A 7, Blue Side A 8, White Side A 9]",
                "cell 1 x1 /0: Colour [Red Side B 10, Green Side B 11, Blue Side B 12, White Side B 13]",
            ],
        ),
        (
            "crates/fixture-library/tests/definitions/Elation-EVC-MH.qxf",
            "12-CH",
            &[
                "own x1 /0: Position pan 1+2 0-255 beyond 0 tilt 3+4 0-255 beyond 0; Colour [Warm White LED 7, Cool White LED 8]; Choice LED Color Temperature 6 (2); Choice Focus Coarse 10+11 (2); Choice Function 12 (6) guarded; Level Pan / Tilt Speed 5; Level Zoom 9",
            ],
        ),
    ];
    for (file, name, expected) in cases {
        assert_eq!(answer(&mode(file, name), 0, 1), expected, "{file} {name}");
    }
}

/// The first mode of a definition written here.
fn inline(channels: &str, mode: &str) -> Mode {
    let xml = format!(
        "<FixtureDefinition><Manufacturer>A</Manufacturer><Model>M</Model><Type>Other</Type>{channels}<Mode Name=\"M\">{mode}</Mode></FixtureDefinition>"
    );
    parse("t.qxf", xml.as_bytes())
        .expect("it reads")
        .modes
        .remove(0)
}

/// Where a head starts, and whether its dimmer acts on its pan.
type Head = (u16, bool);

/// Heads of five channels at `starts`: pan and tilt with their fines, and a dimmer that acts
/// on the head's pan when `acts`. A gap between heads is a speed channel of the fixture's own.
fn movers(heads: &[Head]) -> Mode {
    let names = ["Pan", "Pan fine", "Tilt", "Tilt fine", "Dimmer"];
    let end = heads.iter().map(|(start, _)| start + 5).max().unwrap_or(0);
    let mut mode = String::new();
    for number in 0..end {
        let head = heads
            .iter()
            .find(|(start, _)| (*start..start + 5).contains(&number));
        let (name, acts) = head.map_or(("Speed", String::new()), |(start, acts)| {
            let acts = if *acts && number == start + 4 {
                format!(" ActsOn=\"{start}\"")
            } else {
                String::new()
            };
            (names[usize::from(number - start)], acts)
        });
        mode += &format!("<Channel Number=\"{number}\"{acts}>{name}</Channel>");
    }
    for (start, _) in heads {
        let channels: String = (*start..start + 5)
            .map(|n| format!("<Channel>{n}</Channel>"))
            .collect();
        mode += &format!("<Head>{channels}</Head>");
    }
    inline(
        r#"<Channel Name="Pan" Preset="PositionPan"/><Channel Name="Pan fine" Preset="PositionPanFine"/>
        <Channel Name="Tilt" Preset="PositionTilt"/><Channel Name="Tilt fine" Preset="PositionTiltFine"/>
        <Channel Name="Dimmer" Preset="IntensityDimmer"/><Channel Name="Speed" Preset="SpeedPanTiltSlowFast"/>"#,
        &mode,
    )
}

/// Expected answers, hand-worked: heads of a moving bar join when everything but their
/// addresses is the same, 16-bit pan and tilt and what a channel acts on moved along.
#[test]
fn heads_join_only_when_their_controls_and_rules_move_along() {
    let position = |pan: u16, tilt: u16| {
        format!(
            "Position pan {pan}+{} 0-255 beyond 0 tilt {tilt}+{} 0-255 beyond 0",
            pan + 1,
            tilt + 1
        )
    };
    let cases: [(&[Head], Vec<String>); 3] = [
        (
            &[(0, true), (5, true)],
            vec![format!("cell 0 x2 /5: {}; Level Dimmer 5", position(1, 3))],
        ),
        // the controls are the same, the rules are not: cell 1's dimmer acts on nothing
        (
            &[(0, true), (5, false)],
            vec![
                format!("cell 0 x1 /0: {}; Level Dimmer 5", position(1, 3)),
                format!("cell 1 x1 /0: {}; Level Dimmer 10", position(6, 8)),
            ],
        ),
        // cell 2 is 6 on from cell 1, not 5
        (
            &[(0, true), (5, true), (11, true)],
            vec![
                "own x1 /0: Level Speed 11".to_string(),
                format!("cell 0 x2 /5: {}; Level Dimmer 5", position(1, 3)),
                format!("cell 2 x1 /0: {}; Level Dimmer 16", position(12, 14)),
            ],
        ),
    ];
    for (heads, expected) in cases {
        assert_eq!(answer(&movers(heads), 0, 1), expected, "{heads:?}");
    }
}

/// Expected answers, hand-worked: a pan that spins below and above its positions keeps
/// them in `beyond`, never its travel; the degrees come from the file.
#[test]
fn an_axis_keeps_its_travel_the_ranges_beyond_and_the_files_degrees() {
    let mode = inline(
        r#"<Channel Name="Pan"><Group Byte="0">Pan</Group>
          <Capability Min="0" Max="9">Stop</Capability>
          <Capability Min="10" Max="200">Manual position</Capability>
          <Capability Min="201" Max="255">Clockwise spin</Capability></Channel>
        <Channel Name="Tilt" Preset="PositionTilt"/>
        <Physical><Focus Type="Head" PanMax="360" TiltMax="270"/></Physical>"#,
        r#"<Channel Number="0">Pan</Channel><Channel Number="1">Tilt</Channel>"#,
    );
    assert_eq!(
        answer(&mode, 0, 1),
        ["own x1 /0: Position pan 1 10-200 beyond 2 tilt 2 0-255 beyond 0"]
    );
    let lowered = rig::channels::lower(&mode, 0, 512).expect("it fits");
    let roles = roles(&mode);
    let cells = cells(&mode, &roles, &lowered).expect("every channel has numbers");
    let Some(Control::Position { pan, degrees, .. }) = cells[0].controls.first() else {
        panic!("a position first");
    };
    let beyond: Vec<(&str, u8)> = pan.beyond.iter().map(|c| (c.label, c.byte)).collect();
    assert_eq!(beyond, [("Stop", 4), ("Clockwise spin", 228)]);
    assert_eq!(
        *degrees,
        Some(Degrees {
            pan: 360,
            tilt: 270
        })
    );
}

/// Expected answers: the rules of the file. A channel rests at its `Default`, a shutter at
/// its open range and dark at its closed one; a dimmer follows the Master and Blackout, a
/// shutter Blackout only; coarse and fine name each other.
#[test]
fn each_channel_has_the_rules_of_its_file() {
    let mode = inline(
        r#"<Channel Name="Shutter"><Group Byte="0">Shutter</Group>
          <Capability Min="0" Max="9" Preset="ShutterOpen">Open</Capability>
          <Capability Min="10" Max="19" Preset="ShutterClose">Closed</Capability></Channel>
        <Channel Name="Pan" Preset="PositionPan" Default="128"/>
        <Channel Name="Pan fine" Preset="PositionPanFine"/>
        <Channel Name="Tilt" Preset="PositionTilt"/>
        <Channel Name="Dimmer" Preset="IntensityDimmer" Default="200"/>"#,
        r#"<Channel Number="0">Shutter</Channel><Channel Number="1">Pan</Channel>
          <Channel Number="2">Pan fine</Channel><Channel Number="3">Tilt</Channel>
          <Channel Number="4">Dimmer</Channel>"#,
    );
    let lowered = rig::channels::lower(&mode, 0, 512).expect("it fits");
    let roles = roles(&mode);
    let cells = cells(&mode, &roles, &lowered).expect("every channel has numbers");
    let rules: Vec<serde_json::Value> = cells[0]
        .channels
        .iter()
        .map(|r| serde_json::to_value(r).expect("it is JSON"))
        .collect();
    let rule = |address: u16, name: &str, function: &str, rest: u8, dark: u8, change: &str| {
        serde_json::json!({
            "channel": {"universe": 1, "address": address},
            "name": name,
            "function": function,
            "rest": rest,
            "dark": dark,
            "change": change,
            "ties": "Latest",
            "follows": {"master": false, "blackout": false},
            "travel": {"low": 0, "high": 255, "sense": "Rising"},
            "pair": null,
            "acts_on": null,
        })
    };
    let mut shutter = rule(1, "Shutter", "Shutter", 0, 10, "Jump");
    shutter["follows"]["blackout"] = true.into();
    let mut pan = rule(2, "Pan", "Pan", 128, 0, "Fade");
    pan["pair"] = serde_json::json!({"universe": 1, "address": 3});
    let mut fine = rule(3, "Pan fine", "Pan", 0, 0, "Fade");
    fine["pair"] = serde_json::json!({"universe": 1, "address": 2});
    let mut dimmer = rule(5, "Dimmer", "Dimmer", 200, 0, "Fade");
    dimmer["follows"] = serde_json::json!({"master": true, "blackout": true});
    let tilt = rule(4, "Tilt", "Tilt", 0, 0, "Fade");
    assert_eq!(rules, [shutter, pan, fine, tilt, dimmer]);
}

/// Each choice of the control `label`: its label, its byte, its band and what it does as
/// JSON.
fn choices_of(mode: &Mode, label: &str) -> Vec<(String, u8, String, String)> {
    let lowered = rig::channels::lower(mode, 0, 512).expect("it fits");
    let roles = roles(mode);
    let cells = cells(mode, &roles, &lowered).expect("every channel has numbers");
    let choices = cells
        .iter()
        .flat_map(|c| &c.controls)
        .find_map(|control| match control {
            Control::Choice {
                label: l, choices, ..
            } if *l == label => Some(choices),
            Control::Colour { .. }
            | Control::Position { .. }
            | Control::Choice { .. }
            | Control::Level { .. } => None,
        })
        .expect("the choice is there");
    choices
        .iter()
        .map(|c| {
            let band = serde_json::to_string(&c.band).expect("it is JSON");
            let does = serde_json::to_string(&c.does).expect("it is JSON");
            (c.label.to_string(), c.byte, band, does)
        })
        .collect()
}

fn row(label: &str, byte: u8, band: &str, does: &str) -> (String, u8, String, String) {
    (label.to_string(), byte, band.to_string(), does.to_string())
}

/// Expected answers: the Varytec's colour wheel in its file (`Res1`, `Res2`), and a byte
/// in the middle of each range, rounded down (10 to 19 gives 14).
#[test]
fn a_choice_says_what_it_does_and_picks_the_middle_of_its_range() {
    let white = r#"{"Colour":{"colour":{"red":255,"green":255,"blue":255}}}"#;
    let split = r#"{"Colours":{"first":{"red":255,"green":255,"blue":255},"second":{"red":255,"green":0,"blue":0}}}"#;
    let red = r#"{"Colour":{"colour":{"red":255,"green":0,"blue":0}}}"#;
    let varytec = mode(
        "research/rig-viz/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf",
        "16 Channel",
    );
    assert_eq!(
        choices_of(&varytec, "Color wheel")[..3],
        [
            row("White", 2, "null", white),
            row("White, red", 9, "null", split),
            row("Red", 18, "null", red)
        ]
    );
    let xml = r#"<FixtureDefinition><Manufacturer>A</Manufacturer><Model>M</Model><Type>Other</Type>
        <Channel Name="Shutter"><Group Byte="0">Shutter</Group>
          <Capability Min="0" Max="9" Preset="ShutterClose">Closed</Capability>
          <Capability Min="10" Max="19" Preset="ShutterOpen">Open</Capability>
          <Capability Min="20" Max="255">Other</Capability></Channel>
        <Mode Name="M"><Channel Number="0">Shutter</Channel></Mode></FixtureDefinition>"#;
    let shutter = parse("t.qxf", xml.as_bytes())
        .expect("it reads")
        .modes
        .remove(0);
    assert_eq!(
        choices_of(&shutter, "Shutter"),
        [
            row("Closed", 4, "null", r#""Closed""#),
            row("Open", 14, "null", r#""Open""#),
            row("Other", 137, "null", "null"),
        ]
    );
}

/// Expected answers: the files' capabilities. A range that sweeps keeps its limits and which
/// way it grows (a speed rising or falling); a step has no band.
#[test]
fn a_choice_that_sweeps_keeps_its_band() {
    let hero = mode(
        "research/rig-viz/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf",
        "16 Channel",
    );
    let shehds = mode(
        "crates/fixture-library/tests/definitions/Shehds-LED-Spot-100W.qxf",
        "14 Channel",
    );
    let up = r#"{"Goes":{"direction":"Up"}}"#;
    let cases = [
        (
            &hero,
            "Spot: Stroboscope",
            1,
            row(
                "Spot: Stroboscope, increasing speed",
                130,
                r#"{"low":10,"high":250,"sense":"Rising"}"#,
                &format!(r#"{{"Strobe":{{"pace":{up}}}}}"#),
            ),
        ),
        (
            &hero,
            "Gobo wheel",
            8,
            row(
                "Gobo 1 Shake",
                82,
                "null",
                r#"{"Gobo":{"picture":"ClayPaky/gobo00067.svg","shakes":true}}"#,
            ),
        ),
        (
            &hero,
            "Gobo rotation",
            3,
            row(
                "Gobo 2: Counter-clockwise rotation, speed decreasing",
                194,
                r#"{"low":134,"high":255,"sense":"Falling"}"#,
                r#"{"Rotation":{"turn":{"CounterClockwise":{"pace":{"Goes":{"direction":"Down"}}}}}}"#,
            ),
        ),
        (&shehds, "Prism", 0, row("Open", 4, "null", r#""PrismOff""#)),
        (
            &shehds,
            "Prism",
            1,
            row("Prism Insertion", 12, "null", r#"{"Prism":{"faces":6}}"#),
        ),
        (
            &shehds,
            "Prism",
            2,
            row(
                "Prism Rotation",
                135,
                r#"{"low":15,"high":255,"sense":"Rising"}"#,
                &format!(r#"{{"Rotation":{{"turn":{{"Clockwise":{{"pace":{up}}}}}}}}}"#),
            ),
        ),
    ];
    for (mode, label, index, expected) in cases {
        assert_eq!(choices_of(mode, label)[index], expected, "{label} {index}");
    }
}

fn qxf_files(folder: &Path, files: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            qxf_files(&path, files);
        } else if path.extension().is_some_and(|e| e == "qxf") {
            files.push(path);
        }
    }
}

fn values(control: &Control) -> Vec<ControlValue> {
    match control {
        Control::Colour { parts } => parts.iter().map(|p| p.value).collect(),
        Control::Position { pan, tilt, .. } => vec![pan.value, tilt.value],
        Control::Choice { value, .. } | Control::Level { value, .. } => vec![*value],
    }
}

fn channels_of(value: ControlValue) -> Vec<ChannelNumbers> {
    match value {
        ControlValue::Byte { channel } => vec![channel],
        ControlValue::Word { coarse, fine } => vec![coarse, fine],
    }
}

/// A property over every fixture file in the repository: each channel of each mode is in
/// exactly one control and has exactly one rule, in every cell of every run.
#[test]
fn every_channel_of_every_mode_is_in_one_control_and_one_rule() {
    let mut files = Vec::new();
    qxf_files(&root().join("fixtures/qlcplus"), &mut files);
    assert!(files.len() >= 1782, "{} shipped files", files.len());
    for folder in [
        "crates/fixture-library/tests/definitions",
        "research/rig-viz/fixtures",
    ] {
        qxf_files(&root().join(folder), &mut files);
    }
    let mut modes = 0;
    for file in &files {
        let Ok(bytes) = std::fs::read(file) else {
            continue;
        };
        let Ok(fixture) = parse(&file.display().to_string(), &bytes) else {
            continue;
        };
        for mode in &fixture.modes {
            let space = (u32::try_from(mode.channels.len()).unwrap() / 512 + 1) * 512;
            let Ok(lowered) = rig::channels::lower(mode, 0, space) else {
                continue;
            };
            let what = format!("{} {}", file.display(), mode.name);
            let roles = roles(mode);
            let cells = cells(mode, &roles, &lowered).expect(&what);
            let mut all = Vec::new();
            for cell in &cells {
                let mut ruled: Vec<_> = cell.channels.iter().map(|r| r.channel).collect();
                let mut controlled: Vec<_> = cell
                    .controls
                    .iter()
                    .flat_map(values)
                    .flat_map(channels_of)
                    .collect();
                ruled.sort_by_key(|c| (c.universe, c.address));
                controlled.sort_by_key(|c| (c.universe, c.address));
                assert_eq!(controlled, ruled, "{what}, cell {:?}", cell.cell);
                for k in 0..cell.count {
                    all.extend(
                        ruled
                            .iter()
                            .map(|c| (c.universe, c.address + k * cell.stride)),
                    );
                }
            }
            all.sort_unstable();
            all.dedup();
            assert_eq!(all.len(), mode.channels.len(), "{what}");
            modes += 1;
        }
    }
    assert!(modes > 1782, "{modes} modes");
}
