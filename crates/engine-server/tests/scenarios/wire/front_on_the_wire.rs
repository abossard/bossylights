//! The front on the wire. A picture shows the show and the plays of its own snapshot, a
//! reader that falls behind keeps at most the history of hold presses, a press waits for
//! at most one edit turn queued before it, and a save that waits for the disk holds no
//! turn.

use crate::wire_common::{
    Socket, answer, behind, command, connect, held_edit_turn, record, send, serve,
};

use engine::{Engine, Wakes};
use engine_core::Universes;
use futures_util::{FutureExt, StreamExt};
use serde_json::{Value, json};
use tokio::sync::oneshot;
use tokio::task::block_in_place;

/// The picture of frame `frame` or a later one, without a wake: the reader paints it.
async fn painted(client: &mut Socket, frame: u64) -> Value {
    loop {
        send(client, &json!("Query")).await;
        let picture = answer(client).await["Picture"].clone();
        if picture["state"]["frame"].as_u64().unwrap() >= frame {
            return picture;
        }
    }
}

/// The picture of the next wake, after each command sent so far. A wake makes a picture
/// only if the reader asked for one before it: while it did not, more wakes go.
async fn next_picture(client: &mut Socket, wakes: &Wakes) -> Value {
    loop {
        let shown = painted(client, 0).await["state"]["frame"].as_u64().unwrap();
        block_in_place(|| wakes.wake()).unwrap();
        let picture = painted(client, shown + 1).await;
        if picture["state"]["frame"].as_u64() == Some(wakes.woke()) {
            return picture;
        }
    }
}

/// Holds the tick with a picture asked for: the next wake makes its picture.
async fn hold_ticks(client: &mut Socket, wakes: &Wakes) {
    block_in_place(|| wakes.hold()).unwrap();
    next_picture(client, wakes).await;
}

/// The saved cue stacks of a picture or a change, by number.
fn show(parts: &Value) -> Vec<Value> {
    parts["cues"]
        .as_array()
        .unwrap()
        .iter()
        .map(|saved| saved["stack"].clone())
        .collect()
}

