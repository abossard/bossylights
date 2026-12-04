//! Beam sections in a headless QXF. The address lists are counted from zero.
use fixture_library::{Mode, parse};
use serde_json::{Value, json};

const HERO: &[u8] = include_bytes!(
    "../../../research/rig-viz/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf"
);

/// The issue's Smoke mode (#522): a light beam, a fog beam with no emitter, and channels in
/// no beam.
const FOG_BEAM: [&str; 7] = [
    "Light: Dimmer",
    "Light: Strobe",
    "Light: Red",
    "Fog: Dimmer",
    "Fog: Strobe",
    "Fog: Amount",
    "Pan",
];

/// A Smoke mode of these channels, in this order.
fn smoke(order: &[&str]) -> Mode {
    let definitions = r#"
      <Channel Name="Light: Dimmer" Preset="IntensityDimmer"/>
      <Channel Name="Light: Strobe" Preset="ShutterStrobeSlowFast"/>
      <Channel Name="Light: Red" Preset="IntensityRed"/>
      <Channel Name="Fog: Dimmer" Preset="IntensityDimmer"/>
      <Channel Name="Fog: Strobe" Preset="ShutterStrobeSlowFast"/>
      <Channel Name="Fog: Amount"><Group Byte="0">Intensity</Group></Channel>
      <Channel Name="Pan" Preset="PositionPan"/>
      <Channel Name="Pump" Preset="IntensityDimmer">
          <Capability Min="0" Max="5">Off</Capability><Capability Min="6" Max="255">Fog</Capability>
      </Channel>
      <Channel Name="A: Dimmer" Preset="IntensityDimmer"/>
      <Channel Name="A: Strobe" Preset="ShutterStrobeSlowFast"/>
      <Channel Name="A: Red" Preset="IntensityRed"/>
      <Channel Name="B: Dimmer" Preset="IntensityDimmer"/>
      <Channel Name="B: Strobe" Preset="ShutterStrobeSlowFast"/>
      <Channel Name="B: Green" Preset="IntensityGreen"/>
    "#;
    let entries: String = order
        .iter()
        .enumerate()
        .map(|(i, name)| format!(r#"<Channel Number="{i}">{name}</Channel>"#))
        .collect();
    let xml = format!(
        r#"<FixtureDefinition><Manufacturer>Example</Manufacturer><Model>M</Model><Type>Smoke</Type>
        {definitions}<Mode Name="M">{entries}</Mode></FixtureDefinition>"#
    );
    parse("smoke.qxf", xml.as_bytes()).unwrap().modes.remove(0)
}

const TWO_BEAMS: [&str; 4] = [
    "North: Level",
    "north : Gate",
    "South: Level",
    "South: Gate",
];

/// Two named dimmers and shutters, unqualified optical channels, and shared channels.
fn sections(order: &[&str], head: &str) -> Mode {
    linked_sections(order, head, &[])
}

fn linked_sections(order: &[&str], head: &str, links: &[(usize, usize)]) -> Mode {
    let definitions = r#"
      <Channel Name="North: Level" Preset="IntensityDimmer"/>
      <Channel Name="North: Level fine" Preset="IntensityDimmerFine"/>
      <Channel Name="north : Gate"><Group Byte="0">Shutter</Group></Channel>
      <Channel Name="South: Level" Preset="IntensityDimmer"/>
      <Channel Name="South: Gate" Preset="ShutterStrobeSlowFast"/>
      <Channel Name="north: Level" Preset="IntensityDimmer"/>
      <Channel Name="North Level" Preset="IntensityDimmer"/>
      <Channel Name="North Gate"><Group Byte="0">Shutter</Group></Channel>
      <Channel Name="South Level" Preset="IntensityDimmer"/>
      <Channel Name="South Gate" Preset="ShutterStrobeSlowFast"/>
      <Channel Name="South: Gate fine" Preset="ShutterStrobeSlowFastFine"/>
      <Channel Name="Third: Level" Preset="IntensityDimmer"/>
      <Channel Name="Third: Gate" Preset="ShutterStrobeFastSlow"/>
      <Channel Name="North:" Preset="IntensityDimmer"/>
      <Channel Name=":Level" Preset="IntensityDimmer"/>
      <Channel Name=" : Gate" Preset="ShutterStrobeSlowFast"/>
      <Channel Name="mAsTer: Level" Preset="IntensityDimmer"/>
      <Channel Name="MASTER: Gate" Preset="ShutterStrobeSlowFast"/>
      <Channel Name="North: Global" Preset="IntensityMasterDimmer"/>
      <Channel Name="Gate"><Group Byte="0">Shutter</Group></Channel>
      <Channel Name="Level" Preset="IntensityDimmer"/>
      <Channel Name="Third: Level by name"><Group Byte="0">Intensity</Group></Channel>
      <Channel Name="Wheel" Preset="ColorWheel"/>
      <Channel Name="North: White" Preset="IntensityWhite"/>
      <Channel Name="West: " Preset="IntensityWhite"/>
      <Channel Name=" : White" Preset="IntensityWhite"/>
      <Channel Name="Blue" Preset="IntensityBlue"/>
      <Channel Name="Blue fine" Preset="IntensityBlueFine"/>
      <Channel Name="Wheel rotation"><Group Byte="0">Gobo</Group></Channel>
      <Channel Name="Focus" Preset="BeamFocus"/>
      <Channel Name="Pan" Preset="PositionPan"/>
      <Channel Name="Speed" Preset="SpeedPanFastSlow"/>
      <Channel Name="Reset"><Group Byte="0">Maintenance</Group></Channel>
      <Channel Name="CTO"><Group Byte="0">Intensity</Group></Channel>
      <Channel Name="CTB" Preset="ColorCTBMixer"/>
      <Channel Name="Reserved"><Group Byte="0">Nothing</Group></Channel>
    "#;
    let entries: String = order
        .iter()
        .enumerate()
        .map(|(i, name)| {
            let link = links
                .iter()
                .find(|(channel, _)| *channel == i)
                .map_or(String::new(), |(_, target)| {
                    format!(r#" ActsOn="{target}""#)
                });
            format!(r#"<Channel Number="{i}"{link}>{name}</Channel>"#)
        })
        .collect();
    let xml = format!(
        r#"<FixtureDefinition><Manufacturer>Example</Manufacturer><Model>M</Model><Type>Moving Head</Type>
        {definitions}<Mode Name="M">{entries}{head}</Mode></FixtureDefinition>"#
    );
    parse("m.qxf", xml.as_bytes()).unwrap().modes.remove(0)
}

fn saved(mode: &Mode) -> Value {
    serde_json::to_value(mode).unwrap()
}

#[test]
fn named_beams_keep_their_optics_without_adding_pixels() {
    let fixture = parse("hero.qxf", HERO).unwrap();
    let expected = [
        ("12 Channel", json!([[2, 3, 4], [5, 6, 8, 9]])),
        (
            "16 Channel",
            json!([[2, 3, 4, 5, 6, 7, 8, 9], [10, 11, 12, 13, 14, 15]]),
        ),
        (
            "23 Channel",
            json!([
                [5, 6, 7, 8, 9, 10, 11, 12],
                [13, 14, 15, 16, 17, 18, 20, 21]
            ]),
        ),
    ];
    assert_eq!(fixture.modes.len(), expected.len());
    for (mode, (name, beams)) in fixture.modes.iter().zip(expected) {
        assert_eq!(mode.name, name);
        assert_eq!(saved(mode)["beams"], beams, "{name}");
        assert!(mode.pixels.is_empty());
    }
    let mode = sections(
        &[
            "Pan",
            "South: Level",
            "South: Gate",
            "Focus",
            "Speed",
            "Blue",
            "CTO",
            "North: Level",
            "North: Level fine",
            "north : Gate",
            "Reset",
            "Wheel",
            "North: White",
            "CTB",
            "Third: Level",
            "Third: Gate",
            "Reserved",
        ],
        "",
    );
    assert_eq!(
        saved(&mode)["beams"],
        json!([[1, 2, 3, 5], [7, 8, 9, 11, 12], [14, 15]])
    );
    let restored: Mode = serde_json::from_value(saved(&mode)).unwrap();
    assert_eq!(restored, mode);
}

#[test]
fn declared_heads_and_insufficient_or_crossed_evidence_keep_the_original_ownership() {
    let explicit = sections(
        &TWO_BEAMS,
        "<Head><Channel>1</Channel><Channel>2</Channel></Head>",
    );
    assert_eq!(explicit.pixels, vec![vec![1, 2]]);
    assert!(saved(&explicit).get("beams").is_none());
    let [north, north_gate, south, south_gate] = TWO_BEAMS;
    let cases: &[&[&str]] = &[
        &[north, north_gate],
        &["Level", "Gate", south, south_gate],
        &["North:", north_gate, south, south_gate],
        &[":Level", north_gate, south, south_gate],
        &[":Level", " : Gate", south, south_gate],
        &["mAsTer: Level", "MASTER: Gate", south, south_gate],
        &["North: Global", north_gate, south, south_gate],
        &[north, north_gate, north, north_gate],
        &[north, north_gate, "north: Level", north_gate],
        &["North Level", "North Gate", "South Level", "South Gate"],
        &[north, south, south_gate],
        &[north, south, north_gate, south_gate],
        &[north, north_gate, south, "Gate"],
        &[north, north_gate, south, "South: Gate fine"],
        &[north, north_gate, south, south_gate, "North: White"],
        &[north, north_gate, south, south_gate, "West: "],
        &[north, north_gate, south, south_gate, " : White"],
        &[north_gate, north, north_gate, south, south_gate],
        &["Wheel", north, north_gate, south, south_gate],
        &[north, north_gate, south, south_gate, "Third: Level"],
        &["Third: Level by name", "Gate", south, south_gate],
    ];
    for names in cases {
        assert!(
            saved(&sections(names, "")).get("beams").is_none(),
            "{names:?}"
        );
    }
}

#[test]
fn an_optical_fine_names_its_section_or_acts_on_a_coarse_in_it() {
    let [a, a_gate, b, b_gate] = TWO_BEAMS;
    let channels = [
        a,
        a_gate,
        "Blue",
        "Blue fine",
        b,
        b_gate,
        "Wheel",
        "Wheel rotation",
    ];
    for (links, beams) in [
        (vec![(3, 2), (7, 6)], json!([[0, 1, 2, 3], [4, 5, 6, 7]])),
        (vec![(7, 6)], Value::Null),
        (vec![(3, 3), (7, 6)], Value::Null),
        (vec![(3, 6)], Value::Null),
        (vec![(3, 2), (7, 2)], Value::Null),
    ] {
        assert_eq!(
            saved(&linked_sections(&channels, "", &links))["beams"],
            beams,
            "{links:?}"
        );
    }
    let shared = ["Pan", a, a_gate, b, b_gate, "Speed"];
    assert_eq!(
        saved(&linked_sections(&shared, "", &[(5, 0)]))["beams"],
        json!([[1, 2], [3, 4]])
    );
    assert!(
        saved(&linked_sections(&shared, "", &[(5, 2)]))
            .get("beams")
            .is_none()
    );
}

/// How a saved mode changes before it is read again.
type Edit = fn(&mut Value);

#[test]
fn a_saved_mode_opens_only_with_the_beams_its_channels_declare() {
    let [north, north_gate, ..] = TWO_BEAMS;
    let with_head = "<Head><Channel>1</Channel><Channel>2</Channel></Head>";
    let keep: Edit = |_| {};
    let cases: [(&str, Mode, Edit, bool); 8] = [
        (
            "pixels, no beams",
            sections(&TWO_BEAMS, with_head),
            keep,
            true,
        ),
        (
            "a fog beam: the fog rule comes from the beams",
            smoke(&FOG_BEAM),
            keep,
            true,
        ),
        (
            "no sections, no beams",
            sections(&[north, north_gate], ""),
            keep,
            true,
        ),
        ("beams as declared", sections(&TWO_BEAMS, ""), keep, true),
        (
            "sections, beams key missing",
            sections(&TWO_BEAMS, ""),
            |mode| {
                mode.as_object_mut().unwrap().remove("beams");
            },
            false,
        ),
        (
            "empty beams",
            sections(&TWO_BEAMS, ""),
            |mode| mode["beams"] = json!([]),
            false,
        ),
        (
            "pixels and beams",
            sections(&TWO_BEAMS, with_head),
            |mode| mode["beams"] = json!([[0, 1], [2, 3]]),
            false,
        ),
        (
            "beams unlike the sections",
            sections(&TWO_BEAMS, ""),
            |mode| mode["beams"] = json!([[0, 3], [2, 1]]),
            false,
        ),
    ];
    for (label, mode, edit, opens) in cases {
        let mut file = saved(&mode);
        edit(&mut file);
        let read = serde_json::from_value::<Mode>(file).is_ok_and(|mode| mode.valid_beams());
        assert_eq!(read, opens, "{label}");
    }
}

#[test]
fn a_saved_membership_must_agree_with_the_pinned_channels() {
    let mut mode = sections(&TWO_BEAMS, "");
    assert!(mode.valid_beams());
    assert_eq!(mode.heads(), [vec![0, 1], vec![2, 3]]);
    for invalid in [
        vec![vec![0, 3], vec![2, 1]],
        vec![vec![0, 1, 4]],
        vec![vec![]],
    ] {
        mode.beams = invalid;
        assert!(!mode.valid_beams());
    }
    mode.beams = vec![vec![0, 1], vec![2, 3]];
    mode.pixels = vec![vec![1, 2]];
    assert_eq!(mode.heads(), [vec![1, 2]]);
    assert!(!mode.valid_beams());
}

/// The channels of a Smoke mode, each channel's (runs fog, guarded), and the beams.
type FogCase<'a> = (&'a [&'a str], &'a [(bool, bool)], Value);

/// The fog rule reads the beam sections (#522): a section with no emitter runs fog, and so
/// does a channel in no section, as a channel in no cell. The sections are those of the
/// rule for the whole mode: a pump with steps is no dimmer of a section, and a mode with no
/// emitter has no sections.
#[test]
fn a_beam_section_without_an_emitter_runs_fog() {
    let cases: [FogCase; 3] = [
        (
            &FOG_BEAM,
            &[
                (false, false),
                (false, true),
                (false, false),
                (true, true),
                (true, true),
                (true, true),
                (true, true),
            ],
            json!([[0, 1, 2], [3, 4]]),
        ),
        (
            &[
                "Pump",
                "A: Dimmer",
                "A: Strobe",
                "A: Red",
                "B: Dimmer",
                "B: Strobe",
                "B: Green",
            ],
            &[
                (true, true),
                (false, false),
                (false, true),
                (false, false),
                (false, false),
                (false, true),
                (false, false),
            ],
            json!([[1, 2, 3], [4, 5, 6]]),
        ),
        (
            &[
                "Light: Dimmer",
                "Light: Strobe",
                "Fog: Dimmer",
                "Fog: Strobe",
            ],
            &[(true, true); 4],
            Value::Null,
        ),
    ];
    for (order, fog, beams) in cases {
        let mode = smoke(order);
        let reopened: Mode = serde_json::from_value(saved(&mode)).unwrap();
        assert_eq!(mode, reopened, "{order:?}");
        for (source, mode) in [("saved", reopened), ("QXF", mode)] {
            mode.check().unwrap();
            assert!(mode.valid_beams(), "{source} beam layout: {order:?}");
            assert!(mode.pixels.is_empty(), "{source}: {order:?}");
            let actual: Vec<_> = mode
                .channels
                .iter()
                .map(|c| (c.runs_fog(), c.guarded()))
                .collect();
            assert_eq!(
                (actual.as_slice(), &saved(&mode)["beams"]),
                (fog, &beams),
                "{source}: {order:?}"
            );
        }
    }
}
