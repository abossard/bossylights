//! @LIBRARY-FAST: the engine reads the files of the fixture library side by side, on more
//! threads when the folder has more files. The test counts the threads of its own process,
//! so it is the only test in this file.

mod common;

use common::{connect, message, send};
use engine::Engine;
use engine_core::Universes;
use serde_json::{Value, json};
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use tokio::net::TcpListener;

/// The number of the thread that starts now: Rust numbers the threads of a process in the
/// order of their start.
fn number() -> u64 {
    let id = thread::spawn(|| thread::current().id()).join().unwrap();
    let digits: String = format!("{id:?}").matches(char::is_numeric).collect();
    digits.parse().unwrap()
}

/// How many threads an engine starts until it has read `folder`, and the state of its library.
async fn threads(folder: PathBuf) -> (u64, Value) {
    let before = number();
    let (engine, sender, _wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let served = engine_server::serve(listener, engine, sender, Some(folder), None);
    let served = tokio::spawn(served);
    let mut socket = connect(address).await;
    send(&mut socket, &json!("Subscribe")).await;
    let library = loop {
        // The first picture can say that the engine still reads. Then a later update has the end: an update with no change of the library has `null` for it.
        let reply = message(&mut socket).await;
        let picture = reply.get("Picture").or_else(|| reply.get("Changed"));
        if let Some(library) = picture.map(|picture| &picture["library"])
            && !library.is_null()
            && library != &json!("Reading")
        {
            break library.clone();
        }
    };
    let started = number() - before - 1;
    // A computer has 1 place for an engine, so this one ends before the next one starts.
    send(&mut socket, &json!("Stop")).await;
    drop(served.await.unwrap().unwrap());
    (started, library)
}

#[tokio::test]
async fn more_threads_read_more_files() {
    let definitions =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixture-library/tests/definitions");
    let folder = tempfile::tempdir().unwrap();
    let name = "Generic-Generic-RGB.qxf";
    fs::copy(definitions.join(name), folder.path().join(name)).unwrap();

    let (one, library) = threads(folder.path().to_path_buf()).await;
    assert_eq!(library, json!({"Read": {"read": 1, "failed": 0}}));
    let (many, library) = threads(definitions).await;
    assert_eq!(library, json!({"Read": {"read": 11, "failed": 2}}));
    println!("1 file: {one} threads, 11 files: {many} threads");
    assert!(
        many > one,
        "11 files got {many} threads and 1 file got {one}: the files are read one after the other"
    );
}
