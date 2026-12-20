//! The audio hash of a song file at the public API of the engine process: the request `AudioHash`
//! with a path reads the file, hashes it with the crate `song-fingerprint`, and keeps the hash by path
//! and file change time. The picture has a load report: `load.audio_hash` is `null` until the first hash, then a
//! `Summary` of the times of the hashes, with the `count` of the hashes that the engine made. A request that the
//! cache answers adds none to the count.
//! The song comes from the gitignored folder `.music/`. The copy goes into a temporary folder.
//! The test asserts no number for time or speed: it reads the count of the load report.

use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::fs::{self, File, Permissions};
use std::io::{BufRead, BufReader};
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::Duration;
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// The first song of `harness/out/phase-lab/TAGS.md` section 1 and its audio hash. The hash is the one
/// that `crates/song-fingerprint/tests/audio_hash.rs` takes from `audio_hash` in `tagexp.py`.
const SONG: &str =
    "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3";
const HASH: &str = "7c6bb9dba129cd05698a70d600d8cb02fc2c45ae28458cbab12536f5267005fc";

/// An engine process, killed when the test ends however it ends.
struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Starts an engine on a port that the system gives, and connects once it listens.
async fn engine() -> (Running, Socket) {
    let mut running = Running(
        Command::new(env!("CARGO_BIN_EXE_bossylights-engine"))
            .args([
                "--listen",
                "127.0.0.1:0",
                "--os2l",
                "127.0.0.1:0",
                "--os2l-name",
                &format!(
                    "Bossylights test {} {:?}",
                    std::process::id(),
                    std::thread::current().id()
                ),
            ])
            .stdout(Stdio::piped())
            .spawn()
            .unwrap(),
    );
    let mut line = String::new();
    BufReader::new(running.0.stdout.as_mut().unwrap())
        .read_line(&mut line)
        .unwrap();
    let address = line
        .split_once("listening on http://")
        .and_then(|(_, rest)| rest.split_once(','))
        .map(|(address, _)| address.to_string())
        .unwrap_or_else(|| panic!("not listening: {line}"));
    let (socket, _) = tokio_tungstenite::connect_async(format!("ws://{address}/api"))
        .await
        .unwrap();
    (running, socket)
}

/// The answer to `request`.
async fn ask(socket: &mut Socket, request: &Value) -> Value {
    socket
        .send(Message::text(request.to_string()))
        .await
        .unwrap();
    let message = socket.next().await.unwrap().unwrap();
    serde_json::from_str(message.to_text().unwrap()).unwrap()
}

/// How many hashes the load report of the picture counts now: 0 while `audio_hash` is `null`, then the `count` of its Summary.
async fn hash_count(socket: &mut Socket) -> usize {
    let picture = ask(socket, &json!("Query")).await;
    let report = &picture["Picture"]["load"]["audio_hash"];
    if report.is_null() {
        return 0;
    }
    let count = report["count"].as_u64().unwrap_or_else(|| {
        panic!("the load report of the audio hashes is null or a Summary with a count: {report}")
    });
    usize::try_from(count).expect("the count fits in usize")
}

/// The answer to the request for the audio hash of the file at `path`.
async fn audio_hash(socket: &mut Socket, path: &Path) -> Value {
    ask(
        socket,
        &json!({"AudioHash": {"path": path.to_str().unwrap()}}),
    )
    .await
}

#[tokio::test]
async fn a_second_request_for_the_same_file_reads_no_file_and_a_new_change_time_hashes_again() {
    let music = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.music");
    let folder = tempfile::tempdir().expect("the folder of the copy");
    let copy = folder.path().join("copy.mp3");
    fs::copy(music.join(SONG), &copy).unwrap_or_else(|error| panic!("{SONG}: {error}"));
    let (_running, mut socket) = engine().await;
    let answer = json!({"AudioHash": {"hash": HASH}});

    let before = hash_count(&mut socket).await;
    assert_eq!(
        audio_hash(&mut socket, &copy).await,
        answer,
        "the first request: the audio hash of the song"
    );
    assert_eq!(
        hash_count(&mut socket).await,
        before + 1,
        "the first request makes 1 hash"
    );

    // The file has no read permission now: its change time stays, and a read would fail.
    fs::set_permissions(&copy, Permissions::from_mode(0o000)).unwrap();
    let again = audio_hash(&mut socket, &copy).await;
    fs::set_permissions(&copy, Permissions::from_mode(0o644)).unwrap();
    assert_eq!(
        again, answer,
        "the second request: the same hash from the cache"
    );
    assert_eq!(
        hash_count(&mut socket).await,
        before + 1,
        "the second request makes no hash"
    );

    let changed = fs::metadata(&copy).unwrap().modified().unwrap() + Duration::from_secs(3600);
    File::options()
        .write(true)
        .open(&copy)
        .unwrap()
        .set_modified(changed)
        .unwrap();
    assert_eq!(
        audio_hash(&mut socket, &copy).await,
        answer,
        "a new change time: the same hash, as the audio is the same"
    );
    assert_eq!(
        hash_count(&mut socket).await,
        before + 2,
        "a new change time makes a second hash"
    );
}
