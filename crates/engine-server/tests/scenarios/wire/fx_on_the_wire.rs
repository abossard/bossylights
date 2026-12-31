//! FX over the API: from the message of the window to the bytes of a fake DMX USB Pro on universe 1. The
//! fixture is a strip of 3 pixels with red, green and blue from address 1. Each byte is calculated by hand.

use crate::wire_common as common;

use common::{
    FRAME_TIME, Heard, Socket, Wire, advance, answer, command, connect, message, open_virtual, send,
};
use engine_core::Universes;
use engine_server::Virtual;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

async fn strip() -> (Socket, Wire) {
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let opens = open_virtual(Some(Arc::clone(&heard)));
    let (engine, sender, clock) = Virtual::start_with(Universes::ONE, opens).unwrap();
    let address = common::serve_virtual(engine, sender, clock, None).await;
    let mut socket = connect(address).await;
    done(
        &mut socket,
        json!({"PatchStrip": {
            "name": "Strip", "pixels": 3, "color": "Rgb", "at": {"universe": 1, "address": 1},
        }}),
    )
    .await;
    done(
        &mut socket,
        json!({"SetOutput": {
            "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}}, "universes": [1], "rate": null,
        }}),
    )
    .await;
    (socket, Wire { address, heard })
}

async fn done(socket: &mut Socket, sent: Value) {
    let reply = command(socket, sent.clone()).await;
    assert!(reply.get("Refused").is_none(), "{sent}: {reply}");
}

/// The answer to a change of the show.
async fn change(socket: &mut Socket, edits: Value) -> Value {
    send(socket, &json!({"Change": {"edits": edits}})).await;
    answer(socket).await
}

/// The id of the thing of the kind `kind` that a change made.
fn made(reply: &Value, kind: &str) -> Value {
    let made = reply["Made"]["made"].as_array();
    let made = made.unwrap_or_else(|| panic!("{reply}"));
    made.iter().find(|of| of["kind"] == kind).unwrap()["id"].clone()
}

/// Waits until each pixel of the strip has the colour `wanted`, for at most 40 frames.
async fn shows(wire: &Wire, wanted: [u8; 3], when: &str) {
    let now = || wire.heard.lock().unwrap().last().unwrap_or(&[0; 512])[..9].to_vec();
    for _ in 0..40 {
        if now() == wanted.repeat(3) {
            return;
        }
        advance(wire.address, FRAME_TIME).await;
    }
    panic!("{when}: {:?} and not {wanted:?} on each pixel", now());
}

/// An FX of 1 layer that gives 1 colour, in percent.
fn colour([red, green, blue]: [u8; 3]) -> Value {
    let colour = json!({"red": red, "green": green, "blue": blue});
    json!({
        "layers": [{"key": 1, "draws": "Colour", "colours": [colour]}],
        "drives": ["Colour"], "white": "Rgb",
    })
}

/// Watches the light of `values`, which are in no cue, as the topic 1, and waits until each pixel of the strip has the
/// colour `wanted` in it.
async fn previews(socket: &mut Socket, wire: &Wire, values: &Value, wanted: [u8; 3]) {
    let topic = json!({"id": 1, "light": {"Values": values}, "at": "Now"});
    send(socket, &json!({"Watch": {"topics": [topic]}})).await;
    loop {
        let next = message(socket).await;
        assert!(next.get("Refused").is_none(), "{next}");
        if next["Light"]["at"][0]["fixtures"][0]["rgb"] == json!(wanted.repeat(3)) {
            return;
        }
        advance(wire.address, FRAME_TIME).await;
    }
}

/// Waits until the view Engine has a line from the tempo to a cue stack, or none, as `wanted` says, for at most
/// 40 frames.
async fn tempo_has_a_line(socket: &mut Socket, wire: &Wire, wanted: bool, values: &Value) {
    for frame in 0.. {
        send(socket, &json!({"Engine": {}})).await;
        let reply = answer(socket).await;
        let lines = reply["Engine"]["lines"].as_array();
        let mut lines = lines.unwrap_or_else(|| panic!("{reply}")).iter();
        let has =
            lines.any(|line| line["from"]["kind"] == "tempo" && line["to"]["kind"] == "cuestack");
        if has == wanted {
            return;
        }
        assert!(frame < 40, "a line from the tempo: {has}, {values}");
        advance(wire.address, FRAME_TIME).await;
    }
}

#[tokio::test]
async fn the_light_of_an_fx_in_no_cue_comes_before_the_stage_has_it() {
    let (mut socket, wire) = strip().await;
    let s = &mut socket;
    let of = |on: Value, rgb: [u8; 3]| json!({"fx": [{"on": [on], "fx": {"Own": colour(rgb)}}]});
    let (all, one) = (
        json!({"kind": "Group", "id": 0}),
        json!({"kind": "Fixture", "id": 1}),
    );
    previews(s, &wire, &of(all, [100, 0, 0]), [255, 0, 0]).await;
    previews(s, &wire, &of(one, [0, 0, 100]), [0, 0, 255]).await;
    shows(&wire, [0; 3], "the stage").await;
    let gone = of(json!({"kind": "Fixture", "id": 2}), [100, 0, 0]);
    let topic = json!({"id": 1, "light": {"Values": gone}, "at": "Now"});
    send(s, &json!({"Watch": {"topics": [topic]}})).await;
    assert_eq!(answer(s).await, json!({"Refused": {"reason": "NotInShow"}}));
}

