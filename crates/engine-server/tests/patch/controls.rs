//! `Controls` on a real engine (#396): what the app asks, what the engine answers, and a
//! channel named in the answer driving its byte on the wire.

use super::common::{answer, send};
use super::ddp::{Desk, raw};
use serde_json::{Value, json};

/// The channel of the control labelled `label` in the fixture's own cell.
fn channel_of(controls: &Value, label: &str) -> Value {
    controls["Controls"]["cells"][0]["controls"]
        .as_array()
        .unwrap()
        .iter()
        .find_map(|control| {
            let level = &control["Level"];
            (level["label"] == label).then(|| level["value"]["Byte"]["channel"].clone())
        })
        .unwrap_or_else(|| panic!("{label} in {controls}"))
}

/// Expected answers: the request table of `plans/396.md` and the Eurolite's DMX chart
/// (`7 Channel`: Frost is channel 7).
#[tokio::test]
async fn the_engine_answers_the_controls_of_a_patched_fixture_and_its_channel_drives_dmx() {
    let mut desk = Desk::patch(
        "../../research/rig-viz/fixtures/Eurolite",
        "Frost",
        "Eurolite",
        "LED IP PIX Strobe Frost",
        "7 Channel",
    )
    .await;
    let socket = &mut desk.socket;
    // Controls reads the newest picture, as Query does: ask once a picture shows the fixture
    for poll in 0.. {
        assert!(poll < 1000, "no picture shows fixture 1");
        send(socket, &json!("Query")).await;
        let picture = answer(socket).await;
        if picture["Picture"]["patch"]
            .as_array()
            .is_some_and(|p| !p.is_empty())
        {
            break;
        }
    }
    for (request, reply) in [
        (
            json!({"Controls": {"fixture": 9}}),
            json!({"Refused": {"reason": "NotPatched"}}),
        ),
        (
            json!({"Controls": {"fixture": 1, "x": 1}}),
            json!({"Refused": {"reason": "NotACommand"}}),
        ),
        (
            json!({"Controls": {"fixture": "1"}}),
            json!({"Refused": {"reason": "NotACommand"}}),
        ),
    ] {
        send(socket, &request).await;
        assert_eq!(answer(socket).await, reply, "{request}");
    }
    send(socket, &json!({"Controls": {"fixture": 1}})).await;
    let controls = answer(socket).await;
    assert_eq!(controls["Controls"]["fixture"], 1, "{controls}");
    let frost = channel_of(&controls, "Frost");
    assert_eq!(frost, json!({"universe": 1, "address": 7}));

    let address = frost["address"].as_u64().unwrap() as usize;
    desk.send(raw(address, 200)).await;
    desk.expect(&[0, 0, 0, 0, 0, 0, 200]).await;
}
