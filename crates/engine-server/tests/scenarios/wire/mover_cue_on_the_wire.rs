//! M3 T4 end to end over the API: mover properties played as a recorded cue at address 1,
//! read on a fake DMX USB Pro. Elation EVC MH 12-CH aimed at pan 0x1234, tilt 0x5678 and
//! zoomed half: 12 34 56 78 at 1 to 4, 80 at 9. The same zoom on a Martin Rush MH6 Wash,
//! whose zoom runs big to small: 7f at 9. A Shehds LED Spot 100W 14 Channel red with
//! Static Gobo / Gobo 2: 7 at 6, 24 at 7, its rotating gobo wheel at its default at 8. A
//! gobo cuts to its next slot in the first frame handed over after its start, and black,
//! not on the Shehds wheel, goes to its nearest colour in a cue and held directly (Q13).
//! Strobe, Pulse and Random by name on a group of 2 types: each type shows its own range, and a cue
//! fades the amount in 1 range and never goes from one range to another through the values between.

use crate::wire_common as common;

use common::{Heard, Socket, Wire, command, connect, holds, open, open_virtual};
use engine::{Engine, Event, Wakes};
use engine_core::{Outcome, Universes};
use engine_server::Virtual;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::task::block_in_place;

/// A folder of the definitions: from the tests of the fixture library and of the rig, and the
/// Strobe of the garage rig from the library itself.
fn definitions() -> PathBuf {
    let here = Path::new(env!("CARGO_MANIFEST_DIR"));
    let folder = common::new_folder("mover");
    for (from, file) in [
        ("../fixture-library/tests/definitions", "Elation-EVC-MH.qxf"),
        (
            "../fixture-library/tests/definitions",
            "Shehds-LED-Spot-100W.qxf",
        ),
        ("../rig/tests/definitions", "Martin-Rush-MH6-Wash.qxf"),
        ("../rig/tests/definitions", "American-DJ-Focus-Spot-4Z.qxf"),
        (
            "../../fixtures/qlcplus/Eurolite",
            "Eurolite-LED-IP-PIX-Strobe-Frost.qxf",
        ),
    ] {
        std::fs::copy(here.join(from).join(file), folder.join(file)).unwrap();
    }
    folder
}

/// An engine with the definitions, universe 1 on the fake adapter heard into
/// `heard`, and `maker` `model` `mode` patched at address 1 as fixture 1. Its clock runs
/// until the test holds it.
async fn patched(heard: &Heard, fixture: [&str; 3]) -> (Socket, Wakes) {
    let opens = open(Some(Arc::clone(heard)));
    let (engine, sender, wakes) = Engine::start_stepped(Universes::new(1).unwrap(), opens).unwrap();
    let address = common::serve(engine, sender, Some(definitions())).await;
    let mut socket = connect(address).await;
    let dmx = json!({"SetOutput": {
        "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
        "universes": [1], "rate": null,
    }});
    assert_eq!(command(&mut socket, dmx).await, json!("Accepted"));
    patch(&mut socket, fixture, (1, 1)).await;
    (socket, wakes)
}

/// Patches `maker` `model` `mode` at `address` as fixture `number`.
async fn patch(
    socket: &mut Socket,
    [maker, model, mode]: [&str; 3],
    (number, address): (u16, u16),
) {
    let patch = json!({"Patch": {
        "name": model, "maker": maker, "model": model, "mode": mode,
        "at": {"universe": 1, "address": address},
    }});
    // the library is read on a thread of its own: patch once it is there
    loop {
        let reply = command(socket, patch.clone()).await;
        if reply != json!({"Refused": {"reason": "NoSuchFixture"}}) {
            assert_eq!(reply, json!({"Patched": {"fixture": number}}), "{model}");
            return;
        }
        tokio::task::yield_now().await;
    }
}

/// A channel, counted from 1, and its byte.
type Bytes = (usize, u8);

/// Holds each of `values` on fixture 1 in the programmer and records them as a cue:
/// Record plays the cue. The play.
async fn play(socket: &mut Socket, values: &[Value]) -> Value {
    for value in values {
        let set = json!({"SetProperty": {"target": {"Fixture": {"fixture": 1}}, "value": value}});
        let held = command(socket, set).await;
        assert!(held["Grabbed"]["grab"].is_object(), "{value}: {held}");
    }
    let started = command(socket, json!("Record")).await;
    assert!(started["Started"]["play"].is_object(), "{started}");
    started["Started"]["play"].clone()
}

