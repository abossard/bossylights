//! M3 T3 end to end over the API: who wins, read on a fake DMX USB Pro. Two Generic RGB
//! PARs: PAR 1 at 1:1 in mode RGB, PAR 2 at 1:4 in mode RGB Dimmer (its dimmer at 1:7
//! takes a brightness; PAR 1 has none, so a brightness alone offers nothing there).
//! A Low cue stack plays blue on both at full; a Normal cue stack green and a High cue stack red on PAR 1
//! only. PAR 1 shows the highest priority level, PAR 2 stays blue. Each release reveals the
//! level under it. Then each control on its own: explicit zero, blackout, `ReleaseChannels`,
//! `ReleaseAll`, the highest intensity, `Stay` and `Reveal`, stopped holds after a
//! settings edit, and a direct grab over a playing High cue stack. A pad switched off under
//! `Reveal` shows what is under it; a hand stays above every cue stack until released, whatever
//! the settings (#416). A client that watches a cue, a chase or a circle gets its light, and none of
//! these bytes changes. A client that reads `Things` gets each cue stack and each cue with its record,
//! and `Change` edits them as the commands do. A cue waits for Go, or goes on after its Hold, and Go, Back,
//! the picture and the preview all take the cue that shows.

use crate::test_text::{PLAY_KEYS, PLAYING, text_of};
use crate::wire_common as common;

use common::{
    FRAME_TIME, Heard, Socket, Wire, advance, answer, command, connect, connect_unread,
    heard_until, holds, message, open_virtual, reply_started, send,
};
use engine_core::Universes;
use engine_server::{FxFolders, Virtual};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::f64::consts::PI;
use std::ops::Range;
use std::path::Path;
use std::sync::{Arc, Mutex};

const BLUE: [u8; 3] = [0, 0, 255];
const GREEN: [u8; 3] = [0, 255, 0];
const RED: [u8; 3] = [255, 0, 0];
const DARK: [u8; 3] = [0, 0, 0];

/// Waits until the adapter's last frame shows PAR 1 at `one` and PAR 2 at `two`.
async fn until_dmx(wire: &Wire, one: [u8; 3], two: [u8; 3]) {
    wire.until(|c| ([c[0], c[1], c[2]], [c[3], c[4], c[5]]) == (one, two))
        .await;
}

/// Waits until the adapter's last frame shows PAR 2's dimmer at `byte`.
async fn until_dimmer(wire: &Wire, byte: u8) {
    wire.until(|c| c[6] == byte).await;
}

/// Sends `command` until the library is read, then its answer.
async fn once_read(socket: &mut Socket, sent: &Value) -> Value {
    loop {
        let reply = command(socket, sent.clone()).await;
        if reply != json!({"Refused": {"reason": "NoSuchFixture"}}) {
            return reply;
        }
        tokio::task::yield_now().await;
    }
}

/// Waits until the picture at `pointer` is `wanted`. The picture can have more fields than
/// `wanted` names.
async fn until_picture(socket: &mut Socket, pointer: &str, wanted: &Value) {
    loop {
        send(socket, &json!("Query")).await;
        let seen = answer(socket).await["Picture"].pointer(pointer).cloned();
        if seen.as_ref().is_some_and(|seen| holds(seen, wanted)) {
            return;
        }
    }
}

/// Accepted, or the test stops.
async fn accepted(socket: &mut Socket, sent: Value) {
    assert_eq!(
        command(socket, sent.clone()).await,
        json!("Accepted"),
        "{sent}"
    );
}

/// Sets cue stack `stack` to `priority` and starts it: its play.
async fn start(socket: &mut Socket, stack: u16, priority: &str) -> Value {
    let level = json!({"SetPriorityLevel": {"stack": stack, "priority": priority}});
    accepted(socket, level).await;
    let started = command(socket, json!({"StartStack": {"stack": stack}})).await;
    let play = started["Started"]["play"].clone();
    assert!(
        play.is_object(),
        "cue stack {stack} at {priority}: {started}"
    );
    play
}

fn rules(other_end: &str) -> Value {
    json!({"SetOtherEnd": {"other_end": other_end}})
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
/// a raw channel on PAR 2's blue marks that frame. PAR 2 is blue before and after. Undo takes the mark
/// back, so the step before it is the last one again.
async fn then_shows(socket: &mut Socket, wire: &Wire, one: [u8; 3]) {
    accepted(socket, raw(6, 9)).await;
    until_dmx(wire, one, [0, 0, 9]).await;
    accepted(socket, json!("Undo")).await;
    until_dmx(wire, one, BLUE).await;
}

fn set(target: &Value, value: Value) -> Value {
    json!({"SetProperty": {"target": target, "value": value}})
}

/// Holds each of `values` on `target` in the programmer and records them as a cue: the
/// next free cue stack. Ends the play that Record starts.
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
async fn two_pars() -> (Socket, Wire) {
    two_pars_with(FxFolders::default()).await
}

/// The same, with the FX scripts of `fx_scripts`.
async fn two_pars_with(fx_scripts: FxFolders) -> (Socket, Wire) {
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let opens = open_virtual(Some(Arc::clone(&heard)));
    let (engine, sender, clock) = Virtual::start_with(Universes::new(1).unwrap(), opens).unwrap();
    let definitions = common::new_folder("who-wins");
    for (from, file) in [
        (
            "../fixture-library/tests/definitions",
            "Generic-Generic-RGB.qxf",
        ),
        ("../rig/tests/definitions", "Ayrton-Mistral.qxf"),
    ] {
        let from = Path::new(env!("CARGO_MANIFEST_DIR")).join(from);
        std::fs::copy(from.join(file), definitions.join(file)).unwrap();
    }
    let address = common::serve_scripts(engine, sender, clock, Some(definitions), fx_scripts).await;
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
            "universes": [1], "rate": null,
        }}),
    )
    .await;
    let wire = Wire { address, heard };
    (socket, wire)
}

