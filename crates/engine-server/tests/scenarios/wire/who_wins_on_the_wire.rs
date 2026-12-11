//! M3 T3 end to end over the API: who wins, read on a fake DMX USB Pro. Two Generic RGB
//! PARs: PAR 1 at 1:1 in mode RGB, PAR 2 at 1:4 in mode RGB Dimmer (its dimmer at 1:7
//! takes a brightness; PAR 1 has none, so a brightness alone offers nothing there).
//! A Low look plays blue on both at full; a Normal look green and a High look red on PAR 1
//! only. PAR 1 shows the highest priority level, PAR 2 stays blue. Each release reveals the
//! level under it. Then each control on its own: explicit zero, blackout, `ReleaseChannels`,
//! `ReleaseAll`, the brightness setting, `Stay` and `Reveal`, stopped holds after a
//! settings edit, and a direct grab over a playing High look. A pad switched off under
//! `Reveal` shows what is under it; a hand stays above every look until released, whatever
//! the settings (#416).

use crate::wire_common as common;

use common::{HANG_GUARD, Heard, Socket, answer, command, connect, open, send};
use engine::{Engine, Universes};
use serde_json::{Value, json};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

const BLUE: [u8; 3] = [0, 0, 255];
const GREEN: [u8; 3] = [0, 255, 0];
const RED: [u8; 3] = [255, 0, 0];
const DARK: [u8; 3] = [0, 0, 0];

/// Waits until the adapter's last frame shows PAR 1 at `one` and PAR 2 at `two`.
async fn until_dmx(heard: &Heard, one: [u8; 3], two: [u8; 3]) {
    let started = Instant::now();
    loop {
        let dmx = heard
            .lock()
            .unwrap()
            .last()
            .map(|c| ([c[0], c[1], c[2]], [c[3], c[4], c[5]]));
        if dmx == Some((one, two)) {
            return;
        }
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: 1 to 6: {dmx:?}, wanted {one:?} {two:?}"
        );
        tokio::task::yield_now().await;
    }
}

/// Waits until the adapter's last frame shows PAR 2's dimmer at `byte`.
async fn until_dimmer(heard: &Heard, byte: u8) {
    let started = Instant::now();
    loop {
        let dimmer = heard.lock().unwrap().last().map(|c| c[6]);
        if dimmer == Some(byte) {
            return;
        }
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: 7: {dimmer:?}, wanted {byte}"
        );
        tokio::task::yield_now().await;
    }
}

/// Sends `command` until the library is read, then its answer.
async fn once_read(socket: &mut Socket, sent: &Value) -> Value {
    let started = Instant::now();
    loop {
        let reply = command(socket, sent.clone()).await;
        if reply != json!({"Refused": {"reason": "NoSuchFixture"}}) {
            return reply;
        }
        assert!(started.elapsed() < HANG_GUARD, "hang: no library"); // guard
        tokio::task::yield_now().await;
    }
}

/// Waits until the picture at `pointer` is `wanted`.
async fn until_picture(socket: &mut Socket, pointer: &str, wanted: &Value) {
    let started = Instant::now();
    loop {
        send(socket, &json!("Query")).await;
        let seen = answer(socket).await["Picture"]
            .pointer(pointer)
            .cloned()
            .map(timeless);
        if seen.as_ref() == Some(wanted) {
            return;
        }
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: {pointer}: {seen:?}, wanted {wanted}"
        );
    }
}

/// `seen` without the plays' start beats, which hang on when each frame was.
fn timeless(mut seen: Value) -> Value {
    for play in seen.as_array_mut().into_iter().flatten() {
        if let Some(play) = play.as_object_mut() {
            play.remove("start");
        }
    }
    seen
}

/// Accepted, or the test stops.
async fn accepted(socket: &mut Socket, sent: Value) {
    assert_eq!(
        command(socket, sent.clone()).await,
        json!("Accepted"),
        "{sent}"
    );
}

/// Sets look `look` to `priority` and starts it: its play.
async fn start(socket: &mut Socket, look: u16, priority: &str) -> Value {
    let level = json!({"SetPriorityLevel": {"look": look, "priority": priority}});
    accepted(socket, level).await;
    let started = command(socket, json!({"StartLook": {"look": look}})).await;
    let play = started["Started"]["play"].clone();
    assert!(play.is_object(), "look {look} at {priority}: {started}");
    play
}

fn rules(brightness: &str, other_end: &str) -> Value {
    json!({"SetMixRules": {"rules": {"brightness": brightness, "other_end": other_end}}})
}

fn par(fixture: u16) -> Value {
    json!({"Fixture": {"fixture": fixture}})
}