/// The frames handed over to the adapter (output 1) since the engine started, by when
/// each was due, how many of them were dropped, and what came of each.
#[derive(Default)]
struct Handed {
    dues: Vec<Duration>,
    dropped: usize,
    came: Vec<(Duration, Outcome)>,
}

impl Handed {
    fn collect(&mut self, wakes: &mut Wakes) {
        for event in wakes.events() {
            match event {
                Event::Handed { output, due, .. } if output.slot() == 0 => self.dues.push(due),
                Event::Came {
                    output,
                    outcome,
                    due,
                } if output.slot() == 0 => {
                    self.dropped += usize::from(outcome == Outcome::Dropped);
                    self.came.push((due, outcome));
                }
                Event::Handed { .. } | Event::Came { .. } | Event::Counted { .. } => {}
            }
        }
    }

    /// Waits for every outcome and for the port to hear every accepted frame.
    async fn drain(&mut self, wakes: &mut Wakes, heard: &Heard) {
        self.collect(wakes);
        let handed = self.dues.len();
        while self.came.len() != handed || heard.lock().unwrap().len() + self.dropped < handed {
            tokio::task::yield_now().await;
            // wake_at never goes back: this collects outcomes at the last wake's time.
            block_in_place(|| wakes.wake_at(Duration::ZERO)).unwrap();
            self.collect(wakes);
            assert_eq!(self.dues.len(), handed, "an early wake handed a frame");
        }
    }
}

/// The tick held: the frames handed over and heard until then.
struct Held<'a> {
    handed: &'a mut Handed,
    /// How many frames were heard, and how many handed over, when the tick was held.
    heard: usize,
    dues: usize,
}

impl<'a> Held<'a> {
    /// `handed` has every frame handed over since the engine started.
    async fn new(handed: &'a mut Handed, wakes: &mut Wakes, heard: &Heard) -> Self {
        block_in_place(|| wakes.hold()).unwrap();
        handed.drain(wakes, heard).await;
        Self {
            heard: heard.lock().unwrap().len(),
            dues: handed.dues.len(),
            handed,
        }
    }

    /// Wakes the tick one frame at a time until the first frame due since it was held
    /// is taken by the adapter. That frame, as the adapter heard it.
    async fn first_due(&mut self, wakes: &mut Wakes, heard: &Heard) -> Vec<u8> {
        // what came of it is written in a later wake
        let first = loop {
            block_in_place(|| wakes.wake()).unwrap();
            self.handed.drain(wakes, heard).await;
            if let Some(&due) = self.handed.dues.get(self.dues)
                && let Some(&(_, outcome)) = self.handed.came.iter().find(|(came, _)| *came == due)
            {
                break outcome;
            }
        };
        assert_eq!(first, Outcome::Accepted, "the first frame due");
        heard.lock().unwrap()[self.heard].to_vec()
    }
}

/// Waits until the adapter's last frame shows `bytes` (channel from 1, byte). The index
/// of that frame.
async fn until_dmx(heard: &Heard, bytes: &[Bytes]) -> usize {
    loop {
        {
            let frames = heard.lock().unwrap();
            if let Some(last) = frames.last()
                && bytes
                    .iter()
                    .all(|&(channel, byte)| last[channel - 1] == byte)
            {
                return frames.len() - 1;
            }
        }
        tokio::task::yield_now().await;
    }
}

// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn mover_properties_reach_their_channels_at_address_1() {
    let aimed = json!({"Position": {"pan": 0x1234, "tilt": 0x5678}});
    let zoom = json!({"Control": {"control": 18, "setting": {"Amount": 0x8000}}});
    let red = json!({"Colour": {"red": 65535, "green": 0, "blue": 0}});
    // (maker, model, mode; the values; channels from 1 and their bytes)
    type Case<'a> = ([&'a str; 3], Vec<Value>, &'a [Bytes]);
    let cases: [Case; 3] = [
        (
            ["Elation", "EVC MH", "12-CH"],
            vec![aimed, zoom.clone()],
            &[(1, 0x12), (2, 0x34), (3, 0x56), (4, 0x78), (9, 0x80)],
        ),
        (
            ["Martin", "Rush MH6 Wash", "Standard"],
            vec![zoom],
            &[(9, 0x7f)],
        ),
        (
            ["Shehds", "LED Spot 100W", "14 Channel"],
            vec![red, json!({"Gobo": {"wheel": 1, "slot": 3}})],
            &[(6, 7), (7, 24), (8, 0)],
        ),
    ];
    for (fixture, values, bytes) in cases {
        let heard: Heard = Arc::new(Mutex::new(Vec::new()));
        let (mut socket, _) = patched(&heard, fixture).await;
        play(&mut socket, &values).await;
        // The programmer showed the same bytes before Record. A raw 9 at 512, outside the
        // fixture, marks a frame after Record: the cue shows the bytes.
        let mark = json!({"SetChannel": {"channel": {"universe": 1, "address": 512}, "value": 9}});
        assert_eq!(command(&mut socket, mark).await, json!("Accepted"));
        until_dmx(&heard, &[bytes, &[(512, 9)]].concat()).await;
        // the next case's engine starts once this one is gone (one engine at a time)
        common::send(&mut socket, &json!("Stop")).await;
        assert_eq!(common::answer(&mut socket).await, json!("Stopping"));
    }
}

// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn a_gobo_cuts_to_its_slot_and_a_colour_not_on_the_wheel_is_accepted() {
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let shehds = ["Shehds", "LED Spot 100W", "14 Channel"];
    let (mut socket, mut wakes) = patched(&heard, shehds).await;

    let black = json!({"Colour": {"red": 0, "green": 0, "blue": 0}});
    // black held directly: accepted
    let direct = json!({"SetColour": {
        "target": {"Fixture": {"fixture": 1}}, "red": 0, "green": 0, "blue": 0,
    }});
    let held = command(&mut socket, direct).await;
    assert!(held["Grabbed"]["grab"].is_object(), "{held}");
    // the same black recorded as a cue: accepted too
    let recorded = command(&mut socket, json!("Record")).await;
    let cue = &recorded["Started"]["play"];
    assert!(cue.is_object(), "{recorded}");
    let release = json!({"ReleaseHold": {"play": cue}});
    assert_eq!(command(&mut socket, release).await, json!("Accepted"));
    // red, then black by the next move of the hand: accepted too
    let fixture = json!({"Fixture": {"fixture": 1}});
    let red = json!({"Colour": {"red": 65535, "green": 0, "blue": 0}});
    let grabbed = command(
        &mut socket,
        json!({"SetProperty": {"target": fixture, "value": red}}),
    )
    .await;
    assert!(grabbed["Grabbed"]["grab"].is_object(), "{grabbed}");
    let next = json!({"SetProperty": {"target": fixture, "value": black}});
    let next = command(&mut socket, next).await;
    assert!(next["Grabbed"]["grab"].is_object(), "{next}");
    let release = json!({"ReleaseProperty": {"target": fixture, "property": "Colour"}});
    assert_eq!(command(&mut socket, release).await, json!("Accepted"));
    // no slot 9 on wheel 2: the programmer cannot hold it, so no cue can have it
    let gobo = json!({"Gobo": {"wheel": 2, "slot": 9}});
    assert_eq!(
        command(
            &mut socket,
            json!({"SetProperty": {"target": fixture, "value": gobo}})
        )
        .await,
        json!({"Refused": {"reason": {"Unsupported": {"light": 1, "property": {"Gobo": 2}}}}})
    );
    // no light has a fourth wheel: not a command
    let fourth = json!({"Gobo": {"wheel": 4, "slot": 1}});
    assert_eq!(
        command(
            &mut socket,
            json!({"SetProperty": {"target": fixture, "value": fourth}})
        )
        .await,
        json!({"Refused": {"reason": "NotACommand"}})
    );
    // slots count from 1: slot 0 is not a command on every wheel, one with no writer too
    let zeros = [
        json!({"SetProperty": {"target": fixture, "value": {"Gobo": {"wheel": 1, "slot": 0}}}}),
        json!({"SetProperty": {"target": fixture, "value": {"Gobo": {"wheel": 3, "slot": 0}}}}),
    ];
    for zero in zeros {
        assert_eq!(
            command(&mut socket, zero.clone()).await,
            json!({"Refused": {"reason": "NotACommand"}}),
            "{zero}"
        );
    }

    // Gobo 2 (24), then Gobo 7 (74), the later start winning: the first frame due after
    // the second start is taken by the adapter and shows 74, and every frame heard between
    // shows one slot or the other, never a byte on the way
    play(&mut socket, &[json!({"Gobo": {"wheel": 1, "slot": 3}})]).await;
    let from = until_dmx(&heard, &[(7, 24)]).await;
    let mut handed = Handed::default();
    let mut held = Held::new(&mut handed, &mut wakes, &heard).await;
    play(&mut socket, &[json!({"Gobo": {"wheel": 1, "slot": 8}})]).await;
    assert_eq!(
        held.first_due(&mut wakes, &heard).await[6],
        74,
        "the first frame after the second start"
    );
    wakes.run();
    let to = until_dmx(&heard, &[(7, 74)]).await;
    let between: Vec<u8> = heard.lock().unwrap()[from..=to]
        .iter()
        .map(|frame| frame[6])
        .collect();
    assert!(
        between.iter().all(|&byte| byte == 24 || byte == 74),
        "channel 7 on the way: {between:?}"
    );
}

