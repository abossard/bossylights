//! Mover properties to bytes: position, a colour on a wheel and a gobo by wheel and
//! slot, each at address 1. A light refuses a gobo that its wheel cannot show.

mod common;

use common::{all, at, light, lights, mode};
use engine_core::{
    Field, Gobo, Levels, Light, LightRun, Position, Property, Refusal, Rgb, Universes, Value, Wheel,
};
use fixture_library::{Byte, Does, Function, Mode};
use rig::{Rigged, Unfit, compile, supports};

const HERO: &[u8] =
    include_bytes!("../../../fixtures/qlcplus/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf");
const ROGUE: &[u8] = include_bytes!("../../../fixtures/qlcplus/Chauvet/Chauvet-Rogue-R2-Spot.qxf");
const FULL: u16 = u16::MAX;
const RED: Rgb = Rgb {
    red: FULL,
    green: 0,
    blue: 0,
};
const WHITE: Rgb = Rgb {
    red: FULL,
    green: FULL,
    blue: FULL,
};
const CYAN: Rgb = Rgb {
    red: 0,
    green: FULL,
    blue: FULL,
};
const ORANGE: Rgb = Rgb {
    red: FULL,
    green: 0x8000,
    blue: 0,
};

/// A channel, counted from 1, and its byte.
type Bytes = (usize, u8);

fn rigged(mode: &Mode) -> Rigged {
    compile(mode, at(1), light(0), Universes::ONE, lights()).unwrap()
}

fn shehds() -> Mode {
    mode("Shehds-LED-Spot-100W.qxf", "14 Channel")
}

fn wheel(number: u8) -> Wheel {
    Wheel::new(number).unwrap()
}

fn gobo(number: u8, slot: u8) -> Gobo {
    Gobo {
        wheel: wheel(number),
        slot,
    }
}

/// A light holding each slot of `gobos`, wheel 1 first.
fn gobos(gobos: [Option<u8>; Wheel::COUNT]) -> Light {
    Light {
        gobos,
        ..Light::DARK
    }
}

const fn unsupported(light: u32, property: Property) -> Refusal {
    Refusal::Unsupported { light, property }
}

#[test]
fn each_property_goes_to_its_channels() {
    let elation = mode("Elation-EVC-MH.qxf", "12-CH");
    let martin = mode("Martin-Rush-MH6-Wash.qxf", "Standard");
    let aimed = Light {
        position: Some(Position {
            pan: 0x1234,
            tilt: 0x5678,
        }),
        ..Light::DARK
    };
    let shows = |colour, gobo: Option<Gobo>| Light {
        colour,
        ..gobo.map_or(Light::DARK, |gobo| Value::Gobo(gobo).light())
    };
    // (mode, the light, channels from 1 and the bytes they show)
    type Case<'a> = (&'a Mode, Light, &'a [Bytes]);
    let x4 = mode("GLP-Impression-X4.qxf", "Normal");
    let platinum = mode("Elation-Platinum-Spot-5R.qxf", "Basic");
    let mac = mode("Martin-MAC-2000-Wash.qxf", "8-bit with Color Wheel 2");
    let stairville = mode("Stairville-BS-280-R10-BeamSpot.qxf", "15 Channel");
    let alpha = mode("Clay-Paky-Alpha-Spot-575-HPE.qxf", "Option 16b");
    let rush = mode("Martin-Rush-MH5-Profile.qxf", "Mode 1");
    let rogue = fixture_library::parse("rogue.qxf", ROGUE)
        .unwrap()
        .modes
        .into_iter()
        .find(|m| m.name == "21 Channel")
        .unwrap();
    let cases: [Case; 21] = [
        // 2 colour wheels: only wheel 2 has the nearest colour, its Light Blue at 56 to 63
        (&rogue, shows(Some(CYAN), None), &[(9, 3), (10, 59)]),
        (
            &elation,
            aimed,
            &[(1, 0x12), (2, 0x34), (3, 0x56), (4, 0x78), (9, 0)],
        ),
        (&martin, aimed, &[(9, 0), (10, 0x12), (11, 0x34)]),
        // nothing held: the pan in its middle, and each other channel at its default
        (&elation, Light::DARK, &[(1, 128), (2, 0), (9, 0)]),
        // a static colour is the lower midpoint of its range: red is 5 to 9
        (&shehds(), shows(Some(RED), None), &[(6, 7), (7, 0), (8, 0)]),
        // open is white
        (&shehds(), shows(Some(WHITE), None), &[(6, 2)]),
        // Static Gobo / Gobo 2 is the third slot of wheel 1, after open and Gobo 1:
        // 20 to 29. The rotating gobo wheel stays at its default
        (
            &shehds(),
            shows(None, Some(gobo(1, 3))),
            &[(6, 0), (7, 24), (8, 0)],
        ),
        (&shehds(), shows(None, Some(gobo(2, 7))), &[(7, 0), (8, 64)]),
        // each wheel shows its own slot
        (
            &shehds(),
            gobos([Some(3), Some(7), None]),
            &[(7, 24), (8, 64)],
        ),
        (&shehds(), Light::DARK, &[(6, 0), (7, 0), (8, 0)]),
        // a hybrid holds its wheel where the mix goes through: 0 to 7, not fixed white
        (
            &x4,
            Light {
                intensity: Some(FULL),
                ..shows(Some(RED), None)
            },
            &[(5, 3), (6, 255)],
        ),
        (&x4, Light::DARK, &[(5, 3)]),
        // CMY beside a wheel: open white at 0, not "Random color CMY, fast" at 244
        (
            &mac,
            Light {
                intensity: Some(FULL),
                ..shows(Some(RED), None)
            },
            &[(3, 0), (4, 255), (5, 255), (7, 0)],
        ),
        // an open range without a preset is slot 1, before Gobo 1
        (&platinum, shows(None, Some(gobo(2, 1))), &[(6, 3)]),
        (&platinum, shows(None, Some(gobo(2, 2))), &[(6, 11)]),
        (&platinum, shows(None, Some(gobo(1, 1))), &[(4, 4)]),
        // a wheel whose gobos are named "Gobo 2" without a preset is wheel 1: 5 to 8,
        // and the next wheel is wheel 2: open, Gobo 1, then Gobo 2 at 13 to 19
        (
            &stairville,
            gobos([Some(2), Some(3), None]),
            &[(6, 6), (7, 16)],
        ),
        // "No gobo" is open, slot 1: 0 to 7. Gobo 1 is slot 2: 8 to 15
        (&alpha, shows(None, Some(gobo(1, 1))), &[(9, 3)]),
        (&alpha, shows(None, Some(gobo(1, 2))), &[(9, 11)]),
        // "Open - Gobo selection" is open, slot 1: 0 to 4. Gobo 1 is slot 2: 5 to 9
        (&rush, shows(None, Some(gobo(1, 1))), &[(6, 2)]),
        (&rush, shows(None, Some(gobo(1, 2))), &[(6, 7)]),
    ];
    for (mode, light, bytes) in cases {
        let mut out = [Levels::ZERO];
        let rigged = rigged(mode);
        common::shown(&[light], &rigged, &mut out);
        let word = |field| match field {
            Field::Byte(at) => u16::from(out[0].0[at as usize]),
            Field::Word(_) => 0,
        };
        let seen = rigged.fields[0].seen(word, light.intensity).colour;
        assert!(
            light.colour.is_none_or(|held| held == WHITE) || seen != Some(WHITE),
            "{} shows white for {light:?}",
            mode.name
        );
        for &(channel, byte) in bytes {
            assert_eq!(
                out[0].0.get(channel - 1),
                Some(&byte),
                "{} channel {channel} of {light:?}",
                mode.name
            );
        }
    }
}

