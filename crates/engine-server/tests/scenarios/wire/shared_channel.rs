//! End to end over the API (#173): a mode whose two heads name one dimmer is patched at
//! 1:37. The dimmer is the fixture's own light (light 1), each head a light after it. The
//! fixture full and head 1 red send 255 255 0 at 37 to 39 on the DDP socket. A PAR on
//! the fixture's channels is refused, `Overlaps`.
//!
//! One dimming for each light path (#395): Eurolite LED IP PIX Strobe Frost, "19 Channel",
//! has a master dimmer and cells without one. The fixture red at 50% sends the master
//! dimmer 128 and red 255, not 128: 50% light, not 25%.
//!
//! Cameo HydraBeam 4000, "19 Channel", has a master dimmer beside four head dimmers. The
//! fixture red at 50% sends the master 255 and each head dimmer 128 (#395 part 3, W7).
//! Blackout sends the master 0 (W7b). A `SetChannel` on the master is sent as set (W9).

use crate::wire_common as common;

use common::{HANG_GUARD, taken};
use engine::{Engine, Universes};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::time::Instant;
use std::{fs, process};
use tokio::net::{TcpStream, UdpSocket};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// Two heads, each a red channel, both naming the dimmer.
const SHARED: &str = r#"<?xml version="1.0"?>
<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
 <Manufacturer>Test</Manufacturer><Model>Shared</Model><Type>LED Bar (Pixels)</Type>
 <Channel Name="Dimmer" Preset="IntensityDimmer"/>
 <Channel Name="Red 1" Preset="IntensityRed"/>
 <Channel Name="Red 2" Preset="IntensityRed"/>
 <Mode Name="Shared">
  <Channel Number="0">Dimmer</Channel>
  <Channel Number="1">Red 1</Channel>
  <Channel Number="2">Red 2</Channel>
  <Head><Channel>0</Channel><Channel>1</Channel></Head>
  <Head><Channel>0</Channel><Channel>2</Channel></Head>
 </Mode>
</FixtureDefinition>"#;

/// A folder of the shared mode, the Generic RGB PAR, the Frost bar and the HydraBeam.
fn folder() -> PathBuf {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("shared-{}", process::id()));
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("Test-Shared.qxf"), SHARED).unwrap();
    let rgb = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../fixture-library/tests/definitions/Generic-Generic-RGB.qxf");
    fs::copy(rgb, folder.join("Generic-Generic-RGB.qxf")).unwrap();
    let frost = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../fixture-library/tests/definitions/Eurolite-LED-IP-PIX-Strobe-Frost.qxf");
    fs::copy(frost, folder.join("Eurolite-LED-IP-PIX-Strobe-Frost.qxf")).unwrap();
    let hydra = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../rig/tests/definitions/Cameo-HydraBeam-4000.qxf");
    fs::copy(hydra, folder.join("Cameo-HydraBeam-4000.qxf")).unwrap();
    folder
}

async fn send(socket: &mut Socket, request: &Value) {
    socket
        .send(Message::text(request.to_string()))
        .await
        .unwrap();
}

/// The next message that is not a `Changed`.
async fn answer(socket: &mut Socket) -> Value {
    loop {
        let message = tokio::time::timeout(HANG_GUARD, socket.next())
            .await
            .expect("hang: no message came")
            .unwrap()
            .unwrap();
        let reply: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
        if reply.get("Changed").is_none() {
            return reply;
        }
    }
}

async fn command(socket: &mut Socket, command: Value) -> Value {
    send(socket, &json!({"Send": {"command": command}})).await;
    answer(socket).await
}

/// Sends `command` again until the library is read. The reply.
async fn once_read(socket: &mut Socket, patch: &Value) -> Value {
    let started = Instant::now();
    loop {
        let reply = command(socket, patch.clone()).await;
        if reply != json!({"Refused": {"reason": "NoSuchFixture"}}) {
            return reply;
        }
        assert!(started.elapsed() < HANG_GUARD, "hang: no library"); // guard
        tokio::task::yield_now().await;
    }
}

async fn serve() -> SocketAddr {
    let (engine, sender) = Engine::start(Universes::ONE).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(engine_server::serve(
        listener,
        engine,
        sender,
        Some(folder()),
        None,
    ));
    address
}

/// Waits until each address of universe 1 has its byte on the DDP socket.
async fn until(udp: &UdpSocket, bytes: &[(usize, u8)]) {
    let started = Instant::now();
    let mut packet = vec![0; 1500];
    loop {
        let size = tokio::time::timeout(HANG_GUARD, udp.recv(&mut packet))
            .await
            .expect("hang: no packet came")
            .unwrap();
        let seen: Vec<_> = bytes
            .iter()
            .map(|&(address, _)| (address, packet[..size].get(9 + address).copied()))
            .collect();
        if seen
            .iter()
            .zip(bytes)
            .all(|(&(_, s), &(_, b))| s == Some(b))
        {
            return;
        }
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: seen {seen:?}, wanted {bytes:?}"
        );
    }
}

