//! The original Varytec Hero has a Spot and a Wash with no QXF heads. All addresses
//! below are one-based, with the fixture patched at 1:1. The marker at 1:100 is
//! unpatched: every assertion reads a new, complete universe sent after the command.

use super::common::{Socket, command, connect, serve, taken};
use super::{patch_once_read, until_picture};
use engine::{Engine, Universes};
use serde_json::{Value, json};
use std::path::Path;
use std::time::Duration;
use tokio::net::UdpSocket;

const MODEL: &str = "Hero Spot Wash 140 2in1 RGBW+W";
const MARKER: usize = 100;

async fn take(socket: &mut Socket, request: Value) {
    let reply = command(socket, request.clone()).await;
    assert!(taken(&reply), "{request}: {reply}");
}

fn target(light: u16) -> Value {
    json!({"Light": {"light": light}})
}

fn intensity(light: u16, byte: u8) -> Value {
    json!({"SetIntensity": {"target": target(light), "intensity": u16::from(byte) * 257}})
}

fn colour(target: Value, rgb: [u8; 3]) -> Value {
    let [red, green, blue] = rgb.map(|byte| u16::from(byte) * 257);
    json!({"SetColour": {"target": target, "red": red, "green": green, "blue": blue}})
}

fn raw(address: usize, value: u8) -> Value {
    json!({"SetChannel": {"channel": {"universe": 1, "address": address}, "value": value}})
}

/// One universe is a single RGBW DDP packet at offset zero. The marker is sent after
/// the command is answered so a previous matching frame can never satisfy the assertion.
async fn frame(socket: &mut Socket, udp: &UdpSocket, marker: u8) -> [u8; 512] {
    take(socket, raw(MARKER, marker)).await;
    tokio::time::timeout(Duration::from_secs(10), async {
        let mut packet = [0; 1500];
        loop {
            let size = udp.recv(&mut packet).await.unwrap();
            assert_eq!(size, 522);
            assert_eq!(packet[0], 0x41);
            assert_eq!(packet[2..10], [0x1b, 1, 0, 0, 0, 0, 2, 0]);
            if packet[10 + MARKER - 1] == marker {
                return packet[10..size].try_into().unwrap();
            }
        }
    })
    .await
    .expect("no DDP universe with the new marker")
}

/// The controller holds every byte outside the named changes and the marker.
async fn expect(socket: &mut Socket, udp: &UdpSocket, expected: &mut [u8; 512]) {
    expected[MARKER - 1] += 1;
    let actual = frame(socket, udp, expected[MARKER - 1]).await;
    for (index, (byte, wanted)) in actual.iter().zip(expected.iter()).enumerate() {
        assert_eq!(
            byte,
            wanted,
            "DMX {} at marker {}",
            index + 1,
            expected[MARKER - 1]
        );
    }
}

struct Addresses {
    spot: usize,
    wash: usize,
    cto: Option<usize>,
    wheel_and_rgbw: Option<(usize, usize)>,
}