#[test]
fn a_gobo_cuts_to_its_slot() {
    let rigged = rigged(&shehds());
    let mut out = [Levels::ZERO];
    // (gobo, channel 7) one frame after the other: never a byte between two slots
    for (slot, byte) in [(3, 24), (8, 74), (2, 14), (3, 24)] {
        let light = gobos([Some(slot), None, None]);
        common::shown(&[light], &rigged, &mut out);
        assert_eq!(out[0].0[6], byte, "slot {slot}");
    }
}

#[test]
fn a_light_refuses_what_its_wheel_cannot_show() {
    // light 0: a Shehds spot (wheels), light 1: a Generic RGB (mixes, no wheel)
    let spot = rigged(&shehds());
    let par = compile(
        &mode("Generic-Generic-RGB.qxf", "RGB"),
        at(100),
        light(1),
        Universes::ONE,
        lights(),
    )
    .unwrap();
    let writers: Vec<_> = spot.writers.into_iter().chain(par.writers).collect();
    let run = |first, count| LightRun::new(light(first), count, lights()).unwrap();
    let both = [run(0, 2)];
    let par_only = [run(1, 1)];
    let colour = |colour| Light {
        colour: Some(colour),
        ..Light::DARK
    };
    let gobo_of = |number, slot| Value::Gobo(gobo(number, slot)).light();
    // (lights, values, result)
    let cases: [(&[LightRun], Light, Result<(), Refusal>); 16] = [
        (&both, colour(RED), Ok(())),
        (&both, colour(WHITE), Ok(())),
        // no black and no orange on the wheel: it shows the nearest colour (Q13)
        (&both, colour(Rgb::BLACK), Ok(())),
        (&both, colour(ORANGE), Ok(())),
        // a light that mixes shows any colour
        (&par_only, colour(Rgb::BLACK), Ok(())),
        (&par_only, colour(ORANGE), Ok(())),
        (&both, gobo_of(1, 3), Ok(())),
        (&both, gobo_of(2, 7), Ok(())),
        (
            &both,
            gobo_of(2, 8),
            Err(unsupported(1, Property::Gobo(wheel(2)))),
        ),
        // each wheel its own property: one slot it has, one it has not
        (&both, gobos([Some(3), Some(7), None]), Ok(())),
        (
            &both,
            gobos([Some(3), Some(8), None]),
            Err(unsupported(1, Property::Gobo(wheel(2)))),
        ),
        (
            &both,
            gobos([Some(40), Some(7), None]),
            Err(unsupported(1, Property::Gobo(wheel(1)))),
        ),
        // a light without that gobo wheel has nothing to show it with: let through
        (&both, gobo_of(3, 1), Ok(())),
        (&par_only, gobo_of(1, 9), Ok(())),
        // a position is an amount: any value
        (
            &both,
            Light {
                position: Some(Position { pan: 1, tilt: 2 }),
                ..Light::DARK
            },
            Ok(()),
        ),
        (&both, Light::DARK, Ok(())),
    ];
    for (runs, values, expected) in cases {
        assert_eq!(
            supports(&writers, runs, &values),
            expected,
            "{values:?} on {runs:?}"
        );
    }
}