/// The cue plays all the time.
// proves: f-cue-stacks
#[tokio::test]
async fn a_cue_follows_the_stored_fx_that_it_uses() {
    let (mut socket, wire) = strip().await;
    let s = &mut socket;
    let put = |new: u32, is: Value| json!({"Put": {"new": new, "is": is}});
    let reply = change(
        s,
        json!([put(1, json!({"Fx": {"fx": colour([100, 0, 0])}}))]),
    )
    .await;
    let fx = json!({"kind": "Fx", "id": made(&reply, "Fx")});
    let values = |fx: Value| json!({"fx": [{"on": [{"kind": "Fixture", "id": 1}], "fx": fx}]});
    let uses = values(json!({"Stored": fx["id"]}));
    let edits = json!([
        put(1, json!({"Stack": {"name": "Rows"}})),
        put(2, json!({"Cue": {"stack": {"New": 1}, "values": uses}})),
    ]);
    let reply = change(s, edits).await;
    let (stack, cue) = (made(&reply, "Stack"), made(&reply, "Cue"));
    done(s, json!({"Go": {"stack": stack}})).await;
    shows(&wire, [255, 0, 0], "the stored FX").await;

    let replace = |rgb: [u8; 3]| json!({"Set": {"of": fx, "to": {"fx": colour(rgb)}}});
    let none = json!({"Made": {"made": []}});
    // a new FX with no name has the first free one
    let named = json!({"Saw": {"of": fx, "is": {"name": "FX 1"}}});
    assert_eq!(change(s, json!([named, replace([0, 0, 100])])).await, none);
    shows(&wire, [0, 0, 255], "Replace").await;

    assert_eq!(change(s, json!([{"Remove": fx}])).await, none);
    let gone = json!({"Refused": {"reason": "NotInShow"}});
    assert_eq!(change(s, json!([replace([0, 100, 0])])).await, gone);
    advance(wire.address, 4 * FRAME_TIME).await;
    shows(
        &wire,
        [0, 0, 255],
        "the cue keeps the values of the removed FX",
    )
    .await;

    done(s, json!("Undo")).await;
    assert_eq!(change(s, json!([replace([0, 100, 0])])).await, none);
    shows(&wire, [0, 255, 0], "Undo of Remove, and Replace").await;

    // No FX in the Programmer: the cue keeps its own values
    let mut red = values(json!({"Own": colour([0, 100, 0])}));
    let row = |what: Value| json!({"on": [{"kind": "Fixture", "id": 1}], "what": what});
    red["rows"] = json!([
        row(json!({"Colour": {"red": 100, "green": 0, "blue": 0}})),
        row(json!({"Amount": {"of": "Intensity", "at": 100}})),
    ]);
    let cue_has =
        |to: Value| json!([{"Set": {"of": {"kind": "Cue", "id": cue}, "to": {"values": to}}}]);
    let hand = json!({"kind": "Hand", "id": 1});
    let give = json!([{"Do": {"Give": {"to": hand, "values": values(json!("Off"))}}}]);
    let of_all = json!([{"Do": {"TakeFxOut": {"from": hand, "on": []}}}]);
    assert_eq!(change(s, give).await, none);
    shows(&wire, [0; 3], "No FX in the Programmer").await;
    assert_eq!(change(s, cue_has(red)).await, none);
    shows(&wire, [255, 0, 0], "No FX over a cue with a colour").await;
    assert_eq!(change(s, of_all).await, none);
    shows(&wire, [0, 255, 0], "the Programmer releases No FX").await;

    let off = json!({"Set": {
        "of": {"kind": "Cue", "id": cue}, "to": {"values": values(json!("Off"))},
    }});
    assert_eq!(change(s, json!([off])).await, none);
    shows(&wire, [0; 3], "No FX").await;

    // Tempo has a line to the cue stack while a layer of its FX counts the beats.
    let layer = |draws: &Value, follows: &str| {
        json!({
            "layers": [{"key": 1, "draws": draws, "follows": follows}],
            "drives": ["Colour"], "white": "Rgb",
        })
    };
    let own = |draws: &Value, follows: &str| values(json!({"Own": layer(draws, follows)}));
    let circle = json!({"Move": {
        "shape": "Circle", "width": 60, "height": 40, "turn": 0, "spread": 100,
    }});
    let script = json!({"Script": "shapewave.js"});
    let moves = json!([{"Set": {"of": fx, "to": {"fx": layer(&circle, "Tempo")}}}]);
    assert_eq!(change(s, moves).await, none);
    for (values, beats) in [
        (own(&circle, "Seconds"), true),
        (own(&script, "Seconds"), false),
        (own(&script, "Tempo"), true),
        (own(&json!("Colour"), "Tempo"), false),
        (uses, true),
    ] {
        assert_eq!(change(s, cue_has(values.clone())).await, none);
        tempo_has_a_line(s, &wire, beats, &values).await;
    }

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// On stage. The Programmer has 1 FX for each place.
#[tokio::test]
async fn the_fx_of_the_programmer_goes_to_the_stage_and_leaves_it() {
    let (mut socket, wire) = strip().await;
    let s = &mut socket;
    let none = json!({"Made": {"made": []}});
    let (all, one) = (
        json!({"kind": "Group", "id": 0}),
        json!({"kind": "Fixture", "id": 1}),
    );
    let hand = json!({"kind": "Hand", "id": 1});
    let give = |on: &Value, fx: Value| json!([{"Do": {"Give": {"to": hand, "values": {"fx": [{"on": [on], "fx": fx}]}}}}]);
    let own = |rgb: [u8; 3]| json!({"Own": colour(rgb)});
    let take_out = |on: Value| json!([{"Do": {"TakeFxOut": {"from": hand, "on": on}}}]);

    assert_eq!(change(s, give(&all, own([100, 0, 0]))).await, none);
    shows(&wire, [255, 0, 0], "On stage for All").await;
    assert_eq!(change(s, give(&one, own([0, 0, 100]))).await, none);
    shows(&wire, [0, 0, 255], "a fixture has priority over All").await;
    assert_eq!(change(s, take_out(json!([one]))).await, none);
    // it keeps the intensity that the FX gave it, and nothing gives it a colour
    shows(&wire, [255; 3], "the fixture leaves each FX").await;
    done(s, json!("Undo")).await;
    shows(&wire, [0, 0, 255], "Undo").await;
    assert_eq!(change(s, take_out(json!([]))).await, none);
    shows(&wire, [255; 3], "no FX").await;

    // the layer Normal at 50 % over red, and an intensity of the Programmer
    let layer = |key: u8, rgb: Value, level: u8| json!({"key": key, "draws": "Colour", "colours": [rgb], "level": level});
    let (red, blue) = (
        json!({"red": 100, "green": 0, "blue": 0}),
        json!({"red": 0, "green": 0, "blue": 100}),
    );
    let two = json!({"Own": {
        "layers": [layer(1, red, 100), layer(2, blue, 100)], "drives": ["Colour"], "white": "Rgb",
    }});
    assert_eq!(change(s, give(&all, two)).await, none);
    shows(&wire, [0, 0, 255], "the highest layer").await;
    let intensity =
        json!({"SetIntensity": {"target": {"Fixture": {"fixture": 1}}, "intensity": 32768}});
    done(s, intensity).await;
    shows(&wire, [0, 0, 128], "an intensity of the Programmer").await;

    // Release takes all out, and a stored FX follows its new values
    done(s, json!({"Release": {"target": null, "fade": 0}})).await;
    shows(&wire, [0; 3], "Release").await;
    let put =
        json!([{"Put": {"new": 1, "is": {"Fx": {"name": "Mine", "fx": colour([100, 0, 0])}}}}]);
    let id = made(&change(s, put).await, "Fx");
    assert_eq!(change(s, give(&all, json!({"Stored": id}))).await, none);
    shows(&wire, [255, 0, 0], "a stored FX").await;
    let of = json!({"kind": "Fx", "id": id});
    let set = json!([{"Set": {"of": of, "to": {"fx": colour([0, 100, 0])}}}]);
    assert_eq!(change(s, set).await, none);
    shows(&wire, [0, 255, 0], "Replace").await;
    done(s, json!("ReleaseAll")).await;
    shows(&wire, [0; 3], "Stop all").await;

    // an FX that moves only the intensity: white on a light with no colour, and the colour of the cue below it
    let mut half = colour([50, 50, 50]);
    half["drives"] = json!(["Intensity"]);
    assert_eq!(change(s, give(&all, json!({"Own": half}))).await, none);
    shows(&wire, [128; 3], "no colour").await;
    let rows = json!([
        {"on": [all], "what": {"Amount": {"of": "Intensity", "at": 100}}},
        {"on": [all], "what": {"Colour": {"red": 100, "green": 0, "blue": 0}}},
    ]);
    let put = json!([
        {"Put": {"new": 1, "is": {"Stack": {"name": "Red"}}}},
        {"Put": {"new": 2, "is": {"Cue": {"stack": {"New": 1}, "values": {"rows": rows}}}}},
    ]);
    let stack = made(&change(s, put).await, "Stack");
    done(s, json!({"Go": {"stack": stack}})).await;
    shows(&wire, [128, 0, 0], "over a red cue").await;
}
