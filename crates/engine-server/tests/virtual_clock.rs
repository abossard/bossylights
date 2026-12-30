//! Virtual time (`src/clock.rs`): 2 runs of the same commands and advances give equal
//! frames at a DDP device at 60 Hz and at a DMX USB Pro at 44 Hz, and no output drops a
//! frame. Run it with `--nocapture` to see the cost of one engine frame.

#[path = "common/mod.rs"]
mod common;
mod test_waits;

use common::{Heard, command, connect, send, taken};
use engine::{Engine, Open};
use engine_core::{Adapter, OutputKind, OutputNumber, Universes};
use engine_server::Virtual;
use outputs::dmx_usb_pro::DmxUsbPro;
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream, UdpSocket};

/// What one run gave.
#[derive(Debug, PartialEq)]
struct Run {
    /// Each DDP packet, with its sequence number.
    ddp: Vec<Vec<u8>>,
    /// The channels of each DMX USB Pro message.
    dmx: Vec<[u8; 512]>,
    /// The reply of each advance, with no device: the DDP device has a new port in each run.
    advanced: Vec<Value>,
}

#[tokio::test]
async fn two_runs_give_equal_frames() {
    let first = run().await;
    let second = run().await;
    assert!(!first.ddp.is_empty() && !first.dmx.is_empty());
    assert_eq!(first, second);
}

/// @WHY-SOURCES: the history of a channel has the lowest and the highest byte of each 250 ms, the
/// newest last, for 60 s at most. The reader fills it while nobody asks. A time with no frame has
/// the last byte before it, and the slots before the first frame are not in the answer.
#[tokio::test]
async fn the_history_of_a_channel_has_the_lowest_and_highest_byte_of_each_250_ms() {
    let (engine, sender, clock) =
        Virtual::start_with(Universes::ONE, common::open_virtual(None)).unwrap();
    let address = common::serve_virtual(engine, sender, clock, None).await;
    let mut socket = connect(address).await;
    let [asked, late_asked] = [1, 512];

    advance_to(address, 1_100).await;
    let mut slots = vec![[0, 0]; 5];
    assert_eq!(history(&mut socket, asked).await, (4, slots.clone()));

    // 2 values in the open slot: it has both, and the 0 from before them.
    set(&mut socket, asked, 255).await;
    set(&mut socket, asked, 40).await;
    set(&mut socket, late_asked, 77).await;
    slots[4] = [0, 255];
    for _ in 0..2 {
        assert_eq!(history(&mut socket, asked).await, (4, slots.clone()));
    }
    advance_to(address, 1_600).await;
    slots.extend([[40, 40]; 2]);
    assert_eq!(history(&mut socket, asked).await, (6, slots.clone()));

    // The next frame comes 2 s late, with a new value: the slots with no frame have the last byte.
    late(address, 2_000).await;
    set(&mut socket, asked, 200).await;
    late(address, 0).await;
    slots.extend([[40, 40]; 7]);
    slots.push([200, 200]);
    assert_eq!(history(&mut socket, asked).await, (14, slots));

    // The first question about a channel gives its past.
    let mut past = vec![[0, 0]; 4];
    past.push([0, 77]);
    past.extend([[77, 77]; 10]);
    assert_eq!(history(&mut socket, late_asked).await, (14, past));

    // After more than 60 s only the last 240 slots stay.
    advance_to(address, 62_100).await;
    let mut slots = vec![[40, 40]; 5];
    slots.extend([[200, 200]; 235]);
    assert_eq!(history(&mut socket, asked).await, (248, slots));

    // No frame for more than 60 s.
    late(address, 70_000).await;
    set(&mut socket, asked, 10).await;
    let mut slots = vec![[200, 200]; 239];
    slots.push([10, 10]);
    assert_eq!(history(&mut socket, asked).await, (528, slots));
    send(&mut socket, &json!("Stop")).await;
}

/// The number of the slot of the newest frame, which `Why` gives, and the slots of `ChannelHistory`.
async fn history(socket: &mut common::Socket, address: u16) -> (u64, Vec<[u8; 2]>) {
    let channel = json!({"universe": 1, "address": address});
    let mut replies = Vec::new();
    for request in ["Why", "ChannelHistory"] {
        send(socket, &json!({request: {"channel": channel}})).await;
        let mut reply = common::answer(socket).await;
        let reply = reply
            .get_mut(request)
            .unwrap_or_else(|| panic!("no answer to {request}"));
        assert_eq!(reply["channel"], channel);
        replies.push(reply.take());
    }
    let slot = replies[0]["slot"].as_u64().expect("the slot of Why");
    let slots = serde_json::from_value(replies[1]["slots"].take()).unwrap();
    (slot, slots)
}

/// Sets channel `address` of universe 1 by hand: it runs 1 engine frame.
async fn set(socket: &mut common::Socket, address: u16, value: u8) {
    let set =
        json!({"SetChannel": {"channel": {"universe": 1, "address": address}, "value": value}});
    assert!(taken(&command(socket, set).await));
}

/// Moves the engine time on to `to` milliseconds.
async fn advance_to(address: SocketAddr, to: u32) {
    let now = advance(address, 0).await["now"].as_f64().unwrap();
    let span = Duration::from_secs_f64((f64::from(to) - now) / 1000.0);
    advance(address, u64::try_from(span.as_millis()).unwrap()).await;
}

/// From now on each engine frame comes `by` milliseconds late.
async fn late(address: SocketAddr, by: u32) {
    let response = common::post(address, "/test/late", by.to_string().as_bytes()).await;
    assert!(response.starts_with("HTTP/1.1 200"), "{response}");
}

