//! #566: at most 64 connections are open, and the last place is kept for an app window.
//! The next client gets close code 1013 and a reason; the open connections go on. Plan
//! #566, part 7: one function on one engine, one step after the other (N2 to N8).

use crate::wire_common::{
    HANG_GUARD, Socket, answer, closed, closed_for_size, connect, connect_as, send, too_big,
    two_frames, upgrade,
};

use engine::{Engine, Event, Universes};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::net::SocketAddr;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use tokio::task::block_in_place;
use tokio_tungstenite::tungstenite::protocol::frame::coding::Data;
use tokio_tungstenite::tungstenite::{Error, Message};

const WINDOW: &str = "tauri://localhost";
const WINDOWS_WINDOW: &str = "http://tauri.localhost";
const FOREIGN: &str = "http://example.com";

/// The close of a client that finds no place: code 1013, "Try Again Later" (IANA).
fn no_place() -> (u16, String) {
    (1013, "at most 64 connections".to_owned())
}

/// Whether `socket` holds a place: its `Query` gets a picture. A client with no place reads
/// the close 1013 first.
async fn placed(socket: &mut Socket) -> bool {
    let _ = socket.send(Message::text(json!("Query").to_string())).await;
    let next = tokio::time::timeout(HANG_GUARD, socket.next()).await;
    match next.expect("hang: nothing came") {
        Some(Ok(Message::Text(text))) => {
            let reply: Value = serde_json::from_str(&text).unwrap();
            assert!(reply.get("Picture").is_some(), "{reply}");
            true
        }
        Some(Ok(Message::Close(Some(frame)))) => {
            let close = (u16::from(frame.code), frame.reason.to_string());
            assert_eq!(close, no_place());
            false
        }
        other => panic!("no picture and no close: {other:?}"),
    }
}

/// A new app window asks again until it holds a place: a place goes back when the task of
/// its connection ends.
async fn until_placed(address: SocketAddr) -> Socket {
    tokio::time::timeout(HANG_GUARD, async {
        loop {
            let mut window = connect_as(address, WINDOW).await.unwrap();
            if placed(&mut window).await {
                return window;
            }
        }
    })
    .await
    .expect("hang: no place came back")
}

/// The answer of `GET /version`, read as text.
async fn version(address: SocketAddr) -> String {
    let mut tcp = TcpStream::connect(address).await.unwrap();
    let request = format!("GET /version HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n");
    tcp.write_all(request.as_bytes()).await.unwrap();
    let mut answer = String::new();
    let read = tokio::time::timeout(HANG_GUARD, tcp.read_to_string(&mut answer)).await;
    read.expect("hang: no version came").unwrap();
    answer
}

/// Reads `socket` to its end: replies and a close, a reset, or nothing more.
async fn ends(socket: &mut Socket) {
    tokio::time::timeout(HANG_GUARD, async {
        while let Some(Ok(message)) = socket.next().await {
            if matches!(message, Message::Close(_)) {
                return;
            }
        }
    })
    .await
    .expect("hang: the connection did not end");
}

