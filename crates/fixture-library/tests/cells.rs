//! Cells that all start one channel off (#395, rule R2): the mode is refused with how far
//! they are off, the file's other modes are read. A cell that is only unlike its
//! neighbours is a real fixture shape and loads.

use fixture_library::{Layout, Mode, Problem, parse};
use std::fs;
use std::path::Path;

/// A definition with one channel per preset, used in that order by mode `M`, with
/// `heads`, and a mode `Plain` of the first channel so the file always keeps one.
fn definition(presets: &[&str], heads: &[&[u16]]) -> String {
    let channels: String = presets
        .iter()
        .enumerate()
        .map(|(n, preset)| format!("\n <Channel Name=\"C{n}\" Preset=\"{preset}\"/>"))
        .collect();
    let numbers: String = (0..presets.len())
        .map(|n| format!("\n  <Channel Number=\"{n}\">C{n}</Channel>"))
        .collect();
    let heads: String = heads
        .iter()
        .map(|head| {
            let inside: String = head
                .iter()
                .map(|n| format!("<Channel>{n}</Channel>"))
                .collect();
            format!("\n  <Head>{inside}</Head>")
        })
        .collect();
    format!(
        "<FixtureDefinition><Manufacturer>A</Manufacturer><Model>M</Model><Type>Other</Type>{channels}\n <Mode Name=\"M\">{numbers}{heads}\n </Mode>\n <Mode Name=\"Plain\">\n  <Channel Number=\"0\">C0</Channel>\n </Mode>\n</FixtureDefinition>"
    )
}

const R: &str = "IntensityRed";
const G: &str = "IntensityGreen";
const B: &str = "IntensityBlue";
const W: &str = "IntensityWhite";
const PAN: &str = "PositionPan";
const TILT: &str = "PositionTilt";
const DIM: &str = "IntensityDimmer";
const STROBE: &str = "ShutterStrobeSlowFast";
const ZOOM: &str = "BeamZoomSmallBig";
const G_FINE: &str = "IntensityGreenFine";

/// A name, the presets, the heads, the problem of mode `M` (`None`: it loads).
type Case = (
    &'static str,
    Vec<&'static str>,
    Vec<&'static [u16]>,
    Option<Problem>,
);

// name, presets, heads, the problem of mode `M` (None: it loads)
#[test]
fn cells_one_channel_off_refuse_their_mode() {
    let cases: Vec<Case> = vec![
        (
            "all cells alike",
            vec![R, G, B, R, G, B, R, G, B],
            vec![&[0, 1, 2], &[3, 4, 5], &[6, 7, 8]],
            None,
        ),
        (
            // Eurolite Frost "33 Channel": Red 1 in no cell, the last cell ends on Frost.
            "every cell starts one late",
            vec![R, G, B, R, G, B, R, G, B, ZOOM],
            vec![&[1, 2, 3], &[4, 5, 6], &[7, 8, 9]],
            Some(Problem::CellsShifted { by: -1 }),
        ),
        (
            // Fun Generation PicoWash 40Z "26 Channel": the first cell starts on the strobe.
            "every cell starts one early",
            vec![STROBE, R, G, B, W, R, G, B, W, R, G, B, W],
            vec![&[0, 1, 2, 3], &[4, 5, 6, 7], &[8, 9, 10, 11]],
            Some(Problem::CellsShifted { by: 1 }),
        ),
        (
            // Chauvet GigBar IRC: a strobe cell beside pars.
            "one cell of another kind",
            vec![R, G, B, R, G, B, STROBE, ZOOM, DIM, DIM],
            vec![&[0, 1, 2], &[3, 4, 5], &[6, 7, 8]],
            None,
        ),
        (
            // American DJ Event Bar LED "14 Channel": two channels changed places.
            "two channels swapped",
            vec![
                PAN, TILT, DIM, PAN, TILT, DIM, PAN, TILT, PAN, DIM, TILT, DIM,
            ],
            vec![&[0, 1, 2], &[3, 4, 5], &[6, 7, 8], &[9, 10, 11]],
            None,
        ),
        (
            "the move would land in a cell of another size",
            vec![R, G, B, R, G, B, R, G, B, W],
            vec![&[0], &[1, 2, 3], &[4, 5, 6], &[7, 8, 9]],
            None,
        ),
        (
            // One down gives (R, G) twice and (R, G fine): a fine byte is not its coarse.
            "the move would pair a fine byte with coarse ones",
            vec![R, G, R, G, R, G_FINE, ZOOM],
            vec![&[1, 2], &[3, 4], &[5, 6]],
            None,
        ),
        (
            "the move would leave the mode",
            vec![G, B, R, G, B, R, G, B, ZOOM],
            // (G, B, R) twice and (G, B, Zoom): one down leaves at the start, one up at the end.
            vec![&[0, 1, 2], &[3, 4, 5], &[6, 7, 8]],
            None,
        ),
    ];
    for (name, presets, heads, problem) in cases {
        let fixture = parse("t.qxf", definition(&presets, &heads).as_bytes())
            .unwrap_or_else(|e| panic!("{name}: {e}"));
        let refused: Vec<_> = fixture
            .refused
            .iter()
            .map(|r| (r.mode.as_str(), r.problem.clone()))
            .collect();
        let expected: Vec<_> = problem.into_iter().map(|p| ("M", p)).collect();
        assert_eq!(refused, expected, "{name}");
    }
}

