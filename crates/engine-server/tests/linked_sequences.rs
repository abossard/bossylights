//! Cues and Waves through /api, sampled on the stepped clock and read on a DMX USB Pro.

mod common;

use common::{
    HANG_GUARD, Heard, Socket, answer, command, connect, open, saved_cue, send, serve, taken,
};
use engine::{Engine, Universes, Wakes};
use serde_json::{Value, json};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tokio::task::block_in_place;

/// Only one test holds the fake port at a time.
static PORT: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

const RED: [u8; 3] = [255, 0, 0];
const BLUE: [u8; 3] = [0, 0, 255];
const GREEN: [u8; 3] = [0, 255, 0];

/// A Wave of one beat on the strip in the colours of the cue stack `cue`.
fn wave(look: u16, cue: u16) -> Value {
    json!({"PutPattern": {"look": look, "name": format!("Wave {look}"), "pattern": {"Wave": {
        "target": {"Matrix": {"fixture": 1}}, "period": 1, "palette": {"Cue": {"look": cue}}
    }}}})
}

/// The programmer holds the strip at full: a Wave gives only the colour.
async fn full(socket: &mut Socket) {
    let full = json!({"SetIntensity": {"target": {"Fixture": {"fixture": 1}}, "intensity": 65535}});
    let reply = command(socket, full).await;
    assert!(taken(&reply), "{reply}");
}

async fn accepted(socket: &mut Socket, sent: Value) {
    assert_eq!(
        command(socket, sent.clone()).await,
        json!("Accepted"),
        "{sent}"
    );
}

async fn start(socket: &mut Socket, look: u16) -> Value {
    let started = command(socket, json!({"StartLook": {"look": look}})).await;
    let play = &started["Started"]["play"];
    assert!(play.is_object(), "look {look}: {started}");
    play.clone()
}

/// Each sample is at least one output period after the last. Hold the clock before
/// attaching the adapter and drain its complete frame before advancing time again.
async fn shows<const N: usize>(wakes: &Wakes, heard: &Heard, at: Duration, expected: [u8; N]) {
    let next = heard.lock().unwrap().len();
    assert_eq!(block_in_place(|| wakes.wake_at(at)).unwrap(), at);
    let waited = Instant::now();
    loop {
        if let Some(frame) = heard.lock().unwrap().get(next) {
            assert_eq!(frame[..N], expected, "at {at:?}");
            return;
        }
        assert!(
            waited.elapsed() < HANG_GUARD, // guard
            "hang: no DMX at {at:?}"
        );
        tokio::time::sleep(Duration::from_millis(1)).await; // poll
    }
}

async fn pixel_desk(pixels: u16) -> (Socket, Wakes, Heard, Arc<AtomicBool>, Duration) {
    let heard = Heard::default();
    let stop = Arc::new(AtomicBool::new(false));
    let opens = open(Some(Arc::clone(&heard)), Arc::clone(&stop));
    let (engine, sender, wakes) = Engine::start_stepped(Universes::new(1).unwrap(), opens).unwrap();
    let mut socket = connect(serve(engine, sender, None).await).await;
    block_in_place(|| wakes.hold()).unwrap();
    let zero = block_in_place(|| wakes.wake()).unwrap() + Duration::from_secs(1);

    accepted(
        &mut socket,
        json!({"SetOutput": {
            "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
            "universes": {"first": 1, "count": 1}, "rate": "44"
        }}),
    )
    .await;
    let patch = json!({"PatchStrip": {"name": "Pixel", "pixels": pixels, "color": "Rgb",
        "at": {"universe": 1, "address": 1}}});
    assert_eq!(
        command(&mut socket, patch).await,
        json!({"Patched": {"fixture": 1}})
    );
    accepted(&mut socket, json!({"SetInternalTempo": {"bpm": 120}})).await;
    (socket, wakes, heard, stop, zero)
}

