//! Each channel is won on its own (#250), over the wire, read on a fake DMX USB Pro:
//! a 16-bit dimmer won as one word in both start orders, a sequence item that leaves a
//! light out reveals the Autopilot under it, a brightness on a PAR without a dimmer lives
//! in its colour bytes (rule B), and a stopped Show stays or reveals per channel.

use crate::wire_common as common;

use common::{HANG_GUARD, Heard, Socket, command, connect, open};
use engine::{Engine, Universes};
use serde_json::{Value, json};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Instant;

/// Waits until the adapter's last frame has `wanted` at each 0-based slot.
async fn until_dmx(heard: &Heard, wanted: &[(usize, u8)]) {
    let started = Instant::now();
    loop {
        let seen: Option<Vec<(usize, u8)>> = heard
            .lock()
            .unwrap()
            .last()
            .map(|frame| wanted.iter().map(|&(at, _)| (at, frame[at])).collect());
        if seen.as_deref() == Some(wanted) {
            return;
        }
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: {seen:?}, wanted {wanted:?}"
        );
        tokio::task::yield_now().await;
    }
}

async fn accepted(socket: &mut Socket, sent: Value) {
    assert_eq!(
        command(socket, sent.clone()).await,
        json!("Accepted"),
        "{sent}"
    );
}

/// Starts look `look` at `rank`: its play.
async fn start(socket: &mut Socket, look: u16, rank: &str) -> Value {
    let started = command(socket, json!({"StartLook": {"look": look, "rank": rank}})).await;
    let play = started["Started"]["play"].clone();
    assert!(play.is_object(), "look {look} at {rank}: {started}");
    play
}

fn rules(brightness: &str) -> Value {
    json!({"SetMixRules": {"rules": {
        "brightness": brightness, "other_end": "Reveal",
    }}})
}

/// The cue of one fixture: the fixture and each value that the programmer holds on it.
type Cue = (u16, Vec<Value>);

/// Holds the values of `cue` in the programmer and records them as a cue: the next free
/// look. Ends the play that Record starts.
async fn record(socket: &mut Socket, (fixture, values): &Cue) {
    for value in values {
        let set = json!({"SetProperty": {
            "target": {"Fixture": {"fixture": fixture}}, "value": value,
        }});
        let reply = command(socket, set.clone()).await;
        assert!(reply["Grabbed"].is_object(), "{set}: {reply}");
    }
    let recorded = command(socket, json!("Record")).await;
    let play = recorded["Started"]["play"].clone();
    assert!(play.is_object(), "Record: {recorded}");
    accepted(socket, json!({"ReleaseHold": {"play": play}})).await;
}

/// An engine with a fake DMX USB Pro on universe 1 and the fixtures read from `folder`,
/// each `(maker, model, mode, address)` patched as fixtures 1, 2, ..., and `cues` recorded
/// as looks 1, 2, ... The output starts after Record, so no frame shows the programmer.
async fn desk(folder: &str, fixtures: &[(&str, &str, &str, u16)], cues: &[Cue]) -> (Socket, Heard) {
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let opens = open(Some(Arc::clone(&heard)), Arc::new(AtomicBool::new(false)));
    let (engine, sender) = Engine::start_with(Universes::new(1).unwrap(), opens).unwrap();
    let definitions = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(folder);
    let address = common::serve(engine, sender, Some(definitions)).await;
    let mut socket = connect(address).await;
    for (fixture, (maker, model, mode, address)) in (1u16..).zip(fixtures) {
        let patch = json!({"Patch": {
            "name": format!("{model} {fixture}"), "maker": maker, "model": model,
            "mode": mode, "at": {"universe": 1, "address": address},
        }});
        let started = Instant::now();
        loop {
            let reply = command(&mut socket, patch.clone()).await;
            if reply == json!({"Patched": {"fixture": fixture}}) {
                break;
            }
            assert_eq!(reply, json!({"Refused": {"reason": "NoSuchFixture"}}));
            assert!(started.elapsed() < HANG_GUARD, "hang: no library"); // guard
            tokio::task::yield_now().await;
        }
    }
    for cue in cues {
        record(&mut socket, cue).await;
    }
    accepted(
        &mut socket,
        json!({"SetOutput": {
            "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
            "universes": {"first": 1, "count": 1}, "rate": null,
        }}),
    )
    .await;
    (socket, heard)
}