fn rgb([red, green, blue]: [u8; 3]) -> Value {
    let wide = |byte: u8| u16::from(byte) * 257;
    json!({"red": wide(red), "green": wide(green), "blue": wide(blue)})
}

/// The grab a `SetProperty` (or a set of old) answered, or the test stops.
async fn grab(socket: &mut Socket, sent: Value) -> Value {
    let grabbed = command(socket, sent.clone()).await;
    let grab = grabbed["Grabbed"]["grab"].clone();
    assert!(grab.is_object(), "{sent}: {grabbed}");
    grab
}

fn raw(address: u16, value: u8) -> Value {
    json!({"SetChannel": {"channel": {"universe": 1, "address": address}, "value": value}})
}

/// Waits until a frame carries every command sent before, and PAR 1 shows `one` in it:
/// a raw channel on PAR 2's blue marks that frame. PAR 2 is blue before and after.
async fn then_shows(socket: &mut Socket, heard: &Heard, one: [u8; 3]) {
    accepted(socket, raw(6, 9)).await;
    until_dmx(heard, one, [0, 0, 9]).await;
    accepted(socket, json!("ReleaseChannels")).await;
    until_dmx(heard, one, BLUE).await;
}

fn set(target: &Value, value: Value) -> Value {
    json!({"SetProperty": {"target": target, "value": value}})
}

/// Holds each of `values` on `target` in the programmer and records them as a cue: the
/// next free look. Ends the play that Record starts.
async fn cue(socket: &mut Socket, target: &Value, values: &[Value]) {
    for value in values {
        grab(socket, set(target, value.clone())).await;
    }
    let recorded = command(socket, json!("Record")).await;
    let play = recorded["Started"]["play"].clone();
    assert!(play.is_object(), "Record: {recorded}");
    accepted(socket, json!({"ReleaseHold": {"play": play}})).await;
}

/// An engine with a fake DMX USB Pro on universe 1, two Generic RGB PARs at 1:1 (RGB) and
/// 1:4 (RGB Dimmer) in group "both", and the cues: 1 blue at full on both, 2 green, 3
/// red, 4 black on PAR 1, 5 full, 6 dark on PAR 2. The output starts after Record, so no
/// frame shows the programmer.
async fn two_pars() -> (Socket, Heard, Arc<AtomicBool>) {
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let stop_adapter = Arc::new(AtomicBool::new(false));
    let opens = open(Some(Arc::clone(&heard)), Arc::clone(&stop_adapter));
    let (engine, sender) = Engine::start_with(Universes::new(1).unwrap(), opens).unwrap();
    let definitions = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../fixture-library/tests/definitions");
    let address = common::serve(engine, sender, Some(definitions)).await;
    let mut socket = connect(address).await;
    let s = &mut socket;
    for (fixture, address, mode) in [(1, 1, "RGB"), (2, 4, "RGB Dimmer")] {
        let patch = json!({"Patch": {
            "name": format!("PAR {fixture}"), "maker": "Generic", "model": "Generic RGB",
            "mode": mode, "at": {"universe": 1, "address": address},
        }});
        assert_eq!(
            once_read(s, &patch).await,
            json!({"Patched": {"fixture": fixture}})
        );
    }
    let both = json!({"Group": {"group": "both"}});
    accepted(
        s,
        json!({"SetGroup": {"name": "both", "members": [par(1), par(2)]}}),
    )
    .await;
    // 1 blue at full on both, 2 green, 3 red, 4 black on PAR 1, 5 full, 6 dark on PAR 2
    let colour = |rgb_of| json!({"Colour": rgb(rgb_of)});
    let cues = [
        (&both, vec![json!({"Intensity": 65535}), colour(BLUE)]),
        (&par(1), vec![colour(GREEN)]),
        (&par(1), vec![colour(RED)]),
        (&par(1), vec![colour(DARK)]),
        (&par(2), vec![json!({"Intensity": 65535})]),
        (&par(2), vec![json!({"Intensity": 0})]),
    ];
    for (target, values) in cues {
        cue(s, target, &values).await;
    }
    accepted(
        s,
        json!({"SetOutput": {
            "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
            "universes": {"first": 1, "count": 1}, "rate": null,
        }}),
    )
    .await;
    (socket, heard, stop_adapter)
}

