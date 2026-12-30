//! A mode at an address becomes writers: real definitions, at universe 1, address 37.

mod common;

use common::{all, at, light, lights, mode, said};
use engine_core::{Levels, Light, MAX_LIGHTS, MadeChannel, Refusal, Rgb, Text, Universes, Work};
use fixture_library::Function;
use rig::writer::{Place, Writer};
use rig::{Unfit, compile, made};

#[test]
fn a_mode_at_an_address_becomes_writers() {
    // (definition, mode, lights it makes, writers in words)
    let cases: [(&str, &str, u16, &[&str]); 10] = [
        (
            "Showtec-Par-64-100W-COB-UV.qxf",
            "8 Bit",
            1,
            &["37 light 0: intensity"],
        ),
        (
            "Generic-Generic-RGB.qxf",
            "RGB",
            1,
            &[
                "37 light 0: red × intensity",
                "38 light 0: green × intensity",
                "39 light 0: blue × intensity",
            ],
        ),
        (
            "Generic-Generic-RGB.qxf",
            "Dimmer RGB",
            1,
            &[
                "37 light 0: intensity",
                "38 light 0: red",
                "39 light 0: green",
                "40 light 0: blue",
            ],
        ),
        (
            "Generic-Generic-RGBW.qxf",
            "Dimmer RGBW",
            1,
            &[
                "37 light 0: intensity",
                "38 light 0: red - shared",
                "39 light 0: green - shared",
                "40 light 0: blue - shared",
                "41 light 0: shared",
            ],
        ),
        (
            "Generic-Generic-RGBW.qxf",
            "WRGB",
            1,
            &[
                "37 light 0: shared × intensity",
                "38 light 0: red - shared × intensity",
                "39 light 0: green - shared × intensity",
                "40 light 0: blue - shared × intensity",
            ],
        ),
        (
            // a moving head with a 16-bit dimmer and a shutter. Its colour presets show no
            // static colour, so they are no wheel: at their default. A control has no
            // writer, so the zoom is at its default too
            "Martin-Rush-MH6-Wash.qxf",
            "Standard",
            1,
            &[
                "37 = 8",
                "38+39 light 0: intensity",
                "40 light 0: red - shared",
                "41 light 0: green - shared",
                "42 light 0: blue - shared",
                "43 light 0: shared",
                "44 = 0",
                "45 = 0",
                "46+47 light 0: pan",
                "48+49 light 0: tilt",
                "50 = 0",
            ],
        ),
        (
            // white LEDs, 16-bit pan and tilt
            "Elation-EVC-MH.qxf",
            "12-CH",
            1,
            &[
                "37+38 light 0: pan",
                "39+40 light 0: tilt",
                "41 = 0",
                "42 = 0",
                "43 light 0: intensity",
                "44 light 0: intensity",
                "45 = 0",
                "46 = 0",
                "47 = 0",
                "48 = 0",
            ],
        ),
        (
            // a colour wheel and nothing that mixes: open is white. Two gobo wheels, open
            // the first slot of each; the shaking gobos and the rotation are no slots.
            // Pan and tilt fine come last in the mode
            "Shehds-LED-Spot-100W.qxf",
            "14 Channel",
            1,
            &[
                "37 light 0: intensity",
                "38 = 252",
                "39+48 light 0: pan",
                "40+49 light 0: tilt",
                "41 = 0",
                "42 light 0: 8 slots, else 0",
                "  #ffffff = 2",
                "  #ff0000 = 7",
                "  #00ff00 = 12",
                "  #0000ff = 17",
                "  #ffff00 = 22",
                "  #ff00ff = 27",
                "  #00ffff = 32",
                "  #55ff00 = 37",
                "43 light 0: 8 slots, else 0",
                "  gobo 1/1 = 4",
                "  gobo 1/2 = 14",
                "  gobo 1/3 = 24",
                "  gobo 1/4 = 34",
                "  gobo 1/5 = 44",
                "  gobo 1/6 = 54",
                "  gobo 1/7 = 64",
                "  gobo 1/8 = 74",
                "44 light 0: 7 slots, else 0",
                "  gobo 2/1 = 4",
                "  gobo 2/2 = 14",
                "  gobo 2/3 = 24",
                "  gobo 2/4 = 34",
                "  gobo 2/5 = 44",
                "  gobo 2/6 = 54",
                "  gobo 2/7 = 64",
                "45 = 0",
                "46 = 0",
                "47 = 0",
                "50 = 0",
            ],
        ),
        (
            "Griven-Kolorado-2500.qxf",
            "Mode 1",
            1,
            &[
                "37 = 0",
                "38 light 0: intensity",
                "39 light 0: full - blue",
                "40 light 0: full - red",
                "41 light 0: full - green",
            ],
        ),
        (
            // 8 pixels: the bar is light 0 with the master dimmer, each pixel a light of
            // its own. The master dimmer is the only dimming: each pixel's colour is
            // whole (#395). The third and the eighth list their channels out of order
            "XStatic-X-240Bar-RGB.qxf",
            "26 Channel",
            9,
            &[
                "37 light 0: intensity",
                "38 light 1: red",
                "39 light 1: green",
                "40 light 1: blue",
                "41 light 2: red",
                "42 light 2: green",
                "43 light 2: blue",
                "44 light 3: red",
                "45 light 3: green",
                "46 light 3: blue",
                "47 light 4: red",
                "48 light 4: green",
                "49 light 4: blue",
                "50 light 5: red",
                "51 light 5: green",
                "52 light 5: blue",
                "53 light 6: red",
                "54 light 6: green",
                "55 light 6: blue",
                "56 light 7: red",
                "57 light 7: green",
                "58 light 7: blue",
                "59 light 8: red",
                "60 light 8: green",
                "61 light 8: blue",
                "62 = 0",
            ],
        ),
    ];
    for (file, name, count, expected) in cases {
        let rigged = compile(
            &mode(file, name),
            at(37),
            light(0),
            Universes::ONE,
            lights(),
        )
        .unwrap_or_else(|e| panic!("{file} {name}: {e:?}"));
        let said: Vec<String> = said(&rigged);
        assert_eq!(said, expected, "{file} {name}");
        assert_eq!(rigged.lights, u32::from(count), "{file} {name}");
    }
}

