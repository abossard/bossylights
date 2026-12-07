//! `Controls` on a real engine (#396): what the app asks, what the engine answers, and a
//! channel named in the answer driving its byte on the wire.

use super::common::{
    self, ExclusiveDmx, HANG_GUARD, Heard, Socket, answer, command, connect, send,
};
use super::ddp::{Desk, raw};
use super::patch_once_read;
use engine::{Engine, Open, Universes};
use serde_json::{Value, json};
use std::path::Path;
use std::time::{Duration, Instant};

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

/// Expected answers: the request table of `docs/history/process/plans/396.md` and the Eurolite's DMX chart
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

async fn patch(
    open: Open,
    folder: &str,
    maker: &str,
    model: &str,
    mode: &str,
    address: u16,
) -> Socket {
    let (engine, sender) = Engine::start_with(Universes::ONE, open).unwrap();
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join(folder);
    let mut socket = connect(common::serve(engine, sender, Some(folder)).await).await;
    let patch = json!({"Patch": {
        "name": model, "maker": maker, "model": model, "mode": mode,
        "at": {"universe": 1, "address": address},
    }});
    assert_eq!(
        patch_once_read(&mut socket, &patch).await,
        json!({"Patched": {"fixture": 1}})
    );
    socket
}

async fn set_brightness(socket: &mut Socket, brightness: &str) {
    let rules =
        json!({"SetMixRules": {"rules": {"brightness": brightness, "other_end": "Reveal"}}});
    assert_eq!(command(socket, rules).await, "Accepted");
    until_brightness(socket, brightness).await;
}

async fn until_brightness(socket: &mut Socket, brightness: &str) {
    tokio::time::timeout(HANG_GUARD, async {
        loop {
            send(socket, &json!("Query")).await;
            let reply = answer(socket).await;
            let picture = &reply["Picture"];
            if picture["patch"][0]["fixture"] == 1
                && picture["state"]["rules"]["brightness"] == brightness
            {
                return;
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("hang: Query did not show fixture 1 with {brightness}"));
}

async fn read_controls(socket: &mut Socket) -> Value {
    send(socket, &json!({"Controls": {"fixture": 1}})).await;
    let reply = answer(socket).await;
    assert_eq!(reply["Controls"]["fixture"], 1, "{reply}");
    reply
}

fn channel_rule(reply: &Value, address: u16) -> &Value {
    let at = json!({"universe": 1, "address": address});
    reply["Controls"]["cells"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|cell| cell["channels"].as_array().unwrap())
        .find(|rule| rule["channel"] == at)
        .unwrap_or_else(|| panic!("no channel at {at} in {reply}"))
}

/// Require a new message since the previous observed value, not a match in old frames.
async fn dmx_at_1(heard: &Heard, after: usize, expected: [u8; 4]) -> usize {
    let started = Instant::now();
    loop {
        let (count, seen) = {
            let frames = heard.lock().unwrap();
            (
                frames.len(),
                frames
                    .last()
                    .map(|frame| [frame[0], frame[1], frame[2], frame[3]]),
            )
        };
        if count > after && seen == Some(expected) {
            return count;
        }
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: expected DMX {expected:?} after message {after}; got {seen:?} at {count}"
        );
        tokio::time::sleep(Duration::from_millis(1)).await; // poll
    }
}

/// Expected answers: Who wins, rules 1 to 3, and Generic RGB in mode `Dimmer RGB`.
#[tokio::test]
async fn controls_reports_both_dimmer_rules_while_dmx_shows_which_look_wins() {
    let (open, dmx) = ExclusiveDmx::new();
    let mut socket = patch(
        open,
        "../fixture-library/tests/definitions",
        "Generic",
        "Generic RGB",
        "Dimmer RGB",
        1,
    )
    .await;
    assert_eq!(
        command(
            &mut socket,
            json!({"SetOutput": {
                "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
                "universes": {"first": 1, "count": 1}, "rate": null,
            }})
        )
        .await,
        "Accepted"
    );

    until_brightness(&mut socket, "Latest").await;
    let mut after = 0;
    for (look, byte) in [(1, 192_u8), (2, 64)] {
        let put = json!({"PutStep": {"look": look, "name": format!("Dimmer {byte}"), "step": {
            "target": {"Fixture": {"fixture": 1}}, "values": {"intensity": u16::from(byte) * 257},
        }}});
        assert_eq!(command(&mut socket, put).await, "Accepted");
        let start = command(
            &mut socket,
            json!({"StartLook": {"look": look, "rank": "Show"}}),
        )
        .await;
        assert!(start["Started"]["play"].is_object(), "{start}");
        after = dmx_at_1(&dmx.heard, after, [byte, 0, 0, 0]).await;
    }

    for (brightness, bytes) in [("Highest", [192, 0, 0, 0]), ("Latest", [64, 0, 0, 0])] {
        set_brightness(&mut socket, brightness).await;
        after = dmx_at_1(&dmx.heard, after, bytes).await;
        eprintln!("Query: {brightness}; DMX slots 1 to 4: {bytes:?} (message {after})");
        let reply = read_controls(&mut socket).await;
        for (address, function, expected) in [
            (1, "Dimmer", brightness),
            (2, "Red", "Latest"),
            (3, "Green", "Latest"),
            (4, "Blue", "Latest"),
        ] {
            let rule = channel_rule(&reply, address);
            assert_eq!(rule["function"], function, "channel 1:{address}");
            assert_eq!(
                rule["ties"], expected,
                "{brightness}: {function} at 1:{address}"
            );
        }
        send(&mut socket, &json!({"Controls": {"fixture": 9}})).await;
        assert_eq!(
            answer(&mut socket).await,
            json!({"Refused": {"reason": "NotPatched"}})
        );
    }
}

/// Expected answers: Robe `1 - 27-Channel`, patched at 1:101, and Who wins, rules 1 to 3.
#[tokio::test]
async fn controls_reports_one_rule_for_both_dimmer_bytes_at_a_patch_offset() {
    let mut socket = patch(
        Box::new(outputs::open),
        "../rig/tests/definitions",
        "Robe",
        "ColorSpot 575 AT",
        "1 - 27-Channel",
        101,
    )
    .await;
    for brightness in ["Highest", "Latest"] {
        set_brightness(&mut socket, brightness).await;
        let reply = read_controls(&mut socket).await;
        for (address, name, expected) in [
            (126, "Dimmer", brightness),
            (127, "Dimmer Fine", brightness),
            (118, "Frost", "Latest"),
            (119, "Frost Fine", "Latest"),
        ] {
            let rule = channel_rule(&reply, address);
            assert_eq!(rule["name"], name, "channel 1:{address}");
            assert_eq!(
                rule["ties"], expected,
                "{brightness}: {name} at 1:{address}"
            );
        }
    }
}
