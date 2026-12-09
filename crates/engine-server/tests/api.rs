//! End to end: a client adds a DDP output over the WebSocket, sends "set channel", and
//! sees it in the state stream and in the bytes on the DDP socket in the next frame.

mod common;
#[path = "api/stop_send.rs"]
mod stop_send;

use common::{HANG_GUARD, Heard, Socket, answer, command, connect as open, send, taken};
use engine::{Engine, Event, Universes};
use futures_util::{FutureExt, SinkExt, StreamExt};
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use tokio::task::JoinHandle;
use tokio::task::block_in_place;
use tokio_tungstenite::tungstenite::Message;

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