/// A mode of the definition above, read and kept.
fn kept(presets: &[&str], heads: &[&[u16]]) -> Mode {
    let fixture = parse("t.qxf", definition(presets, heads).as_bytes()).expect("reads");
    fixture
        .modes
        .into_iter()
        .find(|m| m.name == "M")
        .expect("M is kept")
}

// name, how the kept mode is changed, what `check` says. A saved mode in a show file
// gets the same check.
#[test]
fn a_built_mode_is_checked_as_a_read_one() {
    type Change = fn(&mut Mode);
    let cases: Vec<(&str, Change, Result<(), Problem>)> = vec![
        ("as read", |_| {}, Ok(())),
        (
            "a head names a channel past the end",
            |m| m.pixels[2][2] = 10,
            Err(Problem::HeadPastEnd {
                head: 2,
                channel: 10,
                channels: 10,
            }),
        ),
        (
            "ActsOn names a channel past the end",
            |m| m.channels[0].declared.acts_on = Some(10),
            Err(Problem::ActsOnPastEnd {
                channel: 10,
                channels: 10,
            }),
        ),
        (
            "a layout with spare places",
            |m| {
                m.layout = Some(Layout {
                    width: 2,
                    height: 2,
                })
            },
            Ok(()),
        ),
        (
            "a layout with too few places",
            |m| {
                m.layout = Some(Layout {
                    width: 2,
                    height: 1,
                })
            },
            Err(Problem::LayoutTooSmall {
                width: 2,
                height: 1,
                heads: 3,
            }),
        ),
        (
            "a layout of no places",
            |m| {
                m.layout = Some(Layout {
                    width: 0,
                    height: 3,
                })
            },
            Err(Problem::LayoutTooSmall {
                width: 0,
                height: 3,
                heads: 3,
            }),
        ),
        (
            "every cell starts one late",
            |m| m.pixels = vec![vec![1, 2, 3], vec![4, 5, 6], vec![7, 8, 9]],
            Err(Problem::CellsShifted { by: -1 }),
        ),
    ];
    for (name, change, expected) in cases {
        let mut mode = kept(
            &[R, G, B, R, G, B, R, G, B, ZOOM],
            &[&[0, 1, 2], &[3, 4, 5], &[6, 7, 8]],
        );
        change(&mut mode);
        assert_eq!(mode.check(), expected, "{name}");
    }
}

/// Every mode the shelf refuses for its cells: file, mode, how far off.
#[test]
fn the_shelf_has_three_modes_one_channel_off() {
    let shelf = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/qlcplus");
    let mut found = Vec::new();
    let mut files = 0;
    for maker in fs::read_dir(&shelf).expect("the shelf") {
        let maker = maker.expect("a maker").path();
        if !maker.is_dir() {
            continue;
        }
        for file in fs::read_dir(&maker).expect("a maker's files") {
            let path = file.expect("a file").path();
            if path.extension().is_none_or(|e| e != "qxf") {
                continue;
            }
            files += 1;
            let bytes = fs::read(&path).expect("readable");
            let name = path.file_name().unwrap().to_string_lossy().into_owned();
            let refused = match parse(&name, &bytes) {
                Ok(fixture) => fixture.refused,
                Err(error) => {
                    let Problem::NoModeKept(refused) = error.problem else {
                        continue;
                    };
                    refused
                }
            };
            for r in refused {
                if let Problem::CellsShifted { by } = r.problem {
                    found.push((name.clone(), r.mode, by));
                }
            }
        }
    }
    found.sort();
    let row = |file: &str, mode: &str, by: i8| (file.to_string(), mode.to_string(), by);
    assert_eq!(files, 1782, "the pinned shelf");
    assert_eq!(
        found,
        vec![
            row("Eurolite-LED-IP-PIX-Strobe-Frost.qxf", "33 Channel", -1),
            row(
                "Fun-Generation-PicoWash-40Z-Pixel-Quad-LED.qxf",
                "26 Channel",
                1
            ),
            row("Robe-Robin-800-LEDWash.qxf", "38 Channel #2", 1),
        ]
    );
}

// the problem, what it says
#[test]
fn a_cell_problem_says_how_far_off_and_which_way() {
    let cases = [
        (
            Problem::CellsShifted { by: -1 },
            "every cell starts 1 channel late",
        ),
        (
            Problem::CellsShifted { by: 1 },
            "every cell starts 1 channel early",
        ),
        (
            Problem::CellsShifted { by: 2 },
            "every cell starts 2 channels early",
        ),
        (
            Problem::LayoutTooSmall {
                width: 2,
                height: 1,
                heads: 3,
            },
            "the layout is 2 by 1, the mode has 3 heads",
        ),
    ];
    for (problem, said) in cases {
        assert_eq!(problem.to_string(), said);
    }
}
