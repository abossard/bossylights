//! This file tests the slice as a property (`docs/design/slice.md`). Any list of slice commands
//! gives the same reply kinds, frame bytes, Master and Blackout as the slice model.
//! The model is the model in `contract/slice.mjs`. The lists in `contract/slice-sequences.json`
//! run first. The fast-check suite runs the same lists on the two engines.

use browser_engine::Browser;
use core::time::Duration;
use engine_core::Universes;
use proptest::prelude::*;
use serde_json::{Value, json};

/// The part of one picture that the test compares. It holds the reply kind of each command,
/// frame bytes 1 to 6, Master and Blackout.
#[derive(Debug, PartialEq, Eq)]
struct Shown {
    replies: Vec<String>,
    bytes: Vec<u64>,
    master: u64,
    dark: bool,
}

/// A strip of two RGB pixels at 1/1. Look 1 is red and half green. Look 2 is blue.
fn setup() -> [Value; 3] {
    let look = |look: u16, red: u16, green: u16, blue: u16| json!({"PutStep": {"look": look, "name": "L", "step": {"target": {"Fixture": {"fixture": 1}}, "values": {"colour": {"red": red, "green": green, "blue": blue}}}}});
    [
        json!({"PatchStrip": {"name": "Bar", "pixels": 2, "color": "Rgb", "at": {"universe": 1, "address": 1}}}),
        look(1, 0xFFFF, 0x8000, 0),
        look(2, 0, 0, 0xFFFF),
    ]
}

/// The bytes of one pixel for a look of the setup.
fn pixel(look: u64) -> Option<[u64; 3]> {
    match look {
        1 => Some([255, 128, 0]),
        2 => Some([0, 0, 255]),
        _ => None,
    }
}

/// The slice model. The latest pad press wins. Master scales the values with one rounding.
/// Blackout makes the frame dark and keeps the pad press and Master.
fn model(commands: &[Value]) -> Shown {
    let (mut pressed, mut master, mut held, mut latched) = (None, 255, false, false);
    let mut replies = Vec::new();
    for command in commands {
        let reply = if let Some(look) = command.pointer("/StartLook/look").and_then(Value::as_u64) {
            pressed = pixel(look).or(pressed);
            if pixel(look).is_some() {
                "Started"
            } else {
                "Refused NoSuchLook"
            }
        } else {
            if let Some(level) = command.pointer("/SetMaster/level").and_then(Value::as_u64) {
                master = level;
            }
            if let Some(on) = command.pointer("/Blackout/on").and_then(Value::as_bool) {
                held = on;
            }
            if let Some(on) = command
                .pointer("/SetBlackoutLatch/on")
                .and_then(Value::as_bool)
            {
                latched = on;
            }
            "Accepted"
        };
        replies.push(reply.to_owned());
    }
    let dark = held || latched;
    let lit = pressed.filter(|_| !dark).unwrap_or([0; 3]);
    let one = lit.map(|byte| (byte * master + 127) / 255);
    Shown {
        replies,
        bytes: one.iter().chain(&one).copied().collect(),
        master,
        dark,
    }
}

/// Gives the reply kind: "Accepted", "Started", "Patched" or "Refused <reason>". `contract/slice.mjs` reads it the same way.
fn kind(reply: &Value) -> String {
    match reply {
        Value::String(name) => name.clone(),
        Value::Object(body) => match body.get("Refused") {
            Some(refused) => format!("Refused {}", refused["reason"].to_string().replace('"', "")),
            None => body.keys().next().cloned().unwrap_or_default(),
        },
        other @ (Value::Null | Value::Bool(_) | Value::Number(_) | Value::Array(_)) => {
            other.to_string()
        }
    }
}

/// Starts a new in-browser engine, runs the setup and `commands`, and gives the picture.
fn engine(commands: &[Value]) -> Shown {
    let mut engine = Browser::new(Universes::new(1).unwrap());
    let mut at = Duration::ZERO;
    let mut ask = |request: Value| {
        at += Duration::from_millis(25);
        serde_json::from_str::<Value>(&engine.request(&request.to_string(), at)).unwrap()
    };
    let set_up: Vec<String> = setup()
        .into_iter()
        .map(|command| kind(&ask(json!({"Send": {"command": command}}))))
        .collect();
    assert_eq!(set_up, ["Patched", "Accepted", "Accepted"], "setup");
    let replies = commands
        .iter()
        .map(|command| kind(&ask(json!({"Send": {"command": command}}))))
        .collect();
    let picture = &ask(json!("Query"))["Picture"];
    Shown {
        replies,
        bytes: picture["frame"][0].as_array().unwrap()[..6]
            .iter()
            .filter_map(Value::as_u64)
            .collect(),
        master: picture["state"]["master"].as_u64().unwrap(),
        dark: picture["state"]["blackout"].as_bool().unwrap(),
    }
}

/// One slice command. It is a pad press of look 1, 2 or 9 (look 9 does not exist), a Master
/// level, the Blackout hold or the latch.
fn command() -> impl Strategy<Value = Value> {
    prop_oneof![
        prop::sample::select(vec![1, 2, 9])
            .prop_map(|look: u16| json!({"StartLook": {"look": look}})),
        any::<u8>().prop_map(|level| json!({"SetMaster": {"level": level}})),
        any::<bool>().prop_map(|on| json!({"Blackout": {"on": on}})),
        any::<bool>().prop_map(|on| json!({"SetBlackoutLatch": {"on": on}})),
    ]
}

#[test]
fn the_shared_lists_give_the_bytes_of_the_slice_model() {
    let text = include_str!("../../../contract/slice-sequences.json");
    let lists: Vec<Value> = serde_json::from_str(text).unwrap();
    for list in lists {
        let commands = list["commands"].as_array().unwrap();
        assert_eq!(engine(commands), model(commands), "{}", list["case"]);
    }
}

proptest! {
    #[test]
    fn any_slice_command_list_gives_the_bytes_of_the_slice_model(commands in prop::collection::vec(command(), 0..12)) {
        prop_assert_eq!(engine(&commands), model(&commands));
    }
}
