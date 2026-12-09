//! #550: a message or a frame above 1 MiB closes its connection with code 1009 and a reason.
//! Every other connection goes on. Plan #550, part 7.

use crate::wire_common::{
    HANG_GUARD, Socket, answer, closed, closed_for_size, command, connect, send, serve, too_big,
    two_frames,
};

use engine::{Engine, Event, Universes};
use futures_util::SinkExt;
use serde_json::{Value, json};
use std::path::Path;
use std::time::Instant;
use std::{fs, process};
use tokio::net::UdpSocket;
use tokio::task::block_in_place;
use tokio_tungstenite::tungstenite::protocol::frame::coding::Data;

async fn stop(socket: &mut Socket) {
    send(socket, &json!("Stop")).await;
    assert_eq!(answer(socket).await, "Stopping");
}

/// A DDP receiver here, and the request that adds it as output 1 for universe 1, RGB.
async fn receiver() -> (UdpSocket, Value) {
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let address = udp.local_addr().unwrap().to_string();
    let add = json!({"Send": {"command": {"SetOutput": {
        "output": 1,
        "kind": {"Ddp": {"address": address, "color": "Rgb"}},
        "universes": {"first": 1, "count": 1},
        "rate": null,
    }}}});
    (udp, add)
}

/// Reads DDP packets until universe 1, address 1 is `value`. The DDP header is 10 bytes.
async fn until_packet(udp: &UdpSocket, value: u8) {
    let mut packet = [0; 1500];
    let mut last = None;
    let came = tokio::time::timeout(HANG_GUARD, async {
        while last != Some(value) {
            let size = udp.recv(&mut packet).await.unwrap();
            last = (size > 10).then_some(packet[10]);
        }
    })
    .await;
    assert!(
        came.is_ok(),
        "hang: 1/1 never came to {value}, last {last:?}"
    );
}

fn press(address: u16, value: u8) -> Value {
    json!({"Send": {"command": {"SetChannel": {
        "channel": {"universe": 1, "address": address},
        "value": value,
    }}}})
}

/// Table S, the hand: a connection closed for size lets go of what it held. Its Blackout
/// goes, and the press of another connection is on the wire again. Blackout moves only the
/// channels its rules name (#251): a Generic RGB at 1/1, its red to 0.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn a_connection_closed_for_size_lets_go_what_it_held() {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("size-{}", process::id()));
    fs::create_dir_all(&folder).unwrap();
    let file = "Generic-Generic-RGB.qxf";
    let here = Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixture-library/tests/definitions");
    fs::copy(here.join(file), folder.join(file)).unwrap();
    let (engine, sender) = Engine::start(Universes::ONE).unwrap();
    let address = serve(engine, sender, Some(folder)).await;
    let (udp, add) = receiver().await;
    let (mut desk, mut other) = (connect(address).await, connect(address).await);
    send(&mut other, &add).await;
    assert_eq!(answer(&mut other).await, "Accepted");
    let patch = json!({"Patch": {
        "name": "RGB", "maker": "Generic", "model": "Generic RGB", "mode": "RGB",
        "at": {"universe": 1, "address": 1},
    }});
    // the library is read in the background: the first patches may find nothing
    let started = Instant::now();
    loop {
        let reply = command(&mut other, patch.clone()).await;
        if reply != json!({"Refused": {"reason": "NoSuchFixture"}}) {
            assert_eq!(reply, json!({"Patched": {"fixture": 1}}));
            break;
        }
        assert!(started.elapsed() < HANG_GUARD, "hang: no library"); // guard
        tokio::task::yield_now().await;
    }
    send(&mut other, &press(1, 200)).await;
    assert_eq!(answer(&mut other).await, "Accepted");
    until_packet(&udp, 200).await;
    send(
        &mut desk,
        &json!({"Send": {"command": {"Blackout": {"on": true}}}}),
    )
    .await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    until_packet(&udp, 0).await;

    for frame in two_frames(too_big(), Data::Text) {
        desk.send(frame).await.unwrap();
    }
    assert_eq!(closed(&mut desk).await, closed_for_size());
    until_packet(&udp, 200).await;
    stop(&mut other).await;
}

/// The done-when of #550: while a message above 1 MiB comes on one connection, a press of
/// another connection is in the very next frame. The tick is held and let through one
/// wake at a time.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn a_press_of_another_connection_goes_on_while_a_message_above_1_mib_comes() {
    let (engine, sender, mut wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    // served while the clock runs: the server's first picture needs a wake
    let address = serve(engine, sender, None).await;
    let (mut desk, mut other) = (connect(address).await, connect(address).await);
    block_in_place(|| wakes.hold()).unwrap();
    let (udp, add) = receiver().await;
    send(&mut other, &add).await;
    assert_eq!(answer(&mut other).await, "Accepted");
    let [first, last] = two_frames(too_big(), Data::Text);
    desk.send(first).await.unwrap();
    send(&mut other, &press(1, 77)).await;
    assert_eq!(answer(&mut other).await, "Accepted");

    // the first frame of output 1 after the press
    let at = tokio::time::timeout(HANG_GUARD, async {
        loop {
            let at = block_in_place(|| wakes.wake()).unwrap();
            let handed = wakes.events().into_iter().any(|event| {
                matches!(event, Event::Handed { output, at: handed, .. }
                    if output.slot() == 0 && handed == at)
            });
            if handed {
                return at;
            }
        }
    })
    .await
    .expect("hang: no frame of output 1");
    let mut packet = [0; 1500];
    let size = tokio::time::timeout(HANG_GUARD, udp.recv(&mut packet)).await;
    let size = size.expect("hang: no packet came").unwrap();
    assert!(size > 10);
    assert_eq!(packet[10], 77, "the frame at {at:?}");

    desk.send(last).await.unwrap();
    assert_eq!(closed(&mut desk).await, closed_for_size());
    wakes.run();
    stop(&mut other).await;
}