#[test]
fn a_mode_that_does_not_fit_is_refused() {
    // 14 channels, 7 writers. The zoom is a control, so it has a field and no writer
    let martin = mode("Martin-Rush-MH6-Wash.qxf", "Standard");
    let bar = mode("XStatic-X-240Bar-RGB.qxf", "26 Channel"); // 9 lights, 25 writers
    let two = Universes::new(2).unwrap();
    // (mode, universe, address, first light, result)
    let cases = [
        (&martin, 1, 499, 0, Ok(7)),
        (&martin, 2, 499, 0, Ok(7)),
        // past 512 it runs on at the next universe's address 1, but there is no third
        (&martin, 1, 500, 0, Ok(7)),
        (&martin, 2, 500, 0, Err(Unfit::PastTheEnd { channels: 14 })),
        (
            &martin,
            1,
            0,
            0,
            Err(Unfit::Refused(Refusal::NoSuchAddress)),
        ),
        (
            &martin,
            3,
            1,
            0,
            Err(Unfit::Refused(Refusal::NoSuchUniverse { universes: 2 })),
        ),
        (&bar, 1, 1, MAX_LIGHTS - 9, Ok(25)),
        (
            &bar,
            1,
            1,
            MAX_LIGHTS - 8,
            Err(Unfit::TooManyLights { needs: 9 }),
        ),
    ];
    for (mode, universe, address, first, expected) in cases {
        let at = engine_core::ChannelNumbers { universe, address };
        let found = compile(mode, at, light(first), two, lights()).map(|r| r.writers.len());
        assert_eq!(
            found, expected,
            "{} at {universe}/{address}, light {first}",
            mode.name
        );
    }
}

