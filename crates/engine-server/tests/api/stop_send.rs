//! The engine at Stop with one client that leaves a reply unread (plan #589).

use super::{answer, command, open, send, set};
use crate::common::{
    ExclusiveDmx, HANG_GUARD, LARGE_REPLY, SMALL_BUFFER, Socket, connect_unread, reply_cut,
    reply_started, seed_large_show, stop_close, taken,
};
use axum::serve::ListenerExt;
use engine::{Engine, Event, Sender, Universes};
use futures_util::StreamExt;
use serde_json::{Value, json};
use std::io;
use std::net::SocketAddr;
use std::os::fd::AsRawFd;
use std::path::PathBuf;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::task::{JoinHandle, block_in_place};
use tokio::time::timeout;

type Served = JoinHandle<io::Result<Engine>>;

fn universes() -> Universes {
    Universes::new(64).unwrap()
}

async fn serve(
    engine: Engine,
    sender: Sender,
    show: Option<PathBuf>,
    reply_wait: Duration,
) -> (SocketAddr, Served) {
    use nix::sys::socket::{getsockopt, setsockopt, sockopt::SndBuf};
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let listener = listener.tap_io(|tcp| {
        let fd = tcp.as_raw_fd();
        setsockopt(fd, SndBuf, &SMALL_BUFFER).unwrap();
        assert!(getsockopt(fd, SndBuf).unwrap() <= SMALL_BUFFER * 2);
    });
    let fixtures = show.as_ref().map(|_| {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../fixture-library/tests/definitions")
    });
    let show = show.map(engine_server::show::Source::File);
    let server = tokio::spawn(engine_server::serve_waiting(
        listener,
        engine,
        sender,
        fixtures,
        show,
        Duration::from_secs(1),
        reply_wait,
    ));
    (address, server)
}

/// The actual reply is larger than the two effective TCP buffers put together.
async fn query_fills_socket(address: SocketAddr, reader: &mut Socket) -> Socket {
    send(reader, &json!("Query")).await;
    let sample = timeout(HANG_GUARD, reader.next())
        .await
        .expect("hang: no sample reply")
        .unwrap()
        .unwrap();
    assert!(
        sample.len() > LARGE_REPLY,
        "the actual reply was {} bytes",
        sample.len()
    );
    let mut unread = connect_unread(address).await;
    send(&mut unread, &json!("Query")).await;
    reply_started(&mut unread).await;
    unread
}

async fn stop(reader: &mut Socket) {
    send(reader, &json!("Stop")).await;
    assert_eq!(answer(reader).await, "Stopping");
    stop_close(reader).await;
}

async fn ended(server: Served) -> io::Result<Engine> {
    timeout(HANG_GUARD, server)
        .await
        .expect("hang: serve did not return with the reply held")
        .unwrap()
}

/// S1: a client that does not read cannot keep a clean Stop from returning the engine.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_releases_a_blocked_reply_without_handing_new_dmx() {
    let (open_usb, usb) = ExclusiveDmx::new();
    let (engine, sender, mut wakes) = Engine::start_stepped(universes(), open_usb).unwrap();
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("Show.bossylights");
    seed_large_show(&file);
    let (address, server) = serve(engine, sender, Some(file.clone()), Duration::from_secs(1)).await;
    let mut b = open(address).await;
    let patch = json!({"Patch": {
        "name": "PAR 1", "maker": "Generic", "model": "Generic RGB", "mode": "RGB",
        "at": {"universe": 1, "address": 37},
    }});
    let patched = timeout(HANG_GUARD, async {
        loop {
            let reply = command(&mut b, patch.clone()).await;
            if reply != json!({"Refused": {"reason": "NoSuchFixture"}}) {
                break reply;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("hang: the library was not read");
    assert_eq!(patched, json!({"Patched": {"fixture": 1}}));
    assert_eq!(
        command(
            &mut b,
            json!({"SetOutput": {
                "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
                "universes": {"first": 1, "count": 1}, "rate": null,
            }})
        )
        .await,
        "Accepted"
    );
    let mut a = query_fills_socket(address, &mut b).await;
    block_in_place(|| wakes.hold()).unwrap();
    send(&mut b, &set(1, 1, 200)).await;
    assert!(taken(&answer(&mut b).await));
    let mut frame = [0; 512];
    frame[0] = 200;
    timeout(HANG_GUARD, async {
        while !usb.heard.lock().unwrap().contains(&frame) {
            block_in_place(|| wakes.wake()).unwrap();
            tokio::time::sleep(Duration::from_millis(1)).await; // poll
        }
    })
    .await
    .expect("hang: no complete ENTTEC frame at 1/1 = 200");
    assert!(
        serialport::new(&usb.port, 0).open_native().is_err(),
        "the engine holds the port exclusively"
    );
    stop(&mut b).await;
    wakes.events();
    block_in_place(|| wakes.wake()).unwrap();
    let after = wakes.events();
    assert!(
        !after
            .iter()
            .any(|event| matches!(event, Event::Handed { output, .. } if output.slot() == 0)),
        "the wake after Stop handed a frame: {after:?}"
    );
    wakes.run();
    drop(ended(server).await.unwrap());
    assert!(
        reply_cut(&mut a).await < LARGE_REPLY,
        "the send was not cut"
    );

    let saved: Value = serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap();
    let patch = &saved["patch"][0];
    assert_eq!(patch["fixture"], 1);
    assert_eq!(patch["at"], json!({"universe": 1, "address": 37}));
    assert_eq!(
        saved["modes"][patch["mode"].as_str().unwrap()]["model"],
        "Generic RGB"
    );
    let port = usb.port.clone();
    timeout(
        HANG_GUARD,
        tokio::task::spawn_blocking(move || serialport::new(port, 0).open_native()),
    )
    .await
    .expect("hang: the USB port did not reopen")
    .unwrap()
    .unwrap();
    let heard = usb.heard.lock().unwrap();
    assert!(heard.contains(&frame));
    assert!(
        heard
            .iter()
            .all(|bytes| *bytes == [0; 512] || *bytes == frame)
    );
}
