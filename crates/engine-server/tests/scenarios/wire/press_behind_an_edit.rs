//! #530: a press behind a slow output edit on its own connection reaches the output while
//! the edit waits. The socket table in docs/engine.md.

use crate::wire_common::{answer, connect, send, serve};

use engine::Engine;
use engine_core::Universes;
use serde_json::{Value, json};
use std::sync::mpsc;
use tokio::net::UdpSocket;
use tokio::task::block_in_place;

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
    let (engine, sender, wakes) = Engine::start_stepped(Universes::new(2).unwrap(), open).unwrap();
    // served while the clock runs: the server's first picture needs a wake
    let address = serve(engine, sender, None).await;
    let mut desk = connect(address).await;
    block_in_place(|| wakes.hold()).unwrap();
    let (first_udp, first) = receiver(1, 1).await;
    send(&mut desk, &first).await;
    assert_eq!(answer(&mut desk).await, "Accepted", "output 1");
    let (_second_udp, second) = receiver(2, 2).await;
    send(&mut desk, &second).await;
    opened.await.unwrap();

    // requests 2 to 41 of this connection, behind its held edit
    for value in 1..=40 {
        send(&mut desk, &press(value)).await;
    }
    // each wake hands output 1 a frame: wake until the frame of press 40 is on the socket
    let (mut packet, mut seen) = ([0; 1500], 0);
    while seen != 40 {
        block_in_place(|| wakes.wake()).unwrap();
        block_in_place(|| wakes.written()).unwrap();
        while let Ok(size) = first_udp.try_recv(&mut packet) {
            // the DDP header is 10 bytes: byte 10 is universe 1, address 1
            if size > 10 {
                seen = packet[10];
            }
        }
    }
    release.send(()).unwrap();

    // the replies in request order: the edit, then each press
    assert_eq!(answer(&mut desk).await, "Accepted", "output 2");
    for value in 1..=40 {
        assert_eq!(answer(&mut desk).await, "Accepted", "press {value}");
    }
    wakes.run();
    send(&mut desk, &json!("Stop")).await;
    assert_eq!(answer(&mut desk).await, "Stopping");
}
