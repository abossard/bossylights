//! #530: a press behind a slow output edit on its own connection reaches the output while
//! the edit waits. The socket table in docs/engine.md.

use crate::wire_common::{HANG_GUARD, answer, connect, send, serve};

use engine::{Engine, Universes};
use serde_json::{Value, json};
use std::sync::mpsc;
use tokio::net::UdpSocket;

/// A DDP receiver here, and the `SetOutput` of `output` for `universe`, RGB, to it.
async fn receiver(output: u8, universe: u16) -> (UdpSocket, Value) {
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let address = udp.local_addr().unwrap().to_string();
    let set = json!({"Send": {"command": {"SetOutput": {
        "output": output,
        "kind": {"Ddp": {"address": address, "color": "Rgb"}},
        "universes": {"first": universe, "count": 1},
        "rate": null,
    }}}});
    (udp, set)
}

fn press(value: u8) -> Value {
    json!({"Send": {"command": {"SetChannel": {
        "channel": {"universe": 1, "address": 1},
        "value": value,
    }}}})
}

// proves: f-engine, f-reroute
#[tokio::test(flavor = "multi_thread")]
async fn press_41_behind_a_held_output_open_reaches_the_output_while_the_open_waits() {
    let (opening, opened) = tokio::sync::oneshot::channel();
    let (release, released) = mpsc::channel::<()>();
    let mut opening = Some(opening);
    let mut opens = 0;
    // The second open, of output 2, waits until the test releases it or ends.
    let open: engine::Open = Box::new(move |kind| {
        opens += 1;
        if opens == 2 {
            if let Some(opening) = opening.take() {
                let _ = opening.send(());
            }
            let _ = released.recv();
        }
        outputs::open(kind)
    });
    let (engine, sender) = Engine::start_with(Universes::new(2).unwrap(), open).unwrap();
    let address = serve(engine, sender, None).await;
    let mut desk = connect(address).await;
    let (first_udp, first) = receiver(1, 1).await;
    send(&mut desk, &first).await;
    assert_eq!(answer(&mut desk).await, "Accepted", "output 1");
    let (_second_udp, second) = receiver(2, 2).await;
    send(&mut desk, &second).await;
    tokio::time::timeout(HANG_GUARD, opened)
        .await
        .expect("hang: no open began")
        .unwrap();

    // requests 2 to 41 of this connection, behind its held edit
    for value in 1..=40 {
        send(&mut desk, &press(value)).await;
    }
    let (mut packet, mut seen) = ([0; 1500], 0);
    let reached = tokio::time::timeout(HANG_GUARD, async {
        while seen != 40 {
            let size = first_udp.recv(&mut packet).await.unwrap();
            // the DDP header is 10 bytes: byte 10 is universe 1, address 1
            if size > 10 {
                seen = packet[10];
            }
        }
    })
    .await;
    release.send(()).unwrap();
    assert!(
        reached.is_ok(),
        "hang: output 1 shows {seen}, not request 41 (40), while the open waits"
    );

    // the replies in request order: the edit, then each press
    assert_eq!(answer(&mut desk).await, "Accepted", "output 2");
    for value in 1..=40 {
        assert_eq!(answer(&mut desk).await, "Accepted", "press {value}");
    }
    send(&mut desk, &json!("Stop")).await;
    assert_eq!(answer(&mut desk).await, "Stopping");
}
