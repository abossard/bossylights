//! Named ranges that select an effect, and the levels available inside that selection.
mod common;

use engine_core::{Control, Controls, Levels, Light, Rgb, Setting, Universes};
use fixture_library::{Mode, parse};
use rig::channels::{Change, Lowered, Shape, Width, lower, to_native};
use rig::compile;
use std::num::NonZeroU8;

const BEAM_BALL: &[u8] =
    include_bytes!("../../../fixtures/qlcplus/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf");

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
        [engine_core::Pair {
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

/// A fixture file, its mode, the channels with its flashes from 1, the byte of Off, and each flash that
/// it has: the number of the step, the bytes at the amounts 0, 128 and 255, and the middle of the range.
type Flashes<'a> = (&'a [u8], &'a str, &'a [usize], u8, &'a [(u8, [u8; 3], u8)]);

/// Each byte is by hand from the fixture file. 128 of 255 is 50 %. A step that a type does not have
/// gives no word, so the type keeps its other values.
#[test]
fn strobe_pulse_and_random_give_the_range_of_each_type_with_this_flash() {
    let cases: [Flashes; 9] = [
        // the strobe goes from fast to slow, the pulse and the random strobe from slow to fast
        (
            include_bytes!("definitions/American-DJ-Focus-Spot-4Z.qxf"),
            "16 Channel",
            &[6],
            47,
            &[
                (1, [95, 79, 64], 79),
                (2, [128, 144, 159], 143),
                (5, [192, 208, 223], 207),
            ],
        ),
        // the Mover: its Spot and its Wash
        (
            include_bytes!(
                "../../../fixtures/qlcplus/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf"
            ),
            "23 Channel",
            &[7, 15],
            4,
            &[(1, [10, 130, 250], 130)],
        ),
        // the Strobe: "No function" is its Off
        (
            include_bytes!(
                "../../../fixtures/qlcplus/Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf"
            ),
            "7 Channel",
            &[6],
            4,
            &[(1, [9, 132, 255], 132)],
        ),
        // the UV wash: a strobe in the whole range, and the file has no ranges
        (
            include_bytes!("../../../fixtures/qlcplus/Cameo/Cameo-Thunderwash-600-UV.qxf"),
            "4 Channel",
            &[2],
            0,
            &[(1, [0, 128, 255], 127)],
        ),
        // Ramp up rises and Ramp down falls
        (
            include_bytes!("definitions/Robe-ColorSpot-575-AT.qxf"),
            "2 - 19-Channel",
            &[18],
            47,
            &[
                (1, [64, 80, 95], 79),
                (3, [128, 136, 143], 135),
                (4, [159, 151, 144], 151),
                (5, [192, 208, 223], 207),
            ],
        ),
        // the random strobe has no amount, and the first range is closed: Off is the open one after it
        (
            include_bytes!("definitions/Martin-Rush-MH6-Wash.qxf"),
            "Standard",
            &[1],
            11,
            &[(1, [16, 74, 131], 73), (5, [243; 3], 243)],
        ),
        // 3 random strobes with no amount: the first one counts
        (
            include_bytes!("definitions/Clay-Paky-Alpha-Spot-575-HPE.qxf"),
            "Option 16b",
            &[6],
            105,
            &[
                (1, [4, 54, 103], 53),
                (2, [108, 158, 207], 157),
                (5, [219; 3], 219),
            ],
        ),
        // the first random strobe has no amount, so the second one counts. Of 2 strobes and 4 pulses
        // with an amount the first one counts
        (
            include_bytes!("../../../fixtures/qlcplus/Briteq/Briteq-BT-W12L10.qxf"),
            "16 channel mode",
            &[1],
            34,
            &[
                (1, [64, 57, 50], 57),
                (2, [84, 77, 70], 77),
                (5, [144, 137, 130], 137),
            ],
        ),
        (
            include_bytes!("../../fixture-library/tests/definitions/Generic-Generic-RGB.qxf"),
            "RGB Dimmer",
            &[],
            0,
            &[],
        ),
    ];
    for (source, name, channels, off, flashes) in cases {
        let rigged = compile(
            &mode(source, name),
            common::at(1),
            common::light(0),
            Universes::ONE,
            common::lights(),
        )
        .unwrap();
        // the bytes of a red light at full with this setting of Strobe, and the count of its words
        let shows = |setting: Option<Setting>| {
            let mut controls = Controls::NONE;
            controls.set(Control::new(25).unwrap(), setting);
            let light = Light {
                intensity: Some(u16::MAX),
                colour: Some(Rgb {
                    red: u16::MAX,
                    green: 0,
                    blue: 0,
                }),
                controls,
                ..Light::DARK
            };
            let mut out = [Levels::ZERO];
            common::shown(&vec![light; rigged.fields.len()], &rigged, &mut out);
            let words = rigged.fields.iter().map(|each| each.offers(&light).count());
            (out[0].0, words.sum::<usize>())
        };
        let without = shows(None);
        let with = |byte: u8| {
            let (mut bytes, words) = without;
            for channel in channels {
                bytes[channel - 1] = byte;
            }
            (bytes, words + channels.len())
        };
        assert_eq!(shows(Some(Setting::Off)), with(off), "{name}: Off");
        for step in (1..=8).filter_map(NonZeroU8::new) {
            let flash = flashes.iter().find(|(number, ..)| *number == step.get());
            for (at, amount) in [0, 128, 255].into_iter().enumerate() {
                assert_eq!(
                    shows(Some(Setting::In { step, amount })),
                    flash.map_or(without, |(_, bytes, _)| with(bytes[at])),
                    "{name}: step {step} at {amount}"
                );
            }
            assert_eq!(
                shows(Some(Setting::Step(step))),
                flash.map_or(without, |(_, _, middle)| with(*middle)),
                "{name}: step {step} with no amount"
            );
        }
        // an amount alone is the plain strobe from its slowest to its fastest, and 0 is Off
        let plain = flashes.iter().find(|(number, ..)| *number == 1);
        for (amount, at) in [(1, 0), (128 * 257, 1), (u16::MAX, 2)] {
            assert_eq!(
                shows(Some(Setting::Amount(amount))),
                plain.map_or(without, |(_, bytes, _)| with(bytes[at])),
                "{name}: an amount of {amount}"
            );
        }
        assert_eq!(shows(Some(Setting::Amount(0))), with(off), "{name}: 0");
    }
}