/// The show that play in a picture or a change.
fn playing(parts: &Value) -> Vec<Value> {
    parts["state"]["plays"]
        .as_array()
        .unwrap()
        .iter()
        .map(|play| play["stack"].clone())
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_picture_joins_the_cue_stacks_and_holds_of_its_own_snapshot_when_revision_b_overtakes_it()
{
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
    hold_ticks(&mut desk, &wakes).await;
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

    // revision A: Record makes cue stack 1 green, and it plays. A's snapshot is taken
    let play = started(record(&mut desk, &[colour([0, u16::MAX, 0])]).await);
    block_in_place(|| wakes.wake()).unwrap();
    let a = wakes.woke();
    // revision B overtakes it before the reader paints it: Record makes cue stack 2 blue, then
    // both plays are released and cue stack 1 is removed
    let second = started(record(&mut desk, &[colour([0, 0, u16::MAX])]).await);
    for change in [
        json!({"ReleaseHold": {"play": second}}),
        json!({"ReleaseHold": {"play": play}}),
        json!({"RemoveStack": {"stack": 1}}),
    ] {
        assert_eq!(
            command(&mut desk, change.clone()).await,
            "Accepted",
            "{change}"
        );
    }
    let a = painted(&mut desk, a).await;
    let b = next_picture(&mut desk, &wakes).await;

    // (picture, saved cue stacks, the show that play, the bytes of pixel 1)
    let cases = [
        (&a, vec![json!(1)], vec![json!(1)], [0, 255, 0]),
        (&b, vec![json!(2)], vec![], [0, 0, 0]),
    ];
    for (picture, saved, plays, bytes) in cases {
        let frame = &picture["state"]["frame"];
        assert_eq!(show(picture), saved, "frame {frame}");
        assert_eq!(playing(picture), plays, "frame {frame}");
        assert_eq!(
            [0, 1, 2].map(|at| picture["frame"][0][at].as_u64().unwrap()),
            bytes,
            "frame {frame}"
        );
    }
    // Subscribe: the change of B's frame carries B's cue stacks and no play
    let frame = b["state"]["frame"].as_u64().unwrap();
    let changed = loop {
        let message = observer.next().await.unwrap().unwrap();
        let message: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
        let changed = &message["Changed"];
        if changed["state"]["frame"].as_u64() >= Some(frame) {
            break changed.clone();
        }
    };
    assert_eq!(show(&changed), [json!(2)]);
    assert_eq!(playing(&changed), Vec::<Value>::new());
    block_in_place(|| wakes.run());
}

/// A press that changes no hold: channel 1/5 at `value`.
fn press(value: u8) -> Value {
    json!({"SetChannel": {"channel": {"universe": 1, "address": 5}, "value": value}})
}

/// An edit: the empty group `name`.
fn group(name: &str) -> Value {
    json!({"SetGroup": {"name": name, "members": []}})
}

/// Holds the next write of the show file `file`, as on a slow disk. The receiver hears when
/// the write waits, the sender lets it go.
fn held_write(file: &std::path::Path) -> (oneshot::Receiver<()>, oneshot::Sender<()>) {
    let (reached, writing) = oneshot::channel();
    let (release, released) = oneshot::channel();
    engine_server::show::hold_write(file, reached, released);
    (writing, release)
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
    hold_ticks(presser, &wakes).await;
    let (mut held, release_holder) = held_edit_turn("turn holder");
    let (mut b_held, release_b) = held_edit_turn("turn b");
    send(holder, &json!({"Send": {"command": group("turn holder")}})).await;
    behind(&mut held, 0).await;
    send(first, &json!({"Send": {"command": group("turn a")}})).await;
    send(second, &json!({"Send": {"command": group("turn b")}})).await;
    behind(&mut held, 2).await;
    send(presser, &json!({"Send": {"command": press(77)}})).await;
    behind(&mut held, 3).await;

    release_holder.send(()).unwrap();
    behind(&mut b_held, 0).await;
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
/// is accepted. The client of the save itself hears that the engine works, and its presses
/// work too, also Play of a song. The picture has the file that the engine waits for.
#[tokio::test(flavor = "multi_thread")]
async fn a_save_that_waits_for_the_show_writer_holds_no_turn() {
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("Held save.bossylights");
    let (writing, release) = held_write(&file);
    let (engine, sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    let address = serve(engine, sender, None).await;
    let (mut saver, mut other) = (connect(address).await, connect(address).await);
    hold_ticks(&mut other, &wakes).await;
    crate::wire_common::silent_mp3(folder.path());
    let add = json!({"AddFolder": {"path": folder.path()}});
    for request in [add, json!({"OpenSong": {"song": 0}})] {
        send(&mut other, &request).await;
        assert_eq!(answer(&mut other).await, "Accepted", "{request}");
    }
    send(&mut saver, &json!({"SaveShowAs": {"path": file}})).await;
    // the writer waits, as on a slow disk
    writing.await.unwrap();

    assert_eq!(command(&mut other, press(77)).await, "Accepted");
    assert_eq!(next_picture(&mut other, &wakes).await["frame"][0][4], 77);
    assert_eq!(command(&mut other, group("save witness")).await, "Accepted");
    send(&mut saver, &json!({"Send": {"command": press(78)}})).await;
    send(&mut saver, &json!("PlaySong")).await;
    send(&mut saver, &json!("Alive")).await;
    assert_eq!(answer(&mut saver).await, "Alive");
    loop {
        let picture = next_picture(&mut other, &wakes).await;
        if picture["frame"][0][4] == 78
            && picture["open_song"]["runs"] == true
            && picture["file_waits"] == json!([file])
        {
            break;
        }
    }
    assert!(!file.exists(), "the save waits for the writer");
    release.send(()).unwrap();
    for reply in ["the save", "the press", "Play"] {
        assert_eq!(answer(&mut saver).await, "Accepted", "{reply}");
    }
    assert!(file.exists());
    assert_eq!(
        next_picture(&mut other, &wakes).await["file_waits"],
        json!([])
    );
    block_in_place(|| wakes.run());
}
