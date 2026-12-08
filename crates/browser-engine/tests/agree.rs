//! This file tests that the in-browser engine gives the replies and the frame bytes of the
//! Rust engine for the same commands (DP1.1). Each row is a difference that the end-to-end
//! scripts found.

use browser_engine::Browser;
use core::time::Duration;
use engine_core::Universes;
use serde_json::{Value, json};

fn strip(name: &str, pixels: u16, address: u16) -> Value {
    json!({"PatchStrip": {"name": name, "pixels": pixels, "color": "Rgb", "at": {"universe": 1, "address": address}}})
}

fn look(look: u16, fixture: u16, red: u16, green: u16) -> Value {
    json!({"PutStep": {"look": look, "name": "L", "step": {"target": {"Fixture": {"fixture": fixture}}, "values": {"colour": {"red": red, "green": green, "blue": 0}}}}})
}

/// Starts an engine of two universes, sends `commands` and gives each reply, then the
/// bytes of universe 1.
fn engine(commands: &[Value]) -> (Vec<Value>, Vec<u64>) {
    let mut engine = Browser::new(Universes::new(2).unwrap());
    let mut at = Duration::ZERO;
    let mut ask = |request: Value| {
        at += Duration::from_millis(25);
        serde_json::from_str::<Value>(&engine.request(&request.to_string(), at)).unwrap()
    };
    let replies = commands
        .iter()
        .map(|command| ask(json!({"Send": {"command": command}})))
        .collect();
    let picture = ask(json!("Query"));
    let bytes = picture["Picture"]["frame"][0]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_u64)
        .collect();
    (replies, bytes)
}

#[test]
fn the_engine_gives_the_replies_and_bytes_of_the_rust_engine() {
    let play = json!({"slot": 0, "generation": 1});
    let started = json!({"Started": {"play": play}});
    let patched = |fixture: u16| json!({"Patched": {"fixture": fixture}});
    let not_streamed = json!({"Refused": {"reason": {"NotStreamed": {"first": 1, "last": 2}}}});
    let cases = [
        (
            "an edit of a playing look shows the new step",
            vec![
                strip("A", 2, 1),
                look(1, 1, 0xFFFF, 0),
                json!({"StartLook": {"look": 1}}),
                look(1, 1, 0, 0xFFFF),
            ],
            vec![
                patched(1),
                json!("Accepted"),
                started.clone(),
                json!("Accepted"),
            ],
            vec![0, 255, 0, 0, 255, 0, 0, 0, 0],
        ),
        (
            "an edit of a playing look shows the new fixture",
            vec![
                strip("A", 2, 1),
                strip("B", 1, 7),
                look(1, 1, 0xFFFF, 0),
                json!({"StartLook": {"look": 1}}),
                look(1, 2, 0xFFFF, 0),
            ],
            vec![
                patched(1),
                patched(2),
                json!("Accepted"),
                started.clone(),
                json!("Accepted"),
            ],
            vec![0, 0, 0, 0, 0, 0, 255, 0, 0],
        ),
        (
            "a strip over a universe border is not streamed",
            vec![strip("A", 1, 511), strip("B", 2, 509)],
            vec![not_streamed.clone(), not_streamed.clone()],
            vec![0, 0, 0, 0, 0, 0, 0, 0, 0],
        ),
        (
            "a move over a universe border is not streamed and the frame stays",
            vec![
                strip("A", 2, 1),
                look(1, 1, 0xFFFF, 0x8000),
                json!({"StartLook": {"look": 1}}),
                json!({"Move": {"fixture": 1, "at": {"universe": 1, "address": 510}}}),
            ],
            vec![patched(1), json!("Accepted"), started.clone(), not_streamed],
            vec![255, 128, 0, 255, 128, 0, 0, 0, 0],
        ),
        (
            "StopLook ends a Manual play",
            vec![
                strip("A", 2, 1),
                look(1, 1, 0xFFFF, 0x8000),
                json!({"StartLook": {"look": 1}}),
                json!({"StopLook": {"play": play}}),
            ],
            vec![
                patched(1),
                json!("Accepted"),
                started.clone(),
                json!("Accepted"),
            ],
            vec![0, 0, 0, 0, 0, 0, 0, 0, 0],
        ),
        (
            "EndFlash ends a Manual play",
            vec![
                strip("A", 2, 1),
                look(1, 1, 0xFFFF, 0x8000),
                json!({"StartLook": {"look": 1}}),
                json!({"EndFlash": {"play": play}}),
            ],
            vec![patched(1), json!("Accepted"), started, json!("Accepted")],
            vec![0, 0, 0, 0, 0, 0, 0, 0, 0],
        ),
    ];
    for (case, commands, replies, bytes) in cases {
        let (heard, frame) = engine(&commands);
        assert_eq!((heard, &frame[..9]), (replies, &bytes[..]), "{case}");
    }
}
