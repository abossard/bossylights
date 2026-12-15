//! A second client observes the run while the adapter drains its last old write.

use crate::output_stream as stream;
use crate::test_text::test_names;
use crate::wire_common as common;

use engine::{Engine, Wakes};
use engine_core::{Color, Outcome, Rate, Universes};
use futures_util::{FutureExt, StreamExt};
use outputs::Device;
use serde_json::{Value, json};
use std::io;
use std::sync::mpsc;
use std::time::Duration;

struct Drain {
    device: Box<dyn Device>,
    gate: Option<(mpsc::Sender<()>, mpsc::Receiver<()>)>,
}

impl Device for Drain {
    fn take(&mut self, frame: &[u8]) -> Outcome {
        self.device.take(frame)
    }

    fn finish_route(&mut self) {
        if let Some((entered, release)) = self.gate.take() {
            entered.send(()).unwrap();
            let _ = release.recv();
        }
        self.device.finish_route();
    }
}

async fn next_picture(client: &mut common::Socket, wakes: &Wakes, at: Duration) -> Value {
    let before = wakes.woke();
    loop {
        wakes.wake_at(at).unwrap();
        common::send(client, &json!("Query")).await;
        let answer = common::answer(client).await;
        if answer["Picture"]["state"]["frame"].as_u64().unwrap() > before {
            return answer["Picture"].clone();
        }
    }
}

// proves: f-reroute
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_second_clients_picture_keeps_the_old_run_until_the_reroute_is_accepted() {
    let (wire, kind) = stream::receiver(Color::Rgb);
    let (entered, draining) = mpsc::channel();
    let (release, gate) = mpsc::channel();
    let mut gate = Some((entered, gate));
    let (engine, sender, wakes) = Engine::start_stepped(
        Universes::new(2).unwrap(),
        Box::new(move |kind| -> io::Result<Box<dyn Device>> {
            Ok(Box::new(Drain {
                device: outputs::open(kind)?,
                gate: gate.take(),
            }))
        }),
    )
    .unwrap();
    let address = common::serve(engine, sender, None).await;
    let mut writer = common::connect(address).await;
    let mut reader = common::connect(address).await;
    let mut waiter = common::connect(address).await;
    wakes.hold().unwrap();

    let set = |first| {
        json!({"SetOutput": {
            "output": 1, "kind": kind, "universes": {"first": first, "count": 1}, "rate": "60"
        }})
    };
    let press = |universe, value| {
        json!({"SetChannel": {
            "channel": {"universe": universe, "address": 1}, "value": value
        }})
    };
    for (universe, value) in [(1, 11), (2, 91)] {
        assert_eq!(
            common::command(&mut writer, press(universe, value)).await,
            "Accepted"
        );
    }
    assert_eq!(common::command(&mut writer, set(1)).await, "Accepted");
    let first_slot = || {
        let mut packet = [0; 1500];
        assert_eq!(wire.recv(&mut packet).expect("hang: no packet came"), 520);
        assert_eq!(u16::from_be_bytes([packet[8], packet[9]]), 510);
        packet[10]
    };
    let at = wakes.wake().unwrap();
    assert_eq!(first_slot(), 11);

    common::send(&mut writer, &json!({"Send": {"command": set(2)}})).await;
    while draining.try_recv().is_err() {
        wakes.wake_at(at).unwrap();
        tokio::task::yield_now().await;
    }
    // A third client sends an output edit of output 1: it waits for the cutover.
    common::send(&mut waiter, &json!({"Send": {"command": set(2)}})).await;
    let pending = next_picture(&mut reader, &wakes, at).await;
    let early = writer.next().now_or_never();
    // The reroute that waits for the drain and the output edit that waits for the cutover
    // hold no turn: a press and an edit of the second client are taken, and the press is
    // in the next picture.
    let set = json!({"SetChannel": {"channel": {"universe": 1, "address": 2}, "value": 7}});
    assert_eq!(common::command(&mut reader, set).await, "Accepted");
    let group = json!({"SetGroup": {"name": "y", "members": []}});
    assert_eq!(common::command(&mut reader, group).await, "Accepted");
    assert_eq!(
        next_picture(&mut reader, &wakes, at).await["frame"][0][1],
        7
    );

    let waited = waiter.next().now_or_never();
    release.send(()).unwrap();
    assert!(
        early.is_none(),
        "reply before the old adapter drained: {early:?}"
    );
    assert!(
        waited.is_none(),
        "reply to the output edit before the cutover: {waited:?}"
    );
    assert_eq!(common::answer(&mut writer).await, "Accepted");
    wakes.wake_at(at + Rate::Sixty.period()).unwrap();
    assert_eq!(first_slot(), 91);
    wakes.run();
    assert_eq!(common::answer(&mut waiter).await, "Accepted");
    common::send(&mut writer, &json!("Stop")).await;

    let state_run = &pending["state"]["outputs"][0]["universes"]["first"];
    let project_run = &pending["project"]["outputs"][0]["Kind"]["universes"]["first"];
    assert_eq!(
        (state_run, project_run),
        (&json!(1), &json!(1)),
        "picture during drain, before the writer gets Accepted"
    );
}

/// The unit test `an_output_edit_that_waits_for_a_cutover_holds_no_turn` has its successor
/// in this file: the test of the picture of a second client during a reroute covers it.
#[test]
fn the_unit_test_of_an_output_edit_behind_a_cutover_has_its_successor_here() {
    let successor = "a_second_clients_picture_keeps_the_old_run_until_the_reroute_is_accepted";
    assert!(
        test_names(include_str!("reroute_drain_seen_by_a_second_client.rs")).contains(&successor),
        "scenarios/reroute/reroute_drain_seen_by_a_second_client.rs has the test {successor}, the successor of an_output_edit_that_waits_for_a_cutover_holds_no_turn"
    );
}