async fn check_mode(channels: usize, at: Addresses) {
    let mode = format!("{channels} Channel");
    let (engine, sender) = Engine::start(Universes::ONE).unwrap();
    let folder =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../research/rig-viz/fixtures/Varytec");
    let mut socket = connect(serve(engine, sender, Some(folder)).await).await;
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgbw"}});
    let output = json!({"SetOutput": {
        "output": 1, "kind": ddp, "universes": {"first": 1, "count": 1}, "rate": null
    }});
    take(&mut socket, output).await;
    let patch = json!({"Patch": {
        "name": "Hero", "maker": "Varytec", "model": MODEL, "mode": mode,
        "at": {"universe": 1, "address": 1}
    }});
    assert_eq!(
        patch_once_read(&mut socket, &patch).await,
        json!({"Patched": {"fixture": 1}})
    );

    // Shutters open at 0. Gobo, prism, sequences and reset rest at 0. The Wash macro in
    // 23 Channel bypasses the RGBW at the lower midpoint of "No function" (0..10).
    let mut expected = [0; 512];
    if channels == 23 {
        expected[20] = 5;
    }
    expect(&mut socket, &udp, &mut expected).await;

    // Shared is light 1, Spot is 2, Wash is 3. CTO is group-only Intensity and
    // must stay at zero while each typed dimmer changes, before any raw hold masks it.
    for (light, address, byte) in [(2, at.spot, 203), (3, at.wash, 57), (2, at.spot, 0)] {
        take(&mut socket, intensity(light, byte)).await;
        expected[address - 1] = byte;
        expect(&mut socket, &udp, &mut expected).await;
    }
    if let Some(cto) = at.cto {
        // Even the shared motion target's intensity must leave this channel alone.
        take(&mut socket, intensity(1, 149)).await;
        expect(&mut socket, &udp, &mut expected).await;
        take(&mut socket, raw(cto, 137)).await;
        expected[cto - 1] = 137;
        expect(&mut socket, &udp, &mut expected).await;
        take(
            &mut socket,
            json!({"ReleaseChannel": {"channel": {"universe": 1, "address": cto}}}),
        )
        .await;
        expected[cto - 1] = 0;
        expect(&mut socket, &udp, &mut expected).await;
    }
    if let Some((wheel, rgbw)) = at.wheel_and_rgbw {
        take(&mut socket, intensity(2, 203)).await;
        expected[at.spot - 1] = 203;
        // Red 14..22 -> 18; Blue 68..76 -> 72. Selecting White (0..4) gives 2.
        // Releasing the wheel returns to its unheld default, 0 in that same white band.
        // Each colour change leaves the other beam's bytes alone in that same frame.
        let release_spot = json!({"ReleaseColour": {"target": target(2)}});
        for (request, spot_byte, wash_bytes) in [
            (colour(target(2), [255, 0, 0]), 18, [0, 0, 0, 0]),
            (colour(target(3), [93, 17, 61]), 18, [76, 0, 44, 17]),
            (colour(target(2), [0, 0, 255]), 72, [76, 0, 44, 17]),
            (colour(target(3), [11, 53, 89]), 72, [0, 42, 78, 11]),
            (colour(target(2), [255, 255, 255]), 2, [0, 42, 78, 11]),
            (release_spot, 0, [0, 42, 78, 11]),
        ] {
            take(&mut socket, request).await;
            expected[wheel - 1] = spot_byte;
            expected[rgbw - 1..rgbw + 3].copy_from_slice(&wash_bytes);
            expect(&mut socket, &udp, &mut expected).await;
        }

        // Wash can mix this colour. Spot cannot show it, so the whole fixture refuses
        // it and the Wash keeps its previous mix.
        let fixture = json!({"Fixture": {"fixture": 1}});
        assert_eq!(
            command(&mut socket, colour(fixture, [93, 17, 61])).await,
            json!({"Refused": {"reason": {"Unsupported": {"light": 2, "property": "Colour"}}}})
        );
        expect(&mut socket, &udp, &mut expected).await;
    } else {
        // In 12 Channel the Wash selects its own macro at channel 9. Red spans
        // 11..20, whose lower midpoint is 15. Releasing returns to "No function".
        let release_wash = json!({"ReleaseColour": {"target": target(3)}});
        for (request, byte) in [(colour(target(3), [255, 0, 0]), 15), (release_wash, 0)] {
            take(&mut socket, request).await;
            expected[8] = byte;
            expect(&mut socket, &udp, &mut expected).await;
        }
    }
    until_picture(
        &mut socket,
        "patch",
        &json!([{
            "fixture": 1, "name": "Hero", "maker": "Varytec", "model": MODEL, "mode": mode,
            "universe": 1, "address": 1, "channels": channels, "first": 1, "lights": 3, "layout": null
        }]),
    )
    .await;
}

#[tokio::test]
async fn hero_12_has_independent_dimmers_and_colour_temperature() {
    check_mode(
        12,
        Addresses {
            spot: 3,
            wash: 6,
            cto: Some(8),
            wheel_and_rgbw: None,
        },
    )
    .await;
}

#[tokio::test]
async fn hero_16_has_independent_dimmers_and_wheel_beside_rgbw() {
    check_mode(
        16,
        Addresses {
            spot: 3,
            wash: 11,
            cto: None,
            wheel_and_rgbw: Some((5, 13)),
        },
    )
    .await;
}

#[tokio::test]
async fn hero_23_has_independent_dimmers_wheel_rgbw_and_colour_temperature() {
    check_mode(
        23,
        Addresses {
            spot: 6,
            wash: 14,
            cto: Some(20),
            wheel_and_rgbw: Some((8, 16)),
        },
    )
    .await;
}
