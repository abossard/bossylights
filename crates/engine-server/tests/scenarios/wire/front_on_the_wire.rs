//! The front on the wire. A picture shows the looks and the plays of its own snapshot, a
//! reader that falls behind keeps at most the history of hold presses, a press waits for
//! at most one edit turn queued before it, and a save that waits for the disk holds no
//! turn.

use crate::wire_common::{
    HANG_GUARD, Socket, answer, command, connect, record, send, serve, taken,
};

use engine::{Engine, Universes, Wakes};
use futures_util::{FutureExt, StreamExt};
use serde_json::{Value, json};
use std::time::Instant;
use tokio::sync::{oneshot, watch};
use tokio::task::block_in_place;
use tokio::time::timeout;

/// The picture of frame `frame` or a later one, without a wake: the reader paints it.
async fn painted(client: &mut Socket, frame: u64) -> Value {
    let started = Instant::now();
    loop {
        send(client, &json!("Query")).await;
        let picture = answer(client).await["Picture"].clone();
        if picture["state"]["frame"].as_u64().unwrap() >= frame {
            return picture;
        }
        assert!(
            started.elapsed() < HANG_GUARD,
            "hang: no picture of frame {frame}"
        ); // guard
        tokio::time::sleep(engine::BEAT / 2).await; // let the reader poll
    }
}

/// The picture of the next wake, after each command sent so far.
async fn next_picture(client: &mut Socket, wakes: &Wakes) -> Value {
    block_in_place(|| wakes.wake()).unwrap();
    painted(client, wakes.woke()).await
}