/// Wait until the reader has published the last stepped frame, including any wake
/// needed to hand back an outstanding snapshot. The clock then stays on that frame.
async fn picture_at(socket: &mut Socket, wakes: &Wakes, at: Duration) -> Value {
    let waited = Instant::now();
    loop {
        send(socket, &json!("Query")).await;
        let reply = answer(socket).await;
        let picture = &reply["Picture"];
        let frame = wakes.woke();
        if picture["state"]["frame"].as_u64() == Some(frame) {
            return picture.clone();
        }
        assert!(
            waited.elapsed() < HANG_GUARD, // guard
            "hang: no picture of frame {frame}"
        );
        block_in_place(|| wakes.wake_at(at)).unwrap();
        tokio::time::sleep(engine::BEAT).await; // let the snapshot reader poll
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn refused_starts_keep_the_authored_looks_the_play_and_its_dmx() {
    let _port = PORT.lock().await;
    let (mut socket, wakes, heard, stop, zero) = pixel_desk(1).await;
    saved_cue(&mut socket, RED).await;
    start(&mut socket, 1).await;
    shows(&wakes, &heard, zero, RED).await;
    let before = picture_at(&mut socket, &wakes, zero).await;
    assert_eq!(before["looks"].as_array().unwrap().len(), 1);
    assert_eq!(before["state"]["plays"].as_array().unwrap().len(), 1);

    let cases = [
        (
            "InvalidTiming",
            json!({"StartLook":{"look":1,"use":{"repeat":"Once"}}}),
        ),
        (
            "NotACommand",
            json!({"StartLook":{"look":1,"use":{"spread":101}}}),
        ),
    ];
    for (i, (reason, edit)) in cases.into_iter().enumerate() {
        let reply = command(&mut socket, edit).await;
        assert_eq!(reply, json!({"Refused": {"reason": reason}}), "case {i}");
        let at = zero + Duration::from_secs(i as u64 + 1);
        shows(&wakes, &heard, at, RED).await;
        let after = picture_at(&mut socket, &wakes, at).await;
        assert_eq!(after["looks"], before["looks"], "case {i}");
        assert_eq!(
            after["state"]["plays"], before["state"]["plays"],
            "case {i}"
        );
    }

    send(&mut socket, &json!("Stop")).await;
    wakes.run();
    stop.store(true, Ordering::Relaxed);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_rule_change_reclaims_a_once_use_kept_earlier_in_the_same_wake() {
    let _port = PORT.lock().await;
    let (mut socket, wakes, heard, stop, zero) = pixel_desk(1).await;
    saved_cue(&mut socket, RED).await;
    saved_cue(&mut socket, GREEN).await;
    full(&mut socket).await;
    let rules =
        |other| json!({"SetMixRules": {"rules":{"brightness":"Latest", "other_end":other}}});
    // Under Stay a once-use at each priority level is kept (#416).
    for (index, priority) in [(0, "Low"), (1, "Normal")] {
        let from = zero + Duration::from_secs(2 * index);
        accepted(&mut socket, rules("Stay")).await;
        accepted(&mut socket, wave(3, 1)).await;
        let level = json!({"SetPriorityLevel": {"look":3, "priority":priority}});
        accepted(&mut socket, level).await;
        let start_once = json!({"StartLook": {"look":3, "use":{"repeat":"Once"}}});
        let old = command(&mut socket, start_once).await["Started"]["play"].clone();
        assert!(old.is_object());
        shows(&wakes, &heard, from, RED).await;

        // The last wake saw Playing. At the next event the Wave has finished,
        // and the old rules keep it. The edit in this wake releases that sample.
        let end = from + Duration::from_secs(1);
        wakes.set_time(end);
        accepted(&mut socket, rules("Reveal")).await;
        shows(&wakes, &heard, end, [0, 0, 0]).await;
        accepted(&mut socket, json!({"RemoveLook": {"look":3}})).await;

        let next = start(&mut socket, 2).await;
        assert_eq!(next["slot"], old["slot"], "{priority}");
        assert_ne!(next["generation"], old["generation"], "{priority}");
        shows(&wakes, &heard, end + Duration::from_millis(100), GREEN).await;
        accepted(&mut socket, json!({"ReleaseHold":{"play":next}})).await;
    }
    send(&mut socket, &json!("Stop")).await;
    wakes.run();
    stop.store(true, Ordering::Relaxed);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_start_edit_and_restart_at_one_stamp_reach_one_frame() {
    let _port = PORT.lock().await;
    let (mut socket, wakes, heard, stop, zero) = pixel_desk(1).await;
    saved_cue(&mut socket, RED).await;
    saved_cue(&mut socket, BLUE).await;
    full(&mut socket).await;
    accepted(&mut socket, wave(3, 1)).await;

    wakes.set_time(zero);
    let old = start(&mut socket, 3).await;
    accepted(&mut socket, wave(3, 2)).await;
    let next = start(&mut socket, 3).await;
    assert_eq!(old["slot"], next["slot"]);
    assert_ne!(old["generation"], next["generation"]);
    accepted(&mut socket, json!({"ReleaseHold": {"play":old}})).await;

    shows(&wakes, &heard, zero, BLUE).await;
    let picture = picture_at(&mut socket, &wakes, zero).await;
    let plays = picture["state"]["plays"].as_array().unwrap();
    assert_eq!(plays.len(), 1);
    assert_eq!(plays[0]["play"], next);
    accepted(&mut socket, json!({"ReleaseHold": {"play":next}})).await;
    shows(&wakes, &heard, zero + Duration::from_secs(1), [0, 0, 0]).await;

    send(&mut socket, &json!("Stop")).await;
    wakes.run();
    stop.store(true, Ordering::Relaxed);
}

#[tokio::test(flavor = "multi_thread")]
async fn tiny_edits_leave_room_to_release_at_the_history_limit() {
    let _port = PORT.lock().await;
    let (mut socket, wakes, heard, stop, zero) = pixel_desk(1).await;
    saved_cue(&mut socket, RED).await;
    let linked = wave(2, 1);
    accepted(&mut socket, linked.clone()).await;
    let playing = start(&mut socket, 1).await;
    shows(&wakes, &heard, zero, RED).await;
    picture_at(&mut socket, &wakes, zero).await;

    // Renaming shares the compiled plan and queues no work on the tick.
    let mut refused = false;
    for n in 0..=engine::QUEUE {
        let mut rename = linked.clone();
        rename["PutPattern"]["name"] = json!(n.to_string());
        let reply = command(&mut socket, rename).await;
        if reply == json!({"Refused":{"reason":"WorkLimit"}})
            || reply == json!({"Refused":{"reason":"QueueFull"}})
        {
            refused = true;
            break;
        }
        assert_eq!(reply, json!("Accepted"));
    }
    accepted(&mut socket, json!({"ReleaseHold":{"play":playing}})).await;
    let now = zero + Duration::from_secs(1);
    shows(&wakes, &heard, now, [0, 0, 0]).await;
    picture_at(&mut socket, &wakes, now).await;
    accepted(&mut socket, linked).await;
    send(&mut socket, &json!("Stop")).await;
    wakes.run();
    stop.store(true, Ordering::Relaxed);
    assert!(refused, "tiny edits also need a finite revision count");
}
