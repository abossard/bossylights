//! The rows of values: a new row takes away each older one that it covers and each place inside its own,
//! and a row that loses a place keeps the values of its other places.
//!
//! A row in words is `f1.2 g1: red`: its places, then its value. `f1` is fixture 1, `f1.2` its head 2,
//! `g1` group 1 and `g0` all. `red to blue` is a spread. ` | ` stands between 2 rows.

use engine_core::{Control, ControlSet};
use serde_json::{Value, json};
use show::{Kind, Of, Ref, Row, Values, What};

/// The parts of the colour: White, Cold white, Warm white and Amber.
fn parts() -> ControlSet {
    (7..=10).filter_map(Control::new).collect()
}

fn read<T: serde::de::DeserializeOwned>(value: Value) -> T {
    let text = value.to_string();
    serde_json::from_value(value).unwrap_or_else(|why| panic!("{text}: {why}"))
}

fn place(text: &str) -> Ref {
    let (kind, number) = text.split_at(1);
    let kind = match kind {
        "f" => "Fixture",
        "g" => "Group",
        _ => panic!("no place {text}"),
    };
    let (id, part) = number.split_once('.').unwrap_or((number, ""));
    let mut place = json!({"kind": kind, "id": id.parse::<u32>().unwrap()});
    if let Ok(part) = part.parse::<u32>() {
        place["part"] = json!(part);
    }
    read(place)
}

/// The places in a place. Fixture 1 has its own light and 2 heads. Group 1 has fixture 3 before fixture
/// 2 on its grid. Group 0 has the fixtures 1 to 4.
fn inside(of: Ref) -> Vec<Ref> {
    let places: &[&str] = match (of.kind, of.id, of.part) {
        (Kind::Fixture, 1, None) => &["f1.0", "f1.1", "f1.2"],
        (Kind::Group, 0, None) => &["f1", "f2", "f3", "f4"],
        (Kind::Group, 1, None) => &["f3", "f2"],
        _ => &[],
    };
    places.iter().copied().map(place).collect()
}

fn what(name: &str) -> Value {
    let colour = |red: u8, green: u8, blue: u8| json!({"Colour": {"red": red, "green": green, "blue": blue}});
    let amount = |of: Value, at: u8| json!({"Amount": {"of": of, "at": at}});
    let choice = |of: Value, is: Value| json!({"Choice": {"of": of, "is": is}});
    let raw = |channel: u16| json!({"Raw": {"channel": channel, "value": 9}});
    let pan = |pan: u16| json!({"Position": {"Angles": {"pan": pan, "tilt": 100}}});
    let line = |number: u8| json!({"Control": number});
    match name {
        "red" => colour(100, 0, 0),
        "green" => colour(0, 100, 0),
        "blue" => colour(0, 0, 100),
        "purple" => colour(50, 0, 50),
        "full" => amount(json!("Intensity"), 100),
        "dim" => amount(json!("Intensity"), 10),
        "white" => amount(line(7), 50),
        "zoom" => amount(line(18), 50),
        "strobe" => amount(line(25), 50),
        "pulse" => choice(line(25), json!({"Flash": {"kind": "Pulse"}})),
        "off" => choice(line(25), json!("Open")),
        "wheel1" => choice(json!({"Gobo": 1}), json!({"Gobo": {"slot": 3}})),
        "wheel2" => choice(json!({"Gobo": 2}), json!({"Gobo": {"slot": 3}})),
        "raw5" => raw(5),
        "raw6" => raw(6),
        "pan180" => pan(180),
        "pan240" => pan(240),
        "pan300" => pan(300),
        "pan360" => pan(360),
        "no colour" => json!({"Release": "Colour"}),
        "no intensity" => json!({"Release": "Intensity"}),
        "palette" => json!({"Palette": 1}),
        _ => panic!("no value {name}"),
    }
}

fn values(text: &str) -> Values {
    let row = |row: &str| {
        let (on, value) = row.split_once(": ").unwrap();
        let on: Vec<Ref> = on.split(' ').map(place).collect();
        let (first, last) = value.split_once(" to ").unwrap_or((value, ""));
        let mut row = json!({"on": on, "what": what(first)});
        if !last.is_empty() {
            row["to"] = what(last);
        }
        row
    };
    let rows = text.split(" | ").filter(|row| !row.is_empty());
    read(json!({"rows": rows.map(row).collect::<Vec<_>>()}))
}

