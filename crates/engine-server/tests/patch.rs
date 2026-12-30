//! End to end over the API: patch the Generic RGB PAR at universe 1, address 37, make it
//! red: 255 0 0 arrive at 37 to 39 on the DDP socket and on a fake DMX USB Pro (a pseudo
//! terminal). Unpatch it: 0 0 0. A group of three PARs made red: nine bytes.

#[path = "patch/channel_ranges.rs"]
mod channel_ranges;
mod common;
#[path = "patch/controls.rs"]
mod controls;
#[path = "patch/ddp.rs"]
mod ddp;
#[path = "patch/hero_beams.rs"]
mod hero_beams;
mod test_text;
mod test_waits;

use common::{Heard, Socket, advance, answer, command, connect, holds, open_virtual, send, taken};
use engine::Open;
use engine_core::Universes;
use engine_server::Virtual;
use futures_util::StreamExt;
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::path::Path;
use std::sync::{Arc, Mutex};
use test_text::OPTIONS_KEYS;
use tokio::net::UdpSocket;

/// The number of frames that output `output` sent since the last reply of an advance.
fn sent_by(reply: &Value, output: u64) -> usize {
    reply["outputs"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|sent| sent["output"] == output)
        .map(|sent| sent["times"].as_array().unwrap().len())
        .sum()
}

/// Runs engine frames until the channels of universe 1 from 37 on are `bytes` on the DDP
/// socket (output 1) and in the last message of the fake adapter. The frame of a command
/// may reach only one of the two outputs. With `before`, every DDP frame on the way is
/// either `before` or `bytes`: a command is never half in a frame.
async fn until_both<const N: usize>(
    address: SocketAddr,
    udp: &UdpSocket,
    heard: &Heard,
    before: Option<[u8; N]>,
    bytes: [u8; N],
) {
    let mut packet = vec![0; 1500];
    let mut ddp = None;
    loop {
        for _ in 0..sent_by(&advance(address, 1).await, 1) {
            let size = udp.recv(&mut packet).await.unwrap();
            ddp = (size >= 10 + 36 + N).then_some(packet[10 + 36..10 + 36 + N].to_vec());
            if let (Some(before), Some(seen)) = (before, &ddp) {
                assert!(
                    seen == &before || seen == &bytes,
                    "a partial frame: {seen:?} is neither {before:?} nor {bytes:?}"
                );
            }
        }
        let dmx = heard.lock().unwrap().last().map(|c| c[36..36 + N].to_vec());
        if ddp.as_deref() == Some(&bytes[..]) && dmx.as_deref() == Some(&bytes[..]) {
            return;
        }
    }
}

/// A served engine in virtual time with the test definitions, its devices opened by `open`.
async fn serve(open: Open) -> SocketAddr {
    let (engine, sender, clock) = Virtual::start_with(Universes::new(2).unwrap(), open).unwrap();
    let definitions =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixture-library/tests/definitions");
    common::serve_virtual(engine, sender, clock, Some(definitions)).await
}

fn par(name: &str, address: u16) -> Value {
    json!({"Patch": {
        "name": name, "maker": "Generic", "model": "Generic RGB", "mode": "RGB",
        "at": {"universe": 1, "address": address},
    }})
}

/// Patches `par`, again until the library is read. The reply.
async fn patch_once_read(socket: &mut Socket, par: &Value) -> Value {
    loop {
        let reply = command(socket, par.clone()).await;
        if reply != json!({"Refused": {"reason": "NoSuchFixture"}}) {
            return reply;
        }
        tokio::task::yield_now().await;
    }
}