/// Every channel of every mode of the test definitions has its rest, and no two writers
/// write one channel. A mode refused for a colour it cannot show
/// (`mover_properties_to_bytes`) has no writers.
#[test]
fn every_channel_rests_and_is_written_at_most_once() {
    for (file, fixture) in all() {
        for mode in &fixture.modes {
            let rigged = match compile(mode, at(1), light(0), Universes::ONE, lights()) {
                Err(Unfit::Refused(Refusal::Unsupported { .. })) => continue,
                rigged => rigged.unwrap(),
            };
            let mut written: Vec<u16> = rigged
                .writers
                .iter()
                .flat_map(|writer| match *writer {
                    Writer::Fixed { at, .. } | Writer::Picks { at, .. } => {
                        vec![common::address(at)]
                    }
                    Writer::ColourSlot { .. } | Writer::GoboSlot { .. } => vec![],
                    Writer::Takes { at, .. } => match at {
                        Place::Byte(at) => vec![common::address(at)],
                        Place::Pair { coarse, fine } => {
                            vec![common::address(coarse), common::address(fine)]
                        }
                    },
                })
                .collect();
            written.sort_unstable();
            let once = written.len();
            written.dedup();
            assert_eq!(written.len(), once, "{file} {}", mode.name);
            let rests: Vec<u32> = rigged.configured.iter().map(|c| c.at).collect();
            let all: Vec<u32> = (0..).take(mode.channels.len()).collect();
            assert_eq!(rests, all, "{file} {}", mode.name);
        }
    }
}

/// A channel two heads name (14 modes of the QLC+ library, GLP JDC1 among them) is the
/// fixture's own: the fixture is a light, its one writer writes the channel, and no two
/// writers ever reach it.
#[test]
fn a_channel_two_heads_name_is_the_fixtures_own() {
    const RED: Light = Light {
        intensity: Some(u16::MAX),
        colour: Some(Rgb {
            red: u16::MAX,
            green: 0,
            blue: 0,
        }),
        ..Light::DARK
    };
    const FULL: Light = Light {
        intensity: Some(u16::MAX),
        ..Light::DARK
    };
    let dimmer = r#"<Channel Name="Shared" Preset="IntensityDimmer"/>"#;
    let strobe = r#"<Channel Name="Shared"><Group Byte="0">Shutter</Group>
  <Capability Min="0" Max="7" Preset="ShutterClose">Closed</Capability>
  <Capability Min="8" Max="255" Preset="ShutterOpen">Open</Capability></Channel>"#;
    // (kind, the shared channel, writers in words, bytes 37 to 39 with the fixture full,
    // head 1 red, head 2 dark)
    let cases: [(&str, &str, [&str; 3], [u8; 3]); 2] = [
        (
            "shared dimmer",
            dimmer,
            [
                "37 light 0: intensity",
                "38 light 1: red",
                "39 light 2: red",
            ],
            [255, 255, 0],
        ),
        (
            "shared strobe",
            strobe,
            [
                "37 = 8",
                "38 light 1: red × intensity",
                "39 light 2: red × intensity",
            ],
            [8, 255, 0],
        ),
    ];
    for (kind, shared, writers, bytes) in cases {
        let definition = format!(
            r#"<?xml version="1.0"?>
<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
 <Manufacturer>Test</Manufacturer><Model>Shared</Model><Type>LED Bar (Pixels)</Type>
 {shared}
 <Channel Name="Red 1" Preset="IntensityRed"/>
 <Channel Name="Red 2" Preset="IntensityRed"/>
 <Mode Name="Shared">
  <Channel Number="0">Shared</Channel>
  <Channel Number="1">Red 1</Channel>
  <Channel Number="2">Red 2</Channel>
  <Head><Channel>0</Channel><Channel>1</Channel></Head>
  <Head><Channel>0</Channel><Channel>2</Channel></Head>
 </Mode>
</FixtureDefinition>"#
        );
        let fixture = fixture_library::parse("shared.qxf", definition.as_bytes()).unwrap();
        let rigged = compile(
            &fixture.modes[0],
            at(37),
            light(0),
            Universes::ONE,
            lights(),
        )
        .unwrap();
        assert_eq!(rigged.lights, 3, "{kind}: the fixture, then each head");
        assert_eq!(said(&rigged), writers, "{kind}");
        let mut out = [Levels::ZERO];
        common::shown(&[FULL, RED, Light::DARK], &rigged, &mut out);
        assert_eq!(out[0].0[36..39], bytes, "{kind}");
    }
}