#[test]
fn a_new_row_goes_last_and_takes_away_each_older_one_that_it_covers() {
    // (the rows, the new ones, the rows after)
    let cases = [
        ("", "f1: red", "f1: red"),
        ("f1: red | f2: blue", "f1: green", "f2: blue | f1: green"),
        ("f1: red", "f1: red", "f1: red"),
        ("f1: full | f1: red", "f1: dim", "f1: red | f1: dim"),
        // a part of a group, a group over its fixture, and all
        ("g1: red", "f3: blue", "g1: red | f3: blue"),
        ("f3: blue | f1: red", "g1: green", "f1: red | g1: green"),
        ("g1: red", "f2 f3: blue", "f2 f3: blue"),
        ("g1: red | f1.2: blue", "g0: green", "g0: green"),
        ("g0: red", "g1 f1 f4: green", "g1 f1 f4: green"),
        // a head and its fixture
        ("f1: red", "f1.1: blue", "f1: red | f1.1: blue"),
        ("f1.1: red | f1.2: red", "f1: blue", "f1: blue"),
        ("f1: red", "f1.0 f1.1 f1.2: blue", "f1.0 f1.1 f1.2: blue"),
        // a row with 2 fixtures stays whole while one of them needs it
        ("f1 f2: red", "f1: blue", "f1 f2: red | f1: blue"),
        // a place inside the new one goes out, because it would have priority over it
        ("f1 f2: red", "g1: blue", "f1: red | g1: blue"),
        ("f1.1 f2: red", "f1: blue", "f2: red | f1: blue"),
        (
            "f1 f2 f4: pan180 to pan300",
            "g1: pan360",
            "f1: pan180 | f4: pan300 | g1: pan360",
        ),
        // 2 rows cover it only together: nothing changes at the light, so it can stay
        (
            "g1: red",
            "f2: blue | f3: blue",
            "g1: red | f2: blue | f3: blue",
        ),
        // 3 rows in 1 step
        (
            "f1: red | f2: full",
            "f1: blue | g0: green | f1: white",
            "f2: full | g0: green | f1: white",
        ),
        // a colour is complete: it takes away its parts, and not the zoom. A later part stays on it
        ("f1: white | f1: zoom", "f1: red", "f1: zoom | f1: red"),
        ("f1: red", "f1: white", "f1: red | f1: white"),
        ("g1: white", "f2: red", "g1: white | f2: red"),
        // an amount and a choice of 1 control, each wheel and each channel
        ("f1: strobe", "f1: pulse", "f1: pulse"),
        ("f1: pulse", "f1: off", "f1: off"),
        ("f1: wheel1", "f1: wheel2", "f1: wheel1 | f1: wheel2"),
        ("f1: raw5 | f1: raw6", "f1: raw5", "f1: raw6 | f1: raw5"),
        ("f1: raw5", "f1: red", "f1: raw5 | f1: red"),
        // a spread
        ("g1: red to blue", "f2 f3: red", "f2 f3: red"),
        ("g1: red", "f3 f2: red to blue", "f3 f2: red to blue"),
    ];
    for (before, new, after) in cases {
        let mut rows = values(before);
        rows.put(values(new), &inside, parts(), &|_| None);
        assert_eq!(rows, values(after), "{before} + {new}");
    }
}

#[test]
fn a_cue_has_the_values_of_the_cues_before_it() {
    // the palette has a colour and an intensity
    let expand = |row: &Row| {
        if !matches!(row.what, What::Palette(_)) {
            return vec![row.clone()];
        }
        ["green", "full"]
            .map(|name| Row {
                what: read(what(name)),
                ..row.clone()
            })
            .into()
    };
    // the values of Cue 1, 2 and 3, and what Cue 2 and Cue 3 show
    let cases = [
        // a value stays on until a later cue changes it
        (
            ["f1: red", "f2: dim", "f1: blue"],
            ["f1: red | f2: dim", "f2: dim | f1: blue"],
        ),
        // the later cue wins on each place where it sets the thing, also through a group
        (["f2: red", "g1: blue", ""], ["g1: blue", "g1: blue"]),
        (
            ["g0: red", "f2: blue", "g1: green"],
            ["f1 f3 f4: red | f2: blue", "f1 f4: red | g1: green"],
        ),
        // a release ends one thing, and the rest stays
        (
            ["f1: red | f1: dim", "f1: no colour", "f1: no intensity"],
            ["f1: dim", ""],
        ),
        // a palette gives way only with what the later cue sets
        (
            ["f2: palette", "f2: dim", "f2: no colour"],
            ["f2: green | f2: dim", "f2: dim"],
        ),
        (
            ["f2: red", "f2: palette", ""],
            ["f2: palette", "f2: palette"],
        ),
    ];
    for (cues, after) in cases {
        let mut shows = values(cues[0]);
        for (cue, after) in cues[1..].iter().zip(after) {
            shows.track(&values(cue), &inside, parts(), &expand);
            assert_eq!(shows, values(after), "{cues:?}");
        }
    }
}

