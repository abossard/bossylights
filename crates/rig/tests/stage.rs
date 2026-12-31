//! What the operator sees of each fixture: its body, and the light in the bytes that go out.

mod common;

use common::{alone, mode};
use engine_core::Levels;
use fixture_library::Mode;
use rig::stage::{
    Estimate::{self, Beam, Flash, Size, Travel},
    Form::{self, Bar, Hazer, Lamp, Mover, Panel, Plain},
};

/// The aim of each head: pan, tilt and width in degrees, flash in millihertz, and the iris and the
/// soft edge of its frost in percent.
struct Aimed {
    pan: f64,
    tilt: f64,
    width: f64,
    facets: u8,
    flash: u32,
    iris: f64,
    soft: f64,
}

const fn aimed((pan, tilt): (f64, f64), width: f64, facets: u8, flash: u32) -> Option<Aimed> {
    Some(Aimed {
        pan,
        tilt,
        width,
        facets,
        flash,
        // open, and with no frost
        iris: 100.,
        soft: 0.,
    })
}

const AS_IT_IS: fn(&mut Mode) = |_| {};

#[test]
fn each_fixture_has_a_body_and_the_light_of_its_bytes() {
    const EASY: &str = "../../../../fixtures/qlcplus/Varytec/Varytec-Easy-Move-LED-XS-Wash.qxf";
    const BALL: &str = "Stairville-Beam-Ball-100-Quad-LED.qxf";
    const BAR: &str = "XStatic-X-240Bar-RGB.qxf";
    const MISTRAL: &str = "Ayrton-Mistral.qxf";
    const PAR: &str = "Showtec-Spectral-850-RGBA-Tour.qxf";
    const RGBW: &str = "Generic-Generic-RGBW.qxf";
    const SPOT: &str = "Shehds-LED-Spot-100W.qxf";
    const ROGUE: &str = "../../../../fixtures/qlcplus/Chauvet/Chauvet-Rogue-R2-Spot.qxf";
    let ball_red = |byte| {
        let mut rgb = vec![0; 30];
        rgb[0] = byte;
        rgb
    };
    // The file, its mode, a change of the mode, the bytes by channel counted from 0 (all others are 0).
    // Then the form, the columns, the estimates, the colour of each head with its level, the percent, the haze, and the aim of each head.
    type Case = (
        (&'static str, &'static str, fn(&mut Mode)),
        &'static [(usize, u8)],
        (Form, Option<u16>, &'static [Estimate]),
        (Vec<u8>, Option<u8>, Option<u8>),
        Option<Aimed>,
    );
    let cases: Vec<Case> = vec![
        // Colours add. A lamp with no value for its beam has the beam of the estimate.
        (
            (RGBW, "RGBW", AS_IT_IS),
            &[(0, 100), (3, 50)],
            (Lamp, None, &[Size, Beam]),
            (vec![150, 50, 50], Some(59), None),
            aimed((0., 0.), 25., 0, 0),
        ),
        // A laser gives no light.
        (
            (RGBW, "RGBW", |mode| {
                mode.channels[3].name = "White laser".into()
            }),
            &[(0, 100), (3, 50)],
            (Lamp, None, &[Size, Beam]),
            (vec![100, 0, 0], Some(39), None),
            aimed((0., 0.), 25., 0, 0),
        ),
        // Doctor gives no light to a fixture that is only a laser.
        (
            (RGBW, "RGBW", |mode| {
                for channel in &mut mode.channels {
                    channel.name = format!("{} laser", channel.name);
                }
            }),
            &[(0, 100), (3, 50)],
            (Plain, None, &[Size, Beam]),
            (vec![], None, None),
            None,
        ),
        (
            ("JB-Systems-Lounge-Laser-DMX.qxf", "1-Channel", AS_IT_IS),
            &[(0, 200)],
            (Plain, None, &[Size, Beam]),
            (vec![], None, None),
            None,
        ),
        // Amber 6 is green 4.5: half goes to the even byte. The strobe has no hertz in the file.
        (
            (PAR, "8 channel", AS_IT_IS),
            &[(0, 255), (4, 6)],
            (Lamp, None, &[Size, Beam, Flash]),
            (vec![6, 4, 0], Some(100), None),
            aimed((0., 0.), 25., 0, 0),
        ),
        (
            (PAR, "8 channel", AS_IT_IS),
            &[(0, 255), (1, 255), (6, 16)],
            (Lamp, None, &[Size, Beam, Flash]),
            (vec![255, 0, 0], Some(100), None),
            aimed((0., 0.), 25., 0, 1_000),
        ),
        (
            (PAR, "8 channel", AS_IT_IS),
            &[(0, 255), (1, 255), (6, 255)],
            (Lamp, None, &[Size, Beam, Flash]),
            (vec![255, 0, 0], Some(100), None),
            aimed((0., 0.), 25., 0, 20_000),
        ),
        // A colour wheel, the shutter open, and pan and tilt with their fine channels.
        (
            (SPOT, "14 Channel", AS_IT_IS),
            &[(0, 128), (1, 255), (2, 255), (11, 255), (5, 7)],
            (Mover, None, &[Size, Beam]),
            (vec![128, 0, 0], Some(50), None),
            aimed((270., -100.), 12., 0, 0),
        ),
        // 2 colour wheels: the first one is open, and the light goes through the second one.
        (
            (ROGUE, "21 Channel", AS_IT_IS),
            &[(5, 255), (6, 255), (7, 4), (8, 3), (9, 59)],
            (Mover, None, &[Size, Beam, Flash]),
            (vec![73, 194, 232], Some(100), None),
            aimed((-270., -125.), 12., 3, 0),
        ),
        // The strobe has its hertz in the file, and the prism its facets.
        (
            (SPOT, "14 Channel", AS_IT_IS),
            &[(0, 255), (1, 251), (9, 12)],
            (Mover, None, &[Size, Beam]),
            (vec![255; 3], Some(100), None),
            aimed((-270., -100.), 12., 6, 25_000),
        ),
        // A closed shutter is dark.
        (
            (SPOT, "14 Channel", AS_IT_IS),
            &[(0, 255), (1, 3)],
            (Mover, None, &[Size, Beam]),
            (vec![0; 3], Some(0), None),
            aimed((-270., -100.), 12., 0, 0),
        ),
        // Colours take, and the zoom goes from narrow to wide.
        (
            (MISTRAL, "Standard", AS_IT_IS),
            &[(5, 15), (6, 255), (15, 255)],
            (Mover, None, &[Size, Beam, Flash]),
            (vec![0, 255, 255], Some(100), None),
            aimed((-270., -135.), 8., 0, 0),
        ),
        (
            (MISTRAL, "Standard", AS_IT_IS),
            &[(5, 117), (6, 255), (10, 255), (24, 128)],
            (Mover, None, &[Size, Beam, Flash]),
            (vec![255; 3], Some(100), None),
            aimed((-270., -135.), 50., 5, 25_000),
        ),
        (
            (MISTRAL, "Standard", AS_IT_IS),
            &[(5, 117), (6, 255), (23, 191), (26, 51)],
            (Mover, None, &[Size, Beam, Flash]),
            (vec![255; 3], Some(100), None),
            aimed((-270., -135.), 8., 0, 25_000).map(|aim| Aimed {
                iris: 0.,
                soft: 20.,
                ..aim
            }),
        ),
        (
            ("Ayrton-Rivale-Profile.qxf", "Standard", AS_IT_IS),
            &[(6, 11), (7, 255), (25, 0), (30, 51), (31, 204)],
            (Mover, None, &[Size, Beam, Flash]),
            (vec![254; 3], Some(100), None),
            // The larger one of the 2 frosts.
            aimed((-315., -270.), 8., 0, 0).map(|aim| Aimed { soft: 80., ..aim }),
        ),
        // The dimmer and the pan of the fixture act on each of its heads. A panel that moves is a mover, and it keeps its columns.
        (
            (BALL, "49-Channel", AS_IT_IS),
            &[(0, 255), (1, 255), (5, 128), (6, 10), (7, 255)],
            (Mover, Some(5), &[Size, Beam, Flash]),
            (ball_red(128), Some(50), None),
            aimed((270., -180.), 12., 0, 1_000),
        ),
        // A file with no travel: 540 and 270 degrees.
        (
            (BALL, "49-Channel", |mode| mode.degrees = None),
            &[(5, 255), (7, 255)],
            (Mover, Some(5), &[Size, Beam, Travel, Flash]),
            (ball_red(255), Some(100), None),
            aimed((-270., -135.), 12., 0, 0),
        ),
        // A dimmer that gives full light at 0 and none at 255.
        (
            ("handwritten/falling-dimmer.qxf", "Default", AS_IT_IS),
            &[(0, 51)],
            (Lamp, None, &[Size, Beam]),
            (vec![204; 3], Some(80), None),
            aimed((0., 0.), 25., 0, 0),
        ),
        // A dimmer from 8 (100%) to 134 (0%) that also closes, flashes and opens outside its band. Its file marks no strobe, so the flash stands still.
        (
            (EASY, "12 channels", AS_IT_IS),
            &[(5, 8), (6, 255)],
            (Mover, None, &[Size, Beam]),
            (vec![255, 0, 0], Some(100), None),
            aimed((-270., -135.), 12., 0, 0),
        ),
        (
            (EASY, "12 channels", AS_IT_IS),
            &[(5, 134), (6, 255)],
            (Mover, None, &[Size, Beam]),
            (vec![0; 3], Some(0), None),
            aimed((-270., -135.), 12., 0, 0),
        ),
        (
            (EASY, "12 channels", AS_IT_IS),
            &[(5, 3), (6, 255)],
            (Mover, None, &[Size, Beam]),
            (vec![0; 3], Some(0), None),
            aimed((-270., -135.), 12., 0, 0),
        ),
        (
            (EASY, "12 channels", AS_IT_IS),
            &[(5, 239), (6, 255)],
            (Mover, None, &[Size, Beam]),
            (vec![255, 0, 0], Some(100), None),
            aimed((-270., -135.), 12., 0, 0),
        ),
        (
            (EASY, "12 channels", AS_IT_IS),
            &[(5, 240), (6, 255)],
            (Mover, None, &[Size, Beam]),
            (vec![255, 0, 0], Some(100), None),
            aimed((-270., -135.), 12., 0, 0),
        ),
        // A strobe with no ranges stands still at 0.
        (
            (BAR, "14 Channel", AS_IT_IS),
            &[],
            (Bar, None, &[Size, Beam, Flash]),
            (vec![0; 12], Some(0), None),
            aimed((0., 0.), 25., 0, 0),
        ),
        (
            (BAR, "26 Channel", AS_IT_IS),
            &[(25, 255)],
            (Panel, Some(8), &[Size, Beam, Flash]),
            (vec![0; 24], Some(0), None),
            aimed((0., 0.), 25., 0, 20_000),
        ),
        // A fog machine with lamps gives light too.
        (
            ("American-DJ-Fog-Fury-Jett.qxf", "5 Channel", AS_IT_IS),
            &[(0, 200), (1, 255)],
            (Lamp, None, &[Size, Beam]),
            (vec![255, 0, 0], Some(100), Some(200)),
            aimed((0., 0.), 25., 0, 0),
        ),
        (
            ("Stairville-Hz-200-DMX.qxf", "Default", AS_IT_IS),
            &[(0, 200), (1, 10)],
            (Hazer, None, &[Size, Beam]),
            (vec![], None, Some(200)),
            None,
        ),
    ];
    for ((file, name, change), bytes, (form, columns, estimates), (rgb, percent, haze), aim) in
        cases
    {
        let mut mode = mode(file, name);
        change(&mut mode);
        let mut frame = [Levels::ZERO];
        for &(channel, byte) in bytes {
            frame[0].0[channel] = byte;
        }
        let patch = alone(mode);
        let case = format!("{file}, {name}, {bytes:?}");
        let bodies = patch.bodies();
        let [body] = bodies.as_slice() else {
            panic!("{case}: {bodies:?}");
        };
        assert_eq!(
            (
                body.fixture,
                body.form,
                usize::from(body.heads),
                body.columns,
                &body.estimates[..]
            ),
            (1, form, rgb.len() / 3, columns, estimates),
            "{case}"
        );
        let lights = patch.lights(|universe| frame.get(universe));
        let [light] = lights.as_slice() else {
            panic!("{case}: {lights:?}");
        };
        assert_eq!(
            (light.fixture, &light.rgb, light.percent, light.haze),
            (1, &rgb, percent, haze),
            "{case}"
        );
        assert_eq!(
            patch.lit_fixtures().count(),
            usize::from(percent.is_some()),
            "{case}: Doctor lights what gives light"
        );
        assert_eq!(
            light.heads.len(),
            match form {
                // One aim for all pixels: a panel has no beam, but it flashes.
                Panel => 1,
                Hazer | Mover | Bar | Lamp | Plain => rgb.len() / 3,
            },
            "{case}"
        );
        for (head, aim) in light
            .heads
            .iter()
            .flat_map(|head| aim.as_ref().map(|aim| (head, aim)))
        {
            let near = |is: f64, should: f64| (is - should).abs() < 0.01;
            assert!(
                near(f64::from(head.pan), aim.pan)
                    && near(f64::from(head.tilt), aim.tilt)
                    && near(f64::from(head.width), aim.width),
                "{case}: {head:?}"
            );
            assert_eq!((head.facets, head.flash), (aim.facets, aim.flash), "{case}");
            assert!(
                near(f64::from(head.iris), aim.iris) && near(f64::from(head.soft), aim.soft),
                "{case}: {head:?}"
            );
        }
    }
}

/// The channels of the Shehds spot: the rotating gobo wheel, and the rotation of its gobo.
#[test]
fn a_gobo_shows_its_slot_and_the_way_it_turns() {
    let mode = mode("Shehds-LED-Spot-100W.qxf", "14 Channel");
    let slots = rig::gobos(&mode.channels, &mode.channels[7]);
    let patch = alone(mode);
    let body = &patch.bodies()[0];
    let picture = |slot| (body.gobos.iter()).find(|each| Some(each.gobo) == slot);
    assert!(
        picture(slots[3]).is_some_and(|each| each.picture.ends_with(".svg")),
        "{body:?}"
    );
    // The byte of the wheel, the byte of the rotation, the slot, and the way: 0 stands still.
    for (wheel, turn, slot, way) in [
        (0, 0, None, 0),
        (35, 0, slots[3], 0),
        (35, 120, slots[3], 1),
        (35, 250, slots[3], -1),
    ] {
        let mut frame = [Levels::ZERO];
        frame[0].0[7] = wheel;
        frame[0].0[8] = turn;
        let lights = patch.lights(|universe| frame.get(universe));
        let seen: Vec<_> = lights
            .iter()
            .flat_map(|light| &light.heads)
            .map(|head| (head.gobo, head.spin.signum()))
            .collect();
        assert_eq!(
            seen,
            [(slot, way)],
            "the wheel at {wheel}, the rotation at {turn}"
        );
    }
}

/// These files name a prism only in the text of the range. The head of the Varytec spot has it, and that
/// of the wash does not. The Rogue has a second channel that turns the prism: its "Prism Index" does
/// not put the prism in.
#[test]
fn a_prism_with_only_a_name_is_in_the_beam() {
    let hero = "../../../../fixtures/qlcplus/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf";
    let rogue = "../../../../fixtures/qlcplus/Chauvet/Chauvet-Rogue-R2-Spot.qxf";
    // The values of the channels from 1, and the facets of each head.
    for (file, name, values, facets) in [
        (hero, "16 Channel", [(10, 0), (11, 0)], &[0, 0][..]),
        (hero, "16 Channel", [(10, 50), (11, 0)], &[3, 0]),
        (hero, "16 Channel", [(10, 200), (11, 0)], &[3, 0]),
        (rogue, "18 Channel", [(14, 0), (15, 0)], &[0]),
        (rogue, "18 Channel", [(14, 0), (15, 200)], &[0]),
        (rogue, "18 Channel", [(14, 200), (15, 200)], &[3]),
    ] {
        let patch = alone(mode(file, name));
        let mut frame = [Levels::ZERO];
        for (channel, value) in values {
            frame[0].0[channel - 1] = value;
        }
        let lights = patch.lights(|universe| frame.get(universe));
        let seen: Vec<_> = (lights.iter().flat_map(|light| &light.heads))
            .map(|head| head.facets)
            .collect();
        assert_eq!(seen, facets, "{file} {values:?}");
    }
}