/// Asks until the picture shows `wanted` under `key` (`patch`, `groups`): a picture is of
/// a frame, and the frame after a command may not be taken yet. The picture can have more
/// fields than `wanted` names.
async fn until_picture(socket: &mut Socket, key: &str, wanted: &Value) {
    loop {
        send(socket, &json!("Query")).await;
        let seen = answer(socket).await["Picture"][key].clone();
        if holds(&seen, wanted) {
            return;
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_patched_par_made_red_sends_255_0_0_at_37_on_ddp_and_dmx_and_unpatched_0_0_0() {
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let address = serve(open_virtual(Some(Arc::clone(&heard)))).await;
    let mut socket = connect(address).await;
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let dmx = json!({"DmxUsbPro": {"adapter": 1}});
    for (output, kind) in [(1, ddp), (2, dmx)] {
        let set = json!({"SetOutput": {
            "output": output, "kind": kind, "universes": [1], "rate": null,
        }});
        assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    }

    // the library is read on a thread of its own: patch once it is there
    assert_eq!(
        patch_once_read(&mut socket, &par("PAR 3", 37)).await,
        json!({"Patched": {"fixture": 1}})
    );
    let fixture = json!({"Fixture": {"fixture": 1}});
    let full = json!({"SetIntensity": {"target": fixture, "intensity": 65535}});
    let red = json!({"SetColour": {"target": fixture, "red": 65535, "green": 0, "blue": 0}});
    assert!(taken(&command(&mut socket, full).await));
    assert!(taken(&command(&mut socket, red).await));
    until_both(address, &udp, &heard, None, [255, 0, 0]).await;

    until_picture(
        &mut socket,
        "patch",
        &json!([{
            "fixture": 1, "name": "PAR 3", "maker": "Generic", "model": "Generic RGB",
            "mode": "RGB", "universe": 1, "address": 37, "channels": 3, "first": 1,
            "lights": 1, "layout": null,
        }]),
    )
    .await;

    let unpatch = json!({"Unpatch": {"fixtures": [1]}});
    assert_eq!(command(&mut socket, unpatch).await, json!("Accepted"));
    until_both(address, &udp, &heard, None, [0, 0, 0]).await;
    until_picture(&mut socket, "patch", &json!([])).await;
}

/// Who wins, end to end: a raw channel held wins over the light that writes it until
/// released, a blackout wins over everything, a released colour goes back to black.
#[tokio::test(flavor = "multi_thread")]
async fn a_red_par_under_raw_38_at_9_sends_255_9_0_released_255_0_0_blackout_0_0_0() {
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let address = serve(open_virtual(Some(Arc::clone(&heard)))).await;
    let mut socket = connect(address).await;
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let dmx = json!({"DmxUsbPro": {"adapter": 1}});
    for (output, kind) in [(1, ddp), (2, dmx)] {
        let set = json!({"SetOutput": {
            "output": output, "kind": kind, "universes": [1], "rate": null,
        }});
        assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    }
    assert_eq!(
        patch_once_read(&mut socket, &par("PAR 1", 37)).await,
        json!({"Patched": {"fixture": 1}})
    );
    let fixture = json!({"Fixture": {"fixture": 1}});
    let channel_38 = json!({"universe": 1, "address": 38});
    // (command, bytes at 37 38 39 after it)
    let steps = [
        (
            json!({"SetIntensity": {"target": fixture, "intensity": 65535}}),
            [0, 0, 0],
        ),
        (
            json!({"SetColour": {"target": fixture, "red": 65535, "green": 0, "blue": 0}}),
            [255, 0, 0],
        ),
        (
            json!({"SetChannel": {"channel": channel_38, "value": 9}}),
            [255, 9, 0],
        ),
        (
            json!({"ReleaseChannel": {"channel": channel_38}}),
            [255, 0, 0],
        ),
        (json!({"Blackout": {"on": true}}), [0, 0, 0]),
        (json!({"Blackout": {"on": false}}), [255, 0, 0]),
        (
            json!({"SetColour": {"target": fixture, "red": 65535, "green": 65535, "blue": 0}}),
            [255, 255, 0],
        ),
        (
            json!({"SetChannel": {"channel": channel_38, "value": 0}}),
            [255, 0, 0],
        ),
        (
            json!({"ReleaseChannel": {"channel": channel_38}}),
            [255, 255, 0],
        ),
        (json!({"ReleaseColour": {"target": fixture}}), [0, 0, 0]),
        (json!({"ReleaseColour": {"target": fixture}}), [0, 0, 0]),
        (
            json!({"SetColour": {"target": fixture, "red": 65535, "green": 0, "blue": 0}}),
            [255, 0, 0],
        ),
        // A colour alone shows as it is: the PAR has no dimmer to take a brightness.
        (
            json!({"ReleaseIntensity": {"target": fixture}}),
            [255, 0, 0],
        ),
    ];
    for (step, bytes) in steps {
        assert!(taken(&command(&mut socket, step.clone()).await), "{step}");
        until_both(address, &udp, &heard, None, bytes).await;
    }
    let none = json!({"ReleaseColour": {"target": {"Fixture": {"fixture": 2}}}});
    assert_eq!(
        command(&mut socket, none).await,
        json!({"Refused": {"reason": "NotPatched"}})
    );
}

/// A group of three PARs set red: nine bytes. Its order is in the picture and survives a
/// move; an unpatched PAR leaves it, and the group then sets only the two left.
#[tokio::test(flavor = "multi_thread")]
async fn a_group_of_three_pars_made_red_sends_nine_bytes_on_ddp_and_dmx() {
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let address = serve(open_virtual(Some(Arc::clone(&heard)))).await;
    let mut socket = connect(address).await;
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let dmx = json!({"DmxUsbPro": {"adapter": 1}});
    for (output, kind) in [(1, ddp), (2, dmx)] {
        let set = json!({"SetOutput": {
            "output": output, "kind": kind, "universes": [1], "rate": null,
        }});
        assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    }
    assert_eq!(
        patch_once_read(&mut socket, &par("PAR 1", 37)).await,
        json!({"Patched": {"fixture": 1}})
    );
    for (n, at) in [(2, 40), (3, 43)] {
        assert_eq!(
            command(&mut socket, par(&format!("PAR {n}"), at)).await,
            json!({"Patched": {"fixture": n}})
        );
    }
    let f = |fixture: u16| json!({"Fixture": {"fixture": fixture}});
    let unpatched = json!({"SetGroup": {"name": "front", "members": [f(1), f(4)]}});
    assert_eq!(
        command(&mut socket, unpatched).await,
        json!({"Refused": {"reason": "NotPatched"}})
    );
    let mut subscriber = connect(address).await;
    send(&mut subscriber, &json!("Subscribe")).await;
    let front = json!({"SetGroup": {"name": "front", "members": [f(3), f(1), f(2)]}});
    assert_eq!(command(&mut socket, front).await, json!("Accepted"));
    // a subscriber gets the groups with the patch that has them, in their order
    let cell = |column: u16| json!([column, 1]);
    let made = json!([{"name": "front", "members": [f(3), f(1), f(2)],
        "grid": {"columns": 3, "rows": 1, "cells": [cell(1), cell(2), cell(3)]}}]);
    loop {
        let message = subscriber.next().await.unwrap().unwrap();
        let reply: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
        if reply["Changed"]["groups"] == made {
            break;
        }
    }
    until_picture(&mut socket, "groups", &made).await;
    let group = json!({"Group": {"group": "front"}});
    // (command, bytes at 37 to 45 after it)
    let steps = [
        (
            json!({"SetIntensity": {"target": group, "intensity": 65535}}),
            [0, 0, 0, 0, 0, 0, 0, 0, 0],
        ),
        (
            json!({"SetColour": {"target": group, "red": 65535, "green": 0, "blue": 0}}),
            [255, 0, 0, 255, 0, 0, 255, 0, 0],
        ),
        (
            json!({"Move": {"fixtures": [1], "at": {"universe": 1, "address": 100}}}),
            [0, 0, 0, 255, 0, 0, 255, 0, 0],
        ),
        (
            json!({"Unpatch": {"fixtures": [2]}}),
            [0, 0, 0, 0, 0, 0, 255, 0, 0],
        ),
        (
            json!({"Move": {"fixtures": [1], "at": {"universe": 1, "address": 37}}}),
            [255, 0, 0, 0, 0, 0, 255, 0, 0],
        ),
        (
            json!({"SetColour": {"target": group, "red": 0, "green": 65535, "blue": 0}}),
            [0, 255, 0, 0, 0, 0, 0, 255, 0],
        ),
    ];
    let mut before = [0; 9];
    for (step, bytes) in steps {
        assert!(taken(&command(&mut socket, step.clone()).await), "{step}");
        until_both(address, &udp, &heard, Some(before), bytes).await;
        before = bytes;
    }
    let left = json!([{"name": "front", "members": [f(3), f(1)],
        "grid": {"columns": 3, "rows": 1, "cells": [cell(1), cell(2)]}}]);
    until_picture(&mut socket, "groups", &left).await;
    assert_eq!(
        command(&mut socket, json!({"RemoveGroup": {"name": "front"}})).await,
        json!("Accepted")
    );
    until_picture(&mut socket, "groups", &json!([])).await;
    let gone = json!({"SetColour": {"target": group, "red": 0, "green": 0, "blue": 0}});
    assert_eq!(
        command(&mut socket, gone).await,
        json!({"Refused": {"reason": "NoSuchGroup"}})
    );
}

/// `NextPlace` with the quantity 0 gives the first free place from the given place on, and with a
/// quantity the first one after so many fixtures. The strips have 30 channels from 1:1, 30 from 1:41
/// and 411 from 2:101.
#[tokio::test(flavor = "multi_thread")]
async fn the_next_place_is_the_first_free_one_from_the_given_place_on() {
    let address = serve(open_virtual(None)).await;
    let mut socket = connect(address).await;
    let at = |(universe, address): (u16, u16)| json!({"universe": universe, "address": address});
    let strips = [(1, 10, (1, 1)), (2, 10, (1, 41)), (3, 137, (2, 101))];
    for (fixture, pixels, place) in strips {
        let strip = json!({"PatchStrip": {
            "name": format!("Strip {fixture}"), "pixels": pixels, "color": "Rgb", "at": at(place),
        }});
        assert_eq!(
            command(&mut socket, strip).await,
            json!({"Patched": {"fixture": fixture}})
        );
    }
    let patched = strips.map(|(fixture, ..)| json!({"fixture": fixture}));
    until_picture(&mut socket, "patch", &json!(patched)).await;
    // (case, the given place, the channels of a fixture, the quantity, the answer)
    let cases = [
        ("the place is free", (1, 200), 4, 0, Some((1, 200))),
        ("the place is used", (1, 1), 10, 0, Some((1, 31))),
        ("the middle of a fixture", (1, 15), 10, 0, Some((1, 31))),
        ("a gap that is too small", (1, 1), 11, 0, Some((1, 71))),
        ("the rest of a gap", (1, 35), 6, 0, Some((1, 35))),
        ("too small a rest", (1, 35), 7, 0, Some((1, 71))),
        ("the last channels", (1, 509), 4, 0, Some((1, 509))),
        ("over the end of 1", (1, 510), 4, 0, Some((2, 1))),
        ("no free place", (2, 101), 2, 0, None),
        ("the last channel", (2, 101), 1, 0, Some((2, 512))),
        ("over the end of 2", (2, 512), 2, 0, None),
        ("after 1 fixture", (1, 200), 4, 1, Some((1, 204))),
        ("after 2 fixtures", (1, 200), 4, 2, Some((1, 208))),
    ];
    for (case, after, channels, quantity, place) in cases {
        let request = json!({"NextPlace": {
            "after": at(after), "channels": channels, "quantity": quantity,
        }});
        send(&mut socket, &request).await;
        assert_eq!(
            answer(&mut socket).await,
            json!({"NextPlace": {"at": place.map(at)}}),
            "{case}"
        );
    }
}

/// A patch test checks the row that the patch adds. It compares no key of the options
/// of the fixture, because a patch changes no option.
#[test]
fn a_patch_test_checks_the_row_that_the_patch_adds_and_no_option_of_the_fixture() {
    for (file, source) in [
        ("patch.rs", include_str!("patch.rs")),
        ("patch/hero_beams.rs", include_str!("patch/hero_beams.rs")),
    ] {
        assert!(!source.is_empty(), "{file} has text");
        assert_eq!(
            OPTIONS_KEYS.iter().find(|key| source.contains(**key)),
            None,
            "{file} compares the options of a fixture, and a patch changes no option"
        );
    }
}