#[test]
fn a_place_that_goes_out_of_a_row_leaves_the_light_of_the_others() {
    let spread = "f1 f2 f3 f4: pan180 to pan360";
    // (the rows, the places that go, the properties, the rows after)
    let cases = [
        ("f1: red | f2: red", "f1", json!(null), "f2: red"),
        ("f1: red", "f2", json!(null), "f1: red"),
        // the row stays at its place in the order
        (
            "g1: red | f1: red",
            "f2",
            json!(["Colour"]),
            "f3: red | f1: red",
        ),
        ("g0: red", "g1", json!(null), "f1 f4: red"),
        ("g0: red", "f1.1", json!(null), "f1.0 f1.2 f2 f3 f4: red"),
        ("f1: red", "f1.1", json!(null), "f1.0 f1.2: red"),
        ("f1.1: red | f1: full", "f1", json!(null), ""),
        ("f1 f2: red", "f1 f2", json!(null), ""),
        // only these properties, and with none named each one
        (
            "g1: full | g1: red",
            "f3",
            json!(["Intensity"]),
            "f2: full | g1: red",
        ),
        (
            "g1: full | g1: red | f1: red",
            "f3",
            json!(null),
            "f2: full | f2: red | f1: red",
        ),
        (
            "f1: pulse | f1: wheel2 | f1: raw5",
            "f1",
            json!([{"Control": 25}, {"Raw": 5}]),
            "f1: wheel2",
        ),
        (
            "f1: wheel1 | f1: wheel2",
            "f1",
            json!([{"Gobo": 2}]),
            "f1: wheel1",
        ),
        // no place is all of them
        ("f1: full | g0: red", "", json!(null), ""),
        ("f1: full | g0: red", "", json!(["Colour"]), "f1: full"),
        // each other place of a spread keeps the value that it has
        (
            spread,
            "f2",
            json!(null),
            "f1: pan180 | f3: pan300 | f4: pan360",
        ),
        (
            "f1 f2 f3: red to blue",
            "f1",
            json!(null),
            "f2: purple | f3: blue",
        ),
        (spread, "f1", json!(["Colour"]), spread),
    ];
    for (before, on, of, after) in cases {
        let mut rows = values(before);
        let places: Vec<Ref> = on.split_whitespace().map(place).collect();
        let named: Option<Vec<Of>> = read(of.clone());
        rows.take_out(&places, named.as_deref(), &inside);
        assert_eq!(rows, values(after), "{before} without {on} {of}");
    }
}

/// An FX in words is `7 g1 -f2: Colour`: its key, its places, those that it leaves out, and what it drives, `off`
/// or `stored`. The stored FX drives the colour.
fn fx(text: &str) -> Values {
    let row = |row: &str| {
        let (on, drives) = row.split_once(": ").unwrap();
        let mut words = on.split(' ');
        let key: u32 = words.next().unwrap().parse().unwrap();
        let (without, on): (Vec<_>, Vec<_>) = words.partition(|word| word.starts_with('-'));
        let on: Vec<Ref> = on.into_iter().map(place).collect();
        let without: Vec<Ref> = without.iter().map(|word| place(&word[1..])).collect();
        let fx = match drives {
            "off" => json!("Off"),
            "stored" => json!({"Stored": 3}),
            _ => json!({"Own": own_fx(drives)}),
        };
        json!({"key": key, "on": on, "without": without, "fx": fx})
    };
    let rows = text.split(" | ").filter(|row| !row.is_empty());
    read(json!({"fx": rows.map(row).collect::<Vec<_>>()}))
}

fn own_fx(drives: &str) -> Value {
    json!({"layers": [{"key": 1, "draws": {"Script": "shapewave.js"}}], "drives": [drives], "white": "Rgbw"})
}

