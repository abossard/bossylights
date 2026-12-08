//! Named ranges that select an effect, and the levels available inside that selection.
use fixture_library::{Mode, parse};
use rig::channels::{Change, Follows, Lowered, Shape, Width, lower, to_native};

const HERO: &[u8] = include_bytes!(
    "../../../research/rig-viz/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf"
);
const FROST: &[u8] = include_bytes!(
    "../../../research/rig-viz/fixtures/Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf"
);
const BEAM_BALL: &[u8] = include_bytes!(
    "../../../research/rig-viz/fixtures/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf"
);
const HAZER: &[u8] = include_bytes!("definitions/Stairville-Hz-200-DMX.qxf");

fn mode(source: &[u8], name: &str) -> Mode {
    parse("fixture.qxf", source)
        .unwrap()
        .modes
        .into_iter()
        .find(|m| m.name == name)
        .unwrap()
}

fn at(result: &Lowered, address: u32) -> Vec<(u8, Option<(u16, u16)>)> {
    let slots = result
        .compounds
        .iter()
        .find_map(|compound| {
            if let Shape::Slot { at, slots } = &compound.shape
                && *at == address
            {
                return Some(slots);
            }
            None
        })
        .expect("named ranges");
    slots
        .iter()
        .map(|slot| {
            (
                slot.byte,
                slot.sweep.map(|travel| {
                    (
                        to_native(0, travel, Width::Byte),
                        to_native(u16::MAX, travel, Width::Byte),
                    )
                }),
            )
        })
        .collect()
}

#[test]
fn a_mixed_channel_keeps_its_fixed_choices_and_each_variable_band() {
    let hero = lower(&mode(HERO, "23 Channel"), 40, 512).unwrap();
    // Spot shutter. Open, variable strobe, then open again.
    assert_eq!(
        at(&hero, 46),
        [(4, None), (130, Some((10, 250))), (253, None)]
    );
    assert_eq!(hero.channels[6].change, Change::Jump);
    // Prism 8..130 inserts the prism. Its separate clockwise mode varies in speed.
    assert_eq!(
        at(&hero, 52),
        [(3, None), (69, None), (193, Some((131, 255)))]
    );
    assert_eq!(hero.channels[12].change, Change::Jump);
    // Gobo rotation, offset 10, ActsOn wheel 9; both offsets count from the fixture.
    assert_eq!(hero.channels[10].acts_on, Some(49));
    assert_eq!(hero.channels[9].acts_on, None);
}

#[test]
fn each_beam_ball_tilt_band_keeps_its_own_position_or_speed() {
    // QXF chart in both modes: position, clockwise speed, stop, counterclockwise speed.
    for (name, tilt) in [("15-Channel", 1), ("49-Channel", 2)] {
        let result = lower(&mode(BEAM_BALL, name), 14, 512).unwrap();
        assert_eq!(
            at(&result, 14 + tilt),
            [
                (95, Some((0, 191))),
                (207, Some((222, 192))),
                (223, None),
                (240, Some((225, 255))),
            ],
            "{name}"
        );
    }
}

#[test]
fn single_full_range_controls_fade_without_following_dimmers() {
    let hazer = lower(&mode(HAZER, "Default"), 10, 512).unwrap();
    let frost_fixture = parse("frost.qxf", FROST).unwrap();
    let frost = frost_fixture
        .modes
        .iter()
        .find_map(|m| {
            let index = m.channels.iter().position(|c| c.name == "Frost")?;
            Some((lower(m, 0, 512).unwrap(), index))
        })
        .unwrap();
    for (result, index) in [(&hazer, 0), (&hazer, 1), (&frost.0, frost.1)] {
        let config = &result.channels[index];
        assert_eq!(
            (config.change, config.follows),
            (Change::Fade, Follows::NONE)
        );
        assert_eq!(at(result, config.at), [(127, Some((0, 255)))]);
    }
}

