//! Virtual time (`src/clock.rs`): 2 runs of the same commands and advances give equal
//! frames at a DDP device at 60 Hz and at a DMX USB Pro at 44 Hz, and no output drops a
//! frame. Run it with `--nocapture` to see the cost of one engine frame.

#[path = "common/mod.rs"]
mod common;

use common::{HANG_GUARD, Heard, command, connect, send, taken};
use engine::{Adapter, Engine, Open, OutputKind, OutputNumber, Universes};
use engine_server::Virtual;
use outputs::dmx_usb_pro::DmxUsbPro;
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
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

/// Each command runs 1 engine frame, and each advance the frames of its span.
async fn run() -> Run {
    let heard = Heard::default();
    let stop = Arc::new(AtomicBool::new(false));
    let (engine, sender, clock) =
        Virtual::start_with(Universes::ONE, usb(Arc::clone(&heard), Arc::clone(&stop))).unwrap();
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
            "output": output, "kind": kind, "universes": {"first": 1, "count": 1}, "rate": rate,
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
    let mut engine = tokio::time::timeout(HANG_GUARD, served)
        .await
        .expect("hang: the server did not stop")
        .unwrap()
        .unwrap();
    let [ddp, dmx] = [1, 2].map(|n| accepted(&mut engine, n));
    let started = Instant::now();
    while heard.lock().unwrap().len() < dmx && started.elapsed() < HANG_GUARD {
        thread::sleep(Duration::from_millis(1)); // poll the reader of the fake port
    }
    stop.store(true, Ordering::Relaxed);
    let run = Run {
        ddp: packets(&udp),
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
fn accepted(engine: &mut Engine, n: u8) -> usize {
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
    tokio::time::timeout(HANG_GUARD, tcp.read_to_string(&mut response))
        .await
        .expect("hang: no reply to the advance")
        .unwrap();
    assert!(response.starts_with("HTTP/1.1 200"), "{response}");
    let (_, body) = response.split_once("\r\n\r\n").unwrap();
    let mut reply: Value = serde_json::from_str(body).unwrap();
    for output in reply["outputs"].as_array_mut().unwrap() {
        output.as_object_mut().unwrap().remove("kind");
    }
    reply
}

/// Each DDP packet that came, in order.
fn packets(udp: &UdpSocket) -> Vec<Vec<u8>> {
    let mut packets = Vec::new();
    let mut packet = [0; 1500];
    while let Ok(size) = udp.try_recv(&mut packet) {
        packets.push(packet[..size].to_vec());
    }
    packets
}

/// The engine's `open` in virtual time: DDP as the engine opens it, adapter 1 a fake DMX USB
/// Pro whose messages `listen` reads into `heard`.
fn usb(heard: Heard, stop: Arc<AtomicBool>) -> Open {
    let mut find = Some(common::find(Some(heard), stop));
    Box::new(move |kind| match kind {
        OutputKind::DmxUsbPro {
            adapter: Adapter::FIRST,
        } => {
            let find = find.take().ok_or(std::io::ErrorKind::NotFound)?;
            Ok(Box::new(DmxUsbPro::open_virtual(find)?))
        }
        OutputKind::Ddp { .. } | OutputKind::DmxUsbPro { .. } => outputs::open_virtual(kind),
    })
}
