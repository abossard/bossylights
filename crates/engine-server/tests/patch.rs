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
    serve_on(2, open).await
}

async fn serve_on(universes: u16, open: Open) -> SocketAddr {
    let universes = Universes::new(universes).unwrap();
    let (engine, sender, clock) = Virtual::start_with(universes, open).unwrap();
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
            json!({"ReleaseProperty": {"target": fixture, "property": "Intensity"}}),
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

/// `Places` gives where new fixtures go: the first one at the first free place from the given one on, or
/// where the engine selects, and each other one at the next free place. The strips have 30 channels from
/// 1:1, 30 from 1:41 and 411 from 2:101. The panel, 9 channels at 4:1, has universe 4. The command that
/// adds the fixtures at the first place puts them on each of these places.
#[tokio::test(flavor = "multi_thread")]
async fn new_fixtures_go_where_the_engine_says_before_it_adds_them() {
    let address = serve_on(8, open_virtual(None)).await;
    let mut socket = connect(address).await;
    let at = |(universe, address): (u16, u16)| json!({"universe": universe, "address": address});
    let panel = |columns, rows, color| {
        json!({"columns": columns, "rows": rows, "color": color, "wiring": {
            "corner": "TopLeft", "wire": "Snake", "along": "Rows", "split": "FullPixels",
        }})
    };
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
    let add = |of: &Value, place, quantity| json!({"PatchPanel": {"name": "Panel", "panel": of, "at": place, "quantity": quantity}});
    let small = panel(3, 1, "Rgb");
    assert_eq!(
        command(&mut socket, add(&small, at((4, 1)), 1)).await,
        json!({"Patched": {"fixture": 4}})
    );
    // the engine reads the library while it already answers
    let rgb = json!({"Type": {"maker": "Generic", "model": "Generic RGB", "mode": "RGB"}});
    loop {
        send(&mut socket, &json!({"Places": {"of": rgb, "quantity": 1}})).await;
        if answer(&mut socket).await["Places"].is_object() {
            break;
        }
    }
    // (case, what is new, the given place, how many, their places)
    let copy = |fixtures: &[u16]| json!({"CopyOf": fixtures});
    let of = |panel: &Value| json!({"Panel": panel});
    let cases = [
        (
            "the place is free",
            copy(&[1]),
            Some((1, 200)),
            1,
            vec![(1, 200)],
        ),
        (
            "the place is used",
            copy(&[1]),
            Some((1, 1)),
            1,
            vec![(1, 71)],
        ),
        (
            "the middle of a fixture",
            copy(&[4]),
            Some((1, 15)),
            1,
            vec![(1, 31)],
        ),
        (
            "one after the other",
            copy(&[4]),
            Some((1, 31)),
            2,
            vec![(1, 31), (1, 71)],
        ),
        (
            "over the end of 1",
            copy(&[1]),
            Some((1, 500)),
            1,
            vec![(2, 1)],
        ),
        (
            "2 fixtures, 2 times",
            copy(&[3, 4]),
            Some((3, 1)),
            2,
            vec![(3, 1), (3, 412), (4, 10), (4, 421)],
        ),
        (
            "a strip with no given place",
            copy(&[3]),
            None,
            2,
            vec![(1, 71), (3, 1)],
        ),
        (
            "a type of the library",
            rgb.clone(),
            Some((1, 511)),
            2,
            vec![(2, 1), (2, 4)],
        ),
        (
            "a panel on an empty universe",
            of(&small),
            None,
            1,
            vec![(3, 1)],
        ),
        (
            "a panel at a given place",
            of(&small),
            Some((1, 1)),
            1,
            vec![(1, 31)],
        ),
        // 170 pixels use 510 channels of a universe
        (
            "2 panels of 2 universes",
            of(&panel(34, 10, "Rgb")),
            None,
            2,
            vec![(5, 1), (7, 1)],
        ),
    ];
    let there = [1, 2, 3, 4].map(|fixture| json!({"fixture": fixture}));
    for (case, of, from, quantity, places) in cases {
        let request = json!({"Places": {"of": of, "from": from.map(at), "quantity": quantity}});
        send(&mut socket, &request).await;
        let answered: Vec<Value> = places.into_iter().map(at).collect();
        assert_eq!(
            answer(&mut socket).await,
            json!({"Places": {"at": answered}}),
            "{case}"
        );
        // a panel goes there, and away again
        let Some(panel) = of.get("Panel") else {
            continue;
        };
        let added = command(&mut socket, add(panel, answered[0].clone(), quantity)).await;
        let numbers = if quantity > 1 {
            json!({"fixture": 5, "fixtures": [5, 6]})
        } else {
            json!({"fixture": 5})
        };
        assert_eq!(added, json!({"Patched": numbers}), "{case}");
        let patched = [there.as_slice(), &answered].concat();
        until_picture(&mut socket, "patch", &json!(patched)).await;
        command(&mut socket, json!("Undo")).await;
        until_picture(&mut socket, "patch", &json!(there)).await;
    }
    // With no given place, a lamp stays out of the universe of a panel.
    command(&mut socket, json!({"Unpatch": {"fixtures": [1, 2]}})).await;
    command(&mut socket, add(&small, at((1, 1)), 1)).await;
    for (from, place) in [(None, (2, 1)), (Some((1, 1)), (1, 10))] {
        let request = json!({"Places": {"of": rgb, "from": from.map(at), "quantity": 1}});
        send(&mut socket, &request).await;
        assert_eq!(
            answer(&mut socket).await,
            json!({"Places": {"at": [at(place)]}})
        );
    }
    let request = json!({"Places": {"of": copy(&[3]), "from": at((8, 500)), "quantity": 1}});
    send(&mut socket, &request).await;
    assert_eq!(
        answer(&mut socket).await,
        json!({"Refused": {"reason": {"PastTheEnd": {"channels": 411}}}})
    );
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