/// A fine joins its coarse only where the file pairs them (#249). Showtec 41377 manual:
/// DMX 1/4 Pan #1, 2/5 Tilt, 3/6 Pan #2; the definition does not say which pan fine is
/// whose, so both stay single bytes at rest and each pan moves in 8-bit steps.
#[test]
fn a_fine_joins_its_coarse_only_where_the_file_pairs_them() {
    let rigged = compile(
        &mode("Showtec-Acrobat.qxf", "16 Channel"),
        at(1),
        light(0),
        Universes::ONE,
        lights(),
    )
    .unwrap();
    let expected = [
        "1 light 0: pan",
        "2+5 light 0: tilt",
        "3 light 0: pan",
        "4 = 0",
        "6 = 0",
    ];
    assert_eq!(said(&rigged)[..5], expected);
}

/// A dimmerless CMY colour changer: subtractive colour, nothing carries it.
const CMY: &str = r#"<?xml version="1.0"?>
<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
 <Manufacturer>Test</Manufacturer><Model>CMY</Model><Type>Color Changer</Type>
 <Channel Name="Cyan" Preset="IntensityCyan"/>
 <Channel Name="Magenta" Preset="IntensityMagenta"/>
 <Channel Name="Yellow" Preset="IntensityYellow"/>
 <Mode Name="CMY">
  <Channel Number="0">Cyan</Channel>
  <Channel Number="1">Magenta</Channel>
  <Channel Number="2">Yellow</Channel>
 </Mode>
</FixtureDefinition>"#;

/// Each channel carries its file's dark and what it follows to the tick (#251): a
/// channel that follows nothing keeps its dark, which a rule change in Patch would use
/// (docs/design/channel-model.md, Rules).
#[test]
fn a_channel_carries_its_files_dark_and_what_it_follows() {
    use engine_core::Follows;
    let cmy = fixture_library::parse("cmy.qxf", CMY.as_bytes())
        .unwrap()
        .modes[0]
        .clone();
    let both = Follows::MASTER.with(Follows::BLACKOUT);
    // (case, mode, channel counted from 1, dark, follows)
    let cases = [
        (
            "a shutter, Closed at 3 to 5",
            mode("Vari-Lite-VL2202-Spot.qxf", "Standard 8bit"),
            8,
            3,
            Follows::BLACKOUT,
        ),
        ("cyan without a dimmer: subtractive", cmy, 1, 255, both),
        (
            "cyan its dimmer carries: follows nothing",
            mode("Ayrton-Mistral.qxf", "Standard"),
            16,
            255,
            Follows::NONE,
        ),
        (
            "a dimmer",
            mode("Ayrton-Mistral.qxf", "Standard"),
            7,
            0,
            both,
        ),
    ];
    for (case, mode, channel, dark, follows) in cases {
        let rigged = compile(&mode, at(1), light(0), Universes::ONE, lights()).unwrap();
        let configured = rigged.configured.iter().find(|c| c.at + 1 == channel);
        assert_eq!(
            configured.map(|c| (c.dark, c.follows)),
            Some((dark, follows)),
            "{case}"
        );
    }
}

