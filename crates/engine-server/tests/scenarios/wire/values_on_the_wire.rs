//! The values over the API, on the garage rig and a fake DMX USB Pro on universe 1: Mover 1 at 1:1, Haze 2,
//! UV wash 3, Ball 4, Strobe 5 at 1:81 and the matrix lines 6 to 9 in the universes 2 to 5. A client that
//! watches `choices` gets the controls of the selected fixtures by name and picture, and a new message
//! when one of them changes. Each name, picture and range is by hand from the fixture file.

use crate::wire_common as common;

use common::{
    FRAME_TIME, Heard, Socket, Wire, advance, answer, command, connect, holds, message,
    open_virtual, send,
};
use engine_core::{ShowFile, Universes};
use engine_server::Virtual;
use serde_json::{Value, json};
use std::path::Path;
use std::sync::{Arc, Mutex};

const HERO: &str = "Hero Spot Wash 140 2in1 RGBW+W";

/// The garage rig and its adapter. The library has the types of the Mover, the Strobe and the Focus
/// Spot 4Z.
async fn garage() -> (Socket, Wire) {
    let here = Path::new(env!("CARGO_MANIFEST_DIR"));
    let definitions = common::new_folder("values");
    for (from, file) in [
        (
            "../../fixtures/qlcplus/Varytec",
            "Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf",
        ),
        (
            "../../fixtures/qlcplus/Eurolite",
            "Eurolite-LED-IP-PIX-Strobe-Frost.qxf",
        ),
        ("../rig/tests/definitions", "American-DJ-Focus-Spot-4Z.qxf"),
    ] {
        std::fs::copy(here.join(from).join(file), definitions.join(file)).unwrap();
    }
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let opens = open_virtual(Some(Arc::clone(&heard)));
    let (engine, mut sender, clock) =
        Virtual::start_with(Universes::new(5).unwrap(), opens).unwrap();
    let show = here.join("../../e2e/garage.bossylights");
    let opened = engine_server::show::open(&show, &mut sender).unwrap();
    assert_eq!(opened, ShowFile::Kept);
    let address = common::serve_virtual(engine, sender, clock, Some(definitions)).await;
    let mut socket = connect(address).await;
    let output = json!({"SetOutput": {
        "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}}, "universes": [1], "rate": null,
    }});
    done(&mut socket, output).await;
    (socket, Wire { address, heard })
}

/// Sends `sent` until the library is read. Its answer, which is no refusal.
async fn done(socket: &mut Socket, sent: Value) -> Value {
    loop {
        let reply = command(socket, sent.clone()).await;
        if reply != json!({"Refused": {"reason": "NoSuchFixture"}}) {
            assert!(reply.get("Refused").is_none(), "{sent}: {reply}");
            return reply;
        }
        tokio::task::yield_now().await;
    }
}

/// Holds `value` on the fixture `fixture` in the programmer.
async fn hold(socket: &mut Socket, fixture: u16, value: Value) {
    let target = json!({"Fixture": {"fixture": fixture}});
    done(
        socket,
        json!({"SetProperty": {"target": target, "value": value}}),
    )
    .await;
}

/// Each frame that the adapter got since the last call, without the raw channel 500: it has the new
/// value `mark` in the last one, so none of them is still on its way.
async fn frames(socket: &mut Socket, wire: &Wire, mark: u8) -> Vec<Vec<u8>> {
    let raw = json!({"channel": {"universe": 1, "address": 500}, "value": mark});
    done(socket, json!({"SetChannel": raw})).await;
    advance(wire.address, 4 * FRAME_TIME).await;
    wire.until(|c| c[499] == mark).await;
    let heard = std::mem::take(&mut *wire.heard.lock().unwrap());
    heard.iter().map(|c| c[..499].to_vec()).collect()
}

fn fixture(id: u32) -> Value {
    json!({"kind": "Fixture", "id": id})
}

/// The head `part` of a fixture, or the place `part` of a group.
fn part(of: &Value, part: u32) -> Value {
    let mut of = of.clone();
    of["part"] = json!(part);
    of
}

/// All fixtures.
fn all() -> Value {
    json!({"kind": "Group", "id": 0})
}

fn lost(on: &Value, row: usize, why: Value) -> Value {
    json!({"on": on, "row": row, "why": why})
}