// proves: f-patch
#[tokio::test(flavor = "multi_thread")]
async fn a_dimmer_two_heads_name_is_the_fixtures_own_light_and_nothing_overlaps_it() {
    let address = serve().await;
    let (mut socket, _) = tokio_tungstenite::connect_async(format!("ws://{address}/api"))
        .await
        .unwrap();
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let set = json!({"SetOutput": {
        "output": 1, "kind": ddp, "universes": {"first": 1, "count": 1}, "rate": null,
    }});
    assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    let at = |model: &str, mode: &str, address: u16| {
        json!({"Patch": {
            "name": model, "maker": if model == "Shared" { "Test" } else { "Generic" },
            "model": model, "mode": mode, "at": {"universe": 1, "address": address},
        }})
    };
    assert_eq!(
        once_read(&mut socket, &at("Shared", "Shared", 37)).await,
        json!({"Patched": {"fixture": 1}})
    );
    assert_eq!(
        once_read(&mut socket, &at("Generic RGB", "RGB", 39)).await,
        json!({"Refused": {"reason": {"Overlaps": {"fixture": 1}}}})
    );

    let light = |light: u16| json!({"Light": {"light": light}});
    let full = |target: Value| json!({"SetIntensity": {"target": target, "intensity": 65535}});
    let red = json!({"SetColour": {"target": light(2), "red": 65535, "green": 0, "blue": 0}});
    for set in [full(light(1)), full(light(2)), red] {
        assert!(taken(&command(&mut socket, set).await));
    }
    until(&udp, &[(37, 255), (38, 255), (39, 0)]).await;
}

// proves: f-fixlib
#[tokio::test(flavor = "multi_thread")]
async fn a_master_dimmer_is_the_only_dimming_of_cells_without_one() {
    let address = serve().await;
    let (mut socket, _) = tokio_tungstenite::connect_async(format!("ws://{address}/api"))
        .await
        .unwrap();
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let set = json!({"SetOutput": {
        "output": 1, "kind": ddp, "universes": {"first": 1, "count": 1}, "rate": null,
    }});
    assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    let frost = json!({"Patch": {
        "name": "Frost", "maker": "Eurolite", "model": "LED IP PIX Strobe Frost",
        "mode": "19 Channel", "at": {"universe": 1, "address": 37},
    }});
    assert_eq!(
        once_read(&mut socket, &frost).await,
        json!({"Patched": {"fixture": 1}})
    );

    let fixture = json!({"Fixture": {"fixture": 1}});
    let half = json!({"SetIntensity": {"target": fixture, "intensity": 32768}});
    let red = json!({"SetColour": {"target": fixture, "red": 65535, "green": 0, "blue": 0}});
    for set in [half, red] {
        assert!(taken(&command(&mut socket, set).await));
    }
    until(&udp, &[(37, 128), (38, 255), (39, 0)]).await;
}

// proves: f-fixlib
#[tokio::test(flavor = "multi_thread")]
async fn a_master_dimmer_beside_head_dimmers_rests_open() {
    let address = serve().await;
    let (mut socket, _) = tokio_tungstenite::connect_async(format!("ws://{address}/api"))
        .await
        .unwrap();
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let set = json!({"SetOutput": {
        "output": 1, "kind": ddp, "universes": {"first": 1, "count": 1}, "rate": null,
    }});
    assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    let hydra = json!({"Patch": {
        "name": "Hydra", "maker": "Cameo", "model": "HydraBeam 4000",
        "mode": "19 Channel", "at": {"universe": 1, "address": 37},
    }});
    assert_eq!(
        once_read(&mut socket, &hydra).await,
        json!({"Patched": {"fixture": 1}})
    );

    let fixture = json!({"Fixture": {"fixture": 1}});
    let half = json!({"SetIntensity": {"target": fixture, "intensity": 32768}});
    let red = json!({"SetColour": {"target": fixture, "red": 65535, "green": 0, "blue": 0}});
    for set in [half, red] {
        assert!(taken(&command(&mut socket, set).await));
    }
    // master, red, Dimmer 1 to 4
    let heads = [(45, 128), (48, 128), (51, 128), (54, 128)];
    let with = |master: u8| [&[(37, master), (39, 255)][..], &heads[..]].concat();
    until(&udp, &with(255)).await;

    let blackout = |on| json!({"Blackout": {"on": on}});
    assert!(taken(&command(&mut socket, blackout(true)).await));
    until(&udp, &[(37, 0)]).await;
    assert!(taken(&command(&mut socket, blackout(false)).await));
    until(&udp, &with(255)).await;

    let hold = json!({"SetChannel": {"channel": {"universe": 1, "address": 37}, "value": 100}});
    assert!(taken(&command(&mut socket, hold).await));
    until(&udp, &with(100)).await;
}