// proves: f-playbacks
#[tokio::test(flavor = "multi_thread")]
async fn rank_stop_and_release_decide_each_light_on_dmx() {
    let (mut socket, heard, stop_adapter) = two_pars().await;
    let s = &mut socket;

    // a pad switched off with nothing under it: PAR 1 at its rest in the next frames
    let pad = start(s, 3, "High").await;
    until_dmx(&heard, RED, DARK).await;
    accepted(s, json!({"StopLook": {"play": pad}})).await;
    until_dmx(&heard, DARK, DARK).await;
    until_picture(s, "/state/plays", &json!([])).await;

    // priority levels: blue Low, green Normal, red High, then green and blue on release
    let low = start(s, 1, "Low").await;
    until_dmx(&heard, BLUE, BLUE).await;
    let normal = start(s, 2, "Normal").await;
    until_dmx(&heard, GREEN, BLUE).await;
    let high = start(s, 3, "High").await;
    until_dmx(&heard, RED, BLUE).await;
    until_picture(
        s,
        "/state/plays",
        &json!([
            {"play": low, "look": 1, "priority": "Low", "state": "Playing", "level": 255},
            {"play": normal, "look": 2, "priority": "Normal", "state": "Playing", "level": 255},
            {"play": high, "look": 3, "priority": "High", "state": "Playing", "level": 255},
        ]),
    )
    .await;
    accepted(s, json!({"ReleaseHold": {"play": high}})).await;
    until_dmx(&heard, GREEN, BLUE).await;
    accepted(s, json!({"ReleaseHold": {"play": normal}})).await;
    until_dmx(&heard, BLUE, BLUE).await;
    // started the other way round: the priority level still decides, not the start
    let high = start(s, 3, "High").await;
    let normal = start(s, 2, "Normal").await;
    until_dmx(&heard, RED, BLUE).await;
    // an old finger-up after a restart ends nothing
    let restarted = start(s, 3, "High").await;
    accepted(s, json!({"ReleaseHold": {"play": high}})).await;
    then_shows(s, &heard, RED).await; // a frame that carries it
    accepted(s, json!({"ReleaseHold": {"play": restarted}})).await;
    until_dmx(&heard, GREEN, BLUE).await;
    accepted(s, json!({"ReleaseHold": {"play": normal}})).await;
    until_dmx(&heard, BLUE, BLUE).await;

    // explicit zero: a High dark cue over the Low full
    let zero = start(s, 4, "High").await;
    until_dmx(&heard, DARK, BLUE).await;
    accepted(s, json!({"ReleaseHold": {"play": zero}})).await;
    until_dmx(&heard, BLUE, BLUE).await;
    // blackout: what follows it goes dark (PAR 1's colour; PAR 2's dimmer, which carries
    // its colour, so that stays), everything comes back (#251)
    accepted(s, json!({"Blackout": {"on": true}})).await;
    until_dmx(&heard, DARK, BLUE).await;
    until_dimmer(&heard, 0).await;
    accepted(s, json!({"Blackout": {"on": false}})).await;
    until_dmx(&heard, BLUE, BLUE).await;
    until_dimmer(&heard, 255).await;
    // ReleaseChannels: the raw channels go, a High play stays
    let high = start(s, 3, "High").await;
    accepted(s, raw(3, 9)).await;
    until_dmx(&heard, [255, 0, 9], BLUE).await;
    accepted(s, json!("ReleaseChannels")).await;
    until_dmx(&heard, RED, BLUE).await;
    // ReleaseAll: every play, direct hold and raw channel goes
    let normal = start(s, 2, "Normal").await;
    grab(
        s,
        json!({"SetColour": {"target": par(2), "red": 0, "green": 65535, "blue": 0}}),
    )
    .await;
    accepted(s, raw(6, 9)).await;
    until_dmx(&heard, RED, [0, 255, 9]).await;
    accepted(s, json!("ReleaseAll")).await;
    until_dmx(&heard, DARK, DARK).await;
    accepted(s, json!({"ReleaseHold": {"play": high}})).await; // ended: a no-op
    accepted(s, json!({"ReleaseHold": {"play": normal}})).await; // ended: a no-op
    let low = start(s, 1, "Low").await;
    until_dmx(&heard, BLUE, BLUE).await;

    // brightness: two Normal values on PAR 2's dimmer, the later dark, from highest to latest
    until_dimmer(&heard, 255).await;
    let full = start(s, 5, "Normal").await;
    let dark = start(s, 6, "Normal").await;
    until_dimmer(&heard, 255).await;
    accepted(s, rules("Latest", "Reveal")).await;
    until_dimmer(&heard, 0).await;
    until_picture(s, "/state/rules/brightness", &json!("Latest")).await;
    accepted(s, rules("Highest", "Reveal")).await;
    until_dimmer(&heard, 255).await;
    accepted(s, rules("Latest", "Reveal")).await;
    until_dimmer(&heard, 0).await;
    // Reveal: a stopped play leaves nothing
    accepted(s, json!({"StopLook": {"play": dark}})).await;
    until_dimmer(&heard, 255).await;
    until_dmx(&heard, BLUE, BLUE).await;
    accepted(s, json!({"ReleaseHold": {"play": full}})).await;
    // Stay: a stopped play stays, kept, until a settings edit to Reveal clears it
    accepted(s, rules("Latest", "Stay")).await;
    let normal = start(s, 2, "Normal").await;
    until_dmx(&heard, GREEN, BLUE).await;
    accepted(s, json!({"StopLook": {"play": normal}})).await;
    until_picture(s, "/state/plays/1/state", &json!("Kept")).await;
    until_dmx(&heard, GREEN, BLUE).await;
    accepted(s, rules("Latest", "Reveal")).await;
    until_dmx(&heard, BLUE, BLUE).await;
    let alone =
        json!([{"play": low, "look": 1, "priority": "Low", "state": "Playing", "level": 255}]);
    until_picture(s, "/state/plays", &alone).await;

    // a pad switched off under Reveal shows what is under it: red High over the Low blue
    let pad = start(s, 3, "High").await;
    until_dmx(&heard, RED, BLUE).await;
    accepted(s, json!({"StopLook": {"play": pad}})).await;
    until_dmx(&heard, BLUE, BLUE).await;
    until_picture(s, "/state/plays", &alone).await;
    // a pad's once look that reaches its own end leaves nothing too: red over the
    // Low blue for its beats, then blue, and the pad is off in the picture
    let red_once = json!({"PutSequence": {"look": 7, "name": "red once", "sequence": {
        "items": [{"look": 3, "width": 64}],
    }}});
    accepted(s, red_once).await;
    let once = json!({"StartLook": {"look": 7, "use": {"repeat": "Once"}}});
    let started = command(s, once).await;
    assert!(started["Started"]["play"].is_object(), "{started}");
    until_dmx(&heard, RED, BLUE).await;
    until_dmx(&heard, BLUE, BLUE).await;
    until_picture(s, "/state/plays", &alone).await;
    // two pads: red on, green on top, green off: red again; red off: blue
    let red = start(s, 3, "High").await;
    until_dmx(&heard, RED, BLUE).await;
    let green = start(s, 2, "High").await;
    until_dmx(&heard, GREEN, BLUE).await;
    accepted(s, json!({"StopLook": {"play": green}})).await;
    until_dmx(&heard, RED, BLUE).await;
    accepted(s, json!({"StopLook": {"play": red}})).await;
    until_dmx(&heard, BLUE, BLUE).await;

    // a direct grab over a playing High look, released: the look shows again
    let high = start(s, 3, "High").await;
    until_dmx(&heard, RED, BLUE).await;
    grab(
        s,
        json!({"SetColour": {"target": par(1), "red": 65535, "green": 65535, "blue": 65535}}),
    )
    .await;
    until_dmx(&heard, [255, 255, 255], BLUE).await;
    accepted(s, json!({"ReleaseColour": {"target": par(1)}})).await;
    until_dmx(&heard, RED, BLUE).await;
    accepted(s, json!({"ReleaseHold": {"play": high}})).await;
    until_dmx(&heard, BLUE, BLUE).await;

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
    stop_adapter.store(true, Ordering::Relaxed);
}