/// Each gobo wheel is its own claim (#179): on the Shehds, wheel 1 slot 3 (24 at 7) from
/// one cue stack and wheel 2 slot 7 (64 at 8) from another, both Normal, show both in either
/// start order.
// proves: f-engine
#[tokio::test(flavor = "multi_thread")]
async fn each_gobo_wheel_wins_on_its_own() {
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let shehds = ["Shehds", "LED Spot 100W", "14 Channel"];
    let (mut socket, mut wakes) = patched(&heard, shehds).await;
    let wheel_1 = (json!({"Gobo": {"wheel": 1, "slot": 3}}), (7, 24));
    let wheel_2 = (json!({"Gobo": {"wheel": 2, "slot": 7}}), (8, 64));
    let mut handed = Handed::default();
    for (first, second) in [(&wheel_1, &wheel_2), (&wheel_2, &wheel_1)] {
        play(&mut socket, std::slice::from_ref(&first.0)).await;
        until_dmx(&heard, &[first.1]).await;
        // the first frame due after the second start shows both
        let mut held = Held::new(&mut handed, &mut wakes, &heard).await;
        play(&mut socket, std::slice::from_ref(&second.0)).await;
        let frame = held.first_due(&mut wakes, &heard).await;
        assert_eq!(
            (frame[6], frame[7]),
            (24, 64),
            "{} after {}",
            second.0,
            first.0
        );
        wakes.run();
        assert_eq!(
            command(&mut socket, json!("ReleaseAll")).await,
            json!("Accepted")
        );
        until_dmx(&heard, &[(7, 0), (8, 0)]).await;
    }
}