/// The rows A1 to A9 of plan #566, one step after the other on one engine.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn sixty_four_connections_keep_their_places_and_the_next_gets_1013() {
    let (engine, sender, mut wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let served = tokio::spawn(engine_server::serve(listener, engine, sender, None, None));

    // N2, row A1 (floor T10): 63 clients with no `Origin` hold a place each
    let mut open = Vec::new();
    for _ in 0..63 {
        let mut client = connect(address).await;
        send(&mut client, &json!("Query")).await;
        assert!(answer(&mut client).await.get("Picture").is_some());
        open.push(client);
    }
    // N3, rows A3 and K4 (floor T11): the next one with no `Origin` gets no place
    let mut over = connect(address).await;
    assert_eq!(closed(&mut over).await, no_place(), "A3");
    // N4, row A6 at 63 (floor T12): a foreign page gets 403 and takes no place
    assert_eq!(connect_as(address, FOREIGN).await.err(), Some(403), "A6");
    // N5, rows A2, A5, A4, A6 at 64 and K5 (floor T13): the kept place is for a window
    let mut window = connect_as(address, WINDOW).await.unwrap();
    assert!(placed(&mut window).await, "A2: the last place");
    open.push(window);
    let mut second = connect_as(address, WINDOWS_WINDOW).await.unwrap();
    assert_eq!(closed(&mut second).await, no_place(), "A5");
    assert_eq!(connect_as(address, FOREIGN).await.err(), Some(403), "A6");
    let version = version(address).await;
    assert!(version.starts_with("HTTP/1.1 200"), "K5: {version}");
    for client in &mut open {
        assert!(placed(client).await, "the 64 go on");
    }

    // N6 (floor T14): at 64 open a press is in the very next frame of output 1
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let add = json!({"Send": {"command": {"SetOutput": {
        "output": 1,
        "kind": {"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}},
        "universes": {"first": 1, "count": 1},
        "rate": null,
    }}}});
    send(&mut open[0], &add).await;
    assert_eq!(answer(&mut open[0]).await, "Accepted");
    block_in_place(|| wakes.hold()).unwrap();
    wakes.events();
    let press = json!({"Send": {"command": {"SetChannel": {
        "channel": {"universe": 1, "address": 1}, "value": 77,
    }}}});
    send(&mut open[0], &press).await;
    assert_eq!(answer(&mut open[0]).await, "Accepted");
    tokio::time::timeout(HANG_GUARD, async {
        loop {
            let at = block_in_place(|| wakes.wake()).unwrap();
            let handed = wakes.events().into_iter().any(|event| {
                matches!(event, Event::Handed { output, at: handed, .. }
                    if output.slot() == 0 && handed == at)
            });
            if handed {
                return;
            }
        }
    })
    .await
    .expect("hang: no frame of output 1");
    // frames before the press carry 0: the first 77 is of the one wake after it
    let mut packet = [0; 1500];
    tokio::time::timeout(HANG_GUARD, async {
        while udp.recv(&mut packet).await.unwrap() <= 10 || packet[10] != 77 {}
    })
    .await
    .expect("hang: the press is not in the frame");
    wakes.run();

    // N7, rows A8 and K1 (floor T15): each way to end gives its place back, once
    open.pop().unwrap().close(None).await.unwrap();
    open.push(until_placed(address).await);
    drop(open.pop());
    open.push(until_placed(address).await);
    let mut big = open.pop().unwrap();
    for frame in two_frames(too_big(), Data::Text) {
        big.send(frame).await.unwrap();
    }
    assert_eq!(closed(&mut big).await, closed_for_size());
    open.push(until_placed(address).await);
    open.pop().unwrap().close(None).await.unwrap();
    // a window that leaves before the answer of its upgrade: no place taken, the callback
    // dropped, or the upgrade completes and its connection ends
    let mut leaves = TcpStream::connect(address).await.unwrap();
    let request = upgrade(address, Some(WINDOW));
    leaves.write_all(request.as_bytes()).await.unwrap();
    drop(leaves);
    open.push(until_placed(address).await);
    let mut last = connect_as(address, WINDOW).await.unwrap();
    assert!(!placed(&mut last).await, "no place went back twice");

    // N8, rows A9 and A7 (floor T16): at a stop each connection ends, no new client gets a
    // place, and `serve` ends once every place is back
    send(&mut open[0], &json!("Stop")).await;
    assert_eq!(answer(&mut open[0]).await, "Stopping");
    for client in &mut open {
        ends(client).await;
    }
    let after = tokio_tungstenite::connect_async(format!("ws://{address}/api"));
    let after = tokio::time::timeout(HANG_GUARD, after).await;
    match after.expect("hang: no answer after the stop") {
        Err(Error::Http(response)) => assert_eq!(response.status().as_u16(), 503),
        Err(Error::Io(_)) => {} // the listener closed at the stop
        Err(error) => panic!("a client after the stop: {error}"),
        Ok(_) => panic!("a client after the stop got a connection"),
    }
    tokio::time::timeout(HANG_GUARD, served)
        .await
        .expect("hang: serve did not end")
        .unwrap()
        .unwrap();
}
