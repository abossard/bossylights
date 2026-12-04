//! #634: the API reads the same mixed channel bytes that a DDP receiver gets.
//! The fixture definitions and the hand table are in `plans/634.md`, rows A0 through A8.

use crate::wire_common::{HANG_GUARD, Socket, answer, command, connect, send, serve, taken};
use engine::{Engine, Universes};
use futures_util::StreamExt;
use serde_json::{Value, json};
use std::fs;
use std::path::Path;
use tokio::net::UdpSocket;
use tokio::time::timeout;

const HEADER: usize = 10;
// An unpatched channel, address 65. It identifies the edit without selecting its result.
const MARKER: usize = 64;
type Frame = [u8; 512];

fn fixtures() -> tempfile::TempDir {
    let folder = tempfile::tempdir().unwrap();
    let here = Path::new(env!("CARGO_MANIFEST_DIR"));
    for (from, file) in [
        ("../../fixtures/qlcplus/Abstract", "Abstract-VR8.qxf"),
        ("../rig/tests/definitions", "Ayrton-Mistral.qxf"),
    ] {
        fs::copy(here.join(from).join(file), folder.path().join(file)).unwrap();
    }
    folder
}

async fn picture(socket: &mut Socket, request: &str) -> Value {
    send(socket, &json!(request)).await;
    let mut reply = answer(socket).await;
    assert!(reply["Picture"].is_object(), "{request}: {reply}");
    reply["Picture"].take()
}

fn levels(picture: &Value) -> Frame {
    let universes = picture["universes"].as_array().unwrap();
    assert_eq!(universes.len(), 1);
    let channels = universes[0].as_array().unwrap();
    assert_eq!(channels.len(), 512);
    std::array::from_fn(|i| byte(&channels[i]))
}

fn byte(value: &Value) -> u8 {
    u8::try_from(value.as_u64().unwrap()).unwrap()
}