// proves: f-playbacks
#[tokio::test(flavor = "multi_thread")]
async fn rank_stop_and_release_decide_each_light_on_dmx() {
    let (mut socket, wire) = two_pars().await;
    let s = &mut socket;

    // a pad switched off with nothing under it: PAR 1 at its rest in the next frames
    start(s, 3, "High").await;
    until_dmx(&wire, RED, DARK).await;
    accepted(s, json!({"StopStack": {"stack": 3}})).await;
    until_dmx(&wire, DARK, DARK).await;
    until_picture(s, "/state/plays", &json!([])).await;

    // priority levels: blue Low, green Normal, red High, then green and blue on release
    let low = start(s, 1, "Low").await;
    until_dmx(&wire, BLUE, BLUE).await;
    let normal = start(s, 2, "Normal").await;
    until_dmx(&wire, GREEN, BLUE).await;
    let high = start(s, 3, "High").await;
    until_dmx(&wire, RED, BLUE).await;
    until_picture(
        s,
        "/state/plays",
        &json!([
            {"play": low, "stack": 1, "priority": "Low", "waits": false},
            {"play": normal, "stack": 2, "priority": "Normal", "waits": false},
            {"play": high, "stack": 3, "priority": "High", "waits": false},
        ]),
    )
    .await;
    accepted(s, json!({"ReleaseHold": {"play": high}})).await;
    until_dmx(&wire, GREEN, BLUE).await;
    accepted(s, json!({"ReleaseHold": {"play": normal}})).await;
    until_dmx(&wire, BLUE, BLUE).await;
    // started the other way round: the priority level still decides, not the start
    let high = start(s, 3, "High").await;
    let normal = start(s, 2, "Normal").await;
    until_dmx(&wire, RED, BLUE).await;
    // an old finger-up after a restart ends nothing
    let restarted = start(s, 3, "High").await;
    accepted(s, json!({"ReleaseHold": {"play": high}})).await;
    then_shows(s, &wire, RED).await; // a frame that carries it
    accepted(s, json!({"ReleaseHold": {"play": restarted}})).await;
    until_dmx(&wire, GREEN, BLUE).await;
    accepted(s, json!({"ReleaseHold": {"play": normal}})).await;
    until_dmx(&wire, BLUE, BLUE).await;

    // explicit zero: a High dark cue over the Low full
    let zero = start(s, 4, "High").await;
    until_dmx(&wire, DARK, BLUE).await;
    accepted(s, json!({"ReleaseHold": {"play": zero}})).await;
    until_dmx(&wire, BLUE, BLUE).await;
    // blackout: what follows it goes dark (PAR 1's colour; PAR 2's dimmer, which carries
    // its colour, so that stays), everything comes back (#251)
    accepted(s, json!({"Blackout": {"on": true}})).await;
    until_dmx(&wire, DARK, BLUE).await;
    until_dimmer(&wire, 0).await;
    accepted(s, json!({"Blackout": {"on": false}})).await;
    until_dmx(&wire, BLUE, BLUE).await;
    until_dimmer(&wire, 255).await;
    // ReleaseChannels: the raw channels go, a High play stays
    let high = start(s, 3, "High").await;
    accepted(s, raw(3, 9)).await;
    until_dmx(&wire, [255, 0, 9], BLUE).await;
    accepted(s, json!("ReleaseChannels")).await;
    until_dmx(&wire, RED, BLUE).await;
    // ReleaseAll: every play, direct hold and raw channel goes
    let normal = start(s, 2, "Normal").await;
    grab(
        s,
        json!({"SetColour": {"target": par(2), "red": 0, "green": 65535, "blue": 0}}),
    )
    .await;
    accepted(s, raw(6, 9)).await;
    until_dmx(&wire, RED, [0, 255, 9]).await;
    accepted(s, json!("ReleaseAll")).await;
    until_dmx(&wire, DARK, DARK).await;
    accepted(s, json!({"ReleaseHold": {"play": high}})).await; // ended: a no-op
    accepted(s, json!({"ReleaseHold": {"play": normal}})).await; // ended: a no-op
    let low = start(s, 1, "Low").await;
    until_dmx(&wire, BLUE, BLUE).await;

    // highest intensity: two Normal values on PAR 2's dimmer, the later dark: the full one stays
    until_dimmer(&wire, 255).await;
    let full = start(s, 5, "Normal").await;
    start(s, 6, "Normal").await;
    then_shows(s, &wire, BLUE).await;
    until_dimmer(&wire, 255).await;
    // Reveal: a stopped play leaves nothing
    accepted(s, json!({"StopStack": {"stack": 6}})).await;
    until_dimmer(&wire, 255).await;
    until_dmx(&wire, BLUE, BLUE).await;
    accepted(s, json!({"ReleaseHold": {"play": full}})).await;
    // Stay: a stopped play stays, kept, until a settings edit to Reveal clears it
    accepted(s, rules("Stay")).await;
    start(s, 2, "Normal").await;
    until_dmx(&wire, GREEN, BLUE).await;
    accepted(s, json!({"StopStack": {"stack": 2}})).await;
    then_shows(s, &wire, GREEN).await;
    until_picture(s, "/state/plays/1/stack", &json!(2)).await;
    accepted(s, rules("Reveal")).await;
    until_dmx(&wire, BLUE, BLUE).await;
    let alone = json!([{"play": low, "stack": 1, "priority": "Low", "waits": false}]);
    until_picture(s, "/state/plays", &alone).await;

    // a pad switched off under Reveal shows what is under it: red High over the Low blue
    start(s, 3, "High").await;
    until_dmx(&wire, RED, BLUE).await;
    accepted(s, json!({"StopStack": {"stack": 3}})).await;
    until_dmx(&wire, BLUE, BLUE).await;
    until_picture(s, "/state/plays", &alone).await;
    // a pad's One time cue stack that reaches its own end leaves nothing too: red over
    // the Low blue for its Hold, then blue, and the pad is off in the picture
    let order = |order| json!({"SetChaseOrder": {"stack": 3, "order": order}});
    accepted(s, order("OneTime")).await;
    let started = command(s, json!({"StartStack": {"stack": 3}})).await;
    assert!(started["Started"]["play"].is_object(), "{started}");
    until_dmx(&wire, RED, BLUE).await;
    until_dmx(&wire, BLUE, BLUE).await;
    until_picture(s, "/state/plays", &alone).await;
    accepted(s, order("Loop")).await;
    // two pads: red on, green on top, green off: red again; red off: blue
    start(s, 3, "High").await;
    until_dmx(&wire, RED, BLUE).await;
    start(s, 2, "High").await;
    until_dmx(&wire, GREEN, BLUE).await;
    accepted(s, json!({"StopStack": {"stack": 2}})).await;
    until_dmx(&wire, RED, BLUE).await;
    accepted(s, json!({"StopStack": {"stack": 3}})).await;
    until_dmx(&wire, BLUE, BLUE).await;

    // a direct grab over a playing High cue stack, released: the cue stack shows again
    let high = start(s, 3, "High").await;
    until_dmx(&wire, RED, BLUE).await;
    grab(
        s,
        json!({"SetColour": {"target": par(1), "red": 65535, "green": 65535, "blue": 65535}}),
    )
    .await;
    until_dmx(&wire, [255, 255, 255], BLUE).await;
    accepted(s, json!({"ReleaseColour": {"target": par(1)}})).await;
    until_dmx(&wire, RED, BLUE).await;
    accepted(s, json!({"ReleaseHold": {"play": high}})).await;
    until_dmx(&wire, BLUE, BLUE).await;

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

// proves: f-programmer
#[tokio::test(flavor = "multi_thread")]
async fn a_grab_holds_until_its_release_on_dmx() {
    let (mut socket, wire) = two_pars().await;
    let s = &mut socket;
    let both = json!({"Group": {"group": "both"}});
    let white = [255, 255, 255];
    let colour = |rgb_of| json!({"Colour": rgb(rgb_of)});
    let low = start(s, 1, "Low").await;
    until_dmx(&wire, BLUE, BLUE).await;

    // a grab stays above a High cue stack started later
    grab(s, set(&par(1), colour(GREEN))).await;
    until_dmx(&wire, GREEN, BLUE).await;
    let high = start(s, 3, "High").await;
    then_shows(s, &wire, GREEN).await;
    // the next move of the hand changes the value: the hand still wins
    grab(s, set(&par(1), colour(white))).await;
    then_shows(s, &wire, white).await;
    accepted(s, json!({"ReleaseHold": {"play": high}})).await;
    until_dmx(&wire, white, BLUE).await;
    grab(s, set(&par(1), colour(RED))).await;
    until_dmx(&wire, RED, BLUE).await;
    // no settings edit lets a hand go (#416): only a release does
    for other_end in ["Stay", "Reveal"] {
        accepted(s, rules(other_end)).await;
        until_picture(s, "/state/rules/other_end", &json!(other_end)).await;
        then_shows(s, &wire, RED).await;
    }
    accepted(s, json!({"ReleaseColour": {"target": par(1)}})).await;
    until_dmx(&wire, BLUE, BLUE).await;

    // a hand stays above a pad: PAR 2's dimmer at 200 by hand; a High pad full
    // on it, then switched off: the hand's 200 all the time, not the Low full
    until_dimmer(&wire, 255).await;
    grab(s, set(&par(2), json!({"Intensity": 200 * 257}))).await;
    until_dimmer(&wire, 200).await;
    then_shows(s, &wire, BLUE).await;
    until_dimmer(&wire, 200).await;
    start(s, 5, "High").await;
    then_shows(s, &wire, BLUE).await;
    until_dimmer(&wire, 200).await;
    accepted(s, json!({"StopStack": {"stack": 5}})).await;
    until_dimmer(&wire, 200).await;
    then_shows(s, &wire, BLUE).await;
    until_dimmer(&wire, 200).await;
    // the hand released: the cue stack's value again
    accepted(
        s,
        json!({"ReleaseProperty": {"target": par(2), "property": "Intensity"}}),
    )
    .await;
    until_dimmer(&wire, 255).await;

    // a grab over a still-playing High cue stack stays until released
    let high = start(s, 3, "High").await;
    until_dmx(&wire, RED, BLUE).await;
    grab(s, set(&par(1), colour(GREEN))).await;
    until_dmx(&wire, GREEN, BLUE).await;
    then_shows(s, &wire, GREEN).await;
    accepted(s, json!({"ReleaseColour": {"target": par(1)}})).await;
    until_dmx(&wire, RED, BLUE).await;

    // the old colour set is a grab too: one-shot, it stays through settings edits
    let old = json!({"SetColour": {"target": par(2), "red": 65535, "green": 0, "blue": 0}});
    grab(s, old).await;
    until_dmx(&wire, RED, RED).await;
    accepted(s, rules("Stay")).await;
    accepted(s, rules("Reveal")).await;
    until_picture(s, "/state/rules/other_end", &json!("Reveal")).await;
    until_dmx(&wire, RED, RED).await;
    // ReleaseProperty: the direct holds of that property go, the High cue stack stays
    let release = |property| json!({"ReleaseProperty": {"target": both, "property": property}});
    accepted(s, release("Colour")).await;
    until_dmx(&wire, RED, BLUE).await;
    // a brightness alone: PAR 2's dimmer takes it, and on PAR 1, which has no dimmer, it scales the red of the High cue stack to dark
    grab(s, set(&both, json!({"Intensity": 0}))).await;
    until_dimmer(&wire, 0).await;
    until_dmx(&wire, DARK, BLUE).await;
    accepted(s, release("Intensity")).await;
    until_dimmer(&wire, 255).await;
    until_dmx(&wire, RED, BLUE).await;
    accepted(s, release("Intensity")).await; // nothing held: a no-op
    accepted(s, json!({"ReleaseHold": {"play": high}})).await;
    until_dmx(&wire, BLUE, BLUE).await;
    let alone = json!([{"play": low, "stack": 1, "priority": "Low", "waits": false}]);
    until_picture(s, "/state/plays", &alone).await;

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// The light of PAR 1 and of PAR 2, each with its colour and its intensity in percent, `ms` after
/// the press, with no script that waits.
fn light_at(ms: u32, one: ([u8; 3], u8), two: ([u8; 3], u8)) -> Value {
    let par = |fixture: u16, (rgb, percent): ([u8; 3], u8)| json!({"fixture": fixture, "rgb": rgb, "percent": percent});
    json!({"ms": ms, "fixtures": [par(1, one), par(2, two)], "scripts": []})
}

/// The next message is the light `at` of the topic `id`, or the test stops.
async fn next_light(previews: &mut Socket, id: u32, at: Value) {
    let light = message(previews).await;
    let wanted = json!({"Light": {"id": id, "at": at}});
    assert!(holds(&light, &wanted), "{light}, not {wanted}");
}

fn topic(id: u32, (stack, cue): (u16, u16), after: &[u32]) -> Value {
    json!({"id": id, "light": {"Cue": {"stack": stack, "cue": cue}}, "at": {"After": after}})
}

/// Watches only `topic`: its light. The light can come before the answer to `Watch`.
async fn watched(previews: &mut Socket, topic: Value) -> Value {
    send(previews, &json!({"Watch": {"topics": [topic]}})).await;
    let first = message(previews).await;
    let light = if first == "Accepted" {
        message(previews).await
    } else {
        assert_eq!(first["Light"]["id"], topic["id"], "Watch {topic}: {first}");
        assert_eq!(message(previews).await, "Accepted", "Watch {topic}");
        first
    };
    assert_eq!(light["Light"]["id"], topic["id"], "{light}");
    light["Light"]["at"].clone()
}

/// Each frame that the adapter got since the last call. The raw channel 8, with the new value `mark`,
/// is in the last frame, so none of them is still on its way.
async fn all_channels(socket: &mut Socket, wire: &Wire, mark: u8) -> Vec<[u8; 512]> {
    accepted(socket, raw(8, mark)).await;
    advance(wire.address, 4 * FRAME_TIME).await;
    wire.until(|c| c[7] == mark).await;
    std::mem::take(&mut *wire.heard.lock().unwrap())
}

/// PAR 1 and PAR 2 in each frame of [`all_channels`].
async fn frames(socket: &mut Socket, wire: &Wire, mark: u8) -> Vec<[u8; 7]> {
    let heard = all_channels(socket, wire, mark).await;
    heard.iter().map(|c| c[..7].try_into().unwrap()).collect()
}

/// Each of `frames` has `bytes`, or the test stops.
fn assert_only(frames: &[[u8; 7]], bytes: [u8; 7]) {
    assert!(frames.iter().all(|frame| *frame == bytes), "{frames:?}");
}

/// Waits until the adapter's last frame has `bytes` on PAR 1 and PAR 2.
async fn until_bytes(wire: &Wire, bytes: [u8; 7]) {
    wire.until(|c| c[..7] == bytes).await;
}

/// A client watches a cue and gets its light, as the press gives it, and no frame changes. A second
/// client has the previews, because `answer` takes a `Light` for a reply.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn a_watched_cue_gives_its_light_and_changes_no_frame() {
    let (mut socket, wire) = two_pars().await;
    let mut previews = connect(wire.address).await;
    let (s, p) = (&mut socket, &mut previews);
    let (nothing, all_red) = ([0; 7], [255, 0, 0, 0, 0, 0, 0]);
    let blue = || json!([light_at(0, (BLUE, 100), (BLUE, 100))]);
    let update =
        json!({"UpdateCue": {"stack": 1, "cue": 1, "target": par(1), "property": "Colour"}});
    let timing = |timing| json!({"SetTiming": {"stack": 1, "timing": timing}});

    // nothing plays: the preview has the light, and the output is dark
    frames(s, &wire, 1).await;
    let preview = watched(p, topic(1, (1, 1), &[0])).await;
    assert!(holds(&preview, &blue()), "{preview}");
    assert_only(&frames(s, &wire, 2).await, nothing);

    // the press gives the light of the preview
    let play = start(s, 1, "Normal").await;
    until_bytes(&wire, [0, 0, 255, 0, 0, 255, 255]).await;
    let alone = json!([{"play": play, "stack": 1, "priority": "Normal", "waits": false}]);
    until_picture(s, "/state/plays", &alone).await;
    send(s, &json!("Lights")).await;
    let shown = answer(s).await["Lights"]["fixtures"].clone();
    assert!(holds(&shown, &blue()[0]["fixtures"]), "{shown}");
    assert_eq!(shown, preview[0]["fixtures"], "the output and the preview");
    accepted(s, json!({"ReleaseHold": {"play": play}})).await;
    until_bytes(&wire, nothing).await;

    // the start, the release and Blackout sent no message: the next one has the new colour
    frames(s, &wire, 3).await;
    accepted(s, json!({"Blackout": {"on": true}})).await;
    grab(s, set(&par(1), json!({"Colour": rgb(GREEN)}))).await;
    accepted(s, update).await;
    next_light(p, 1, json!([light_at(0, (GREEN, 100), (BLUE, 100))])).await;
    accepted(s, json!("Undo")).await;
    next_light(p, 1, blue()).await;
    let preview = watched(p, topic(2, (1, 1), &[0])).await;
    assert!(holds(&preview, &blue()), "in Blackout: {preview}");
    // Blackout holds the channel of `frames` at 0 too, so the frames are read after it
    accepted(s, json!("ReleaseAll")).await;
    accepted(s, json!({"Blackout": {"on": false}})).await;
    assert_only(&frames(s, &wire, 4).await, nothing);
    accepted(s, json!("ReleaseChannels")).await;

    // Cue 2 of cue stack 1: red on PAR 1 with a Fade in of 2 s
    grab(s, set(&par(1), json!({"Colour": rgb(RED)}))).await;
    accepted(s, json!({"RecordCue": {"stack": 1}})).await;
    accepted(
        s,
        json!({"SetFadeIn": {"stack": 1, "cue": 2, "seconds": 2}}),
    )
    .await;
    for (id, of) in [(3, "Cue"), (4, "Chase")] {
        accepted(s, timing(of)).await;
        until_bytes(&wire, nothing).await;
        frames(s, &wire, 2 * id - 1).await;
        let preview = watched(p, topic(id.into(), (1, 2), &[1000, 2000])).await;
        // half of 255 is between 2 bytes
        let half = if preview[0]["fixtures"][0]["rgb"][0] == 127 {
            127
        } else {
            128
        };
        // Cue 2 has the blue of PAR 2 from Cue 1
        let fade = json!([
            light_at(1000, ([half, 0, 0], 50), ([0, 0, half], 50)),
            light_at(2000, (RED, 100), (BLUE, 100)),
        ]);
        assert!(holds(&preview, &fade), "{of} timing: {preview}");
        assert_only(&frames(s, &wire, 2 * id).await, nothing);
        if of == "Cue" {
            let play = start(s, 1, "Normal").await;
            accepted(s, json!({"Go": {"stack": 1}})).await;
            until_bytes(&wire, [255, 0, 0, 0, 0, 255, 255]).await;
            accepted(s, json!({"ReleaseHold": {"play": play}})).await;
        }
    }

    // another cue stack plays: it is not in the preview
    let play = start(s, 3, "High").await;
    until_bytes(&wire, all_red).await;
    frames(s, &wire, 9).await;
    let preview = watched(p, topic(5, (1, 1), &[0])).await;
    assert!(holds(&preview, &blue()), "over a High cue stack: {preview}");
    assert_only(&frames(s, &wire, 10).await, all_red);
    accepted(s, json!({"ReleaseHold": {"play": play}})).await;
    until_bytes(&wire, nothing).await;
    frames(s, &wire, 11).await;

    // a list with a cue that is not there is refused, and topic 5 goes on: the cue goes and comes back
    let list = [topic(6, (1, 1), &[0]), topic(7, (9, 1), &[0])];
    send(p, &json!({"Watch": {"topics": list}})).await;
    assert_eq!(
        message(p).await,
        json!({"Refused": {"reason": {"NoSuchCue": {"stack": 9, "cue": 1}}}})
    );
    accepted(s, json!({"RemoveStack": {"stack": 1}})).await;
    next_light(p, 5, json!([])).await;
    accepted(s, json!("Undo")).await;
    next_light(p, 5, blue()).await;

    // an FX with a script: the preview names it while it has no picture. It waits for a thread, or the
    // thread was fast and says already that there is no such file
    put_fx(s, &wire, 2, &[scripts(&[script(1, "wave.js")])]).await;
    assert_only(&frames(s, &wire, 12).await, nothing);
    let preview = watched(p, topic(8, (2, 1), &[0])).await;
    let shows = &preview[0]["scripts"][0]["shows"];
    let named = json!([{"stack": 2, "cue": 1, "at": 1, "shows": shows}]);
    assert_eq!(preview[0]["scripts"], named, "{preview}");
    assert!(shows == "Waits" || shows["Fault"].is_object(), "{preview}");
    assert_only(&frames(s, &wire, 13).await, nothing);

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// The topic `id` that shows `light` and moves.
fn moving(id: u32, light: &Value) -> Value {
    json!({"id": id, "light": light, "at": "Now"})
}

/// `ms` of the light `at` of a topic that moves.
fn ms_of(at: &Value) -> u32 {
    let ms = at[0]["ms"]
        .as_u64()
        .unwrap_or_else(|| panic!("no ms: {at}"));
    ms.try_into().unwrap()
}

/// Both PARs with `colour` at full, `ms` after the press.
fn both_at(ms: u32, colour: [u8; 3]) -> Value {
    json!([light_at(ms, (colour, 100), (colour, 100))])
}

/// For each of `changes`: lets its number of [`FRAME_TIME`]s pass, one at a time. The next message is
/// then the topic `id` with this colour on both PARs, at a time in this range. The time stands still
/// while the test waits for it. The `ms` of the last one.
async fn next_changes(
    previews: &mut Socket,
    wire: &Wire,
    id: u32,
    changes: &[(u32, [u8; 3], Range<u32>)],
) -> u32 {
    let mut last = 0;
    for (steps, colour, range) in changes {
        for _ in 0..*steps {
            advance(wire.address, FRAME_TIME).await;
        }
        let light = message(previews).await;
        last = ms_of(&light["Light"]["at"]);
        assert!(range.contains(&last), "{light}, not in {range:?}");
        let wanted = json!({"Light": {"id": id, "at": both_at(last, *colour)}});
        assert!(holds(&light, &wanted), "{light}, not {wanted}");
    }
    last
}

/// A client watches the press on a chase of blue and red. Each change of the colour comes at its time,
/// no message comes while the colour stays, and no frame changes.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn a_watched_chase_moves_keeps_its_clock_and_changes_no_frame() {
    let (mut socket, wire) = two_pars().await;
    let mut previews = connect(wire.address).await;
    let (s, p) = (&mut socket, &mut previews);
    let hold =
        |cue: u16, count: f64| json!({"SetHold": {"stack": 1, "cue": cue, "seconds": count}});
    let tempo = |bpm: u16| json!({"SetInternalTempo": {"bpm": bpm}});
    let (press, cue_2) = (
        json!({"Stack": {"stack": 1}}),
        json!({"Cue": {"stack": 1, "cue": 2}}),
    );

    // Cue 1 of cue stack 1 is blue at full on both, and Cue 2 is red
    let both = json!({"Group": {"group": "both"}});
    for value in [json!({"Intensity": 65535}), json!({"Colour": rgb(RED)})] {
        grab(s, set(&both, value)).await;
    }
    accepted(s, json!({"RecordCue": {"stack": 1}})).await;
    for cue in [1, 2] {
        accepted(s, hold(cue, 0.5)).await;
    }
    until_bytes(&wire, [0; 7]).await;
    frames(s, &wire, 1).await;

    // each Hold is 500 ms, and the steps end in the middle of one
    let first = watched(p, moving(1, &press)).await;
    assert!(holds(&first, &both_at(0, BLUE)), "{first}");
    let changes = [
        (30, RED, 500..1000),
        (20, BLUE, 1000..1500),
        (20, RED, 1500..2000),
        (20, BLUE, 2000..2500),
    ];
    next_changes(p, &wire, 1, &changes).await;

    // the cue stack goes, and comes back at the time of its press
    accepted(s, json!({"RemoveStack": {"stack": 1}})).await;
    next_light(p, 1, json!([])).await;
    accepted(s, json!("Undo")).await;
    let last = next_changes(p, &wire, 1, &[(0, BLUE, 2000..2500)]).await;

    // another cue with the same id keeps the clock, and a new id starts at 0
    let same = watched(p, moving(1, &cue_2)).await;
    let ms = ms_of(&same);
    assert!(ms >= last, "{ms} ms after {last} ms");
    assert!(holds(&same, &both_at(ms, RED)), "{same}");
    let new = watched(p, moving(2, &cue_2)).await;
    assert!(holds(&new, &both_at(0, RED)), "{new}");

    // a Hold of 1 beat, which is 500 ms at 120 BPM and 1000 ms at 60 BPM
    accepted(s, json!({"SetTimeUnit": {"stack": 1, "unit": "Beats"}})).await;
    for cue in [1, 2] {
        accepted(s, hold(cue, 1.0)).await;
    }
    accepted(s, tempo(120)).await;
    assert_only(&frames(s, &wire, 2).await, [0; 7]);
    let first = watched(p, moving(3, &press)).await;
    assert!(holds(&first, &both_at(0, BLUE)), "{first}");
    next_changes(p, &wire, 3, &[(30, RED, 500..800)]).await;
    // The new tempo comes 750 to 796 ms after the press, so 1.5 to 1.592 beats after it. Beat 2 is
    // then 1204 to 1250 ms after the press, and each other beat 1000 ms after the one before.
    accepted(s, tempo(60)).await;
    let changes = [
        (24, BLUE, 1200..1400),
        (40, RED, 2200..2400),
        (40, BLUE, 3200..3400),
    ];
    next_changes(p, &wire, 3, &changes).await;
    assert_only(&frames(s, &wire, 3).await, [0; 7]);

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// The first head of fixture 3 in the light `at` is where the first Circle of the engine is after `run`
/// ms at the Speed 100%: 60 degrees of pan wide, 40 degrees of tilt high, and 4 beats of 500 ms for a
/// cycle. It starts at the top and goes to a lower pan.
fn assert_on_circle(at: &Value, run: f64) {
    let angle = 2.0 * PI * run / 2000.0;
    let head = &at[0]["fixtures"][2]["heads"][0];
    for (axis, wanted) in [("pan", -30.0 * angle.sin()), ("tilt", 20.0 * angle.cos())] {
        let found = head[axis].as_f64();
        // `ms` has no fraction, and the pan goes up to 0.094 degrees in 1 ms
        let near = found.is_some_and(|found| (found - wanted).abs() < 0.11);
        assert!(near, "{axis} {found:?}, not {wanted}: {at}");
    }
}

/// A client watches the press on a Circle. The head goes along the path in the preview, and stays where
/// it is at the output.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn a_watched_circle_goes_along_its_path_and_changes_no_frame() {
    let (mut socket, wire) = two_pars().await;
    let mut previews = connect(wire.address).await;
    let (s, p) = (&mut socket, &mut previews);
    let mistral = json!({"Patch": {
        "name": "mover", "maker": "Ayrton", "model": "Mistral",
        "mode": "Standard", "at": {"universe": 1, "address": 101},
    }});
    assert_eq!(
        once_read(s, &mistral).await,
        json!({"Patched": {"fixture": 3}})
    );
    accepted(
        s,
        json!({"SetGroup": {"name": "mover", "members": [par(3)]}}),
    )
    .await;
    // cue stack 7 holds the head at the middle of its travel
    let middle = json!({"Position": {"pan": 0x8000, "tilt": 0x8000}});
    cue(s, &par(3), &[middle]).await;
    // the second layer moves nothing
    let runs = circle(1, 100, 1.0);
    let white = json!({"red": 100, "green": 100, "blue": 100});
    let still = json!({"key": 2, "draws": "Colour", "colours": [white]});
    let on_mover = |layers: [&Value; 2]| {
        let layers = layers.map(Value::clone);
        [fx_row(1, 2, &json!(["Colour"]), &layers)]
    };
    put_fx(s, &wire, 7, &on_mover([&runs, &still])).await;
    accepted(s, json!({"SetInternalTempo": {"bpm": 120}})).await;
    let rest = *all_channels(s, &wire, 1).await.last().unwrap();

    let first = watched(p, moving(1, &json!({"Stack": {"stack": 7}}))).await;
    let mut last = ms_of(&first);
    assert_eq!(last, 0, "{first}");
    assert_on_circle(&first, 0.0);
    // more than 1 cycle, then more than 1 at half the Speed, and the Circle becomes the other layer of its
    // FX in it: it goes on from where it is each time
    let mut slower = None;
    let slow = circle(1, 100, 0.5);
    for step in 0..30 {
        if step == 10 {
            slower = Some(last);
            put_fx(s, &wire, 7, &on_mover([&slow, &still])).await;
        }
        if step == 15 {
            put_fx(s, &wire, 7, &on_mover([&still, &slow])).await;
        }
        advance(wire.address, 9 * FRAME_TIME).await;
        let light = message(p).await;
        assert_eq!(light["Light"]["id"], 1, "{light}");
        let at = &light["Light"]["at"];
        let ms = ms_of(at);
        assert!(ms > last, "{ms} ms after {last} ms");
        assert_on_circle(
            at,
            slower.map_or(ms.into(), |from| f64::from(from + ms) / 2.0),
        );
        last = ms;
    }
    // channel 8 is the mark of `all_channels`
    for frame in all_channels(s, &wire, 2).await {
        assert_eq!((&frame[..7], &frame[8..]), (&rest[..7], &rest[8..]));
    }

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// PAR 1 and PAR 2 in each frame that the adapter got since the last call, once `span` ms passed.
async fn passes(wire: &Wire, span: u64) -> Vec<[u8; 7]> {
    let advanced = advance(wire.address, span).await;
    let count = advanced["outputs"][0]["times"].as_array().unwrap().len();
    heard_until(&wire.heard, |heard| heard.len() >= count);
    let heard = std::mem::take(&mut *wire.heard.lock().unwrap());
    heard.iter().map(|c| c[..7].try_into().unwrap()).collect()
}

/// Starts and ends cue stack 1, 2 and 3, one after the other, and lets a second pass after each command.
/// The frames that the adapter got in each second, with PAR 1 and PAR 2.
async fn seconds(socket: &mut Socket, wire: &Wire) -> Vec<Vec<[u8; 7]>> {
    advance(wire.address, 1000).await;
    until_bytes(wire, [0; 7]).await;
    wire.heard.lock().unwrap().clear();
    let mut seconds = Vec::new();
    for (stack, bytes) in [
        (1, [0, 0, 255, 0, 0, 255, 255]),
        (2, [0, 255, 0, 0, 0, 0, 0]),
        (3, [255, 0, 0, 0, 0, 0, 0]),
    ] {
        let play = start(socket, stack, "Normal").await;
        for (ends, bytes) in [(false, bytes), (true, [0; 7])] {
            if ends {
                accepted(socket, json!({"ReleaseHold": {"play": play}})).await;
            }
            let frames = passes(wire, 1000).await;
            // the frame of the command can still have the bytes before it
            assert_only(&frames[1..], bytes);
            seconds.push(frames);
        }
    }
    seconds
}

/// A client watches 64 topics while cue stacks start and end: 8 of them move, and 1 has a script that
/// never answers. A second client watches and reads nothing. The adapter gets the same frames as with
/// no preview. Each topic with no script has its light, and the one with the script says that there is
/// no answer.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn sixty_four_previews_and_a_script_that_never_answers_change_no_frame() {
    let own = tempfile::tempdir().unwrap();
    // A `fill` ignores each index above the one byte, and no limit of a script ends it. The thread of
    // this script ends with the process of the tests.
    let endless = r#"var bytes = new Uint8Array(1);
        Object.defineProperty(bytes, "length", { value: Number.MAX_SAFE_INTEGER });
        Array.prototype.fill.call(bytes, 0);"#;
    std::fs::write(own.path().join("endless.js"), endless).unwrap();
    let both = json!({"Group": {"group": "both"}});
    let colour = |of| json!({"Colour": rgb(of)});
    let full = json!({"Intensity": 65535});
    let mut runs = Vec::new();
    for watches in [false, true] {
        let folders = FxFolders {
            shipped: None,
            own: Some(own.path().to_path_buf()),
        };
        let (mut socket, wire) = two_pars_with(folders).await;
        let s = &mut socket;

        // cue stack 7 is a chase of blue and red
        cue(s, &both, &[full.clone(), colour(BLUE)]).await;
        for value in [full.clone(), colour(RED)] {
            grab(s, set(&both, value)).await;
        }
        accepted(s, json!({"RecordCue": {"stack": 7}})).await;
        for cue in [1, 2] {
            let hold = json!({"stack": 7, "cue": cue, "seconds": 0.5});
            accepted(s, json!({"SetHold": hold})).await;
        }
        // The stage loads the first 32 scripts that a press can start. Those of the first cue of cue
        // stacks 8 to 11 have no file, so the stage never loads the one of Cue 2 of cue stack 8.
        // Cue stack 7 has the cues 7 and 8, and cue stacks 8 to 11 have the cues 9 to 12.
        for id in 9..=12 {
            cue(s, &both, &[json!({"Intensity": 0})]).await;
            let none: Vec<Value> = (1..=8).map(|key| script(key, "none.js")).collect();
            put_fx(s, &wire, id, &[scripts(&none)]).await;
        }
        grab(s, set(&both, json!({"Intensity": 0}))).await;
        accepted(s, json!({"RecordCue": {"stack": 8}})).await;
        put_fx(s, &wire, 13, &[scripts(&[script(1, "endless.js")])]).await;

        let press = json!({"Stack": {"stack": 7}});
        let mut topics: Vec<Value> = (1..=64)
            .map(|id| match id {
                1..=8 => moving(id, &press),
                9 => topic(id, (8, 2), &[0]),
                _ => topic(id, (still_stack(id), 1), &[0]),
            })
            .collect();
        let mut previews = connect(wire.address).await;
        let mut unread = connect_unread(wire.address).await;
        if watches {
            // its light is larger than the buffers of the connection
            let times: Vec<u32> = (0..20_000).collect();
            send(
                &mut unread,
                &json!({"Watch": {"topics": [topic(1, (1, 1), &times)]}}),
            )
            .await;
            assert_eq!(message(&mut unread).await, "Accepted");
            reply_started(&mut unread).await;
            send(&mut previews, &json!({"Watch": {"topics": topics}})).await;
        }
        runs.push(seconds(s, &wire).await);

        if watches {
            // the light of a new topic comes after those that wait for their turn
            topics.push(topic(65, (1, 1), &[0]));
            send(&mut previews, &json!({"Watch": {"topics": topics}})).await;
            assert_lights(&mut previews, 65).await;
        }
        send(s, &json!("Stop")).await;
        assert_eq!(answer(s).await, json!("Stopping"));
    }
    assert_eq!(runs[0], runs[1], "without and with the previews");
}

/// The cue stack that the still topic `id` shows: 1, 2 or 3.
fn still_stack(id: u32) -> u16 {
    [1, 2, 3][id as usize % 3]
}

/// Reads the lights up to the one of the topic `end`. The topics that move follow the time of their
/// press, topic 9 says at last that its script does not answer, and no topic has no light.
async fn assert_lights(previews: &mut Socket, end: u32) {
    let mut lights = BTreeMap::new();
    while !lights.contains_key(&end) {
        let next = message(previews).await;
        if next != "Accepted" {
            let light = &next["Light"];
            let id = light["id"].as_u64().unwrap_or_else(|| panic!("{next}"));
            lights.insert(id.try_into().unwrap(), light["at"].clone());
        }
    }
    assert!(lights.keys().copied().eq(1..=end), "{:?}", lights.keys());
    for (id, at) in &lights {
        let wanted = match id {
            1..=8 => {
                let ms = ms_of(at);
                both_at(ms, if ms % 1000 < 500 { BLUE } else { RED })
            }
            9 => json!([{"scripts": [{"stack": 8, "cue": 2, "at": 1, "shows": "NoAnswer"}]}]),
            65 => both_at(0, BLUE),
            _ => {
                let (one, two) = match still_stack(*id) {
                    1 => ((BLUE, 100), (BLUE, 100)),
                    2 => ((GREEN, 100), (DARK, 0)),
                    _ => ((RED, 100), (DARK, 0)),
                };
                json!([light_at(0, one, two)])
            }
        };
        assert!(holds(at, &wanted), "topic {id}: {at}, not {wanted}");
    }
}

/// The row of the cue stack `id` in `Things` and in the show file: the settings of a new cue stack,
/// with those of `other` in place of them.
fn thing(id: u32, other: &Value) -> Value {
    let stack = json!({
        "name": format!("Cue stack {id}"),
        "priority": "Normal", "fade_out": 0, "solo_group": null, "order": "Loop",
        "speed": "Normal", "unit": "Seconds", "colour": null, "note": "",
    });
    json!({"id": id, "is": {"Stack": with(stack, other)}})
}

/// `fields` with those of `other` in place of them.
fn with(mut fields: Value, other: &Value) -> Value {
    for (field, value) in other.as_object().unwrap() {
        fields[field] = value.clone();
    }
    fields
}

/// The `cue` of a row of the picture with `parts`: its entries or its channel values.
fn light(parts: &Value) -> Value {
    let none = json!({"entries": [], "fade_in": 0, "hold": 1, "note": ""});
    with(none, parts)
}

/// The values of an entry in [`light`]: a colour, an intensity or both, in percent.
fn values(set: &Value) -> Value {
    let none = json!({
        "intensity": null, "colour": null, "colour_palette": null, "position": null,
        "position_palette": null, "gobos": [null, null, null],
    });
    with(none, set)
}

fn percent([red, green, blue]: [u8; 3]) -> Value {
    let part = |byte: u8| u32::from(byte) * 100 / 255;
    json!({"red": part(red), "green": part(green), "blue": part(blue)})
}

fn on_fixture(id: u32) -> Value {
    json!({"kind": "Fixture", "id": id})
}

fn on_group(id: u32) -> Value {
    json!({"kind": "Group", "id": id})
}

/// The `values` of a cue with the intensity `percent` on `on`.
fn intensity(on: &Value, percent: u8) -> Value {
    json!({"rows": [{"on": [on], "what": {"Amount": {"of": "Intensity", "at": percent}}}]})
}

/// The `values` of a cue with the colour `rgb` on `on`.
fn coloured(on: &Value, rgb: [u8; 3]) -> Value {
    json!({"rows": [{"on": [on], "what": {"Colour": percent(rgb)}}]})
}

/// The `values` of a cue with `colour` at the full intensity on `on`.
fn full(on: &Value, colour: [u8; 3]) -> Value {
    let mut values = intensity(on, 100);
    let colour = coloured(on, colour)["rows"][0].take();
    values["rows"].as_array_mut().unwrap().push(colour);
    values
}

/// The `values` of a cue with `colour` on PAR 1. A colour on a dark light has the full intensity too.
fn on_par_1(colour: [u8; 3]) -> Value {
    if colour == DARK {
        coloured(&on_fixture(1), colour)
    } else {
        full(&on_fixture(1), colour)
    }
}

/// What the picture shows of a cue with `values`: the values by light, where the group "both", the only
/// group here, has the lights of PAR 1 and PAR 2. It shows no FX of the rows.
fn by_light(values_of_cue: &Value) -> Value {
    let mut lights = BTreeMap::<u64, Value>::new();
    let mut channels = Vec::new();
    for row in values_of_cue["rows"].as_array().into_iter().flatten() {
        let (on, what) = (&row["on"][0], &row["what"]);
        let id = on["id"].as_u64().unwrap();
        if let Some(raw) = what.get("Raw") {
            let of = json!({"fixture": id, "count": 1});
            channels.push(with(of, raw));
            continue;
        }
        let own = if on["kind"] == "Group" {
            vec![1, 2]
        } else {
            vec![id]
        };
        for light in own {
            let entry = lights.entry(light).or_insert_with(|| values(&json!({})));
            if let Some(amount) = what.get("Amount") {
                entry["intensity"] = amount["at"].clone();
            } else {
                entry["colour"] = what["Colour"].clone();
            }
        }
    }
    let mut entries: Vec<Value> = Vec::new();
    for (id, values) in lights {
        match entries.last_mut() {
            Some(last) if last["values"] == values => {
                last["count"] = json!(last["count"].as_u64().unwrap() + 1);
            }
            _ => entries.push(json!({"light": id, "count": 1, "values": values})),
        }
    }
    let mut parts = json!({"entries": entries});
    if !channels.is_empty() {
        parts["channels"] = channels.into();
    }
    light(&parts)
}

/// The row `key` of 1 FX with `layers` on the group with the id `group`, as the show has it. Between 2 rows
/// on a light only 1 runs, so what runs together is in the layers of 1 FX.
fn fx_row(key: u32, group: u32, drives: &Value, layers: &[Value]) -> Value {
    let fx = json!({"Own": {"layers": layers, "drives": drives, "white": "Rgb"}});
    let row = json!({"key": key, "on": [on_group(group)], "fx": fx});
    let row: show::FxRow = serde_json::from_value(row).unwrap();
    serde_json::to_value(row).unwrap()
}

/// The layer `key` with the first Circle of the engine, with the size `size` in percent, at `speed`, where 1
/// is 100%.
fn circle(key: u32, size: u8, speed: f64) -> Value {
    let shape = json!({"shape": "Circle", "width": 60, "height": 40, "turn": 0, "spread": 100});
    json!({"key": key, "draws": {"Move": shape}, "level": size, "speed": speed})
}

/// The row `key` with a Circle on the group `both`.
fn ring(key: u32, size: u8) -> Value {
    fx_row(key, 1, &json!([]), &[circle(1, size, 1.0)])
}

/// The layer `key` with the script `file`.
fn script(key: u32, file: &str) -> Value {
    json!({"key": key, "draws": {"Script": file}})
}

/// The row of FX with the scripts `layers` on the group `both`.
fn scripts(layers: &[Value]) -> Value {
    fx_row(1, 1, &json!(["Colour"]), layers)
}

/// Gives the cue with the id `id` the rows of FX `fx` in place of its own. The rest of its values stays.
async fn put_fx(socket: &mut Socket, wire: &Wire, id: u32, fx: &[Value]) {
    let mut reader = connect(wire.address).await;
    send(&mut reader, &json!("Things")).await;
    let mut things = answer(&mut reader).await["Things"]["things"].take();
    let cue = (things.as_array_mut().unwrap().iter_mut())
        .find(|thing| thing["id"] == id && thing["is"].get("Cue").is_some())
        .unwrap();
    let mut values = cue["is"]["Cue"]["values"].take();
    values["fx"] = fx.into();
    done(socket, &change_cues(&[(id, json!({"values": values}))])).await;
}

/// The cue stack `stack` in a cue, as its cues say and in the order Loop.
fn contained(stack: u32) -> Value {
    json!({"stack": stack, "advance": "AsCues", "order": "Loop"})
}

/// The record of a new cue of the cue stack `stack` with these values, and the fields of `other`. `{}` is no
/// value, and the record then has no `values`.
fn cue_of(stack: u32, values: &Value, other: &Value) -> Value {
    let mut new = json!({"stack": stack, "name": "", "fade_in": 0, "hold": 1, "next": "Hold"});
    if *values != json!({}) {
        new["values"] = values.clone();
    }
    with(new, other)
}

/// The cell `cell` of Page 1, with a new button of the cue stack `stack` and the fields of `other`.
fn cell_of(cell: [u16; 2], stack: u32, other: &Value) -> Value {
    let new = json!({
        "page": 1, "cell": cell, "columns": 1, "rows": 1, "stack": stack, "control": null,
        "press": "Hybrid", "held": "AtOnce", "playback": "Button", "start": "Now",
    });
    with(new, other)
}

/// The cue stacks, the cues and the buttons of Page 1 that a show must have, each with its id and its
/// record. The cues of 1 cue stack are in their order.
#[derive(Clone, Default)]
struct Wanted {
    stacks: BTreeMap<u32, Value>,
    cues: Vec<(u32, Value)>,
    cells: BTreeMap<u32, Value>,
}

impl Wanted {
    /// The show of [`two_pars`]: each cue stack has 1 cue and 1 button with the same id.
    fn two_pars() -> Self {
        // an intensity on a dark light stores no white
        let par_2 = |percent| intensity(&on_fixture(2), percent);
        let lights = [
            full(&on_group(1), BLUE),
            on_par_1(GREEN),
            on_par_1(RED),
            on_par_1(DARK),
            par_2(100),
            par_2(0),
        ];
        let mut wanted = Self::default();
        for (id, light) in (1..).zip(lights) {
            wanted.add(id, &json!({}));
            wanted.cues.push((id, cue_of(id, &light, &json!({}))));
            wanted.place(id, [u16::try_from(id).unwrap(), 1], id);
        }
        wanted
    }

    /// The show of [`a_chase`]: the new cues have the ids from 7 on.
    fn a_chase(colours: &[[u8; 3]]) -> Self {
        let mut wanted = Self::two_pars();
        for (id, colour) in (7..).zip(colours) {
            let cue = cue_of(3, &on_par_1(*colour), &json!({}));
            wanted.cues.push((id, cue));
        }
        for (_, cue) in &mut wanted.cues {
            if cue["stack"] == 3 {
                cue["hold"] = json!(2);
            }
        }
        wanted
    }

    /// Adds the cue stack `id` with the settings `other` in place of those of a new one.
    fn add(&mut self, id: u32, other: &Value) {
        let mut row = thing(id, other);
        self.stacks.insert(id, row["is"]["Stack"].take());
    }

    /// Adds the cell `id` with a new button of the cue stack `stack`.
    fn place(&mut self, id: u32, cell: [u16; 2], stack: u32) {
        self.cells.insert(id, cell_of(cell, stack, &json!({})));
    }

    fn at(&self, cue: u32) -> usize {
        let at = self.cues.iter().position(|(id, _)| *id == cue);
        at.unwrap_or_else(|| panic!("no cue {cue}"))
    }

    fn cue(&mut self, id: u32) -> &mut Value {
        let at = self.at(id);
        &mut self.cues[at].1
    }

    /// A copy `id` of the red cue 3, after it. A copy has the name of its contents.
    fn copy_red(&mut self, id: u32) {
        let name = json!({"name": "Red PAR 1", "auto_name": true});
        let red = with(self.cue(3).clone(), &name);
        self.cues.insert(self.at(3) + 1, (id, red));
    }

    /// Takes the cue stack `id` with its cues and its buttons.
    fn remove(&mut self, id: u32) {
        self.stacks.remove(&id);
        self.cues.retain(|(_, cue)| cue["stack"] != id);
        self.cells.retain(|_, cell| cell["stack"] != id);
    }

    /// The `Ref` of each thing and its row: the cue stacks, the cues, the output, Page 1 and its cells.
    fn rows(&self) -> Vec<(Value, Value)> {
        let row =
            |kind: &str, id: u32, is: &Value| (of(kind, id), json!({"id": id, "is": {(kind): is}}));
        let mut cues: Vec<_> = self.cues.iter().collect();
        cues.sort_by_key(|(id, _)| *id);
        let output = json!({
            "name": "DMX USB Pro", "number": 1, "device": {"DmxUsbPro": {"adapter": 1}},
            "universes": [1], "rate": null,
        });
        let page = json!({"name": null, "columns": 8, "rows": 8});
        (self.stacks.iter())
            .map(|(id, is)| row("Stack", *id, is))
            .chain(cues.iter().map(|(id, is)| row("Cue", *id, is)))
            .chain([row("Output", 1, &output), row("Page", 1, &page)])
            .chain((self.cells.iter()).map(|(id, is)| row("Cell", *id, is)))
            .collect()
    }

    fn things(&self) -> Vec<Value> {
        self.rows().into_iter().map(|(_, thing)| thing).collect()
    }

    /// The ids of the cues of each cue stack, in their order.
    fn order(&self) -> Vec<u32> {
        self.by_stack(self.cues.iter().map(|(id, _)| *id).collect())
    }

    /// `cues` with those of 1 cue stack side by side. Their order stays: which cue stack comes first
    /// in the list of all cues says nothing.
    fn by_stack(&self, mut cues: Vec<u32>) -> Vec<u32> {
        cues.sort_by_key(|id| self.cues[self.at(*id)].1["stack"].as_u64());
        cues
    }

    /// `order` of a message or of the show file has all cues in their order.
    fn assert_order(&self, order: &Value) {
        let ids: Result<Vec<u32>, _> = serde_json::from_value(order["Cue"].clone());
        let ids = ids.unwrap_or_else(|_| panic!("no order of the cues: {order}"));
        assert_eq!(self.by_stack(ids), self.order(), "{order}");
        assert_eq!(order.as_object().unwrap().len(), 1, "{order}");
    }

    /// The rows of the cues in the picture: the form of before the things, which the old window reads.
    fn picture(&self) -> Value {
        let row = |id: u32| {
            let cue = &self.cues[self.at(id)].1;
            let stack: u32 = serde_json::from_value(cue["stack"].clone()).unwrap();
            // a cue shows what the cues before it set, with its own values on top
            let tracked = |list: &str| -> Vec<Value> {
                (self.cues[..=self.at(id)].iter())
                    .filter(|(_, each)| each["stack"] == stack)
                    .flat_map(|(_, each)| each["values"][list].as_array().into_iter().flatten())
                    .cloned()
                    .collect()
            };
            let (rows, fx) = (tracked("rows"), tracked("fx"));
            let mut old = with(
                by_light(&json!({"rows": rows})),
                &json!({"fade_in": cue["fade_in"], "hold": cue["hold"], "note": cue["name"]}),
            );
            if let Some(first) = cue["contains"].get(0) {
                old["refers_to"] = first["stack"].clone();
            }
            // a later value on PAR 1 or PAR 2 leaves the value of "both" on the other one only
            let of = |row: &Value| row["what"].as_object().unwrap().keys().next().cloned();
            let whole = (1..).zip(&rows).filter_map(|(next, row)| {
                let replaced = rows[next..].iter().any(|later| of(later) == of(row));
                (!replaced).then_some(row)
            });
            let mut groups: Vec<u64> = (whole.chain(&fx))
                .flat_map(|row| row["on"].as_array().unwrap())
                .filter(|on| on["kind"] == "Group")
                .filter_map(|on| on["id"].as_u64())
                .collect();
            groups.sort_unstable();
            groups.dedup();
            json!({"stack": stack, "name": self.stacks[&stack]["name"], "cue": old, "groups": groups})
        };
        self.order().into_iter().map(row).collect()
    }
}

/// A `Ref`. `id` is an id, or [`new`].
fn of(kind: &str, id: impl Into<Value>) -> Value {
    json!({"kind": kind, "id": id.into()})
}

/// The id of the thing that the edit `Put` with this number made in the same change.
fn new(number: u32) -> Value {
    json!({"New": number})
}

fn put(number: u32, kind: &str, fields: &Value) -> Value {
    json!({"Put": {"new": number, "is": {(kind): fields}}})
}

fn set_of(of: &Value, to: &Value) -> Value {
    json!({"Set": {"of": of, "to": to}})
}

fn order(cue: &Value, before: &Value) -> Value {
    json!({"Order": {"of": cue, "before": before}})
}

fn copy(cue: u32) -> Value {
    json!({"Do": {"Copy": of("Cue", cue)}})
}

fn remove(of: &Value) -> Value {
    json!({"Remove": of})
}

/// The request that makes all of `edits` as 1 change.
fn edits(edits: &[Value]) -> Value {
    json!({"Change": {"edits": edits}})
}

/// The request that sets these fields of these cue stacks as 1 change.
fn change(sets: &[(u32, Value)]) -> Value {
    let set = |(id, to): &(u32, Value)| set_of(&of("Stack", *id), to);
    edits(&sets.iter().map(set).collect::<Vec<_>>())
}

/// The request that sets these fields of these cues as 1 change.
fn change_cues(sets: &[(u32, Value)]) -> Value {
    let set = |(id, to): &(u32, Value)| set_of(&of("Cue", *id), to);
    edits(&sets.iter().map(set).collect::<Vec<_>>())
}

/// Sends `request`, a command or a `Change` that makes the things `made`. It is done, or the test stops.
async fn makes(socket: &mut Socket, request: &Value, made: &[Value]) {
    send(socket, request).await;
    let reply = answer(socket).await;
    if request.get("Change").is_some() {
        assert_eq!(reply, json!({"Made": {"made": made}}), "{request}");
    } else if request["Send"]["command"] == "Record" {
        assert!(reply["Started"]["play"].is_object(), "Record: {reply}");
    } else {
        assert_eq!(reply, json!("Accepted"), "{request}");
    }
}

/// Sends `request`, a command or a `Change` that makes no thing. It is done, or the test stops.
async fn done(socket: &mut Socket, request: &Value) {
    makes(socket, request, &[]).await;
}

/// The next message has these things, which changed. None is gone, and the order of the cues stays.
async fn next_things(client: &mut Socket, show_id: &Value, things: &[Value]) {
    let wanted = json!({"Things": {
        "show_id": show_id, "all": false, "things": things, "order": {}, "removed": [],
    }});
    assert_eq!(message(client).await, wanted);
}

/// The answer to `Things` has all of `now`.
async fn all_things(client: &mut Socket, show_id: &Value, now: &Wanted) {
    send(client, &json!("Things")).await;
    let mut all = answer(client).await["Things"].take();
    let order = all["order"].take();
    let wanted = json!({
        "show_id": show_id, "all": true, "things": now.things(), "order": null, "removed": [],
    });
    assert_eq!(all, wanted);
    if now.cues.is_empty() {
        assert_eq!(order, json!({}));
    } else {
        now.assert_order(&order);
    }
}

/// The next message has what is other in `now` than in `was`, and nothing else. It has the order of the
/// cues only when that is other too.
async fn next_change(client: &mut Socket, show_id: &Value, was: &Wanted, now: &Wanted) {
    let (old, rows) = (was.rows(), now.rows());
    let changed: Vec<_> = (rows.iter())
        .filter(|row| !old.contains(row))
        .map(|(_, thing)| thing)
        .collect();
    let gone: Vec<_> = (old.iter().map(|(of, _)| of))
        .filter(|of| rows.iter().all(|(other, _)| other != *of))
        .collect();
    let mut next = message(client).await["Things"].take();
    let order = next["order"].take();
    let wanted = json!({
        "show_id": show_id, "all": false, "things": changed, "order": null, "removed": gone,
    });
    assert_eq!(next, wanted);
    if was.order() == now.order() {
        assert_eq!(order, json!({}), "the order stays");
    } else {
        now.assert_order(&order);
    }
}

async fn picture(socket: &mut Socket) -> Value {
    send(socket, &json!("Query")).await;
    answer(socket).await["Picture"].take()
}

/// The lists of the picture that show the settings of the cue stacks.
const SETTINGS: [&str; 8] = [
    "priorities",
    "fade_outs",
    "solo_groups",
    "chase_orders",
    "timings",
    "speeds",
    "time_units",
    "colours",
];

/// `Change` sets the priority of a cue stack that runs, as the command does: the light changes with
/// no new press, another client gets only this cue stack, and Undo takes it back. A refused `Change`
/// changes nothing, also when only its second edit is wrong.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn a_change_of_a_cue_stack_gives_its_light_its_record_and_one_step_of_undo() {
    let (mut socket, wire) = two_pars().await;
    let mut client = connect(wire.address).await;
    let (s, c) = (&mut socket, &mut client);
    let show_id = &picture(s).await["show_id"];
    let (same, high) = (json!({}), json!({"priority": "High"}));
    let undo = json!({"Send": {"command": "Undo"}});

    all_things(c, show_id, &Wanted::two_pars()).await;

    // both have the priority Normal, so the later start wins
    start(s, 3, "Normal").await;
    until_dmx(&wire, RED, DARK).await;
    start(s, 1, "Normal").await;
    until_dmx(&wire, BLUE, BLUE).await;

    let command = json!({"Send": {"command": {
        "SetPriorityLevel": {"stack": 3, "priority": "High"},
    }}});
    for request in [change(&[(3, high.clone())]), command] {
        done(s, &request).await;
        until_dmx(&wire, RED, BLUE).await;
        next_things(c, show_id, &[thing(3, &high)]).await;
        let priorities: Vec<Value> = (1..=6)
            .map(|stack| json!({"stack": stack, "priority": if stack == 3 { "High" } else { "Normal" }}))
            .collect();
        assert_eq!(
            picture(s).await["priorities"],
            json!(priorities),
            "{request}"
        );
        done(s, &undo).await;
        until_dmx(&wire, BLUE, BLUE).await;
        next_things(c, show_id, &[thing(3, &same)]).await;
    }

    // 2 edits are 1 change
    let long = json!({"fade_out": 1.5});
    done(s, &change(&[(3, high.clone()), (1, long.clone())])).await;
    until_dmx(&wire, RED, BLUE).await;
    next_things(c, show_id, &[thing(1, &long), thing(3, &high)]).await;

    let low = || (3, json!({"priority": "Low"}));
    let mut of_another_show = change(&[low()]);
    of_another_show["Change"]["show_id"] = json!(show_id.as_u64().unwrap() + 1);
    let before = picture(s).await;
    for (request, reason) in [
        (change(&[(3, json!({"prio": "Low"}))]), "InvalidField"),
        (
            change(&[(3, json!({"priority": "Highest"}))]),
            "InvalidField",
        ),
        (change(&[(3, json!({"fade_out": "x"}))]), "InvalidField"),
        (change(&[(3, json!({"fade_out": -1}))]), "InvalidField"),
        (change(&[(9, json!({"priority": "Low"}))]), "NoSuchStack"),
        // 65536 more than cue stack 3
        (
            change(&[(65539, json!({"priority": "Low"}))]),
            "NoSuchStack",
        ),
        (
            change(&[low(), (1, json!({"fade_out": -1}))]),
            "InvalidField",
        ),
        (of_another_show, "Stale"),
    ] {
        send(s, &request).await;
        let refused = json!({"Refused": {"reason": reason}});
        assert_eq!(answer(s).await, refused, "{request}");
        then_shows(s, &wire, RED).await;
        let after = picture(s).await;
        for list in SETTINGS {
            assert_eq!(after[list], before[list], "{list} after {request}");
        }
    }
    // the refused ones sent no message and made no step
    done(s, &undo).await;
    until_dmx(&wire, BLUE, BLUE).await;
    next_things(c, show_id, &[thing(1, &same), thing(3, &same)]).await;

    // the parts of 1 step, and no solo group
    for group in ["Front", "Back", ""] {
        let mut part = change(&[(3, json!({"solo_group": group}))]);
        part["Change"]["step"] = json!(7);
        done(s, &part).await;
        let group = if group.is_empty() {
            json!(null)
        } else {
            json!(group)
        };
        next_things(c, show_id, &[thing(3, &json!({"solo_group": group}))]).await;
    }
    done(s, &change(&[(3, json!({"solo_group": "Side"}))])).await;
    next_things(c, show_id, &[thing(3, &json!({"solo_group": "Side"}))]).await;
    done(s, &undo).await;
    next_things(c, show_id, &[thing(3, &same)]).await;

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

const YELLOW: [u8; 3] = [255, 255, 0];

/// [`two_pars`] at 120 BPM. Cue stack 3 is a chase of red and `colours` on PAR 1, with 2 s for each.
async fn a_chase(colours: &[[u8; 3]]) -> (Socket, Wire) {
    let (mut socket, wire) = two_pars().await;
    let s = &mut socket;
    for colour in colours {
        grab(s, set(&par(1), json!({"Colour": rgb(*colour)}))).await;
        accepted(s, json!({"RecordCue": {"stack": 3}})).await;
    }
    for cue in 1..=1 + colours.len() {
        accepted(
            s,
            json!({"SetHold": {"stack": 3, "cue": cue, "seconds": 2}}),
        )
        .await;
    }
    accepted(s, json!({"SetInternalTempo": {"bpm": 120}})).await;
    until_bytes(&wire, [0; 7]).await;
    (socket, wire)
}

/// PAR 1 in `frame`: R, G, Y or B, `-` when it is dark, or `/` half way between green and blue.
fn letter(frame: [u8; 7]) -> char {
    match [frame[0], frame[1], frame[2]] {
        RED => 'R',
        GREEN => 'G',
        YELLOW => 'Y',
        BLUE => 'B',
        DARK => '-',
        // 1 frame of a Fade out of 2 s is less than 4 of 255
        [0, 124..=131, 124..=131] => '/',
        _ => '?',
    }
}

/// What the operator sees of a change of the chase while it runs over the blue cue stack 1, 1 letter for
/// each frame that this reads. The change comes 1 s after the press, in the middle of red. The first
/// letter is 0.25 s after it, and the next 7 are 1 s apart. Then cue stack 5 of the solo group "Club"
/// starts, and the last letter is 1 s after the stop of the chase.
async fn film(socket: &mut Socket, wire: &Wire, request: &Value) -> String {
    let last = |frames: Vec<[u8; 7]>| letter(*frames.last().unwrap());
    accepted(socket, json!("ReleaseAll")).await;
    until_bytes(wire, [0; 7]).await;
    command(socket, json!({"StartStack": {"stack": 1}})).await;
    until_dmx(wire, BLUE, BLUE).await;
    command(socket, json!({"StartStack": {"stack": 3}})).await;
    until_dmx(wire, RED, BLUE).await;
    passes(wire, 1000).await;
    done(socket, request).await;
    let mut film = String::new();
    for span in [250, 1000, 1000, 1000, 1000, 1000, 1000, 1000] {
        film.push(last(passes(wire, span).await));
    }
    command(socket, json!({"StartStack": {"stack": 5}})).await;
    film.push(last(passes(wire, 50).await));
    accepted(socket, json!({"StopStack": {"stack": 3}})).await;
    film.push(last(passes(wire, 1000).await));
    film
}

/// Each setting of a cue stack that runs has the same light, record, list in the picture and show file
/// after a `Change` and after its command.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn each_setting_of_a_cue_stack_is_the_same_by_a_change_and_by_its_command() {
    let (mut socket, wire) = a_chase(&[GREEN, YELLOW]).await;
    let mut client = connect(wire.address).await;
    let (s, c) = (&mut socket, &mut client);
    let solo = json!({"solo_group": "Club"});
    accepted(s, json!({"SetSoloGroup": {"stack": 5, "group": "Club"}})).await;
    let file = common::new_folder("settings").join("Club.bossylights");
    send(s, &json!({"SaveShowAs": {"path": file}})).await;
    assert_eq!(answer(s).await, json!("Accepted"));
    let show_id = &picture(s).await["show_id"];
    let same = json!({});
    let all_with = |third: &Value| {
        let mut wanted = Wanted::a_chase(&[GREEN, YELLOW]);
        wanted.add(3, third);
        wanted.add(5, &solo);
        wanted
    };
    let pink = json!({"red": 65535, "green": 0, "blue": 32768});
    // (the field, its value, its command, its row in the picture, the film)
    let settings = [
        (
            ("priority", json!("Low")),
            json!({"SetPriorityLevel": {"stack": 3, "priority": "Low"}}),
            json!({"stack": 3, "priority": "Low"}),
            "BBBBBBBBBB",
        ),
        (
            ("fade_out", json!(2)),
            json!({"SetFadeOut": {"stack": 3, "seconds": 2}}),
            json!({"stack": 3, "seconds": 2}),
            "RGGYYRRGG/",
        ),
        (
            ("solo_group", json!("Club")),
            json!({"SetSoloGroup": {"stack": 3, "group": "Club"}}),
            json!({"stack": 3, "group": "Club"}),
            "RGGYYRRGBB",
        ),
        (
            ("order", json!("PingPong")),
            json!({"SetChaseOrder": {"stack": 3, "order": "PingPong"}}),
            json!({"stack": 3, "order": "PingPong"}),
            "RGGYYGGRRB",
        ),
        // a cue is 1 s now, and red goes on in its middle
        (
            ("speed", json!("Double")),
            json!({"SetSpeed": {"stack": 3, "speed": "Double"}}),
            json!({"stack": 3, "speed": "Double"}),
            "RGYRGYRGGB",
        ),
        // 2 beats are 1 s
        (
            ("unit", json!("Beats")),
            json!({"SetTimeUnit": {"stack": 3, "unit": "Beats"}}),
            json!({"stack": 3, "unit": "Beats"}),
            "RGYRGYRGGB",
        ),
        (
            ("colour", pink.clone()),
            json!({"SetStackColour": {"stack": 3, "colour": pink}}),
            json!({"stack": 3, "colour": pink, "set": true}),
            "RGGYYRRGGB",
        ),
    ];
    all_things(c, show_id, &all_with(&same)).await;
    // the timing is in the cues: `the_timing_of_a_cue_stack_is_the_next_of_each_cue`
    let lists = SETTINGS.into_iter().filter(|list| *list != "timings");
    for (((field, value), command, row, frames), list) in settings.into_iter().zip(lists) {
        let changed = json!({field: value});
        let ways = [
            change(&[(3, changed.clone())]),
            json!({"Send": {"command": command}}),
        ];
        let mut files = Vec::new();
        for request in ways {
            assert_eq!(film(s, &wire, &request).await, frames, "{request}");
            next_things(c, show_id, &[thing(3, &changed)]).await;
            let picture = picture(s).await;
            let mut rows = picture[list].as_array().unwrap().iter();
            assert_eq!(rows.find(|row| row["stack"] == 3), Some(&row), "{request}");
            send(s, &json!("RetrySave")).await;
            assert_eq!(answer(s).await, json!("Accepted"), "{request}");
            files.push(std::fs::read_to_string(&file).unwrap());
            accepted(s, json!("Undo")).await;
            next_things(c, show_id, &[thing(3, &same)]).await;
        }
        let saved: Value = serde_json::from_str(&files[0]).unwrap();
        let wanted = all_with(&changed);
        assert_eq!(saved["things"], json!(wanted.things()), "{field}");
        wanted.assert_order(&saved["order"]);
        assert_eq!(files[0], files[1], "{field}");
    }

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// A chase that runs stays on its cue after a new order, timing or Time unit, and after Undo, and then
/// the next cue comes. The change comes 9 s after the press, in the middle of green. A new round would be
/// at red then: turn 4 of red, green, yellow, green, or 3 full rounds of 3 s. With the timing the full Hold
/// starts at the Undo. 2 chases that change in 1 `Change` both stay on their cues.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn a_chase_that_runs_stays_on_its_cue_after_a_new_order_timing_or_time_unit() {
    let (mut socket, wire) = a_chase(&[GREEN, YELLOW]).await;
    let s = &mut socket;
    let undo = json!({"Send": {"command": "Undo"}});
    for (old, new) in [
        (
            json!({"SetChaseOrder": {"stack": 3, "order": "PingPong"}}),
            change(&[(3, json!({"order": "PingPong"}))]),
        ),
        (
            json!({"SetTiming": {"stack": 3, "timing": "Cue"}}),
            change_cues(&[3, 7, 8].map(|cue| (cue, json!({"next": "Go"})))),
        ),
        (
            json!({"SetTimeUnit": {"stack": 3, "unit": "Beats"}}),
            change(&[(3, json!({"unit": "Beats"}))]),
        ),
    ] {
        for request in [json!({"Send": {"command": old}}), new] {
            let started = command(s, json!({"StartStack": {"stack": 3}})).await;
            until_dmx(&wire, RED, DARK).await;
            let last = *passes(&wire, 9000).await.last().unwrap();
            assert_eq!(letter(last), 'G', "9 s after the press");
            // the letter of each frame from the change on, 1 time for each colour in a row
            let mut shown = Vec::new();
            for (request, span) in [(&request, 100), (&undo, 2500)] {
                done(s, request).await;
                shown.extend(passes(&wire, span).await.into_iter().map(letter));
            }
            shown.dedup();
            assert_eq!(shown, ['G', 'Y'], "{request}, then Undo");
            accepted(
                s,
                json!({"ReleaseHold": {"play": started["Started"]["play"]}}),
            )
            .await;
            until_bytes(&wire, [0; 7]).await;
        }
    }

    // a cue stack that waits on green, and goes on to yellow after the change: its Undo stays on yellow
    let timing = |timing| json!({"SetTiming": {"stack": 3, "timing": timing}});
    accepted(s, timing("Cue")).await;
    let started = command(s, json!({"StartStack": {"stack": 3}})).await;
    until_dmx(&wire, RED, DARK).await;
    command(s, json!({"Go": {"stack": 3}})).await;
    until_dmx(&wire, GREEN, DARK).await;
    accepted(s, timing("Chase")).await;
    until_dmx(&wire, YELLOW, DARK).await;
    passes(&wire, 100).await;
    done(s, &undo).await;
    let mut shown: Vec<_> = (passes(&wire, 2500).await.into_iter())
        .map(letter)
        .collect();
    shown.dedup();
    assert_eq!(shown, ['Y'], "Undo of Chase");
    accepted(
        s,
        json!({"ReleaseHold": {"play": started["Started"]["play"]}}),
    )
    .await;
    accepted(s, json!("Undo")).await;
    until_bytes(&wire, [0; 7]).await;

    // cue stack 5 is a chase of full, dark and half on PAR 2
    for intensity in [0, 128 * 257] {
        grab(s, set(&par(2), json!({"Intensity": intensity}))).await;
        accepted(s, json!({"RecordCue": {"stack": 5}})).await;
    }
    for cue in 1..=3 {
        let hold = json!({"SetHold": {"stack": 5, "cue": cue, "seconds": 2}});
        accepted(s, hold).await;
    }
    until_bytes(&wire, [0; 7]).await;
    for stack in [3, 5] {
        command(s, json!({"StartStack": {"stack": stack}})).await;
    }
    // Cue 1 of cue stack 5 has the white that the intensity gave PAR 2
    until_dmx(&wire, RED, [255; 3]).await;
    let last = *passes(&wire, 9000).await.last().unwrap();
    assert_eq!((letter(last), last[6]), ('G', 0), "9 s after the press");
    let ping_pong = || json!({"order": "PingPong"});
    let both = change(&[(3, ping_pong()), (5, ping_pong())]);
    let (mut colours, mut dimmer) = (Vec::new(), Vec::new());
    for (request, span) in [(&both, 100), (&undo, 1500)] {
        done(s, request).await;
        let frames = passes(&wire, span).await;
        colours.extend(frames.iter().copied().map(letter));
        dimmer.extend(frames.iter().map(|frame| frame[6]));
    }
    colours.dedup();
    dimmer.dedup();
    assert_eq!(colours, ['G', 'Y'], "PAR 1: {both}, then Undo");
    assert_eq!(dimmer, [0, 128], "PAR 2: {both}, then Undo");

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// The colour of PAR 1 for each of `count` cues of 2 s, 1 letter for each. The first is 0.25 s from now.
async fn next_cues(wire: &Wire, count: usize) -> String {
    let mut film = String::new();
    for span in [250].into_iter().chain([2000; 8]).take(count) {
        film.push(letter(*passes(wire, span).await.last().unwrap()));
    }
    film
}

/// A chase of red, green, red and yellow shows its second red, 5 s after the press, while the cues around
/// it change. The light stays red, and the next cue is the one after the second red in the new order. So
/// it is after Undo. A play that counts places shows another colour: the place of the second red then
/// has another cue.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn a_chase_that_runs_stays_on_its_cue_when_the_cues_around_it_change() {
    let colours = [GREEN, RED, YELLOW];
    let (mut socket, wire) = a_chase(&colours).await;
    let mut client = connect(wire.address).await;
    let (s, c) = (&mut socket, &mut client);
    let show_id = &picture(s).await["show_id"];
    let undo = json!({"Send": {"command": "Undo"}});
    let base = Wanted::a_chase(&colours);
    let blue = || cue_of(3, &on_par_1(BLUE), &json!({"hold": 2}));
    all_things(c, show_id, &base).await;

    // the id of the next new cue
    let mut next = 10;
    // (the edits, the command that does the same, the show after them, the cues from then on, the cues
    // from Undo on). The first red has the id 3, then green 7, red 8 and yellow 9.
    type Case = (
        Vec<Value>,
        Option<Value>,
        fn(&mut Wanted, (u32, Value)),
        [&'static str; 2],
    );
    let cases: [Case; 5] = [
        (
            vec![order(&of("Cue", 3), &json!(null))],
            None,
            |show, _| {
                let red = show.cues.remove(show.at(3));
                show.cues.push(red);
            },
            ["RYRGR", "RYRG"],
        ),
        (
            vec![remove(&of("Cue", 3))],
            None,
            |show, _| {
                show.cues.remove(show.at(3));
            },
            ["RYGRY", "YRGR"],
        ),
        (
            vec![copy(3)],
            None,
            |show, (id, _)| {
                show.copy_red(id);
            },
            ["RYRRG", "GRYR"],
        ),
        (
            vec![
                put(1, "Cue", &blue()),
                order(&of("Cue", new(1)), &of("Cue", 3)),
            ],
            None,
            |show, cue| show.cues.insert(show.at(3), cue),
            ["RYBRG", "GRYR"],
        ),
        // the first red is 4 s now
        (
            vec![set_of(&of("Cue", 3), &json!({"hold": 4}))],
            Some(json!({"SetHold": {"stack": 3, "cue": 1, "seconds": 4}})),
            |show, _| show.cue(3)["hold"] = json!(4),
            ["RYRRG", "GRYR"],
        ),
    ];
    for (parts, old, change, [after, undone]) in cases {
        let old = old.map(|command| json!({"Send": {"command": command}}));
        for request in [Some(edits(&parts)), old].into_iter().flatten() {
            let mut now = base.clone();
            change(&mut now, (next, blue()));
            let made = if now.cues.len() > base.cues.len() {
                next += 1;
                vec![of("Cue", next - 1)]
            } else {
                vec![]
            };
            let started = command(s, json!({"StartStack": {"stack": 3}})).await;
            until_dmx(&wire, RED, DARK).await;
            let last = *passes(&wire, 5000).await.last().unwrap();
            assert_eq!(letter(last), 'R', "5 s after the press");

            makes(s, &request, &made).await;
            assert_eq!(next_cues(&wire, 5).await, after, "{request}");
            next_change(c, show_id, &base, &now).await;
            assert_eq!(picture(s).await["cues"], now.picture(), "{request}");
            done(s, &undo).await;
            assert_eq!(next_cues(&wire, 4).await, undone, "Undo of {request}");
            next_change(c, show_id, &now, &base).await;
            assert_eq!(picture(s).await["cues"], base.picture(), "{request}");

            let release = json!({"ReleaseHold": {"play": started["Started"]["play"]}});
            accepted(s, release).await;
            until_bytes(&wire, [0; 7]).await;
        }
    }

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// 1 `Change` makes a cue stack with 2 cues, which names each new thing by the number of its `Put`. It
/// plays, and 1 Undo takes all of it back. No later thing gets an id of these.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn one_change_makes_a_cue_stack_with_its_cues_and_no_id_comes_again() {
    let (mut socket, wire) = two_pars().await;
    let mut client = connect(wire.address).await;
    let (s, c) = (&mut socket, &mut client);
    let show_id = &picture(s).await["show_id"];
    let base = Wanted::two_pars();
    all_things(c, show_id, &base).await;

    // red goes before green, and the new cue stack gets its priority after its cues
    let request = edits(&[
        put(1, "Stack", &json!({})),
        put(
            2,
            "Cue",
            &json!({"stack": new(1), "values": on_par_1(GREEN), "next": "Hold"}),
        ),
        put(
            3,
            "Cue",
            &json!({"stack": new(1), "name": "Start", "values": on_par_1(RED)}),
        ),
        order(&of("Cue", new(3)), &of("Cue", new(2))),
        set_of(&of("Stack", new(1)), &json!({"priority": "High"})),
    ]);
    let made = [of("Stack", 7), of("Cue", 7), of("Cue", 8)];
    makes(s, &request, &made).await;
    let mut now = base.clone();
    now.add(7, &json!({"priority": "High"}));
    let start = cue_of(7, &on_par_1(RED), &json!({"name": "Start"}));
    let green = cue_of(7, &on_par_1(GREEN), &json!({}));
    now.cues.extend([(8, start), (7, green)]);
    next_change(c, show_id, &base, &now).await;
    assert_eq!(picture(s).await["cues"], now.picture());
    let play = json!({"StartStack": {"stack": 7}});
    let started = command(s, play.clone()).await;
    for colour in [RED, GREEN, RED] {
        until_dmx(&wire, colour, DARK).await;
    }
    let release = json!({"ReleaseHold": {"play": started["Started"]["play"]}});
    accepted(s, release).await;
    until_bytes(&wire, [0; 7]).await;

    accepted(s, json!("Undo")).await;
    next_change(c, show_id, &now, &base).await;
    assert_eq!(picture(s).await["cues"], base.picture());
    let gone = json!({"Refused": {"reason": "NoSuchStack"}});
    assert_eq!(command(s, play).await, gone);

    // the same change again, with a name, and then Record
    let own = [
        put(1, "Stack", &json!({"name": "Own"})),
        put(2, "Cue", &json!({"stack": new(1)})),
    ];
    makes(s, &edits(&own), &[of("Stack", 8), of("Cue", 9)]).await;
    let mut with_own = base.clone();
    with_own.add(8, &json!({"name": "Own"}));
    with_own
        .cues
        .push((9, cue_of(8, &json!({}), &json!({"next": "Go"}))));
    next_change(c, show_id, &base, &with_own).await;
    cue(s, &par(1), &[json!({"Colour": rgb(YELLOW)})]).await;
    // the id is new, and the name is the first one that no cue stack has
    let mut recorded = with_own.clone();
    recorded.add(9, &json!({"name": "Cue stack 7"}));
    let yellow = cue_of(9, &on_par_1(YELLOW), &json!({}));
    recorded.cues.push((10, yellow));
    recorded.place(7, [7, 1], 9);
    next_change(c, show_id, &with_own, &recorded).await;

    // a cue stack takes its cues with it
    done(s, &edits(&[remove(&of("Stack", 8))])).await;
    let mut rest = recorded.clone();
    rest.remove(8);
    next_change(c, show_id, &recorded, &rest).await;
    let all: Vec<_> = (rest.stacks.keys())
        .map(|stack| remove(&of("Stack", *stack)))
        .collect();
    done(s, &edits(&all)).await;
    assert_eq!(picture(s).await["cues"], json!([]));
    let mut late = connect(wire.address).await;
    all_things(&mut late, show_id, &Wanted::default()).await;

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// Each change of a cue gives the record of the cue and the rows of the picture, and a command and the
/// edits of a `Change` that do the same give the same. 1 Undo takes each one back.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn each_change_of_a_cue_gives_its_record_and_the_rows_of_the_picture() {
    let (mut socket, wire) = a_chase(&[GREEN]).await;
    let mut client = connect(wire.address).await;
    let (s, c) = (&mut socket, &mut client);
    let show_id = &picture(s).await["show_id"];
    let circles = [ring(1, 50), ring(2, 100)];
    put_fx(s, &wire, 2, &circles).await;
    grab(s, set(&par(1), json!({"Colour": rgb(YELLOW)}))).await;
    // the first cue of cue stack 3 has the id 3, and the second one 7
    let mut base = Wanted::a_chase(&[GREEN]);
    base.cue(2)["values"]["fx"] = json!(circles);
    all_things(c, show_id, &base).await;

    let yellow = || on_par_1(YELLOW);
    let to = |cue: u32, to: Value| vec![set_of(&of("Cue", cue), &to)];
    // (the command, the edits that do the same, the show after them). A new cue stack, a new cue and a
    // new cell have these 3 ids.
    type Case = (Value, Vec<Value>, fn(&mut Wanted, [u32; 3]));
    let cases: [Case; 17] = [
        (
            json!({"RecordCue": {"stack": 3}}),
            vec![put(1, "Cue", &json!({"stack": 3, "values": yellow()}))],
            |show, [_, id, _]| {
                let yellow = cue_of(3, &on_par_1(YELLOW), &json!({}));
                show.cues.push((id, yellow));
            },
        ),
        (json!(null), vec![copy(3)], |show, [_, id, _]| {
            show.copy_red(id);
        }),
        (
            json!(null),
            vec![put(
                1,
                "Cue",
                &json!({"stack": 3, "contains": [contained(5)]}),
            )],
            |show, [_, id, _]| {
                let refers = cue_of(3, &json!({}), &json!({"contains": [contained(5)]}));
                show.cues.push((id, refers));
            },
        ),
        (json!(null), vec![remove(&of("Cue", 3))], |show, _| {
            show.cues.remove(show.at(3));
        }),
        (
            json!(null),
            vec![order(&of("Cue", 7), &of("Cue", 3))],
            |show, _| {
                let green = show.cues.remove(show.at(7));
                show.cues.insert(show.at(3), green);
            },
        ),
        (
            json!({"SetFadeIn": {"stack": 3, "cue": 2, "seconds": 1.5}}),
            to(7, json!({"fade_in": 1.5})),
            |show, _| show.cue(7)["fade_in"] = json!(1.5),
        ),
        (
            json!({"SetHold": {"stack": 3, "cue": 2, "seconds": 2.5}}),
            to(7, json!({"hold": 2.5})),
            |show, _| show.cue(7)["hold"] = json!(2.5),
        ),
        (json!(null), to(7, json!({"name": "Drop"})), |show, _| {
            show.cue(7)["name"] = json!("Drop")
        }),
        (
            json!({"UpdateCue": {"stack": 3, "cue": 2, "target": par(1), "property": "Colour"}}),
            to(7, json!({"values": yellow()})),
            |show, _| show.cue(7)["values"] = on_par_1(YELLOW),
        ),
        (
            json!(null),
            to(
                3,
                json!({"values": with(on_par_1(RED), &json!({"fx": [ring(1, 100)]}))}),
            ),
            |show, _| show.cue(3)["values"]["fx"] = json!([ring(1, 100)]),
        ),
        (
            json!({"SetName": {"stack": 3, "name": "Front"}}),
            vec![set_of(&of("Stack", 3), &json!({"name": "Front"}))],
            |show, _| show.stacks.get_mut(&3).unwrap()["name"] = json!("Front"),
        ),
        (json!("Record"), vec![], |show, [stack, id, cell]| {
            show.add(stack, &json!({"name": "Cue stack 7"}));
            show.place(cell, [7, 1], stack);
            let yellow = cue_of(stack, &on_par_1(YELLOW), &json!({}));
            show.cues.push((id, yellow));
        }),
        (
            json!(null),
            vec![
                put(1, "Stack", &json!({"name": "Mine"})),
                put(2, "Cue", &json!({"stack": new(1)})),
                put(
                    3,
                    "Cell",
                    &json!({"page": 1, "cell": [1, 3], "stack": new(1)}),
                ),
            ],
            |show, [stack, id, cell]| {
                show.add(stack, &json!({"name": "Mine"}));
                show.place(cell, [1, 3], stack);
                let dark = cue_of(stack, &json!({}), &json!({"next": "Go"}));
                show.cues.push((id, dark));
            },
        ),
        (
            json!({"RemoveStack": {"stack": 3}}),
            vec![remove(&of("Stack", 3))],
            |show, _| show.remove(3),
        ),
        // the cues name the group by its id, so a rename changes no record of them
        (
            json!({"RenameGroup": {"from": "both", "to": "PARs"}}),
            vec![],
            |_, _| {},
        ),
        // green goes to the end of cue stack 1
        (json!(null), to(7, json!({"stack": 1})), |show, _| {
            show.cue(7)["stack"] = json!(1);
        }),
        (
            json!({"UpdateCueChannels": {"stack": 3, "cue": 2, "fixture": 1, "channels": [[1, 1]]}}),
            vec![],
            |show, _| {
                let nine = json!({"Raw": {"channel": 1, "value": 9}});
                let rows = show.cue(7)["values"]["rows"].as_array_mut().unwrap();
                rows.push(json!({"on": [on_fixture(1)], "what": nine}));
            },
        ),
    ];
    let mut ids = [7, 8, 7];
    for (old, parts, change) in cases {
        if old.get("UpdateCueChannels").is_some() {
            accepted(s, raw(1, 9)).await;
        }
        let old = (!old.is_null()).then(|| json!({"Send": {"command": old}}));
        let parts = (!parts.is_empty()).then(|| edits(&parts));
        for request in [old, parts].into_iter().flatten() {
            let mut now = base.clone();
            change(&mut now, ids);
            let mut made = Vec::new();
            if now.stacks.contains_key(&ids[0]) {
                made.push(of("Stack", ids[0]));
                ids[0] += 1;
            }
            if now.cues.iter().any(|(id, _)| *id == ids[1]) {
                made.push(of("Cue", ids[1]));
                ids[1] += 1;
            }
            if now.cells.contains_key(&ids[2]) {
                made.push(of("Cell", ids[2]));
                ids[2] += 1;
            }
            makes(s, &request, &made).await;
            // a change of no record sends no message: a new client reads that all of them are as before
            let same = (now.rows(), now.order()) == (base.rows(), base.order());
            if same {
                all_things(&mut connect(wire.address).await, show_id, &now).await;
            } else {
                next_change(c, show_id, &base, &now).await;
            }
            assert_eq!(picture(s).await["cues"], now.picture(), "{request}");
            // after a Record the programmer holds its values again
            let undone = command(s, json!("Undo")).await;
            assert!(undone.get("Refused").is_none(), "{request}: {undone}");
            if !same {
                next_change(c, show_id, &now, &base).await;
            }
            assert_eq!(picture(s).await["cues"], base.picture(), "{request}");
        }
    }

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// A `Change` of a cue that is refused changes no cue, no light and no step of Undo, also when only its
/// last edit is wrong.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn a_change_of_a_cue_that_is_refused_changes_nothing() {
    let (mut socket, wire) = two_pars().await;
    let mut client = connect(wire.address).await;
    let (s, c) = (&mut socket, &mut client);
    let show_id = &picture(s).await["show_id"];
    // cue stack 3 is red and green, and the second cue of cue stack 2 plays cue stack 4
    grab(s, set(&par(1), json!({"Colour": rgb(GREEN)}))).await;
    accepted(s, json!({"RecordCue": {"stack": 3}})).await;
    let refers = put(1, "Cue", &json!({"stack": 2, "contains": [contained(4)]}));
    makes(s, &edits(&[refers]), &[of("Cue", 8)]).await;
    accepted(s, json!({"SetTiming": {"stack": 3, "timing": "Cue"}})).await;
    let mut base = Wanted::two_pars();
    base.cue(3)["next"] = json!("Go");
    let green = cue_of(3, &on_par_1(GREEN), &json!({"next": "Go"}));
    let refers = cue_of(2, &json!({}), &json!({"contains": [contained(4)]}));
    base.cues.extend([(7, green), (8, refers)]);
    all_things(c, show_id, &base).await;
    for stack in [1, 3] {
        start(s, stack, "Normal").await;
    }
    until_dmx(&wire, RED, BLUE).await;

    // Lock refuses a removal, and no other edit of a cue
    accepted(s, json!({"LockExecute": {"on": true}})).await;
    let cue = |id: u32| of("Cue", id);
    done(s, &edits(&[order(&cue(7), &cue(3))])).await;
    let mut now = base.clone();
    let green = now.cues.remove(now.at(7));
    now.cues.insert(now.at(3), green);
    next_change(c, show_id, &base, &now).await;

    let name = || set_of(&cue(3), &json!({"name": "Drop"}));
    let new_cue = |fields: Value| vec![put(1, "Cue", &fields)];
    let red = || on_par_1(RED);
    // values that have this field of the cue too
    let own = |field: &str, value: Value| {
        new_cue(json!({"stack": 3, "values": with(red(), &json!({(field): value}))}))
    };
    let stack = |id: u32| of("Stack", id);
    let page =
        |new: u32, name: &str| put(new, "Page", &json!({"name": name, "columns": 8, "rows": 8}));
    let set_cue = |id: u32, to: Value| vec![set_of(&cue(id), &to)];
    let locked = [
        (vec![remove(&cue(7))], json!("Locked")),
        (vec![remove(&stack(5))], json!("Locked")),
        (vec![name(), remove(&cue(7))], json!("Locked")),
    ];
    let refused = [
        // a cue has a cue stack, and only fields that fit
        (new_cue(json!({"values": red()})), json!("InvalidField")),
        (
            new_cue(json!({"stack": 3, "note": "Drop"})),
            json!("InvalidField"),
        ),
        (set_cue(3, json!({"hold": -1})), json!("InvalidField")),
        (set_cue(3, json!({"hold": "x"})), json!("InvalidField")),
        (set_cue(3, json!({"next": "Cue"})), json!("InvalidField")),
        // the cues of a cue stack have its timing
        (
            vec![set_of(&stack(3), &json!({"timing": "Cue"}))],
            json!("InvalidField"),
        ),
        (set_cue(3, json!({"stack": null})), json!("InvalidField")),
        // the times, the name and the reference are fields of the cue, and not of its values
        (own("fade_in", json!(2)), json!("InvalidField")),
        (own("hold", json!(2)), json!("InvalidField")),
        (own("note", json!("Drop")), json!("InvalidField")),
        (own("next", json!("Go")), json!("InvalidField")),
        (own("refers_to", json!(4)), json!("InvalidField")),
        // a cue contains a cue stack 1 time
        (
            set_cue(3, json!({"contains": [contained(4), contained(4)]})),
            json!("InvalidField"),
        ),
        // things that are not there
        (set_cue(99, json!({"hold": 2})), json!("NotInShow")),
        (vec![remove(&cue(99))], json!("NotInShow")),
        (vec![copy(99)], json!("NotInShow")),
        (vec![order(&cue(99), &json!(null))], json!("NotInShow")),
        (vec![order(&cue(3), &cue(99))], json!("NotInShow")),
        (new_cue(json!({"stack": new(5)})), json!("NotInShow")),
        (
            vec![name(), set_of(&of("Cue", new(5)), &json!({"name": "Drop"}))],
            json!("NotInShow"),
        ),
        (new_cue(json!({"stack": 9})), json!("NoSuchStack")),
        (
            new_cue(json!({"stack": 3, "contains": [contained(9)]})),
            json!("NoSuchStack"),
        ),
        (vec![remove(&stack(9))], json!("NoSuchStack")),
        // a cue goes only before a cue of its own cue stack
        (vec![order(&cue(3), &cue(1))], json!("InvalidField")),
        // the rules of the whole show, at the end of the change
        (vec![put(1, "Stack", &json!({}))], json!("LastCue")),
        (vec![remove(&cue(1))], json!("LastCue")),
        (vec![remove(&cue(3)), remove(&cue(7))], json!("LastCue")),
        (set_cue(1, json!({"stack": 3})), json!("LastCue")),
        (
            vec![
                put(1, "Stack", &json!({"name": "Cue stack 3"})),
                put(2, "Cue", &json!({"stack": new(1)})),
            ],
            json!("InvalidStackName"),
        ),
        (
            vec![set_of(&stack(1), &json!({"name": "Cue stack 3"}))],
            json!("InvalidStackName"),
        ),
        (
            vec![set_of(&stack(1), &json!({"name": "cue STACK 3"}))],
            json!("InvalidStackName"),
        ),
        (
            vec![page(1, "Strobes"), page(2, "STROBES")],
            json!("InvalidPageName"),
        ),
        (vec![page(1, "page 1")], json!("InvalidPageName")),
        (
            new_cue(json!({"stack": 4, "contains": [contained(2)]})),
            json!("StackCycle"),
        ),
        (
            new_cue(json!({"stack": 4, "contains": [contained(4)]})),
            json!("StackCycle"),
        ),
        (vec![remove(&stack(4))], json!({"StackInUse": {"stack": 2}})),
        // the edits before the wrong one are not done
        (
            vec![
                name(),
                put(1, "Cue", &json!({"stack": 3, "values": red()})),
                remove(&cue(1)),
            ],
            json!("LastCue"),
        ),
    ];
    let before = picture(s).await;
    let unlock = locked.len();
    for (at, (parts, reason)) in locked.into_iter().chain(refused).enumerate() {
        if at == unlock {
            accepted(s, json!({"LockExecute": {"on": false}})).await;
        }
        send(s, &edits(&parts)).await;
        let refused = json!({"Refused": {"reason": reason}});
        let what = json!(parts.iter().take(3).collect::<Vec<_>>());
        assert_eq!(answer(s).await, refused, "{what}");
        then_shows(s, &wire, RED).await;
        let after = picture(s).await;
        // cue 8, with the cue stack in it, has the intensity of the cue before it
        let mut cues = now.picture();
        let at = now.order().iter().position(|id| *id == 8).unwrap();
        let tracked = values(&json!({"intensity": 100}));
        cues[at]["cue"]["entries"] = json!([{"light": 1, "count": 1, "values": tracked}]);
        assert_eq!(after["cues"], cues, "{what}");
        for list in SETTINGS {
            assert_eq!(after[list], before[list], "{list} after {what}");
        }
    }
    // the refused ones sent no message and made no step
    accepted(s, json!("Undo")).await;
    next_change(c, show_id, &now, &base).await;
    then_shows(s, &wire, RED).await;

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// 1 cue stack has 5 buttons, each with its own settings, and 2 hands press them: each step goes from the
/// press to the bytes of PAR 1. Then a page goes with its button while the cue stack plays, and Undo brings
/// it back with its mappings. A refused `Change` of the pages changes nothing, also when only 1 edit is wrong.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn each_button_of_a_cue_stack_plays_it_in_its_own_way() {
    let (mut socket, wire) = two_pars().await;
    let mut client = connect(wire.address).await;
    let (s, c) = (&mut socket, &mut client);
    let show_id = &picture(s).await["show_id"];
    let red = [json!({"Intensity": 65535}), json!({"Colour": rgb(RED)})];
    cue(s, &par(1), &red).await;
    let mut base = Wanted::two_pars();
    let red = on_par_1(RED);
    base.add(7, &json!({}));
    base.cues.push((7, cue_of(7, &red, &json!({}))));
    base.place(7, [7, 1], 7);
    all_things(c, show_id, &base).await;

    // a button with no place goes to the first free one: the last of row 1, then row 2, then after a wide one
    let cell = |id: u32| of("Cell", id);
    let button =
        |number: u32, fields: Value| put(number, "Cell", &with(json!({"stack": 7}), &fields));
    let (fader, toggle) = (
        json!({"playback": "Fader"}),
        json!({"cell": [2, 2], "columns": 2, "press": "Toggle"}),
    );
    let request = edits(&[
        set_of(&cell(7), &json!({"press": "Flash"})),
        button(1, json!({"press": "Flash"})),
        button(2, with(json!({"page": 1}), &fader)),
        button(3, with(json!({"page": 1}), &toggle)),
        button(4, json!({"press": "Hybrid"})),
    ]);
    makes(s, &request, &[8, 9, 10, 11].map(cell)).await;
    let mut now = base.clone();
    for (id, at, other) in [
        (7, [7, 1], json!({"press": "Flash"})),
        (8, [8, 1], json!({"press": "Flash"})),
        (9, [1, 2], fader),
        (10, [2, 2], toggle),
        (11, [4, 2], json!({})),
    ] {
        now.cells.insert(id, cell_of(at, 7, &other));
    }
    next_change(c, show_id, &base, &now).await;

    let press = |cell: u32| json!({"PressCell": {"cell": cell}});
    let release = |cell: u32| json!({"ReleaseCell": {"cell": cell}});
    let level = |level: u8| json!({"SetFader": {"stack": 7, "level": level}});
    // (case, the steps: the hand, its command, the red of PAR 1 after it)
    let cases = [
        (
            "Flash from dark",
            vec![(0, press(7), 255), (0, release(7), 0)],
        ),
        (
            "Flash over the fader",
            vec![
                (0, level(128), 128),
                (0, press(7), 255),
                (0, release(7), 0),
                (0, level(128), 128),
                (0, press(8), 255),
                (1, press(7), 255),
                (0, release(8), 255),
                (1, release(7), 0),
            ],
        ),
        (
            "the fader takes it over while a Flash has it on",
            vec![
                (0, press(7), 255),
                (1, level(128), 128),
                (0, release(7), 128),
                (0, level(0), 0),
            ],
        ),
        (
            "Flash after Toggle",
            vec![
                (1, press(10), 255),
                (1, release(10), 255),
                (0, press(7), 255),
                (0, release(7), 0),
            ],
        ),
        (
            "2 hands with Flash",
            vec![
                (0, press(7), 255),
                (1, press(8), 255),
                (0, release(7), 255),
                (1, release(8), 0),
            ],
        ),
        (
            "Toggle while a Flash has it on",
            vec![
                (0, press(7), 255),
                (1, press(10), 255),
                (1, release(10), 255),
                (0, release(7), 255),
                (1, press(10), 0),
                (1, release(10), 0),
            ],
        ),
        (
            "Hybrid while a Flash has it on",
            vec![
                (0, press(7), 255),
                (1, press(11), 255),
                (1, release(11), 255),
                (0, release(7), 255),
                (1, press(11), 0),
                (1, release(11), 0),
            ],
        ),
        (
            "Flash after a start that names no button",
            vec![
                (0, json!({"StartStack": {"stack": 7}}), 255),
                (0, press(7), 255),
                (0, release(7), 0),
            ],
        ),
        (
            "a command that names only the cue stack means its first button",
            vec![
                (0, json!({"PressButton": {"stack": 7}}), 255),
                (0, json!({"ReleaseButton": {"stack": 7}}), 0),
            ],
        ),
    ];
    let mut other = connect(wire.address).await;
    let mut marks = 1..=u8::MAX;
    until_bytes(&wire, [0; 7]).await;
    for (case, steps) in cases {
        let mut before = 0;
        for (hand, sent, after) in steps {
            let hand = if hand == 0 { &mut *s } else { &mut other };
            let reply = command(hand, sent.clone()).await;
            assert!(reply.get("Refused").is_none(), "{case}: {sent}: {reply}");
            let seen = frames(s, &wire, marks.next().unwrap()).await;
            let reds: Vec<u8> = seen.iter().map(|frame| frame[0]).collect();
            assert_eq!(reds.last(), Some(&after), "{case}: {sent}: {reds:?}");
            // a light that stays has no gap
            let stays = before != after || reds.iter().all(|red| *red == after);
            assert!(stays, "{case}: {sent}: {reds:?}");
            before = after;
        }
    }

    // each is refused, and the edit before the wrong one is not done
    let at = |id: u32, to: Value| set_of(&cell(id), &to);
    let page_1 = of("Page", 1);
    let tap = json!("TapTempo");
    let before = picture(s).await;
    for (wrong, reason) in [
        (at(7, json!({"cell": [8, 1]})), "CellTaken"),
        (at(8, json!({"cell": [1, 2]})), "CellTaken"),
        (at(9, json!({"columns": 2})), "CellTaken"),
        (at(9, json!({"page": 9})), "OutsideGrid"),
        (at(9, json!({"cell": [9, 2]})), "OutsideGrid"),
        (at(9, json!({"cell": [0, 2]})), "OutsideGrid"),
        (at(9, json!({"rows": 0})), "OutsideGrid"),
        (at(9, json!({"stack": 9})), "NoSuchStack"),
        (at(9, json!({"control": tap})), "InvalidField"),
        (at(9, json!({"stack": null})), "InvalidField"),
        (at(9, json!({"press": "Tap"})), "InvalidField"),
        (at(99, json!({"press": "Flash"})), "NotInShow"),
        (remove(&cell(99)), "NotInShow"),
        (set_of(&page_1, &json!({"columns": 0})), "InvalidField"),
        (set_of(&page_1, &json!({"rows": 0})), "InvalidField"),
        (
            set_of(&page_1, &json!({"columns": 7})),
            "ControlInLastColumn",
        ),
        (set_of(&page_1, &json!({"rows": 1})), "ControlInLastRow"),
        (remove(&page_1), "LastPage"),
    ] {
        let good = at(10, json!({"press": "Flash"}));
        send(s, &edits(&[good, wrong.clone()])).await;
        let refused = json!({"Refused": {"reason": reason}});
        assert_eq!(answer(s).await, refused, "{wrong}");
        let after = picture(s).await;
        for list in ["buttons", "controls", "pages"] {
            assert_eq!(after[list], before[list], "{list} after {wrong}");
        }
    }

    // 2 buttons change their places in 1 change, and 1 Undo takes them back
    let places = [(7, [8, 1]), (8, [7, 1])];
    let swap = places.map(|(id, place)| at(id, json!({"cell": place})));
    done(s, &edits(&swap)).await;
    let mut swapped = now.clone();
    for (id, place) in places {
        swapped.cells.get_mut(&id).unwrap()["cell"] = json!(place);
    }
    next_change(c, show_id, &now, &swapped).await;
    accepted(s, json!("Undo")).await;
    next_change(c, show_id, &swapped, &now).await;

    // a page of any size, with a Flash in its last cell and a pad on both
    let request = edits(&[
        put(
            1,
            "Page",
            &json!({"name": "Strobes", "columns": 200, "rows": 300}),
        ),
        button(
            2,
            json!({"page": new(1), "cell": [200, 300], "press": "Flash"}),
        ),
        put(3, "Input", &json!({"profile": "APC mini mk2"})),
    ]);
    let made = [of("Page", 2), cell(12), of("Input", 1)];
    makes(s, &request, &made).await;
    for (control, action) in [
        ("Pad 1, 1", json!({"Page": {"page": 2}})),
        ("Pad 2, 1", json!({"Cell": {"page": 2, "cell": [200, 300]}})),
    ] {
        let mapping = json!({
            "input": 1, "control": control, "shift": false, "action": action, "press": null,
            "colour": null, "ready": null, "running": null,
        });
        accepted(s, json!({"MapControl": mapping})).await;
    }
    let with_page = picture(s).await;
    assert_eq!(with_page["mappings"].as_array().unwrap().len(), 2);
    let (dim, bright) = ([128, 0, 0, 0, 0, 0, 0], [255, 0, 0, 0, 0, 0, 0]);
    command(s, level(128)).await;
    for there in [true, false, true] {
        let wanted = if there {
            command(s, press(12)).await;
            until_bytes(&wire, bright).await;
            accepted(s, release(12)).await;
            until_bytes(&wire, [0; 7]).await;
            command(s, level(128)).await;
            until_bytes(&wire, dim).await;
            done(s, &edits(&[remove(&of("Page", 2))])).await;
            json!([before["buttons"], before["pages"], []])
        } else {
            let gone = json!({"Refused": {"reason": "NotInShow"}});
            assert_eq!(command(s, press(12)).await, gone);
            accepted(s, json!("Undo")).await;
            json!([
                with_page["buttons"],
                with_page["pages"],
                with_page["mappings"]
            ])
        };
        // the cue stack stays, and plays on
        frames(s, &wire, marks.next().unwrap()).await;
        until_bytes(&wire, dim).await;
        let after = picture(s).await;
        assert_eq!(
            json!([after["buttons"], after["pages"], after["mappings"]]),
            wanted
        );
        assert_eq!(after["cues"], with_page["cues"]);
    }
    command(s, level(0)).await;
    until_bytes(&wire, [0; 7]).await;

    // each place is taken: Record makes a cue stack on no page, and it plays
    let row_1 = [
        remove(&cell(9)),
        remove(&cell(10)),
        remove(&cell(11)),
        set_of(&page_1, &json!({"rows": 1})),
    ];
    done(s, &edits(&row_1)).await;
    send(s, &edits(&[button(1, json!({}))])).await;
    let full = json!({"Refused": {"reason": "CellTaken"}});
    assert_eq!(answer(s).await, full);
    cue(s, &par(1), &[json!({"Colour": rgb(YELLOW)})]).await;
    until_bytes(&wire, [0; 7]).await;
    let after = picture(s).await;
    assert_eq!(
        after["buttons"].as_array().unwrap().len(),
        8,
        "no new button"
    );
    command(s, json!({"PressButton": {"stack": 8}})).await;
    until_dmx(&wire, YELLOW, DARK).await;

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// The colour of PAR 1 at the end of each of `spans`, 1 letter for each. The spans are in ms and come one
/// after the other, the first one from now.
async fn colours(wire: &Wire, spans: &[u64]) -> String {
    let mut film = String::new();
    for span in spans {
        film.push(letter(*passes(wire, *span).await.last().unwrap()));
    }
    film
}

/// A tap on the button of cue stack 3. The play that it starts, or null when it stops the cue stack.
async fn tap(socket: &mut Socket) -> Value {
    let pressed = command(socket, json!({"PressButton": {"stack": 3}})).await;
    assert!(pressed.get("Refused").is_none(), "{pressed}");
    accepted(socket, json!({"ReleaseButton": {"stack": 3}})).await;
    pressed["Started"]["play"].clone()
}

/// The rows of Go and Back of the only play: each has a cue stack, the cue that shows and the next one.
async fn play_rows(socket: &mut Socket) -> Value {
    picture(socket).await["state"]["plays"][0]["rows"].take()
}

/// The cue that the only play shows.
async fn play_cue(socket: &mut Socket) -> Value {
    picture(socket).await["state"]["plays"][0]["cue"].take()
}

/// Red waits for Go, green goes on after its Hold of 1 s, and blue waits. Go in the Hold of green gives blue
/// at once, and Back from blue gives green for its full Hold. Then blue goes on too: with a Fade in, with
/// another Speed, in beats and in each order. The order counts only when no cue waits for Go.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn a_cue_waits_for_go_and_the_next_one_goes_on_after_its_hold() {
    let (mut socket, wire) = a_chase(&[GREEN, BLUE]).await;
    let s = &mut socket;
    let go = || json!({"Go": {"stack": 3}});
    let back = || json!({"BackStack": {"stack": 3}});
    let row = |cue: u16, next: u16| json!([{"stack": 3, "cue": cue, "next": next}]);
    let waits = json!({"next": "Go"});
    let parts = [
        (3, waits.clone()),
        (7, json!({"next": "Hold", "hold": 1})),
        (8, waits),
    ];
    done(s, &change_cues(&parts)).await;
    passes(&wire, 100).await; // the frames of the requests

    tap(s).await;
    assert_eq!(colours(&wire, &[100, 10_000]).await, "RR", "red waits");
    assert_eq!(play_rows(s).await, row(1, 2));
    accepted(s, go()).await;
    assert_eq!(colours(&wire, &[100, 800]).await, "GG", "after Go");
    assert_eq!(play_rows(s).await, row(2, 3));
    let shown = colours(&wire, &[200, 10_000]).await;
    assert_eq!(shown, "BB", "blue comes by itself and waits");
    // the picture, and the cue that takes an Update, are those of the output
    assert_eq!(play_rows(s).await, row(3, 1));
    assert_eq!(play_cue(s).await, json!(3));
    send(s, &json!("UpdateSources")).await;
    let active = answer(s).await["UpdateSources"]["active"].take();
    assert_eq!(active, json!([{"stack": 3, "cue": 3}]));

    // Go acts on blue, which came with no press. Then Go in the Hold of green: no old Hold ends blue
    accepted(s, go()).await;
    assert_eq!(colours(&wire, &[100, 3000]).await, "RR", "after blue");
    accepted(s, go()).await;
    assert_eq!(colours(&wire, &[500]).await, "G");
    accepted(s, go()).await;
    assert_eq!(colours(&wire, &[100, 3000]).await, "BB", "Go in the Hold");
    accepted(s, back()).await;
    let shown = colours(&wire, &[100, 800, 200, 10_000]).await;
    assert_eq!(shown, "GGBB", "Back from blue");
    accepted(s, back()).await;
    assert_eq!(colours(&wire, &[500]).await, "G");
    accepted(s, back()).await;
    assert_eq!(colours(&wire, &[100, 3000]).await, "RR", "Back in the Hold");

    // a tap in the Hold of green stops the cue stack, and the next tap starts it at red
    accepted(s, go()).await;
    assert_eq!(colours(&wire, &[500]).await, "G");
    assert_eq!(tap(s).await, json!(null), "the tap stops the cue stack");
    assert_eq!(colours(&wire, &[100, 3000]).await, "--", "stopped");
    assert!(tap(s).await.is_object(), "the tap starts the cue stack");
    assert_eq!(colours(&wire, &[100, 3000]).await, "RR", "the next tap");

    // the last cue goes on to the first one
    done(s, &change_cues(&[(8, json!({"next": "Hold", "hold": 1}))])).await;
    accepted(s, go()).await;
    let shown = colours(&wire, &[500, 1000, 1000, 10_000]).await;
    assert_eq!(shown, "GBRR", "blue goes on to red");
    // blue fades in for 8 s after the second of green, and its Hold comes after its Fade in
    done(s, &change_cues(&[(8, json!({"fade_in": 8}))])).await;
    accepted(s, go()).await;
    let shown = colours(&wire, &[500, 4500, 4500, 1000]).await;
    assert_eq!(shown, "G/BR", "the Fade in of blue");
    done(s, &change_cues(&[(8, json!({"fade_in": 0}))])).await;

    // each Hold is 500 ms: with the Speed Double, and as 1 beat at 120 BPM
    for fields in [
        json!({"speed": "Double"}),
        json!({"speed": "Normal", "unit": "Beats"}),
    ] {
        done(s, &change(&[(3, fields.clone())])).await;
        accepted(s, go()).await;
        let shown = colours(&wire, &[250, 500, 500, 3000]).await;
        assert_eq!(shown, "GBRR", "{fields}");
    }
    // half a beat of green is left at the new tempo, and that is 500 ms. The beat of blue is 1 s
    accepted(s, go()).await;
    assert_eq!(colours(&wire, &[250]).await, "G");
    accepted(s, json!({"SetInternalTempo": {"bpm": 60}})).await;
    let shown = colours(&wire, &[400, 200, 800, 200]).await;
    assert_eq!(shown, "GBBR", "in beats, at the new tempo");
    done(s, &change(&[(3, json!({"unit": "Seconds"}))])).await;

    // with Once, Go ends on the last cue
    done(s, &change(&[(3, json!({"order": "OneTime"}))])).await;
    assert_eq!(colours(&wire, &[2000]).await, "R", "Once");
    accepted(s, go()).await;
    assert_eq!(colours(&wire, &[500, 1000, 3000]).await, "GBB", "Once");
    tap(s).await;
    tap(s).await;

    // red waits for Go, so the cues come in their order, and the cue stack never ends by itself
    for order in ["Random", "PingPong"] {
        done(s, &change(&[(3, json!({"order": order}))])).await;
        assert_eq!(colours(&wire, &[2000]).await, "R", "{order}");
        for _ in 0..2 {
            accepted(s, go()).await;
            let shown = colours(&wire, &[500, 1000, 3000]).await;
            assert_eq!(shown, "GBR", "{order}");
        }
    }
    // no cue waits: the order PingPong counts, and the Hold of red, which is 2 s, starts now
    accepted(s, json!({"SetTiming": {"stack": 3, "timing": "Chase"}})).await;
    let shown = colours(&wire, &[1900, 600, 1000, 1000, 1000]).await;
    assert_eq!(shown, "RGBGR", "a chase");
    accepted(s, go()).await;
    assert_eq!(colours(&wire, &[900]).await, "G", "Go steps a chase");
    assert_eq!(play_rows(s).await, json!([]));
    assert_eq!(play_cue(s).await, json!(2), "a chase shows green");
    assert_eq!(
        colours(&wire, &[1000]).await,
        "B",
        "the chase goes on from there"
    );
    assert_eq!(play_cue(s).await, json!(3), "a chase shows blue");

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// Red waits for Go, green goes on after its Hold of 1 s, and blue waits. An edit of the cue that shows or
/// of the cue after it changes no light at that moment, and neither does its Undo. A new `next` or a new
/// Hold of the cue that shows counts from the edit. An edit of another cue keeps the time that is left.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn an_edit_of_what_comes_next_keeps_the_light_and_counts_from_now() {
    let (mut socket, wire) = a_chase(&[GREEN, BLUE]).await;
    let s = &mut socket;
    let undo = json!({"Send": {"command": "Undo"}});
    let go = || json!({"Go": {"stack": 3}});
    let next = |cue: u32, next: &str| change_cues(&[(cue, json!({"next": next}))]);
    let hold = |cue: u32, hold: u32| change_cues(&[(cue, json!({"hold": hold}))]);
    let parts = [
        (3, json!({"next": "Go"})),
        (7, json!({"hold": 1})),
        (8, json!({"next": "Go"})),
    ];
    done(s, &change_cues(&parts)).await;
    passes(&wire, 100).await; // the frames of the requests

    // The time in ms, and each colour that shows in it. Go is a press and 100 ms.
    type Film = &'static [(u64, &'static str)];
    const GO: (u64, &str) = (0, "");
    // (the case, whether green shows since 500 ms or red since 5 s, the edit, the film after it, the film
    // after its Undo)
    let cases: [(&str, bool, Value, Film, Film); 6] = [
        (
            "red goes on now",
            false,
            next(3, "Hold"),
            &[(1900, "R"), (200, "RG"), (1000, "GB")],
            &[(3000, "B")],
        ),
        (
            "green, which comes next, waits now",
            false,
            next(7, "Go"),
            &[(2000, "R"), GO, (3000, "G")],
            &[(900, "G"), (200, "GB")],
        ),
        (
            "green waits now",
            true,
            next(7, "Go"),
            &[(3000, "G")],
            &[(900, "G"), (200, "GB")],
        ),
        (
            "green has a Hold of 3 s now",
            true,
            hold(7, 3),
            &[(2900, "G"), (200, "GB")],
            &[(3000, "B")],
        ),
        (
            "blue, which comes next, goes on now",
            true,
            next(8, "Hold"),
            &[(400, "G"), (200, "GB"), (1800, "B"), (200, "BR")],
            &[(3000, "R")],
        ),
        (
            "blue, which comes next, is gone",
            true,
            edits(&[remove(&of("Cue", 8))]),
            &[(400, "G"), (200, "GR"), (2000, "R")],
            &[(2000, "R")],
        ),
    ];
    for (case, green, request, after, undone) in cases {
        assert!(tap(s).await.is_object(), "{case}");
        passes(&wire, 100).await;
        if green {
            accepted(s, go()).await;
            assert_eq!(colours(&wire, &[100, 400]).await, "GG", "{case}");
        } else {
            assert_eq!(colours(&wire, &[4900]).await, "R", "{case}");
        }
        for (request, film) in [(&request, after), (&undo, undone)] {
            done(s, request).await;
            for (span, wanted) in film {
                if *span == 0 {
                    accepted(s, go()).await;
                    passes(&wire, 100).await;
                    continue;
                }
                let frames = passes(&wire, *span).await;
                let mut shown: Vec<_> = frames.into_iter().map(letter).collect();
                shown.dedup();
                let shown = String::from_iter(shown);
                assert_eq!(shown, *wanted, "{case}: {span} ms of {film:?}");
            }
        }
        assert_eq!(tap(s).await, json!(null), "{case}: the tap stops it");
        assert_eq!(colours(&wire, &[100]).await, "-", "{case}");
    }

    // the same with a chase: red has a Hold of 2 s, and after 1 s it gets one of 3 s
    accepted(s, json!({"SetTiming": {"stack": 3, "timing": "Chase"}})).await;
    tap(s).await;
    assert_eq!(colours(&wire, &[1000]).await, "R");
    done(s, &hold(3, 3)).await;
    assert_eq!(colours(&wire, &[2900, 200]).await, "RG", "a chase");

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// Cue 1 of cue stack 3 is red for 2 s. Then Cue 2, which plays cue stack 2, comes by itself, and Go goes on
/// from it to blue.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn go_acts_on_a_cue_that_came_by_itself_and_plays_a_cue_stack() {
    let (mut socket, wire) = two_pars().await;
    let s = &mut socket;
    // the new cues have the ids 7, 8 and 9
    grab(s, set(&par(1), json!({"Colour": rgb(YELLOW)}))).await;
    accepted(s, json!({"RecordCue": {"stack": 2}})).await;
    let refers = put(1, "Cue", &json!({"stack": 3, "contains": [contained(2)]}));
    makes(s, &edits(&[refers]), &[of("Cue", 8)]).await;
    grab(s, set(&par(1), json!({"Colour": rgb(BLUE)}))).await;
    accepted(s, json!({"RecordCue": {"stack": 3}})).await;
    let mut parts = [2, 7, 8, 9]
        .map(|cue| (cue, json!({"next": "Go"})))
        .to_vec();
    parts.push((3, json!({"hold": 2})));
    done(s, &change_cues(&parts)).await;
    until_bytes(&wire, [0; 7]).await;
    passes(&wire, 100).await; // the frames of the requests
    let go = || json!({"Go": {"stack": 3}});
    let rows = json!([{"stack": 3, "cue": 2, "next": 3}, {"stack": 2, "cue": 1, "next": 2}]);

    tap(s).await;
    let shown = colours(&wire, &[1900, 200, 5000]).await;
    assert_eq!(shown, "RGG", "Cue 2 comes by itself and waits");
    assert_eq!(play_rows(s).await, rows);
    // Go steps the cue stack in Cue 2 first, which waits for Go, and then the cue stack that was started
    accepted(s, go()).await;
    assert_eq!(colours(&wire, &[100, 3000]).await, "YY", "Go from Cue 2");
    accepted(s, go()).await;
    assert_eq!(colours(&wire, &[100, 3000]).await, "BB", "the next Go");

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// Blue and red go on after 500 ms each, and green waits. The preview of a press shows each cue at its
/// time, and then green with no more message. The preview of 1 cue stays on it. The output shows the same
/// light after the press, and no preview changes a frame.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn a_watched_cue_stack_waits_on_the_cue_with_go_as_the_output_does() {
    let (mut socket, wire) = two_pars().await;
    let mut previews = connect(wire.address).await;
    let (s, p) = (&mut socket, &mut previews);
    let both = json!({"Group": {"group": "both"}});
    for colour in [RED, GREEN] {
        for value in [json!({"Intensity": 65535}), json!({"Colour": rgb(colour)})] {
            grab(s, set(&both, value)).await;
        }
        accepted(s, json!({"RecordCue": {"stack": 1}})).await;
    }
    let parts = [
        (1, json!({"hold": 0.5})),
        (7, json!({"hold": 0.5})),
        (8, json!({"next": "Go"})),
    ];
    done(s, &change_cues(&parts)).await;
    until_bytes(&wire, [0; 7]).await;
    frames(s, &wire, 1).await;

    let press = json!({"Stack": {"stack": 1}});
    let first = watched(p, moving(1, &press)).await;
    assert!(holds(&first, &both_at(0, BLUE)), "{first}");
    let changes = [(30, RED, 500..1000), (20, GREEN, 1000..1500)];
    next_changes(p, &wire, 1, &changes).await;
    // `watched` stops the test at a message of the topic before
    advance(wire.address, 5000).await;
    let after = json!({"id": 2, "light": press, "at": {"After": [400, 600, 5000]}});
    let preview = watched(p, after).await;
    let full = |ms: u32, colour: [u8; 3]| light_at(ms, (colour, 100), (colour, 100));
    let wanted = json!([full(400, BLUE), full(600, RED), full(5000, GREEN)]);
    assert!(holds(&preview, &wanted), "{preview}");
    let cue_2 = json!({"Cue": {"stack": 1, "cue": 2}});
    let alone = watched(p, moving(3, &cue_2)).await;
    assert!(holds(&alone, &both_at(0, RED)), "{alone}");
    advance(wire.address, 5000).await;
    let alone = watched(p, topic(4, (1, 2), &[0, 5000])).await;
    let wanted = json!([full(0, RED), full(5000, RED)]);
    assert!(holds(&alone, &wanted), "{alone}");
    assert_only(&frames(s, &wire, 2).await, [0; 7]);

    start(s, 1, "Normal").await;
    assert_eq!(colours(&wire, &[400, 200, 300, 200]).await, "BRRG");
    assert_eq!(colours(&wire, &[3900]).await, "G", "green waits");
    send(s, &json!("Lights")).await;
    let shown = answer(s).await["Lights"]["fixtures"].take();
    assert_eq!(shown, preview[2]["fixtures"], "the output and the preview");

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// The command `SetTiming` sets each cue of the cue stack to Go or to Hold, and a cue keeps its times. The
/// list `timings` of the picture says Cue when a cue waits for Go, because Go and Back then act. A new cue takes the `next` of the
/// last cue of its cue stack, a copy that of its cue, and the first cue of a new cue stack goes on.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn the_timing_of_a_cue_stack_is_the_next_of_each_cue() {
    let (mut socket, wire) = a_chase(&[GREEN, YELLOW]).await;
    let mut client = connect(wire.address).await;
    let (s, c) = (&mut socket, &mut client);
    done(s, &change_cues(&[(7, json!({"hold": 3, "fade_in": 0.5}))])).await;
    let file = common::new_folder("timing").join("Club.bossylights");
    send(s, &json!({"SaveShowAs": {"path": file}})).await;
    assert_eq!(answer(s).await, json!("Accepted"));
    let show_id = &picture(s).await["show_id"];
    let timing = |timing: &str| json!({"SetTiming": {"stack": 3, "timing": timing}});
    let undo = json!({"Send": {"command": "Undo"}});
    // the cues that wait for Go in cue stack 3
    let with_go = |waits: &[u32]| {
        let mut show = Wanted::a_chase(&[GREEN, YELLOW]);
        for (field, value) in [("hold", json!(3)), ("fade_in", json!(0.5))] {
            show.cue(7)[field] = value;
        }
        for cue in waits {
            show.cue(*cue)["next"] = json!("Go");
        }
        show
    };
    let (chase, cue, mixed) = (with_go(&[]), with_go(&[3, 7, 8]), with_go(&[7]));
    all_things(c, show_id, &chase).await;

    let mut files = Vec::new();
    for request in [
        change_cues(&[3, 7, 8].map(|cue| (cue, json!({"next": "Go"})))),
        json!({"Send": {"command": timing("Cue")}}),
    ] {
        assert_eq!(film(s, &wire, &request).await, "RRRRRRRRRB", "{request}");
        next_change(c, show_id, &chase, &cue).await;
        send(s, &json!("RetrySave")).await;
        assert_eq!(answer(s).await, json!("Accepted"), "{request}");
        files.push(std::fs::read_to_string(&file).unwrap());
        done(s, &undo).await;
        next_change(c, show_id, &cue, &chase).await;
    }
    let saved: Value = serde_json::from_str(&files[0]).unwrap();
    assert_eq!(saved["things"], json!(cue.things()));
    assert_eq!(files[0], files[1], "the edit and the command");

    // (the request, the show after it, its timing in the picture)
    let all = |name: &str| json!({"Send": {"command": timing(name)}});
    let one_waits = change_cues(&[(7, json!({"next": "Go"}))]);
    let mut was = &chase;
    for (request, now, shown) in [
        (all("Cue"), &cue, "Cue"),
        (all("Chase"), &chase, "Chase"),
        (one_waits, &mixed, "Cue"),
        (all("Chase"), &chase, "Chase"),
        (undo.clone(), &mixed, "Cue"),
        (all("Cue"), &cue, "Cue"),
        (undo.clone(), &mixed, "Cue"),
        (all("Cue"), &cue, "Cue"),
    ] {
        done(s, &request).await;
        next_change(c, show_id, was, now).await;
        let picture = picture(s).await;
        let mut rows = picture["timings"].as_array().unwrap().iter();
        let row = rows.find(|row| row["stack"] == 3).unwrap();
        assert_eq!(row["timing"], shown, "{request}");
        assert_eq!(picture["cues"], now.picture(), "{request}");
        was = now;
    }

    // red goes on, green and yellow wait
    done(s, &change_cues(&[(3, json!({"next": "Hold"}))])).await;
    next_change(c, show_id, &cue, &with_go(&[7, 8])).await;
    grab(s, set(&par(1), json!({"Colour": rgb(BLUE)}))).await;
    let command_of = |command: Value| json!({"Send": {"command": command}});
    let new_cue = |fields: Value| edits(&[put(1, "Cue", &fields)]);
    for (id, (request, next)) in (9..).zip([
        (command_of(json!({"RecordCue": {"stack": 3}})), "Go"),
        (
            new_cue(json!({"stack": 3, "contains": [contained(5)]})),
            "Go",
        ),
        (new_cue(json!({"stack": 3})), "Go"),
        (new_cue(json!({"stack": 3, "next": "Hold"})), "Hold"),
        (edits(&[copy(3)]), "Hold"),
        (edits(&[copy(7)]), "Go"),
        (
            edits(&[
                put(1, "Stack", &json!({"name": "Mine"})),
                put(2, "Cue", &json!({"stack": new(1)})),
            ]),
            "Go",
        ),
    ]) {
        send(s, &request).await;
        let reply = answer(s).await;
        assert!(reply.get("Refused").is_none(), "{request}: {reply}");
        let new = message(c).await["Things"]["things"].take();
        let mut new = new.as_array().unwrap().iter();
        let cue = new.find(|thing| thing["is"].get("Cue").is_some()).unwrap();
        assert_eq!(cue["id"], id, "{request}");
        assert_eq!(cue["is"]["Cue"]["next"], next, "{request}");
        let undone = command(s, json!("Undo")).await;
        assert!(undone.get("Refused").is_none(), "{request}: {undone}");
        message(c).await;
    }

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// A play test checks the cue stack, the priority and the state of a play. It compares no
/// level, cue or start, because the action changes none of them, and it still checks that
/// a play plays and does not wait.
#[test]
fn the_priority_test_checks_the_cue_stack_the_priority_and_the_state_of_a_play_and_no_level_cue_or_start()
 {
    let source = include_str!("who_wins_on_the_wire.rs");
    let [first, second] = [
        "rank_stop_and_release_decide_each_light_on_dmx",
        "a_grab_holds_until_its_release_on_dmx",
    ]
    .map(|name| text_of(source, name));
    assert!(
        !first.is_empty() && !second.is_empty(),
        "scenarios/wire/who_wins_on_the_wire.rs has the 2 play tests"
    );
    let source = first + &second;
    assert_eq!(
        PLAY_KEYS.iter().find(|key| source.contains(**key)),
        None,
        "scenarios/wire/who_wins_on_the_wire.rs compares the level, the cue or the start of a play, and the action changes none of them"
    );
    assert!(
        source.contains(PLAYING),
        "scenarios/wire/who_wins_on_the_wire.rs still checks that a play plays and does not wait"
    );
}