/// Watches `topics` and nothing else: the first message of each one, in their order. A message can come
/// before the answer to `Watch`.
async fn watched(previews: &mut Socket, kind: &str, topics: &[Value]) -> Vec<Value> {
    send(previews, &json!({"Watch": {"topics": topics}})).await;
    let (mut taken, mut seen) = (false, vec![Value::Null; topics.len()]);
    while !taken || seen.contains(&Value::Null) {
        let mut next = message(previews).await;
        assert!(next.get("Refused").is_none(), "{topics:?}: {next}");
        taken |= next == "Accepted";
        let at = topics
            .iter()
            .position(|topic| next[kind]["id"] == topic["id"]);
        if let Some(at) = at {
            seen[at] = next[kind].take();
        }
    }
    seen
}

fn choices(id: u32, of: &[Value]) -> Value {
    json!({"id": id, "choices": of})
}

/// The control `of` of the message `seen`, or the test stops.
fn control<'a>(seen: &'a Value, of: &Value) -> &'a Value {
    let mut controls = seen["controls"].as_array().unwrap().iter();
    controls
        .find(|control| control["of"] == *of)
        .unwrap_or_else(|| panic!("no {of}: {seen}"))
}

/// Each control of `seen` in its order: what it sets, its name, its group, and how many of the
/// fixtures have it.
fn named(seen: &Value) -> Vec<Value> {
    let controls = seen["controls"].as_array().unwrap().iter();
    controls
        .map(|c| json!([c["of"], c["name"], c["group"], c["has"], c["from"]]))
        .collect()
}

/// Reads the messages of the only topic up to the first one that is `wanted`. Each message is other than
/// the one before it, `last`.
async fn until_choices(previews: &mut Socket, last: &mut Value, wanted: impl Fn(&Value) -> bool) {
    loop {
        let seen = message(previews).await["Choices"].take();
        assert_ne!(seen, *last, "the same message again");
        *last = seen;
        if wanted(last) {
            return;
        }
    }
}

/// [`until_choices`], where the control `of` has `wanted`.
async fn until_control(previews: &mut Socket, last: &mut Value, of: &Value, wanted: &Value) {
    until_choices(previews, last, |seen| holds(control(seen, of), wanted)).await;
}

/// A range that a press selects: `is` of the control `of`.
fn picks(of: &Value, is: Value) -> Value {
    json!({"Choice": {"of": of, "is": is}})
}