/// The Robe ColorSpot 575 AT in its 27-channel mode at 1:1 has its dimmer word at slots
/// 25 (coarse) and 26 (fine). Two Show looks share the coarse byte and differ in the
/// fine: 0x80FF and 0x8001, so the coarse alone cannot decide. Under Highest the greater
/// word wins whichever started last, under Latest the later start wins; either way both
/// bytes come from one look. A patch edit after the rule (one more spot, at 1:100, then at
/// 1:200) keeps it.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn a_sixteen_bit_dimmer_is_won_as_one_word_in_both_orders() {
    let (high, low) = (0x80FF, 0x8001);
    let (mut socket, heard) = desk(
        "../rig/tests/definitions",
        &[("Robe", "ColorSpot 575 AT", "1 - 27-Channel", 1)],
        &[
            (1, vec![json!({"Intensity": high})]),
            (1, vec![json!({"Intensity": low})]),
        ],
    )
    .await;
    let s = &mut socket;
    let word = |w: u16| [(25, w.to_be_bytes()[0]), (26, w.to_be_bytes()[1])];
    // (brightness rule, a patch edit after it, first started, then, the word that shows)
    let cases = [
        ("Highest", false, 1, 2, high),
        ("Highest", false, 2, 1, high),
        ("Latest", false, 1, 2, low),
        ("Latest", false, 2, 1, high),
        ("Highest", true, 1, 2, high),
        ("Latest", true, 1, 2, low),
    ];
    let mut spots = 1;
    for (brightness, edit, first, then, shows) in cases {
        accepted(s, rules(brightness)).await;
        if edit {
            spots += 1;
            let patch = json!({"Patch": {
                "name": format!("Spot {spots}"), "maker": "Robe", "model": "ColorSpot 575 AT",
                "mode": "1 - 27-Channel", "at": {"universe": 1, "address": 100 * (spots - 1)},
            }});
            assert_eq!(
                command(s, patch).await,
                json!({"Patched": {"fixture": spots}})
            );
        }
        let plays = [start(s, first, "Show").await, start(s, then, "Show").await];
        until_dmx(&heard, &word(shows)).await;
        for play in plays {
            accepted(s, json!({"ReleaseHold": {"play": play}})).await;
        }
        until_dmx(&heard, &word(0)).await;
    }
}

/// Two Generic RGB PARs at 1:1 and 1:4. The Autopilot holds PAR 1 at red 17. A Show
/// sequence plays red 91 on PAR 1, then a look on PAR 2 only: in that item PAR 1 is not
/// offered, so the Autopilot's 17 shows through, then 91 again on the next loop.
// proves: f-playbacks
#[tokio::test(flavor = "multi_thread")]
async fn a_sequence_item_that_leaves_a_light_out_reveals_the_autopilot_under_it() {
    let par = ("Generic", "Generic RGB", "RGB");
    let red = |fixture: u16, byte: u16| {
        let colour = json!({"Colour": {"red": byte * 257, "green": 0, "blue": 0}});
        (fixture, vec![json!({"Intensity": 65535}), colour])
    };
    let (mut socket, heard) = desk(
        "../fixture-library/tests/definitions",
        &[(par.0, par.1, par.2, 1), (par.0, par.1, par.2, 4)],
        &[red(1, 17), red(1, 91), red(2, 50)],
    )
    .await;
    let s = &mut socket;
    accepted(
        s,
        json!({"PutSequence": {"look": 4, "name": "gap", "sequence": {
            "items": [{"look": 2}, {"look": 3}]
        }}}),
    )
    .await;
    start(s, 1, "Autopilot").await;
    until_dmx(&heard, &[(0, 17), (3, 0)]).await;
    start(s, 4, "Show").await;
    until_dmx(&heard, &[(0, 91), (3, 0)]).await;
    until_dmx(&heard, &[(0, 17), (3, 50)]).await;
    until_dmx(&heard, &[(0, 91), (3, 0)]).await;
}

