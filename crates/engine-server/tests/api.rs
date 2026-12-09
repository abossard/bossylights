//! End to end: a client adds a DDP output over the WebSocket, sends "set channel", and
//! sees it in the state stream and in the bytes on the DDP socket in the next frame.

mod common;
#[path = "api/stop_send.rs"]
mod stop_send;

use common::{
    HANG_GUARD, Heard, Socket, answer, closed, closed_for_size, command, connect as open,
    read_to_here, send, taken, too_big, two_frames,
};
use engine::{Engine, Event, Universes};
use futures_util::{FutureExt, SinkExt, StreamExt};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use tokio::task::JoinHandle;
use tokio::task::block_in_place;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::protocol::frame::coding::Data;

async fn connect() -> Socket {
    let (_, socket, _) = start().await;
    socket
}

/// A served engine: its address, a connection, and the server's task.
async fn start() -> (SocketAddr, Socket, JoinHandle<std::io::Result<Engine>>) {
    let (engine, sender) = Engine::start(Universes::new(2).unwrap()).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let served = tokio::spawn(engine_server::serve(listener, engine, sender, None, None));
    (address, open(address).await, served)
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

/// The next DDP packet: header and data.
async fn packet(udp: &UdpSocket) -> Vec<u8> {
    let mut packet = vec![0; 1500];
    let size = tokio::time::timeout(HANG_GUARD, udp.recv(&mut packet))
        .await
        .expect("hang: no packet came")
        .unwrap();
    packet.truncate(size);
    packet
}

/// The next message from the engine, as JSON.
async fn next(socket: &mut Socket) -> Value {
    let message = tokio::time::timeout(HANG_GUARD, socket.next())
        .await
        .expect("hang: no message came")
        .unwrap()
        .unwrap();
    serde_json::from_str(message.to_text().unwrap()).unwrap()
}

fn set(universe: u16, address: u16, value: u16) -> Value {
    json!({"Send": {"command": {"SetChannel": {
        "channel": {"universe": universe, "address": address},
        "value": value,
    }}}})
}

#[tokio::test]
async fn save_replies_and_subscriptions_stay_current_while_the_tick_is_held() {
    async fn expect_show(desk: &mut Socket, observer: &mut Socket, wanted: &str) {
        send(desk, &json!("Query")).await;
        assert_eq!(answer(desk).await["Picture"]["show"], wanted);
        // A frame from before the hold may still be in the socket's buffer.
        loop {
            let reply = next(observer).await;
            if reply["Changed"]["show"] == wanted {
                break;
            }
        }
    }

    let folder = tempfile::tempdir().unwrap();
    let file = folder
        .path()
        .join(format!("{}.bossylights", "Nuit-été".repeat(16)));
    let (engine, sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    let address = common::serve(engine, sender, None).await;
    let (mut desk, mut observer) = (open(address).await, open(address).await);
    wakes.hold().unwrap();
    let frame = wakes.woke();
    send(&mut observer, &json!("Subscribe")).await;
    assert_eq!(next(&mut observer).await["Picture"]["show"], "None");

    // One batch from one client. Save as must write the preceding edit to disk
    // before its reply, even when the tick has not displayed that edit yet.
    let patch = json!({"Send": {"command": {"PatchStrip": {
        "name": "Bar", "pixels": 1, "color": "Rgb", "at": {"universe": 1, "address": 1}
    }}}});
    let save_as = |path: &std::path::Path| json!({"SaveShowAs": {"path": path}});
    for request in [patch, save_as(&file)] {
        desk.feed(Message::text(request.to_string())).await.unwrap();
    }
    desk.flush().await.unwrap();
    assert_eq!(answer(&mut desk).await, json!({"Patched": {"fixture": 1}}));
    assert_eq!(answer(&mut desk).await, "Accepted");
    expect_show(&mut desk, &mut observer, "Kept").await;
    let saved: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    assert_eq!(saved["patch"][0]["name"], "Bar");

    let retry = json!("RetrySave");
    let staging = engine_server::show::saving(&file);
    std::fs::create_dir(&staging).unwrap();
    send(&mut desk, &retry).await;
    assert_eq!(
        answer(&mut desk).await,
        json!({"SaveFailed":{"why":"CannotWrite"}})
    );
    expect_show(&mut desk, &mut observer, "NotSaved").await;
    std::fs::remove_dir(staging).unwrap();
    send(&mut desk, &retry).await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    expect_show(&mut desk, &mut observer, "Kept").await;

    let same_file = save_as(&folder.path().join("Encore.bossylights"));
    tokio::join!(send(&mut desk, &same_file), send(&mut observer, &same_file));
    let (first, second) = tokio::join!(answer(&mut desk), answer(&mut observer));
    let exists = json!({"SaveFailed":{"why":"AlreadyExists"}});
    assert!(
        first == "Accepted" && second == exists || first == exists && second == "Accepted",
        "two clients choosing the same new file: {first}, {second}"
    );
    assert_eq!(wakes.woke(), frame);
    wakes.run();
}

#[tokio::test]
async fn subscribed_requests_skip_queued_health() {
    let (address, mut desk, _) = start().await;
    let (udp, attach) = receiver().await;
    let mut clients = [open(address).await, open(address).await];
    for socket in &mut clients {
        send(socket, &json!("Subscribe")).await;
        assert!(next(socket).await.get("Picture").is_some());
    }
    send(&mut desk, &attach).await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    assert_eq!(&packet(&udp).await[10..], &[0; 510]);

    let mut received = Vec::new();
    for (socket, request) in clients.into_iter().zip([set(1, 1, 91), json!("Query")]) {
        let mut socket = std::pin::pin!(socket.peekable());
        // Leave the first Health at the head of this client's queue.
        tokio::time::timeout(HANG_GUARD, async {
            loop {
                let message = socket.as_mut().peek().await.unwrap().as_ref().unwrap();
                let reply: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
                if reply.get("Health").is_some() {
                    break;
                }
                socket.next().await.unwrap().unwrap();
            }
        })
        .await
        .expect("hang: the first Health after attach");
        socket
            .send(Message::text(request.to_string()))
            .await
            .unwrap();
        let reply = answer(&mut socket).await;
        received.push(if reply.get("Picture").is_some() {
            json!("Picture")
        } else {
            reply
        });
    }
    assert_eq!(received, [json!("Accepted"), json!("Picture")]);
    tokio::time::timeout(HANG_GUARD, async { while packet(&udp).await[10] != 91 {} })
        .await
        .expect("hang: channel 1 reaches the DDP output");
}

/// docs/engine.md: health at most once per 500 ms of engine time. The first Health may
/// picture an older time than the pictures after it; the second still waits 500 ms from
/// the first one's engine time. That a snapshot requested before a send never starts the
/// wait is the `HealthPacing` table's cell (`health_pacing_follows_its_table`).
#[test]
fn a_second_health_comes_no_closer_than_500_ms_of_engine_time_to_the_first() {
    let reader = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let sockets = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .unwrap();
    for request in ["Query", "Subscribe"] {
        sockets.block_on(check_health_spacing(request, &reader));
    }
}

async fn check_health_spacing(request: &str, reader: &tokio::runtime::Runtime) {
    async fn published(desk: &mut Socket, wakes: &engine::Wakes, at: Duration) {
        let previous = wakes.woke();
        tokio::time::timeout(HANG_GUARD, async {
            loop {
                assert_eq!(wakes.wake_at(at).unwrap(), at);
                send(desk, &json!("Query")).await;
                let picture = answer(desk).await;
                if picture["Picture"]["state"]["frame"].as_u64().unwrap() > previous {
                    break;
                }
            }
        })
        .await
        .expect("hang: the reader publishes a new frame");
    }

    let (first_udp, first_attach) = receiver().await;
    let (second_udp, mut second_attach) = receiver().await;
    second_attach["Send"]["command"]["SetOutput"]["output"] = json!(2);
    let slow_address = second_udp.local_addr().unwrap();
    let (opening, opened) = std::sync::mpsc::channel();
    let (release, released) = std::sync::mpsc::channel();
    let slow_open: engine::Open = Box::new(move |kind| {
        if matches!(kind, engine::OutputKind::Ddp { address, .. } if SocketAddr::V4(address) == slow_address)
        {
            opening.send(()).unwrap();
            released
                .recv_timeout(HANG_GUARD)
                .expect("hang: the test did not release the open");
        }
        outputs::open(kind)
    });
    let (engine, sender, wakes) = Engine::start_stepped(Universes::ONE, slow_open).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let mut serving = Box::pin(engine_server::serve(listener, engine, sender, None, None));
    // Start the reader on its own runtime. Once serve waits for a connection,
    // the sockets can run even while the test holds the reader between polls.
    {
        let _reader = reader.enter();
        assert!(serving.as_mut().now_or_never().is_none());
    }
    let served = tokio::spawn(serving);
    let (mut desk, mut subscriber) = (open(address).await, open(address).await);
    tokio::task::block_in_place(|| wakes.hold()).unwrap();
    let before = tokio::task::block_in_place(|| wakes.wake()).unwrap();
    let publish = |desk: &mut Socket, at| {
        tokio::task::block_in_place(|| reader.block_on(published(desk, &wakes, at)));
    };
    send(&mut subscriber, &json!("Subscribe")).await;
    assert_eq!(
        next(&mut subscriber).await["Picture"]["health"]["outputs"],
        json!([])
    );
    // Sample the Picture's delivery time before the socket blocks on the open.
    send(&mut subscriber, &json!("Query")).await;
    assert!(answer(&mut subscriber).await.get("Picture").is_some());
    for _ in 0..2 {
        publish(&mut desk, before);
    }
    send(&mut subscriber, &json!("Query")).await;
    assert!(answer(&mut subscriber).await.get("Picture").is_some());

    for request in [set(1, 1, 91), first_attach] {
        send(&mut desk, &request).await;
        assert_eq!(answer(&mut desk).await, "Accepted");
    }
    // The open waits on the subscriber's worker: its socket keeps sending pictures and health.
    send(&mut subscriber, &second_attach).await;
    tokio::task::spawn_blocking(move || opened.recv_timeout(HANG_GUARD))
        .await
        .unwrap()
        .expect("hang: no open began");
    let first = before + Duration::from_secs(1);
    publish(&mut desk, first);
    assert_eq!(packet(&first_udp).await[10], 91);

    // Fill the reader's outstanding request at the old time. Leave the reader
    // paused so it can only collect that snapshot after the first Health.
    assert_eq!(wakes.wake_at(first).unwrap(), first);
    // The first Health pictures `first` at the latest: no second one before
    // `first` + 500 ms, whichever snapshot starts the wait.
    let now = first + Duration::from_millis(400);
    wakes.set_time(now);
    release.send(()).unwrap();
    // The first Health may go out before the open's reply, or after it.
    let (mut accepted, mut health) = (false, false);
    while !(accepted && health) {
        let reply = next(&mut subscriber).await;
        if let Some(reply) = reply.get("Health") {
            let rows = reply["health"]["outputs"].as_array().unwrap();
            assert_eq!(rows.len(), 1);
            assert_eq!(rows[0]["output"], 1);
            health = true;
        } else if reply == "Accepted" {
            accepted = true;
        }
    }
    // A reply on the same socket confirms the preceding send has finished.
    send(&mut subscriber, &json!(request)).await;
    let frame = answer(&mut subscriber).await["Picture"]["state"]["frame"]
        .as_u64()
        .expect("the frame before the reader resumes");
    // Let the socket see the in-flight snapshot before granting a fresh wake.
    tokio::task::block_in_place(|| {
        reader.block_on(async {
            loop {
                let reply = next(&mut subscriber).await;
                if reply["Changed"]["state"]["frame"]
                    .as_u64()
                    .is_some_and(|next_frame| next_frame > frame)
                {
                    break;
                }
            }
        });
    });
    send(&mut subscriber, &json!("Query")).await;
    assert!(answer(&mut subscriber).await.get("Picture").is_some());
    publish(&mut desk, now);
    assert_eq!(packet(&second_udp).await[10], 91);
    let due = now + Duration::from_millis(500);
    for at in [
        now,
        first + Duration::from_millis(500) - Duration::from_nanos(1),
    ] {
        // At `now` this is a fresh snapshot requested after the first Health.
        publish(&mut desk, at);
        // One Query can race the new frame. The next drains any Health the
        // socket sent once that frame was already available to it.
        for _ in 0..2 {
            send(&mut subscriber, &json!("Query")).await;
            loop {
                let reply = next(&mut subscriber).await;
                assert!(
                    reply.get("Health").is_none(),
                    "second Health {:?} after the first ({request}): {reply}",
                    at - first
                );
                if reply.get("Picture").is_some() {
                    break;
                }
            }
        }
    }
    publish(&mut desk, due);
    loop {
        if let Some(health) = next(&mut subscriber).await.get("Health") {
            let rows = health["health"]["outputs"].as_array().unwrap();
            assert_eq!(rows.len(), 2);
            assert_eq!(rows[1]["output"], 2);
            break;
        }
    }
    send(&mut desk, &json!("Stop")).await;
    assert_eq!(answer(&mut desk).await, "Stopping");
    tokio::task::block_in_place(|| reader.block_on(served))
        .unwrap()
        .unwrap();
}

#[tokio::test]
async fn set_channel_reaches_the_state_stream_and_the_ddp_socket_in_the_next_frame() {
    let mut socket = connect().await;
    let (udp, add) = receiver().await;

    send(&mut socket, &json!("Subscribe")).await;
    let picture = next(&mut socket).await;
    let universes = &picture["Picture"]["universes"];
    assert_eq!(universes.as_array().map(Vec::len), Some(2));
    assert_eq!(picture["Picture"]["state"]["outputs"][0], json!(null));

    send(&mut socket, &add).await;
    assert_eq!(answer(&mut socket).await, json!("Accepted"));
    let first = packet(&udp).await;
    assert_eq!(
        first[..4],
        [0x41, 1, 0x0B, 1],
        "flags, sequence, RGB, destination"
    );
    assert_eq!(first.len(), 10 + 510, "170 RGB pixels of universe 1");
    assert!(first[10..].iter().all(|level| *level == 0));

    // Forget the packets sent so far: the next one is computed after the command left.
    let mut stale = vec![0; 1500];
    while udp.try_recv(&mut stale).is_ok() {}
    send(&mut socket, &set(1, 3, 200)).await;
    assert_eq!(answer(&mut socket).await, json!("Accepted"));
    // Frames computed while the command travelled may still lack it: read until one has it.
    let started = Instant::now();
    let carried = loop {
        let frame = packet(&udp).await;
        if frame[10 + 2] == 200 {
            break frame;
        }
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: channel 3 never arrived"
        );
    };
    let others = carried[10..].iter().enumerate().filter(|(n, _)| *n != 2);
    assert!(others.into_iter().all(|(_, level)| *level == 0));

    let expected = json!({"universe": 1, "address": 3, "value": 200});
    loop {
        let reply = next(&mut socket).await;
        let changed = &reply["Changed"];
        if changed["channels"]
            .as_array()
            .is_some_and(|c| c.contains(&expected))
        {
            let output = &changed["state"]["outputs"][0];
            assert_eq!(output["rate"], json!("60"), "the default for DDP");
            assert!(output["counters"]["accepted"].as_u64() > Some(0));
            break;
        }
    }
    // The packet is checked above; the status may come a wake later: what came of a frame is
    // counted when its box comes back from the output's thread (#174).
    let started = Instant::now();
    loop {
        let reply = next(&mut socket).await;
        if reply["Changed"]["state"]["outputs"][0]["status"] == json!("Running") {
            break;
        }
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: the output never ran"
        );
    }
}

