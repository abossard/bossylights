//! Beam sections in a headless QXF. The address lists are counted from zero.
use fixture_library::{Mode, parse};
use serde_json::{Value, json};

const HERO: &[u8] = include_bytes!(
    "../../../research/rig-viz/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf"
);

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

#[test]
fn a_show_written_before_beam_memberships_keeps_the_original_mode() {
    let mode = sections(&TWO_BEAMS, "");
    let mut old = saved(&mode);
    old["beams"] = json!([]);
    assert!(serde_json::from_value::<Mode>(old.clone()).is_err());
    old.as_object_mut().unwrap().remove("beams");
    let restored: Mode = serde_json::from_value(old).unwrap();
    assert!(restored.pixels.is_empty());
    assert!(saved(&restored).get("beams").is_none());
    assert!(restored.heads().is_empty());
    assert!(restored.valid_beams());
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

#[test]
fn historic_beam_validation_excludes_only_previously_untyped_optics() {
    // A preset remains evidence even when it also names a group. A declared
    // <Colour> remains an emitter. Group-only Focus and Blue became optics later.
    let mut mode = sections(
        &[
            "North: Level",
            "north : Gate",
            "Focus",
            "Blue",
            "South: Level",
            "South: Gate",
        ],
        "",
    );
    mode.channels[0].declared.group = Some("Intensity".into());
    mode.channels[2].declared.preset = None;
    mode.channels[2].declared.group = Some("Beam".into());
    mode.channels[3].declared.preset = None;
    mode.channels[3].declared.group = Some("Intensity".into());
    mode.channels[3].declared.colour = Some(fixture_library::Function::Blue);
    mode.beams = vec![vec![0, 1, 3], vec![4, 5]];
    assert!(mode.valid_beams());
    mode.beams = vec![vec![0, 1], vec![4, 5]];
    assert!(!mode.valid_beams());

    // A dimmer pack has always treated its group-only Intensity as a dimmer.
    let mut pack = saved(&mode);
    for i in [0, 4] {
        pack["channels"][i]["declared"] = json!({"group":"Intensity", "dimming":"DimmerPack"});
    }
    pack["beams"] = json!([[0, 1, 3], [4, 5]]);
    let pack: Mode = serde_json::from_value(pack).unwrap();
    assert!(pack.valid_beams());

    mode.channels[3].declared.colour = None;
    assert!(mode.valid_beams());
}
