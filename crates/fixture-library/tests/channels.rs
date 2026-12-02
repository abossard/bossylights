//! What a channel does, from the three ways a definition says it: a preset, a group, a name.

use Byte::{Coarse, Fine};
use Function::{
    Amber, Blue, ColorTemperature, ColorWheel, Control, Cyan, Dimmer, Effect, Focus, Frost, Gobo,
    Green, Hue, Indigo, Iris, Lightness, Lime, Magenta, NoFunction, Other, Pan, Prism, Red,
    Saturation, Shutter, Speed, Strobe, Tilt, Uv, Value, White, Yellow, Zoom,
};
use fixture_library::{Byte, Channel, Direction, Function, Problem, parse};

fn definition(channel: &str, kind: &str) -> Vec<u8> {
    let name = channel
        .split("Name=\"")
        .nth(1)
        .and_then(|rest| rest.split('"').next())
        .expect("a name");
    format!(
        r#"<?xml version="1.0"?>
<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
 <Manufacturer>Acme</Manufacturer><Model>Test</Model><Type>{kind}</Type>
 {channel}
 <Mode Name="M"><Channel Number="0">{name}</Channel></Mode>
</FixtureDefinition>"#
    )
    .into_bytes()
}

fn only_channel(channel: &str) -> Channel {
    channel_of_kind(channel, "Other")
}

fn channel_of_kind(channel: &str, kind: &str) -> Channel {
    let fixture = parse("t.qxf", &definition(channel, kind)).expect("a definition reads");
    fixture
        .modes
        .into_iter()
        .next()
        .and_then(|m| m.channels.into_iter().next())
        .expect("one channel")
}

fn other(name: &str) -> Function {
    Other(name.to_string())
}