#[tokio::test]
async fn a_request_that_cannot_be_right_is_refused_and_changes_nothing() {
    let mut socket = connect().await;
    let (udp, add) = receiver().await;
    send(&mut socket, &add).await;
    assert_eq!(answer(&mut socket).await, json!("Accepted"));
    let refused = |reason: Value| json!({"Refused": {"reason": reason}});
    let group = |members: usize| {
        let members = vec![json!({"Fixture": {"fixture": 1}}); members];
        json!({"Send": {"command": {"SetGroup": {"name": "g", "members": members}}}})
    };
    let address = udp.local_addr().unwrap().to_string();
    let here = json!({"Ddp": {"address": address, "color": "Rgb"}});
    // (request, reply)
    let cases = [
        (
            set(3, 1, 9),
            refused(json!({"NoSuchUniverse": {"universes": 2}})),
        ),
        (
            set(0, 1, 9),
            refused(json!({"NoSuchUniverse": {"universes": 2}})),
        ),
        (set(1, 0, 9), refused(json!("NoSuchAddress"))),
        (set(1, 513, 9), refused(json!("NoSuchAddress"))),
        (set(1, 1, 256), refused(json!("NotACommand"))),
        (
            json!({"Send": {"command": "Tick"}}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"Tick": {"now": 0}}}}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"Handed": {"output": 1, "outcome": "Failed"}}}}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"RemoveOutput": {"output": 0}}}}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"RemoveOutput": {"output": 17}}}}),
            refused(json!("NotACommand")),
        ),
        (
            output(here.clone(), json!({"first": 2, "count": 2}), json!(null)),
            refused(json!({"NoSuchUniverse": {"universes": 2}})),
        ),
        (
            output(here.clone(), json!({"first": 1, "count": 1}), json!("50")),
            refused(json!("NotACommand")),
        ),
        (
            output(json!("Mock"), json!({"first": 1, "count": 1}), json!(null)),
            refused(json!("NotACommand")),
        ),
        (
            output(
                json!({"Ddp": {"address": "wled.local:4048", "color": "Rgb"}}),
                json!({"first": 1, "count": 1}),
                json!(null),
            ),
            refused(json!("NotACommand")),
        ),
        (
            output(
                json!({"Ddp": {"address": "127.0.0.1:0", "color": "Rgb"}}),
                json!({"first": 1, "count": 1}),
                json!(null),
            ),
            refused(json!({"CannotOpen": {"why": {"Device": {"with": null}}}})),
        ),
        (
            output(
                json!({"DmxUsbPro": {"adapter": 1}}),
                json!({"first": 1, "count": 2}),
                json!(null),
            ),
            refused(json!({"TooManyUniverses": {"most": 1}})),
        ),
        (
            output(
                json!({"DmxUsbPro": {"adapter": 0}}),
                json!({"first": 1, "count": 1}),
                json!(null),
            ),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": "Explode"}}),
            refused(json!("NotACommand")),
        ),
        // a group takes 512 members at most: the 512th is checked, the 513th is refused
        (group(512), refused(json!("NotPatched"))),
        (
            group(513),
            refused(json!({"TooManyMembers": {"most": 512}})),
        ),
        (
            json!({"Send": {"command": {"SetGroup": {"name": "g", "members": [{"Group": {"group": "g"}}]}}}}),
            refused(json!("NotACommand")),
        ),
        (json!("Hello"), refused(json!("NotACommand"))),
        (
            json!({"Blackout": {"on": true}}),
            refused(json!("NotACommand")),
        ),
        // A key nobody knows, or a known one misspelled, at every level a client writes.
        (
            json!({"Send": {"command": {"SetChannel": {
                "channel": {"universe": 1, "address": 1}, "value": 200, "vlaue": 200,
            }}}}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"SetChannel": {
                "channel": {"universe": 1, "address": 1, "adress": 2}, "value": 200,
            }}}}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"Blackout": {"on": true, "off": true}}}}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"ReleaseChannel": {
                "channel": {"universe": 1, "address": 1}, "all": true,
            }}}}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"RemoveOutput": {"output": 1, "outputs": 2}}}}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"SetOutput": {
                "output": 2, "kind": here.clone(), "universes": {"first": 1, "count": 1}, "Rate": "30",
            }}}}),
            refused(json!("NotACommand")),
        ),
        (
            output(
                here.clone(),
                json!({"first": 1, "count": 1, "last": 1}),
                json!(null),
            ),
            refused(json!("NotACommand")),
        ),
        (
            output(
                json!({"Ddp": {"address": address, "color": "Rgb", "colour": "Rgbw"}}),
                json!({"first": 1, "count": 1}),
                json!(null),
            ),
            refused(json!("NotACommand")),
        ),
        (
            output(
                json!({"DmxUsbPro": {"adapter": 1, "adaptor": 2}}),
                json!({"first": 1, "count": 1}),
                json!(null),
            ),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"Blackout": {"on": true}}, "now": true}}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"Blackout": {"on": true}}}, "Query": null}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Search": {"text": "dimmer", "limit": 1}}),
            refused(json!("NotACommand")),
        ),
        // an acceptable delay: on an output that is set, and never 0 or below
        (delay(2, json!(5_000)), refused(json!("NoSuchOutput"))),
        (delay(1, json!(0)), refused(json!("NotACommand"))),
        (delay(1, json!(-1)), refused(json!("NotACommand"))),
        (
            delay(1, json!(4_294_967_296_u64)),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Send": {"command": {"SetAcceptableDelay": {"output": 1, "delay_ms": 5}}}}),
            refused(json!("NotACommand")),
        ),
        (
            json!({"Fixture": {"maker": "Generic", "model": "Dimmer", "mode": "1"}}),
            refused(json!("NotACommand")),
        ),
    ];
    for (request, reply) in cases {
        send(&mut socket, &request).await;
        assert_eq!(answer(&mut socket).await, reply, "{request}");
    }
    socket.send(Message::text("not json")).await.unwrap();
    assert_eq!(answer(&mut socket).await, refused(json!("NotACommand")));

    send(&mut socket, &json!("Query")).await;
    let picture = answer(&mut socket).await;
    let universes = picture["Picture"]["universes"].as_array().unwrap();
    let levels = universes.iter().flat_map(|u| u.as_array().unwrap());
    assert!(levels.into_iter().all(|level| level == 0));
    let state = &picture["Picture"]["state"];
    assert_eq!(state["blackout"], json!(false));
    assert_eq!(state["master"], json!(255), "Master full at start");
    assert_eq!(state["outputs"][1], json!(null), "no second output");
    assert_eq!(
        picture["Picture"]["project"]["acceptable_delays_us"],
        json!(vec![Value::Null; 16]),
        "no acceptable delay"
    );
    let master = json!({"Send": {"command": {"SetMaster": {"level": 128}}}});
    send(&mut socket, &master).await;
    assert_eq!(answer(&mut socket).await, json!("Accepted"));
    let started = std::time::Instant::now();
    loop {
        send(&mut socket, &json!("Query")).await;
        if answer(&mut socket).await["Picture"]["state"]["master"] == json!(128) {
            break;
        }
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: the picture never showed Master 128"
        );
    }
    // Forget the packets sent before the refused requests: the next one is computed after them.
    let mut stale = vec![0; 1500];
    while udp.try_recv(&mut stale).is_ok() {}
    let last = packet(&udp).await;
    assert!(last[10..].iter().all(|level| *level == 0));
}