/// A test fixture: `channels` as QLC+ writes them, one mode with all of them in order.
fn made(channels: &str, names: &[&str]) -> Mode {
    let numbers: String = names
        .iter()
        .enumerate()
        .map(|(n, name)| format!(r#"<Channel Number="{n}">{name}</Channel>"#))
        .collect();
    let definition = format!(
        r#"<?xml version="1.0"?>
<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
 <Manufacturer>Test</Manufacturer><Model>Wheels</Model><Type>Moving Head</Type>
 {channels}
 <Mode Name="Test">{numbers}</Mode>
</FixtureDefinition>"#
    );
    fixture_library::parse("wheels.qxf", definition.as_bytes())
        .unwrap()
        .modes
        .remove(0)
}

/// The Beam Ball uses its Tilt bytes above 191 for endless rotation.
#[test]
fn the_beam_balls_position_ends_before_its_endless_rotation() {
    use rig::channels::{Change, Sense, Shape, Travel, Width, lower, to_native};

    let qxf = include_bytes!(
        "../../../fixtures/qlcplus/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf"
    );
    let fixture = fixture_library::parse("beam-ball.qxf", qxf).unwrap();
    for (name, tilt_index, paired) in [("15-Channel", 1, false), ("49-Channel", 2, true)] {
        let mode = fixture.modes.iter().find(|m| m.name == name).unwrap();
        let table = lower(mode, 0, 512).unwrap();
        let travel = Travel {
            low: 0,
            high: 191,
            sense: Sense::Rising,
        };
        assert_eq!(table.channels[tilt_index].travel, travel, "{name}");
        assert_eq!(table.channels[tilt_index].change, Change::Jump);
        assert!(table.compounds.iter().any(|c| {
            matches!(c.shape, Shape::Slot { at, .. } if at == table.channels[tilt_index].at)
        }));
        if paired {
            assert_eq!(table.channels[tilt_index + 1].travel, travel, "Tilt fine");
        }
        let compiled = rigged(mode);
        for (tilt, high, low, native_byte) in [
            (0, 0, 0, 0),
            (0x4000, 48, 0, 48),
            (0x8000, 96, 0, 96),
            (0xc000, 144, 0, 143),
            (u16::MAX, 191, 255, 191),
        ] {
            // `high` is the high byte of the word. A native byte
            // rounds the normalised position directly onto 0..191.
            assert_eq!(to_native(tilt, travel, Width::Byte), native_byte);
            assert_eq!(
                to_native(tilt, travel, Width::Word),
                u16::from_be_bytes([high, low])
            );
            let position = Value::Position(Position { pan: 0x1234, tilt }).light();
            let mut frame = [Levels::ZERO];
            common::shown(&[position], &compiled, &mut frame);
            let bytes = &frame[0].0;
            if paired {
                assert_eq!(bytes[..4], [0x12, 0x34, high, low], "{name} {tilt}");
            } else {
                assert_eq!(bytes[..2], [0x12, high], "{name} {tilt}");
            }
        }
    }
}

/// Asteroid 1200 has a separate continuous-rotation channel. MAC500 annotates a plain
/// axis with its left, centre and right positions. These are the QXF ranges of each.
#[test]
fn a_spin_axis_stays_out_of_xy_and_a_full_positional_axis_keeps_its_travel() {
    use engine_core::Field;
    use rig::channels::{Change, Shape, lower};

    let channels = r#"<Channel Name="Pan Continuous Rotation"><Group Byte="0">Pan</Group>
        <Capability Min="0" Max="127">No function</Capability>
        <Capability Min="128" Max="189" Preset="RotationClockwiseFastToSlow">Clockwise Rotation Fast-&gt;Slow</Capability>
        <Capability Min="190" Max="193" Preset="RotationStop">No function</Capability>
        <Capability Min="194" Max="255" Preset="RotationCounterClockwiseSlowToFast">Counter-Clockwise Rotation Slow-&gt;Fast</Capability>
        </Channel>
        <Channel Name="Pan"><Group Byte="0">Pan</Group>
        <Capability Min="0" Max="126">Left</Capability>
        <Capability Min="127" Max="127">Center</Capability>
        <Capability Min="128" Max="255">Right</Capability>
        </Channel><Channel Name="Tilt" Preset="PositionTilt"/>"#;
    let mode = made(channels, &["Pan Continuous Rotation", "Pan", "Tilt"]);
    let table = lower(&mode, 0, 512).unwrap();
    assert_eq!(table.channels[0].change, Change::Jump);
    assert_eq!(table.channels[1].change, Change::Fade);
    assert!(table.compounds.iter().any(|c| matches!(
        c.shape,
        Shape::Xy {
            pan: Field::Byte(1),
            tilt: Field::Byte(2),
            ..
        }
    )));
    let compiled = rigged(&mode);
    for pan in [0, 0x8000, u16::MAX] {
        let position = Value::Position(Position { pan, tilt: 0x3a00 }).light();
        let mut frame = [Levels::ZERO];
        common::shown(&[position], &compiled, &mut frame);
        assert_eq!(frame[0].0[..3], [0, pan.to_be_bytes()[0], 0x3a]);
    }
}

/// A position can occupy an interior band and run backwards. Pan keeps its full travel.
#[test]
fn the_same_indexed_interval_sets_native_travel_and_the_position_writer() {
    use rig::channels::{Sense, Travel, lower};

    let channels = r#"<Channel Name="Pan" Preset="PositionPan"/>
        <Channel Name="Tilt"><Group Byte="0">Tilt</Group>
            <Capability Min="0" Max="31" Preset="RotationClockwiseFastToSlow">Spin</Capability>
            <Capability Min="32" Max="191" Preset="RotationIndexed">Indexed</Capability>
            <Capability Min="192" Max="255" Preset="ResetPanTilt">Reset</Capability>
        </Channel>"#;
    let mut mode = made(channels, &["Pan", "Tilt"]);
    mode.channels[1].direction = Some(fixture_library::Direction::Down);
    let table = lower(&mode, 0, 512).unwrap();
    assert_eq!(
        table.channels[1].travel,
        Travel {
            low: 32,
            high: 191,
            sense: Sense::Falling
        }
    );
    let compiled = rigged(&mode);
    for (tilt, expected) in [(0, 191), (u16::MAX, 32)] {
        let position = Value::Position(Position { pan: 0x6700, tilt }).light();
        let mut frame = [Levels::ZERO];
        common::shown(&[position], &compiled, &mut frame);
        assert_eq!(frame[0].0[..2], [0x67, expected]);
    }
}

#[test]
fn a_single_untyped_movement_range_sets_both_ends_of_the_position_writer() {
    use rig::channels::{Width, lower, to_native};

    let channels = r#"<Channel Name="Pan" Preset="PositionPan">
        <Capability Min="30" Max="170">Horizontal movement</Capability>
        </Channel><Channel Name="Tilt" Preset="PositionTilt"/>"#;
    let mode = made(channels, &["Pan", "Tilt"]);
    let travel = lower(&mode, 0, 512).unwrap().channels[0].travel;
    let compiled = rigged(&mode);
    let endpoints = [0, u16::MAX].map(|pan| {
        let position = Value::Position(Position { pan, tilt: 0x6700 }).light();
        let mut frame = [Levels::ZERO];
        common::shown(&[position], &compiled, &mut frame);
        let [pan_byte, tilt_byte, ..] = frame[0].0;
        (to_native(pan, travel, Width::Byte), pan_byte, tilt_byte)
    });
    assert_eq!(endpoints, [(30, 30, 0x67), (170, 170, 0x67)]);
}

/// Without a unique position interval, a raw axis stays available and XY cannot drive it.
#[test]
fn ambiguous_rotating_axes_do_not_accept_a_typed_position() {
    use rig::channels::{Shape, lower};

    let stop = r#"<Capability Min="0" Max="31" Preset="RotationStop">Stopped</Capability>"#;
    let fixed = r#"<Capability Min="0" Max="31">Fixed position</Capability>"#;
    let indexed = r#"<Capability Min="64" Max="95" Preset="RotationIndexed">Indexed</Capability>"#;
    let spin =
        r#"<Capability Min="96" Max="255" Preset="RotationClockwiseSlowToFast">Spin</Capability>"#;
    let overlaps = r#"<Capability Min="16" Max="31" Preset="ResetPanTilt">Reset</Capability>"#;
    for bands in [
        format!("{stop}{spin}"),
        format!("{fixed}{indexed}{spin}"),
        format!("{fixed}{overlaps}{spin}"),
    ] {
        let channels = format!(
            r#"<Channel Name="Pan" Preset="PositionPan"/>
            <Channel Name="Tilt" Default="7"><Group Byte="0">Tilt</Group>{bands}</Channel>"#
        );
        let mode = made(&channels, &["Pan", "Tilt"]);
        let table = lower(&mode, 0, 512).unwrap();
        assert!(table.compounds.iter().any(|c| c.shape == Shape::Byte(1)));
        assert!(
            !table
                .compounds
                .iter()
                .any(|c| matches!(c.shape, Shape::Xy { .. }))
        );
        let position = Value::Position(Position {
            pan: 0xAB00,
            tilt: u16::MAX,
        })
        .light();
        let mut frame = [Levels::ZERO];
        common::shown(&[position], &rigged(&mode), &mut frame);
        assert_eq!(frame[0].0[..2], [0xAB, 7], "{bands}");
    }
}

/// A label's qualifying words can prove positional travel. A stop, a singleton, a
/// different function or incomplete positional annotations never prove a sweep.
#[test]
fn axis_metadata_separates_position_evidence_from_other_functions() {
    use rig::channels::{
        Change::{Fade, Jump},
        Sense::{Falling, Rising},
        Shape, lower,
    };

    let cap = |lo: u8, hi: u8, preset: &str, label: &str| {
        format!(r#"<Capability Min="{lo}" Max="{hi}" Preset="{preset}">{label}</Capability>"#)
    };
    let stop = cap(200, 255, "RotationStop", "Stop");
    let mixed = |label: &str, preset: &str| cap(30, 170, preset, label) + &stop;
    let down = Some((30, 170, Falling));
    let up = Some((30, 170, Rising));
    let full = Some((0, 255, Rising));
    let left = cap(0, 126, "", "-90° to -0.7°");
    let center = cap(127, 128, "", "Center");
    let right = cap(129, 255, "", "+0.7° to +90°");
    let cases = [
        (cap(0, 255, "", "Horizontal movement"), Fade, full),
        (
            cap(30, 170, "RotationIndexed", "Indexed rotation"),
            Fade,
            up,
        ),
        (cap(30, 170, "FarToNear", "Position"), Fade, down),
        (stop.clone(), Jump, None),
        (cap(0, 255, "", "Pan speed"), Jump, None),
        (cap(0, 255, "", "Rotate"), Jump, None),
        (cap(0, 255, "", "Fixed position and shutter"), Jump, None),
        (cap(30, 30, "", "Fixed position"), Jump, None),
        (
            mixed("128 different fixed positions on X-axis", "FarToNear"),
            Jump,
            down,
        ),
        (mixed("Manual pan (128 horizontal points)", ""), Jump, up),
        (mixed("Indexing", ""), Jump, up),
        (mixed("Pan", "SlowToFast"), Jump, None),
        (mixed("Tilt positions", ""), Jump, None),
        (mixed("Manual points", ""), Jump, None),
        (mixed("Fixed position and shutter", ""), Jump, None),
        (mixed("Manual position", "ResetPanTilt"), Jump, None),
        (mixed("Indexed speed", "RotationIndexed"), Jump, None),
        (left.clone() + &center + &right, Fade, full),
        (
            left.clone() + &cap(127, 128, "", "123") + &right,
            Jump,
            None,
        ),
        (left.clone() + &cap(127, 128, "", "°") + &right, Jump, None),
        (
            left.clone() + &cap(127, 128, "", "12° in Mode 2") + &right,
            Jump,
            None,
        ),
        (
            left.clone() + &cap(127, 128, "ResetPanTilt", "Center") + &right,
            Jump,
            None,
        ),
        (
            left.clone() + &cap(128, 128, "", "Center") + &right,
            Jump,
            None,
        ),
        (left + &center, Jump, None),
    ];
    for (ranges, change, position) in cases {
        let channels = format!(
            r#"<Channel Name="Pan" Preset="PositionPan">{ranges}</Channel>
            <Channel Name="Tilt" Preset="PositionTilt"/>"#
        );
        let table = lower(&made(&channels, &["Pan", "Tilt"]), 0, 512).unwrap();
        let config = table.channels[0];
        assert_eq!(config.change, change, "{ranges}");
        let xy = table
            .compounds
            .iter()
            .any(|c| matches!(c.shape, Shape::Xy { .. }));
        assert_eq!(
            xy.then_some((config.travel.low, config.travel.high, config.travel.sense)),
            position,
            "{ranges}"
        );
    }
}

#[test]
fn a_hybrid_binds_its_companions_to_neutral_or_to_the_default() {
    let red = r#"<Channel Name="Red" Preset="IntensityRed"/>"#;
    let wheel = |name: &str, open: &str, colour: &str| {
        format!(
            r#"<Channel Name="{name}"><Group Byte="0">Colour</Group>
  <Capability Min="0" Max="9">{open}</Capability>
  <Capability Min="10" Max="19" Preset="ColorMacro" Res1="{colour}">Slot</Capability></Channel>"#
        )
    };
    let open_red = wheel("Wheel", "Open", "#ff0000");
    let spin_red = wheel("Wheel", "Spin", "#ff0000");
    let default_red = spin_red.replace(
        r#"<Channel Name="Wheel""#,
        r#"<Channel Name="Wheel" Default="30""#,
    );
    let open_and_more = wheel("Wheel", "Open. RGBW color mixing enabled", "#ff0000");
    let open_blue = wheel("Second", "Open", "#0000ff");
    let spin_blue = wheel("Second", "Spin", "#0000ff");
    let spin_white = wheel("Wheel", "Spin", "#ffffff");
    let cyan = r#"<Channel Name="Cyan" Preset="IntensityCyan"/>"#;
    let blue = Rgb {
        red: 0,
        green: 0,
        blue: FULL,
    };
    // (channels, mode, colour, bytes 1 and 2, or the refusal)
    type Case<'a> = (String, &'a [&'a str], Rgb, Result<[u8; 2], Unfit>);
    let cases: [Case; 11] = [
        // a saturated colour never takes the open slot, also when white is nearer
        (
            open_red.clone(),
            &["Wheel"],
            Rgb { red: 0, ..WHITE },
            Ok([14, 0]),
        ),
        // mixes and has a wheel: the wheel holds its neutral slot, the colour is mixed
        (
            format!("{red}{open_red}"),
            &["Red", "Wheel"],
            RED,
            Ok([255, 4]),
        ),
        (
            format!("{red}{open_red}"),
            &["Red", "Wheel"],
            blue,
            Ok([0, 4]),
        ),
        // no neutral slot and no default: the wheel stays at 0
        (
            format!("{red}{spin_red}"),
            &["Red", "Wheel"],
            RED,
            Ok([255, 0]),
        ),
        // no neutral slot: the wheel stays at its default
        (
            format!("{red}{default_red}"),
            &["Red", "Wheel"],
            RED,
            Ok([255, 30]),
        ),
        // the name of the range has "open" and more
        (
            format!("{red}{open_and_more}"),
            &["Red", "Wheel"],
            RED,
            Ok([255, 4]),
        ),
        // a static white overrides an added mix: the wheel does not go to it
        (
            format!("{red}{spin_white}"),
            &["Red", "Wheel"],
            RED,
            Ok([255, 0]),
        ),
        // a CMY mix goes through a white (open) slot
        (
            format!("{cyan}{spin_white}"),
            &["Cyan", "Wheel"],
            RED,
            Ok([0, 14]),
        ),
        // two wheels: the one without the colour shows its neutral slot
        (
            format!("{open_red}{open_blue}"),
            &["Wheel", "Second"],
            RED,
            Ok([14, 4]),
        ),
        (
            format!("{open_red}{open_blue}"),
            &["Wheel", "Second"],
            blue,
            Ok([4, 14]),
        ),
        (
            format!("{open_red}{spin_blue}"),
            &["Wheel", "Second"],
            RED,
            Ok([14, 0]),
        ),
    ];
    for (channels, names, colour, expected) in cases {
        let mode = made(&channels, names);
        let found = compile(&mode, at(1), light(0), Universes::ONE, lights()).map(|rigged| {
            let light = Light {
                intensity: Some(FULL),
                colour: Some(colour),
                ..Light::DARK
            };
            let mut out = [Levels::ZERO];
            common::shown(&[light], &rigged, &mut out);
            [out[0].0[0], out[0].0[1]]
        });
        assert_eq!(found, expected, "{names:?} {colour:?}");
    }
}

/// A hybrid's colour macro at 0 lets the mix through when its label says the macro is off,
/// whatever its preset, or names the channels the light mixes with. Red held: the red
/// channel and the macro's byte.
#[test]
fn a_hybrid_macro_at_0_is_neutral_by_its_label() {
    let black = r##"Preset="ColorMacro" Res1="#000000""##;
    let white = r##"Preset="ColorMacro" Res1="#ffffff""##;
    let amber = r##"Preset="ColorMacro" Res1="#ffcf8f""##;
    // no such label and no default: the macro stays at 0
    let at_0 = [255, 0];
    // (the range at 0: label and preset, then red and the macro's byte)
    type Case<'a> = (&'a str, &'a str, [u8; 2]);
    let cases: [Case; 24] = [
        ("Macro Color OFF", "", [255, 4]),
        ("Colour off", "", [255, 4]),
        ("Off (no function)", "", [255, 4]),
        ("None", "", [255, 4]),
        ("Nothing", "", [255, 4]),
        ("Inactive", "", [255, 4]),
        ("No function (overrides Ch. 2\u{2013}4)", "", [255, 4]),
        ("Off", black, [255, 4]),
        ("Not functional", white, [255, 4]),
        ("No function (0=default)", white, [255, 4]),
        // names the channel the light mixes with
        ("Use channel 1-1 to control colour", "", [255, 4]),
        // names the macro itself, or a channel the mode does not have
        ("Channel 2-2", "", at_0),
        ("Channels 1-3", "", at_0),
        // channels backwards, or a colour of its own beside them
        ("Channel 2-1", "", at_0),
        ("Use channel 1-1", black, at_0),
        // dark, or more than the macro off
        ("Black", black, at_0),
        ("Blackout", "", at_0),
        ("LEDs off (blackout)", black, at_0),
        ("All LEDs off", black, at_0),
        ("LED off", "", at_0),
        ("OFF/Color", "", at_0),
        ("Color 1 (off)", "", at_0),
        ("Bastard amber", amber, at_0),
        ("White", white, at_0),
    ];
    for (label, preset, expected) in cases {
        let channels = format!(
            r##"<Channel Name="Red" Preset="IntensityRed"/><Channel Name="Macro"><Group Byte="0">Colour</Group>
  <Capability Min="0" Max="9" {preset}>{label}</Capability>
  <Capability Min="10" Max="19" Preset="ColorMacro" Res1="#ff0000">Red</Capability></Channel>"##
        );
        let mode = made(&channels, &["Red", "Macro"]);
        let rigged = compile(&mode, at(1), light(0), Universes::ONE, lights()).unwrap();
        let red = Light {
            intensity: Some(FULL),
            colour: Some(RED),
            ..Light::DARK
        };
        let mut out = [Levels::ZERO];
        common::shown(&[red], &rigged, &mut out);
        assert_eq!(out[0].0[..2], expected, "{label}");
    }
}

/// The range at 0 must be the one that turns the macro off: off at 10 is not, so the macro stays
/// at 0, because the file gives no default.
#[test]
fn a_hybrid_macro_off_past_0_is_no_bypass() {
    let channels = r##"<Channel Name="Red" Preset="IntensityRed"/><Channel Name="Macro"><Group Byte="0">Colour</Group>
  <Capability Min="0" Max="9" Preset="ColorMacro" Res1="#ff0000">Red</Capability>
  <Capability Min="10" Max="19">Macro off</Capability></Channel>"##;
    let mode = made(channels, &["Red", "Macro"]);
    let rigged = compile(&mode, at(1), light(0), Universes::ONE, lights()).unwrap();
    let red = Light {
        intensity: Some(FULL),
        colour: Some(RED),
        ..Light::DARK
    };
    let mut out = [Levels::ZERO];
    common::shown(&[red], &rigged, &mut out);
    assert_eq!(out[0].0[..2], [255, 0]);
}

/// Every hybrid of the test definitions, red held: the byte each colour wheel holds and
/// the range it is in. Never a range that moves the wheel or picks a colour of its own.
#[test]
fn each_hybrid_holds_its_wheel_where_the_mix_goes_through() {
    let mixing = [
        Function::Red,
        Function::Green,
        Function::Blue,
        Function::White,
        Function::Cyan,
        Function::Magenta,
        Function::Yellow,
    ];
    let is_wheel = |c: &&fixture_library::Channel| {
        c.byte == Byte::Coarse
            && c.role() == Function::ColorWheel
            && c.ranges
                .iter()
                .any(|r| matches!(r.does, Some(Does::Color(_))))
    };
    let red = Light {
        intensity: Some(FULL),
        colour: Some(RED),
        ..Light::DARK
    };
    // (file, mode, channel from 1, its byte and the label of its range)
    type Row<'a> = (&'a str, &'a str, usize, Result<(u8, &'a str), Unfit>);
    let x4 = "GLP-Impression-X4.qxf";
    let mac = "Martin-MAC-2000-Wash.qxf";
    let adj = "American-DJ-Ultra-Bar-6.qxf";
    let alpha = "Clay-Paky-Alpha-Spot-575-HPE.qxf";
    let qa5 = "American-DJ-QA5-IP.qxf";
    let hex5 = "American-DJ-WiFly-EXR-HEX5-IP.qxf";
    let vpar = "American-DJ-VPar.qxf";
    let domino = "Ayrton-Domino-LT.qxf";
    let mistral = "Ayrton-Mistral.qxf";
    let briteq = "Briteq-BT-Theatre-261FC.qxf";
    let hydra = "Cameo-HydraBeam-4000.qxf";
    let gigbar = "Chauvet-GigBAR-Move.qxf";
    let ovation = "Chauvet-Ovation-CYC-1-FC.qxf";
    let ek = "EK-R3-Wash.qxf";
    let mac301 = "Martin-MAC-301-Wash.qxf";
    let robin = "Robe-Robin-800-LEDWash.qxf";
    let spikie = "Robe-Robin-Spikie.qxf";
    let spectral = "Showtec-Spectral-850-RGBA-Tour.qxf";
    let mh100 = "Stairville-MH-100-Beam-36x3-LED.qxf";
    let mix = "Colors adjustable via RGBW";
    let no_filter = "No function - no filter, color channels used";
    let default = "No function (0=default)";
    let expected: &[Row] = &[
        // No range lets the mix through and the file has no default: the wheel stays at 0. A slot
        // at 0 ("Color 1 (off)"), and a colour temperature at 0
        (qa5, "10 Channel", 8, Ok((0, "Color 1 (off)"))),
        (qa5, "11 Channel", 8, Ok((0, "Color 1 (off)"))),
        (qa5, "11 Channel", 10, Ok((0, "3200 K"))),
        // bastard amber at 0
        (adj, "6 Channels mode", 4, Ok((0, "Bastard amber"))),
        (adj, "8 Channels mode", 4, Ok((0, "Bastard amber"))),
        // "Off" with a black preset: the macro is off
        (vpar, "7 Channel", 7, Ok((7, "Off"))),
        (vpar, "6 Channel", 6, Ok((7, "Off"))),
        // "Off/Color change/fade 1/Slow to fast": more than off
        (
            hex5,
            "11 Channel",
            10,
            Ok((0, "Off/Color change/fade 1/Slow to fast")),
        ),
        (
            hex5,
            "12 Channel",
            10,
            Ok((0, "Off/Color change/fade 1/Slow to fast")),
        ),
        // The name of the range has "open" and more.
        (domino, "Standard", 12, Ok((1, "Open / White"))),
        (domino, "Standard", 19, Ok((1, "No function"))),
        (domino, "Basic", 10, Ok((1, "Open / White"))),
        (domino, "Basic", 17, Ok((1, "No function"))),
        (domino, "Extended", 15, Ok((1, "Open / White"))),
        (domino, "Extended", 29, Ok((1, "No function"))),
        (mistral, "Standard", 15, Ok((1, "Open"))),
        (mistral, "Basic", 13, Ok((1, "Open"))),
        (mistral, "Extended", 18, Ok((1, "Open"))),
        ("Ayrton-Rivale-Profile.qxf", "Extended", 17, Ok((1, "Open"))),
        ("Ayrton-Rivale-Profile.qxf", "Standard", 14, Ok((1, "Open"))),
        (briteq, "12 Channel CMY", 7, Ok((2, no_filter))),
        (briteq, "14 Channel Full 8bit", 6, Ok((2, no_filter))),
        (briteq, "21 Channel Full 16bit", 7, Ok((2, no_filter))),
        // heads without a mix of their own: a wheel, unheld at its default
        (hydra, "32 Channel", 8, Ok((0, "Channel 29-32"))),
        (hydra, "32 Channel", 14, Ok((0, "Channel 29-32"))),
        (hydra, "32 Channel", 20, Ok((0, "Channel 29-32"))),
        (hydra, "32 Channel", 26, Ok((0, "Channel 29-32"))),
        // heads that mix: the range at 0 names their own red, green, blue and white
        (hydra, "56 Channel", 8, Ok((15, "Channel 11-14"))),
        (hydra, "56 Channel", 22, Ok((15, "Channel 25-28"))),
        (hydra, "56 Channel", 36, Ok((15, "Channel 39-42"))),
        (hydra, "56 Channel", 50, Ok((15, "Channel 53-56"))),
        (
            "Cameo-Q-Spot-15-RGBW.qxf",
            "9 Channel",
            8,
            Ok((2, "Colour off")),
        ),
        // the derbies beside the par mix (#395 part 3, W8), and the laser: no colour turns it on
        (gigbar, "35-channel", 11, Ok((0, "Blackout"))),
        (gigbar, "35-channel", 14, Ok((0, "Blackout"))),
        (gigbar, "35-channel", 17, Ok((0, "Blackout"))),
        (ovation, "10 Channel", 9, Ok((2, "None"))),
        (ovation, "10 Channel", 10, Ok((2, "None"))),
        (ovation, "12 Channel", 8, Ok((2, "None"))),
        (ovation, "12 Channel", 9, Ok((2, "None"))),
        (ovation, "16 Channel", 14, Ok((2, "None"))),
        (ovation, "16 Channel", 15, Ok((2, "None"))),
        // CMY: the wheel's white
        (alpha, "Option 16b", 5, Ok((17, "white"))),
        (alpha, "Option Stnd", 5, Ok((17, "white"))),
        (alpha, "Option Extn", 5, Ok((17, "white"))),
        (
            "Clay-Paky-Arolla-Profile-HP.qxf",
            "Standard",
            6,
            Ok((4, "White")),
        ),
        // "LED off": dark
        (
            "Contest-SFX-HO150QC.qxf",
            "8 Channel",
            7,
            Ok((0, "LED off")),
        ),
        (ek, "16 Channel", 6, Ok((4, "Macro Color OFF"))),
        (ek, "20 Channel", 10, Ok((4, "Macro Color OFF"))),
        (
            "Eliminator-Lighting-Stealth-Beam.qxf",
            "17 Channel",
            9,
            Ok((3, "Nothing")),
        ),
        (
            "Equinox-Party-Par-LED-PAR-56.qxf",
            "6 Channel",
            4,
            Ok((0, "Blackout")),
        ),
        (x4, "Normal", 5, Ok((3, mix))),
        (x4, "Compress", 5, Ok((3, mix))),
        (
            "MARQ-Colormax-Par64.qxf",
            "8-Channel",
            6,
            Ok((7, "No function (overrides Ch. 2\u{2013}4)")),
        ),
        // CMY: wheel 1 open white at 0, not "Random color CMY, fast" at 244 to 247
        (mac, "8-bit with Color Wheel 2", 7, Ok((0, "White"))),
        (mac, "8-bit with Color Wheel 2", 8, Ok((249, "No function"))),
        (mac, "8-bit with Dimmer Wheel", 7, Ok((0, "White"))),
        (mac, "16-bit with Color Wheel 2", 7, Ok((0, "White"))),
        (
            mac,
            "16-bit with Color Wheel 2",
            8,
            Ok((249, "No function")),
        ),
        (mac, "16-bit with Dimmer Wheel", 7, Ok((0, "White"))),
        (mac301, "Standard 8bit", 13, Ok((0, "Inactive"))),
        (mac301, "Standard 16bit", 16, Ok((0, "Inactive"))),
        (robin, "38 Channel", 32, Ok((0, "No function"))),
        (robin, "22 Channel", 16, Ok((0, "No function"))),
        (robin, "16 Channel", 12, Ok((0, "No function"))),
        // "38 Channel #2" is refused: its zone heads start one channel early (#395).
        (robin, "37 Channel", 32, Ok((0, "No function"))),
        // "No function" with a white preset: the macro is off
        (spikie, "Standard 16-bit (RGB)", 9, Ok((0, default))),
        (spikie, "Reduced 8-bit (RGB)", 9, Ok((0, default))),
        (spikie, "Standard 16-bit (CMY)", 9, Ok((0, default))),
        (spikie, "Reduced 8-bit (CMY)", 9, Ok((0, default))),
        (spectral, "8 channel", 6, Ok((6, "Not functional"))),
        (spectral, "15 channel", 11, Ok((6, "Not functional"))),
        // "All LEDs off": dark
        (
            "Stairville-AF-180-LED-Fogger-Co2-FX.qxf",
            "7 Channel",
            3,
            Ok((0, "All LEDs off")),
        ),
        (
            "Stairville-CLB4-RGB-Compact-LED-Bar-4.qxf",
            "7 Channel",
            4,
            Ok((4, "All LEDs Set via Channels 1-3")),
        ),
        (mh100, "14-Ch Mode", 11, Ok((0, "All LEDs off"))),
        (mh100, "14-Ch Mode", 12, Ok((0, "All LEDs off"))),
        // 0 to 7 is "OFF/Color": more than off
        (
            "XStatic-X-240Bar-RGB.qxf",
            "7 Channel",
            5,
            Ok((0, "OFF/Color")),
        ),
    ];
    let mut found = Vec::new();
    for (file, fixture) in all() {
        for mode in &fixture.modes {
            let channels = &mode.channels;
            if !channels.iter().any(|c| mixing.contains(&c.role()))
                || !channels.iter().any(|c| is_wheel(&c))
            {
                continue;
            }
            let held = compile(mode, at(1), light(0), Universes::ONE, lights()).map(|rigged| {
                let mut out = [Levels::ZERO];
                common::shown(&[red], &rigged, &mut out);
                out[0]
            });
            for (index, channel) in channels.iter().enumerate().filter(|(_, c)| is_wheel(c)) {
                let held = held.map(|out| {
                    let byte = out.0[index];
                    let range = channel
                        .ranges
                        .iter()
                        .find(|r| (r.min..=r.max).contains(&byte));
                    (byte, range.map_or(String::new(), |r| r.label.clone()))
                });
                found.push((file.clone(), mode.name.clone(), index + 1, held));
            }
        }
    }
    let expected: Vec<_> = expected
        .iter()
        .map(|(f, m, c, held)| {
            let held = (*held).map(|(b, l)| (b, l.to_string()));
            (f.to_string(), m.to_string(), *c, held)
        })
        .collect();
    assert_eq!(found, expected);
}

/// The two named beams of this headless mover have independent DMX controls.
#[test]
fn a_spot_wheel_and_a_wash_mix_have_their_own_targets() {
    use engine_core::Field;
    use rig::channels::{Shape, lower};

    let fixture = fixture_library::parse("hero.qxf", HERO).unwrap();
    let mode = fixture
        .modes
        .iter()
        .find(|m| m.name == "23 Channel")
        .unwrap();
    let rig = rigged(mode);
    assert_eq!(rig.lights, 3, "shared motion, Spot, Wash");
    let lowered = lower(mode, 0, 512).unwrap();
    assert!(
        lowered
            .compounds
            .iter()
            .any(|c| c.head == Some(0) && matches!(c.shape, Shape::Slot { at: 7, .. }))
    );
    assert!(lowered.compounds.iter().any(|c| c.head == Some(1)
        && c.shape == Shape::Rgbw([15, 16, 17, 18].map(Field::Byte))));

    let spot = Light {
        intensity: Some(203 * 257),
        colour: Some(RED),
        ..Light::DARK
    };
    let wash = Light {
        intensity: Some(57 * 257),
        colour: Some(Rgb {
            red: 93 * 257,
            green: 17 * 257,
            blue: 61 * 257,
        }),
        ..Light::DARK
    };
    // The fixture-wide motion target holds a value too: its unrelated CTO stays at rest.
    let shared = Light {
        intensity: Some(FULL),
        ..Light::DARK
    };
    let white = Light {
        colour: Some(WHITE),
        ..spot
    };
    // Selecting White chooses the midpoint of 0..4. Releasing restores the file default.
    for (spot, spot_dimmer, wheel) in [(spot, 203, 18), (white, 203, 2), (Light::DARK, 0, 0)] {
        let mut out = [Levels::ZERO];
        common::shown(&[shared, spot, wash], &rig, &mut out);
        let bytes = &out[0].0;
        assert_eq!((bytes[5], bytes[7], bytes[13]), (spot_dimmer, wheel, 57));
        assert_eq!(&bytes[15..=22], &[76, 0, 44, 17, 0, 5, 0, 0]);
    }
}

/// Without beam sections the Spot and Wash share a light. The CTO's declaration keeps
/// it apart from both dimmers.
#[test]
fn a_headless_mode_without_beams_dims_its_spot_and_wash_only() {
    let fixture = fixture_library::parse("hero.qxf", HERO).unwrap();
    let mut mode = fixture
        .modes
        .into_iter()
        .find(|m| m.name == "12 Channel")
        .unwrap();
    mode.beams.clear();
    let rig = rigged(&mode);
    assert_eq!(rig.lights, 1);
    let held = Light {
        intensity: Some(117 * 257),
        ..Light::DARK
    };
    let mut out = [Levels::ZERO];
    common::shown(&[held], &rig, &mut out);
    let bytes = &out[0].0;
    assert_eq!(
        [bytes[2], bytes[5], bytes[7]],
        [117, 117, 0],
        "Spot, Wash, CTO"
    );
}

/// With every channel owned by a named beam, the first target is the first beam.
#[test]
fn two_beams_without_shared_channels_start_at_the_first_light() {
    let mode = made(
        r#"<Channel Name="East: Level" Preset="IntensityDimmer"/>
           <Channel Name="East: Gate"><Group Byte="0">Shutter</Group></Channel>
           <Channel Name="West: Level" Preset="IntensityDimmer"/>
           <Channel Name="West: Gate"><Group Byte="0">Shutter</Group></Channel>"#,
        &["East: Level", "East: Gate", "West: Level", "West: Gate"],
    );
    let rig = rigged(&mode);
    for (east, west) in [(203u8, 0u8), (0, 57), (203, 57)] {
        let held = [east, west].map(|level| Light {
            intensity: Some(u16::from(level) * 257),
            ..Light::DARK
        });
        let mut out = [Levels::ZERO];
        common::shown(&held, &rig, &mut out);
        assert_eq!(
            (rig.lights, &out[0].0[..4]),
            (2, [east, 0, west, 0].as_slice())
        );
    }
}
