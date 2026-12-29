//! End to end over the API: strips and panels of pixels, from the patch to the bytes of a DDP
//! device. A fixture needs no output, and an output can go while fixtures use it.

use crate::test_text::OPTIONS_KEYS;
use crate::wire_common as common;

use common::{holds, taken};
use engine_core::Universes;
use engine_server::Virtual;
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::net::SocketAddr;
use tokio::net::{TcpStream, UdpSocket};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

async fn send(socket: &mut Socket, request: &Value) {
    socket
        .send(Message::text(request.to_string()))
        .await
        .unwrap();
}

/// The next message that is not a `Changed`.
async fn answer(socket: &mut Socket) -> Value {
    loop {
        let message = socket.next().await.unwrap().unwrap();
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

/// A served engine in virtual time, its outputs opened as the engine opens them.
async fn serve(universes: u16) -> SocketAddr {
    let (engine, sender, clock) = Virtual::start(Universes::new(universes).unwrap()).unwrap();
    common::serve_virtual(engine, sender, clock, None).await
}

async fn connect(address: SocketAddr) -> Socket {
    let (socket, _) = tokio_tungstenite::connect_async(format!("ws://{address}/api"))
        .await
        .unwrap();
    socket
}

/// A DDP device with no packet yet, and the kind of an output that sends to it.
async fn receiver(color: &str) -> (UdpSocket, Value) {
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let address = udp.local_addr().unwrap().to_string();
    (udp, json!({"Ddp": {"address": address, "color": color}}))
}

/// Puts `target` at full in this colour.
async fn light(socket: &mut Socket, target: &Value, [red, green, blue]: [u32; 3]) {
    let full = json!({"SetIntensity": {"target": target, "intensity": 65535}});
    let colour = json!({"SetColour": {"target": target, "red": red, "green": green, "blue": blue}});
    assert!(taken(&command(socket, full).await));
    assert!(taken(&command(socket, colour).await));
}

/// The bytes of one whole frame of `stream` bytes on the DDP socket: its packets put together by
/// their offsets, the frame ending at the packet with the push flag.
async fn frame(udp: &UdpSocket, stream: usize) -> Vec<u8> {
    let mut whole = vec![None; stream];
    let mut packet = vec![0; 1500];
    loop {
        let size = udp.recv(&mut packet).await.unwrap();
        let offset = u32::from_be_bytes(packet[4..8].try_into().unwrap()) as usize;
        let length = usize::from(u16::from_be_bytes(packet[8..10].try_into().unwrap()));
        assert_eq!(size, 10 + length);
        assert!(offset + length <= stream, "{} bytes sent", offset + length);
        for (i, byte) in packet[10..size].iter().enumerate() {
            whole[offset + i] = Some(*byte);
        }
        if packet[0] & 0x01 == 0x01 {
            if let Some(bytes) = whole.iter().copied().collect::<Option<Vec<u8>>>() {
                return bytes;
            }
            whole = vec![None; stream];
        }
    }
}

/// Waits until a whole frame on the DDP socket is `expected`. Frames computed while a
/// command travelled may still lack it.
async fn until_frame(udp: &UdpSocket, expected: &[u8]) {
    while frame(udp, expected.len()).await != expected {}
}

/// Asks until the picture shows `patch`. The picture can have more fields than `patch` names.
async fn until_patch(socket: &mut Socket, patch: &Value) {
    loop {
        send(socket, &json!("Query")).await;
        let seen = answer(socket).await["Picture"]["patch"].clone();
        if holds(&seen, patch) {
            return;
        }
    }
}

// proves: f-ddp
#[tokio::test(flavor = "multi_thread")]
async fn a_strip_on_3_universes_has_its_light_at_each_output_that_comes_and_goes() {
    let mut socket = connect(serve(3).await).await;
    let strip = |pixels: u16| {
        json!({"PatchStrip": {
            "name": "Strip", "pixels": pixels, "color": "Rgbw",
            "at": {"universe": 1, "address": 1},
        }})
    };
    assert_eq!(
        command(&mut socket, strip(0)).await,
        json!({"Refused": {"reason": "NotACommand"}})
    );
    // No output is there.
    assert_eq!(
        command(&mut socket, strip(300)).await,
        json!({"Patched": {"fixture": 1}})
    );
    until_patch(
        &mut socket,
        &json!([{
            "fixture": 1, "name": "Strip", "maker": "Generic", "model": "RGBW strip",
            "mode": "300 pixels", "universe": 1, "address": 1, "channels": 1200, "first": 1,
            "runs": [{"start": 0, "count": 1200}],
            "lights": 300, "layout": {"width": 300, "height": 1},
        }]),
    )
    .await;
    // Pixel 171 has the channels 680 to 683 from 0, and pixel 300 the channels 1196 to 1199.
    let (pixel, last) = (
        json!({"Light": {"light": 171}}),
        json!({"Light": {"light": 300}}),
    );
    light(&mut socket, &pixel, [0, 65535, 0]).await;
    light(&mut socket, &last, [0, 0, 65535]).await;

    // (universes, bytes, the places of the 2 pixels in the stream)
    for (universes, stream, places) in [
        (json!([1, 2, 3]), 1536, [Some(680), Some(1196)]),
        // Universe 2 does not go out, so universe 3 starts at byte 512.
        (json!([1, 3]), 1024, [None, Some(684)]),
        (json!([2]), 512, [Some(168), None]),
    ] {
        let (udp, ddp) = receiver("Rgbw").await;
        let set =
            json!({"SetOutput": {"output": 1, "kind": ddp, "universes": universes, "rate": null}});
        assert_eq!(command(&mut socket, set).await, json!("Accepted"));
        let mut expected = vec![0; stream];
        for (place, bytes) in places.into_iter().zip([[0, 255, 0, 0], [0, 0, 255, 0]]) {
            if let Some(at) = place {
                expected[at..at + 4].copy_from_slice(&bytes);
            }
        }
        until_frame(&udp, &expected).await;
        // The output goes while the strip uses it, and comes back with Undo.
        let remove = json!({"RemoveOutput": {"output": 1}});
        assert_eq!(command(&mut socket, remove).await, json!("Accepted"));
        assert!(taken(&command(&mut socket, json!("Undo")).await));
        until_frame(&udp, &expected).await;
    }

    // White is the part that red, green and blue share.
    light(&mut socket, &pixel, [65535; 3]).await;
    let (udp, ddp) = receiver("Rgbw").await;
    let set = json!({"SetOutput": {"output": 1, "kind": ddp, "universes": [1, 2], "rate": null}});
    assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    let mut expected = vec![0; 1024];
    expected[683] = 255;
    until_frame(&udp, &expected).await;
}

/// An RGB output sends whole pixels: 1023 of the 1024 channels of 2 universes. A strip that has
/// channel 2:512 is patched, and that channel does not go out.
#[tokio::test(flavor = "multi_thread")]
async fn a_strip_goes_past_the_last_whole_pixel_of_its_output_and_only_that_channel_stays_dark() {
    let mut socket = connect(serve(2).await).await;
    let strip = |pixels: u16, address: u16| {
        json!({"PatchStrip": {
            "name": "Strip", "pixels": pixels, "color": "Rgb",
            "at": {"universe": 1, "address": address},
        }})
    };
    let set = |output: u8, ddp: &Value, universes: Value| json!({"SetOutput": {"output": output, "kind": ddp, "universes": universes, "rate": null}});
    let (both, ddp) = receiver("Rgb").await;
    let accepted = json!("Accepted");
    assert_eq!(
        command(&mut socket, set(1, &ddp, json!([1, 2]))).await,
        accepted
    );
    // (pixels, address, the last pixel in white at the end of the 1023 bytes)
    for (pixels, address, last) in [(171, 512, [0, 255, 255]), (341, 1, [255; 3])] {
        assert_eq!(
            command(&mut socket, strip(pixels, address)).await,
            json!({"Patched": {"fixture": 1}})
        );
        let pixel = json!({"Light": {"light": pixels}});
        light(&mut socket, &pixel, [65535; 3]).await;
        let mut expected = vec![0; 1023];
        expected[1020..].copy_from_slice(&last);
        until_frame(&both, &expected).await;
        // A second output with universe 2 alone sends 510 of its channels: no blue again.
        let (second, ddp) = receiver("Rgb").await;
        assert_eq!(
            command(&mut socket, set(2, &ddp, json!([2]))).await,
            accepted
        );
        let mut expected = vec![0; 510];
        expected[508..].copy_from_slice(&last[..2]);
        until_frame(&second, &expected).await;
        for gone in [
            json!({"RemoveOutput": {"output": 2}}),
            json!({"Unpatch": {"fixtures": [1]}}),
        ] {
            assert!(taken(&command(&mut socket, gone).await));
        }
    }
}

/// The light of a cue goes to the place that the wiring gives. It stays at its pixel when
/// the wiring, the order of the colours or the size changes.
#[tokio::test(flavor = "multi_thread")]
async fn a_panel_sends_each_pixel_at_its_place_on_the_wire() {
    let mut socket = connect(serve(2).await).await;
    let panel = |columns: u16, rows: u16, color: &str, [corner, wire, along, split]: [&str; 4]| {
        json!({"columns": columns, "rows": rows, "color": color,
            "wiring": {"corner": corner, "wire": wire, "along": along, "split": split}})
    };
    let first = panel(3, 2, "Rgb", ["TopLeft", "Zigzag", "Rows", "Fill"]);
    assert_eq!(
        command(
            &mut socket,
            json!({"PatchPanel": {"name": "Wall", "panel": first,
                "at": {"universe": 1, "address": 1}, "quantity": 1}})
        )
        .await,
        json!({"Patched": {"fixture": 1}})
    );
    // Pixel n, row by row from the top left, has red n.
    for pixel in 1..=6 {
        let target = json!({"Light": {"light": pixel}});
        light(&mut socket, &target, [257 * pixel, 0, 0]).await;
    }
    // A cue keeps the light: the programmer lets go of the lights of a fixture that changes.
    let recorded = command(&mut socket, json!("Record")).await;
    assert!(holds(&recorded, &json!({"Started": {}})), "{recorded}");
    // (wiring, colour, the pixels in the order of the wire, the place of red in a pixel)
    let cases = [
        (["TopLeft", "Zigzag", "Rows"], "Rgb", [1, 2, 3, 4, 5, 6], 0),
        (["TopLeft", "Snake", "Rows"], "Grb", [1, 2, 3, 6, 5, 4], 1),
        (["TopRight", "Snake", "Rows"], "Bgr", [3, 2, 1, 4, 5, 6], 2),
        (
            ["BottomLeft", "Zigzag", "Rows"],
            "Rgb",
            [4, 5, 6, 1, 2, 3],
            0,
        ),
        (
            ["BottomRight", "Snake", "Rows"],
            "Rgb",
            [6, 5, 4, 1, 2, 3],
            0,
        ),
        (
            ["TopLeft", "Snake", "Columns"],
            "Rgbw",
            [1, 4, 5, 2, 3, 6],
            0,
        ),
        (
            ["TopRight", "Zigzag", "Columns"],
            "Grbw",
            [3, 6, 2, 5, 1, 4],
            1,
        ),
    ];
    let change = |panel: Value| json!({"ChangePanel": {"fixtures": [1], "panel": panel}});
    for ([corner, wire, along], color, order, red) in cases {
        let changed = panel(3, 2, color, [corner, wire, along, "Fill"]);
        assert!(
            taken(&command(&mut socket, change(changed)).await),
            "{color}"
        );
        // An output of 4 channels a pixel sends each channel.
        let (udp, ddp) = receiver("Rgbw").await;
        let set = json!({"SetOutput": {"output": 1, "kind": ddp, "universes": [1], "rate": null}});
        assert_eq!(command(&mut socket, set).await, json!("Accepted"));
        let mut expected = vec![0; 512];
        for (place, pixel) in order.into_iter().enumerate() {
            expected[place * color.len() + red] = pixel;
        }
        until_frame(&udp, &expected).await;
    }
    // A larger panel: pixel 5 was in row 2 and column 2, and it is there again. 8 rows of 60
    // channels are in universe 1, and row 9 starts universe 2 with no gap in the stream.
    let large = panel(20, 10, "Rgb", ["TopLeft", "Zigzag", "Rows", "FullRows"]);
    assert!(taken(&command(&mut socket, change(large)).await));
    let row_9 = json!({"Light": {"light": 161}});
    light(&mut socket, &row_9, [0, 65535, 0]).await;
    let (udp, ddp) = receiver("Rgb").await;
    let set = json!({"SetOutput": {"output": 1, "kind": ddp, "universes": [1, 2], "rate": null}});
    assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    let mut expected = vec![0; 1023];
    for (pixel, red) in [(0, 1), (1, 2), (2, 3), (20, 4), (21, 5), (22, 6)] {
        expected[pixel * 3] = red;
    }
    expected[160 * 3 + 1] = 255;
    until_frame(&udp, &expected).await;
}

/// A patch test checks the row that the patch adds. It compares no key of the options of
/// the fixture, because a patch changes no option.
#[test]
fn the_pixel_test_checks_the_row_that_the_patch_adds_and_no_option_of_the_fixture() {
    let source = include_str!("pixels.rs");
    assert!(!source.is_empty(), "scenarios/wire/pixels.rs has text");
    assert_eq!(
        OPTIONS_KEYS.iter().find(|key| source.contains(**key)),
        None,
        "scenarios/wire/pixels.rs compares the options of a fixture, and a patch changes no option"
    );
}