#[test]
fn only_distinct_speeds_supply_an_adjustable_band() {
    let src = br#"<FixtureDefinition><Manufacturer>Example</Manufacturer><Model>M</Model><Type>Other</Type>
        <Channel Name="Gate"><Group Byte="0">Shutter</Group>
          <Capability Min="0" Max="5" Preset="ShutterOpen">Open</Capability>
          <Capability Min="6" Max="10" Preset="StrobeFrequency" Res1="15">Fast fixed</Capability>
          <Capability Min="11" Max="15" Preset="StrobeFreqRange" Res1="20" Res2="8">Frequency</Capability>
          <Capability Min="16" Max="22" Preset="StrobeFreqRange" Res1="8" Res2="20">Frequency</Capability>
          <Capability Min="23" Max="30" Preset="StrobeFreqRange" Res1="8" Res2="8">Fixed</Capability>
          <Capability Min="31" Max="31" Preset="StrobeSlowToFast">One byte</Capability>
          <Capability Min="32" Max="50" Preset="FastToSlow">Sweep</Capability>
          <Capability Min="51" Max="60">Strobe mode 3</Capability>
          <Capability Min="61" Max="100" Preset="RotationStop">Increasing speed</Capability>
          <Capability Min="101" Max="130" Preset="StrobeRandomSlowToFast">Random A</Capability>
          <Capability Min="131" Max="172" Preset="StrobeRandomFastToSlow">Random B</Capability>
          <Capability Min="173" Max="255" Preset="StrobeRandom">Random C</Capability>
        </Channel>
        <Mode Name="M"><Channel Number="0">Gate</Channel></Mode></FixtureDefinition>"#;
    let result = lower(&mode(src, "M"), 0, 512).unwrap();
    assert_eq!(result.channels[0].change, Change::Jump);
    assert_eq!(
        at(&result, 0),
        [
            (2, None),
            (8, None),
            (13, Some((15, 11))),
            (19, Some((16, 22))),
            (26, None),
            (31, None),
            (41, Some((50, 32))),
            (55, None),
            (80, None),
            (115, Some((101, 130))),
            (151, Some((172, 131))),
            (214, None),
        ]
    );
}

#[test]
fn a_paired_fine_keeps_its_own_link_at_the_patched_address() {
    let src = br#"<FixtureDefinition><Manufacturer>Example</Manufacturer><Model>M</Model><Type>Other</Type>
        <Channel Name="Pan" Preset="PositionPan"/>
        <Channel Name="Pan fine" Preset="PositionPanFine"/>
        <Mode Name="M"><Channel Number="0">Pan</Channel><Channel Number="1" ActsOn="0">Pan fine</Channel></Mode>
        </FixtureDefinition>"#;
    let result = lower(&mode(src, "M"), 511, 1024).unwrap();
    assert_eq!(
        result.pairs,
        [rig::channels::Pair {
            coarse: 511,
            fine: 512
        }]
    );
    assert_eq!(
        result
            .channels
            .iter()
            .map(|c| c.acts_on)
            .collect::<Vec<_>>(),
        [None, Some(511)]
    );
}

