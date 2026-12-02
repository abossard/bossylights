//! Real QLC+ definitions, read through the public door: bytes in, model out.
//! The files are in `tests/definitions/`, with their licence beside them.

use Byte::{Coarse, Fine};
use Function::{Blue, Dimmer, Effect, Focus, Green, Pan, Red, Shutter, Tilt, White, Zoom};
use fixture_library::{
    Byte, Degrees, Direction, Does, Function, Hertz, Kind, Layout, Pace, Rgb, Turn, parse, search,
};

fn read(file: &str) -> fixture_library::Fixture {
    let path = format!("{}/tests/definitions/{file}", env!("CARGO_MANIFEST_DIR"));
    let bytes = std::fs::read(&path).expect("the test file is in the repository");
    parse(file, &bytes).expect("a real definition reads")
}

type Plan = Vec<(Function, Byte)>;
type Ranges = Vec<(u8, u8, &'static str)>;
/// A channel's name and the value that lets light out.
type OpenAt = Vec<(&'static str, u8)>;

fn plan(mode: &fixture_library::Mode) -> Plan {
    mode.channels.iter().map(|c| (c.role(), c.byte)).collect()
}

// file, maker, model, kind, mode names
#[test]
fn a_definition_says_who_made_what_in_which_modes() {
    let cases: [(&str, &str, &str, Kind, &[&str]); 6] = [
        (
            "Showtec-Par-64-100W-COB-UV.qxf",
            "Showtec",
            "Par 64 100W COB UV",
            Kind::Dimmer,
            &["8 Bit"],
        ),
        (
            "Generic-Generic-RGB.qxf",
            "Generic",
            "Generic RGB",
            Kind::ColorChanger,
            &["RGB", "GRB", "BGR", "RGB Dimmer", "Dimmer RGB"],
        ),
        (
            "Generic-Generic-RGBW.qxf",
            "Generic",
            "Generic RGBW",
            Kind::ColorChanger,
            &[
                "RGBW",
                "WRGB",
                "RGBW Dimmer",
                "WRGB Dimmer",
                "Dimmer RGBW",
                "Dimmer WRGB",
            ],
        ),
        (
            "Elation-EVC-MH.qxf",
            "Elation",
            "EVC MH",
            Kind::MovingHead,
            &["12-CH"],
        ),
        (
            "XStatic-X-240Bar-RGB.qxf",
            "XStatic",
            "X-240Bar RGB",
            Kind::LedBarPixels,
            &[
                "2 Channel",
                "3 Channel",
                "4 Channel",
                "7 Channel",
                "14 Channel",
                "26 Channel",
            ],
        ),
        (
            "JB-Systems-Lounge-Laser-DMX.qxf",
            "JB Systems",
            "Lounge Laser DMX",
            Kind::Laser,
            &["1-Channel", "7-Channel"],
        ),
    ];
    for (file, maker, model, kind, modes) in cases {
        let fixture = read(file);
        assert_eq!(fixture.maker, maker, "{file}");
        assert_eq!(fixture.model, model, "{file}");
        assert_eq!(fixture.kind, kind, "{file}");
        let names: Vec<&str> = fixture.modes.iter().map(|m| m.name.as_str()).collect();
        assert_eq!(names, modes, "{file}");
    }
}

// file, mode, the channels in order
#[test]
fn a_mode_lists_its_channels_in_order_with_what_each_does() {
    let cases: [(&str, &str, Plan); 8] = [
        (
            "Showtec-Par-64-100W-COB-UV.qxf",
            "8 Bit",
            vec![(Dimmer, Coarse)],
        ),
        (
            "Generic-Generic-RGB.qxf",
            "BGR",
            vec![(Blue, Coarse), (Green, Coarse), (Red, Coarse)],
        ),
        (
            "Generic-Generic-RGB.qxf",
            "Dimmer RGB",
            vec![
                (Dimmer, Coarse),
                (Red, Coarse),
                (Green, Coarse),
                (Blue, Coarse),
            ],
        ),
        (
            "Generic-Generic-RGBW.qxf",
            "WRGB Dimmer",
            vec![
                (White, Coarse),
                (Red, Coarse),
                (Green, Coarse),
                (Blue, Coarse),
                (Dimmer, Coarse),
            ],
        ),
        (
            "Elation-EVC-MH.qxf",
            "12-CH",
            vec![
                (Pan, Coarse),
                (Pan, Fine),
                (Tilt, Coarse),
                (Tilt, Fine),
                (Function::Speed, Coarse),
                (Function::ColorWheel, Coarse),
                (White, Coarse),
                (White, Coarse),
                (Zoom, Coarse),
                (Function::Other("Beam".into()), Coarse), // Autofocus 0, manual focus 1..255.
                (Focus, Fine),
                (Function::Control, Coarse),
            ],
        ),
        (
            "JB-Systems-Lounge-Laser-DMX.qxf",
            "7-Channel",
            vec![
                (Effect, Coarse),
                (Shutter, Coarse),
                (Shutter, Coarse),
                (Effect, Coarse),
                (Effect, Coarse),
                (Dimmer, Coarse),
                (Shutter, Coarse),
            ],
        ),
        (
            "JB-Systems-Lounge-Laser-DMX.qxf",
            "1-Channel",
            vec![(Effect, Coarse)],
        ),
        (
            "XStatic-X-240Bar-RGB.qxf",
            "4 Channel",
            vec![
                (Dimmer, Coarse),
                (Red, Coarse),
                (Green, Coarse),
                (Blue, Coarse),
            ],
        ),
    ];
    for (file, mode, expected) in cases {
        let fixture = read(file);
        let found = fixture
            .modes
            .iter()
            .find(|m| m.name == mode)
            .expect("the mode is there");
        assert_eq!(plan(found), expected, "{file} {mode}");
    }
}

#[test]
fn a_pixel_bar_has_its_pixels_and_layout() {
    let fixture = read("XStatic-X-240Bar-RGB.qxf");
    let mode = fixture
        .modes
        .iter()
        .find(|m| m.name == "26 Channel")
        .expect("the mode is there");
    assert_eq!(mode.pixels.len(), 8);
    assert_eq!(mode.pixels.first(), Some(&vec![1, 2, 3]));
    assert_eq!(mode.pixels.get(2), Some(&vec![8, 9, 7]));
    assert_eq!(mode.pixels.get(7), Some(&vec![23, 24, 22]));
    let four = fixture
        .modes
        .iter()
        .find(|m| m.name == "14 Channel")
        .expect("the mode is there");
    assert_eq!(four.pixels.len(), 4);
    assert_eq!(
        mode.layout,
        Some(Layout {
            width: 8,
            height: 1
        })
    );
    // In the file: "26 Channel" has 8 heads in a grid 4 wide, 2 high.
    let grid = read("Eurolite-LED-IP-PIX-Strobe-Frost.qxf");
    let grid = grid
        .modes
        .iter()
        .find(|m| m.name == "26 Channel")
        .expect("the mode is there");
    assert_eq!(
        (grid.pixels.len(), grid.layout),
        (
            8,
            Some(Layout {
                width: 4,
                height: 2
            })
        )
    );
    let plain = read("Generic-Generic-RGB.qxf");
    assert!(
        plain
            .modes
            .iter()
            .all(|m| m.pixels.is_empty() && m.layout.is_none())
    );
}

// file, channel name, its ranges as (min, max, label)
#[test]
fn a_channel_keeps_its_ranges() {
    let cases: [(&str, &str, &str, Ranges); 3] = [
        (
            "Elation-EVC-MH.qxf",
            "12-CH",
            "Function",
            vec![
                (0, 69, "No function"),
                (70, 79, "Enable Blackout while moving"),
                (80, 89, "Disable Blackout while moving"),
                (90, 199, "No function"),
                (200, 209, "Reset All"),
                (210, 255, "No function"),
            ],
        ),
        (
            "Elation-EVC-MH.qxf",
            "12-CH",
            "Focus Coarse",
            vec![(0, 0, "Auto Focus"), (1, 255, "Near - Far")],
        ),
        (
            "JB-Systems-Lounge-Laser-DMX.qxf",
            "7-Channel",
            "LED Strobe",
            vec![
                (0, 4, "Blackout"),
                (5, 127, "LED on"),
                (128, 254, "Frequency from fast to slow"),
                (255, 255, "Sound controlled"),
            ],
        ),
    ];
    for (file, mode, channel, expected) in cases {
        let fixture = read(file);
        let found = fixture
            .modes
            .iter()
            .find(|m| m.name == mode)
            .expect("the mode is there");
        let channel = found
            .channels
            .iter()
            .find(|c| c.name == channel)
            .expect("the channel is there");
        let ranges: Vec<(u8, u8, &str)> = channel
            .ranges
            .iter()
            .map(|r| (r.min, r.max, r.label.as_str()))
            .collect();
        assert_eq!(ranges, expected, "{file} {}", channel.name);
    }
}

fn channel(file: &str, mode: &str, name: &str) -> fixture_library::Channel {
    read(file)
        .modes
        .into_iter()
        .find(|m| m.name == mode)
        .and_then(|m| m.channels.into_iter().find(|c| c.name == name))
        .expect("the channel is there")
}

// file, mode, channel, what its first ranges do
#[test]
fn a_range_says_what_it_does_when_its_preset_says() {
    let red = Rgb {
        red: 255,
        green: 0,
        blue: 0,
    };
    let yellow = Rgb {
        red: 255,
        green: 255,
        blue: 0,
    };
    let green = Rgb {
        red: 0,
        green: 255,
        blue: 0,
    };
    let cases: [(&str, &str, &str, Vec<Option<Does>>); 4] = [
        (
            "JB-Systems-Lounge-Laser-DMX.qxf",
            "7-Channel",
            "LED Strobe",
            vec![
                Some(Does::Closed),
                Some(Does::Open),
                Some(Does::Strobe(Pace::Goes(Direction::Up))),
                None,
            ],
        ),
        (
            "XStatic-X-240Bar-RGB.qxf",
            "2 Channel",
            "Function",
            vec![None, Some(Does::Color(red)), Some(Does::Color(yellow))],
        ),
        (
            "XStatic-X-240Bar-RGB.qxf",
            "7 Channel",
            "Function",
            vec![None, Some(Does::Color(red))],
        ),
        (
            "Elation-EVC-MH.qxf",
            "12-CH",
            "Function",
            vec![None, None, None, None, Some(Does::Reset), None],
        ),
    ];
    for (file, mode, name, expected) in cases {
        let found = channel(file, mode, name);
        let does: Vec<Option<Does>> = found
            .ranges
            .iter()
            .take(expected.len())
            .map(|r| r.does.clone())
            .collect();
        assert_eq!(does, expected, "{file} {mode} {name}");
    }
    let split = channel("XStatic-X-240Bar-RGB.qxf", "7 Channel", "Function");
    assert_eq!(
        split
            .ranges
            .iter()
            .find(|r| r.min == 216)
            .map(|r| r.does.clone()),
        Some(Some(Does::Colors(red, green)))
    );
}

// file, every mode's shutter and strobe channels with the value that lets light out
#[test]
fn a_mode_says_which_value_lets_its_light_out() {
    let cases: [(&str, Vec<(&str, OpenAt)>); 6] = [
        ("Showtec-Par-64-100W-COB-UV.qxf", vec![("8 Bit", vec![])]),
        ("Generic-Generic-RGB.qxf", vec![("Dimmer RGB", vec![])]),
        ("Generic-Generic-RGBW.qxf", vec![("RGBW Dimmer", vec![])]),
        ("Elation-EVC-MH.qxf", vec![("12-CH", vec![])]),
        (
            "XStatic-X-240Bar-RGB.qxf",
            vec![
                ("2 Channel", vec![]),
                ("7 Channel", vec![("Flash", 0)]),
                ("26 Channel", vec![("Flash", 0)]),
            ],
        ),
        (
            "JB-Systems-Lounge-Laser-DMX.qxf",
            vec![
                ("1-Channel", vec![]),
                (
                    "7-Channel",
                    vec![
                        ("Red Laser Strobe", 5),
                        ("Green Laser Strobe", 5),
                        ("LED Strobe", 5),
                    ],
                ),
            ],
        ),
    ];
    for (file, modes) in cases {
        let fixture = read(file);
        for (mode, expected) in modes {
            let found = fixture
                .modes
                .iter()
                .find(|m| m.name == mode)
                .expect("the mode is there");
            let open: Vec<(&str, u8)> = found
                .channels
                .iter()
                .filter_map(|c| c.open().map(|v| (c.name.as_str(), v)))
                .collect();
            assert_eq!(open, expected, "{file} {mode}");
        }
        // none of the six gives a default
        assert!(
            fixture
                .modes
                .iter()
                .flat_map(|m| &m.channels)
                .all(|c| c.default.is_none()),
            "{file}"
        );
    }
}

// file, every mode's pan and tilt range in degrees
#[test]
fn a_mode_says_how_far_it_pans_and_tilts() {
    let moving = Some(Degrees {
        pan: 540,
        tilt: 270,
    });
    let cases: [(&str, Option<Degrees>); 7] = [
        ("Showtec-Par-64-100W-COB-UV.qxf", None),
        ("Generic-Generic-RGB.qxf", None),
        ("Generic-Generic-RGBW.qxf", None),
        ("Elation-EVC-MH.qxf", moving),
        ("XStatic-X-240Bar-RGB.qxf", None),
        ("JB-Systems-Lounge-Laser-DMX.qxf", None),
        (
            "Shehds-LED-Spot-100W.qxf",
            Some(Degrees {
                pan: 540,
                tilt: 200,
            }),
        ),
    ];
    for (file, degrees) in cases {
        for mode in read(file).modes {
            assert_eq!(mode.degrees, degrees, "{file} {}", mode.name);
        }
    }
}

// file, mode, which way each channel's values run, in order
#[test]
fn a_mode_says_which_way_each_channel_runs() {
    use Direction::{Down, Up};
    let cases: [(&str, &str, Vec<Option<Direction>>); 3] = [
        (
            "Shehds-LED-Spot-100W.qxf",
            "14 Channel",
            vec![
                None,
                None,
                None,
                None,
                Some(Up),
                None,
                None,
                None,
                None,
                None,
                Some(Down),
                None,
                None,
                None,
            ],
        ),
        (
            "Elation-EVC-MH.qxf",
            "12-CH",
            vec![
                None,
                None,
                None,
                None,
                Some(Down),
                None,
                None,
                None,
                Some(Up),
                None,
                None,
                None,
            ],
        ),
        (
            "XStatic-X-240Bar-RGB.qxf",
            "7 Channel",
            vec![None, None, None, None, None, None, Some(Up)],
        ),
    ];
    for (file, mode, expected) in cases {
        let fixture = read(file);
        let found = fixture
            .modes
            .iter()
            .find(|m| m.name == mode)
            .expect("the mode is there");
        let directions: Vec<Option<Direction>> =
            found.channels.iter().map(|c| c.direction).collect();
        assert_eq!(directions, expected, "{file} {mode}");
    }
}

// channel of the Shehds spot, value, what the range holding it does
#[test]
fn a_spot_says_what_its_strobe_gobos_rotation_and_prism_do() {
    use Direction::{Down, Up};
    let gobo = |picture: Option<&str>, shakes| Does::Gobo {
        picture: picture.map(str::to_string),
        shakes,
    };
    let cases: Vec<(&str, u8, Option<Does>)> = vec![
        ("Strobe", 0, Some(Does::Closed)),
        (
            "Strobe",
            100,
            Some(Does::Strobe(Pace::Hertz(Hertz {
                from: 0,
                to: 25_000,
            }))),
        ),
        ("Strobe", 255, Some(Does::Open)),
        (
            "Colour",
            100,
            Some(Does::Rotation(Turn::Clockwise(Pace::Goes(Up)))),
        ),
        ("Static Gobo", 0, Some(gobo(Some("Others/open.svg"), false))),
        ("Static Gobo", 15, Some(gobo(None, false))),
        (
            "Static Gobo",
            100,
            Some(Does::Rotation(Turn::Clockwise(Pace::Goes(Down)))),
        ),
        ("Static Gobo", 132, Some(Does::Rotation(Turn::Stop))),
        (
            "Static Gobo",
            200,
            Some(Does::Rotation(Turn::CounterClockwise(Pace::Goes(Up)))),
        ),
        (
            "Static Gobo",
            228,
            Some(gobo(Some("Chauvet/gobo00035.svg"), true)),
        ),
        ("Rotating Gobo", 100, Some(Does::Runs(Down))),
        ("Rotating Gobo", 200, Some(Does::Runs(Up))),
        ("Gobo Rotation", 0, Some(Does::Rotation(Turn::Indexed))),
        ("Prism", 0, Some(Does::PrismOff)),
        ("Prism", 12, Some(Does::Prism { faces: Some(6) })),
        ("Reset", 0, Some(Does::Reset)),
    ];
    for (name, value, does) in cases {
        let found = channel("Shehds-LED-Spot-100W.qxf", "14 Channel", name);
        let range = found
            .ranges
            .iter()
            .find(|r| (r.min..=r.max).contains(&value))
            .expect("a range holds the value");
        assert_eq!(range.does, does, "{name} {value}");
    }
}

#[test]
fn a_colour_channel_without_ranges_has_none() {
    let fixture = read("Generic-Generic-RGB.qxf");
    assert!(
        fixture
            .modes
            .iter()
            .flat_map(|m| &m.channels)
            .all(|c| c.ranges.is_empty())
    );
}

// query, the "maker model" of what is found, best first
#[test]
fn search_finds_by_maker_and_model_ignoring_case_and_small_typos() {
    let library: Vec<_> = [
        "Showtec-Par-64-100W-COB-UV.qxf",
        "Generic-Generic-RGB.qxf",
        "Generic-Generic-RGBW.qxf",
        "Elation-EVC-MH.qxf",
        "XStatic-X-240Bar-RGB.qxf",
        "JB-Systems-Lounge-Laser-DMX.qxf",
        "Cameo-CLBARL10RGBA.qxf",
        "Lanta-Fireball-P64s.qxf",
        "American-DJ-Ultra-Bar-6.qxf",
    ]
    .map(read)
    .into();
    let cases: [(&str, &[&str]); 15] = [
        ("elation", &["Elation EVC MH"]),
        ("ELATION evc", &["Elation EVC MH"]),
        ("evc mh", &["Elation EVC MH"]),
        ("elatoin", &["Elation EVC MH"]),
        ("laser", &["JB Systems Lounge Laser DMX"]),
        ("lounge lazer", &["JB Systems Lounge Laser DMX"]),
        (
            "generic rgb",
            &["Generic Generic RGB", "Generic Generic RGBW"],
        ),
        (
            "generic rgbw",
            &["Generic Generic RGBW", "Generic Generic RGB"],
        ),
        ("x-240", &["XStatic X-240Bar RGB"]),
        ("clbar10rgba", &["Cameo LED Colour Bar RGBA (CLBAR10RGBA)"]),
        (
            "(clbar10rgba)",
            &["Cameo LED Colour Bar RGBA (CLBAR10RGBA)"],
        ),
        ("clbar", &["Cameo LED Colour Bar RGBA (CLBAR10RGBA)"]),
        (
            "par",
            &[
                "Showtec Par 64 100W COB UV",
                "Lanta Fireball P64s Slimline LED Parcan",
                "American DJ Ultra Bar 6",
                "Cameo LED Colour Bar RGBA (CLBAR10RGBA)",
            ],
        ),
        ("zzzz", &[]),
        ("", &[]),
    ];
    for (query, expected) in cases {
        let found: Vec<String> = search(&library, query)
            .iter()
            .map(|f| format!("{} {}", f.maker, f.model))
            .collect();
        assert_eq!(found, expected, "{query:?}");
    }
}

#[test]
fn search_allows_typos_by_word_length_and_ranks_prefixes_above_them() {
    use fixture_library::{Fixture, Kind};
    let fixture = |maker: &str, model: &str| Fixture {
        maker: maker.into(),
        model: model.into(),
        kind: Kind::Other,
        modes: vec![],
        refused: vec![],
        warnings: vec![],
    };
    // (query, [(maker, model)], the "maker model" found, best first)
    type Case<'a> = (&'a str, &'a [(&'a str, &'a str)], &'a [&'a str]);
    let cases: [Case; 28] = [
        ("abcdef", &[("M", "xabcdexx")], &[]), // added and changed: three
        ("abcdef", &[("M", "bcdxxf")], &[]),   // left out, changed, added: three
        ("abcd", &[("M", "bcde")], &[]),       // left out and added: two
        ("abcd", &[("M", "dcba")], &[]),
        ("abcd", &[("M", "abdc")], &[]),
        ("abcd", &[("M", "wxyz")], &[]), // same length, all letters apart
        ("abcdef", &[("M", "wxyzuv")], &[]),
        ("abcd", &[("M", "xbcd")], &["M xbcd"]), // first letter changed
        ("abcd", &[("M", "abcx")], &["M abcx"]), // last letter changed
        ("ab", &[("M", "ax")], &[]),             // no typo in 2 letters
        ("abc", &[("M", "abd")], &["M abd"]),    // one typo in 3
        ("abc", &[("M", "axd")], &[]),           // two is too many in 3
        ("abcd", &[("M", "abxd")], &["M abxd"]), // one typo in 4
        ("abcd", &[("M", "axxd")], &[]),         // two is too many
        ("abcd", &[("M", "xabcd")], &["M xabcd"]), // one letter added in front
        ("abcd", &[("M", "abxcd")], &["M abxcd"]), // one letter added inside
        ("abcd", &[("M", "abc")], &["M abc"]),   // one letter missing
        ("abcdef", &[("M", "abxdxf")], &["M abxdxf"]), // two typos in 6
        ("abcdef", &[("M", "axxdxf")], &[]),     // three is too many
        ("abcdef", &[("M", "xxabcdexf")], &[]),  // length apart by more than two
        (
            "abcd",
            &[("M", "abcf"), ("M", "abcdefgh")],
            &["M abcdefgh", "M abcf"],
        ), // prefix before typo
        (
            "abcdef",
            &[("M", "abcxxf"), ("M", "abcdxf")],
            &["M abcdxf", "M abcxxf"], // fewer typos first
        ),
        (
            "abcdef",
            &[("M", "abxdxf"), ("N", "abcdxf")],
            &["N abcdxf", "M abxdxf"], // fewer typos first, before the name
        ),
        (
            "abcd",
            &[("abcd", "abcx"), ("abcde", "zz")],
            &["abcd abcx", "abcde zz"], // the nearer of maker and model counts
        ),
        (
            "ab",
            &[("A", "abcde"), ("B", "abcd")],
            &["B abcd", "A abcde"], // fewer letters left out first
        ),
        ("ab", &[("M", "abcd"), ("M", "ab")], &["M ab", "M abcd"]),
        (
            "abcdef wxyz",
            &[("abcdeq", "wxyza"), ("abcdef", "wxyq")],
            &["abcdef wxyq", "abcdeq wxyza"], // one typo each, then fewer letters left out
        ),
        (
            "abcdef wxyz",
            &[("abcdxf", "wxyq"), ("abxdxf", "wxyza")],
            &["abxdxf wxyza", "abcdxf wxyq"], // one word with typos before two
        ),
    ];
    for (query, fixtures, expected) in cases {
        let library: Vec<Fixture> = fixtures.iter().map(|(a, b)| fixture(a, b)).collect();
        let found: Vec<String> = search(&library, query)
            .iter()
            .map(|f| format!("{} {}", f.maker, f.model))
            .collect();
        assert_eq!(found, expected, "{query:?} in {fixtures:?}");
    }
}

#[test]
fn a_mode_whose_head_runs_past_it_or_whose_cells_are_shifted_is_refused_and_the_others_read() {
    use fixture_library::{Problem, Refused};
    let fixture = read("Eurolite-LED-IP-PIX-Strobe-Frost.qxf");
    let modes: Vec<_> = fixture.modes.iter().map(|m| m.name.as_str()).collect();
    // In the file: "33 Channel" starts every RGB cell on Green, Red 1 is in no cell, the
    // last cell ends on Frost. "32 Channel" numbers its channels 0 to 31, its last head
    // names 30, 31, 32.
    assert_eq!(
        (modes, fixture.refused),
        (
            vec![
                "35 Channel",
                "26 Channel",
                "25 Channel",
                "19 Channel",
                "11 Channel",
                "7 Channel"
            ],
            vec![
                Refused {
                    mode: "33 Channel".into(),
                    line: 297,
                    problem: Problem::CellsShifted { by: -1 },
                },
                Refused {
                    mode: "32 Channel".into(),
                    line: 475,
                    problem: Problem::HeadPastEnd {
                        head: 11,
                        channel: 32,
                        channels: 32,
                    },
                },
            ]
        )
    );
}
