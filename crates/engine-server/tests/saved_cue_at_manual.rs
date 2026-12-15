//! M3 T2 end to end over the API: a recorded cue played on a fake DMX USB Pro.
//! Generic RGB at 1:37, full intensity and red in the programmer, then Record: the cue
//! plays 255 0 0. Released: the colour underneath (none): 0 0 0. Restarted from the show
//! file without the library: idle black, intensity held by hand, the saved cue played
//! again: the same bytes.

mod common;
mod test_text;
mod test_waits;

use common::{Heard, Socket, answer, command, connect, holds, open, record, send, taken};
use engine::Engine;
use engine_core::Universes;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use test_text::{PLAY_KEYS, PLAYING};
use tokio::task::JoinHandle;

type Served = JoinHandle<std::io::Result<Engine>>;

/// An engine serving `show`, with the test definitions when `library`, its DMX USB Pro
/// heard into `heard`.
async fn serve(
    show: &Path,
    library: bool,
    heard: &Heard,
    stop: &Arc<AtomicBool>,
) -> (Served, Socket) {
    let opens = open(Some(Arc::clone(heard)), Arc::clone(stop));
    let (engine, sender) = Engine::start_with(Universes::new(1).unwrap(), opens).unwrap();
    let definitions = library.then(|| {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixture-library/tests/definitions")
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let served = tokio::spawn(engine_server::serve(
        listener,
        engine,
        sender,
        definitions,
        Some(engine_server::show::Source::File(show.to_path_buf())),
    ));
    let mut socket = connect(address).await;
    let dmx = json!({"SetOutput": {
        "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
        "universes": {"first": 1, "count": 1}, "rate": null,
    }});
    assert_eq!(command(&mut socket, dmx).await, json!("Accepted"));
    (served, socket)
}

/// Waits until the adapter's last frame has `bytes` from 37 on.
async fn until_dmx(heard: &Heard, bytes: [u8; 3]) {
    loop {
        let dmx = heard.lock().unwrap().last().map(|c| [c[36], c[37], c[38]]);
        if dmx == Some(bytes) {
            return;
        }
        tokio::task::yield_now().await;
    }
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

/// Waits until the picture at `pointer` is `wanted`: a picture may be a frame behind
/// the wire. The picture can have more fields than `wanted` names.
async fn until_picture(socket: &mut Socket, pointer: &str, wanted: &Value) {
    loop {
        send(socket, &json!("Query")).await;
        let seen = answer(socket).await["Picture"].pointer(pointer).cloned();
        if seen.as_ref().is_some_and(|seen| holds(seen, wanted)) {
            return;
        }
    }
}

async fn stop(socket: &mut Socket, served: Served) {
    send(socket, &json!("Stop")).await;
    assert_eq!(answer(socket).await, json!("Stopping"));
    served.await.unwrap().unwrap();
}

fn show_file() -> PathBuf {
    let folder = std::env::temp_dir().join(format!("bossylights-m3-cue-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    folder.join("show.json")
}

#[tokio::test(flavor = "multi_thread")]
async fn a_recorded_red_cue_plays_255_0_0_releases_and_replays_after_a_restart() {
    let file = show_file();
    let heard: Heard = Arc::new(Mutex::new(Vec::new()));
    let stop_adapter = Arc::new(AtomicBool::new(false));
    let fixture = json!({"Fixture": {"fixture": 1}});
    let full = json!({"SetIntensity": {"target": fixture, "intensity": 65535}});
    let red = json!({"SetColour": {"target": fixture, "red": 65535, "green": 0, "blue": 0}});
    let start = json!({"StartLook": {"look": 1}});

    let (served, mut socket) = serve(&file, true, &heard, &stop_adapter).await;
    let par = json!({"Patch": {
        "name": "PAR 1", "maker": "Generic", "model": "Generic RGB", "mode": "RGB",
        "at": {"universe": 1, "address": 37},
    }});
    assert_eq!(
        once_read(&mut socket, &par).await,
        json!({"Patched": {"fixture": 1}})
    );
    // Record: the programmer becomes look 1, which plays at Normal
    let started = record(&mut socket, &[full.clone(), red]).await;
    let play = started["Started"]["play"].clone();
    assert!(play.is_object(), "{started}");
    until_dmx(&heard, [255, 0, 0]).await;
    until_picture(
        &mut socket,
        "/state/plays",
        &json!([{"play": play, "look": 1, "priority": "Normal", "state": "Playing"}]),
    )
    .await;
    until_picture(&mut socket, "/looks/0/look", &json!(1)).await;
    // the fixture a play shows cannot be unpatched
    assert_eq!(
        command(&mut socket, json!({"Unpatch": {"fixture": 1}})).await,
        json!({"Refused": {"reason": {"LookInUse": {"look": 1}}}})
    );

    let release = json!({"ReleaseHold": {"play": play}});
    assert_eq!(
        command(&mut socket, release.clone()).await,
        json!("Accepted")
    );
    until_dmx(&heard, [0, 0, 0]).await;
    // an ended play: a harmless no-op
    assert_eq!(command(&mut socket, release).await, json!("Accepted"));
    until_picture(&mut socket, "/state/plays", &json!([])).await;
    stop(&mut socket, served).await;

    stop_adapter.store(true, Ordering::Relaxed);
    // Restart without the library. Each adapter hears only its own engine.
    let heard = Heard::default();
    let stop_adapter = Arc::new(AtomicBool::new(false));
    let (served, mut socket) = serve(&file, false, &heard, &stop_adapter).await;
    send(&mut socket, &json!("Query")).await;
    assert_eq!(answer(&mut socket).await["Picture"]["show"], json!("Kept"));
    until_dmx(&heard, [0, 0, 0]).await;
    until_picture(&mut socket, "/state/plays", &json!([])).await;
    until_picture(&mut socket, "/looks/0/name", &json!("Cue stack 1")).await;
    assert!(taken(&command(&mut socket, full.clone()).await));
    let started = command(&mut socket, start.clone()).await;
    assert!(started["Started"]["play"].is_object(), "{started}");
    until_dmx(&heard, [255, 0, 0]).await;
    // Remove of a look that plays is one command: its play stops, and the look goes
    assert_eq!(
        command(&mut socket, json!({"RemoveLook": {"look": 1}})).await,
        json!("Accepted")
    );
    until_dmx(&heard, [0, 0, 0]).await;
    until_picture(&mut socket, "/state/plays", &json!([])).await;
    until_picture(&mut socket, "/looks", &json!([])).await;
    stop(&mut socket, served).await;
    stop_adapter.store(true, Ordering::Relaxed);
    let _ = std::fs::remove_dir_all(file.parent().unwrap());
}

/// A play test checks the look, the priority and the state of a play. It compares no
/// level, cue or start, because the action changes none of them, and it still checks
/// that a play has the state Playing.
#[test]
fn a_play_test_checks_the_look_the_priority_and_the_state_of_a_play_and_no_level_cue_or_start() {
    let source = include_str!("saved_cue_at_manual.rs");
    assert!(!source.is_empty(), "saved_cue_at_manual.rs has text");
    assert_eq!(
        PLAY_KEYS.iter().find(|key| source.contains(**key)),
        None,
        "saved_cue_at_manual.rs compares the level, the cue or the start of a play, and the action changes none of them"
    );
    assert!(
        source.contains(PLAYING),
        "saved_cue_at_manual.rs still checks that a play has the state Playing"
    );
}