/// `POST /test/samples` takes whole `f32` samples and the engine time of the first one, and
/// refuses the rest with 400. `input` is the place of a device from 1: the samples of a device
/// that is not open are correct too.
#[tokio::test]
async fn the_samples_route_refuses_what_is_not_samples_with_a_time() {
    let (engine, sender, clock) = Virtual::start(Universes::ONE).unwrap();
    let address = common::serve_virtual(engine, sender, clock, None).await;
    for (query, bytes, status) in [
        ("?time=0", 8, 200),
        ("?time=0.5", 0, 200),
        ("?time=0", 7, 400),
        ("", 8, 400),
        ("?time=soon", 8, 400),
        ("?time=0&input=1", 8, 200),
        ("?time=0&input=Mixer", 8, 400),
    ] {
        let status_of = post_samples(address, query, bytes).await;
        assert_eq!(status_of, status, "{query} with {bytes} bytes");
    }
}

/// `POST /test/samples` with `query` and `bytes` zero bytes: the status of its answer.
async fn post_samples(address: SocketAddr, query: &str, bytes: usize) -> u16 {
    let to = format!("/test/samples{query}");
    let response = common::post(address, &to, &vec![0; bytes]).await;
    let status = response
        .strip_prefix("HTTP/1.1 ")
        .and_then(|rest| rest.get(..3));
    status
        .unwrap_or_else(|| panic!("{response}"))
        .parse()
        .unwrap()
}

/// Each command runs 1 engine frame, and each advance the frames of its span.
async fn run() -> Run {
    let heard = Heard::default();
    let (engine, sender, clock) =
        Virtual::start_with(Universes::ONE, usb(Arc::clone(&heard))).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let served = tokio::spawn(engine_server::serve_on(
        listener,
        engine,
        sender,
        Some(clock),
        None,
        None,
    ));
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let mut socket = connect(address).await;
    for (output, kind, rate) in [
        (1, ddp, "60"),
        (2, json!({"DmxUsbPro": {"adapter": 1}}), "44"),
    ] {
        let set = json!({"SetOutput": {
            "output": output, "kind": kind, "universes": [1], "rate": rate,
        }});
        assert_eq!(command(&mut socket, set).await, "Accepted");
    }
    let mut advanced = Vec::new();
    for (value, span) in [(255, 500), (128, 1000), (0, 250)] {
        let set = json!({"SetChannel": {"channel": {"universe": 1, "address": 1}, "value": value}});
        assert!(taken(&command(&mut socket, set).await));
        advanced.push(advance(address, span).await);
    }
    let started = Instant::now();
    let measured = advance(address, 10_000).await;
    let frames = measured["frames"].as_u64().unwrap();
    eprintln!(
        "one engine frame with 2 outputs: {:?} ({frames} frames)",
        started.elapsed() / u32::try_from(frames).unwrap()
    );
    advanced.push(measured);
    send(&mut socket, &json!("Stop")).await;
    let mut engine = served.await.unwrap().unwrap();
    let [ddp, dmx] = [1, 2].map(|n| accepted(&mut engine, n));
    common::heard_until(&heard, |frames| frames.len() >= dmx);
    let run = Run {
        ddp: common::arrived(&udp.into_std().unwrap()),
        dmx: heard.lock().unwrap().clone(),
        advanced,
    };
    // The engine counts the outcome of a frame at a later wake: the last one may be missing.
    assert!(
        run.ddp.len() >= ddp && run.dmx.len() >= dmx,
        "each accepted frame came"
    );
    run
}

/// The frames that output `n` sent, once none was dropped or failed.
fn accepted(engine: &mut Engine, n: u16) -> usize {
    let picture = engine.fresh().unwrap();
    let output = picture.output(OutputNumber::try_from(n).unwrap()).unwrap();
    let counters = output.counters;
    assert_eq!((counters.dropped, counters.failed), (0, 0), "output {n}");
    usize::try_from(counters.accepted).unwrap()
}

/// `POST /test/advance` with `span` milliseconds: its reply.
async fn advance(address: SocketAddr, span: u64) -> Value {
    let body = span.to_string();
    let request = format!(
        "POST /test/advance HTTP/1.1\r\nHost: {address}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let mut tcp = TcpStream::connect(address).await.unwrap();
    tcp.write_all(request.as_bytes()).await.unwrap();
    let mut response = String::new();
    tcp.read_to_string(&mut response).await.unwrap();
    assert!(response.starts_with("HTTP/1.1 200"), "{response}");
    let (_, body) = response.split_once("\r\n\r\n").unwrap();
    let mut reply: Value = serde_json::from_str(body).unwrap();
    for output in reply["outputs"].as_array_mut().unwrap() {
        output.as_object_mut().unwrap().remove("kind");
    }
    reply
}

/// The engine's `open` in virtual time: DDP as the engine opens it, adapter 1 a fake DMX USB
/// Pro whose messages `listen` reads into `heard`.
fn usb(heard: Heard) -> Open {
    let mut find = Some(common::find(Some(heard)));
    Box::new(move |kind| match kind {
        OutputKind::DmxUsbPro {
            adapter: Adapter::FIRST,
        } => {
            let find = find.take().ok_or(std::io::ErrorKind::NotFound)?;
            Ok(Box::new(DmxUsbPro::open_virtual(find)?))
        }
        OutputKind::Ddp { .. } | OutputKind::ArtNet { .. } | OutputKind::DmxUsbPro { .. } => {
            outputs::open_virtual(kind)
        }
    })
}