/// Rule B: a Generic RGB PAR has no dimmer, so its brightness lives in its colour bytes.
/// Over an Autopilot blue at full: a Show cue of brightness alone offers nothing and the
/// blue stays; colour with brightness offers the colour scaled; a brightness grab alone
/// offers nothing. Each row ends released, back to blue. A raw 9 on PAR 2 marks a frame
/// that carries the row.
// proves: f-playbacks
#[tokio::test(flavor = "multi_thread")]
async fn brightness_on_a_dimmerless_par_is_baked_into_its_colour() {
    let par = ("Generic", "Generic RGB", "RGB");
    let colour = |[red, green, blue]: [u16; 3]| json!({"Colour": {"red": red, "green": green, "blue": blue}});
    let (mut socket, heard) = desk(
        "../fixture-library/tests/definitions",
        &[(par.0, par.1, par.2, 1), (par.0, par.1, par.2, 4)],
        &[
            (1, vec![json!({"Intensity": 65535}), colour([0, 0, 65535])]),
            (1, vec![json!({"Intensity": 0})]),
            (1, vec![json!({"Intensity": 0x8080}), colour([65535, 0, 0])]),
        ],
    )
    .await;
    let s = &mut socket;
    let blue = [(0, 0), (1, 0), (2, 255)];
    start(s, 1, "Autopilot").await;
    until_dmx(&heard, &blue).await;
    // (row, look started at Show or a grab, what PAR 1 shows)
    type Shows = [(usize, u8); 3];
    let rows: [(&str, Value, Shows); 3] = [
        (
            "brightness alone",
            json!({"StartLook": {"look": 2, "rank": "Show"}}),
            blue,
        ),
        (
            "colour with brightness",
            json!({"StartLook": {"look": 3, "rank": "Show"}}),
            [(0, 128), (1, 0), (2, 0)],
        ),
        (
            "a brightness grab alone",
            json!({"SetIntensity": {"target": {"Fixture": {"fixture": 1}}, "intensity": 0}}),
            blue,
        ),
    ];
    for (row, sent, shows) in rows {
        let reply = command(s, sent).await;
        assert!(
            reply["Started"].is_object() || reply["Grabbed"].is_object(),
            "{row}: {reply}"
        );
        accepted(
            s,
            json!({"SetChannel": {"channel": {"universe": 1, "address": 6}, "value": 9}}),
        )
        .await;
        let mut marked = shows.to_vec();
        marked.push((5, 9));
        until_dmx(&heard, &marked).await;
        let play = &reply["Started"]["play"];
        let release = if play.is_null() {
            json!({"ReleaseIntensity": {"target": {"Fixture": {"fixture": 1}}}})
        } else {
            json!({"ReleaseHold": {"play": play}})
        };
        accepted(s, release).await;
        accepted(s, json!("ReleaseChannels")).await;
        until_dmx(&heard, &[blue[0], blue[1], blue[2], (5, 0)]).await;
    }
}

/// Stay and Reveal per channel. The Autopilot holds PAR 1 at red 17 and PAR 2 at red 33.
/// A Show sequence plays red 91 on PAR 1 for a beat, then red 50 on PAR 2 only for ten.
/// Stopped in its second item: under Stay each channel keeps its last offer, so PAR 2
/// stays 50 and PAR 1, in a gap, keeps none and shows 17; releasing the kept play reveals
/// 33. Under Reveal the stop gives both back to the Autopilot at once.
// proves: f-playbacks
#[tokio::test(flavor = "multi_thread")]
async fn a_stopped_show_stays_or_reveals_per_channel_and_a_kept_play_is_released() {
    let par = ("Generic", "Generic RGB", "RGB");
    let red = |fixture: u16, byte: u16| {
        let colour = json!({"Colour": {"red": byte * 257, "green": 0, "blue": 0}});
        (fixture, vec![json!({"Intensity": 65535}), colour])
    };
    let (mut socket, heard) = desk(
        "../fixture-library/tests/definitions",
        &[(par.0, par.1, par.2, 1), (par.0, par.1, par.2, 4)],
        &[red(1, 17), red(2, 33), red(1, 91), red(2, 50)],
    )
    .await;
    let s = &mut socket;
    accepted(
        s,
        json!({"PutSequence": {"look": 5, "name": "gap", "sequence": {
            "items": [{"look": 3}, {"look": 4, "width": 160}]
        }}}),
    )
    .await;
    start(s, 1, "Autopilot").await;
    start(s, 2, "Autopilot").await;
    until_dmx(&heard, &[(0, 17), (3, 33)]).await;
    // (other end rule, PAR 1 and PAR 2 after the stop)
    for (other_end, stopped) in [("Stay", [(0, 17), (3, 50)]), ("Reveal", [(0, 17), (3, 33)])] {
        accepted(
            s,
            json!({"SetMixRules": {"rules": {
                "brightness": "Latest", "other_end": other_end,
            }}}),
        )
        .await;
        let play = start(s, 5, "Show").await;
        until_dmx(&heard, &[(0, 91), (3, 33)]).await;
        until_dmx(&heard, &[(0, 17), (3, 50)]).await; // the second item, ten beats long
        accepted(s, json!({"StopLook": {"play": play}})).await;
        accepted(
            s,
            json!({"SetChannel": {"channel": {"universe": 1, "address": 9}, "value": 7}}),
        )
        .await;
        let mut marked = stopped.to_vec();
        marked.push((8, 7));
        until_dmx(&heard, &marked).await;
        accepted(s, json!({"ReleaseHold": {"play": play}})).await;
        accepted(s, json!("ReleaseChannels")).await;
        until_dmx(&heard, &[(0, 17), (3, 33), (8, 0)]).await;
    }
}