async fn captured(udp: &UdpSocket, marker: u8, row: &str) -> Frame {
    timeout(HANG_GUARD, async {
        let mut packet = [0; 1500];
        loop {
            let size = udp.recv(&mut packet).await.unwrap();
            assert_eq!(size, HEADER + 512, "{row}: DDP packet size");
            assert_eq!(packet[0], 0x41, "{row}: DDP version 1 with PUSH");
            assert_eq!(
                &packet[2..HEADER],
                &[0x1b, 1, 0, 0, 0, 0, 2, 0],
                "{row}: DDP RGBW 8-bit, destination 1, offset 0, length 512"
            );
            let bytes = &packet[HEADER..size];
            if bytes[MARKER] == marker {
                return bytes.try_into().unwrap();
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("hang: {row}: no DDP packet with marker {marker}"))
}

async fn queried(socket: &mut Socket, marker: u8, row: &str) -> Value {
    timeout(HANG_GUARD, async {
        loop {
            let picture = picture(socket, "Query").await;
            if byte(&picture["universes"][0][MARKER]) == marker {
                return picture;
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("hang: {row}: no Query picture with marker {marker}"))
}

/// Apply the same message sequence an external subscriber gets, without issuing a Query.
async fn receive_changes(
    socket: &mut Socket,
    frame: &mut Frame,
    held: &mut Option<u64>,
    marker: u8,
    row: &str,
) {
    timeout(HANG_GUARD, async {
        while frame[MARKER] != marker {
            let message = socket.next().await.unwrap().unwrap();
            let reply: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
            if reply.get("Health").is_some() {
                continue;
            }
            let changes = &reply["Changed"];
            for channel in changes["channels"].as_array().unwrap() {
                assert_eq!(channel["universe"], 1, "{row}: {channel}");
                let slot =
                    usize::from(u16::try_from(channel["address"].as_u64().unwrap()).unwrap());
                let value = byte(&channel["value"]);
                assert_ne!(frame[slot - 1], value, "{row}: repeated level: {channel}");
                frame[slot - 1] = value;
            }
            for light in changes["lights"].as_array().unwrap() {
                *held = light["intensity"].as_u64();
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("hang: {row}: subscription did not get marker {marker}"));
}

// proves: f-engine, r-headless
#[tokio::test(flavor = "multi_thread")]
async fn query_and_subscribe_report_the_same_mixed_bytes_as_ddp() {
    let fixtures = fixtures();
    let (engine, sender) = Engine::start(Universes::ONE).unwrap();
    let address = serve(engine, sender, Some(fixtures.path().to_path_buf())).await;
    let mut control = connect(address).await;
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let output = json!({"SetOutput": {
        "output": 1, "kind": {"Ddp": {"address": udp.local_addr().unwrap(), "color": "Rgbw"}},
        "universes": {"first": 1, "count": 1}, "rate": null,
    }});
    assert_eq!(command(&mut control, output).await, "Accepted");
    timeout(HANG_GUARD, async {
        loop {
            let library = picture(&mut control, "Query").await["library"].clone();
            if library != "Reading" {
                assert!(
                    library.get("Read").is_some(),
                    "could not read fixtures: {library}"
                );
                break;
            }
        }
    })
    .await
    .expect("hang: fixture library still loading");

    let mut subscriber = connect(address).await;
    let initial = picture(&mut subscriber, "Subscribe").await;
    let mut subscribed = levels(&initial);
    let mut held = None;
    assert_eq!(initial["lights"], json!([]));

    let patch = |maker, model, mode, address| {
        json!({"Patch": {"name": model, "maker": maker, "model": model, "mode": mode,
            "at": {"universe": 1, "address": address},
        }})
    };
    let raw = |address, value| json!({"SetChannel": {"channel": {"universe": 1, "address": address}, "value": value}});
    let latch = |on| json!({"SetBlackoutLatch": {"on": on}});
    let release_pan = json!({"ReleaseChannel": {"channel": {"universe": 1, "address": 1}}});
    let full = json!({"SetIntensity": {"target": {"Fixture": {"fixture": 2}}, "intensity": 65535}});
    let master = json!({"SetMaster": {"level": 128}});
    let unpatch = |fixture| json!({"Unpatch": {"fixture": fixture}});
    let vr8 = [0x80, 0x80, 0, 0x10];
    let mistral = [0x80, 0x80, 0, 0x0b, 0];
    enum Reply {
        Accepted,
        Patched(u16),
        TookHold,
    }
    let edit = |command| (command, Reply::Accepted);
    // Row, edit and reply, VR8 at 1/1, Mistral at 1/17, held intensity (not scaled).
    #[rustfmt::skip]
    let rows = [
        ("A0", vec![], [0; 4], [0; 5], None),
        ("A1", vec![
            (patch("Abstract", "VR8", "VR", 1), Reply::Patched(1)),
            (patch("Ayrton", "Mistral", "Basic", 17), Reply::Patched(2)),
        ], vr8, mistral, None),
        ("A2", vec![edit(raw(1, 0))], [0, 0x80, 0, 0x10], mistral, None),
        ("A3", vec![edit(release_pan)], vr8, mistral, None),
        ("A4", vec![(full, Reply::TookHold)], vr8, [0x80, 0x80, 0, 0x0b, 255], Some(65535)),
        ("A5", vec![edit(master)], vr8, [0x80, 0x80, 0, 0x0b, 128], Some(65535)),
        ("A6", vec![edit(latch(true))], vr8, [0x80, 0x80, 0, 0, 0], Some(65535)),
        ("A7", vec![edit(latch(false))], vr8, [0x80, 0x80, 0, 0x0b, 128], Some(65535)),
        ("A8", vec![edit(unpatch(1)), edit(unpatch(2))], [0; 4], [0; 5], None),
    ];
    for (marker, (row, edits, vr8, mistral, intensity)) in (0_u8..).zip(rows) {
        for (edit, expected) in edits {
            let reply = command(&mut control, edit.clone()).await;
            match expected {
                Reply::Accepted => assert_eq!(reply, "Accepted", "{row}: {edit}"),
                Reply::Patched(fixture) => {
                    assert_eq!(
                        reply,
                        json!({"Patched": {"fixture": fixture}}),
                        "{row}: {edit}"
                    );
                }
                Reply::TookHold => assert!(taken(&reply), "{row}: {edit}: {reply}"),
            }
        }
        if marker != 0 {
            let mark = raw(u16::try_from(MARKER + 1).unwrap(), marker);
            assert_eq!(command(&mut control, mark).await, "Accepted", "{row}");
        }
        let ddp = captured(&udp, marker, row).await;
        assert_eq!(&ddp[..4], &vr8, "{row}: DDP VR8");
        assert_eq!(&ddp[16..21], &mistral, "{row}: DDP Mistral");
        let picture_at_mark = queried(&mut control, marker, row).await;
        let query = levels(&picture_at_mark);
        receive_changes(&mut subscriber, &mut subscribed, &mut held, marker, row).await;
        for (surface, read) in [("Query", &query), ("subscription", &subscribed)] {
            assert_eq!(
                &read[..4],
                &ddp[..4],
                "{row}: {surface} VR8 vs real DDP bytes"
            );
            assert_eq!(
                &read[16..21],
                &ddp[16..21],
                "{row}: {surface} Mistral vs real DDP bytes"
            );
            assert_eq!(read, &ddp, "{row}: {surface} universe vs real DDP bytes");
        }
        assert_eq!(
            picture_at_mark["lights"][0]["intensity"].as_u64(),
            intensity,
            "{row}: Query held intensity"
        );
        assert_eq!(held, intensity, "{row}: subscriber held intensity");
        if row == "A1" {
            let mut fresh = connect(address).await;
            let first = picture(&mut fresh, "Subscribe").await;
            assert_eq!(
                levels(&first),
                ddp,
                "{row}: new subscriber vs real DDP bytes"
            );
        }
    }
}
