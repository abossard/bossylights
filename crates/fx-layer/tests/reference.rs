//! The crate against the pictures and the clock of the mockup (`oracle/pictures.mjs`).

use fx_layer::{Cell, Desk, Follows, Order, Pace, Pictures, Range, Settings};
use serde_json::Value;

fn reference() -> Value {
    serde_json::from_str(include_str!("../reference/pictures.json")).expect("the reference is JSON")
}

fn number(of: &Value) -> f64 {
    of.as_f64().expect("a number")
}

fn cell(of: &Value) -> Cell {
    [0, 1, 2].map(|at| number(&of[at]) as u8)
}

fn cells(of: &Value) -> Vec<Cell> {
    of.as_array().expect("the cells").iter().map(cell).collect()
}

fn list(of: &Value) -> &[Value] {
    of.as_array().expect("a list")
}

fn settings(of: &Value) -> Settings {
    Settings {
        order: match of["order"].as_str() {
            Some("Loop") => Order::Loop,
            Some("Ping-pong") => Order::PingPong,
            Some("Once") => Order::Once,
            other => panic!("the order {other:?}"),
        },
        back: of["back"] == true,
        round: number(&of["round"]),
        hold: number(&of["hold"]),
        fade_in: number(&of["fadeIn"]),
        fade_out: number(&of["fadeOut"]),
        x: number(&of["x"]) as i32,
        y: number(&of["y"]) as i32,
        background: (!of["background"].is_null()).then(|| cell(&of["background"])),
        range: Range::default(),
    }
}

#[test]
fn each_setting_gives_the_pictures_of_the_mockup() {
    let reference = reference();
    let columns = number(&reference["columns"]) as usize;
    let mut changed = 0;
    for case in list(&reference["cases"]) {
        let settings = settings(&case["settings"]);
        let mut pictures = Pictures::default();
        let mut before = None;
        for (number_of, frame) in list(&case["frames"]).iter().enumerate() {
            let at = number(&frame["at"]);
            let passed = at - before.replace(at).unwrap_or(at);
            let live = cells(&frame["live"]);
            let wanted = cells(&frame["shown"]);
            let shown = pictures.next(&live, columns, &settings, (at, passed));
            let near = |(is, was): (&Cell, &Cell)| {
                is.iter().zip(was).all(|(is, was)| is.abs_diff(*was) <= 1)
            };
            assert!(
                shown.len() == wanted.len() && shown.iter().zip(&wanted).all(near),
                "frame {number_of} of {settings:?}: {shown:?} and not {wanted:?}"
            );
            changed += usize::from(live != wanted);
        }
    }
    assert!(changed > 200, "the settings change only {changed} pictures");
}

#[test]
fn the_light_stays_between_min_and_max_in_its_own_colour() {
    let cases = [
        ((0.0, 1.0), [[0, 0, 0], [200, 100, 0], [0, 0, 0]]),
        ((0.0, 0.5), [[0, 0, 0], [100, 50, 0], [0, 0, 0]]),
        ((0.2, 1.0), [[0, 0, 51], [211, 106, 0], [51, 26, 0]]),
        ((0.5, 0.5), [[0, 0, 128], [128, 64, 0], [128, 64, 0]]),
    ];
    for ((least, most), wanted) in cases {
        let range = Range {
            least,
            most,
            colour: [0, 0, 255],
        };
        let settings = Settings {
            range,
            ..Settings::default()
        };
        let mut pictures = Pictures::default();
        let shown = [[0, 0, 0], [200, 100, 0], [0, 0, 0]]
            .map(|live| pictures.next(&[live], 1, &settings, (0.0, 0.0))[0]);
        assert_eq!(shown, wanted, "from {least} to {most}");
    }
}

#[test]
fn random_shows_the_pictures_of_the_round_before() {
    let settings = Settings {
        order: Order::Random,
        round: 2.0,
        ..Settings::default()
    };
    let mut pictures = Pictures::default();
    let mut seen = std::collections::BTreeSet::new();
    for frame in 0..16 * 6_u8 {
        let round = frame / 16;
        let shown = pictures.next(&[[frame; 3]], 1, &settings, (f64::from(frame) / 8.0, 0.125));
        let [shown, ..] = shown[0];
        assert_eq!(
            shown / 16,
            round.saturating_sub(1),
            "frame {frame} shows {shown}"
        );
        seen.insert(shown);
    }
    assert!(seen.len() > 40, "only {} pictures came", seen.len());
}

#[test]
fn the_clock_of_a_script_goes_with_the_tempo_and_the_speed() {
    for clock in list(&reference()["clock"]) {
        let follows = match clock["per"].as_str() {
            Some("Beats") => Follows::Tempo,
            Some("Seconds") => Follows::Seconds,
            other => panic!("it follows {other:?}"),
        };
        let mut pace = Pace::default();
        for frame in list(&clock["at"]) {
            let [seconds, beat, bpm, speed, time, count, own] =
                [0, 1, 2, 3, 4, 5, 6].map(|at| number(&frame[at]));
            let is = pace.next(Desk { seconds, beat, bpm }, speed, follows);
            for (is, wanted) in [(is.seconds, time), (is.count, count), (is.beat, own)] {
                assert!(
                    (is - wanted).abs() < 1e-6,
                    "{follows:?} at {seconds} s: {is} and not {wanted}"
                );
            }
        }
    }
}