/// The shutter of the Focus Spot 4Z is at 6, and the strobe of the Eurolite at 22. The Focus Spot has
/// Strobe (64 to 95, it falls), Pulse (128 to 159) and Random (192 to 223), and the Eurolite only
/// Strobe (9 to 255). Each byte is by hand from the fixture file.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn strobe_and_pulse_go_to_a_group_by_name_and_never_fade_into_each_other() {
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let opens = open_virtual(Some(Arc::clone(&heard)));
    let (engine, sender, clock) = Virtual::start_with(Universes::new(1).unwrap(), opens).unwrap();
    let address = common::serve_virtual(engine, sender, clock, Some(definitions())).await;
    let wire = Wire { address, heard };
    let mut socket = connect(address).await;
    let s = &mut socket;
    let focus = ["American DJ", "Focus Spot 4Z", "16 Channel"];
    let eurolite = ["Eurolite", "LED IP PIX Strobe Frost", "7 Channel"];
    patch(s, focus, (1, 1)).await;
    patch(s, eurolite, (2, 17)).await;
    let members = [1, 2].map(|fixture| json!({"Fixture": {"fixture": fixture}}));
    for sent in [
        json!({"SetGroup": {"name": "both", "members": members}}),
        json!({"SetOutput": {
            "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
            "universes": [1], "rate": null,
        }}),
    ] {
        assert_eq!(command(s, sent.clone()).await, json!("Accepted"), "{sent}");
    }
    for press in [
        json!({"Attribute": {"attribute": "Intensity"}}),
        json!({"Fixture": {"fixture": 1}}),
    ] {
        common::send(s, &json!({"Select": {"press": press}})).await;
        assert_eq!(common::answer(s).await, json!("Accepted"), "{press}");
    }
    let set = |setting: &Value| {
        json!({"SetProperty": {
            "target": {"Group": {"group": "both"}},
            "value": {"Control": {"control": 25, "setting": setting}},
        }})
    };
    let flash = |step: u8, amount: u8| json!({"In": {"step": step, "amount": amount}});

    // (the setting, the bytes at 6 and 22, the number of the step that is on and its amount in percent)
    let steps = [(0, "Off"), (1, "Strobe"), (2, "Pulse"), (5, "Random")];
    let steps = steps.map(|(step, name)| json!({"step": step, "name": name}));
    let strobe = json!({"steps": steps, "held": true});
    for (setting, bytes, picked, percent) in [
        (flash(1, 128), (79, 132), 1, json!(50.196)),
        (flash(2, 255), (159, 0), 2, json!(100)),
        (flash(5, 255), (223, 0), 5, json!(100)),
        (json!("Off"), (47, 4), 0, Value::Null),
    ] {
        let held = command(s, set(&setting)).await;
        assert!(held["Grabbed"]["grab"].is_object(), "{setting}: {held}");
        wire.until(|c| (c[5], c[21]) == bytes).await;
        common::send(s, &json!("Query")).await;
        let picture = common::answer(s).await["Picture"].take();
        let controls = picture["programmer"]["controls"].as_array().unwrap();
        let shown = controls.iter().find(|control| control["number"] == 25);
        let shown = shown.unwrap_or_else(|| panic!("{setting}: no Strobe in {controls:?}"));
        assert!(holds(shown, &strobe), "{setting}: {shown}");
        assert_eq!(
            (&shown["picked"], &shown["lowest"], &shown["highest"]),
            (&json!(picked), &percent, &percent),
            "{setting}"
        );
    }

    // a press on Random sends the number 5 for the selected Focus Spot, and a second press lets it go
    let press = json!({"Program": {"act": {"Press": {"control": 25, "step": 5, "fade": 0}}}});
    for random in [true, false] {
        common::send(s, &press).await;
        let reply = common::answer(s).await;
        assert!(reply.get("Refused").is_none(), "{press}: {reply}");
        wire.until(|c| (c[5] == 207) == random && c[21] == 4).await;
    }

    // Cue 1 is the slowest strobe. Cue 2 is the fastest one and Cue 3 the fastest pulse, each with a
    // Fade in of 2 s. Cue 3 also has the intensity, whose fade shows that the pulse did not wait
    for (cue, setting) in [(1, flash(1, 0)), (2, flash(1, 255)), (3, flash(2, 255))] {
        let held = command(s, set(&setting)).await;
        assert!(held["Grabbed"]["grab"].is_object(), "{setting}: {held}");
        if cue == 3 {
            let full = json!({"SetProperty": {
                "target": {"Group": {"group": "both"}}, "value": {"Intensity": 65535},
            }});
            let held = command(s, full).await;
            assert!(held["Grabbed"]["grab"].is_object(), "Intensity: {held}");
        }
        if cue == 1 {
            let play = command(s, json!("Record")).await["Started"]["play"].take();
            let release = json!({"ReleaseHold": {"play": play}});
            assert_eq!(command(s, release).await, json!("Accepted"));
            continue;
        }
        for sent in [
            json!({"RecordCue": {"stack": 1}}),
            json!({"SetFadeIn": {"stack": 1, "cue": cue, "seconds": 2}}),
        ] {
            assert_eq!(command(s, sent.clone()).await, json!("Accepted"), "{sent}");
        }
    }
    let timing = json!({"SetTiming": {"stack": 1, "timing": "Cue"}});
    assert_eq!(command(s, timing).await, json!("Accepted"));
    let go = json!({"Go": {"stack": 1}});
    let started = command(s, go.clone()).await;
    assert!(started["Started"]["play"].is_object(), "{started}");
    wire.until(|c| (c[5], c[21]) == (95, 9)).await;

    // the amount fades in its range, on each type in its own direction
    wire.heard.lock().unwrap().clear();
    assert_eq!(command(s, go.clone()).await, json!("Accepted"));
    wire.until(|c| (c[5], c[21]) == (64, 255)).await;
    let way = std::mem::take(&mut *wire.heard.lock().unwrap());
    for (channel, low, high) in [(5, 64, 95), (21, 9, 255)] {
        let bytes: Vec<u8> = way.iter().map(|frame| frame[channel]).collect();
        assert!(
            bytes.iter().all(|byte| (low..=high).contains(byte))
                && bytes.iter().any(|byte| low < *byte && *byte < high),
            "no fade in the range {low} to {high}: {bytes:?}"
        );
    }

    // from Strobe to Pulse: one or the other, no value between, and at once: the dimmer at 7 still
    // fades when the pulse is there
    assert_eq!(command(s, go).await, json!("Accepted"));
    wire.until(|c| c[5] == 159).await;
    let way: Vec<[u8; 2]> = (wire.heard.lock().unwrap().iter())
        .map(|frame| [frame[5], frame[6]])
        .collect();
    assert!(
        way.iter().all(|[flash, _]| [64, 159].contains(flash))
            && way.last().is_some_and(|[_, dimmer]| *dimmer < 255),
        "from Strobe to Pulse, and the dimmer: {way:?}"
    );
}