// proves: f-programmer
#[tokio::test(flavor = "multi_thread")]
async fn a_grab_holds_until_its_end_or_release_on_dmx() {
    let (mut socket, heard, stop_adapter) = two_pars().await;
    let s = &mut socket;
    let both = json!({"Group": {"group": "both"}});
    let white = [255, 255, 255];
    let colour = |rgb_of| json!({"Colour": rgb(rgb_of)});
    let low = start(s, 1, "Low").await;
    until_dmx(&heard, BLUE, BLUE).await;

    // a grab answers its ID; it stays above a High look started later
    let first = grab(s, set(&par(1), colour(GREEN))).await;
    until_dmx(&heard, GREEN, BLUE).await;
    let high = start(s, 3, "High").await;
    then_shows(s, &heard, GREEN).await;
    // an update changes the value of the grab: the grab still wins
    accepted(
        s,
        json!({"UpdateGrab": {"grab": first, "value": colour(white)}}),
    )
    .await;
    then_shows(s, &heard, white).await;
    accepted(s, json!({"ReleaseHold": {"play": high}})).await;
    until_dmx(&heard, white, BLUE).await;
    // an update holds the grab's own property only
    assert_eq!(
        command(
            s,
            json!({"UpdateGrab": {"grab": first, "value": {"Intensity": 0}}})
        )
        .await,
        json!({"Refused": {"reason": {"OtherProperty": {"property": "Colour"}}}})
    );

    // a new grab replaces it: the old one's update and end are stale gestures
    let second = grab(s, set(&par(1), colour(RED))).await;
    until_dmx(&heard, RED, BLUE).await;
    accepted(
        s,
        json!({"UpdateGrab": {"grab": first, "value": colour(GREEN)}}),
    )
    .await;
    accepted(s, json!({"EndGrab": {"grab": first}})).await;
    then_shows(s, &heard, RED).await;
    // the end keeps it, and an update after the end changes nothing
    accepted(s, json!({"EndGrab": {"grab": second}})).await;
    accepted(
        s,
        json!({"UpdateGrab": {"grab": second, "value": colour(GREEN)}}),
    )
    .await;
    then_shows(s, &heard, RED).await;
    // no settings edit lets a kept hand go (#416): only a release does
    for other_end in ["Stay", "Reveal"] {
        accepted(s, rules("Latest", other_end)).await;
        until_picture(s, "/state/rules/other_end", &json!(other_end)).await;
        then_shows(s, &heard, RED).await;
    }
    accepted(s, json!({"ReleaseColour": {"target": par(1)}})).await;
    until_dmx(&heard, BLUE, BLUE).await;

    // a hand stays above a pad: PAR 2's dimmer at 200 by hand, let go; a High pad full
    // on it, then switched off: the hand's 200 all the time, not the Low full
    until_dimmer(&heard, 255).await;
    let hand = grab(s, set(&par(2), json!({"Intensity": 200 * 257}))).await;
    until_dimmer(&heard, 200).await;
    accepted(s, json!({"EndGrab": {"grab": hand}})).await;
    then_shows(s, &heard, BLUE).await;
    until_dimmer(&heard, 200).await;
    let pad = start(s, 5, "High").await;
    then_shows(s, &heard, BLUE).await;
    until_dimmer(&heard, 200).await;
    accepted(s, json!({"StopLook": {"play": pad}})).await;
    until_dimmer(&heard, 200).await;
    then_shows(s, &heard, BLUE).await;
    until_dimmer(&heard, 200).await;
    // the hand released: the look's value again
    accepted(
        s,
        json!({"ReleaseProperty": {"target": par(2), "property": "Intensity"}}),
    )
    .await;
    until_dimmer(&heard, 255).await;

    // an ended grab over a still-playing High look stays until released
    let high = start(s, 3, "High").await;
    until_dmx(&heard, RED, BLUE).await;
    let third = grab(s, set(&par(1), colour(GREEN))).await;
    until_dmx(&heard, GREEN, BLUE).await;
    accepted(s, json!({"EndGrab": {"grab": third}})).await;
    then_shows(s, &heard, GREEN).await;
    accepted(s, json!({"ReleaseColour": {"target": par(1)}})).await;
    until_dmx(&heard, RED, BLUE).await;

    // the old colour set is a grab too: one-shot, it stays through settings edits
    let old = json!({"SetColour": {"target": par(2), "red": 65535, "green": 0, "blue": 0}});
    grab(s, old).await;
    until_dmx(&heard, RED, RED).await;
    accepted(s, rules("Latest", "Stay")).await;
    accepted(s, rules("Latest", "Reveal")).await;
    until_picture(s, "/state/rules/other_end", &json!("Reveal")).await;
    until_dmx(&heard, RED, RED).await;
    // ReleaseProperty: the direct holds of that property go, the High look stays
    let release = |property| json!({"ReleaseProperty": {"target": both, "property": property}});
    accepted(s, release("Colour")).await;
    until_dmx(&heard, RED, BLUE).await;
    // a brightness alone: PAR 2's dimmer takes it, PAR 1 has no dimmer to take it
    grab(s, set(&both, json!({"Intensity": 0}))).await;
    until_dimmer(&heard, 0).await;
    until_dmx(&heard, RED, BLUE).await;
    accepted(s, release("Intensity")).await;
    until_dimmer(&heard, 255).await;
    until_dmx(&heard, RED, BLUE).await;
    accepted(s, release("Intensity")).await; // nothing held: a no-op
    accepted(s, json!({"ReleaseHold": {"play": high}})).await;
    until_dmx(&heard, BLUE, BLUE).await;
    let alone =
        json!([{"play": low, "look": 1, "priority": "Low", "state": "Playing", "level": 255}]);
    until_picture(s, "/state/plays", &alone).await;

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
    stop_adapter.store(true, Ordering::Relaxed);
}