/// One dimming for each light path (#395 part 2, `docs/history/process/plans/395.md` W1 to W5): a shared
/// dimmer beside cells without a dimmer of their own is the only channel that takes an
/// intensity. A cell's colour goes out whole, so 50% gives 50%, not 25%.
#[test]
fn a_shared_dimmer_is_the_only_dimming_of_cells_without_one() {
    const HALF: u16 = 0x8000;
    const FULL: u16 = u16::MAX;
    let lit = |intensity: Option<u16>, red: u16, green: u16, blue: u16| Light {
        intensity,
        colour: Some(Rgb { red, green, blue }),
        ..Light::DARK
    };
    let white = lit(Some(HALF), FULL, FULL, FULL);
    let red = lit(Some(HALF), FULL, 0, 0);
    let only_intensity = Light {
        intensity: Some(HALF),
        ..Light::DARK
    };
    let mut one_cell = [Light::DARK; 11];
    one_cell[1] = only_intensity;
    let mut one_red_cell = [Light::DARK; 11];
    one_red_cell[1] = red;
    let mut every_cell_red = [lit(None, FULL, 0, 0); 11];
    every_cell_red[0] = Light::DARK;
    let beam_ball = ("Stairville-Beam-Ball-100-Quad-LED.qxf", "49-Channel");
    // (row, mode, the value of each light, channels, their bytes)
    type Case<'a> = (
        &'a str,
        (&'a str, &'a str),
        &'a [Light],
        &'a [usize],
        &'a [u8],
    );
    let cases: [Case; 6] = [
        (
            "W1: the fixture, white at 50%",
            beam_ball,
            &[white; 11],
            &[6, 8, 9, 10, 11, 44, 47],
            &[128, 0, 0, 0, 255, 0, 255],
        ),
        (
            "W2: the fixture, red at 50%",
            ("Eurolite-LED-IP-PIX-Strobe-Frost.qxf", "19 Channel"),
            &[red; 4],
            &[1, 2, 3, 4, 15, 16, 17],
            &[128, 255, 0, 0, 255, 0, 0],
        ),
        (
            "W11 GLP JDC1, the fixture, red at 50%: a colour on a light with a dimmer stays whole",
            ("GLP-JDC1.qxf", "SPix 68-channel"),
            &[red; 37],
            &[20, 21, 22, 23, 56],
            &[128, 255, 0, 0, 0],
        ),
        (
            "W3: an intensity on one cell",
            beam_ball,
            &one_cell,
            &[6, 8, 9, 10, 11],
            &[0, 0, 0, 0, 0],
        ),
        (
            "W4: red at 50% on one cell",
            beam_ball,
            &one_red_cell,
            &[6, 8, 9, 10, 11, 12],
            &[0, 255, 0, 0, 0, 0],
        ),
        (
            "W5: red on every cell",
            beam_ball,
            &every_cell_red,
            &[6, 8, 12, 44],
            &[0, 255, 255, 255],
        ),
    ];
    for (row, (file, name), values, channels, bytes) in cases {
        let rigged = compile(&mode(file, name), at(1), light(0), Universes::ONE, lights()).unwrap();
        assert_eq!((rigged.lights as usize), values.len(), "{row}");
        let mut out = [Levels::ZERO];
        common::shown(values, &rigged, &mut out);
        let sent: Vec<u8> = channels.iter().map(|&at| out[0].0[at - 1]).collect();
        assert_eq!(sent, bytes, "{row}");
    }
}