#[test]
fn a_full_range_alone_cannot_turn_a_program_or_switch_into_a_fade() {
    for (name, group, preset, label) in [
        ("Reset", "Maintenance", "ResetAll", "Increasing speed"),
        ("Reset Speed", "Maintenance", "SlowToFast", "Slow to fast"),
        ("Unused", "Nothing", "SlowToFast", "Slow to fast"),
        ("Pattern", "Gobo", "", "32 Patterns"),
        ("Chase 1 Colour", "Colour", "", "Colour chase"),
        (
            "Light Show Program",
            "Effect",
            "",
            "Program increasing speed",
        ),
        ("Reserved", "Nothing", "", "0-100%"),
        ("Sound sensitive", "Maintenance", "", "Sensitivity 0-100%"),
    ] {
        let preset = if preset.is_empty() {
            String::new()
        } else {
            format!(r#" Preset="{preset}""#)
        };
        let xml = format!(
            r#"<FixtureDefinition><Manufacturer>Example</Manufacturer><Model>M</Model><Type>Other</Type>
            <Channel Name="{name}"><Group Byte="0">{group}</Group><Capability Min="0" Max="255"{preset}>{label}</Capability></Channel>
            <Mode Name="M"><Channel Number="0">{name}</Channel></Mode></FixtureDefinition>"#
        );
        let result = lower(&mode(xml.as_bytes(), "M"), 0, 512).unwrap();
        assert_eq!(result.channels[0].change, Change::Jump, "{name}");
        assert_eq!(at(&result, 0), [(127, None)], "{name}");
    }
}

#[test]
fn a_link_can_refer_to_the_same_control_and_a_linked_coarse_does_not_lend_it_to_its_fine() {
    let xml = br#"<FixtureDefinition><Manufacturer>Example</Manufacturer><Model>M</Model><Type>Other</Type>
        <Channel Name="Pan" Preset="PositionPan"/>
        <Channel Name="Pan fine" Preset="PositionPanFine"/>
        <Mode Name="M"><Channel Number="0" ActsOn="0">Pan</Channel><Channel Number="1">Pan fine</Channel></Mode>
        </FixtureDefinition>"#;
    let result = lower(&mode(xml, "M"), 10, 512).unwrap();
    assert_eq!(
        result.pairs,
        [rig::channels::Pair {
            coarse: 10,
            fine: 11
        }]
    );
    assert_eq!(
        result
            .channels
            .iter()
            .map(|c| c.acts_on)
            .collect::<Vec<_>>(),
        [Some(10), None]
    );
}

#[test]
fn a_fog_amount_preset_fades_but_stepped_durations_jump() {
    let source = include_bytes!("definitions/Stairville-SF-1500.qxf");
    let fog = lower(&mode(source, "Normal"), 0, 512).unwrap();
    let controls = fog
        .channels
        .iter()
        .map(|config| (config.change, config.follows))
        .collect::<Vec<_>>();
    assert_eq!(controls[1], (Change::Fade, Follows::NONE));
    assert_eq!(controls[2], (Change::Jump, Follows::NONE));
    assert!(at(&fog, 2).iter().all(|(_, sweep)| sweep.is_none()));
}

#[test]
fn words_must_prove_both_a_rate_or_amount_and_its_direction() {
    for (name, group, label, ends) in [
        ("Prism", "Prism", "increasing speed", Some((10, 250))),
        ("Blade", "Shutter", "speed increasing", Some((10, 250))),
        ("Rate", "Speed", "slow to fast", Some((10, 250))),
        ("Prism", "Prism", "decreasing speed", Some((250, 10))),
        ("Blade", "Shutter", "speed decreasing", Some((250, 10))),
        ("Rate", "Speed", "fast to slow", Some((250, 10))),
        // Clay Paky Alpha Beam 1500, Eurolite KLS Laser Bar and Evolight Colours SL3.
        (
            "Prism",
            "Prism",
            "CW Fast -> Slow Rotation",
            Some((250, 10)),
        ),
        (
            "Gate",
            "Shutter",
            "Strobe effect slow → fast",
            Some((10, 250)),
        ),
        ("Rate", "Speed", "Speed: Fast > Slow", Some((250, 10))),
        // Briteq BT-W07L12 describes the shutter motion of one effect.
        ("Gate", "Shutter", "Shutter fast close slow open", None),
        ("Fan speed", "Speed", "Amount 100% to 0%", Some((250, 10))),
        (
            "Frost",
            "Effect",
            "Increasing frost 0-100%",
            Some((10, 250)),
        ),
        ("Fan", "Speed", "0% to 100%", Some((10, 250))),
        ("Fog", "Intensity", "100-0%", Some((250, 10))),
        ("Mode", "Effect", "Intensity 0-100%", None),
        ("Frost", "Effect", "Modes 0-100", None),
        ("Gate", "Shutter", "Mode 0-100%", None),
        (
            "Prism",
            "Prism",
            "increasing speed / decreasing speed",
            None,
        ),
    ] {
        let xml = format!(
            r#"<FixtureDefinition><Manufacturer>Example</Manufacturer><Model>M</Model><Type>Other</Type>
            <Channel Name="{name}"><Group Byte="0">{group}</Group><Capability Min="10" Max="250">{label}</Capability></Channel>
            <Mode Name="M"><Channel Number="0">{name}</Channel></Mode></FixtureDefinition>"#
        );
        let result = lower(&mode(xml.as_bytes(), "M"), 0, 512).unwrap();
        assert_eq!(result.channels[0].change, Change::Jump, "{label}");
        assert_eq!(at(&result, 0), [(130, ends)], "{label}");
    }
}

#[test]
fn the_whole_native_control_fades_only_when_its_entire_range_is_continuous() {
    // A speed group can also be an untyped selector. A directional speed preset
    // without ranges is continuous. One unused byte at either end makes a band.
    let xml = br#"<FixtureDefinition><Manufacturer>Example</Manufacturer><Model>M</Model><Type>Other</Type>
        <Channel Name="Rate" Preset="SpeedPanSlowFast"/>
        <Channel Name="Mode speed"><Group Byte="0">Speed</Group></Channel>
        <Channel Name="Partial start"><Group Byte="0">Speed</Group><Capability Min="0" Max="254" Preset="SlowToFast">Rate</Capability></Channel>
        <Channel Name="Partial end"><Group Byte="0">Speed</Group><Capability Min="1" Max="255" Preset="SlowToFast">Rate</Capability></Channel>
        <Channel Name="Rate LSB"><Group Byte="1">Speed</Group><Capability Min="10" Max="20" Preset="SlowToFast">Fine</Capability></Channel>
        <Mode Name="M"><Channel Number="0">Rate</Channel><Channel Number="1">Rate LSB</Channel>
            <Channel Number="2">Mode speed</Channel><Channel Number="3">Partial start</Channel><Channel Number="4">Partial end</Channel></Mode>
        </FixtureDefinition>"#;
    let result = lower(&mode(xml, "M"), 0, 512).unwrap();
    assert_eq!(result.channels[0].change, Change::Fade);
    for channel in &result.channels[2..=4] {
        assert_eq!(channel.change, Change::Jump);
    }
    assert!(
        !result
            .compounds
            .iter()
            .any(|c| matches!(c.shape, Shape::Slot { at: 1, .. }))
    );
    assert_eq!(at(&result, 3), [(127, Some((0, 254)))]);
    assert_eq!(at(&result, 4), [(128, Some((1, 255)))]);
}

#[test]
fn unsegmented_strobe_and_prism_rate_presets_fade_in_their_declared_direction() {
    // TSSS XL35, Ayra ERO Micro Beam FX, Briteq BT-575S, Proel Dreamlight 250.
    for (group, preset, expected) in [
        (
            "Shutter",
            r#"Preset="ShutterStrobeSlowFast""#,
            (Change::Fade, 0, 255),
        ),
        (
            "Shutter",
            r#"Preset="ShutterStrobeFastSlow""#,
            (Change::Fade, 255, 0),
        ),
        (
            "Prism",
            r#"Preset="PrismRotationSlowFast""#,
            (Change::Fade, 0, 255),
        ),
        (
            "Prism",
            r#"Preset="PrismRotationFastSlow""#,
            (Change::Fade, 255, 0),
        ),
        ("Prism", "", (Change::Jump, 0, 255)),
        ("Shutter", "", (Change::Jump, 0, 255)),
    ] {
        let xml = format!(
            r#"<FixtureDefinition><Manufacturer>Example</Manufacturer><Model>M</Model><Type>Other</Type>
            <Channel Name="Rate" {preset}><Group Byte="0">{group}</Group></Channel>
            <Mode Name="M"><Channel Number="0">Rate</Channel></Mode></FixtureDefinition>"#
        );
        let config = lower(&mode(xml.as_bytes(), "M"), 0, 512).unwrap().channels[0];
        assert_eq!(
            (
                config.change,
                to_native(0, config.travel, Width::Byte),
                to_native(u16::MAX, config.travel, Width::Byte)
            ),
            expected,
            "{group}, {preset}"
        );
    }
}