/// A request that sets output 2.
fn output(kind: Value, universes: Value, rate: Value) -> Value {
    json!({"Send": {"command": {"SetOutput": {
        "output": 2, "kind": kind, "universes": universes, "rate": rate,
    }}}})
}

/// A request that sets the acceptable delay of `output`.
fn delay(output: u8, delay_us: Value) -> Value {
    json!({"Send": {"command": {"SetAcceptableDelay": {"output": output, "delay_us": delay_us}}}})
}

/// #318 P1e-1: the number a user sets on an output is in the project with it, until it
/// is cleared or the output goes.
#[tokio::test]
async fn an_outputs_acceptable_delay_is_in_the_project_until_cleared_or_removed() {
    let mut socket = connect().await;
    let (_udp, add) = receiver().await;
    send(&mut socket, &add).await;
    assert_eq!(answer(&mut socket).await, json!("Accepted"));
    let remove = json!({"Send": {"command": {"RemoveOutput": {"output": 1}}}});
    // (request, output 1's acceptable delay after it)
    let steps = [
        (delay(1, json!(80_000)), json!(80_000)),
        (delay(1, json!(null)), json!(null)),
        (delay(1, json!(4_294_967_295_u32)), json!(4_294_967_295_u32)),
        (remove, json!(null)),
    ];
    for (request, number) in steps {
        send(&mut socket, &request).await;
        assert_eq!(answer(&mut socket).await, json!("Accepted"), "{request}");
        let started = Instant::now();
        loop {
            send(&mut socket, &json!("Query")).await;
            let picture = answer(&mut socket).await;
            if picture["Picture"]["project"]["acceptable_delays_us"][0] == number {
                break;
            }
            assert!(
                started.elapsed() < HANG_GUARD, // guard
                "hang: {request}: the picture never showed {number}"
            );
        }
    }
    send(&mut socket, &delay(1, json!(5_000))).await;
    assert_eq!(
        answer(&mut socket).await,
        json!({"Refused": {"reason": "NoSuchOutput"}}),
        "a removed output takes no number"
    );
}

#[tokio::test]
async fn the_plain_routes_answer_in_text() {
    let (address, _socket, _served) = start().await;
    let version = wire::API_VERSION.to_string();
    // (route, body)
    let cases = [("/health", "ok"), ("/version", version.as_str())];
    for (route, body) in cases {
        let mut stream = TcpStream::connect(address).await.unwrap();
        let request = format!("GET {route} HTTP/1.0\r\nHost: {address}\r\n\r\n");
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).await.unwrap();
        let lower = response.to_lowercase();
        assert!(lower.starts_with("http/1.0 200"), "{route}: {response}");
        assert!(
            lower.contains("access-control-allow-origin: *"),
            "{route}: {response}"
        );
        assert!(
            response.ends_with(&format!("\r\n\r\n{body}")),
            "{route}: {response}"
        );
    }
}

/// What a subscriber saw of one frame: the state, and the levels it built from the stream.
type Seen = BTreeMap<u64, (Value, Vec<Vec<Value>>)>;

/// Reads a subscriber's stream until channel 1 of universe 1 is `value`, keeping each frame.
async fn see_until(socket: &mut Socket, levels: &mut [Vec<Value>], seen: &mut Seen, value: u16) {
    while levels[0][0] != json!(value) {
        let reply = next(socket).await;
        let Some(changed) = reply.get("Changed") else {
            continue;
        };
        for channel in changed["channels"].as_array().unwrap() {
            let universe = channel["universe"].as_u64().unwrap() as usize - 1;
            let address = channel["address"].as_u64().unwrap() as usize - 1;
            levels[universe][address] = channel["value"].clone();
        }
        let frame = changed["state"]["frame"].as_u64().unwrap();
        seen.insert(frame, (changed["state"].clone(), levels.to_vec()));
    }
}

#[tokio::test]
async fn every_subscriber_gets_the_same_picture_of_a_frame() {
    // (subscribers)
    for subscribers in [2, 3] {
        let (address, mut commands, served) = start().await;
        let (_udp, add) = receiver().await;
        send(&mut commands, &add).await;
        assert_eq!(answer(&mut commands).await, json!("Accepted"));
        let mut watching = vec![];
        for _ in 0..subscribers {
            let mut socket = open(address).await;
            send(&mut socket, &json!("Subscribe")).await;
            let picture = next(&mut socket).await;
            let universes = picture["Picture"]["universes"].as_array().unwrap();
            let levels: Vec<Vec<Value>> = universes
                .iter()
                .map(|u| u.as_array().unwrap().clone())
                .collect();
            watching.push((socket, levels, Seen::new()));
        }
        for value in 1..=20 {
            send(&mut commands, &set(1, 1, value)).await;
            assert_eq!(answer(&mut commands).await, json!("Accepted"));
            for (socket, levels, seen) in &mut watching {
                see_until(socket, levels, seen, value).await;
            }
        }
        let (_, _, first) = &watching[0];
        for (n, (_, _, seen)) in watching.iter().enumerate().skip(1) {
            let both: Vec<_> = seen
                .keys()
                .filter(|frame| first.contains_key(frame))
                .collect();
            assert!(
                both.len() >= 10,
                "{subscribers}: subscriber {n} shares {} frames",
                both.len()
            );
            for frame in both {
                assert_eq!(
                    seen[frame], first[frame],
                    "{subscribers}: subscriber {n}, frame {frame}"
                );
            }
        }
        // the next round's engine starts once this one is gone (one engine at a time)
        drop(watching);
        send(&mut commands, &json!("Stop")).await;
        assert_eq!(answer(&mut commands).await, json!("Stopping"));
        served.await.unwrap().unwrap();
    }
}

#[tokio::test]
async fn stop_answers_stopping_closes_every_connection_and_ends_the_server() {
    let (address, mut socket, served) = start().await;
    let mut subscribed = open(address).await;
    send(&mut subscribed, &json!("Subscribe")).await;
    assert!(next(&mut subscribed).await.get("Picture").is_some());

    send(&mut socket, &json!("Stop")).await;
    assert_eq!(answer(&mut socket).await, json!("Stopping"));
    for connection in [&mut socket, &mut subscribed] {
        loop {
            let message = tokio::time::timeout(HANG_GUARD, connection.next())
                .await
                .expect("hang: the connection did not close");
            match message {
                Some(Ok(Message::Close(_)) | Err(_)) | None => break,
                Some(Ok(_)) => {}
            }
        }
    }
    let ended = tokio::time::timeout(HANG_GUARD, served)
        .await
        .expect("hang: the server did not end");
    assert!(matches!(ended, Ok(Ok(_))), "the server ended with an error");
    assert!(TcpStream::connect(address).await.is_err(), "nobody listens");
}

