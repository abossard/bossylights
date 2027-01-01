//! The show that the desk opens at startup and the changes it keeps when it stops.

mod common;
mod test_waits;

use common::{Socket, advance, answer, busy, command, connect, on_one_base, open, send};
use engine::{Engine, Sender};
use engine_core::Universes;
use engine_server::{Files, FxFolders, Sources, Virtual, serve_on, serve_with, show};
use serde_json::{Value, json};
use std::fs;
use std::net::{Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use tokio::net::TcpListener;
use tokio::task::{JoinHandle, block_in_place};

const GARAGE: &[u8] = include_bytes!("../../../e2e/garage.bossylights");

type Server = JoinHandle<std::io::Result<engine::Engine>>;

async fn start(locator: &Path) -> (Socket, Server) {
    let (engine, sender, clock) = Virtual::start(Universes::new(5).unwrap()).unwrap();
    serve(engine, sender, Some(clock), locator).await
}

async fn serve(
    engine: Engine,
    sender: Sender,
    clock: Option<Virtual>,
    locator: &Path,
) -> (Socket, Server) {
    let (_, desk, server) = served(engine, sender, clock, locator).await;
    (desk, server)
}

async fn served(
    engine: Engine,
    sender: Sender,
    clock: Option<Virtual>,
    locator: &Path,
) -> (SocketAddr, Socket, Server) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let server = tokio::spawn(serve_on(
        listener,
        engine,
        sender,
        clock,
        None,
        Some(show::Source::Locator(locator.to_owned())),
    ));
    (address, connect(address).await, server)
}

async fn picture(desk: &mut Socket) -> Value {
    send(desk, &json!("Query")).await;
    // If the server omits the picture, the refusal arrives in its place.
    send(desk, &Value::Null).await;
    let mut reply = answer(desk).await;
    assert!(
        reply["Picture"].is_object(),
        "expected Picture, got {reply}"
    );
    assert_eq!(
        answer(desk).await,
        json!({"Refused": {"reason": "NotACommand"}})
    );
    reply["Picture"].take()
}

async fn stop(mut desk: Socket, server: Server) {
    send(&mut desk, &json!("Stop")).await;
    assert_eq!(answer(&mut desk).await, "Stopping");
    drop(server.await.unwrap().unwrap());
}

/// The first picture must identify the show. Stop must save the edit to that file.
async fn check_locator(case: &str, active: &Path, bytes: &[u8], recent: Option<&[&Path]>) {
    let locator = active.with_file_name("show-location");
    fs::write(&locator, bytes).unwrap();
    fs::write(active, GARAGE).unwrap();
    let (mut desk, server) = start(&locator).await;
    let opened = picture(&mut desk).await;
    if let Some(paths) = recent {
        assert_eq!(opened["show"], "Kept", "{case}");
        assert_eq!(opened["patch"][2]["name"], "UV wash", "{case}");
        assert_eq!(opened["patch"][2]["address"], 27, "{case}");
        assert!(
            opened["recent_files"] == json!(paths),
            "{case}: expected the other files in order"
        );
        let edit = json!({"Move": {"fixtures": [3], "at": {"universe": 1, "address": 100}}});
        assert_eq!(command(&mut desk, edit).await, "Accepted", "{case}");
    } else {
        assert_eq!(
            opened["show"],
            json!({"LeftAlone": {"why": {"Broken": {"line": 1, "column": 1}}}}),
            "{case}"
        );
        assert_eq!(opened["patch"], json!([]), "{case}");
        assert_eq!(opened["recent_files"], json!([]), "{case}");
    }
    stop(desk, server).await;
    let saved: Value = serde_json::from_slice(&fs::read(active).unwrap()).unwrap();
    let address = if recent.is_some() { 100 } else { 27 };
    assert_eq!(saved["patch"][2]["at"]["address"], address, "{case}");
    assert!(
        fs::read(&locator).unwrap() == bytes,
        "{case}: locator changed"
    );
    assert_eq!(
        fs::read_dir(active.parent().unwrap()).unwrap().count(),
        2,
        "{case}"
    );
}