/// The saved looks of a picture or a change, by number.
fn looks(parts: &Value) -> Vec<Value> {
    parts["looks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|saved| saved["look"].clone())
        .collect()
}

/// The looks that play in a picture or a change.
fn playing(parts: &Value) -> Vec<Value> {
    parts["state"]["plays"]
        .as_array()
        .unwrap()
        .iter()
        .map(|play| play["look"].clone())
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_picture_joins_the_looks_and_holds_of_its_own_snapshot_when_revision_b_overtakes_it() {
    let (engine, sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    let address = serve(engine, sender, None).await;
    let (mut desk, mut observer) = (connect(address).await, connect(address).await);
    let strip = json!({"PatchStrip": {"name": "pixel", "pixels": 1, "color": "Rgb",
        "at": {"universe": 1, "address": 1}}});
    assert_eq!(
        command(&mut desk, strip).await,
        json!({"Patched": {"fixture": 1}})
    );
    block_in_place(|| wakes.hold()).unwrap();
    send(&mut observer, &json!("Subscribe")).await;
    assert!(answer(&mut observer).await["Picture"].is_object());
    let colour = |[red, green, blue]: [u16; 3]| {
        json!({"SetColour": {"target": {"Fixture": {"fixture": 1}},
            "red": red, "green": green, "blue": blue}})
    };
    let started = |reply: Value| {
        let play = reply["Started"]["play"].clone();
        assert!(play.is_object(), "Record: {reply}");
        play
    };

    // revision A: Record makes look 1 green, and it plays. A's snapshot is taken
    let play = started(record(&mut desk, &[colour([0, u16::MAX, 0])]).await);
    block_in_place(|| wakes.wake()).unwrap();
    let a = wakes.woke();
    // revision B overtakes it before the reader paints it: Record makes look 2 blue, then
    // both plays are released and look 1 is removed
    let second = started(record(&mut desk, &[colour([0, 0, u16::MAX])]).await);
    for change in [
        json!({"ReleaseHold": {"play": second}}),
        json!({"ReleaseHold": {"play": play}}),
        json!({"RemoveLook": {"look": 1}}),
    ] {
        assert_eq!(
            command(&mut desk, change.clone()).await,
            "Accepted",
            "{change}"
        );
    }
    let a = painted(&mut desk, a).await;
    let b = next_picture(&mut desk, &wakes).await;

    // (picture, saved looks, the looks that play, the bytes of pixel 1)
    let cases = [
        (&a, vec![json!(1)], vec![json!(1)], [0, 255, 0]),
        (&b, vec![json!(2)], vec![], [0, 0, 0]),
    ];
    for (picture, saved, plays, bytes) in cases {
        let frame = &picture["state"]["frame"];
        assert_eq!(looks(picture), saved, "frame {frame}");
        assert_eq!(playing(picture), plays, "frame {frame}");
        assert_eq!(
            [0, 1, 2].map(|at| picture["frame"][0][at].as_u64().unwrap()),
            bytes,
            "frame {frame}"
        );
    }
    // Subscribe: the change of B's frame carries B's looks and no play
    let frame = b["state"]["frame"].as_u64().unwrap();
    let changed = tokio::time::timeout(HANG_GUARD, async {
        loop {
            let message = observer.next().await.unwrap().unwrap();
            let message: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
            let changed = &message["Changed"];
            if changed["state"]["frame"].as_u64() >= Some(frame) {
                return changed.clone();
            }
        }
    })
    .await
    .expect("hang: no change of B's frame");
    assert_eq!(looks(&changed), [json!(2)]);
    assert_eq!(playing(&changed), Vec::<Value>::new());
    block_in_place(|| wakes.run());
}

/// A rig on the wire: an RGB strip of `pixels` from 1/1, fixture 1.
struct Rig {
    name: &'static str,
    patch: Value,
    target: Value,
}

fn strip(name: &'static str, pixels: u16) -> Rig {
    Rig {
        name,
        patch: json!({"PatchStrip": {"name": "pixel", "pixels": pixels, "color": "Rgb",
            "at": {"universe": 1, "address": 1}}}),
        target: json!({"Fixture": {"fixture": 1}}),
    }
}

/// What the operator does when the history is full.
#[derive(Clone, Copy, Debug)]
enum Then {
    /// Release all: a release that the spare pays for.
    ReleaseAll,
    /// A channel set: a press that changes no hold.
    SetChannel,
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stalled_reader_holds_at_most_the_history_of_hold_presses() {
    let refused = json!({"Refused": {"reason": "WorkLimit"}});
    let mut filled = Vec::new();
    for (rig, then) in [
        (strip("2 pixels", 2), Then::ReleaseAll),
        (strip("2 pixels", 2), Then::SetChannel),
        (strip("32 pixels", 32), Then::ReleaseAll),
    ] {
        let case = format!("{}, {then:?}", rig.name);
        let (engine, sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        let address = serve(engine, sender, None).await;
        let mut desk = connect(address).await;
        assert_eq!(
            command(&mut desk, rig.patch).await,
            json!({"Patched": {"fixture": 1}}),
            "{case}"
        );
        // The tick stops: the reader takes no new snapshot and keeps the moment of each
        // press. The picture of one more wake is after the patch: no moment waits.
        block_in_place(|| wakes.hold()).unwrap();
        next_picture(&mut desk, &wakes).await;
        let hold = |intensity: u16| json!({"SetIntensity": {"target": rig.target, "intensity": intensity}});

        // Hold presses until the history is full. The queue still has room.
        let mut presses = 0;
        let mut grab = Value::Null;
        let started = Instant::now();
        loop {
            let reply = command(&mut desk, hold(u16::MAX - presses)).await;
            if !taken(&reply) {
                assert_eq!(
                    reply, refused,
                    "{case}: the history is full before the queue"
                );
                break;
            }
            if presses == 0 {
                grab = reply["Grabbed"]["grab"].clone();
            }
            presses += 1;
            assert!(started.elapsed() < HANG_GUARD, "hang: {case}"); // guard
        }
        assert!(presses > 0, "{case}");
        filled.push(presses);
        // letting go of a fader keeps its value, so it pays as a hold
        let end_grab = json!({"EndGrab": {"grab": grab}});
        assert_eq!(
            command(&mut desk, end_grab.clone()).await,
            refused,
            "{case}"
        );

        let picture = match then {
            Then::ReleaseAll => {
                // a release still goes, paid from the spare, and only one
                let release_all = command(&mut desk, json!("ReleaseAll")).await;
                assert_eq!(release_all, "Accepted", "{case}");
                let release = json!({"ReleaseIntensity": {"target": rig.target}});
                for press in [end_grab, release, hold(u16::MAX)] {
                    assert_eq!(
                        command(&mut desk, press).await,
                        refused,
                        "{case}: spare used"
                    );
                }
                let picture = next_picture(&mut desk, &wakes).await;
                assert_eq!(
                    picture["lights"],
                    json!([]),
                    "{case}: no light holds a part"
                );
                picture
            }
            Then::SetChannel => {
                let set = json!({"SetChannel": {"channel": {"universe": 1, "address": 3},
                    "value": 7}});
                assert_eq!(command(&mut desk, set).await, "Accepted", "{case}");
                let picture = next_picture(&mut desk, &wakes).await;
                assert_eq!(picture["frame"][0][2], 7, "{case}: in the next frame");
                assert_ne!(picture["lights"], json!([]), "{case}: the holds stay");
                picture
            }
        };
        // the reader painted the frame of every press: each moment goes, a hold press is
        // taken again
        let frame = &picture["state"]["frame"];
        let reply = command(&mut desk, hold(u16::MAX)).await;
        assert!(taken(&reply), "{case}, frame {frame}: {reply}");
        block_in_place(|| wakes.run());
        send(&mut desk, &json!("Stop")).await;
        assert_eq!(answer(&mut desk).await, "Stopping", "{case}");
    }
    // a hold press pays the same, whatever lights it holds
    assert!(
        filled.iter().all(|presses| *presses == filled[0]),
        "hold presses before the history is full: {filled:?}"
    );
}

/// A press that changes no hold: channel 1/5 at `value`.
fn press(value: u8) -> Value {
    json!({"SetChannel": {"channel": {"universe": 1, "address": 5}, "value": value}})
}

/// An edit: the empty group `name`.
fn group(name: &str) -> Value {
    json!({"SetGroup": {"name": name, "members": []}})
}

/// Holds the next edit of the group `name` at its edit turn, with the gate and the front.
/// While it holds them, the receiver gives the number of turns that wait behind it. The
/// sender lets it go. The group names are unique in the tests of this process.
fn held_edit_turn(name: &str) -> (watch::Receiver<Option<usize>>, oneshot::Sender<()>) {
    let (waiting, behind) = watch::channel(None);
    let (release, released) = oneshot::channel();
    engine_server::hold_edit_turn(name, waiting, released);
    (behind, release)
}

/// Waits until the held edit turn holds the front and `turns` turns wait behind it.
async fn behind(held: &mut watch::Receiver<Option<usize>>, turns: usize, what: &str) {
    timeout(HANG_GUARD, held.wait_for(|waiting| *waiting >= Some(turns)))
        .await
        .unwrap_or_else(|_| panic!("hang: {what}"))
        .unwrap();
}

/// Holds the next write of the show file `file`, as on a slow disk. The receiver hears when
/// the write waits, the sender lets it go.
fn held_write(file: &std::path::Path) -> (oneshot::Receiver<()>, oneshot::Sender<()>) {
    let (reached, writing) = oneshot::channel();
    let (release, released) = oneshot::channel();
    engine_server::show::hold_write(file, reached, released);
    (writing, release)
}

/// Waits until the held write waits.
async fn waits(held: oneshot::Receiver<()>, what: &str) {
    timeout(HANG_GUARD, held)
        .await
        .unwrap_or_else(|_| panic!("hang: {what} does not wait"))
        .unwrap();
}

/// Row 5 and row O1 of the failure list of docs/history/process/plans/530.md: an edit turn
/// holds the gate and the front, and edit turns a and b and a press queue behind it. When
/// it lets go, the press goes before b: a press waits for at most one edit turn. The press
/// is in the very next frame before the edit of b is accepted.
#[tokio::test(flavor = "multi_thread")]
async fn a_press_behind_an_edit_turn_is_in_the_very_next_frame() {
    let (engine, sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    let address = serve(engine, sender, None).await;
    // A connection admits its requests in order: one connection for each request. A
    // Query is answered once the connection has its hand, a press turn at the front.
    let mut clients = Vec::new();
    for _ in 0..4 {
        let mut client = connect(address).await;
        send(&mut client, &json!("Query")).await;
        assert!(answer(&mut client).await["Picture"].is_object());
        clients.push(client);
    }
    let [holder, first, second, presser] = &mut clients[..] else {
        unreachable!("4 clients");
    };
    block_in_place(|| wakes.hold()).unwrap();
    let (mut held, release_holder) = held_edit_turn("turn holder");
    let (mut b_held, release_b) = held_edit_turn("turn b");
    send(holder, &json!({"Send": {"command": group("turn holder")}})).await;
    behind(&mut held, 0, "the holder holds no turn").await;
    send(first, &json!({"Send": {"command": group("turn a")}})).await;
    send(second, &json!({"Send": {"command": group("turn b")}})).await;
    behind(&mut held, 2, "edit turns a and b do not queue").await;
    send(presser, &json!({"Send": {"command": press(77)}})).await;
    behind(&mut held, 3, "the press does not queue").await;

    release_holder.send(()).unwrap();
    behind(&mut b_held, 0, "edit turn b holds no turn").await;
    // b holds its turn now: the press went before it
    assert_eq!(answer(presser).await, "Accepted");
    assert_eq!(next_picture(presser, &wakes).await["frame"][0][4], 77);
    assert!(
        second.next().now_or_never().is_none(),
        "the edit of b is accepted before the press is in a frame"
    );
    release_b.send(()).unwrap();
    for client in [holder, first, second] {
        assert_eq!(answer(client).await, "Accepted");
    }
    block_in_place(|| wakes.run());
}

/// Row W of docs/history/process/plans/530.md: a save that waits for the writer of the
/// show holds no turn. A press of a second client is in the very next frame, and its edit
/// is accepted.
#[tokio::test(flavor = "multi_thread")]
async fn a_save_that_waits_for_the_show_writer_holds_no_turn() {
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("Held save.bossylights");
    let (writing, release) = held_write(&file);
    let (engine, sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    let address = serve(engine, sender, None).await;
    let (mut saver, mut other) = (connect(address).await, connect(address).await);
    block_in_place(|| wakes.hold()).unwrap();
    send(&mut saver, &json!({"SaveShowAs": {"path": file}})).await;
    // the writer waits, as on a slow disk
    waits(writing, "the writer").await;

    assert_eq!(command(&mut other, press(77)).await, "Accepted");
    assert_eq!(next_picture(&mut other, &wakes).await["frame"][0][4], 77);
    assert_eq!(command(&mut other, group("save witness")).await, "Accepted");
    assert!(!file.exists(), "the save waits for the writer");
    release.send(()).unwrap();
    assert_eq!(answer(&mut saver).await, "Accepted");
    assert!(file.exists());
    block_in_place(|| wakes.run());
}