#[tokio::test]
async fn serve_refuses_a_listener_on_any_address_but_127_0_0_1_before_it_starts() {
    let folder = tempfile::tempdir().unwrap();
    let show = folder.path().join("Show.bossylights");
    let (engine, sender) = Engine::start(Universes::new(2).unwrap()).unwrap();
    let listener = tokio::net::TcpListener::bind("0.0.0.0:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let served = tokio::time::timeout(
        HANG_GUARD,
        engine_server::serve(
            listener,
            engine,
            sender,
            None,
            Some(engine_server::show::Source::File(show.clone())),
        ),
    )
    .await
    .expect("hang: refused at once, not served");
    let error = served.err().expect("refused");
    assert_eq!(error.kind(), std::io::ErrorKind::InvalidInput, "{error}");
    assert!(!show.exists(), "no show file written");
    assert!(
        TcpStream::connect(("127.0.0.1", port)).await.is_err(),
        "nobody listens"
    );
}

#[tokio::test]
async fn only_the_app_and_the_dev_ui_may_open_the_api() {
    use tokio_tungstenite::tungstenite::Error;
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    use tokio_tungstenite::tungstenite::http::{HeaderValue, StatusCode};
    let (address, _socket, _served) = start().await;
    // (the page's origin, or none, and the answer to the handshake)
    let cases = [
        (None, StatusCode::SWITCHING_PROTOCOLS), // the shell, tests, scripts
        (Some("tauri://localhost"), StatusCode::SWITCHING_PROTOCOLS),
        (
            Some("http://tauri.localhost"),
            StatusCode::SWITCHING_PROTOCOLS,
        ),
        (
            Some("http://127.0.0.1:5174"),
            StatusCode::SWITCHING_PROTOCOLS,
        ),
        // the end-to-end page, only by BOSSYLIGHTS_TEST_PAGE_PORT (tests/process.rs)
        (Some("http://127.0.0.1:5299"), StatusCode::FORBIDDEN),
        (Some("https://evil.example"), StatusCode::FORBIDDEN),
        (Some("http://127.0.0.1:5175"), StatusCode::FORBIDDEN), // the catalog needs none
        (Some("http://localhost:5174"), StatusCode::FORBIDDEN),
        (Some("http://127.0.0.1:51740"), StatusCode::FORBIDDEN),
        (Some("null"), StatusCode::FORBIDDEN), // a sandboxed page or a file
        (
            Some("tauri://localhost.evil.example"),
            StatusCode::FORBIDDEN,
        ),
    ];
    for (origin, expected) in cases {
        let mut request = format!("ws://{address}/api").into_client_request().unwrap();
        if let Some(origin) = origin {
            let origin = HeaderValue::from_static(origin);
            request.headers_mut().insert("origin", origin);
        }
        let status = match tokio_tungstenite::connect_async(request).await {
            Ok((_, response)) => response.status(),
            Err(Error::Http(response)) => response.status(),
            Err(error) => panic!("{origin:?}: {error}"),
        };
        assert_eq!(status, expected, "{origin:?}");
    }
    // Two Origin headers, one of them the app's: refused.
    let mut request = format!("ws://{address}/api").into_client_request().unwrap();
    for origin in ["tauri://localhost", "https://evil.example"] {
        let origin = HeaderValue::from_static(origin);
        request.headers_mut().append("origin", origin);
    }
    let status = match tokio_tungstenite::connect_async(request).await {
        Ok((_, response)) => response.status(),
        Err(Error::Http(response)) => response.status(),
        Err(error) => panic!("two origins: {error}"),
    };
    assert_eq!(status, StatusCode::FORBIDDEN, "two origins");
}

// Threads of its own: if an open blocked the server, the test still runs and fails.
#[tokio::test(flavor = "multi_thread")]
async fn a_device_that_opens_slowly_stalls_no_other_client_and_the_project_shows_its_kind() {
    // Each device call opens only once the test says so.
    let (opening, opened) = std::sync::mpsc::channel::<()>();
    let (release, released) = std::sync::mpsc::channel::<()>();
    let slow_open: engine::Open = Box::new(move |kind| {
        let _ = opening.send(());
        // Until the test releases it, or ends: then `released` is closed.
        let _ = released.recv();
        outputs::open(kind)
    });
    let (engine, sender) = Engine::start_with(Universes::new(2).unwrap(), slow_open).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(engine_server::serve(listener, engine, sender, None, None));
    let (mut slow, mut other) = (open(address).await, open(address).await);
    let mut beside = open(address).await;
    let (_udp, add) = receiver().await;
    let (_udp_2, add_2) = receiver().await;

    send(&mut slow, &add).await;
    tokio::task::spawn_blocking(move || opened.recv().unwrap())
        .await
        .unwrap();
    // While output 1 opens, output 2 is not refused: its device opens after it.
    let add_2 = json!({"Send": {"command": {"SetOutput": {
        "output": 2,
        "kind": add_2["Send"]["command"]["SetOutput"]["kind"],
        "universes": {"first": 1, "count": 1},
        "rate": null,
    }}}});
    send(&mut beside, &add_2).await;
    // While output 1 opens: (request of another client, its answer)
    let remove_1 = json!({"Send": {"command": {"RemoveOutput": {"output": 1}}}});
    let refused = |reason: &str| json!({"Refused": {"reason": reason}});
    // an edit that is admitted: no edit turn holds the gate while a device opens (#530)
    let group = json!({"Send": {"command": {"SetGroup": {"name": "y", "members": []}}}});
    let cases = [
        (set(1, 1, 9), json!("Accepted")),
        (remove_1, refused("Opening")),
        (group, json!("Accepted")),
    ];
    for (request, expected) in cases {
        send(&mut other, &request).await;
        assert_eq!(answer(&mut other).await, expected, "{request}");
    }
    send(&mut other, &json!("Query")).await;
    let outputs = answer(&mut other).await["Picture"]["project"]["outputs"].clone();
    assert_eq!(outputs[0], json!(null), "not open yet");

    release.send(()).unwrap();
    assert_eq!(answer(&mut slow).await, json!("Accepted"));
    release.send(()).unwrap();
    assert_eq!(answer(&mut beside).await, json!("Accepted"), "output 2");
    // The project is in each frame's picture: the next frame shows the kind.
    let kind = &add["Send"]["command"]["SetOutput"]["kind"];
    let universes = &add["Send"]["command"]["SetOutput"]["universes"];
    let started = Instant::now();
    loop {
        send(&mut other, &json!("Query")).await;
        let outputs = answer(&mut other).await["Picture"]["project"]["outputs"].clone();
        if outputs[0] == json!({"Kind": {"kind": kind, "universes": universes}}) {
            break;
        }
        assert_eq!(outputs[0], json!(null), "only the kind comes after none");
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: no frame shows the kind"
        );
    }
}