/// @SHOW-OPEN @SHOW-RECENT: The first file is current. The other files are newest first.
#[tokio::test]
async fn the_locator_restores_the_active_show_and_order_of_recent_files() {
    const MOST_PATH: usize = 128 * 1024;
    let folder = tempfile::tempdir().unwrap();
    let show = |name: &str| folder.path().join(format!("{name}.bossylights"));
    let active = show("Garage");
    let line = format!("{}\n", active.display());
    check_locator("one line", &active, line.as_bytes(), Some(&[])).await;

    let [fri, wed, mon, sun, sat, thu] = ["Fri", "Wed", "Mon", "Sun", "Sat", "Thu"].map(show);
    let wrong = active.with_extension("json");
    let relative = Path::new("old.bossylights");
    // Count path bytes after JSON decoding. Each control character needs a six-byte escape.
    let long = |bytes: usize| show(&"\u{1}".repeat(bytes - show("").as_os_str().len()));
    let cases: &[(&str, &[&Path], bool)] = &[
        (
            "five recent files",
            &[&active, &fri, &wed, &mon, &sun, &long(MOST_PATH)],
            true,
        ),
        (
            "six recent files",
            &[&active, &fri, &wed, &mon, &sun, &sat, &thu],
            false,
        ),
        ("wrong current extension", &[&wrong, &fri], false),
        ("relative recent path", &[&active, &fri, relative], false),
        (
            "recent path one byte too long",
            &[&active, &fri, &long(MOST_PATH + 1)],
            false,
        ),
    ];
    for &(case, paths, kept) in cases {
        let bytes = serde_json::to_vec(paths).unwrap();
        check_locator(case, &active, &bytes, kept.then_some(&paths[1..])).await;
    }

    // The byte limit includes six quoted paths with six-byte escapes, five commas,
    // two brackets and one LF. Keep the JSON valid on both sides of the limit.
    const QUOTED: usize = 2 + MOST_PATH * 6;
    const LIMIT: usize = 6 * QUOTED + 5 + 2 + 1;
    let mut bytes = serde_json::to_vec(&[&active, &fri]).unwrap();
    bytes.resize(LIMIT - 1, b' ');
    bytes.push(b'\n');
    check_locator("at the byte limit", &active, &bytes, Some(&[&fri])).await;
    bytes.push(b' ');
    check_locator("one byte over", &active, &bytes, None).await;

    // The first show of a desk, renamed while the desk was closed: no empty show under its old name.
    let folder = tempfile::tempdir().unwrap();
    let [locator, first, renamed] =
        ["show-location", "Show.bossylights", "Friday.bossylights"].map(|n| folder.path().join(n));
    let (mut desk, server) = start(&locator).await;
    send(&mut desk, &json!("RetrySave")).await;
    assert_eq!(answer(&mut desk).await, "Accepted", "the first save");
    stop(desk, server).await;
    fs::rename(&first, &renamed).unwrap();
    let named = fs::read(&locator).unwrap();

    let (mut desk, server) = start(&locator).await;
    let gone = picture(&mut desk).await;
    assert_eq!(
        (&gone["show"], &gone["show_name"], &gone["patch"]),
        (&json!("Gone"), &json!("Show"), &json!([])),
        "renamed while closed"
    );
    stop(desk, server).await;
    assert!(!first.exists(), "no second file");
    assert_eq!(fs::read(&locator).unwrap(), named, "renamed while closed");

    let (mut desk, server) = start(&locator).await;
    send(&mut desk, &json!({"OpenShow": {"path": renamed}})).await;
    assert_eq!(answer(&mut desk).await, "Accepted", "Open");
    assert_eq!(picture(&mut desk).await["show_name"], "Friday", "Open");
    stop(desk, server).await;
    assert!(!first.exists(), "no second file after Open");
}