#[test]
fn an_fx_is_1_value_of_its_places_and_keeps_its_picture() {
    // (the FX, the new FX or the new colour, the FX after)
    let cases = [
        ("", "0 g1: Colour", "1 g1: Colour"),
        // the same places: it goes on
        ("4 g1: Colour", "0 g1: Intensity", "4 g1: Intensity"),
        ("4 g1: Colour", "0 f2 f3: off", "4 f2 f3: off"),
        (
            "4 f2: Colour | 6 f3: Colour",
            "0 g0: Colour",
            "4 g0: Colour",
        ),
        // a part of its places: both stay, and the later one counts
        (
            "4 g1: Colour",
            "0 f2: Intensity",
            "4 g1: Colour | 5 f2: Intensity",
        ),
        // a new colour takes the place of an FX that drives the colour, and of no other one
        (
            "4 g1: Colour | 5 f1: Intensity",
            "g0: red",
            "5 f1: Intensity",
        ),
        ("4 g1: stored", "g1: red", ""),
        ("4 g1: off", "g1: red", "4 g1: off"),
        ("4 g1: Colour", "g1: full", "4 g1: Colour"),
        ("4 g1: Colour", "f2: red", "4 g1 -f2: Colour"),
        ("4 g1 -f2: Colour", "f3: red", ""),
        ("4 g1 -f2: Colour", "f2: red", "4 g1 -f2: Colour"),
    ];
    let stored = |id| (id == 3).then(|| read(own_fx("Colour")));
    for (before, new, after) in cases {
        let mut now = fx(before);
        let is_fx = new.starts_with('0');
        now.put(
            if is_fx { fx(new) } else { values(new) },
            &inside,
            parts(),
            &stored,
        );
        assert_eq!(now.fx, fx(after).fx, "{before} + {new}");
    }
    // (the FX, the places that go, the properties, the FX after)
    let cases = [
        ("4 g1: Colour", "f2", json!(null), "4 g1 -f2: Colour"),
        ("4 g1: Colour", "g1", json!("FX"), ""),
        ("4 g1: Colour", "", json!(null), ""),
        ("4 g1: Colour", "g1", json!(["Colour"]), "4 g1: Colour"),
        ("4 g1: Colour", "f1", json!(null), "4 g1: Colour"),
    ];
    for (before, on, of, after) in cases {
        let mut now = fx(before);
        let places: Vec<Ref> = on.split_whitespace().map(place).collect();
        if of == "FX" {
            now.take_fx_out(&places, &inside);
        } else {
            let named: Option<Vec<Of>> = read(of.clone());
            now.take_out(&places, named.as_deref(), &inside);
        }
        assert_eq!(now.fx, fx(after).fx, "{before} without {on} {of}");
    }
}

/// A field with its default is not written, and a field that the form does not have is refused.
#[test]
fn values_have_one_form_in_a_message() {
    let strobe = json!({"kind": "Fixture", "id": 5});
    let head = json!({"kind": "Fixture", "id": 6, "part": 3});
    let group = json!({"kind": "Group", "id": 1});
    let gobo = json!({"Gobo": {"picture": "Others/gobo00027.svg", "slot": 5}});
    let random = json!({"Flash": {"kind": "Strobe", "random": true}});
    let good = json!({"rows": [
        {"on": [strobe, head], "what": what("full"), "to": what("dim")},
        {"on": [group], "what": {"Colour": {"red": 100, "green": 0, "blue": 12.5}}},
        {"on": [group], "what": what("pan180"), "to": what("pan360")},
        {"on": [strobe], "what": {"Choice": {"of": {"Control": 25}, "is": random, "amount": 50}}},
        {"on": [strobe], "what": {"Choice": {"of": {"Control": 23}, "is": {"Prism": {"faces": 3}}}}},
        {"on": [strobe], "what": {"Choice": {"of": {"Control": 24}, "is": {"Named": "Linear"}}}},
        {"on": [strobe], "what": {"Choice": {"of": {"Gobo": 2}, "is": gobo}}},
        {"on": [strobe], "what": what("off")},
        {"on": [strobe], "what": {"Palette": 4}},
        {"on": [], "what": what("raw5")},
    ]});
    assert_eq!(json!(read::<Values>(good.clone())), good);
    assert_eq!(json!(read::<Values>(json!({}))), json!({"rows": []}));
    let on = json!([strobe]);
    for wrong in [
        json!({"rows": [], "fan": []}),
        json!({"rows": [], "fx": [{"on": on, "fx": "On"}]}),
        json!({"rows": [{"on": on, "what": what("red"), "fan": 10}]}),
        json!({"rows": [{"on": on}]}),
        json!({"rows": [{"on": on, "what": {"Amount": {"of": "Intensity", "at": -1}}}]}),
        json!({"rows": [{"on": on, "what": {"Amount": {"of": {"Control": 33}, "at": 1}}}]}),
        json!({"rows": [{"on": on, "what": {"Choice": {"of": {"Gobo": 4}, "is": "Open"}}}]}),
    ] {
        assert!(
            serde_json::from_value::<Values>(wrong.clone()).is_err(),
            "{wrong}"
        );
    }
}