/// The socket table in docs/engine.md: a press after a pending device open on the same
/// connection waits for the admission of that edit, not for the open (#530).
#[tokio::test(flavor = "multi_thread")]
async fn a_press_behind_a_pending_open_on_its_connection_reaches_the_output_at_once() {
    let (opening, opened) = tokio::sync::oneshot::channel();
    let (release, released) = std::sync::mpsc::channel::<()>();
    let mut opening = Some(opening);
    let mut calls = 0;
    let open_device: engine::Open = Box::new(move |kind| {
        calls += 1;
        if calls == 2 {
            opening.take().unwrap().send(()).unwrap();
            let _ = released.recv();
        }
        outputs::open(kind)
    });
    let (engine, sender) = Engine::start_with(Universes::new(2).unwrap(), open_device).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let served = tokio::spawn(engine_server::serve(listener, engine, sender, None, None));
    let (mut desk, mut other) = (open(address).await, open(address).await);
    let (udp, first) = receiver().await;
    send(&mut desk, &first).await;
    assert_eq!(answer(&mut desk).await, "Accepted");

    let (_second_udp, mut second) = receiver().await;
    second["Send"]["command"]["SetOutput"]["output"] = json!(2);
    second["Send"]["command"]["SetOutput"]["universes"]["first"] = json!(2);
    send(&mut desk, &second).await;
    tokio::time::timeout(HANG_GUARD, opened)
        .await
        .expect("hang: no open began")
        .unwrap();
    send(&mut desk, &set(1, 1, 123)).await;
    send(&mut desk, &set(1, 513, 9)).await;
    send(&mut other, &set(1, 2, 42)).await;
    assert_eq!(answer(&mut other).await, "Accepted");

    let mut seen = [0, 0];
    let _ = tokio::time::timeout(Duration::from_secs(5), async {
        while seen != [123, 42] {
            let frame = packet(&udp).await;
            seen.copy_from_slice(&frame[10..12]);
        }
    })
    .await;
    release.send(()).unwrap();
    // the replies in request order: the edit, the press, the refused press
    assert_eq!(answer(&mut desk).await, "Accepted");
    assert_eq!(answer(&mut desk).await, "Accepted");
    assert_eq!(
        answer(&mut desk).await,
        json!({"Refused": {"reason": "NoSuchAddress"}})
    );
    send(&mut other, &json!("Stop")).await;
    assert_eq!(answer(&mut other).await, "Stopping");
    let _ = served.await.unwrap().unwrap();
    assert_eq!(
        seen,
        [123, 42],
        "DDP bytes while output 2 is paused opening"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn no_picture_shows_an_output_in_the_state_and_not_in_the_project_or_the_other_way() {
    let (address, mut commander, _) = start().await;
    let mut subscriber = open(address).await;
    let (_udp, add) = receiver().await;
    let remove = json!({"Send": {"command": {"RemoveOutput": {"output": 1}}}});

    send(&mut subscriber, &json!("Subscribe")).await;
    let watched = tokio::spawn(async move {
        // (pictures seen, the first torn one: frame, in the state, in the project)
        let (mut seen, mut torn) = (0, Vec::new());
        while let Ok(Some(Ok(message))) =
            tokio::time::timeout(Duration::from_secs(1), subscriber.next()).await
        {
            let Ok(reply) = serde_json::from_str::<Value>(message.to_text().unwrap_or("")) else {
                break;
            };
            let Some(picture) = reply.get("Picture").or_else(|| reply.get("Changed")) else {
                continue;
            };
            seen += 1;
            let state = !picture["state"]["outputs"][0].is_null();
            let project = !picture["project"]["outputs"][0].is_null();
            if state != project {
                torn.push((picture["state"]["frame"].clone(), state, project));
            }
        }
        (seen, torn)
    });
    // Each change is seen in a picture, then a few more queries put the next change at
    // another point between two reads of the engine.
    for round in 0..100 {
        for (request, running) in [(&add, true), (&remove, false)] {
            send(&mut commander, request).await;
            assert_eq!(answer(&mut commander).await, json!("Accepted"));
            let mut more = round * 7 % 64;
            loop {
                send(&mut commander, &json!("Query")).await;
                let picture = answer(&mut commander).await;
                if picture["Picture"]["state"]["outputs"][0].is_null() != running {
                    if more == 0 {
                        break;
                    }
                    more -= 1;
                }
            }
        }
    }
    send(&mut commander, &json!("Stop")).await;
    let (seen, torn) = watched.await.unwrap();
    assert!(seen > 100, "only {seen} pictures");
    assert!(
        torn.is_empty(),
        "{} of {seen} pictures show output 1 in one of state and project only, first: {:?}",
        torn.len(),
        torn.first()
    );
}

/// The socket table in docs/engine.md: a device open pending on a connection holds none
/// of that connection's pictures, and its replies go out in the order of its requests.
#[tokio::test(flavor = "multi_thread")]
async fn a_pending_open_holds_no_picture_of_its_connection_and_replies_keep_their_order() {
    let (opening, opened) = std::sync::mpsc::channel::<()>();
    let (release, released) = std::sync::mpsc::channel::<()>();
    let slow_open: engine::Open = Box::new(move |kind| {
        opening.send(()).unwrap();
        let _ = released.recv();
        outputs::open(kind)
    });
    let (engine, sender) = Engine::start_with(Universes::ONE, slow_open).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let served = tokio::spawn(engine_server::serve(listener, engine, sender, None, None));
    let (mut desk, mut other) = (open(address).await, open(address).await);
    send(&mut desk, &json!("Subscribe")).await;
    assert!(answer(&mut desk).await.get("Picture").is_some());
    let (_udp, attach) = receiver().await;
    send(&mut desk, &attach).await;
    tokio::task::spawn_blocking(move || opened.recv_timeout(HANG_GUARD))
        .await
        .unwrap()
        .expect("hang: no open began");
    send(&mut desk, &json!("Query")).await;
    send(&mut other, &set(1, 7, 77)).await;
    assert_eq!(answer(&mut other).await, "Accepted");

    let expected = json!({"universe": 1, "address": 7, "value": 77});
    loop {
        let reply = next(&mut desk).await;
        assert!(
            reply.get("Changed").is_some(),
            "only pictures before the open ends: {reply}"
        );
        if reply["Changed"]["channels"]
            .as_array()
            .is_some_and(|channels| channels.contains(&expected))
        {
            break;
        }
    }
    release.send(()).unwrap();
    assert_eq!(answer(&mut desk).await, "Accepted");
    assert!(answer(&mut desk).await.get("Picture").is_some());
    send(&mut other, &json!("Stop")).await;
    assert_eq!(answer(&mut other).await, "Stopping");
    served.await.unwrap().unwrap();
}

/// docs/coding.md rule 6: work that panics answers `Failed`, never `Stopping`, and the
/// engine goes on answering the same connection.
#[tokio::test(flavor = "multi_thread")]
async fn a_prepare_that_panics_answers_failed_and_the_next_press_is_taken() {
    let (address, mut desk, served) = start().await;
    let remove = json!({"Send": {"command": {"RemoveGroup": {"name": engine_server::PANICS}}}});
    send(&mut desk, &remove).await;
    assert_eq!(answer(&mut desk).await, "Failed");
    send(&mut desk, &set(1, 1, 5)).await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    let mut other = open(address).await;
    send(&mut other, &json!("Stop")).await;
    assert_eq!(answer(&mut other).await, "Stopping");
    served.await.unwrap().unwrap();
}

/// A server whose device opens wait until the test releases them, and the release.
async fn held_open() -> (
    SocketAddr,
    JoinHandle<std::io::Result<Engine>>,
    std::sync::mpsc::Receiver<()>,
    std::sync::mpsc::Sender<()>,
) {
    let (opening, opened) = std::sync::mpsc::channel::<()>();
    let (release, released) = std::sync::mpsc::channel::<()>();
    let slow_open: engine::Open = Box::new(move |kind| {
        opening.send(()).unwrap();
        let _ = released.recv();
        outputs::open(kind)
    });
    let (engine, sender) = Engine::start_with(Universes::ONE, slow_open).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let served = tokio::spawn(engine_server::serve_waiting(
        listener,
        engine,
        sender,
        None,
        None,
        Duration::from_secs(1),
        HANG_GUARD * 2,
    ));
    (address, served, opened, release)
}

/// Sends the attach of a DDP output on `desk` and waits until its device open began.
async fn attach_held(desk: &mut Socket, opened: std::sync::mpsc::Receiver<()>) -> UdpSocket {
    let (udp, attach) = receiver().await;
    send(desk, &attach).await;
    tokio::task::spawn_blocking(move || opened.recv_timeout(HANG_GUARD))
        .await
        .unwrap()
        .expect("hang: no open began");
    udp
}

/// A press that sets universe 1, address 1 to `value`; a request refused `NoSuchAddress`.
fn equal() -> Value {
    set(1, 513, 9)
}

/// The edit `Unpatch` of fixture 9: `NotPatched` on the worker.
fn unpatch() -> Value {
    json!({"Send": {"command": {"Unpatch": {"fixture": 9}}}})
}

/// Sends `count` requests that alternate Binary (`NotACommand`) and `NoSuchAddress`: no two
/// replies in a row are equal, and the engine does not change.
async fn different(desk: &mut Socket, count: usize) {
    for at in 0..count {
        if at % 2 == 0 {
            desk.send(Message::binary(vec![1])).await.unwrap();
        } else {
            send(desk, &equal()).await;
        }
    }
}

/// The replies of [`different`], in their order.
async fn different_replies(desk: &mut Socket, count: usize) {
    for at in 0..count {
        let expected = if at % 2 == 0 {
            json!({"Refused": {"reason": "NotACommand"}})
        } else {
            json!({"Refused": {"reason": "NoSuchAddress"}})
        };
        assert_eq!(answer(desk).await, expected, "reply {at}");
    }
}

/// Queries on `other` until universe 1, `address` is `value` in the picture: then every
/// request sent before the press that set it is read.
async fn until_level(other: &mut Socket, address: usize, value: u16) -> Value {
    tokio::time::timeout(HANG_GUARD, async {
        loop {
            send(other, &json!("Query")).await;
            let picture = answer(other).await;
            if picture["Picture"]["universes"][0][address - 1] == value {
                return picture;
            }
        }
    })
    .await
    .expect("hang: the level never came")
}

/// Reads `desk` until a `Changed` sets universe 1, `address` to `value`.
async fn changed_to(desk: &mut Socket, address: u16, value: u16) {
    tokio::time::timeout(HANG_GUARD, async {
        loop {
            let message = next(desk).await;
            let channels = message["Changed"]["channels"].as_array().cloned();
            if channels.unwrap_or_default().contains(&json!({
                "universe": 1, "address": address, "value": value,
            })) {
                return;
            }
        }
    })
    .await
    .expect("hang: no Changed came");
}

/// Waits until this process refused `count` requests `TooManyWaiting`, all told.
async fn refused_too_many(count: u64) {
    tokio::time::timeout(HANG_GUARD, async {
        while engine_server::refused_too_many_waiting() < count {
            tokio::time::sleep(Duration::from_millis(1)).await; // poll
        }
    })
    .await
    .expect("hang: the requests were not read");
}

/// Sends presses on `other` until the engine stopped: `Stopping`, or the close of `other`.
async fn until_stopped(other: &mut Socket) {
    tokio::time::timeout(HANG_GUARD, async {
        loop {
            if other
                .send(Message::text(set(1, 1, 5).to_string()))
                .await
                .is_err()
            {
                return;
            }
            loop {
                match other.next().await {
                    Some(Ok(Message::Text(text))) if text.as_str() == r#""Stopping""# => return,
                    Some(Ok(Message::Text(text))) if text.as_str() == r#""Accepted""# => break,
                    Some(Ok(Message::Close(_)) | Err(_)) | None => return,
                    Some(Ok(_)) => {}
                }
            }
        }
    })
    .await
    .expect("hang: the Stop was not read");
}

/// The rest of `desk` holds no reply: only pictures and health, then the close.
async fn closes(desk: &mut Socket) {
    tokio::time::timeout(HANG_GUARD, async {
        loop {
            match desk.next().await {
                Some(Ok(Message::Close(_)) | Err(_)) | None => return,
                Some(Ok(Message::Text(text))) => {
                    let message: Value = serde_json::from_str(&text).unwrap();
                    assert!(
                        message.get("Changed").is_some() || message.get("Health").is_some(),
                        "a reply after the last: {message}"
                    );
                }
                Some(Ok(_)) => {}
            }
        }
    })
    .await
    .expect("hang: the connection did not close");
}

/// The three states of a connection with its output open held (the socket table in
/// docs/engine.md), and the replies their requests get after it, in order.
#[derive(Clone, Copy, Debug)]
enum Behind {
    /// The held edit, 5,000 Binary (one slot), a press.
    Editing,
    /// The held edit and 31 edits more, a press that waits for their admission.
    EditsFull,
    /// The held edit, 4,094 different replies, a press: 4,096 slots.
    SlotsFull,
}

impl Behind {
    /// Sends what makes the state on `desk`, after the held edit and `before` edits more,
    /// ending with the press of universe 1, address 2 to 11. Waits until `desk` read
    /// everything.
    async fn make(self, desk: &mut Socket, before: usize) {
        match self {
            Self::Editing => {
                for _ in 0..5000 {
                    desk.send(Message::binary(vec![1])).await.unwrap();
                }
            }
            Self::EditsFull => {
                for _ in before..31 {
                    send(desk, &unpatch()).await;
                }
            }
            Self::SlotsFull => different(desk, 4094 - before).await,
        }
        send(desk, &set(1, 2, 11)).await;
        read_to_here(desk).await;
    }

    /// The replies of [`Behind::make`] after the held edit, in order. `edit` is the reply
    /// of a request that starts on the worker after the held edit is answered.
    async fn replies(self, desk: &mut Socket, before: usize, edit: &Value) {
        match self {
            Self::Editing => {
                for at in 0..5000 {
                    let reply = answer(desk).await;
                    assert_eq!(reply, json!({"Refused": {"reason": "NotACommand"}}), "{at}");
                }
            }
            Self::EditsFull => {
                for at in before..31 {
                    assert_eq!(&answer(desk).await, edit, "edit {at}");
                }
            }
            Self::SlotsFull => different_replies(desk, 4094 - before).await,
        }
        let press = if matches!(self, Self::EditsFull) {
            edit.clone()
        } else {
            json!("Accepted")
        };
        assert_eq!(answer(desk).await, press, "the press");
    }
}

fn too_many_waiting() -> Value {
    json!({"Refused": {"reason": {"TooManyWaiting": {"most": 4096}}}})
}

/// The socket table in docs/engine.md (#530), Edits full: an edit, RetrySave or SaveShowAs
/// past 32 is refused in its turn; a read, Binary and a press behind it are taken, the
/// press once each edit before it is admitted.
#[tokio::test(flavor = "multi_thread")]
async fn an_edit_past_32_is_refused_and_every_other_request_is_taken() {
    let (address, served, opened, release) = held_open().await;
    let mut desk = open(address).await;
    send(&mut desk, &json!("Subscribe")).await;
    assert!(answer(&mut desk).await.get("Picture").is_some());
    let _udp = attach_held(&mut desk, opened).await;
    for _ in 1..32 {
        send(&mut desk, &unpatch()).await;
    }
    send(&mut desk, &unpatch()).await;
    send(&mut desk, &json!("RetrySave")).await;
    let save_as = json!({"SaveShowAs": {"path": "/never/written.bossylights"}});
    send(&mut desk, &save_as).await;
    send(&mut desk, &json!("Query")).await;
    desk.send(Message::binary(vec![1])).await.unwrap();
    send(&mut desk, &set(1, 7, 77)).await;
    read_to_here(&mut desk).await;

    release.send(()).unwrap();
    assert_eq!(answer(&mut desk).await, "Accepted", "the attach");
    for edit in 2..33 {
        let reply = answer(&mut desk).await;
        assert_eq!(
            reply,
            json!({"Refused": {"reason": "NotPatched"}}),
            "edit {edit}"
        );
    }
    let refused = json!({"Refused": {"reason": {"TooManyEdits": {"most": 32}}}});
    assert_eq!(answer(&mut desk).await, refused, "edit 33");
    assert_eq!(answer(&mut desk).await, refused, "RetrySave");
    assert_eq!(answer(&mut desk).await, refused, "SaveShowAs");
    assert!(
        answer(&mut desk).await.get("Picture").is_some(),
        "the Query"
    );
    let binary = json!({"Refused": {"reason": "NotACommand"}});
    assert_eq!(answer(&mut desk).await, binary);
    assert_eq!(answer(&mut desk).await, "Accepted", "the press");
    // Editing again: an edit goes to the worker
    send(&mut desk, &unpatch()).await;
    assert_eq!(
        answer(&mut desk).await,
        json!({"Refused": {"reason": "NotPatched"}})
    );
    send(&mut desk, &json!("Stop")).await;
    assert_eq!(answer(&mut desk).await, "Stopping");
    served.await.unwrap().unwrap();
}

/// The socket table in docs/engine.md (#530), Slots full: each request is refused in its
/// turn, all of them in one slot, and none changes the engine; pictures still go out.
/// After the edit is answered every reply goes out in order, and the connection reads on.
#[tokio::test(flavor = "multi_thread")]
async fn past_4096_slots_each_request_is_refused_in_one_slot() {
    let (address, served, opened, release) = held_open().await;
    let (mut desk, mut other) = (open(address).await, open(address).await);
    send(&mut desk, &json!("Subscribe")).await;
    assert!(answer(&mut desk).await.get("Picture").is_some());
    let _udp = attach_held(&mut desk, opened).await;
    Behind::SlotsFull.make(&mut desk, 0).await;
    let before = engine_server::refused_too_many_waiting();
    send(&mut desk, &set(1, 3, 55)).await;
    send(&mut desk, &unpatch()).await;
    send(&mut desk, &json!("Query")).await;
    desk.send(Message::binary(vec![1])).await.unwrap();
    refused_too_many(before + 4).await;
    send(&mut other, &set(1, 4, 44)).await;
    assert_eq!(answer(&mut other).await, "Accepted", "the engine runs on");
    changed_to(&mut desk, 4, 44).await;

    release.send(()).unwrap();
    assert_eq!(answer(&mut desk).await, "Accepted", "the attach");
    Behind::SlotsFull.replies(&mut desk, 0, &json!(null)).await;
    for request in ["press", "edit", "Query", "Binary"] {
        assert_eq!(answer(&mut desk).await, too_many_waiting(), "{request}");
    }
    // the connection reads on: a press is taken, and the refused one changed nothing
    send(&mut desk, &set(1, 1, 66)).await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    let picture = until_level(&mut other, 1, 66).await;
    assert_eq!(
        picture["Picture"]["universes"][0][2], 0,
        "the refused press"
    );
    send(&mut desk, &json!("Stop")).await;
    assert_eq!(answer(&mut desk).await, "Stopping");
    served.await.unwrap().unwrap();
}

/// The socket table in docs/engine.md (#530): the engine stops while requests wait. Each
/// gets its reply in order, a slot of equal replies that many times, then the close. In
/// Edits full and Slots full the `Stop` comes from the full connection: it is taken.
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_drains_each_waiting_reply_in_order_then_closes() {
    for behind in [Behind::Editing, Behind::EditsFull, Behind::SlotsFull] {
        let (address, served, opened, release) = held_open().await;
        let (mut desk, mut other) = (open(address).await, open(address).await);
        let _udp = attach_held(&mut desk, opened).await;
        behind.make(&mut desk, 0).await;
        send(&mut desk, &set(1, 3, 55)).await;
        read_to_here(&mut desk).await;
        // the worker admits each press it can before the Stop
        match behind {
            Behind::Editing => drop(until_level(&mut other, 3, 55).await),
            Behind::EditsFull => {}
            Behind::SlotsFull => drop(until_level(&mut other, 2, 11).await),
        }
        let own = !matches!(behind, Behind::Editing);
        if own {
            send(&mut desk, &json!("Stop")).await;
            until_stopped(&mut other).await;
        } else {
            send(&mut other, &json!("Stop")).await;
            assert_eq!(answer(&mut other).await, "Stopping", "{behind:?}");
        }

        release.send(()).unwrap();
        assert_eq!(
            answer(&mut desk).await,
            "Stopping",
            "{behind:?}: the attach"
        );
        behind.replies(&mut desk, 0, &json!("Stopping")).await;
        let press = match behind {
            Behind::Editing => json!("Accepted"),
            Behind::EditsFull => json!("Stopping"),
            Behind::SlotsFull => too_many_waiting(),
        };
        assert_eq!(answer(&mut desk).await, press, "{behind:?}: the last press");
        if own {
            assert_eq!(answer(&mut desk).await, "Stopping", "{behind:?}: the Stop");
        }
        common::stop_close(&mut desk).await;
        tokio::time::timeout(HANG_GUARD, served)
            .await
            .expect("hang: the server did not end")
            .unwrap()
            .unwrap();
    }
}

/// How a connection ends while requests wait.
#[derive(Clone, Copy, Debug)]
enum End {
    /// Its client closes (#530).
    Close,
    /// It sends a message above 1 MiB: the engine closes it with 1009 (#550).
    TooBig,
}

impl End {
    async fn make(self, desk: &mut Socket) {
        match self {
            Self::Close => desk.close(None).await.unwrap(),
            Self::TooBig => {
                for frame in two_frames(too_big(), Data::Text) {
                    desk.send(frame).await.unwrap();
                }
                assert_eq!(closed(desk).await, closed_for_size());
            }
        }
    }
}

/// The socket table in docs/engine.md (#530, #550): a connection that ends while requests
/// wait, by its client's close or by a message above 1 MiB. The running edit finishes
/// alone; an edit not started is dropped; nothing of the large message is parsed.
#[tokio::test(flavor = "multi_thread")]
async fn a_connection_that_ends_leaves_its_running_edit_and_drops_the_rest() {
    let holders = |picture: &Value| picture["Picture"]["state"]["blackout_hold"]["holders"].clone();
    let group =
        |name: &str| json!({"Send": {"command": {"SetGroup": {"name": name, "members": []}}}});
    let behinds = [Behind::Editing, Behind::EditsFull, Behind::SlotsFull];
    let ends = [End::Close, End::TooBig];
    for (behind, end) in behinds.into_iter().flat_map(|b| ends.map(|e| (b, e))) {
        let (address, served, opened, release) = held_open().await;
        let (mut desk, mut other) = (open(address).await, open(address).await);
        send(
            &mut desk,
            &json!({"Send": {"command": {"Blackout": {"on": true}}}}),
        )
        .await;
        assert_eq!(answer(&mut desk).await, "Accepted");
        let _udp = attach_held(&mut desk, opened).await;
        send(&mut desk, &group("x")).await;
        behind.make(&mut desk, 1).await;
        // the hand of `desk` holds Blackout, then lets go once the connection ended: then
        // its worker drops what waits
        for count in [1, 0] {
            if count == 0 {
                end.make(&mut desk).await;
            }
            tokio::time::timeout(HANG_GUARD, async {
                loop {
                    send(&mut other, &json!("Query")).await;
                    if holders(&answer(&mut other).await) == count {
                        return;
                    }
                }
            })
            .await
            .expect("hang: the hold did not change");
        }

        release.send(()).unwrap();
        let picture = tokio::time::timeout(HANG_GUARD, async {
            loop {
                send(&mut other, &json!("Query")).await;
                let picture = answer(&mut other).await;
                if picture["Picture"]["project"]["outputs"][0] != json!(null) {
                    return picture;
                }
            }
        })
        .await
        .expect("hang: the running edit did not finish");
        send(&mut other, &group("y")).await;
        assert_eq!(answer(&mut other).await, "Accepted", "{behind:?}, {end:?}");
        assert_eq!(
            picture["Picture"]["universes"][0][2], 0,
            "{behind:?}, {end:?}"
        );
        // the picture of `y` holds every group made before it
        let names = tokio::time::timeout(HANG_GUARD, async {
            loop {
                send(&mut other, &json!("Query")).await;
                let groups = answer(&mut other).await["Picture"]["groups"].clone();
                let names: Vec<_> = groups
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|g| g["name"].clone())
                    .collect();
                if names.contains(&json!("y")) {
                    return names;
                }
            }
        })
        .await
        .expect("hang: group y never came");
        assert_eq!(names, [json!("y")], "{behind:?}, {end:?}: {picture}");
        send(&mut other, &json!("Stop")).await;
        assert_eq!(answer(&mut other).await, "Stopping");
        served.await.unwrap().unwrap();
    }
}

/// Table T in plan #550, T-a: the engine stops while a message above 1 MiB comes on a
/// connection whose edit is held. The engine read its first frame: the Pong of a Ping
/// after it came. Its last frame never comes. The drain answers the waiting request, then
/// closes with no code: never 1009.
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_while_a_message_above_1_mib_comes_drains_with_no_close_for_size() {
    let (address, served, opened, release) = held_open().await;
    let (mut desk, mut other) = (open(address).await, open(address).await);
    let _udp = attach_held(&mut desk, opened).await;
    let [first, _] = two_frames(too_big(), Data::Text);
    desk.send(first).await.unwrap();
    // a control frame may come between the frames of a message (RFC 6455 section 5.4)
    desk.send(Message::Ping(vec![5].into())).await.unwrap();
    let pong = tokio::time::timeout(HANG_GUARD, desk.next()).await;
    let pong = pong.expect("hang: no Pong came").unwrap().unwrap();
    assert_eq!(pong, Message::Pong(vec![5].into()));
    send(&mut other, &json!("Stop")).await;
    assert_eq!(answer(&mut other).await, "Stopping");

    release.send(()).unwrap();
    assert_eq!(answer(&mut desk).await, "Stopping", "the attach");
    let close = tokio::time::timeout(HANG_GUARD, desk.next()).await;
    let close = close.expect("hang: no close came").unwrap().unwrap();
    assert_eq!(close, Message::Close(None));
    served.await.unwrap().unwrap();
}

/// Table T in plan #550, T-b: a message above 1 MiB is read before the stop. The
/// connection closes with 1009 and its waiting replies are dropped; the engine then stops.
#[tokio::test(flavor = "multi_thread")]
async fn a_message_above_1_mib_before_a_stop_closes_for_size_and_the_engine_stops() {
    let (address, served, opened, release) = held_open().await;
    let (mut desk, mut other) = (open(address).await, open(address).await);
    let _udp = attach_held(&mut desk, opened).await;
    End::TooBig.make(&mut desk).await;
    send(&mut other, &json!("Stop")).await;
    assert_eq!(answer(&mut other).await, "Stopping");
    release.send(()).unwrap();
    served.await.unwrap().unwrap();
}

/// The socket table in docs/engine.md (#530): a `Stop` behind 5,000 waiting requests is
/// read, and stops the engine at once; its reply comes in its turn.
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_behind_5000_equal_replies_is_read_at_once() {
    let (address, served, opened, release) = held_open().await;
    let (mut desk, mut other) = (open(address).await, open(address).await);
    let _udp = attach_held(&mut desk, opened).await;
    for _ in 0..5000 {
        desk.send(Message::binary(vec![1])).await.unwrap();
    }
    send(&mut desk, &json!("Stop")).await;
    until_stopped(&mut other).await;

    release.send(()).unwrap();
    assert_eq!(answer(&mut desk).await, "Stopping", "the attach");
    for at in 0..5000 {
        let reply = answer(&mut desk).await;
        assert_eq!(reply, json!({"Refused": {"reason": "NotACommand"}}), "{at}");
    }
    assert_eq!(answer(&mut desk).await, "Stopping", "the Stop");
    closes(&mut desk).await;
    served.await.unwrap().unwrap();
}

/// The socket table in docs/engine.md: two commands on one connection's worker answer in
/// the order they came, whichever answer is ready first.
#[tokio::test(flavor = "multi_thread")]
async fn commands_on_one_connections_worker_answer_in_the_order_they_came() {
    let (address, served, opened, release) = held_open().await;
    let mut desk = open(address).await;
    let _udp = attach_held(&mut desk, opened).await;
    let unpatch = json!({"Send": {"command": {"Unpatch": {"fixture": 9}}}});
    send(&mut desk, &unpatch).await;
    send(&mut desk, &json!("Query")).await;
    release.send(()).unwrap();
    assert_eq!(answer(&mut desk).await, "Accepted", "the attach");
    assert_eq!(
        answer(&mut desk).await,
        json!({"Refused": {"reason": "NotPatched"}})
    );
    assert!(answer(&mut desk).await.get("Picture").is_some());
    send(&mut desk, &json!("Stop")).await;
    assert_eq!(answer(&mut desk).await, "Stopping");
    served.await.unwrap().unwrap();
}

/// The socket table in docs/engine.md, DP1.1: a press behind an edit of its connection
/// goes on the connection's worker, so it sees each command before it.
#[tokio::test(flavor = "multi_thread")]
async fn a_press_behind_an_edit_of_its_connection_sees_that_edit() {
    let strip = json!({"PatchStrip": {
        "name": "A", "pixels": 2, "color": "Rgb", "at": {"universe": 1, "address": 1}
    }});
    let look = json!({"PutStep": {"look": 1, "name": "L1", "step": {
        "target": {"Fixture": {"fixture": 1}},
        "values": {"colour": {"red": 65535, "green": 32768, "blue": 0}},
    }}});
    let press = json!({"StartLook": {"look": 1}});
    let remove = json!({"RemoveLook": {"look": 1}});
    let started = json!({"Started": {"play": {"slot": 0, "generation": 1}}});
    let no_look = json!({"Refused": {"reason": "NoSuchLook"}});
    // (commands answered before, commands sent without a wait, their replies in order)
    let cases = [
        (
            vec![],
            vec![&strip, &look, &press],
            vec![
                json!({"Patched": {"fixture": 1}}),
                json!("Accepted"),
                started,
            ],
        ),
        (
            vec![&strip, &look],
            vec![&remove, &press],
            vec![json!("Accepted"), no_look],
        ),
    ];
    for (before, pipelined, replies) in cases {
        let (_, mut desk, served) = start().await;
        for request in before {
            let reply = command(&mut desk, request.clone()).await;
            assert!(reply.get("Refused").is_none(), "{request}: {reply}");
        }
        for request in &pipelined {
            let request = json!({"Send": {"command": request}});
            desk.feed(Message::text(request.to_string())).await.unwrap();
        }
        desk.flush().await.unwrap();
        for reply in replies {
            assert_eq!(answer(&mut desk).await, reply, "{pipelined:?}");
        }
        send(&mut desk, &json!("Stop")).await;
        assert_eq!(answer(&mut desk).await, "Stopping");
        served.await.unwrap().unwrap();
    }
}

/// The socket table in docs/engine.md (C1): a `Subscribe` behind a pending edit starts as
/// its picture goes out, so no `Changed` comes before that picture.
#[tokio::test(flavor = "multi_thread")]
async fn a_subscribe_behind_a_pending_edit_sends_no_change_before_its_picture() {
    let (address, served, opened, release) = held_open().await;
    let (mut desk, mut other) = (open(address).await, open(address).await);
    let _udp = attach_held(&mut desk, opened).await;
    send(&mut desk, &json!("Subscribe")).await;
    send(&mut other, &set(1, 7, 77)).await;
    assert_eq!(answer(&mut other).await, "Accepted");
    // a frame with the press in it is painted while the subscription waits its turn
    loop {
        send(&mut other, &json!("Query")).await;
        if answer(&mut other).await["Picture"]["universes"][0][6] == 77 {
            break;
        }
    }
    release.send(()).unwrap();
    let first = next(&mut desk).await;
    assert_eq!(
        first, "Accepted",
        "the attach before anything else: {first}"
    );
    let second = next(&mut desk).await;
    assert!(
        second.get("Picture").is_some(),
        "the picture first: {second}"
    );
    send(&mut other, &json!("Stop")).await;
    assert_eq!(answer(&mut other).await, "Stopping");
    served.await.unwrap().unwrap();
}

/// A limit far above `HANG_GUARD` (plan #591): a row with it ends only by another arm.
const NEVER: Duration = Duration::from_secs(600);

/// `GET /version` with no end of its head, and the end.
const HALF_VERSION: (&str, &str) = ("GET /version HTTP/1.1\r\nHost: engine\r\n", "\r\n");

/// Half an upgrade request of `/api`, and its rest.
const HALF_UPGRADE: (&str, &str) = (
    "GET /api HTTP/1.1\r\nHost: engine\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n",
    "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
);

/// What H, a raw TCP client, writes before the end of a row of plan #591.
#[derive(Clone, Copy, Debug)]
enum First {
    Nothing,
    Bytes(&'static str),
    /// a whole `GET /version`; H reads the answer and stays
    WholeVersion,
}

/// How the engine of a row ends.
#[derive(Clone, Copy, Debug)]
enum Ending {
    Stop,
    TickFails,
    StopThenTickFails,
}

/// What H does after the end.
#[derive(Clone, Copy, Debug)]
enum Then {
    Stays,
    /// while `serve` waits for it
    Closes,
    /// while `serve` waits for it: H gets the version
    Rest(&'static str),
    /// after `serve` returned: H gets 503 or a closed connection
    RestAfterServe(&'static str),
}

/// A whole `GET /health` on a new client. After it, axum accepted each client before it,
/// and hyper read what they sent (plan #591, the order of the rows).
async fn health(address: SocketAddr) -> String {
    let mut tcp = TcpStream::connect(address).await.unwrap();
    let request = format!("GET /health HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n");
    tcp.write_all(request.as_bytes()).await.unwrap();
    let mut response = String::new();
    let read = tokio::time::timeout(HANG_GUARD, tcp.read_to_string(&mut response)).await;
    read.expect("hang: no health").unwrap();
    response
}

/// What `tcp` reads until the engine closes it; an empty text for a reset.
async fn rest(tcp: &mut TcpStream) -> String {
    let mut response = String::new();
    let read = tokio::time::timeout(HANG_GUARD, tcp.read_to_string(&mut response)).await;
    match read.expect("hang: no answer and no close") {
        Ok(_) => response,
        Err(error) => {
            assert_eq!(error.kind(), std::io::ErrorKind::ConnectionReset, "{error}");
            String::new()
        }
    }
}

/// B sends `Stop` and gets `Stopping`, then a close frame.
async fn stop(socket: &mut Socket) {
    send(socket, &json!("Stop")).await;
    assert_eq!(answer(socket).await, "Stopping");
    let closed = tokio::time::timeout(HANG_GUARD, async {
        while let Some(Ok(message)) = socket.next().await {
            if matches!(message, Message::Close(_)) {
                return true;
            }
        }
        false
    });
    assert!(
        closed.await.expect("hang: B was not closed"),
        "B ended with no close frame"
    );
}

/// Plan #591, rows H2 to H7: at a `Stop`, `serve` waits for an HTTP connection that did not
/// upgrade until it ends or the limit passes; after a failed tick it does not wait.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_waits_at_most_its_limit_for_http_connections() {
    let half = |(head, _): (&'static str, &str)| First::Bytes(head);
    // (row, H writes first, the end, then H, the limit, `serve` fails)
    let cases = [
        (
            "H2",
            First::Bytes("G"),
            Ending::TickFails,
            Then::Stays,
            NEVER,
            true,
        ),
        (
            "H3a",
            First::Nothing,
            Ending::Stop,
            Then::Stays,
            NEVER,
            false,
        ),
        (
            "H3b",
            First::WholeVersion,
            Ending::Stop,
            Then::Stays,
            NEVER,
            false,
        ),
        (
            "H4",
            First::Bytes("G"),
            Ending::Stop,
            Then::Closes,
            NEVER,
            false,
        ),
        (
            "H5",
            half(HALF_VERSION),
            Ending::Stop,
            Then::Rest(HALF_VERSION.1),
            NEVER,
            false,
        ),
        (
            "H6",
            half(HALF_UPGRADE),
            Ending::Stop,
            Then::RestAfterServe(HALF_UPGRADE.1),
            Duration::from_secs(1),
            false,
        ),
        (
            "H7",
            First::Bytes("G"),
            Ending::StopThenTickFails,
            Then::Stays,
            NEVER,
            true,
        ),
    ];
    for (row, first, end, then, limit, fails) in cases {
        let (engine, sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(engine_server::serve_waiting(
            listener, engine, sender, None, None, limit, NEVER,
        ));
        let mut b = open(address).await;
        let mut h = TcpStream::connect(address).await.unwrap();
        match first {
            First::Nothing => {}
            First::Bytes(bytes) => h.write_all(bytes.as_bytes()).await.unwrap(),
            First::WholeVersion => {
                let request = "GET /version HTTP/1.1\r\nHost: engine\r\n\r\n";
                h.write_all(request.as_bytes()).await.unwrap();
                let mut answer = [0; 512];
                let read = tokio::time::timeout(HANG_GUARD, h.read(&mut answer)).await;
                let size = read.expect("hang: no version").unwrap();
                assert!(answer[..size].starts_with(b"HTTP/1.1 200"), "{row}");
            }
        }
        assert!(health(address).await.starts_with("HTTP/1.1 200"), "{row}");
        match end {
            Ending::Stop => stop(&mut b).await,
            Ending::TickFails => wakes.fail_tick(),
            Ending::StopThenTickFails => {
                stop(&mut b).await;
                wakes.fail_tick();
            }
        }
        let served = match then {
            Then::Stays => tokio::time::timeout(HANG_GUARD, server).await,
            Then::Closes => {
                assert!(!server.is_finished(), "{row}: serve waits for H");
                drop(h.shutdown().await);
                tokio::time::timeout(HANG_GUARD, server).await
            }
            Then::Rest(rest_of_it) => {
                assert!(!server.is_finished(), "{row}: serve waits for H");
                h.write_all(rest_of_it.as_bytes()).await.unwrap();
                let version = rest(&mut h).await;
                assert!(version.starts_with("HTTP/1.1 200"), "{row}: {version}");
                tokio::time::timeout(HANG_GUARD, server).await
            }
            Then::RestAfterServe(rest_of_it) => {
                let served = tokio::time::timeout(HANG_GUARD, server).await;
                let _ = h.write_all(rest_of_it.as_bytes()).await; // a closed connection refuses it
                let answer = rest(&mut h).await;
                assert!(
                    answer.is_empty() || answer.starts_with("HTTP/1.1 503"),
                    "{row}: {answer}"
                );
                served
            }
        };
        let Ok(served) = served else {
            panic!("hang: {row}: serve did not end");
        };
        let served = served.unwrap();
        assert_eq!(served.is_err(), fails, "{row}");
        if let Err(error) = served {
            assert!(
                error
                    .get_ref()
                    .is_some_and(|e| e.is::<engine::TickFailed>()),
                "{row}: {error}"
            );
        }
        drop(h);
    }
}

/// Plan #591, row H1 and its bytes: H sent `G` and stays. At `Stop`, `serve` waits for H at
/// most `HTTP_WAIT`, and the wake after `Stopping` hands no frame of the DMX USB Pro.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_ends_the_wait_for_a_half_request_and_hands_no_frame_after_it() {
    let heard = Heard::default();
    let stopped = Arc::new(AtomicBool::new(false));
    let opens = common::open(Some(Arc::clone(&heard)), Arc::clone(&stopped));
    let (engine, sender, mut wakes) = Engine::start_stepped(Universes::ONE, opens).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let server = tokio::spawn(engine_server::serve(listener, engine, sender, None, None));
    let mut b = open(address).await;
    let adapter = json!({"SetOutput": {
        "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
        "universes": {"first": 1, "count": 1}, "rate": null,
    }});
    assert_eq!(command(&mut b, adapter).await, "Accepted");
    block_in_place(|| wakes.hold()).unwrap();
    wakes.events();
    let press = json!({"SetChannel": {"channel": {"universe": 1, "address": 1}, "value": 200}});
    assert!(taken(&command(&mut b, press).await));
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
    let mut frame = [0; 512];
    frame[0] = 200;
    tokio::time::timeout(HANG_GUARD, async {
        while !heard.lock().unwrap().contains(&frame) {
            tokio::time::sleep(Duration::from_millis(1)).await; // poll
        }
    })
    .await
    .expect("hang: the press is not on the port");

    let mut h = TcpStream::connect(address).await.unwrap();
    h.write_all(b"G").await.unwrap();
    assert!(health(address).await.starts_with("HTTP/1.1 200"));
    stop(&mut b).await;
    wakes.events();
    block_in_place(|| wakes.wake()).unwrap();
    let after = wakes.events();
    let handed = after
        .iter()
        .any(|event| matches!(event, Event::Handed { output, .. } if output.slot() == 0));
    assert!(!handed, "a frame after the Stop: {after:?}");
    wakes.run();
    let served = tokio::time::timeout(HANG_GUARD, server).await;
    served.expect("hang: serve waits for H").unwrap().unwrap();
    stopped.store(true, std::sync::atomic::Ordering::Relaxed);
    drop(h);
}
