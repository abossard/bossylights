//! #550: a message or a frame above 1 MiB closes its connection with code 1009 and a reason;
//! the largest valid command passes, and every other connection goes on. Plan #550, part 7.

use crate::wire_common::{
    HANG_GUARD, MOST_MESSAGE, Socket, answer, closed, closed_for_size, command, connect, header,
    padded, raw, read_raw, send, serve, too_big, two_frames,
};

use engine::{Engine, Event, Universes};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::path::Path;
use std::time::Instant;
use std::{fs, process};
use tokio::io::AsyncWriteExt;
use tokio::net::UdpSocket;
use tokio::task::block_in_place;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::protocol::frame::coding::Data;

async fn served() -> SocketAddr {
    let (engine, sender) = Engine::start(Universes::ONE).unwrap();
    serve(engine, sender, None).await
}

/// Universe 1, address 3 in the picture that `other` gets now.
async fn level_3(other: &mut Socket) -> Value {
    send(other, &json!("Query")).await;
    answer(other).await["Picture"]["universes"][0][2].clone()
}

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

/// Rows R1 to R3: a message of exactly 1 MiB is read, in one frame or in two. A Ping of 125
/// bytes gets its Pong.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn a_message_of_1_mib_is_read_and_the_connection_stays() {
    let query = padded(&json!("Query"), MOST_MESSAGE);
    let text = Message::text(String::from_utf8(query.clone()).unwrap());
    let binary = Message::binary(vec![b' '; MOST_MESSAGE]);
    let not_a_command = json!({"Refused": {"reason": "NotACommand"}});
    let cases = [
        ("Text, one frame", vec![text], None),
        (
            "Text, two frames",
            two_frames(query, Data::Text).to_vec(),
            None,
        ),
        ("Binary, one frame", vec![binary], Some(not_a_command)),
    ];
    let address = served().await;
    let mut desk = connect(address).await;
    desk.send(Message::Ping(vec![7; 125].into())).await.unwrap();
    let pong = tokio::time::timeout(HANG_GUARD, desk.next()).await;
    let pong = pong.expect("hang: no Pong came").unwrap().unwrap();
    assert_eq!(pong, Message::Pong(vec![7; 125].into()));
    for (case, frames, expected) in cases {
        for frame in frames {
            desk.send(frame).await.unwrap();
        }
        let reply = answer(&mut desk).await;
        match expected {
            Some(expected) => assert_eq!(reply, expected, "{case}"),
            None => assert!(reply.get("Picture").is_some(), "{case}: {reply}"),
        }
    }
    stop(&mut desk).await;
}

/// Rows R4 and M7, table S Idle: a message above 1 MiB in two frames, Text or Binary. The
/// close is the next thing the client reads, and nothing of the message was parsed.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn a_message_above_1_mib_closes_its_connection_with_1009() {
    let address = served().await;
    let mut other = connect(address).await;
    for kind in [Data::Text, Data::Binary] {
        let mut desk = connect(address).await;
        for frame in two_frames(too_big(), kind) {
            desk.send(frame).await.unwrap();
        }
        assert_eq!(closed(&mut desk).await, closed_for_size(), "{kind:?}");
        assert_eq!(level_3(&mut other).await, 0, "{kind:?}");
    }
    stop(&mut other).await;
}

/// Rows R1 and M1: the largest valid command, a Save as with the longest path, each
/// character escaped (plan #550, part 3), is read and answered.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn the_largest_valid_command_is_answered() {
    let escaped = |text: &str| -> String {
        text.chars()
            .map(|c| format!("\\u{:04x}", u32::from(c)))
            .collect()
    };
    let path = format!("/{}.bossylights", "\u{1}".repeat(131_059));
    assert_eq!(path.len(), 128 * 1024);
    let save_as = format!(
        r#"{{"{}":{{"{}":"{}"}}}}"#,
        escaped("SaveShowAs"),
        escaped("path"),
        escaped(&path)
    );
    assert_eq!(save_as.len(), 786_528);
    let address = served().await;
    let mut desk = connect(address).await;
    desk.send(Message::text(save_as)).await.unwrap();
    let cannot_write = json!({"SaveFailed": {"why": "CannotWrite"}});
    assert_eq!(answer(&mut desk).await, cannot_write);
    send(&mut desk, &json!("Query")).await;
    assert!(answer(&mut desk).await.get("Picture").is_some());
    stop(&mut desk).await;
}

/// Row R5 with the payload: the engine reads only the header, so TCP can reset the
/// connection. The test asserts only what is always true: no reply comes, and if a close
/// frame comes, it is the close for size.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn a_frame_above_1_mib_with_its_payload_gets_no_reply() {
    let address = served().await;
    let (mut sink, mut stream) = connect(address).await.split();
    let text = Message::text(String::from_utf8(too_big()).unwrap());
    let sending = tokio::spawn(async move { sink.send(text).await.is_ok() });
    let first = tokio::time::timeout(HANG_GUARD, stream.next()).await;
    match first.expect("hang: the stream did not end") {
        Some(Ok(Message::Close(Some(frame)))) => {
            let close = (u16::from(frame.code), frame.reason.to_string());
            assert_eq!(close, closed_for_size());
        }
        Some(Err(_)) | None => {}
        Some(Ok(message)) => panic!("not the end: {message:?}"),
    }
    let _ = tokio::time::timeout(HANG_GUARD, sending)
        .await
        .expect("hang: the send did not end");
    stop(&mut connect(address).await).await;
}

/// Rows R5 and M2: the header of one frame says 1 MiB and 1 byte, and no payload follows.
/// The close comes at once: the engine does not wait for the payload. Each opcode: Text,
/// Binary, Continuation, Ping, Pong (RFC 6455 section 5.2).
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn a_frame_header_above_1_mib_closes_at_once() {
    let address = served().await;
    for (opcode, name) in [
        (0x1, "Text"),
        (0x2, "Binary"),
        (0x0, "Continuation"),
        (0x9, "Ping"),
        (0xA, "Pong"),
    ] {
        let mut tcp = raw(address).await;
        let size = u64::try_from(MOST_MESSAGE + 1).unwrap();
        tcp.write_all(&header(opcode, size)).await.unwrap();
        let mut socket = read_raw(tcp).await;
        assert_eq!(closed(&mut socket).await, closed_for_size(), "{name}");
    }
    stop(&mut connect(address).await).await;
}

/// Rows R6 and R8: a Ping of 126 bytes is a protocol error, and a client that drops TCP
/// after the upgrade ends its connection. Neither gets a close frame, and the engine
/// answers the next client.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn a_protocol_error_or_a_dropped_client_ends_with_no_close_frame() {
    let address = served().await;
    let mut tcp = raw(address).await;
    let mut ping = header(0x9, 126);
    ping.extend([0; 126]);
    tcp.write_all(&ping).await.unwrap();
    let mut socket = read_raw(tcp).await;
    let end = tokio::time::timeout(HANG_GUARD, socket.next()).await;
    let end = end.expect("hang: the connection did not end");
    assert!(matches!(end, None | Some(Err(_))), "{end:?}");
    drop(raw(address).await);
    let mut third = connect(address).await;
    send(&mut third, &json!("Query")).await;
    assert!(answer(&mut third).await.get("Picture").is_some());
    stop(&mut third).await;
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