/// The panel is 4 x 2 pixels, and the last fixture has 4 flashes. A part that is not there is lost, and a
/// control that only some of the fixtures have says how many.
// proves: f-programmer
#[tokio::test(flavor = "multi_thread")]
async fn a_client_gets_the_controls_of_the_selected_fixtures_by_name_and_picture() {
    let (mut socket, wire) = garage().await;
    let mut previews = connect(wire.address).await;
    let (s, p) = (&mut socket, &mut previews);
    let panel = json!({"PatchPanel": {
        "name": "Panel", "panel": {"columns": 4, "rows": 2, "color": "Rgb"},
        "at": {"universe": 1, "address": 121}, "quantity": 1,
    }});
    let spot = json!({"Patch": {
        "name": "Spot", "maker": "American DJ", "model": "Focus Spot 4Z", "mode": "16 Channel",
        "at": {"universe": 1, "address": 161},
    }});
    for (number, patch) in [(10, panel), (11, spot)] {
        assert_eq!(
            done(s, patch).await,
            json!({"Patched": {"fixture": number}})
        );
    }
    let before = frames(s, &wire, 1).await;
    let dark = before.last().unwrap();

    let (intensity, colour) = (json!("Intensity"), json!("Colour"));
    let line = |number: u8| json!({"Control": number});
    let wheel = |number: u8| json!({"Gobo": number});
    let raw = |channel: u16| json!({"Raw": channel});
    let light = |has: u8, from: u8| {
        [
            json!([intensity, "Intensity", "Intensity", has, from]),
            json!([colour, "Colour", "Colour", has, from]),
        ]
    };
    let [bright, coloured] = light(1, 1);
    let of_the_mover = |from: u8| {
        [
            json!(["Position", "Position", "Position", 1, from]),
            json!([line(7), "White", "Colour", 1, from]),
            json!([line(19), "Focus", "Beam", 1, from]),
            json!([line(23), "Prism", "Beam", 1, from]),
            json!([
                line(25),
                if from == 1 { "Spot: strobe" } else { "Strobe" },
                "Intensity",
                from,
                from
            ]),
            json!([wheel(1), "Static gobo", "Beam", 1, from]),
            json!([wheel(2), "Gobo wheel", "Beam", 1, from]),
        ]
    };
    let [position, white, focus, prism, strobe, gobo, second] = of_the_mover(1);
    let mover = [
        bright.clone(),
        coloured.clone(),
        position,
        white.clone(),
        focus,
        prism,
        strobe,
        json!([line(25), "Wash: strobe", "Intensity", 1, 1]),
        gobo,
        second,
        json!([raw(5), "Pan/tilt speed", "Position", 1, 1]),
        json!([raw(8), "Colour wheel", "Colour", 1, 1]),
        json!([raw(11), "Gobo rotation", "Beam", 1, 1]),
        json!([raw(20), "Colour temperature", "Colour", 1, 1]),
        json!([raw(21), "Colour macro", "Colour", 1, 1]),
        json!([raw(22), "Colour sequences", "Colour", 1, 1]),
        json!([raw(23), "Automatic shows & reset", "Other", 1, 1]),
    ];
    let [both_bright, both_coloured] = light(2, 2);
    let [position, one_white, focus, prism, strobe, gobo, second] = of_the_mover(2);
    let mover_and_strobe = [
        both_bright,
        both_coloured,
        position,
        one_white,
        json!([line(8), "Cold white", "Colour", 1, 2]),
        json!([line(9), "Warm white", "Colour", 1, 2]),
        focus,
        prism,
        strobe,
        gobo,
        second,
    ];
    // the file calls the range of its frost an effect, so no line of the configuration has the channel
    let of_the_strobe = [
        bright.clone(),
        coloured.clone(),
        json!([line(8), "Cold white", "Colour", 1, 1]),
        json!([line(9), "Warm white", "Colour", 1, 1]),
        json!([line(25), "Strobe", "Intensity", 1, 1]),
        json!([raw(7), "Frost", "Other", 1, 1]),
    ];
    let hazer = [
        json!([raw(1), "Haze", "Other", 1, 1]),
        json!([raw(2), "Fan speed", "Other", 1, 1]),
    ];
    let pixel = part(&fixture(10), 1 + 1024 + 2);
    let no_pixel = part(&fixture(10), 1 + 2 * 1024);

    // (what is selected, each control, what is lost)
    let cases = [
        (vec![fixture(1)], mover.to_vec(), json!([])),
        (
            vec![fixture(1), fixture(5)],
            mover_and_strobe.to_vec(),
            json!([]),
        ),
        (vec![fixture(5)], of_the_strobe.to_vec(), json!([])),
        // it has no intensity and no colour
        (vec![fixture(2)], hazer.to_vec(), json!([])),
        // 1 control for all 80 pixels
        (
            vec![fixture(6)],
            vec![bright.clone(), coloured.clone(), white],
            json!([]),
        ),
        (
            vec![fixture(10)],
            vec![bright.clone(), coloured.clone()],
            json!([]),
        ),
        (vec![pixel], vec![bright, coloured], json!([])),
        (
            vec![no_pixel.clone()],
            vec![],
            json!([lost(&no_pixel, 0, json!("NoPart"))]),
        ),
        (vec![], vec![], json!([])),
    ];
    for ((on, wanted, gone), id) in cases.iter().zip(1..) {
        let seen = watched(p, "Choices", &[choices(id, on)]).await;
        assert_eq!(named(&seen[0]), *wanted, "{on:?}");
        assert_eq!(seen[0]["lost"], *gone, "{on:?}");
    }

    // several topics at once: all fixtures, 1 type, and 2 types with different flashes
    let topics = [
        choices(20, &[all()]),
        choices(21, &[fixture(1)]),
        choices(22, &[fixture(11)]),
        choices(23, &[fixture(1), fixture(11)]),
    ];
    let seen = watched(p, "Choices", &topics).await;
    let [everything, mover, spot, movers] = seen.as_slice() else {
        panic!("{seen:?}")
    };
    // the haze machine has no intensity, and it and the UV wash have no colour
    for (of, has) in [(&intensity, 10), (&colour, 9), (&json!("Position"), 3)] {
        let wanted = json!({"has": has, "from": 10});
        assert!(
            holds(control(everything, of), &wanted),
            "{of}: {everything}"
        );
    }

    let full = json!({"unit": "%", "most": 100, "ranges": []});
    assert!(holds(control(mover, &intensity), &full), "{mover}");
    // 2 types: the longest travel
    for (of, pan, tilt) in [(mover, 540, 190), (movers, 630, 270)] {
        let travel = json!({"unit": "degrees", "travel": {"pan": pan, "tilt": tilt}});
        assert!(holds(control(of, &json!("Position")), &travel), "{of}");
    }

    // each range has the value that a press sets, and the value that is on has the same form
    let flash = |kind: &str, random: bool| {
        let mut flash = json!({"kind": kind});
        if random {
            flash["random"] = json!(true);
        }
        json!({"what": picks(&line(25), json!({"Flash": flash})), "amount": true})
    };
    let with = |mut range: Value, name: &str| {
        range["name"] = json!(name);
        range
    };
    let off = |of: &Value| json!({"what": picks(of, json!("Open")), "name": "Off"});
    let strobe = with(flash("Strobe", false), "Strobe");
    let flashes = [
        off(&line(25)),
        strobe.clone(),
        with(flash("Pulse", false), "Pulse"),
        with(flash("Strobe", true), "Random"),
    ];
    let only_strobe = json!([off(&line(25)), strobe]);
    let faces = |of: u8, faces: u8, name: &str| {
        let prism =
            json!({"what": picks(&line(of), json!({"Prism": {"faces": faces}})), "name": name});
        json!([off(&line(of)), prism])
    };
    let moves = |mut range: Value, channel: u8, values: [u8; 2]| {
        range["channel"] = json!(channel);
        range["values"] = json!(values);
        range["amount"] = json!(true);
        range
    };
    let gobos = [
        ("ClayPaky/gobo00067.svg", "Gobo 1"),
        ("ClayPaky/gobo00012.svg", "Gobo 2"),
        ("Chauvet/gobo00034.svg", "Gobo 3"),
        ("Others/gobo00027.svg", "Gobo 4"),
        ("ClayPaky/gobo00097.svg", "Gobo 5"),
        ("Chauvet/gobo00042.svg", "Gobo 6"),
        ("ClayPaky/gobo00059.svg", "Gobo 7"),
    ];
    let gobos = (gobos.iter().zip(2..)).map(|((picture, name), slot)| {
        let gobo = json!({"Gobo": {"picture": picture, "slot": slot}});
        json!({"what": picks(&wheel(2), gobo), "name": name, "picture": picture})
    });
    let open = json!({
        "what": picks(&wheel(2), json!("Open")), "name": "Open", "picture": "Others/open.svg",
    });
    let shakes = (gobos.clone().zip([78, 88, 98, 108, 118, 128, 138])).map(|(mut gobo, low)| {
        let is = gobo["what"]["Choice"]["is"]["Gobo"].take();
        gobo["what"]["Choice"]["is"] = json!({"Shake": is});
        gobo["name"] = json!(format!("{} shake", gobo["name"].as_str().unwrap()));
        moves(gobo, 10, [low, low + 9])
    });
    let turns = |of: u8| {
        let turn = |turn: &str, name: &str| json!({"what": picks(&wheel(of), json!({"Turn": turn})), "name": name});
        let mut stop = moves(turn("Stop", "Stop"), 10, [200, 203]);
        stop.as_object_mut().unwrap().remove("amount");
        [
            // the file goes from fast to slow
            moves(turn("Clockwise", "Wheel clockwise"), 10, [199, 148]),
            stop,
            moves(
                turn("CounterClockwise", "Wheel counter-clockwise"),
                10,
                [204, 255],
            ),
        ]
    };
    let gobos: Vec<Value> = [open]
        .into_iter()
        .chain(gobos.clone())
        .chain(shakes)
        .chain(turns(2))
        .collect();
    let mut prism = faces(23, 0, "Prism");
    let turn = json!({"what": picks(&line(23), json!({"Turn": "Clockwise"})), "name": "Clockwise"});
    prism
        .as_array_mut()
        .unwrap()
        .push(moves(turn, 13, [131, 255]));
    for (seen, of, wanted) in [
        (mover, line(25), only_strobe.clone()),
        (spot, line(25), json!(flashes)),
        // a range that only one of the 2 types has is not there
        (movers, line(25), only_strobe),
        // the file of the Mover does not say how many faces
        (mover, line(23), prism),
        (spot, line(23), faces(23, 6, "6 facet circular prism")),
        (spot, line(24), faces(24, 5, "5 facet linear prism")),
        (mover, wheel(2), json!(gobos)),
        // the pan and tilt speed has no ranges in the file
        (mover, raw(5), json!([])),
    ] {
        assert_eq!(control(seen, &of)["ranges"], wanted, "{of}");
    }

    // a channel with no control has each range of the file, with the value in its middle
    let part_of = |channel: u16, value: u8, name: &str, values: [u8; 2]| json!({"what": {"Raw": {"channel": channel, "value": value}}, "name": name, "values": values});
    let shows = |mut range: Value, colours: Value| {
        range["colours"] = colours;
        range
    };
    let (red, white, orange) = ([255, 0, 0], [255, 255, 255], [255, 165, 0]);
    for (channel, count, first) in [
        (
            8,
            19,
            vec![
                shows(part_of(8, 2, "White", [0, 4]), json!([white])),
                shows(part_of(8, 9, "White, red", [5, 13]), json!([white, red])),
                shows(part_of(8, 18, "Red", [14, 22]), json!([red])),
                shows(
                    part_of(8, 27, "Red, orange", [23, 31]),
                    json!([red, orange]),
                ),
            ],
        ),
        (
            22,
            9,
            vec![
                part_of(22, 12, "No function", [0, 24]),
                part_of(22, 37, "Automatic colour sequence 1", [25, 50]),
            ],
        ),
    ] {
        let ranges = control(mover, &raw(channel))["ranges"].as_array().unwrap();
        assert_eq!(ranges.len(), count, "{channel}: {ranges:?}");
        assert_eq!(ranges[..first.len()], first, "{channel}");
    }

    // nobody set a value
    for frame in frames(s, &wire, 2).await {
        assert_eq!(frame, *dark);
    }
    send(s, &json!("Load")).await;
    let load = answer(s).await["Load"]["choices"].take();
    assert!(load["count"].as_u64() > Some(0), "{load}");
    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// `now` is what the programmer holds, and else what the light shows. A frame, Blackout and a value of
/// another fixture send nothing. A fixture that goes is lost, and it is there again after Undo.
// proves: f-programmer
#[tokio::test(flavor = "multi_thread")]
async fn the_controls_follow_the_programmer_the_light_and_the_patch() {
    let (mut socket, wire) = garage().await;
    let mut previews = connect(wire.address).await;
    let (s, p) = (&mut socket, &mut previews);
    let (intensity, strobe, wheel) = (
        json!("Intensity"),
        json!({"Control": 25}),
        json!({"Gobo": 2}),
    );
    let amount = |at: u8| json!({"Amount": {"of": "Intensity", "at": at}});
    let open = |of: &Value| picks(of, json!("Open"));
    let state =
        |now: Value, mixed: bool, held: bool| json!({"now": now, "mixed": mixed, "held": held});

    // a colour on the dark Strobe, which has no dimmer, gives light at 100 %
    let cyan = json!({"Colour": {"red": 0, "green": 65535, "blue": 65535}});
    hold(s, 5, cyan).await;
    let lit = watched(p, "Choices", &[choices(9, &[fixture(5)])]).await;
    let whole = state(amount(100), false, true);
    assert!(holds(control(&lit[0], &intensity), &whole), "{lit:?}");
    done(s, json!({"Release": {"target": null, "fade": 0}})).await;

    let both = choices(1, &[fixture(1), fixture(5)]);
    let mut last = watched(p, "Choices", &[both]).await.remove(0);
    // the light at rest: no source gives the Strobe an intensity
    for (of, now) in [
        (&intensity, amount(0)),
        (&strobe, open(&strobe)),
        (&wheel, open(&wheel)),
    ] {
        let rest = state(now, false, false);
        assert!(holds(control(&last, of), &rest), "{of}: {last}");
    }

    // the programmer: only the Mover has a value, then both have the same one
    hold(s, 1, json!({"Intensity": 65535})).await;
    until_control(p, &mut last, &intensity, &state(amount(100), true, true)).await;
    hold(s, 5, json!({"Intensity": 65535})).await;
    until_control(p, &mut last, &intensity, &state(amount(100), false, true)).await;
    hold(s, 1, json!({"Gobo": {"wheel": 2, "slot": 5}})).await;
    // the value that is on is the one of its range
    let gobo = control(&last, &wheel)["ranges"][4]["what"].clone();
    let picture = json!({"Gobo": {"picture": "Others/gobo00027.svg", "slot": 5}});
    assert_eq!(gobo, picks(&wheel, picture));
    until_control(p, &mut last, &wheel, &state(gobo.clone(), false, true)).await;
    let setting = json!({"In": {"step": 1, "amount": 128}});
    for fixture in [1, 5] {
        hold(
            s,
            fixture,
            json!({"Control": {"control": 25, "setting": setting}}),
        )
        .await;
    }
    let mut flash = picks(&strobe, json!({"Flash": {"kind": "Strobe"}}));
    flash["Choice"]["amount"] = json!(50.196);
    until_control(p, &mut last, &strobe, &state(flash, false, true)).await;

    // the light: Record gives the values to a cue stack that plays, and the programmer has none
    let started = done(s, json!("Record")).await;
    assert!(started["Started"]["play"].is_object(), "{started}");
    until_control(p, &mut last, &intensity, &state(amount(100), false, false)).await;
    assert!(
        holds(control(&last, &wheel), &state(gobo, false, false)),
        "{last}"
    );
    // the programmer is above the light, also with less
    hold(s, 1, json!({"Intensity": 32768})).await;
    until_control(p, &mut last, &intensity, &state(amount(50), true, true)).await;

    // frames, Blackout and a value of the matrix: the next message is the one of the patch
    advance(wire.address, 8 * FRAME_TIME).await;
    done(s, json!({"Blackout": {"on": true}})).await;
    hold(s, 6, json!({"Intensity": 65535})).await;
    advance(wire.address, 8 * FRAME_TIME).await;
    done(s, json!({"Unpatch": {"fixtures": [5]}})).await;
    let seen = message(p).await["Choices"].take();
    let gone = json!([lost(&fixture(5), 1, json!("NotInShow"))]);
    assert_eq!((&seen["id"], &seen["lost"]), (&json!(1), &gone), "{seen}");
    let one = json!({"has": 1, "from": 1, "now": amount(50), "mixed": false, "held": true});
    assert!(holds(control(&seen, &intensity), &one), "{seen}");
    // 1 type is left, so the channels with no control are there
    control(&seen, &json!({"Raw": 22}));
    last = seen;
    done(s, json!("Undo")).await;
    until_choices(p, &mut last, |seen| seen["lost"] == json!([])).await;
    let two = json!({"has": 2, "from": 2});
    assert!(holds(control(&last, &intensity), &two), "{last}");
    done(s, json!({"Blackout": {"on": false}})).await;

    // a list with a fixture that is not there is refused, and the topic from before goes on
    let mover = choices(2, &[fixture(1)]);
    let first = watched(p, "Choices", std::slice::from_ref(&mover)).await;
    let raws = |seen: &Value| -> Vec<Value> {
        let named = named(seen).into_iter();
        named.filter(|each| each[0]["Raw"].is_number()).collect()
    };
    assert_eq!(raws(&first[0]).len(), 7, "{first:?}");
    send(
        p,
        &json!({"Watch": {"topics": [mover, choices(3, &[fixture(99)])]}}),
    )
    .await;
    assert_eq!(
        message(p).await,
        json!({"Refused": {"reason": "NotInShow"}})
    );

    // a new mode has other channels with no control
    done(
        s,
        json!({"ChangeType": {
            "fixtures": [1], "maker": "Varytec", "model": HERO, "mode": "16 Channel",
        }}),
    )
    .await;
    let seen = message(p).await["Choices"].take();
    assert_eq!(seen["id"], 2, "{seen}");
    let wanted = [
        json!([{"Raw": 5}, "Colour wheel", "Colour", 1, 1]),
        json!([{"Raw": 8}, "Gobo rotation", "Beam", 1, 1]),
    ];
    assert_eq!(raws(&seen), wanted, "{seen}");

    // all fixtures: a new one is in the next message
    let first = watched(p, "Choices", &[choices(4, &[all()])]).await;
    assert_eq!(control(&first[0], &intensity)["from"], 8, "{first:?}");
    let spot = json!({"Patch": {
        "name": "Spot", "maker": "American DJ", "model": "Focus Spot 4Z", "mode": "16 Channel",
        "at": {"universe": 1, "address": 161},
    }});
    done(s, spot).await;
    let seen = message(p).await["Choices"].take();
    assert_eq!(control(&seen, &intensity)["from"], 9, "{seen}");

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// Waits until the adapter has the bytes `wanted` in universe 1, each run from its first address, for at most
/// 40 frames.
async fn shows(wire: &Wire, wanted: &[(usize, &[u8])]) {
    let now = || -> Vec<(usize, Vec<u8>)> {
        let heard = wire.heard.lock().unwrap();
        let last = heard.last().unwrap_or(&[0; 512]);
        let run = |(at, run): &(usize, &[u8])| (*at, last[at - 1..at - 1 + run.len()].to_vec());
        wanted.iter().map(run).collect()
    };
    let same = || {
        now()
            .iter()
            .zip(wanted)
            .all(|((_, is), (_, wanted))| is == wanted)
    };
    for _ in 0..40 {
        if same() {
            return;
        }
        advance(wire.address, FRAME_TIME).await;
    }
    panic!("{:?} and not {wanted:?}", now());
}

/// The cue stack 2, whose only cue has values for all fixtures and for the Mover. It plays while its values,
/// the patch and the type of the Mover change. Each byte is by hand from the fixture files.
#[tokio::test]
async fn a_cue_with_values_for_a_group_follows_the_patch() {
    let (mut socket, wire) = garage().await;
    let s = &mut socket;
    let colour = |red: u8, green: u8, blue: u8| json!({"Colour": {"red": red, "green": green, "blue": blue}});
    let row = |on: Value, what: Value| json!({"on": [on], "what": what});
    let mut rows = vec![
        row(all(), json!({"Amount": {"of": "Intensity", "at": 100}})),
        row(all(), colour(100, 0, 0)),
        row(
            fixture(1),
            json!({"Position": {"Angles": {"pan": 270, "tilt": 95}}}),
        ),
    ];
    let change = |edits: Value| json!({"Change": {"edits": edits}});
    let stack = json!({"Put": {"new": 1, "is": {"Stack": {"name": "Rows"}}}});
    let cue = json!({"stack": {"New": 1}, "values": {"rows": rows}});
    send(
        s,
        &change(json!([stack, {"Put": {"new": 2, "is": {"Cue": cue}}}])),
    )
    .await;
    let made = answer(s).await;
    let made = made["Made"]["made"]
        .as_array()
        .unwrap_or_else(|| panic!("{made}"));
    let id = |kind: &str| made.iter().find(|of| of["kind"] == kind).unwrap()["id"].clone();
    let (stack, cue) = (id("Stack"), id("Cue"));
    done(s, json!({"Go": {"stack": stack}})).await;

    // pan 270 of 540, tilt 95 of 190, the dimmers, the red slot of the wheel and the wash
    let mover: [(usize, &[u8]); 5] = [
        (1, &[128, 0, 128, 0]),
        (6, &[255]),
        (8, &[18]),
        (14, &[255]),
        (16, &[255, 0, 0, 0]),
    ];
    let with_strobe = |strobe: &'static [u8]| [&mover[..], &[(81, strobe)]].concat();
    shows(&wire, &with_strobe(&[255, 0, 0, 0, 0])).await;

    // the cue plays and gets another value. A value of a fixture has priority over that of all
    let set = |rows: &[Value]| {
        change(json!([{"Set": {
            "of": {"kind": "Cue", "id": cue}, "to": {"values": {"rows": rows}},
        }}]))
    };
    rows.insert(0, row(fixture(5), colour(100, 100, 100)));
    send(s, &set(&rows)).await;
    assert_eq!(answer(s).await, json!({"Made": {"made": []}}));
    shows(&wire, &with_strobe(&[0, 0, 0, 255, 255])).await;

    // the fixture goes with its value, and Undo brings both back
    done(s, json!({"Unpatch": {"fixtures": [5]}})).await;
    shows(&wire, &with_strobe(&[0; 5])).await;
    done(s, json!("Undo")).await;
    shows(&wire, &with_strobe(&[0, 0, 0, 255, 255])).await;

    // another type: pan 270 of 630, tilt 95 of 270, the red slot and the dimmer. The cue has no value for
    // the shutter, so it is at the start of its open range
    done(
        s,
        json!({"ChangeType": {
            "fixtures": [1], "maker": "American DJ", "model": "Focus Spot 4Z", "mode": "16 Channel",
        }}),
    )
    .await;
    shows(&wire, &[(1, &[109, 90, 11]), (6, &[32, 255])]).await;

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// An FX gives a dark fixture an intensity, and this intensity goes with the FX in 1 step. An intensity that the
/// operator set stays, and the cue of Record has light. No frame between 2 steps has another light. The UV wash has
/// 1 dimmer, the strip has red, green and blue with no dimmer, and the mover has the dimmer of its wash at 1/14.
#[tokio::test]
async fn the_intensity_that_an_fx_gives_goes_with_the_fx() {
    let (mut socket, wire) = garage().await;
    let s = &mut socket;
    let strip = json!({"PatchStrip": {
        "name": "Strip", "pixels": 1, "color": "Rgb", "at": {"universe": 1, "address": 200},
    }});
    done(s, strip).await;
    let (dark, mut mark) = (frames(s, &wire, 1).await.pop().unwrap(), 1_u8);
    // (fixture, what the FX drives, its colour, the first address, the bytes with the FX, at 50%, with blue)
    type Case = (u32, &'static str, [u8; 3], usize, [&'static [u8]; 3]);
    let cases: [Case; 3] = [
        (3, "Intensity", [100; 3], 27, [&[255], &[128], &[255]]),
        (
            10,
            "Colour",
            [0, 100, 0],
            200,
            [&[0, 255, 0], &[128; 3], &[0, 0, 255]],
        ),
        (1, "Colour", [100, 0, 0], 14, [&[255], &[128], &[255]]),
    ];
    for (id, drives, [red, green, blue], first, [lit, half, in_blue]) in cases {
        let hand = json!({"kind": "Hand", "id": 1});
        let change = |deed: Value| json!({"Change": {"edits": [{"Do": deed}]}});
        let give = |fx: Value| {
            change(
                json!({"Give": {"to": hand, "values": {"fx": [{"on": [fixture(id)], "fx": fx}]}}}),
            )
        };
        let of = |layers: Value, drives: Value| json!({"Own": {"layers": layers, "drives": drives, "white": "Rgb"}});
        let layer = json!({"key": 1, "draws": "Colour", "colours": [{"red": red, "green": green, "blue": blue}]});
        let moves = json!({"key": 2, "draws": {"Move": {
            "shape": "Circle", "width": 60, "height": 40, "turn": 0, "spread": 100,
        }}});
        let play = give(of(json!([layer]), json!([drives])));
        let two_layers = give(of(json!([layer, moves]), json!([drives])));
        let movement = give(of(json!([moves]), json!([])));
        let stop = change(json!({"TakeFxOut": {"from": hand, "on": [fixture(id)]}}));
        let send_of = |sent: Value| json!({"Send": {"command": sent}});
        let set = |value: Value| {
            let target = json!({"Fixture": {"fixture": id}});
            send_of(json!({"SetProperty": {"target": target, "value": value}}))
        };
        let (undo, redo) = (send_of(json!("Undo")), send_of(json!("Redo")));
        let at_half = set(json!({"Intensity": 0x8000}));
        let to_blue = set(json!({"Colour": [0, 0, 0xFFFF]}));
        let none = &dark[first - 1..first - 1 + lit.len()];
        // each press with the bytes after it, when the step says them
        let mut ways = vec![
            vec![(&play, Some(lit)), (&stop, Some(none))],
            vec![
                (&two_layers, Some(lit)),
                (&play, Some(lit)),
                (&stop, Some(none)),
            ],
            vec![
                (&two_layers, Some(lit)),
                (&movement, Some(none)),
                (&stop, Some(none)),
            ],
            vec![
                (&play, Some(lit)),
                (&undo, Some(none)),
                (&redo, Some(lit)),
                (&stop, Some(none)),
                (&undo, Some(lit)),
                (&redo, Some(none)),
                (&undo, Some(lit)),
                (&stop, Some(none)),
            ],
            vec![(&at_half, Some(half)), (&play, None), (&stop, Some(half))],
            vec![(&play, Some(lit)), (&at_half, None), (&stop, Some(half))],
        ];
        // the FX goes to another fixture
        let other = if id == 3 { 10 } else { 3 };
        let to_other = json!({"Change": {"edits": [
            {"Do": {"TakeFxOut": {"from": hand, "on": [fixture(id)]}}},
            {"Do": {"Give": {"to": hand, "values": {"fx": [
                {"on": [fixture(other)], "fx": of(json!([layer]), json!([drives]))},
            ]}}}},
        ]}});
        ways.push(vec![
            (&play, Some(lit)),
            (&to_other, Some(none)),
            (&undo, Some(lit)),
            (&redo, Some(none)),
        ]);
        let off = give(json!("Off"));
        ways.push(vec![
            (&play, Some(lit)),
            (&off, Some(none)),
            (&stop, Some(none)),
        ]);
        let record = send_of(json!("Record"));
        ways.push(vec![(&play, Some(lit)), (&record, Some(lit))]);
        if drives == "Colour" {
            ways.push(vec![
                (&play, Some(lit)),
                (&to_blue, Some(in_blue)),
                (&stop, Some(in_blue)),
            ]);
        }
        let all_off = send_of(json!("ReleaseAll"));
        for way in ways {
            let mut before = Some(none);
            for (press, wanted) in way.iter().copied().chain([(&all_off, Some(none))]) {
                send(s, press).await;
                let reply = answer(s).await;
                assert!(reply.get("Refused").is_none(), "{press}: {reply}");
                mark = mark.checked_add(1).unwrap_or(1);
                let heard = frames(s, &wire, mark).await;
                let of = |frame: &Vec<u8>| frame[first - 1..first - 1 + lit.len()].to_vec();
                let case = format!("fixture {id}, {press} in {way:?}");
                if let Some(wanted) = wanted {
                    assert_eq!(of(heard.last().unwrap()), wanted, "{case}");
                    let other = heard
                        .iter()
                        .map(of)
                        .find(|is| is != wanted && Some(&**is) != before);
                    assert_eq!(before.and(other), None, "a frame on the way: {case}");
                }
                before = wanted;
            }
            assert_eq!(frames(s, &wire, 255).await.pop().unwrap(), dark);
        }
    }

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}