/// @SHOW-OPEN @SHOW-NEW: Only a missing file starts empty. Open restores the Song list.
#[tokio::test]
async fn opening_a_show_replaces_the_song_list_and_closes_the_open_song() {
    let folder = tempfile::tempdir().unwrap();
    let garage = folder.path().join("Garage.bossylights");
    let other = folder.path().join("Saturday.bossylights");
    let mut show: Value = serde_json::from_slice(GARAGE).unwrap();
    show["songs"] = json!([{
        "path": folder.path().join("Friday.mp3"), "hash": "ab".repeat(32),
        "title": "Friday", "length": 180_000
    }]);
    fs::write(&garage, serde_json::to_vec(&show).unwrap()).unwrap();
    let (mut desk, server) = start(&folder.path().join("show-location")).await;
    let first = picture(&mut desk).await;
    assert_eq!(first["show"], "Kept");
    assert_eq!(first["patch"], json!([]));
    assert_eq!(first["songs"], json!([]));

    send(&mut desk, &json!({"OpenShow": {"path": garage}})).await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    let opened = picture(&mut desk).await;
    assert_eq!(opened["songs"][0]["title"], "Friday");
    assert_eq!(opened["songs"][0]["length"], 180_000);
    send(&mut desk, &json!({"OpenSong": {"song": 0}})).await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    assert_eq!(picture(&mut desk).await["open_song"]["song"], 0);

    send(&mut desk, &json!({"NewShow": {"path": other}})).await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    let fresh = picture(&mut desk).await;
    assert_eq!(fresh["songs"], json!([]));
    assert_eq!(fresh["open_song"].get("song"), Some(&Value::Null));
    stop(desk, server).await;
}

/// A garage show with 2 songs, whose audio hashes are "ab" and "cd" 32 times, and its locator.
fn two_songs(folder: &Path) -> PathBuf {
    let file = folder.join("Garage.bossylights");
    let mut show: Value = serde_json::from_slice(GARAGE).unwrap();
    show["songs"] = ["ab", "cd"]
        .map(|hash| {
            json!({
                "path": folder.join("Friday.mp3"), "hash": hash.repeat(32),
                "title": hash, "length": 180_000
            })
        })
        .into();
    fs::write(&file, serde_json::to_vec(&show).unwrap()).unwrap();
    let locator = folder.join("show-location");
    fs::write(&locator, serde_json::to_vec(&[&file]).unwrap()).unwrap();
    locator
}

/// @STATE-DESIGN: The Playhead is the only source of the open song. The tick holds between the press
/// and its frame, so a picture of this time has the song before it, with the Playhead of this song.
#[tokio::test(flavor = "multi_thread")]
async fn a_picture_never_has_the_song_that_opens_with_the_playhead_of_the_song_before_it() {
    let folder = tempfile::tempdir().unwrap();
    let locator = two_songs(folder.path());
    let (engine, sender, wakes) =
        Engine::start_stepped(Universes::new(5).unwrap(), open(None)).unwrap();
    let (mut desk, server) = serve(engine, sender, None, &locator).await;
    for request in [
        json!({"OpenSong": {"song": 0}}),
        json!({"JumpSong": {"at": 60_000}}),
        json!("PlaySong"),
    ] {
        send(&mut desk, &request).await;
        assert_eq!(answer(&mut desk).await, "Accepted", "{request}");
    }
    let runs = |open: &Value| open["runs"] == true && open["playhead"].as_u64() >= Some(60_000);
    while !runs(&picture(&mut desk).await["open_song"]) {
        tokio::task::yield_now().await;
    }

    block_in_place(|| wakes.hold()).unwrap();
    send(&mut desk, &json!({"OpenSong": {"song": 1}})).await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    let before = picture(&mut desk).await["open_song"].take();
    assert!(
        before["song"] == 0 && runs(&before),
        "before the frame of the press: {before}"
    );

    wakes.run();
    let opened = loop {
        let open = picture(&mut desk).await["open_song"].take();
        if open["song"] == 1 {
            break open;
        }
        tokio::task::yield_now().await;
    };
    assert_eq!(
        (&opened["playhead"], &opened["runs"]),
        (&json!(0), &json!(false)),
        "after the frame of the press"
    );
    stop(desk, server).await;
}

