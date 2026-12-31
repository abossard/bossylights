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

/// Asks until each of `fixtures`, and no other one, has a channel that no output sends.
async fn until_no_output(socket: &mut Socket, fixtures: &Value) {
    loop {
        send(socket, &json!("Lights")).await;
        if answer(socket).await["Lights"]["no_output"] == *fixtures {
            return;
        }
    }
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
    let address = serve(3).await;
    let mut socket = connect(address).await;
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

    // (universes, bytes, the places of the 2 pixels in the stream, the fixtures with no output)
    for (universes, stream, places, no_output) in [
        (json!([1, 2, 3]), 1536, [Some(680), Some(1196)], json!([])),
        // Universe 2 does not go out, so universe 3 starts at byte 512.
        (json!([1, 3]), 1024, [None, Some(684)], json!([1])),
        (json!([2]), 512, [Some(168), None], json!([1])),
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
        // the next picture has the output that opened
        common::advance(address, common::FRAME_TIME).await;
        until_no_output(&mut socket, &no_output).await;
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
    // The cue has the intensity of the fixture, so each new pixel has it too, and is white with no colour.
    let mut expected = vec![0; 1023];
    expected[..200 * 3].fill(255);
    for (pixel, red) in [(0, 1), (1, 2), (2, 3), (20, 4), (21, 5), (22, 6)] {
        expected[pixel * 3..][..3].copy_from_slice(&[red, 0, 0]);
    }
    expected[160 * 3..][..3].copy_from_slice(&[0, 255, 0]);
    until_frame(&udp, &expected).await;
}

/// A panel of 80 x 4 RGBW pixels keeps its values, and nobody changes one: each frame at the DDP
/// device is whole and has the same bytes. The header tells the device how to read them, as the
/// DDP specification says: byte 0 is version 1 (`0x40`), with the push flag (`0x01`) on the last
/// packet only, and byte 2 is the data type, 8 bits RGB (`0x0B`) or RGBW (`0x1B`).
#[tokio::test(flavor = "multi_thread")]
async fn a_panel_with_values_that_nobody_changes_sends_the_same_whole_frame_each_time() {
    const PIXELS: usize = 320;
    // The packets have 1440 bytes at most. A panel in universe 1 is in 1 packet, and a panel in
    // universe 2 has a new packet at its pixel 233.
    for (first, universes) in [(1, json!([1, 2, 3])), (2, json!([1, 2, 3, 4]))] {
        let address = serve(4).await;
        let mut socket = connect(address).await;
        let panel = json!({"columns": 80, "rows": 4, "color": "Rgbw", "wiring":
            {"corner": "TopLeft", "wire": "Zigzag", "along": "Rows", "split": "Fill"}});
        let patch = json!({"PatchPanel": {"name": "Wall", "panel": panel,
            "at": {"universe": first, "address": 1}, "quantity": 1}});
        assert_eq!(
            command(&mut socket, patch).await,
            json!({"Patched": {"fixture": 1}})
        );
        let target = json!({"Fixture": {"fixture": 1}});
        // Red 62%, Green 78%, Blue 60%.
        light(&mut socket, &target, [40632, 51117, 39321]).await;
        // (the values by hand on the channels of each pixel, the bytes of each pixel)
        for (channels, pixel) in [
            // The white LED gives the 60% that red, green and blue share.
            (None, [5, 46, 0, 153]),
            (Some([158, 199, 153, 153]), [158, 199, 153, 153]),
            (Some([158, 199, 153, 0]), [158, 199, 153, 0]),
        ] {
            for (at, value) in channels.into_iter().flatten().enumerate() {
                let places: Vec<_> = (0..PIXELS).map(|n| n * 4 + at + 1).collect();
                // A command names 128 runs of channels at most.
                for places in places.chunks(128) {
                    let runs: Vec<_> = places.iter().map(|place| [place, place]).collect();
                    let set = json!({"SetChannels":
                        {"target": target, "channels": runs, "value": value}});
                    assert!(taken(&command(&mut socket, set).await));
                }
            }
            // An RGB output sends the same bytes of the panel, and calls them RGB.
            for (color, kind, size) in [("Rgbw", 0x1B, 4), ("Rgb", 0x0B, 3)] {
                let case = format!("panel in universe {first}, {pixel:?}, {color} output");
                let stream = universes.as_array().unwrap().len() * 512 / size * size;
                let mut expected = vec![0; stream];
                let start = (first - 1) * 512;
                expected[start..start + PIXELS * 4].copy_from_slice(&pixel.repeat(PIXELS));
                let (udp, ddp) = receiver(color).await;
                let udp = udp.into_std().unwrap();
                let set = json!({"SetOutput":
                    {"output": 1, "kind": ddp, "universes": universes, "rate": null}});
                assert_eq!(command(&mut socket, set).await, json!("Accepted"));
                let (mut frames, mut next) = (0, 0);
                while frames < 300 {
                    // The frames of 1 second fit in the buffer of the socket.
                    common::advance(address, 1000).await;
                    for packet in common::arrived(&udp) {
                        let (header, data) = packet.split_at(10);
                        let last = next + data.len() == stream;
                        let offset = u32::try_from(next).unwrap().to_be_bytes();
                        let length = u16::try_from(data.len()).unwrap().to_be_bytes();
                        let case = format!("{case}, frame {frames}, byte {next}");
                        assert_eq!(header[0], 0x40 | u8::from(last), "flags: {case}");
                        assert!((1..=15).contains(&header[1]), "sequence: {case}");
                        assert_eq!(header[2], kind, "data type: {case}");
                        assert_eq!(header[3], 1, "the default output device: {case}");
                        assert_eq!(header[4..8], offset, "offset: {case}");
                        assert_eq!(header[8..], length, "length: {case}");
                        assert_eq!(data.len() % size, 0, "whole pixels: {case}");
                        let wrong = (data.iter().zip(&expected[next..])).position(|(a, b)| a != b);
                        if let Some(at) = wrong {
                            let end = data.len().min(at + 8);
                            assert_eq!(
                                data[at..end],
                                expected[next + at..next + end],
                                "{case} + {at}"
                            );
                        }
                        (frames, next) = if last {
                            (frames + 1, 0)
                        } else {
                            (frames, next + data.len())
                        };
                    }
                }
                assert_eq!(next, 0, "the last frame is whole: {case}");
            }
        }
    }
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