#[test]
fn the_parsed_function_and_role_agree_on_group_only_dimmers() {
    // Numbers, names and ranges from the QXF charts. A second function excludes a
    // channel even if its name is just "Dimmer".
    let cases = [
        ("Laser", "Dimmer LED", "", true),
        ("Other", " dImMeR (Spot 1) ", "", true),
        ("Strobe", "Brightness", "", true),
        ("Strobe", "Intensity", "Flash intensity", true),
        ("Moving Head", "A Master Dimmer", "", true),
        ("Strobe", "Bg Dimmer", "Strobe Dimmer", true),
        (
            "Color Changer",
            "Dimmer",
            "Intensity 0% - 100% (RGB/Macro modes)",
            true,
        ),
        ("Color Changer", "Master Dimmer/Program Speed", "", false),
        ("Color Changer", "Dimmer fade time", "", false),
        ("Moving Head", "Lamp ON OFF, Reset &amp; dimmer", "", false),
        ("Color Changer", "Dimmer", "Strobe (slow to fast)", false),
        ("Color Changer", "Dimmer", "Lamp On", false),
        ("Scanner", "Dimmer", "Dimmer 100 -> 0", false),
        ("Color Changer", "32-Bit Dimmer", "Mode 1 = 32-bit", false),
        (
            "Color Changer",
            "Master",
            "Master dimmer(0-255)/Speed(0-255)",
            false,
        ),
        ("Moving Head", "Colour temperature", "", false),
        ("Other", "Foggy dimmer", "", false),
        ("Color Changer", "Intensity", "0-100%", true),
        ("Smoke", "Intensity", "0-100%", false),
        ("Smoke", "Intensity", "Fog at variable density", false),
        ("Hazer", "Haze", "", false),
    ];
    for (kind, name, label, dims) in cases {
        let range = if label.is_empty() {
            String::new()
        } else {
            format!(r#"<Capability Min="0" Max="255">{label}</Capability>"#)
        };
        let definition =
            format!(r#"<Channel Name="{name}"><Group Byte="0">Intensity</Group>{range}</Channel>"#);
        let c = channel_of_kind(&definition, kind);
        assert_eq!(
            c.function == Dimmer,
            dims,
            "{kind}: {name} ({label}), function"
        );
        assert_eq!(c.role(), c.function, "{kind}: {name} ({label}), role");
    }
}

#[test]
fn numbered_dimmer_selections_and_mixed_shutters_are_independent() {
    let dim = r#"<Capability Min="0" Max="127">Dimmer 1</Capability>"#;
    for selection in [
        r#"<Capability Min="128" Max="255">Dimmer #2</Capability>"#,
        r#"<Capability Min="128" Max="255" Preset="StrobeFrequency">5 Hz</Capability>"#,
    ] {
        let c = only_channel(&format!(
            r#"<Channel Name="Dimmer"><Group>Intensity</Group>{dim}{selection}</Channel>"#
        ));
        assert_ne!(c.role(), Dimmer, "{selection}");
        assert_eq!(c.function, c.role(), "{selection}");
    }
}

#[test]
fn dimmer_range_labels_distinguish_a_level_from_a_second_function() {
    let channel = |bands: &str| {
        only_channel(&format!(
            r#"<Channel Name="Dimmer"><Group>Intensity</Group>{bands}</Channel>"#
        ))
    };
    for (label, brightness) in [
        ("Intensity (RGB/Macro mode) 0%-100%", true),
        ("0%-100% (Auto programs channel must be active)", true),
        ("Intensity (RGB/Macro modes)", false),
        ("0%-100% (Lamp On)", false),
        ("0%-100% (RGB/Macro modes) / Speed", false),
        ("Speed 0%-100% (RGB/Macro modes)", false),
        ("Clockwise rotation", false),
    ] {
        let c = channel(&format!(
            r#"<Capability Min="0" Max="255">{label}</Capability>"#
        ));
        assert_eq!(c.role() == Dimmer, brightness, "{label}");
    }
    let rises = r#"<Capability Min="0" Max="127">Level 0 to 50%</Capability><Capability Min="128" Max="255">Level 50 to 100%</Capability>"#;
    assert_eq!(channel(rises).role(), Dimmer);
}

#[test]
fn group_only_beam_fallback_preserves_a_single_optic() {
    for (name, ranges, expected) in [
        ("Zoom", "", Zoom),
        ("Frost Filter", "", Frost),
        ("Focus fine (LSB)", "", Focus),
        ("Iris (MSB)", "", Iris),
        ("Zoom (manual control + effects)", "", other("Beam")),
        ("Zoom Rotoation", "", other("Beam")),
        ("Focus/Zoom", "", other("Beam")),
        (
            "Zoom",
            r#"<Capability Min="0" Max="244" Preset="BigToSmall">Zoom, wide to narrow</Capability><Capability Min="245" Max="251">No changes</Capability><Capability Min="252" Max="255">Open</Capability>"#,
            Zoom,
        ),
        (
            "Zoom",
            r#"<Capability Min="0" Max="244" Preset="BigToSmall">Zoom</Capability><Capability Min="245" Max="255">Strobe</Capability>"#,
            other("Beam"),
        ),
        (
            "Zoom",
            r#"<Capability Min="0" Max="127">Frost insertion</Capability><Capability Min="128" Max="255">Zoom (narrow to wide)</Capability>"#,
            other("Beam"),
        ),
    ] {
        let c = only_channel(&format!(
            r#"<Channel Name="{name}"><Group>Beam</Group>{ranges}</Channel>"#
        ));
        assert_eq!(
            (&c.function, c.role()),
            (&expected, expected.clone()),
            "{name}"
        );
    }
}

#[test]
fn a_group_only_zoom_needs_one_whole_or_bounded_proved_run() {
    let band = |low, high, preset, label| {
        format!(r#"<Capability Min="{low}" Max="{high}" {preset}>{label}</Capability>"#)
    };
    let run = |low, high| band(low, high, r#"Preset="BigToSmall""#, "Wide to narrow");
    let neutral = |low, high| band(low, high, "", "No changes");
    let pair = |a: String, b: String| a + &b;
    for (bands, zoom) in [
        (band(0, 255, "", "Zoom"), true),
        (band(0, 254, "", "Zoom"), false),
        (band(1, 255, "", "Zoom"), false),
        (run(1, 254), true),
        (band(0, 255, r#"Preset="ResetAll""#, "Zoom"), false),
        (band(0, 255, "", "Speed"), false),
        (pair(run(10, 200), neutral(0, 9)), true),
        (pair(run(10, 200), neutral(201, 255)), true),
        (pair(run(10, 200), neutral(0, 10)), false),
        (pair(run(10, 200), neutral(200, 255)), false),
        (pair(run(10, 200), run(201, 255)), false),
        (
            pair(run(10, 200), band(0, 9, r#"Preset="LampOn""#, "Open")),
            false,
        ),
        (
            pair(
                band(10, 200, r#"Preset="BigToSmall""#, "Speed"),
                neutral(0, 9),
            ),
            false,
        ),
    ] {
        let c = only_channel(&format!(
            r#"<Channel Name="Zoom"><Group>Beam</Group>{bands}</Channel>"#
        ));
        assert_eq!(c.role() == Zoom, zoom, "{bands}");
    }
}

// the QLC+ channel presets (engine/src/qlcchannel.h), every one: what the channel does, its byte
#[test]
fn every_qlc_channel_preset_has_a_function_and_keeps_its_byte() {
    let cases: Vec<(&str, Function, Byte)> = vec![
        ("IntensityMasterDimmer", Dimmer, Coarse),
        ("IntensityMasterDimmerFine", Dimmer, Fine),
        ("IntensityDimmer", Dimmer, Coarse),
        ("IntensityDimmerFine", Dimmer, Fine),
        ("IntensityRed", Red, Coarse),
        ("IntensityRedFine", Red, Fine),
        ("IntensityGreen", Green, Coarse),
        ("IntensityGreenFine", Green, Fine),
        ("IntensityBlue", Blue, Coarse),
        ("IntensityBlueFine", Blue, Fine),
        ("IntensityCyan", Cyan, Coarse),
        ("IntensityCyanFine", Cyan, Fine),
        ("IntensityMagenta", Magenta, Coarse),
        ("IntensityMagentaFine", Magenta, Fine),
        ("IntensityYellow", Yellow, Coarse),
        ("IntensityYellowFine", Yellow, Fine),
        ("IntensityAmber", Amber, Coarse),
        ("IntensityAmberFine", Amber, Fine),
        ("IntensityWhite", White, Coarse),
        ("IntensityWhiteFine", White, Fine),
        ("IntensityUV", Uv, Coarse),
        ("IntensityUVFine", Uv, Fine),
        ("IntensityIndigo", Indigo, Coarse),
        ("IntensityIndigoFine", Indigo, Fine),
        ("IntensityLime", Lime, Coarse),
        ("IntensityLimeFine", Lime, Fine),
        ("IntensityHue", Hue, Coarse),
        ("IntensityHueFine", Hue, Fine),
        ("IntensitySaturation", Saturation, Coarse),
        ("IntensitySaturationFine", Saturation, Fine),
        ("IntensityLightness", Lightness, Coarse),
        ("IntensityLightnessFine", Lightness, Fine),
        ("IntensityValue", Value, Coarse),
        ("IntensityValueFine", Value, Fine),
        ("PositionPan", Pan, Coarse),
        ("PositionPanFine", Pan, Fine),
        ("PositionTilt", Tilt, Coarse),
        ("PositionTiltFine", Tilt, Fine),
        ("ColorWheel", ColorWheel, Coarse),
        ("ColorWheelFine", ColorWheel, Fine),
        ("GoboWheel", Gobo, Coarse),
        ("GoboWheelFine", Gobo, Fine),
        ("GoboIndex", Gobo, Coarse),
        ("GoboIndexFine", Gobo, Fine),
        ("ShutterIrisFine", Iris, Fine),
        ("BeamFocusFine", Focus, Fine),
        ("BeamZoomFine", Zoom, Fine),
        ("PositionXAxis", other("PositionXAxis"), Coarse),
        ("PositionYAxis", other("PositionYAxis"), Coarse),
        ("SpeedPanSlowFast", Speed, Coarse),
        ("SpeedPanFastSlow", Speed, Coarse),
        ("SpeedTiltSlowFast", Speed, Coarse),
        ("SpeedTiltFastSlow", Speed, Coarse),
        ("SpeedPanTiltSlowFast", Speed, Coarse),
        ("SpeedPanTiltFastSlow", Speed, Coarse),
        ("ColorMacro", ColorWheel, Coarse),
        ("ColorRGBMixer", other("ColorRGBMixer"), Coarse),
        ("ColorCTOMixer", ColorTemperature, Coarse),
        ("ColorCTCMixer", ColorTemperature, Coarse),
        ("ColorCTBMixer", ColorTemperature, Coarse),
        ("ShutterStrobeSlowFast", Strobe, Coarse),
        ("ShutterStrobeFastSlow", Strobe, Coarse),
        ("ShutterIrisMinToMax", Iris, Coarse),
        ("ShutterIrisMaxToMin", Iris, Coarse),
        ("BeamFocusNearFar", Focus, Coarse),
        ("BeamFocusFarNear", Focus, Coarse),
        ("BeamZoomSmallBig", Zoom, Coarse),
        ("BeamZoomBigSmall", Zoom, Coarse),
        ("PrismRotationSlowFast", Prism, Coarse),
        ("PrismRotationFastSlow", Prism, Coarse),
        ("NoFunction", NoFunction, Coarse),
        // not a QLC+ preset: kept under its own name, and its byte
        ("SomethingNew", other("SomethingNew"), Coarse),
        ("SomethingNewFine", other("SomethingNewFine"), Fine),
        // capability presets, not channel presets
        ("RotationClockwise", other("RotationClockwise"), Coarse),
        ("ResetAll", other("ResetAll"), Coarse),
        ("ShutterOpen", other("ShutterOpen"), Coarse),
    ];
    for (preset, function, byte) in cases {
        let channel = format!(r#"<Channel Name="C" Preset="{preset}"/>"#);
        let found = only_channel(&channel);
        assert_eq!((&found.function, found.byte), (&function, byte), "{preset}");
        assert_eq!(found.role(), function, "{preset}");
        assert_eq!(found.declared.preset.as_deref(), Some(preset));
        assert_eq!(
            found.declared.preset_stem(),
            Some(preset.strip_suffix("Fine").unwrap_or(preset)),
            "{preset}"
        );
    }
}

// a channel without a preset: its group and name say what it does
#[test]
fn a_channel_does_what_its_group_or_name_says() {
    let cases: Vec<(&str, Function, Byte)> = vec![
        (
            r#"<Channel Name="C"><Group Byte="0">Intensity</Group></Channel>"#,
            other("Intensity"),
            Coarse,
        ),
        (
            r#"<Channel Name="Red"><Group Byte="0">Intensity</Group></Channel>"#,
            Red,
            Coarse,
        ),
        (
            r#"<Channel Name="Green"><Group Byte="0">Intensity</Group></Channel>"#,
            Green,
            Coarse,
        ),
        (
            r#"<Channel Name="Blue"><Group Byte="0">Intensity</Group></Channel>"#,
            Blue,
            Coarse,
        ),
        (
            r#"<Channel Name="White"><Group Byte="0">Intensity</Group></Channel>"#,
            White,
            Coarse,
        ),
        (
            r#"<Channel Name="Amber"><Group Byte="0">Intensity</Group></Channel>"#,
            Amber,
            Coarse,
        ),
        (
            r#"<Channel Name="UV"><Group Byte="0">Intensity</Group></Channel>"#,
            Uv,
            Coarse,
        ),
        (
            r#"<Channel Name="Dimmer fine"><Group Byte="1">Intensity</Group></Channel>"#,
            Dimmer,
            Fine,
        ),
        // An unrecognised Intensity channel is independent.
        (
            r#"<Channel Name="Amount of Fog"><Group Byte="0">Intensity</Group></Channel>"#,
            other("Intensity"),
            Coarse,
        ),
        (
            r#"<Channel Name="Haze"><Group Byte="0">Intensity</Group></Channel>"#,
            other("Intensity"),
            Coarse,
        ),
        (
            r#"<Channel Name="Smoke-output"><Group Byte="0">Intensity</Group></Channel>"#,
            other("Intensity"),
            Coarse,
        ),
        (
            r#"<Channel Name="Foggy dimmer"><Group Byte="0">Intensity</Group></Channel>"#,
            other("Intensity"),
            Coarse,
        ),
        (
            r#"<Channel Name="C"><Group Byte="0">Pan</Group></Channel>"#,
            Pan,
            Coarse,
        ),
        (
            r#"<Channel Name="C"><Group Byte="1">Pan</Group></Channel>"#,
            Pan,
            Fine,
        ),
        (
            r#"<Channel Name="C"><Group Byte="1">Tilt</Group></Channel>"#,
            Tilt,
            Fine,
        ),
        (
            r#"<Channel Name="C"><Group Byte="0">Colour</Group></Channel>"#,
            ColorWheel,
            Coarse,
        ),
        (
            r#"<Channel Name="C"><Group Byte="0">Gobo</Group></Channel>"#,
            Gobo,
            Coarse,
        ),
        (
            r#"<Channel Name="C"><Group Byte="0">Shutter</Group></Channel>"#,
            Shutter,
            Coarse,
        ),
        (
            r#"<Channel Name="C"><Group Byte="0">Speed</Group></Channel>"#,
            Speed,
            Coarse,
        ),
        (
            r#"<Channel Name="C"><Group Byte="0">Effect</Group></Channel>"#,
            Effect,
            Coarse,
        ),
        (
            r#"<Channel Name="C"><Group Byte="0">Prism</Group></Channel>"#,
            Prism,
            Coarse,
        ),
        (
            r#"<Channel Name="C"><Group Byte="0">Maintenance</Group></Channel>"#,
            Control,
            Coarse,
        ),
        (
            r#"<Channel Name="Nothing here"><Group Byte="0">Nothing</Group></Channel>"#,
            NoFunction,
            Coarse,
        ),
        (
            r#"<Channel Name="Iris"><Group Byte="0">Beam</Group></Channel>"#,
            Iris,
            Coarse,
        ),
        (
            r#"<Channel Name="Iris fine"><Group Byte="1">Beam</Group></Channel>"#,
            Iris,
            Fine,
        ),
        (
            r#"<Channel Name="Frost"><Group Byte="0">Beam</Group></Channel>"#,
            Frost,
            Coarse,
        ),
        (
            r#"<Channel Name="Zoom"><Group Byte="0">Beam</Group></Channel>"#,
            Zoom,
            Coarse,
        ),
        (
            r#"<Channel Name="Focus"><Group Byte="0">Beam</Group></Channel>"#,
            Focus,
            Coarse,
        ),
        (
            r#"<Channel Name="Beam angle"><Group Byte="1">Beam</Group></Channel>"#,
            other("Beam"),
            Fine,
        ),
        (
            r#"<Channel Name="Odd"><Group Byte="0">Sparkle</Group></Channel>"#,
            other("Sparkle"),
            Coarse,
        ),
        (r#"<Channel Name="C"/>"#, other("C"), Coarse),
    ];
    for (channel, function, byte) in cases {
        let found = only_channel(channel);
        assert_eq!(
            (&found.function, found.byte),
            (&function, byte),
            "{channel}"
        );
    }
}

#[test]
fn roles_without_a_preset_come_from_the_group() {
    let cases = [
        ("Amount of Fog", "Intensity", other("Intensity")),
        ("Haze", "Intensity", other("Intensity")),
        ("Hazer level", "Intensity", other("Intensity")),
        ("Smoke-output", "Intensity", other("Intensity")),
        ("FAN speed", "Intensity", other("Intensity")),
        ("Aux", "Intensity", other("Intensity")),
        ("Auxiliary", "Intensity", other("Intensity")),
        ("Dimming curve", "Intensity", other("Intensity")),
        ("Foggy dimmer", "Intensity", other("Intensity")),
        ("Dimmer", "Intensity", Dimmer),
        ("Focus", "Beam", Focus),
        ("Odd", "Sparkle", other("Sparkle")),
        ("C", "Pan", Pan),
        ("C", "Tilt", Tilt),
        ("C", "Colour", ColorWheel),
        ("C", "Gobo", Gobo),
        ("C", "Shutter", Shutter),
        ("C", "Speed", Speed),
        ("Fog", "Effect", Effect),
        ("C", "Prism", Prism),
        ("C", "Maintenance", Control),
        ("C", "Nothing", NoFunction),
    ];
    let actual = cases.each_ref().map(|(name, group, _)| {
        let channel = format!(r#"<Channel Name="{name}"><Group>{group}</Group></Channel>"#);
        let channel = only_channel(&channel);
        assert_eq!(channel.declared.group.as_deref(), Some(*group));
        assert_eq!(channel.declared.preset_stem(), None);
        channel.role()
    });
    assert_eq!(actual, cases.map(|(_, _, expected)| expected));

    let mut undeclared = only_channel(r#"<Channel Name="Dimmer"/>"#);
    undeclared.function = Dimmer;
    assert_eq!(undeclared.role(), other(""));
}

#[test]
fn roles_with_a_preset_respect_declared_colour_and_fixture_type() {
    let cases = [
        ("Fog", "IntensityRed", "Other", "", Red),
        (
            "Pump",
            "IntensityDimmer",
            "Smoke",
            "",
            other("IntensityDimmer"),
        ),
        (
            "Pump",
            "IntensityMasterDimmerFine",
            "Hazer",
            "",
            other("IntensityMasterDimmerFine"),
        ),
        ("Pump", "IntensityDimmerFine", "Other", "", Dimmer),
        (
            "Auxiliary Light Dimmer",
            "IntensityMasterDimmer",
            "Moving Head",
            "",
            Dimmer,
        ),
        ("Fan", "IntensityBlueFine", "Smoke", "", Blue),
        (
            "C",
            "UnknownFine",
            "Other",
            "<Group>Effect</Group>",
            other("UnknownFine"),
        ),
        (
            "C",
            "IntensityDimmer",
            "Smoke",
            "<Colour>White</Colour>",
            White,
        ),
    ];
    let actual = cases.each_ref().map(|(name, preset, kind, children, _)| {
        let channel = format!(r#"<Channel Name="{name}" Preset="{preset}">{children}</Channel>"#);
        let channel = channel_of_kind(&channel, kind);
        channel.role()
    });
    assert_eq!(actual, cases.map(|(_, _, _, _, expected)| expected));
}

#[test]
fn dimmer_roles_come_from_the_channels_in_each_mode() {
    for (kind, pump, bank) in [
        ("Smoke", other("IntensityDimmer"), other("Intensity")),
        ("Hazer", other("IntensityDimmer"), other("Intensity")),
        ("Dimmer", Dimmer, Dimmer),
        ("Other", Dimmer, other("Intensity")),
    ] {
        let xml = format!(
            r#"<FixtureDefinition><Manufacturer>A</Manufacturer><Model>M</Model><Type>{kind}</Type>
            <Channel Name="Level" Preset="IntensityDimmer"/>
            <Channel Name="Ch 1"><Group>Intensity</Group></Channel>
            <Channel Name="Lamp"><Group>Intensity</Group><Colour>Amber</Colour></Channel>
            <Channel Name="Fine" Preset="IntensityRedFine"/>
            <Channel Name="Aux"><Group>Effect</Group></Channel>
            <Mode Name="Unlit"><Channel Number="0">Level</Channel><Channel Number="1">Ch 1</Channel><Channel Number="2">Aux</Channel></Mode>
            <Mode Name="Lamp"><Channel Number="0">Level</Channel><Channel Number="1">Lamp</Channel></Mode>
            <Mode Name="Fine"><Channel Number="0">Level</Channel><Channel Number="1">Fine</Channel></Mode>
            <Mode Name="Heads">
                <Channel Number="0">Level</Channel><Channel Number="1">Level</Channel>
                <Channel Number="2">Lamp</Channel><Channel Number="3">Level</Channel>
                <Head><Channel>1</Channel><Channel>2</Channel></Head>
                <Head><Channel>0</Channel><Channel>1</Channel></Head>
            </Mode>
            </FixtureDefinition>"#
        );
        let fixture = parse("modes.qxf", xml.as_bytes()).unwrap();
        let roles: Vec<Vec<_>> = fixture
            .modes
            .iter()
            .map(|mode| mode.channels.iter().map(Channel::role).collect())
            .collect();
        assert_eq!(
            roles,
            [
                vec![pump.clone(), bank, Effect],
                vec![Dimmer, Amber],
                vec![Dimmer, Red],
                vec![pump.clone(), Dimmer, Amber, pump]
            ],
            "{kind}"
        );
    }
}

// ActsOn as written, what the mode reads: the channel it names, or why the mode is refused
#[test]
fn an_acts_on_names_a_channel_of_its_mode_or_the_mode_is_refused() {
    let unreadable = |text: &str| {
        Err(Problem::BadNumber {
            what: "ActsOn",
            text: text.into(),
        })
    };
    for (target, expected) in [
        (" 0 ", Ok(Some(0))),
        (
            "65535",
            Err(Problem::ActsOnPastEnd {
                channel: u16::MAX,
                channels: 1,
            }),
        ),
        ("65536", unreadable("65536")),
        ("-1", unreadable("-1")),
        ("Pump", unreadable("Pump")),
        ("", unreadable("")),
    ] {
        let xml = format!(
            r#"<FixtureDefinition><Manufacturer>A</Manufacturer><Model>M</Model><Type>Other</Type>
            <Channel Name="Level" Preset="IntensityDimmer"/>
            <Mode Name="One"><Channel Number="0" ActsOn="{target}">Level</Channel></Mode>
            </FixtureDefinition>"#
        );
        let read = match parse("number.qxf", xml.as_bytes()) {
            Ok(fixture) => Ok(fixture.modes[0].channels[0].declared.acts_on),
            Err(error) => {
                let Problem::NoModeKept(refused) = error.problem else {
                    panic!("{target}: {error}");
                };
                Err(refused[0].problem.clone())
            }
        };
        assert_eq!(read, expected, "{target}");
    }
}

#[test]
fn a_fog_fixture_only_dims_its_emitters_with_a_plain_level() {
    let cases = [
        ("", Dimmer),
        (r#"<Capability Min="3" Max="32">Level</Capability>"#, Dimmer),
        (r#"<Capability Min="0" Max="255" Preset="LampOn"/>"#, Dimmer),
        (
            r#"<Capability Min="1" Max="255" Preset="LampOn"/>"#,
            other("IntensityDimmer"),
        ),
        (
            r#"<Capability Min="0" Max="254" Preset="LampOn"/>"#,
            other("IntensityDimmer"),
        ),
        (
            r#"<Capability Min="0" Max="9">Off</Capability><Capability Min="10" Max="255">Output</Capability>"#,
            other("IntensityDimmer"),
        ),
    ];
    for kind in ["Smoke", "Hazer"] {
        for (ranges, expected) in &cases {
            let xml = format!(
                r#"<FixtureDefinition><Manufacturer>A</Manufacturer><Model>M</Model><Type>{kind}</Type>
                <Channel Name="Level" Preset="IntensityDimmer">{ranges}</Channel>
                <Channel Name="Red" Preset="IntensityRed"/>
                <Mode Name="Shared"><Channel Number="0">Level</Channel><Channel Number="1">Red</Channel>
                    <Head><Channel>0</Channel><Channel>1</Channel></Head></Mode>
                <Mode Name="Headless"><Channel Number="0">Level</Channel><Channel Number="1">Red</Channel></Mode>
                </FixtureDefinition>"#
            );
            for mode in parse("fog.qxf", xml.as_bytes()).unwrap().modes {
                // a level that does not dim the emitters runs fog: a dimmer preset that runs fog
                let level = &mode.channels[0];
                assert_eq!(
                    (&level.role(), level.runs_fog(), level.is_fog_dimmer()),
                    (expected, *expected != Dimmer, *expected != Dimmer),
                    "{kind} {}, {ranges}",
                    mode.name
                );
            }
        }
    }
}

#[test]
fn haze_strobe_effects_and_maintenance_are_guarded_and_nothing_else() {
    let cases = [
        (
            "Other",
            r#"<Channel Name="Strobe" Preset="ShutterStrobeSlowFast"/>"#,
            true,
        ),
        (
            "Other",
            r#"<Channel Name="Strobe"><Group Byte="0">Shutter</Group></Channel>"#,
            true,
        ),
        (
            "Other",
            r#"<Channel Name="Frost"><Group Byte="0">Effect</Group></Channel>"#,
            true,
        ),
        (
            "Other",
            r#"<Channel Name="Auto"><Group Byte="0">Effect</Group></Channel>"#,
            true,
        ),
        (
            "Other",
            r#"<Channel Name="Reset"><Group Byte="0">Maintenance</Group></Channel>"#,
            true,
        ),
        (
            "Hazer",
            r#"<Channel Name="Haze"><Group Byte="0">Intensity</Group></Channel>"#,
            true,
        ),
        (
            "Hazer",
            r#"<Channel Name="Fan"><Group Byte="0">Speed</Group></Channel>"#,
            true,
        ),
        (
            "Other",
            r#"<Channel Name="Red" Preset="IntensityRed"/>"#,
            false,
        ),
        (
            "Other",
            r#"<Channel Name="Dimmer" Preset="IntensityDimmer"/>"#,
            false,
        ),
        (
            "Other",
            r#"<Channel Name="Pan"><Group Byte="0">Pan</Group></Channel>"#,
            false,
        ),
        (
            "Other",
            r#"<Channel Name="Speed"><Group Byte="0">Speed</Group></Channel>"#,
            false,
        ),
        (
            "Other",
            r#"<Channel Name="Gobo"><Group Byte="0">Gobo</Group></Channel>"#,
            false,
        ),
        // a name alone guards nothing: no group, only the name "Intensity"
        ("Other", r#"<Channel Name="Intensity"/>"#, false),
        (
            "Other",
            r#"<Channel Name="Effect speed"><Group Byte="0">Nothing</Group></Channel>"#,
            false,
        ),
    ];
    for (kind, channel, guarded) in cases {
        let channel = channel_of_kind(channel, kind);
        assert_eq!(channel.guarded(), guarded, "{kind}: {}", channel.name);
    }
    // QTX Flare 1000: a plain Intensity beside the LEDs of a Smoke runs no fog by the
    // reader's rule, and the file does not show it dims light: guarded all the same
    let xml = r#"<FixtureDefinition><Manufacturer>A</Manufacturer><Model>M</Model><Type>Smoke</Type>
        <Channel Name="Fog Volume"><Group Byte="0">Intensity</Group></Channel>
        <Channel Name="Red" Preset="IntensityRed"/>
        <Mode Name="Headless"><Channel Number="0">Fog Volume</Channel><Channel Number="1">Red</Channel></Mode>
        </FixtureDefinition>"#;
    let mode = &parse("fog.qxf", xml.as_bytes()).unwrap().modes[0];
    let [volume, red] = &mode.channels[..] else {
        panic!("two channels")
    };
    assert_eq!(
        (volume.runs_fog(), volume.guarded(), red.guarded()),
        (false, true, false)
    );
}

#[test]
fn a_declared_colour_sets_both_the_role_and_the_writer_function() {
    for (name, colour) in [
        ("Red", Some(Red)),
        ("Green", Some(Green)),
        ("Blue", Some(Blue)),
        ("White", Some(White)),
        ("Amber", Some(Amber)),
        ("UV", Some(Uv)),
        ("Cyan", Some(Cyan)),
        ("Magenta", Some(Magenta)),
        ("Yellow", Some(Yellow)),
        ("Lime", Some(Lime)),
        ("Indigo", Some(Indigo)),
        ("red", None),
        ("Unknown", None),
    ] {
        for (group, fallback) in [("Intensity", other("Intensity")), ("Effect", Effect)] {
            let channel = only_channel(&format!(
                r#"<Channel Name="Fan"><Group>{group}</Group><Colour>{name}</Colour></Channel>"#
            ));
            let expected_role = colour.clone().unwrap_or(fallback);
            assert_eq!(channel.declared.emitter_colour(), colour);
            assert_eq!(
                (channel.role(), &channel.declared.colour, channel.function),
                (expected_role.clone(), &colour, expected_role),
                "{name} in {group}"
            );
        }
    }

    for (tag, expected) in [("", Red), ("<Colour>Blue</Colour>", Blue)] {
        let channel = only_channel(&format!(
            r#"<Channel Name="Lamp" Preset="IntensityRedFine">{tag}</Channel>"#
        ));
        assert_eq!(channel.declared.emitter_colour(), Some(expected));
    }
}

// the channel element, its default value
#[test]
fn a_channel_carries_the_default_its_definition_gives() {
    let cases: [(&str, Option<u8>); 5] = [
        (r#"<Channel Name="C" Preset="IntensityRed"/>"#, None),
        (
            r#"<Channel Name="C" Default="128" Preset="PositionPan"/>"#,
            Some(128),
        ),
        (
            r#"<Channel Name="C" Default="0"><Group Byte="0">Shutter</Group></Channel>"#,
            Some(0),
        ),
        (
            r#"<Channel Name="C" Default="255"><Group Byte="0">Effect</Group></Channel>"#,
            Some(255),
        ),
        (
            r#"<Channel Name="C" Default=" 32 " Preset="NoFunction"/>"#,
            Some(32),
        ),
    ];
    for (channel, default) in cases {
        assert_eq!(only_channel(channel).default, default, "{channel}");
    }
}

// Real files name a channel with a space at its end, in one place and not the other.
#[test]
fn a_mode_finds_a_channel_whose_name_has_spaces_at_the_end() {
    let cases = [
        ("Strobe ", "Strobe "),
        ("Strobe ", "Strobe"),
        ("Strobe", "Strobe "),
    ];
    for (defined, used) in cases {
        let source = format!(
            r#"<FixtureDefinition><Manufacturer>A</Manufacturer><Model>M</Model><Type>Other</Type>
 <Channel Name="{defined}" Preset="ShutterStrobeSlowFast"/>
 <Mode Name="M"><Channel Number="0">{used}</Channel></Mode></FixtureDefinition>"#
        );
        let fixture = parse("t.qxf", source.as_bytes()).expect("the name is found");
        let channel = fixture
            .modes
            .first()
            .and_then(|m| m.channels.first())
            .expect("one channel");
        assert_eq!(channel.function, Strobe, "{defined:?} / {used:?}");
    }
}

// the channel element, which way its values run
#[test]
fn a_channel_preset_says_which_way_its_values_run() {
    use fixture_library::Direction::{Down, Up};
    let cases: Vec<(&str, Option<Direction>)> = vec![
        (r#"Preset="SpeedPanSlowFast""#, Some(Up)),
        (r#"Preset="SpeedPanFastSlow""#, Some(Down)),
        (r#"Preset="SpeedTiltSlowFast""#, Some(Up)),
        (r#"Preset="SpeedTiltFastSlow""#, Some(Down)),
        (r#"Preset="SpeedPanTiltSlowFast""#, Some(Up)),
        (r#"Preset="SpeedPanTiltFastSlow""#, Some(Down)),
        (r#"Preset="ShutterStrobeSlowFast""#, Some(Up)),
        (r#"Preset="ShutterStrobeFastSlow""#, Some(Down)),
        (r#"Preset="ShutterIrisMinToMax""#, Some(Up)),
        (r#"Preset="ShutterIrisMaxToMin""#, Some(Down)),
        (r#"Preset="BeamFocusNearFar""#, Some(Up)),
        (r#"Preset="BeamFocusFarNear""#, Some(Down)),
        (r#"Preset="BeamZoomSmallBig""#, Some(Up)),
        (r#"Preset="BeamZoomBigSmall""#, Some(Down)),
        (r#"Preset="PrismRotationSlowFast""#, Some(Up)),
        (r#"Preset="PrismRotationFastSlow""#, Some(Down)),
        // a fine byte follows its coarse byte
        (r#"Preset="BeamZoomFine""#, None),
        (r#"Preset="ShutterIrisFine""#, None),
        (r#"Preset="BeamFocusFine""#, None),
        // a preset without a direction, or no preset
        (r#"Preset="IntensityRed""#, None),
        (r#"Preset="PositionPan""#, None),
        (r#"Preset="ColorWheel""#, None),
        (r#"Preset="SomethingSlowFast""#, None),
        ("", None),
    ];
    for (attributes, direction) in cases {
        let channel = format!(r#"<Channel Name="C" {attributes}/>"#);
        assert_eq!(only_channel(&channel).direction, direction, "{attributes}");
    }
}

// `ActsOn` belongs to the mode: the same channel acts on another channel in each mode
#[test]
fn acts_on_is_read_per_mode() {
    let xml = r#"<?xml version="1.0"?>
<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
 <Manufacturer>Acme</Manufacturer><Model>Test</Model><Type>Moving Head</Type>
 <Channel Name="Focus" Preset="BeamFocusNearFar"/>
 <Channel Name="Auto Focus"><Group Byte="0">Beam</Group></Channel>
 <Channel Name="Auto Focus fine" Preset="BeamFocusFine"/>
 <Mode Name="Named">
  <Channel Number="0">Focus</Channel><Channel Number="1">Auto Focus</Channel>
  <Channel Number="2" ActsOn="1">Auto Focus fine</Channel>
 </Mode>
 <Mode Name="Moved">
  <Channel Number="0">Auto Focus</Channel><Channel Number="1" ActsOn="0">Auto Focus fine</Channel>
  <Channel Number="2">Focus</Channel>
 </Mode>
 <Mode Name="None">
  <Channel Number="0">Focus</Channel><Channel Number="1">Auto Focus fine</Channel>
 </Mode>
</FixtureDefinition>"#;
    let fixture = parse("acts-on.qxf", xml.as_bytes()).unwrap();
    let acts_on: Vec<Vec<Option<u16>>> = fixture
        .modes
        .iter()
        .map(|mode| mode.channels.iter().map(|c| c.declared.acts_on).collect())
        .collect();
    assert_eq!(
        acts_on,
        [
            vec![None, None, Some(1)],
            vec![None, Some(0), None],
            vec![None, None]
        ]
    );
}

// a channel without a <Group>: the group QLC+ gives its preset (QLCChannel::setPreset in
// engine/src/qlcchannel.cpp). A <Group> it declares wins.
#[test]
fn a_channel_has_its_declared_group_else_the_qlc_group_of_its_preset() {
    let cases = [
        ("IntensityDimmer", "", Some("Intensity")),
        ("IntensityRedFine", "", Some("Intensity")),
        ("PositionPanFine", "", Some("Pan")),
        ("PositionTilt", "", Some("Tilt")),
        ("PositionXAxis", "", Some("Pan")),
        ("PositionYAxis", "", Some("Tilt")),
        ("SpeedPanTiltFastSlow", "", Some("Speed")),
        ("ColorRGBMixer", "", Some("Colour")),
        ("GoboIndexFine", "", Some("Gobo")),
        ("ShutterIrisMaxToMin", "", Some("Shutter")),
        ("BeamZoomFine", "", Some("Beam")),
        ("PrismRotationSlowFast", "", Some("Prism")),
        ("NoFunction", "", Some("Nothing")),
        ("Unknown", "", None),
        ("", "", None),
        ("", "<Group Byte=\"0\">Effect</Group>", Some("Effect")),
        (
            "IntensityDimmer",
            "<Group Byte=\"0\">Effect</Group>",
            Some("Effect"),
        ),
    ];
    for (preset, children, expected) in cases {
        let preset = if preset.is_empty() {
            String::new()
        } else {
            format!(r#" Preset="{preset}""#)
        };
        let channel = only_channel(&format!(
            r#"<Channel Name="C"{preset}>{children}</Channel>"#
        ));
        assert_eq!(
            channel.declared.pairing_group(),
            expected,
            "{preset} {children}"
        );
    }
}

// two presets from QLC+'s list (engine/src/qlcchannel.h) of one control, a coarse and its fine
// or two ways it runs: the family without Fine, the way it runs, Master, X and Y axis as pan and tilt
#[test]
fn a_fine_preset_is_in_the_family_of_its_coarse() {
    let cases = [
        (
            "IntensityMasterDimmer",
            "IntensityMasterDimmerFine",
            "IntensityDimmer",
        ),
        ("IntensityDimmer", "IntensityDimmerFine", "IntensityDimmer"),
        ("IntensityRed", "IntensityRedFine", "IntensityRed"),
        ("PositionPan", "PositionPanFine", "PositionPan"),
        ("PositionXAxis", "PositionPanFine", "PositionPan"),
        ("PositionYAxis", "PositionTiltFine", "PositionTilt"),
        ("ShutterIrisMinToMax", "ShutterIrisFine", "ShutterIris"),
        ("ShutterIrisMaxToMin", "ShutterIrisFine", "ShutterIris"),
        ("BeamFocusNearFar", "BeamFocusFine", "BeamFocus"),
        ("BeamFocusFarNear", "BeamFocusFine", "BeamFocus"),
        ("BeamZoomSmallBig", "BeamZoomFine", "BeamZoom"),
        ("BeamZoomBigSmall", "BeamZoomFine", "BeamZoom"),
        ("SpeedPanSlowFast", "SpeedPanFastSlow", "SpeedPan"),
    ];
    for (coarse, fine, family) in cases {
        let families = [coarse, fine].map(|preset| {
            only_channel(&format!(r#"<Channel Name="C" Preset="{preset}"/>"#))
                .declared
                .pairing_family()
        });
        assert_eq!(
            families,
            [Some(family), Some(family)].map(|f| f.map(String::from)),
            "{coarse} {fine}"
        );
    }
    let undeclared = only_channel(r#"<Channel Name="C"><Group Byte="0">Pan</Group></Channel>"#);
    assert_eq!(undeclared.declared.pairing_family(), None);
}

// QLC+ names a wheel's index (where it stands) GoboIndex, its slots GoboWheel
#[test]
fn an_index_preset_names_where_a_wheel_stands_not_its_slots() {
    let cases = [
        (r#"Preset="GoboIndex""#, true),
        (r#"Preset="GoboIndexFine""#, true),
        (r#"Preset="GoboWheel""#, false),
        (r#"Preset="ColorWheel""#, false),
        ("", false),
    ];
    for (preset, index) in cases {
        let channel = only_channel(&format!(r#"<Channel Name="C" {preset}/>"#));
        assert_eq!(channel.declared.is_index_preset(), index, "{preset}");
    }
}