/// SONG-CUES: a new cue of a song keeps the song and the Playhead of the press while its edit is
/// prepared. When another client opens another song, it is refused and no song gets a cue. When
/// another edit comes first, the desk prepares it again, for the same song and the same Playhead.
#[test]
fn a_new_cue_of_a_song_keeps_the_song_and_the_playhead_of_the_press() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .max_blocking_threads(1)
        .enable_all()
        .build()
        .unwrap();
    let group = json!({"SetGroup": {"name": "Pair", "members": [{"Fixture": {"fixture": 1}}]}});
    // (what another client does while the edit is prepared, whether the new cue is taken, the cues)
    let cases = [
        (
            "another song",
            json!({"OpenSong": {"song": 1}}),
            false,
            vec![],
        ),
        (
            "another Playhead",
            json!({"JumpSong": {"at": 20_000}}),
            true,
            vec![("ab".repeat(32), 8_000)],
        ),
    ];
    let mut wrong = Vec::new();
    for (case, meanwhile, takes, cues) in cases {
        runtime.block_on(async {
            let folder = tempfile::tempdir().unwrap();
            let locator = two_songs(folder.path());
            let (engine, sender, clock) = Virtual::start(Universes::new(5).unwrap()).unwrap();
            let (address, mut desk, server) = served(engine, sender, Some(clock), &locator).await;
            for request in [
                json!({"OpenSong": {"song": 0}}),
                json!({"JumpSong": {"at": 8_000}}),
            ] {
                send(&mut desk, &request).await;
                assert_eq!(answer(&mut desk).await, "Accepted", "{case}: {request}");
            }
            // the cue stack 1
            let red = json!({"SetColour": {"target": {"Fixture": {"fixture": 5}},
                "red": 65535, "green": 0, "blue": 0}});
            for request in [red, json!("Record")] {
                let reply = command(&mut desk, request).await;
                assert!(reply.get("Refused").is_none(), "{case}: {reply}");
            }

            let pool = busy().await;
            let add = json!({"EditSongCues": {"edit": {"Add": {"stacks": [[1, 1]]}}}});
            let edits = [group.clone(), add];
            let [mut other, mut presses] = on_one_base(address, case, edits).await;
            send(&mut desk, &meanwhile).await;
            assert_eq!(answer(&mut desk).await, "Accepted", "{case}");
            drop(pool);
            assert_eq!(answer(&mut other).await, "Accepted", "{case}");
            let reply = answer(&mut presses).await;
            advance(address, 100).await;

            let after = picture(&mut desk).await;
            let songs = after["song_cues"].as_array().unwrap().iter();
            let has: Vec<_> = songs
                .flat_map(|of| {
                    of["cues"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .map(move |cue| (of, cue))
                })
                .map(|(of, cue)| {
                    let song = of["song"].as_str().unwrap().to_owned();
                    (song, cue["time"].as_u64().unwrap())
                })
                .collect();
            if (reply.get("Refused").is_none(), &has) != (takes, &cues) {
                wrong.push(format!("{case}: {reply}, the cues {has:?}"));
            }
            stop(desk, server).await;
        });
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// SONG-CUES: a command that comes directly after another one on the same connection sees what that
/// one did, also before the frame of it. The tick holds while the 2 commands come.
#[tokio::test(flavor = "multi_thread")]
async fn a_new_cue_goes_to_the_song_and_the_playhead_that_the_press_before_it_gave() {
    let add = json!({"Send": {"command":
        {"EditSongCues": {"edit": {"Add": {"stacks": [[1, 1]]}}}}}});
    let other = json!({"OpenSong": {"song": 1}});
    let jump = json!({"JumpSong": {"at": 20_000}});
    let group = json!({"SetGroup": {"name": "Pair", "members": [{"Fixture": {"fixture": 1}}]}});
    // (the 2 commands, the song of the new cue and its time)
    let cases = [
        ([&other, &add], ("cd", 0)),
        ([&add, &other], ("ab", 8_000)),
        ([&jump, &add], ("ab", 20_000)),
        ([&add, &jump], ("ab", 8_000)),
    ];
    let mut wrong = Vec::new();
    for (presses, (song, time)) in cases {
        let case = format!("{}, then {}", presses[0], presses[1]);
        let folder = tempfile::tempdir().unwrap();
        let locator = two_songs(folder.path());
        let (engine, sender, wakes) =
            Engine::start_stepped(Universes::new(5).unwrap(), open(None)).unwrap();
        let (address, mut desk, server) = served(engine, sender, None, &locator).await;
        let mut other_desk = connect(address).await;
        // the cue stack 1
        let red = json!({"SetColour": {"target": {"Fixture": {"fixture": 5}},
            "red": 65535, "green": 0, "blue": 0}});
        for request in [red, json!("Record")] {
            let reply = command(&mut desk, request).await;
            assert!(reply.get("Refused").is_none(), "{case}: {reply}");
        }
        for request in [
            json!({"OpenSong": {"song": 0}}),
            json!({"JumpSong": {"at": 8_000}}),
        ] {
            send(&mut desk, &request).await;
            assert_eq!(answer(&mut desk).await, "Accepted", "{case}: {request}");
        }
        while picture(&mut desk).await["open_song"]["playhead"] != 8_000 {
            tokio::task::yield_now().await;
        }

        block_in_place(|| wakes.hold()).unwrap();
        for press in presses {
            send(&mut desk, press).await;
        }
        let first = answer(&mut desk).await;
        // The edit of another client is answered before the frame, so the second command began before it.
        assert_eq!(command(&mut other_desk, group.clone()).await, "Accepted");
        wakes.run();
        let replies = [first, answer(&mut desk).await];
        // the picture after the frame of the 2 commands
        send(&mut desk, &json!({"JumpSong": {"at": 1_000}})).await;
        assert_eq!(answer(&mut desk).await, "Accepted", "{case}");
        let cues = loop {
            let mut now = picture(&mut desk).await;
            if now["open_song"]["playhead"] == 1_000 {
                break now["song_cues"].take();
            }
            tokio::task::yield_now().await;
        };
        let has: Vec<_> = (cues.as_array().unwrap().iter())
            .flat_map(|of| {
                let cues = of["cues"].as_array().unwrap().iter();
                cues.map(|cue| (of["song"].clone(), cue["time"].clone()))
            })
            .collect();
        if replies != ["Accepted", "Accepted"] || has != [(json!(song.repeat(32)), json!(time))] {
            wrong.push(format!("{case}: {replies:?}, the cues {has:?}"));
        }
        stop(desk, server).await;
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// @SONG-SHOW-CUES: The analysis of song A comes, and song B opens before the show follows it. A cue in
/// B goes to a bar of B, and the light starts there.
#[tokio::test]
async fn a_cue_goes_to_a_bar_of_its_song_while_the_grid_of_the_song_before_it_comes() {
    use tokio::sync::oneshot;

    const PAST: [[u8; 32]; 2] = [[0xa1; 32], [0xb2; 32]];
    let folder = tempfile::tempdir().unwrap();
    let path = |name: &str| folder.path().join(name);
    let mut show: Value = serde_json::from_slice(GARAGE).unwrap();
    show["things"] = common::things(&[(1, "A", 1)]);
    let song = |name: &str, hash: &str, grid: Value| {
        json!({
            "path": path(name), "hash": hash.repeat(32), "title": name, "length": 30_000,
            "grids": {"virtualdj": grid}
        })
    };
    let grid = json!({"period_ms": 600, "bar_1_ms": 0});
    show["songs"] = json!([song("a.mp3", "a1", Value::Null), song("b.mp3", "b2", grid)]);
    let file = path("Garage.bossylights");
    fs::write(&file, serde_json::to_vec(&show).unwrap()).unwrap();

    let (engine, sender, clock) = Virtual::start(Universes::new(5).unwrap()).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let data = path("support/Musicky/edm-analysis");
    let files = Files {
        fixtures: None,
        show: Some(show::Source::File(file)),
        song_data: Some(path("support")),
        musicky_setting: None,
        copies: None,
        fx_scripts: FxFolders {
            shipped: None,
            own: None,
        },
        engine_rules: None,
        session_logs: None,
        doctor: None,
    };
    let sources = Sources::default();
    let server = tokio::spawn(serve_with(
        listener,
        engine,
        sender,
        Some(clock),
        sources,
        files,
        None,
        false,
        Ipv4Addr::LOCALHOST,
    ));
    let mut desk = connect(address).await;
    let period =
        |picture: &Value, song: usize| picture["songs"][song]["grid"]["period_ms"].as_f64();
    while period(&picture(&mut desk).await, 1) != Some(600.0) {
        tokio::task::yield_now().await;
    }
    send(&mut desk, &json!({"OpenSong": {"song": 0}})).await;
    assert_eq!(answer(&mut desk).await, "Accepted");

    // Another program writes the analysis of A. Its bars start at 1 s, 3 s and so on.
    let hold = |song| {
        let (reached, waits) = oneshot::channel();
        let (release, released) = oneshot::channel();
        engine_server::hold_phases(song, reached, released);
        (waits, release)
    };
    let (waits, release) = hold(PAST[0]);
    fs::create_dir_all(data.join("final")).unwrap();
    let analysis = json!({
        "schema": "qlcplus-edm-final/3",
        "grid": {"bpm": 120, "period": 0.5, "first_downbeat": 1.012},
        "sections": [], "events": [], "bars": {"energy": vec![0.5; 15]}
    });
    fs::write(data.join("final/a.json"), analysis.to_string()).unwrap();
    // B has the name of a song file that never comes, as while macOS asks the operator whether the app may
    // use its folder: to open a pipe waits until another program writes to it
    fs::create_dir(path("cloud")).unwrap();
    let pipe = std::process::Command::new("mkfifo")
        .arg(path("cloud/b.mp3"))
        .status();
    assert!(pipe.unwrap().success());
    let index = json!({
        "a": {"path": path("a.mp3"), "title": "a", "duration": 30},
        "b": {"path": path("cloud/b.mp3"), "title": "b", "duration": 30}
    });
    fs::write(data.join("index.new"), index.to_string()).unwrap();
    fs::rename(data.join("index.new"), data.join("index.json")).unwrap();
    waits.await.unwrap();
    while picture(&mut desk).await["file_waits"] != json!([path("cloud/b.mp3")]) {
        tokio::task::yield_now().await;
    }

    send(&mut desk, &json!({"OpenSong": {"song": 1}})).await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    // The next look at the open song finds the grid of A in the show of B, or nothing to change.
    let (mut again, last) = hold(PAST[1]);
    release.send(()).unwrap();
    while again.try_recv().is_err() && period(&picture(&mut desk).await, 0) != Some(500.0) {
        tokio::task::yield_now().await;
    }

    // The bars of B start at 0 s, 2.4 s and 4.8 s.
    let level = |picture: &Value| picture["frame"][0][5].clone();
    for request in [
        json!("PlaySong"),
        json!("PauseSong"),
        json!({"JumpSong": {"at": 3_100}}),
    ] {
        send(&mut desk, &request).await;
        assert_eq!(answer(&mut desk).await, "Accepted", "{request}");
    }
    let before = picture(&mut desk).await;
    let add = json!({"EditSongCues": {"edit": {"Add": {"stacks": [[1, 1]]}}}});
    assert_eq!(command(&mut desk, add).await, "Accepted");
    let added = picture(&mut desk).await;
    let cues = added["song_cues"][0]["cues"].as_array().unwrap();
    let times: Vec<_> = cues.iter().map(|cue| cue["time"].clone()).collect();
    assert_eq!(
        (added["open_song"]["song"].clone(), times),
        (json!(1), vec![json!(2_400)]),
        "the open song and its new cue"
    );
    drop(last);
    while period(&picture(&mut desk).await, 0) != Some(500.0) {
        tokio::task::yield_now().await;
    }
    let after = picture(&mut desk).await;
    assert_eq!(period(&after, 1), Some(600.0), "the grid of B");
    assert_eq!(after["song_cues"], added["song_cues"]);
    assert_eq!(
        (level(&before), level(&after)),
        (json!(0), json!(255)),
        "the Mover at 3.1 s, before and after the cue"
    );
    stop(desk, server).await;
}

/// @SHOW-OPEN: Startup must not treat a broken link or an oversized show as a new file.
#[test]
fn startup_leaves_an_unreadable_or_oversized_show_alone() {
    use engine_core::{ShowFile, Unopened};

    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("Garage.bossylights");
    let (_engine, mut sender, _clock) = Virtual::start(Universes::new(5).unwrap()).unwrap();
    #[cfg(unix)]
    {
        let link = folder.path().join("Friday.bossylights");
        std::os::unix::fs::symlink(&file, &link).unwrap();
        assert_eq!(
            show::open(&link, &mut sender).unwrap(),
            ShowFile::LeftAlone {
                why: Unopened::CannotRead
            }
        );
        assert!(link.is_symlink());
        assert!(!file.exists());
    }
    fs::write(&file, "no show").unwrap();
    let why = Unopened::Broken { line: 1, column: 2 };
    assert_eq!(
        show::open(&file, &mut sender).unwrap(),
        ShowFile::LeftAlone { why }
    );
    assert!(sender.patch().fixtures().is_empty());
}

/// Open the garage show. Its folder also has one MP3 file, not yet in the Song list.
async fn open_garage(folder: &Path) -> (Socket, Server) {
    let garage = folder.join("Garage.bossylights");
    fs::write(&garage, GARAGE).unwrap();
    common::silent_mp3(folder);
    let (mut desk, server) = start(&folder.join("show-location")).await;
    send(&mut desk, &json!({"OpenShow": {"path": garage}})).await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    (desk, server)
}

/// @SHOW-OPEN @SHOW-NEW: Add folder waits for New. A press after Add folder must
/// not pass it. Both belong to the old show, but the operator can still release Blackout.
/// An edit of another window while New waits does not refuse New: the old show keeps it.
#[tokio::test]
async fn a_folder_and_the_press_after_it_stay_with_the_previous_show() {
    use futures_util::{SinkExt, StreamExt};
    use tokio::sync::oneshot;
    use tokio_tungstenite::tungstenite::Message;

    let folder = tempfile::tempdir().unwrap();
    let (mut desk, server) = open_garage(folder.path()).await;
    let old = picture(&mut desk).await["show_id"].as_u64().unwrap();
    assert_eq!(
        command(&mut desk, json!({"Blackout": {"on": true}})).await,
        "Accepted"
    );

    let new = folder.path().join("Saturday.bossylights");
    let (reached, writing) = oneshot::channel();
    let (release, released) = oneshot::channel();
    show::hold_write(&new, reached, released);
    send(&mut desk, &json!({"NewShow": {"path": new}})).await;
    tokio::select! {
        result = writing => result.unwrap(),
        reply = answer(&mut desk) => panic!("New answered before the write: {reply}"),
    }

    send(&mut desk, &json!({"AddFolder": {"path": folder.path()}})).await;
    let set = json!({"SetChannel": {"channel": {"universe": 1, "address": 100}, "value": 91}});
    send(
        &mut desk,
        &json!({"Send": {"command": set, "show_id": old}}),
    )
    .await;
    send(&mut desk, &json!({"RecordLive": {"on": true}})).await;
    // Pong proves the server read each request while the garage show was still current.
    desk.send(Message::Ping(Default::default())).await.unwrap();
    assert_eq!(
        desk.next().await.unwrap().unwrap(),
        Message::Pong(Default::default())
    );
    let address = desk.get_ref().get_ref().peer_addr().unwrap();
    let edit = json!({"SetGroup": {"name": "While New waits", "members": []}});
    assert_eq!(command(&mut connect(address).await, edit).await, "Accepted");
    release.send(()).unwrap();

    assert_eq!(answer(&mut desk).await, "Accepted", "New");
    let garage = fs::read_to_string(folder.path().join("Garage.bossylights")).unwrap();
    assert!(garage.contains("While New waits"));
    let stale = json!({"Refused": {"reason": "Stale"}});
    assert_eq!(answer(&mut desk).await, stale, "Add folder");
    assert_eq!(answer(&mut desk).await, stale, "channel 1/100");
    let recording = answer(&mut desk).await;
    let fresh = picture(&mut desk).await;
    assert_ne!(fresh["show_id"], old);
    assert_eq!(fresh["songs"], json!([]));
    assert_eq!(fresh["state"]["blackout"], true);
    // The recorder takes a press after its answer. A song that plays is a later press.
    for request in [
        json!({"AddFolder": {"path": folder.path()}}),
        json!({"OpenSong": {"song": 0}}),
        json!("PlaySong"),
    ] {
        send(&mut desk, &request).await;
        assert_eq!(answer(&mut desk).await, "Accepted", "{request}");
    }
    let playing = picture(&mut desk).await;
    assert_eq!(
        (&recording, &playing["record_live"]["on"]),
        (&stale, &json!(false)),
        "Record live of the previous show"
    );

    let off = json!({"Blackout": {"on": false}});
    send(
        &mut desk,
        &json!({"Send": {"command": off, "show_id": old}}),
    )
    .await;
    assert_eq!(answer(&mut desk).await, "Accepted");
    let released = picture(&mut desk).await;
    assert_eq!(released["state"]["blackout"], false);
    assert_eq!(released["frame"][0][99], 0);
    stop(desk, server).await;
}

/// @SHOW-OPEN: The folder dialog in a debug build adds the song to the show that Open selected.
#[cfg(debug_assertions)]
#[tokio::test]
async fn add_folder_after_open_updates_the_song_list_and_the_selected_file() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    let folder = tempfile::tempdir().unwrap();
    let (mut desk, server) = open_garage(folder.path()).await;
    assert_eq!(picture(&mut desk).await["songs"], json!([]));
    let address = desk.get_ref().get_ref().peer_addr().unwrap();
    let path = folder.path().to_str().unwrap();
    let request = format!(
        "POST /test/add-folder HTTP/1.1\r\nHost: {address}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{path}",
        path.len()
    );
    let mut tcp = TcpStream::connect(address).await.unwrap();
    tcp.write_all(request.as_bytes()).await.unwrap();
    let mut response = String::new();
    tcp.read_to_string(&mut response).await.unwrap();
    assert!(response.starts_with("HTTP/1.1 200 "), "{response}");
    let added = picture(&mut desk).await;
    assert_eq!(added["songs"].as_array().unwrap().len(), 1);
    assert_eq!(added["songs"][0]["title"], "Friday");
    stop(desk, server).await;
    let file = fs::read(folder.path().join("Garage.bossylights")).unwrap();
    let saved: Value = serde_json::from_slice(&file).unwrap();
    assert_eq!(
        saved["songs"][0]["path"],
        json!(folder.path().join("Friday.mp3"))
    );
}

/// @SHOW-OPEN @SHOW-NEW: If the desk cannot keep the old locator for recovery,
/// New must leave the current show and the next startup unchanged.
#[cfg(unix)]
#[tokio::test]
async fn new_refuses_to_replace_a_locator_when_its_backup_path_is_too_long() {
    let folder = tempfile::tempdir().unwrap();
    let root = folder.path().canonicalize().unwrap();
    let garage = root.join("Garage.bossylights");
    let new = root.join("Saturday.bossylights");
    fs::write(&garage, GARAGE).unwrap();
    let line = format!("{}\n", garage.display());

    // Leave room for x.saving and the final NUL, but not for a .bossylights- link.
    // The ./ components lengthen the path without making a deep folder tree.
    let config = root.join("config");
    fs::create_dir(&config).unwrap();
    let room = nix::libc::PATH_MAX as usize - 1 - config.join("x.saving").as_os_str().len();
    let locator = root.join("./".repeat(room / 2)).join("config/x");
    // A normal write and rename still work at this path.
    let staging = show::saving(&locator);
    fs::write(&staging, &line).unwrap();
    fs::rename(&staging, &locator).unwrap();

    let (mut desk, server) = start(&locator).await;
    let before = picture(&mut desk).await;
    assert_eq!(before["patch"][2]["name"], "UV wash");
    send(&mut desk, &json!({"NewShow": {"path": new}})).await;
    assert_eq!(
        answer(&mut desk).await,
        json!({"SaveFailed": {"why": "CannotWrite"}})
    );
    let after = picture(&mut desk).await;
    assert_eq!(after["show_id"], before["show_id"]);
    assert_eq!(after["patch"], before["patch"]);
    assert_eq!(after["frame"], before["frame"]);
    stop(desk, server).await;
    assert_eq!(fs::read_to_string(&locator).unwrap(), line);
    assert!(!new.exists());
}
