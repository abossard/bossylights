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
//! these bytes changes. A client that reads `Things` gets each cue stack with its settings, and
//! `Change` sets them as the commands do.

use crate::test_text::{PLAY_KEYS, PLAYING, text_of};
use crate::wire_common as common;

use common::{
    FRAME_TIME, Heard, Socket, Wire, advance, answer, command, connect, connect_unread,
    heard_until, holds, message, open_virtual, reply_started, send,
};
use engine_core::{Cue, Universes};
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
/// a raw channel on PAR 2's blue marks that frame. PAR 2 is blue before and after.
async fn then_shows(socket: &mut Socket, wire: &Wire, one: [u8; 3]) {
    accepted(socket, raw(6, 9)).await;
    until_dmx(wire, one, [0, 0, 9]).await;
    accepted(socket, json!("ReleaseChannels")).await;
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
    let pad = start(s, 3, "High").await;
    until_dmx(&wire, RED, DARK).await;
    accepted(s, json!({"StopPlay": {"play": pad}})).await;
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
    let dark = start(s, 6, "Normal").await;
    then_shows(s, &wire, BLUE).await;
    until_dimmer(&wire, 255).await;
    // Reveal: a stopped play leaves nothing
    accepted(s, json!({"StopPlay": {"play": dark}})).await;
    until_dimmer(&wire, 255).await;
    until_dmx(&wire, BLUE, BLUE).await;
    accepted(s, json!({"ReleaseHold": {"play": full}})).await;
    // Stay: a stopped play stays, kept, until a settings edit to Reveal clears it
    accepted(s, rules("Stay")).await;
    let normal = start(s, 2, "Normal").await;
    until_dmx(&wire, GREEN, BLUE).await;
    accepted(s, json!({"StopPlay": {"play": normal}})).await;
    then_shows(s, &wire, GREEN).await;
    until_picture(s, "/state/plays/1/stack", &json!(2)).await;
    accepted(s, rules("Reveal")).await;
    until_dmx(&wire, BLUE, BLUE).await;
    let alone = json!([{"play": low, "stack": 1, "priority": "Low", "waits": false}]);
    until_picture(s, "/state/plays", &alone).await;

    // a pad switched off under Reveal shows what is under it: red High over the Low blue
    let pad = start(s, 3, "High").await;
    until_dmx(&wire, RED, BLUE).await;
    accepted(s, json!({"StopPlay": {"play": pad}})).await;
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
    let red = start(s, 3, "High").await;
    until_dmx(&wire, RED, BLUE).await;
    let green = start(s, 2, "High").await;
    until_dmx(&wire, GREEN, BLUE).await;
    accepted(s, json!({"StopPlay": {"play": green}})).await;
    until_dmx(&wire, RED, BLUE).await;
    accepted(s, json!({"StopPlay": {"play": red}})).await;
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
    let pad = start(s, 5, "High").await;
    then_shows(s, &wire, BLUE).await;
    until_dimmer(&wire, 200).await;
    accepted(s, json!({"StopPlay": {"play": pad}})).await;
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
        let fade = json!([
            light_at(1000, ([half, 0, 0], 50), (DARK, 0)),
            light_at(2000, (RED, 100), (DARK, 0)),
        ]);
        assert!(holds(&preview, &fade), "{of} timing: {preview}");
        assert_only(&frames(s, &wire, 2 * id).await, nothing);
        if of == "Cue" {
            let play = start(s, 1, "Normal").await;
            accepted(s, json!({"Go": {"stack": 1}})).await;
            until_bytes(&wire, all_red).await;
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

    // an FX with a script: the preview names it while it has no picture
    let script = json!({"stack": 2, "cue": 1, "at": 1, "change": {"Script": "wave.js"}});
    accepted(s, json!({"AddFx": {"stack": 2, "cue": 1, "group": "both"}})).await;
    accepted(s, json!({"SetFx": script})).await;
    assert_only(&frames(s, &wire, 12).await, nothing);
    let preview = watched(p, topic(8, (2, 1), &[0])).await;
    let waits = json!([{"stack": 2, "cue": 1, "at": 1, "shows": "Waits"}]);
    assert_eq!(preview[0]["scripts"], waits, "{preview}");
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
    // the second FX moves nothing
    for _ in 0..2 {
        accepted(
            s,
            json!({"AddFx": {"stack": 7, "cue": 1, "group": "mover"}}),
        )
        .await;
    }
    let colour = json!({"stack": 7, "cue": 1, "at": 2, "change": "OneColour"});
    accepted(s, json!({"SetFx": colour})).await;
    accepted(s, json!({"SetInternalTempo": {"bpm": 120}})).await;
    let rest = *all_channels(s, &wire, 1).await.last().unwrap();

    let first = watched(p, moving(1, &json!({"Stack": {"stack": 7}}))).await;
    let mut last = ms_of(&first);
    assert_eq!(last, 0, "{first}");
    assert_on_circle(&first, 0.0);
    // more than 1 cycle, then more than 1 at half the Speed, and the Circle becomes the other FX of its
    // cue in it: it goes on from where it is each time
    let mut slower = None;
    for step in 0..30 {
        if step == 10 {
            slower = Some(last);
            let speed = json!({"stack": 7, "cue": 1, "at": 1, "change": {"Speed": 50}});
            accepted(s, json!({"SetFx": speed})).await;
        }
        if step == 15 {
            let to_2 = json!({"stack": 7, "cue": 1, "at": 1, "to": 2});
            accepted(s, json!({"MoveFx": to_2})).await;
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
        let script = |(stack, cue, at): (u16, u16, usize), file: &str| {
            let add = json!({"AddFx": {"stack": stack, "cue": cue, "group": "both"}});
            let change = json!({"stack": stack, "cue": cue, "at": at, "change": {"Script": file}});
            [add, json!({"SetFx": change})]
        };
        for stack in 8..=11 {
            cue(s, &both, &[json!({"Intensity": 0})]).await;
            for at in 1..=Cue::FX {
                for command in script((stack, 1, at), "none.js") {
                    accepted(s, command).await;
                }
            }
        }
        grab(s, set(&both, json!({"Intensity": 0}))).await;
        accepted(s, json!({"RecordCue": {"stack": 8}})).await;
        for command in script((8, 2, 1), "endless.js") {
            accepted(s, command).await;
        }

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
fn thing(id: u16, other: &Value) -> Value {
    let mut stack = json!({
        "priority": "Normal", "fade_out": 0, "solo_group": null, "order": "Loop",
        "timing": "Chase", "speed": "Normal", "unit": "Seconds", "colour": null,
    });
    for (field, value) in other.as_object().unwrap() {
        stack[field] = value.clone();
    }
    json!({"id": id, "is": {"Stack": stack}})
}

/// The request that sets these fields of these cue stacks as 1 change.
fn change(edits: &[(u32, Value)]) -> Value {
    let set =
        |(id, to): &(u32, Value)| json!({"Set": {"of": {"kind": "Stack", "id": id}, "to": to}});
    json!({"Change": {"edits": edits.iter().map(set).collect::<Vec<_>>()}})
}

/// Sends `request`, a command or a `Change` that makes no thing. It is done, or the test stops.
async fn done(socket: &mut Socket, request: &Value) {
    send(socket, request).await;
    let wanted = if request.get("Change").is_some() {
        json!({"Made": {"made": []}})
    } else {
        json!("Accepted")
    };
    assert_eq!(answer(socket).await, wanted, "{request}");
}

/// The next message has these things: each one of the show, or only those that changed.
async fn next_things(client: &mut Socket, (show_id, all): (&Value, bool), things: &[Value]) {
    let wanted = json!({"Things": {
        "show_id": show_id, "all": all, "things": things, "order": {}, "removed": [],
    }});
    assert_eq!(message(client).await, wanted);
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

    send(c, &json!("Things")).await;
    let all: Vec<Value> = (1..=6).map(|stack| thing(stack, &same)).collect();
    next_things(c, (show_id, true), &all).await;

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
        next_things(c, (show_id, false), &[thing(3, &high)]).await;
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
        next_things(c, (show_id, false), &[thing(3, &same)]).await;
    }

    // 2 edits are 1 change
    let long = json!({"fade_out": 1.5});
    done(s, &change(&[(3, high.clone()), (1, long.clone())])).await;
    until_dmx(&wire, RED, BLUE).await;
    next_things(c, (show_id, false), &[thing(1, &long), thing(3, &high)]).await;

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
    next_things(c, (show_id, false), &[thing(1, &same), thing(3, &same)]).await;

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
        next_things(
            c,
            (show_id, false),
            &[thing(3, &json!({"solo_group": group}))],
        )
        .await;
    }
    done(s, &change(&[(3, json!({"solo_group": "Side"}))])).await;
    next_things(
        c,
        (show_id, false),
        &[thing(3, &json!({"solo_group": "Side"}))],
    )
    .await;
    done(s, &undo).await;
    next_things(c, (show_id, false), &[thing(3, &same)]).await;

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

const YELLOW: [u8; 3] = [255, 255, 0];

/// [`two_pars`] at 120 BPM. Cue stack 3 is a chase of red, green and yellow on PAR 1, with 2 s for each.
async fn a_chase() -> (Socket, Wire) {
    let (mut socket, wire) = two_pars().await;
    let s = &mut socket;
    for colour in [GREEN, YELLOW] {
        grab(s, set(&par(1), json!({"Colour": rgb(colour)}))).await;
        accepted(s, json!({"RecordCue": {"stack": 3}})).await;
    }
    for cue in 1..=3 {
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

/// PAR 1 in `frame`: R, G, Y or B, or `/` half way between green and blue.
fn letter(frame: [u8; 7]) -> char {
    match [frame[0], frame[1], frame[2]] {
        RED => 'R',
        GREEN => 'G',
        YELLOW => 'Y',
        BLUE => 'B',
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
    let started = command(socket, json!({"StartStack": {"stack": 3}})).await;
    until_dmx(wire, RED, BLUE).await;
    passes(wire, 1000).await;
    done(socket, request).await;
    let mut film = String::new();
    for span in [250, 1000, 1000, 1000, 1000, 1000, 1000, 1000] {
        film.push(last(passes(wire, span).await));
    }
    command(socket, json!({"StartStack": {"stack": 5}})).await;
    film.push(last(passes(wire, 50).await));
    accepted(
        socket,
        json!({"StopPlay": {"play": started["Started"]["play"]}}),
    )
    .await;
    film.push(last(passes(wire, 1000).await));
    film
}

/// Each setting of a cue stack that runs has the same light, record, list in the picture and show file
/// after a `Change` and after its command.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn each_setting_of_a_cue_stack_is_the_same_by_a_change_and_by_its_command() {
    let (mut socket, wire) = a_chase().await;
    let mut client = connect(wire.address).await;
    let (s, c) = (&mut socket, &mut client);
    let solo = json!({"solo_group": "Club"});
    accepted(s, json!({"SetSoloGroup": {"stack": 5, "group": "Club"}})).await;
    let file = common::new_folder("settings").join("Club.bossylights");
    send(s, &json!({"SaveShowAs": {"path": file}})).await;
    assert_eq!(answer(s).await, json!("Accepted"));
    let show_id = &picture(s).await["show_id"];
    let same = json!({});
    let all_with = |third: &Value| -> Vec<Value> {
        (1..=6)
            .map(|stack| match stack {
                3 => thing(3, third),
                5 => thing(5, &solo),
                _ => thing(stack, &same),
            })
            .collect()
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
        (
            ("timing", json!("Cue")),
            json!({"SetTiming": {"stack": 3, "timing": "Cue"}}),
            json!({"stack": 3, "timing": "Cue"}),
            "RRRRRRRRRB",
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
    send(c, &json!("Things")).await;
    next_things(c, (show_id, true), &all_with(&same)).await;
    for (((field, value), command, row, frames), list) in settings.into_iter().zip(SETTINGS) {
        let changed = json!({field: value});
        let ways = [
            change(&[(3, changed.clone())]),
            json!({"Send": {"command": command}}),
        ];
        let mut files = Vec::new();
        for request in ways {
            assert_eq!(film(s, &wire, &request).await, frames, "{request}");
            next_things(c, (show_id, false), &[thing(3, &changed)]).await;
            let picture = picture(s).await;
            let mut rows = picture[list].as_array().unwrap().iter();
            assert_eq!(rows.find(|row| row["stack"] == 3), Some(&row), "{request}");
            send(s, &json!("RetrySave")).await;
            assert_eq!(answer(s).await, json!("Accepted"), "{request}");
            files.push(std::fs::read_to_string(&file).unwrap());
            accepted(s, json!("Undo")).await;
            next_things(c, (show_id, false), &[thing(3, &same)]).await;
        }
        let saved: Value = serde_json::from_str(&files[0]).unwrap();
        assert_eq!(saved["things"], json!(all_with(&changed)), "{field}");
        assert_eq!(files[0], files[1], "{field}");
    }

    send(s, &json!("Stop")).await;
    assert_eq!(answer(s).await, json!("Stopping"));
}

/// A chase that runs stays on its cue after a new order, timing or Time unit, and after Undo, and then
/// the next cue comes. The change comes 9 s after the press, in the middle of green. A new round would be
/// at red then: turn 4 of red, green, yellow, green, or 3 full rounds of 3 s.
// proves: f-cue-stacks
#[tokio::test(flavor = "multi_thread")]
async fn a_chase_that_runs_stays_on_its_cue_after_a_new_order_timing_or_time_unit() {
    let (mut socket, wire) = a_chase().await;
    let s = &mut socket;
    let undo = json!({"Send": {"command": "Undo"}});
    for (old, field) in [
        (
            json!({"SetChaseOrder": {"stack": 3, "order": "PingPong"}}),
            json!({"order": "PingPong"}),
        ),
        (
            json!({"SetTiming": {"stack": 3, "timing": "Cue"}}),
            json!({"timing": "Cue"}),
        ),
        (
            json!({"SetTimeUnit": {"stack": 3, "unit": "Beats"}}),
            json!({"unit": "Beats"}),
        ),
    ] {
        for request in [json!({"Send": {"command": old}}), change(&[(3, field)])] {
            let started = command(s, json!({"StartStack": {"stack": 3}})).await;
            until_dmx(&wire, RED, DARK).await;
            let last = *passes(&wire, 9000).await.last().unwrap();
            assert_eq!(letter(last), 'G', "9 s after the press");
            // the letter of each frame from the change on, 1 time for each colour in a row
            let mut shown = Vec::new();
            for (request, span) in [(&request, 100), (&undo, 1500)] {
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
