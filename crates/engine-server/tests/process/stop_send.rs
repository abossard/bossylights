//! One blocked reply in the shipped engine. Check the output, save, exit and next start.

use super::{engine, engine_command, exited, listening, spawn, stderr};
use crate::common::{
    LARGE_REPLY, LARGE_SHOW_GROUPS, Socket, answer, command, connect_as, connect_unread, reply_cut,
    reply_started, seed_large_show, send, stop_close, taken,
};
use futures_util::StreamExt;
use serde_json::{Value, json};
use std::net::SocketAddr;
use tokio::net::UdpSocket;

/// DDP v1 with push, RGB24, destination 1, offset 0, and 510 payload bytes.
fn channel_one(packet: &[u8]) -> u8 {
    assert_eq!(packet.len(), 520);
    assert_eq!(packet[0], 0x41);
    assert!((1..=15).contains(&packet[1]));
    assert_eq!(&packet[2..10], &[0x0B, 1, 0, 0, 0, 0, 1, 0xFE]);
    assert_eq!(&packet[11..], &[0; 509]);
    packet[10]
}

async fn stop(window: &mut Socket) {
    send(window, &json!("Stop")).await;
    assert_eq!(answer(window).await, "Stopping");
    stop_close(window).await;
}

// proves: f-engine
#[tokio::test]
async fn stop_exits_with_one_reply_unread_and_preserves_the_show() {
    let folder = tempfile::tempdir().unwrap();
    let show = folder.path().join("Show.bossylights");
    seed_large_show(&show);
    let mut launch = engine_command("127.0.0.1:0", None);
    launch.args(["--universes", "64", "--show"]).arg(&show);
    let mut first = spawn(launch);
    let address: SocketAddr = listening(&mut first).parse().unwrap();
    let mut window = connect_as(address, "tauri://localhost").await.unwrap();
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let destination = udp.local_addr().unwrap().to_string();
    // Two outputs send to one device: each one ends dark, so the device does (@DARK-QUIT).
    for output in [1, 2] {
        assert_eq!(
            command(
                &mut window,
                json!({"SetOutput": {
                    "output": output, "kind": {"Ddp": {"address": destination, "color": "Rgb"}},
                    "universes": {"first": 1, "count": 1}, "rate": "30",
                }})
            )
            .await,
            "Accepted"
        );
    }
    assert!(taken(
        &command(
            &mut window,
            json!({"SetChannel": {
                "channel": {"universe": 1, "address": 1}, "value": 200,
            }})
        )
        .await
    ));
    assert_eq!(
        command(
            &mut window,
            json!({"SetGroup": {
                "name": "Stop witness", "members": [],
            }})
        )
        .await,
        "Accepted"
    );
    let mut packet = [0; 1500];
    loop {
        let size = udp.recv(&mut packet).await.unwrap();
        if channel_one(&packet[..size]) == 200 {
            break;
        }
    }

    send(&mut window, &json!("Query")).await;
    let sample = window.next().await.unwrap().unwrap();
    assert!(
        sample.len() > LARGE_REPLY,
        "the actual reply was {} bytes",
        sample.len()
    );
    let picture: Value = serde_json::from_str(sample.to_text().unwrap()).unwrap();
    assert_eq!(
        picture["Picture"]["universes"].as_array().unwrap().len(),
        64
    );

    let mut unread = connect_unread(address).await;
    send(&mut unread, &json!("Query")).await;
    reply_started(&mut unread).await;
    stop(&mut window).await;
    let status = exited(&mut first);
    let report = stderr(&mut first);
    assert_eq!(status.code(), Some(0), "{report}");
    assert!(report.contains("stopped at frame "), "{report}");
    assert!(report.contains("output 1: accepted "), "{report}");
    // The process cannot send now. Loopback can still have bytes from before Stop.
    let mut last = Vec::new();
    while let Some(size) = queued(&udp, &mut packet) {
        last.push(channel_one(&packet[..size]));
    }
    assert_eq!(last.last(), Some(&0), "{last:?}");
    last.retain(|level| *level != 200);
    assert_eq!(last, [0, 0], "one last frame for each output");
    assert!(
        reply_cut(&mut unread).await < LARGE_REPLY,
        "the send was not cut"
    );
    assert!(queued(&udp, &mut packet).is_none(), "new DDP after exit");

    let saved: Value = serde_json::from_slice(&std::fs::read(&show).unwrap()).unwrap();
    assert_eq!(
        saved["groups"].as_array().unwrap().len(),
        LARGE_SHOW_GROUPS + 1
    );
    assert_eq!(
        saved["groups"][LARGE_SHOW_GROUPS],
        json!({"name": "Stop witness", "members": []})
    );

    let mut next = engine(&address.to_string());
    assert_eq!(listening(&mut next), address.to_string());
    stop(&mut connect_as(address, "tauri://localhost").await.unwrap()).await;
    assert_eq!(exited(&mut next).code(), Some(0));
}

fn queued(udp: &UdpSocket, bytes: &mut [u8]) -> Option<usize> {
    match udp.try_recv(bytes) {
        Ok(size) => Some(size),
        Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => None,
        Err(error) => panic!("read queued DDP: {error}"),
    }
}
