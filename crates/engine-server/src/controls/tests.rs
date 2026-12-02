use super::cells;
use engine_core::ChannelNumbers;
use fixture_library::{Byte, Channel, Function, Layout, Mode, parse};
use std::path::{Path, PathBuf};
use wire::{Axis, Cell, Control, ControlValue};

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn mode(file: &str, name: &str) -> Mode {
    let bytes = std::fs::read(root().join(file)).expect("the fixture file reads");
    let fixture = parse(file, &bytes).expect("the fixture parses");
    fixture
        .modes
        .into_iter()
        .find(|m| m.name == name)
        .expect("the mode is in the file")
}

fn at(c: ChannelNumbers) -> String {
    if c.universe == 1 {
        c.address.to_string()
    } else {
        format!("{}.{}", c.universe, c.address)
    }
}

fn value(v: ControlValue) -> String {
    match v {
        ControlValue::Byte { channel } => at(channel),
        ControlValue::Word { coarse, fine } => format!("{}+{}", at(coarse), at(fine)),
    }
}

fn axis(a: &Axis) -> String {
    format!(
        "{} {}-{} beyond {}",
        value(a.value),
        a.travel.low,
        a.travel.high,
        a.beyond.len()
    )
}

fn guard(guarded: bool) -> &'static str {
    if guarded { " guarded" } else { "" }
}

/// One line per run of cells: who, count and stride, then each control in short.
fn lines(cells: &[Cell]) -> Vec<String> {
    cells
        .iter()
        .map(|cell| {
            let who = cell.cell.map_or("own".into(), |c| format!("cell {c}"));
            let controls: Vec<String> = cell
                .controls
                .iter()
                .map(|control| match control {
                    Control::Colour { parts } => {
                        let parts: Vec<String> = parts
                            .iter()
                            .map(|p| format!("{} {}", p.label, value(p.value)))
                            .collect();
                        format!("Colour [{}]", parts.join(", "))
                    }
                    Control::Position { pan, tilt, .. } => {
                        format!("Position pan {} tilt {}", axis(pan), axis(tilt))
                    }
                    Control::Choice {
                        label,
                        value: v,
                        guarded,
                        choices,
                    } => format!(
                        "Choice {label} {} ({}){}",
                        value(*v),
                        choices.len(),
                        guard(*guarded)
                    ),
                    Control::Level {
                        label,
                        value: v,
                        guarded,
                        ..
                    } => format!("Level {label} {}{}", value(*v), guard(*guarded)),
                })
                .collect();
            format!(
                "{who} x{} /{}: {}",
                cell.count,
                cell.stride,
                controls.join("; ")
            )
        })
        .collect()
}

fn answer(mode: &Mode, first: u32, universes: u32) -> Vec<String> {
    let lowered = rig::channels::lower(mode, first, universes * 512).expect("it fits");
    lines(&cells(mode, &lowered).expect("every channel has numbers"))
}

/// Expected answers: the maker's DMX charts, as the `.qxf` files in
/// `research/rig-viz/fixtures` write them.
#[test]
fn the_controls_of_the_owners_fixtures_follow_their_charts() {
    let eurolite = "research/rig-viz/fixtures/Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf";
    let hazer = "research/rig-viz/fixtures/Stairville/Stairville-Hz-200-DMX.qxf";
    let cases: [(&str, &str, &[&str]); 2] = [
        (
            eurolite,
            "7 Channel",
            // #393 slice 1 turns this into one colour of five parts: Cold white 5 joins it
            &[
                "own x1 /0: Colour [Red 1, Green 2, Blue 3, Warm white 4]; Choice Strobe 6 (2) guarded; Level Cold white 5; Level Frost 7 guarded",
            ],
        ),
        (
            hazer,
            "Default",
            // each one range over every byte: faders
            &["own x1 /0: Level Haze 1 guarded; Level Fan Speed 2 guarded"],
        ),
    ];
    for (file, name, expected) in cases {
        assert_eq!(answer(&mode(file, name), 0, 1), expected, "{file} {name}");
    }
}

/// A strip as `PatchStrip` makes it: one cell per pixel, red, green and blue.
fn strip(pixels: u16) -> Mode {
    let channel = |function: Function| {
        let mut channel = Channel {
            name: format!("{function:?}"),
            function: function.clone(),
            declared: Default::default(),
            byte: Byte::Coarse,
            default: None,
            direction: None,
            ranges: vec![],
        };
        channel.declared.colour = Some(function);
        channel
    };
    Mode {
        name: format!("{pixels} pixels"),
        channels: (0..pixels)
            .flat_map(|_| [Function::Red, Function::Green, Function::Blue].map(channel))
            .collect(),
        pixels: (0..pixels).map(|p| (p * 3..p * 3 + 3).collect()).collect(),
        beams: vec![],
        layout: Some(Layout {
            width: pixels,
            height: 1,
        }),
        degrees: None,
    }
}

/// Expected answers, hand-worked: 170 pixels of 3 channels fill 510 of 512 addresses, and a
/// strip takes the channels that follow, over the end of a universe.
#[test]
fn neighbours_that_differ_only_in_their_addresses_are_one_run_in_one_universe() {
    let cases: [(u16, u32, &[&str]); 3] = [
        (170, 0, &["cell 0 x170 /3: Colour [Red 1, Green 2, Blue 3]"]),
        (
            200,
            0,
            &[
                "cell 0 x170 /3: Colour [Red 1, Green 2, Blue 3]",
                // a strip runs on over the end of a universe: pixel 170 is in both
                "cell 170 x1 /0: Colour [Red 511, Green 512, Blue 2.1]",
                "cell 171 x29 /3: Colour [Red 2.2, Green 2.3, Blue 2.4]",
            ],
        ),
        // from 508: pixel 1 runs over the end of universe 1, pixel 2 starts in universe 2
        (
            3,
            507,
            &[
                "cell 0 x1 /0: Colour [Red 508, Green 509, Blue 510]",
                "cell 1 x1 /0: Colour [Red 511, Green 512, Blue 2.1]",
                "cell 2 x1 /0: Colour [Red 2.2, Green 2.3, Blue 2.4]",
            ],
        ),
    ];
    for (pixels, first, expected) in cases {
        assert_eq!(
            answer(&strip(pixels), first, 2),
            expected,
            "{pixels} at {first}"
        );
    }
}