/// One dimming for each light path (#395 part 3, `docs/history/process/plans/395.md` W7, W8): a shared dimmer
/// beside cell dimmers rests open, takes no intensity and follows Blackout only, when
/// nothing in no cell can shine on its own. Else it keeps its take.
#[test]
fn a_shared_dimmer_beside_cell_dimmers_rests_open() {
    use engine_core::Follows;
    const HALF: u16 = 0x8000;
    let red = Light {
        intensity: Some(HALF),
        colour: Some(Rgb {
            red: u16::MAX,
            green: 0,
            blue: 0,
        }),
        ..Light::DARK
    };
    // (row, mode, the value of each light, channels, their bytes, the shared dimmer
    // with its rest, dark and what it follows)
    type Case<'a> = (
        &'a str,
        (&'a str, &'a str),
        &'a [Light],
        &'a [u32],
        &'a [u8],
        (u32, u8, u8, Follows),
    );
    let cases: [Case; 2] = [
        (
            "W7: the fixture, red at 50%",
            ("Cameo-HydraBeam-4000.qxf", "19 Channel"),
            &[red; 5],
            &[1, 3, 4, 6, 9, 12, 15, 18],
            &[255, 255, 0, 0, 128, 128, 128, 128],
            (1, 255, 0, Follows::BLACKOUT),
        ),
        // two dimmers in no cell, each its strobe's own: both keep their take. The par
        // cells have no dimmer of their own, so their colour is scaled, as on main
        (
            "W8: the fixture, red at 50%",
            ("Chauvet-GigBAR-Move.qxf", "35-channel"),
            &[red; 7],
            &[1, 2, 6, 21, 22, 26, 32],
            &[128, 0, 128, 128, 128, 128, 128],
            (21, 0, 0, Follows::BLACKOUT),
        ),
    ];
    for (row, (file, name), values, channels, bytes, (shared, rest, dark, follows)) in cases {
        let rigged = compile(&mode(file, name), at(1), light(0), Universes::ONE, lights()).unwrap();
        assert_eq!(rigged.lights as usize, values.len(), "{row}");
        let mut out = [Levels::ZERO];
        common::shown(values, &rigged, &mut out);
        let sent: Vec<u8> = channels
            .iter()
            .map(|&at| out[0].0[at as usize - 1])
            .collect();
        assert_eq!(sent, bytes, "{row}");
        let configured = rigged.configured.iter().find(|c| c.at + 1 == shared);
        assert_eq!(
            configured.map(|c| (c.rest, c.dark, c.follows)),
            Some((rest, dark, follows)),
            "{row}"
        );
    }
}

#[test]
fn each_channel_of_a_made_type_does_what_the_operator_said() {
    let other = |name: &str| Function::Other(name.into());
    let cases = [
        (Work::NotUsed, Function::NoFunction),
        (Work::Dimmer, Function::Dimmer),
        (Work::Strobe, Function::Strobe),
        (Work::Red, Function::Red),
        (Work::Uv, Function::Uv),
        (Work::Lime, Function::Lime),
        (Work::Cyan, Function::Cyan),
        (Work::ColourWheel, Function::ColorWheel),
        (Work::Pan, Function::Pan),
        (Work::PanFine, Function::Pan),
        (Work::TiltFine, Function::Tilt),
        (Work::Speed, Function::Speed),
        (Work::Gobo, Function::Gobo),
        (Work::Prism, Function::Prism),
        (Work::Focus, Function::Focus),
        (Work::Zoom, Function::Zoom),
        (Work::Iris, Function::Iris),
        (Work::Frost, Function::Frost),
        (Work::Program, Function::Effect),
        (Work::Control, Function::Control),
        (Work::Unknown, other("Unknown")),
    ];
    for (does, role) in cases {
        for name in [None, Text::new("Kanal")] {
            let of = made("Own", &[MadeChannel { does, name }]);
            let channel = &of.modes[0].channels[0];
            let role = match name {
                Some(name) if does == Work::Unknown => other(name.as_str()),
                _ => role.clone(),
            };
            assert_eq!(channel.role(), role, "{does:?} with the name {name:?}");
            assert_eq!(of.modes[0].check(), Ok(()), "{does:?}");
        }
    }
    let haze = made(
        "Own",
        &[MadeChannel {
            does: Work::Haze,
            name: None,
        }],
    );
    assert!(haze.modes[0].channels[0].runs_fog());
}
