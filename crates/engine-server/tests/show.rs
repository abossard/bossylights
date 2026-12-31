//! End to end with the engine process and `--show <file>`: patch, stop, start again
//! without the library: the patch and the groups are there and light up on DDP. A file
//! the engine cannot open is left alone and the picture says why. A save that cannot be
//! written leaves the file as it was, and the picture says so until the next save. So
//! it is with a show that is too large for its file. A refused edit saves nothing.
//! An edit made before the keeper first looks is saved. The first save of a show of version 1 keeps
//! the old file beside the new one, or does not happen. With `--show-locator` the show is
//! the file the locator names, and a Save as names its new file there or does not happen.

mod common;
mod test_waits;

use common::{holds, saved_text, taken, wait_for_saves};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use tokio::net::{TcpStream, UdpSocket};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// A show file of this test run, not there yet.
fn show_file(name: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!(
        "bossylights-show-{}-{name}.json",
        std::process::id()
    ));
    let _ = std::fs::remove_file(&path);
    let _ = std::fs::remove_dir(saving(&path));
    path
}

/// The file of a show from before the trusses that nobody gave a room: the size of its room follows
/// the patch.
fn old_show_file(name: &str) -> PathBuf {
    let path = show_file(name);
    let show = json!({
        "version": 2, "patch": [], "groups": [], "rules": {"other_end": "Reveal"}, "modes": {},
    });
    std::fs::write(&path, show.to_string()).unwrap();
    path
}

fn saving(path: &Path) -> PathBuf {
    engine_server::show::saving(path)
}

/// An engine process, killed when the test ends however it ends.
struct Running {
    engine: Child,
    // Keep any files from an accepted relative path outside the checkout until the child exits.
    _cwd: tempfile::TempDir,
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.engine.kill();
        let _ = self.engine.wait();
    }
}

/// Starts the engine on a port the system gives with the show file `show`, and the test
/// definitions when `library`. Returns once it listens, with the address it listens on.
fn engine(show: &Path, library: bool) -> (Running, String) {
    engine_with_show(Some(show), library)
}

fn engine_with_show(show: Option<&Path>, library: bool) -> (Running, String) {
    engine_with(show.map(|path| ("--show", path)), library)
}

/// As [`engine`], the show located by the file `locator`.
fn engine_with_locator(locator: &Path, library: bool) -> (Running, String) {
    engine_with(Some(("--show-locator", locator)), library)
}

/// The test definitions of the fixture library.
fn definitions() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixture-library/tests/definitions")
}

/// As [`engine`], the show given by `show`: a flag and its file.
fn engine_with(show: Option<(&str, &Path)>, library: bool) -> (Running, String) {
    engine_with_fixtures(show, library.then(definitions).as_deref())
}

/// As [`engine_with`], with the definitions in the folder `fixtures`.
fn engine_with_fixtures(show: Option<(&str, &Path)>, fixtures: Option<&Path>) -> (Running, String) {
    let fixtures = fixtures.map(|folder| ("--fixtures", folder));
    engine_with_flags(show.into_iter().chain(fixtures))
}

/// An engine with these flags, each with its file or folder.
fn engine_with_flags<'a>(
    flags: impl IntoIterator<Item = (&'a str, &'a Path)>,
) -> (Running, String) {
    let mut command = Command::new(env!("CARGO_BIN_EXE_bossylights-engine"));
    command.args(["--listen", "127.0.0.1:0", "--clock", "virtual"]);
    for (flag, path) in flags {
        command.arg(flag).arg(path);
    }
    let cwd = tempfile::tempdir().unwrap();
    let mut running = Running {
        engine: command
            .current_dir(cwd.path())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap(),
        _cwd: cwd,
    };
    let mut line = String::new();
    BufReader::new(running.engine.stdout.as_mut().unwrap())
        .read_line(&mut line)
        .unwrap();
    (running, listening_on(&line))
}

/// The address in the engine's "listening on http://<address>, ..." line.
fn listening_on(line: &str) -> String {
    line.split_once("listening on http://")
        .and_then(|(_, rest)| rest.split_once(','))
        .map(|(address, _)| address.to_string())
        .unwrap_or_else(|| panic!("not listening: {line}"))
}

/// Sends `Stop` and waits for the process to end well.
async fn stop(socket: &mut Socket, Running { engine, .. }: &mut Running) {
    assert_eq!(answer_to(socket, &json!("Stop")).await, json!("Stopping"));
    let status = engine.wait().unwrap();
    assert!(status.success(), "{status}");
}

async fn connect(listen: &str) -> Socket {
    let (socket, _) = tokio_tungstenite::connect_async(format!("ws://{listen}/api"))
        .await
        .unwrap();
    socket
}

/// Sends `request`, returns the next message that is not a `Changed`.
async fn answer_to(socket: &mut Socket, request: &Value) -> Value {
    socket
        .send(Message::text(request.to_string()))
        .await
        .unwrap();
    loop {
        let message = socket.next().await.unwrap().unwrap();
        let reply: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
        if reply.get("Changed").is_none() {
            return reply;
        }
    }
}

async fn command(socket: &mut Socket, command: Value) -> Value {
    answer_to(socket, &json!({"Send": {"command": command}})).await
}

/// Asks until the picture shows `wanted` under `key`: a picture is of a frame, and the
/// frame after a command may not be taken yet. The picture.
async fn until_picture(socket: &mut Socket, key: &str, wanted: &Value) -> Value {
    loop {
        let picture = answer_to(socket, &json!("Query")).await["Picture"].clone();
        if holds(&picture[key], wanted) {
            return picture;
        }
    }
}

/// At startup or after a completed file request, the first picture must have the final status.
async fn assert_show(socket: &mut Socket, wanted: &Value) -> Value {
    let mut reply = answer_to(socket, &json!("Query")).await;
    assert_eq!(reply["Picture"]["show"], *wanted);
    reply["Picture"].take()
}

async fn assert_save_status(socket: &mut Socket, wanted: &Value) {
    wait_for_saves(socket).await;
    assert_show(socket, wanted).await;
}

/// The parts of a picture that the show file keeps: the outputs, the patch with its groups,
/// group masters and palettes, the cue stacks with their settings, the layouts, the screens and
/// the room.
const KEPT: [&str; 20] = [
    "project",
    "patch",
    "groups",
    "group_masters",
    "palettes",
    "position_palettes",
    "types",
    "cues",
    "buttons",
    "pages",
    "locked",
    "priorities",
    "fade_outs",
    "solo_groups",
    "chase_orders",
    "timings",
    "default_fade_out",
    "layouts",
    "screens",
    "room",
];

/// What the show file keeps of `picture` ([`KEPT`]).
fn kept(picture: &Value) -> Vec<Value> {
    KEPT.iter().map(|part| picture[part].clone()).collect()
}

fn par(name: &str, address: u16) -> Value {
    json!({"Patch": {
        "name": name, "maker": "Generic", "model": "Generic RGB", "mode": "RGB",
        "at": {"universe": 1, "address": address},
    }})
}

fn strip(name: &str, address: u16) -> Value {
    json!({"PatchStrip": {
        "name": name, "pixels": 3, "color": "Rgb", "at": {"universe": 1, "address": address},
    }})
}

/// Patches `par`, again until the library is read. The reply.
async fn patch_once_read(socket: &mut Socket, par: Value) -> Value {
    loop {
        let reply = command(socket, par.clone()).await;
        if reply != json!({"Refused": {"reason": "NoSuchFixture"}}) {
            return reply;
        }
    }
}

/// Waits until universe 1 from address 37 is `bytes` on the DDP socket.
async fn until_ddp(udp: &UdpSocket, bytes: &[u8]) {
    let mut packet = vec![0; 1500];
    loop {
        let size = udp.recv(&mut packet).await.unwrap();
        let end = 10 + 36 + bytes.len();
        if size >= end && packet[10 + 36..end] == *bytes {
            return;
        }
    }
}

#[tokio::test]
async fn patch_stop_start_the_patch_and_groups_are_there_and_light_up_without_the_library() {
    let file = show_file("restart");
    let (mut first, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    assert_show(&mut socket, &json!("Kept")).await;
    assert_eq!(
        patch_once_read(&mut socket, par("PAR 1", 37)).await,
        json!({"Patched": {"fixture": 1}})
    );
    for (n, address) in [(2, 40), (3, 43)] {
        assert_eq!(
            command(&mut socket, par(&format!("PAR {n}"), address)).await,
            json!({"Patched": {"fixture": n}})
        );
    }
    // a hole: fixtures 1 and 3 on lights 1 and 3
    let unpatch = json!({"Unpatch": {"fixtures": [2]}});
    assert_eq!(command(&mut socket, unpatch).await, json!("Accepted"));
    let front = json!({"SetGroup": {"name": "front", "members": [
        {"Fixture": {"fixture": 3}}, {"Fixture": {"fixture": 1}},
    ]}});
    assert_eq!(command(&mut socket, front).await, json!("Accepted"));
    let groups = json!([{"name": "front", "members": [
        {"Fixture": {"fixture": 3}}, {"Fixture": {"fixture": 1}},
    ], "grid": {"columns": 2, "rows": 1, "cells": [[1, 1], [2, 1]]}}]);
    let before = until_picture(&mut socket, "groups", &groups).await;
    stop(&mut socket, &mut first).await;
    assert!(file.exists(), "saved");
    assert!(!saving(&file).exists(), "the new file was renamed");

    let (mut second, listen) = engine(&file, false);
    let mut socket = connect(&listen).await;
    let after = assert_show(&mut socket, &json!("Kept")).await;
    assert_eq!(after["patch"], before["patch"]);
    assert_eq!(after["groups"], before["groups"]);
    assert_eq!(
        after["patch"].as_array().unwrap().len(),
        2,
        "{}",
        after["patch"]
    );

    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let set = json!({"SetOutput": {
        "output": 1, "kind": ddp, "universes": [1], "rate": null,
    }});
    assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    let group = json!({"Group": {"group": "front"}});
    let full = json!({"SetIntensity": {"target": group, "intensity": 65535}});
    let red = json!({"SetColour": {"target": group, "red": 65535, "green": 0, "blue": 0}});
    assert!(taken(&command(&mut socket, full).await));
    assert!(taken(&command(&mut socket, red).await));
    until_ddp(&udp, &[255, 0, 0, 0, 0, 0, 255, 0, 0]).await;
    stop(&mut socket, &mut second).await;
    let _ = std::fs::remove_file(&file);
}

/// The picture after each request before it.
async fn picture(socket: &mut Socket) -> Value {
    answer_to(socket, &json!("Query")).await["Picture"].take()
}

/// `Place` of the X of `fixtures` to `mm`.
fn place_x(fixtures: &[u16], mm: i32) -> Value {
    let members: Vec<_> = (fixtures.iter())
        .map(|fixture| json!({"Fixture": {"fixture": fixture}}))
        .collect();
    json!({"Place": {"members": members, "act": {"To": {"axis": "X", "mm": mm}}}})
}

/// The place of a lamp on the floor: its number, its X and Z in mm, and whether it is its own
/// place. A lamp starts with its light 30 degrees from the vertical.
fn lamp((fixture, x, z, own): (u16, i32, i32, bool)) -> Value {
    json!({"fixture": fixture, "at": [x, 0, z], "turn": [300, 0, 0], "own": own, "on": "Floor", "sort": "Lamp"})
}

/// Each event of the table of a place (VISUALIZER-ROOM): a fixture has its start place in the row
/// of its group until the operator gives it one. Its own place stays with its number through each
/// change of the patch and a restart, and goes with the fixture.
#[tokio::test]
async fn a_fixture_keeps_its_own_place_and_a_new_fixture_at_the_old_address_has_a_start_place() {
    let file = old_show_file("places");
    let (mut first, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    patch_once_read(&mut socket, par("PAR 1", 1)).await;
    for (n, address) in [(2, 4), (3, 7)] {
        let par = par(&format!("PAR {n}"), address);
        assert_eq!(
            command(&mut socket, par).await,
            json!({"Patched": {"fixture": n}})
        );
    }
    let mut now = picture(&mut socket).await;
    let start_size = now["room"]["size"].clone();
    assert_eq!(start_size["height"], 4000);
    let sides: Vec<i64> = (start_size["sides"].as_array().expect("the 4 sides").iter())
        .map(|side| side.as_i64().unwrap())
        .collect();
    assert!(sides.iter().all(|side| side % 1000 == 0), "{sides:?}");
    assert!(sides[0] <= -1200 && 1200 <= sides[1], "{sides:?}");
    assert!(sides[2] < 0 && 0 < sides[3], "{sides:?}");
    assert_eq!(now["room"]["haze"], 0);
    assert_eq!(now["room"]["things"], json!([]));
    assert_eq!(
        now["room"]["trusses"],
        json!([]),
        "an old show has no truss"
    );

    let place = |fixtures: &[u16], mm| Some(place_x(fixtures, mm));
    let undo = || Some(json!("Undo"));
    let group = |members: &[u16]| {
        let members: Vec<_> = (members.iter())
            .map(|fixture| json!({"Fixture": {"fixture": fixture}}))
            .collect();
        Some(json!({"SetGroup": {"name": "front", "members": members}}))
    };
    let move_1 = json!({"Move": {"fixtures": [1], "at": {"universe": 1, "address": 100}}});
    let rename_1 = json!({"Rename": {"fixtures": [1], "name": "Left"}});
    let lock = |on: bool| Some(json!({"LockExecute": {"on": on}}));
    let row = [(1, -1200, 0, false), (2, 0, 0, false), (3, 1200, 0, false)];
    let own = [(1, 1500, 0, true), row[1], row[2]];
    let equal = [(1, 1500, 0, true), (2, 0, 0, true), row[2]];
    let grouped = [
        (1, 1500, 0, true),
        (2, 600, -1250, false),
        (3, 0, 1250, false),
    ];
    let four = [
        (1, 1500, 0, true),
        (2, 0, -1250, false),
        (3, 0, 1250, false),
        (4, 1200, -1250, false),
    ];
    let without = [
        (2, -600, -1250, false),
        (3, 0, 1250, false),
        (4, 600, -1250, false),
    ];
    type Places<'a> = &'a [(u16, i32, i32, bool)];
    // (the event, its command, whether the engine takes it, the places after it)
    let events: [(&str, Option<Value>, bool, Places<'_>); 22] = [
        ("3 new fixtures", None, true, &row),
        ("a place", place(&[1], 1500), true, &own),
        ("Undo of the place", undo(), true, &row),
        ("the place again", place(&[1], 1500), true, &own),
        ("the same place is no step", place(&[1], 1500), true, &own),
        ("so 1 Undo takes the place back", undo(), true, &row),
        ("the place once more", place(&[1], 1500), true, &own),
        ("over the limit", place(&[1], 100_001), false, &own),
        ("under the limit", place(&[2], -100_001), false, &own),
        ("no such fixture", place(&[9], 0), false, &own),
        ("no fixture", place(&[], 0), false, &own),
        ("equal to the start place", place(&[2], 0), true, &equal),
        ("Undo of it", undo(), true, &own),
        ("another address", Some(move_1), true, &own),
        ("another name", Some(rename_1), true, &own),
        ("a group", group(&[3]), true, &grouped),
        ("another fixture comes", Some(par("PAR 4", 10)), true, &four),
        ("Lock", lock(true), true, &four),
        ("a place while Lock is on", place(&[1], 1500), true, &four),
        ("no Lock", lock(false), true, &four),
        (
            "the fixture goes",
            Some(json!({"Unpatch": {"fixtures": [1]}})),
            true,
            &without,
        ),
        ("Undo gives it back with its place", undo(), true, &four),
    ];
    for (event, sent, taken, places) in events {
        if let Some(sent) = sent {
            let reply = command(&mut socket, sent).await;
            assert_eq!(reply.get("Refused").is_none(), taken, "{event}: {reply}");
        }
        now = picture(&mut socket).await;
        let mut got = now["room"]["places"].as_array().expect(event).clone();
        got.sort_by_key(|place| place["fixture"].as_u64());
        let wanted: Vec<_> = places.iter().copied().map(lamp).collect();
        assert_eq!(got, wanted, "{event}");
        if places.len() == 3 && places != without && places != grouped {
            assert_eq!(now["room"]["size"], start_size, "{event}: the size stays");
        }
    }
    assert_eq!(
        now["room"]["rows"],
        json!([{"group": "front", "fixtures": [3]}, {"group": null, "fixtures": [1, 2, 4]}])
    );
    stop(&mut socket, &mut first).await;
    let text: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
    assert_eq!(
        text["places"],
        json!([{"fixture": 1, "at": [1500, 0, 0], "turn": [300, 0, 0]}]),
        "the file has only the own place"
    );
    assert_eq!(text.get("room"), None, "the size is still the start size");

    let (mut second, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    let again = assert_show(&mut socket, &json!("Kept")).await;
    assert_eq!(
        again["room"], now["room"],
        "the same places after a restart"
    );

    // The new fixture at the old address gets the old number, and not the old place.
    let unpatch = json!({"Unpatch": {"fixtures": [1]}});
    assert_eq!(command(&mut socket, unpatch).await, json!("Accepted"));
    assert_eq!(
        patch_once_read(&mut socket, par("New", 100)).await,
        json!({"Patched": {"fixture": 1}})
    );
    let places = picture(&mut socket).await["room"]["places"].take();
    let new = (places.as_array().unwrap().iter())
        .find(|place| place["fixture"] == 1)
        .unwrap();
    assert_eq!(new["own"], false);
    assert_eq!(new["at"][2], -1250, "it is in the row of no group: {new}");
    assert_ne!(new["at"][0], 1500);
    stop(&mut socket, &mut second).await;
    let _ = std::fs::remove_file(&file);
}

/// Each act on a place (VISUALIZER-ROOM): what it changes for many fixtures, that an act which is
/// refused for 1 fixture changes none, and that an act with no change is no step of Undo.
#[tokio::test]
async fn each_act_on_the_places_of_many_fixtures_is_one_step_and_a_refused_one_changes_nothing() {
    let file = show_file("place-acts");
    let (mut running, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    patch_once_read(&mut socket, par("PAR 1", 1)).await;
    for address in [4, 7, 10, 13] {
        command(&mut socket, par(&format!("PAR at {address}"), address)).await;
    }
    type Three = [i32; 3];
    type Places = [(Three, Three, bool); 5];
    let act = |fixtures: &[u16], act: Value| {
        let members: Vec<_> = (fixtures.iter())
            .map(|fixture| json!({"Fixture": {"fixture": fixture}}))
            .collect();
        json!({"Place": {"members": members, "act": act}})
    };
    let by = |by: Three| json!({"By": {"by": by}});
    let angle_to = |axis: &str, angle: i32| json!({"AngleTo": {"axis": axis, "angle": angle}});
    let angle_by = |axis: &str, angle: i32| json!({"AngleBy": {"axis": axis, "angle": angle}});
    let grid = |columns: u16, [across, down]: [i32; 2], upright: bool, zigzag: bool| {
        json!({"Grid": {
            "columns": columns, "across": across, "down": down,
            "upright": upright, "zigzag": zigzag,
        }})
    };
    let undo = || json!("Undo");
    let all = [1, 2, 3, 4, 5];
    let lean = [300, 0, 0];
    let start: Places = [-2400, -1200, 0, 1200, 2400].map(|x| ([x, 0, 0], lean, false));
    // `start` with other places for the first 2 fixtures.
    let two = |first: (Three, Three), second: (Three, Three)| -> Places {
        let mut places = start;
        places[0] = (first.0, first.1, true);
        places[1] = (second.0, second.1, true);
        places
    };
    let shifted = two(([-2300, 200, -300], lean), ([-1100, 200, -300], lean));
    let mut one = start;
    one[0] = ([-2400, 0, 0], [300, 900, 0], true);
    // 90 and 95 degrees go on over the half turn.
    let turned = two(
        ([-2400, 0, 0], [300, -1750, 0]),
        ([-1200, 0, 0], [300, 950, 0]),
    );
    let hung = two(
        ([-2400, 4000, 0], [0, -1750, 1800]),
        ([-1200, 4000, 0], [0, 950, 1800]),
    );
    let stands = two(
        ([-2400, 0, 0], [0, -1750, 0]),
        ([-1200, 4000, 0], [0, 950, 1800]),
    );
    let at = |places: [Three; 5], turn: Three| places.map(|at| (at, turn, true));
    let rows = [
        [-500, 0, -500],
        [500, 0, -500],
        [-500, 0, 0],
        [500, 0, 0],
        [-500, 0, 500],
    ];
    // From the last fixture to the first one, and each second row goes back.
    let zigzag = [
        [-500, 0, 500],
        [-500, 0, 0],
        [500, 0, 0],
        [500, 0, -500],
        [-500, 0, -500],
    ];
    let hanging = [0, 0, 1800];
    let upright = [
        [-1000, 4500, 0],
        [0, 4500, 0],
        [1000, 4500, 0],
        [1000, 3500, 0],
        [0, 3500, 0],
    ];
    // 2 fixtures in a grid of 20 columns: the grid is as wide as its 2 fixtures.
    let mut pair = upright;
    pair[0] = [-1500, 4500, 0];
    pair[1] = [500, 4500, 0];

    // (the event, its command, whether the engine takes it, the places after it)
    let events: Vec<(&str, Value, bool, Places)> = vec![
        (
            "2 by a distance",
            act(&[1, 2], by([100, 200, -300])),
            true,
            shifted,
        ),
        ("1 Undo", undo(), true, start),
        ("an angle", act(&[1], angle_to("Y", 900)), true, one),
        (
            "over a half turn",
            act(&[1], angle_to("Y", 1801)),
            false,
            one,
        ),
        (
            "each around itself",
            act(&[1, 2], angle_by("Y", 950)),
            true,
            turned,
        ),
        (
            "1 of 2 leaves the room",
            act(&[1, 5], by([98_000, 0, 0])),
            false,
            turned,
        ),
        (
            "too far for a number",
            act(&all, by([i32::MAX, 0, 0])),
            false,
            turned,
        ),
        ("Hang", act(&[1, 2], json!("Hang")), true, hung),
        (
            "Hang again is no step",
            act(&[1, 2], json!("Hang")),
            true,
            hung,
        ),
        ("so Undo takes Hang back", undo(), true, turned),
        ("Hang once more", act(&[1, 2], json!("Hang")), true, hung),
        ("Stand", act(&[1], json!("Stand")), true, stands),
        ("Back to row", act(&[1, 2], json!("BackToRow")), true, start),
        (
            "again is no step",
            act(&all, json!("BackToRow")),
            true,
            start,
        ),
        ("so Undo gives the places", undo(), true, stands),
        (
            "Back to row again",
            act(&all, json!("BackToRow")),
            true,
            start,
        ),
        (
            "a grid",
            act(&all, grid(2, [1000, 500], false, false)),
            true,
            at(rows, lean),
        ),
        (
            "a zigzag grid",
            act(&[5, 4, 3, 2, 1], grid(2, [1000, 500], false, true)),
            true,
            at(zigzag, lean),
        ),
        (
            "no column",
            act(&all, grid(0, [1000, 500], false, false)),
            false,
            at(zigzag, lean),
        ),
        (
            "a grid too wide for a number",
            act(&all, grid(2, [i32::MAX, i32::MAX], false, false)),
            false,
            at(zigzag, lean),
        ),
        (
            "all hang",
            act(&all, json!("Hang")),
            true,
            zigzag.map(|[x, _, z]| ([x, 4000, z], hanging, true)),
        ),
        (
            "an upright grid: the first row is on top",
            act(&all, grid(3, [1000, 1000], true, true)),
            true,
            at(upright, hanging),
        ),
        (
            "more columns than fixtures",
            act(&[1, 2], grid(20, [2000, 1000], false, false)),
            true,
            at(pair, hanging),
        ),
    ];
    for (event, sent, taken, places) in events {
        let reply = command(&mut socket, sent).await;
        assert_eq!(reply.get("Refused").is_none(), taken, "{event}: {reply}");
        let now = picture(&mut socket).await;
        let mut got = now["room"]["places"].as_array().expect(event).clone();
        got.sort_by_key(|place| place["fixture"].as_u64());
        let wanted: Vec<_> = (all.iter().zip(places))
            .map(|(fixture, (at, turn, own))| {
                let on = (at[1] <= 0).then_some("Floor");
                json!({"fixture": fixture, "at": at, "turn": turn, "own": own, "on": on, "sort": "Lamp"})
            })
            .collect();
        assert_eq!(got, wanted, "{event}");
    }
    stop(&mut socket, &mut running).await;
    let _ = std::fs::remove_file(&file);
}

/// The length of a strip or a panel (STRIPS): it goes to each selected fixture with pixels and to no
/// other one, it is 1 step of Undo, and a refused one changes nothing. No act moves a fixture, and a
/// restart gives the same forms. A form that nobody edited has the start size.
#[tokio::test]
async fn a_length_goes_to_each_selected_strip_as_one_step_and_a_restart_gives_the_same_forms() {
    let file = show_file("strip-length");
    let (mut first, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    patch_once_read(&mut socket, par("PAR", 1)).await;
    for (name, address) in [("Strip 1", 10), ("Strip 2", 20)] {
        command(&mut socket, strip(name, address)).await;
    }
    let length = |fixtures: &[u16], mm: i32| {
        let members: Vec<_> = (fixtures.iter())
            .map(|fixture| json!({"Fixture": {"fixture": fixture}}))
            .collect();
        json!({"ShapeStrip": {"members": members, "act": {"Length": mm}}})
    };
    let undo = || json!("Undo");
    // (the event, its command, whether the engine takes it, the forms after it). A form is its length
    // in mm and whether it is an own one, for each of the 2 strips.
    let start = [(1000, false), (1000, false)];
    let one = [(5000, true), (1000, false)];
    let both = [(1, true), (1, true)];
    let no_pixels = json!({"Refused": {"reason": "NoPixels"}});
    let events = [
        ("no length", length(&[2], 0), false, start),
        ("too long", length(&[2], 100_001), false, start),
        ("the least number", length(&[2], i32::MIN), false, start),
        ("only a PAR", length(&[1], 5000), false, start),
        (
            "the start length",
            length(&[2], 1000),
            true,
            [(1000, true), (1000, false)],
        ),
        ("Undo of it", undo(), true, start),
        ("a PAR and a strip", length(&[1, 2], 5000), true, one),
        ("the same again", length(&[2], 5000), true, one),
        ("is no step of Undo", undo(), true, start),
        ("2 strips", length(&[2, 3], 1), true, both),
        ("1 Undo for both", undo(), true, start),
        ("the strip again", length(&[2], 5000), true, one),
        ("a refused one", length(&[2, 3], 100_001), false, one),
        (
            "the most",
            length(&[3], 100_000),
            true,
            [(5000, true), (100_000, true)],
        ),
    ];
    let forms = |lengths: [(i32, bool); 2]| {
        let form = |(fixture, (length, own)): (u16, (i32, bool))| {
            json!({
                "fixture": fixture, "own": own, "segments": 3, "rows": 1, "length": length,
                "width": 333, "row_spacing": 333, "start": "Left", "zigzag": false,
            })
        };
        [2, 3]
            .into_iter()
            .zip(lengths)
            .map(form)
            .collect::<Vec<_>>()
    };
    // The setting of each form, without what the engine calculates from it.
    let shown = |picture: &Value| -> Vec<Value> {
        let shapes = picture["room"]["shapes"].as_array().expect("shapes");
        let mut shapes: Vec<_> = (shapes.iter())
            .map(|shape| {
                let keys = [
                    "fixture",
                    "own",
                    "segments",
                    "rows",
                    "length",
                    "width",
                    "row_spacing",
                    "start",
                    "zigzag",
                ];
                Value::from_iter(keys.map(|key| (key, shape[key].clone())))
            })
            .collect();
        shapes.sort_by_key(|shape| shape["fixture"].as_u64());
        shapes
    };
    let before = picture(&mut socket).await;
    assert_eq!(shown(&before), forms(start), "at the start");
    let mut last = start;
    for (event, sent, taken, lengths) in events {
        let reply = command(&mut socket, sent).await;
        assert_eq!(reply == json!("Accepted"), taken, "{event}: {reply}");
        assert_eq!(
            reply == no_pixels,
            event == "only a PAR",
            "{event}: {reply}"
        );
        let now = picture(&mut socket).await;
        assert_eq!(shown(&now), forms(lengths), "{event}");
        for part in ["size", "things"] {
            assert_eq!(now["room"][part], before["room"][part], "{event}: {part}");
        }
        // A bar that gets a form is a panel from then on, and it stays at its place.
        let places = |picture: &Value| -> Vec<_> {
            let places = picture["room"]["places"].as_array().expect("the places");
            let place = |each: &Value| (each["at"].clone(), each["turn"].clone());
            places.iter().map(place).collect()
        };
        assert_eq!(places(&now), places(&before), "{event}: no fixture moves");
        last = lengths;
    }
    let saved = picture(&mut socket).await["room"].take();
    wait_for_saves(&mut socket).await;
    stop(&mut socket, &mut first).await;

    let (mut second, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    let again = picture(&mut socket).await;
    assert_eq!(shown(&again), forms(last), "after a restart");
    assert_eq!(again["room"], saved, "the same room after a restart");
    stop(&mut socket, &mut second).await;
    let _ = std::fs::remove_file(&file);
}

/// Each act on the form of a strip (STRIPS): the 1 setting that it changes, the head of each segment
/// from the top left, and the counts of what does not fit. The same value again is no step of Undo,
/// and a value outside the limits changes nothing.
#[tokio::test]
async fn each_act_on_the_form_of_a_strip_changes_one_setting_and_the_order_of_its_heads() {
    let file = show_file("strip-acts");
    let (mut running, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    patch_once_read(&mut socket, par("PAR", 1)).await;
    let six = json!({"PatchStrip": {
        "name": "Strip", "pixels": 6, "color": "Rgb", "at": {"universe": 1, "address": 10},
    }});
    command(&mut socket, six).await;
    let shape = |fixture: u16, act: Value| json!({"ShapeStrip": {"members": [{"Fixture": {"fixture": fixture}}], "act": act}});
    let start = json!({
        "fixture": 2, "own": false, "segments": 6, "rows": 1, "length": 1000, "width": 167,
        "row_spacing": 167, "start": "Left", "zigzag": false, "segment_length": 166_667,
        "row_step": 167, "order": null, "unused": 0, "unpatched": 0,
    });
    // (the act, the parts of the form that are other after it)
    let events = [
        (
            json!({"SegmentLength": 62_500}),
            json!({"own": true, "length": 375, "segment_length": 62_500}),
        ),
        // The length is in whole mm.
        (json!({"SegmentLength": 62_501}), json!({})),
        // Another number of segments keeps the length.
        (
            json!({"Segments": 3}),
            json!({"segments": 3, "segment_length": 125_000, "unused": 3}),
        ),
        (
            json!({"SegmentLength": 62_500}),
            json!({"length": 188, "segment_length": 62_667}),
        ),
        (json!({"Rows": 2}), json!({"rows": 2, "unused": 0})),
        (
            json!({"Start": "Right"}),
            json!({"start": "Right", "order": [2, 1, 0, 5, 4, 3]}),
        ),
        (
            json!({"Zigzag": true}),
            json!({"zigzag": true, "order": [2, 1, 0, 3, 4, 5]}),
        ),
        (
            json!({"Start": "Left"}),
            json!({"start": "Left", "order": [0, 1, 2, 5, 4, 3]}),
        ),
        (
            json!({"Segments": 4}),
            json!({
                "segments": 4, "segment_length": 47_000, "unpatched": 2,
                "order": [0, 1, 2, 3, null, null, 5, 4],
            }),
        ),
        (
            json!({"Zigzag": false}),
            json!({"zigzag": false, "order": [0, 1, 2, 3, 4, 5, null, null]}),
        ),
        // Rows do not overlap, and 0 means that they touch.
        (
            json!({"Width": 200}),
            json!({"width": 200, "row_step": 200}),
        ),
        (json!({"Width": 10}), json!({"width": 10, "row_step": 167})),
        (
            json!({"RowSpacing": 0}),
            json!({"row_spacing": 0, "row_step": 10}),
        ),
        (
            json!({"RowSpacing": 100}),
            json!({"row_spacing": 100, "row_step": 100}),
        ),
        (
            json!({"Length": 5000}),
            json!({"length": 5000, "segment_length": 1_250_000}),
        ),
        (json!("General"), start.clone()),
        (json!("General"), json!({})),
    ];
    let wrong = [
        json!({"SegmentLength": 0}),
        json!({"SegmentLength": i32::MIN}),
        // 3 segments and more of it are over 100 m, and 1 segment or more of it rounds to 0 mm.
        json!({"SegmentLength": 40_000_000}),
        json!({"SegmentLength": 1}),
        json!({"Length": 0}),
        json!({"Segments": 0}),
        json!({"Rows": 0}),
        json!({"Rows": 65_535}),
        json!({"Width": 0}),
        json!({"Width": 100_001}),
        json!({"RowSpacing": -1}),
        json!({"RowSpacing": 100_001}),
    ];
    let before = picture(&mut socket).await;
    assert_eq!(before["room"]["shapes"], json!([start]), "the start form");
    let mut forms = vec![start];
    for (act, other) in events {
        for wrong in &wrong {
            let reply = command(&mut socket, shape(2, wrong.clone())).await;
            assert!(reply.get("Refused").is_some(), "{wrong}: {reply}");
        }
        let no_pixels = json!({"Refused": {"reason": "NoPixels"}});
        let reply = command(&mut socket, shape(1, act.clone())).await;
        assert_eq!(reply, no_pixels, "a PAR: {act}");
        let mut form = forms.last().unwrap().clone();
        assert_eq!(
            picture(&mut socket).await["room"]["shapes"],
            json!([form]),
            "each refused act before {act}"
        );
        let reply = command(&mut socket, shape(2, act.clone())).await;
        assert_eq!(reply, json!("Accepted"), "{act}");
        for (part, value) in other.as_object().unwrap() {
            form[part] = value.clone();
        }
        let now = picture(&mut socket).await;
        assert_eq!(now["room"]["shapes"], json!([form]), "after {act}");
        assert_eq!(now["room"]["places"], before["room"]["places"], "{act}");
        if form != *forms.last().unwrap() {
            forms.push(form);
        }
    }
    // An act with no change is no step of Undo.
    while forms.len() > 1 {
        forms.pop();
        assert_eq!(command(&mut socket, json!("Undo")).await, json!("Accepted"));
        let now = picture(&mut socket).await;
        assert_eq!(now["room"]["shapes"], json!([forms.last()]), "Undo");
    }
    stop(&mut socket, &mut running).await;
    let _ = std::fs::remove_file(&file);
}

/// The form of a bar whose file has no grid (STRIPS). It stays with a new name, address or type, and
/// the counts follow the heads. A type with no pixels has no form, and the old type has the old form
/// again. A new fixture with the number of a fixture that went has the start form.
#[tokio::test]
async fn the_form_of_a_bar_follows_its_fixture_and_a_new_fixture_starts_with_the_general_form() {
    let file = show_file("strip-bar");
    let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/qlcplus/American_DJ");
    let start_engine = || engine_with_fixtures(Some(("--show", &file)), Some(&fixtures));
    let (mut first, listen) = start_engine();
    let mut socket = connect(&listen).await;
    let bar = json!({"Patch": {
        "name": "Bar", "maker": "American DJ", "model": "Mega Bar RGBA", "mode": "34 Channel",
        "at": {"universe": 1, "address": 1},
    }});
    patch_once_read(&mut socket, bar.clone()).await;
    let mode = |mode: &str| {
        json!({"ChangeType": {
            "fixtures": [1], "maker": "American DJ", "model": "Mega Bar RGBA", "mode": mode,
        }})
    };
    let shape =
        |act: Value| json!({"ShapeStrip": {"members": [{"Fixture": {"fixture": 1}}], "act": act}});
    let form = |own: bool, length: i32, start: &str, order: Value, unpatched: u16| {
        json!([{
            "fixture": 1, "own": own, "segments": 8, "rows": 1, "length": length, "width": 125,
            "row_spacing": 125, "start": start, "zigzag": false, "segment_length": length * 125,
            "row_step": 125, "order": order, "unused": 0, "unpatched": unpatched,
        }])
    };
    let general = form(false, 1000, "Left", Value::Null, 0);
    let long = form(true, 2000, "Left", Value::Null, 0);
    let own = form(true, 2000, "Right", json!([7, 6, 5, 4, 3, 2, 1, 0]), 0);
    let half = form(
        true,
        2000,
        "Right",
        json!([null, null, null, null, 3, 2, 1, 0]),
        4,
    );
    let undo = || json!("Undo");
    let to = json!({"Move": {"fixtures": [1], "at": {"universe": 1, "address": 101}}});
    let events = [
        ("a length", shape(json!({"Length": 2000})), &long),
        ("from the right", shape(json!({"Start": "Right"})), &own),
        (
            "a new name",
            json!({"Rename": {"fixtures": [1], "name": "Long bar"}}),
            &own,
        ),
        ("a new address", to, &own),
        ("fewer heads", mode("18 Channel"), &half),
        ("no pixels", mode("4 Channel"), &json!([])),
        ("the old type", mode("34 Channel"), &own),
        (
            "no fixture",
            json!({"Unpatch": {"fixtures": [1]}}),
            &json!([]),
        ),
        ("a new fixture with its number", bar, &general),
        ("Undo of the new fixture", undo(), &json!([])),
        ("Undo of Remove", undo(), &own),
    ];
    let shapes = |picture: Value| picture["room"]["shapes"].clone();
    assert_eq!(shapes(picture(&mut socket).await), general, "at the start");
    for (event, sent, form) in events {
        let reply = command(&mut socket, sent).await;
        assert!(reply.get("Refused").is_none(), "{event}: {reply}");
        assert_eq!(shapes(picture(&mut socket).await), *form, "{event}");
    }
    wait_for_saves(&mut socket).await;
    stop(&mut socket, &mut first).await;

    let (mut second, listen) = start_engine();
    let mut socket = connect(&listen).await;
    assert_eq!(shapes(picture(&mut socket).await), own, "after a restart");
    stop(&mut socket, &mut second).await;
    let _ = std::fs::remove_file(&file);
}

/// Reads the stream of `socket` up to the first `Changed` that has `wanted` at `place`.
async fn until_changed(socket: &mut Socket, place: &str, wanted: &Value) {
    loop {
        let message = socket.next().await.unwrap().unwrap();
        let reply: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
        if reply["Changed"].pointer(place) == Some(wanted) {
            return;
        }
    }
}

/// STRIPS: each window has its own numbers in the load of the Visualizer, and those of 2D stay
/// when 3D goes.
#[tokio::test]
async fn each_window_has_its_own_numbers_in_the_load_of_the_visualizer() {
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("Friday.bossylights");
    let (mut running, listen) = engine(&file, false);
    let mut desk = connect(&listen).await;
    let mut other = connect(&listen).await;
    let drawn = |frames: &[u32]| -> Vec<Value> {
        let drawing =
            |rate| json!({"frames_per_second": rate, "frame_time": {"secs": 0, "nanos": 7}});
        frames.iter().map(drawing).collect()
    };
    let windows = [&mut desk, &mut other];
    for (window, draws, frames, [two_d, three_d]) in [
        (1, "3D", Some(1), [&[][..], &[1]]),
        (0, "3D", Some(2), [&[], &[2, 1]]),
        (0, "2D", Some(3), [&[3], &[2, 1]]),
        (0, "3D", None, [&[3], &[1]]),
    ] {
        let rate = frames.map(|rate: u32| json!({"frames_per_second": rate, "frame_time": 7}));
        let drew = json!({"VisualizerDrew": {"draws": draws, "rate": rate}});
        assert_eq!(answer_to(windows[window], &drew).await, json!("Accepted"));
        let load = answer_to(windows[window], &json!("Load")).await;
        let wanted = json!({"two_d": drawn(two_d), "three_d": drawn(three_d)});
        assert_eq!(load["Load"]["visualizer"], wanted, "after {drew}");
    }
    stop(&mut desk, &mut running).await;
}

/// Each event of the table of the room (VISUALIZER-ROOM). The size follows the patch until the
/// operator moves a side or changes the height: haze, walls and booths do not fix it. An edit
/// changes 1 setting, moves no fixture and is 1 step of Undo, and a refused one changes nothing.
#[tokio::test]
async fn each_edit_of_the_room_changes_one_setting_and_a_restart_gives_the_same_room() {
    let file = old_show_file("room-edits");
    let (mut first, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    patch_once_read(&mut socket, par("PAR 1", 1)).await;
    let hang = json!({"Place": {"members": [{"Fixture": {"fixture": 1}}], "act": "Hang"}});
    assert_eq!(command(&mut socket, hang).await, json!("Accepted"));

    let edit = |edit: Value| json!({"EditRoom": edit});
    let haze = |percent: u8| edit(json!({"Haze": percent}));
    let height = |mm: i32| edit(json!({"Height": mm}));
    let side = |side: &str, to: i32| edit(json!({"Side": {"side": side, "to": to}}));
    let add = |kind: &str| edit(json!({"Add": kind}));
    let put = |thing: u16, to: Value| edit(json!({"Put": {"thing": thing, "to": to}}));
    let remove = |thing: u16| edit(json!({"Remove": {"thing": thing}}));
    let undo = || json!("Undo");
    let size = |sides: [i32; 4], height: i32| json!({"sides": sides, "height": height});
    let booth = |number: u16, at: [i32; 2], high: i32| json!({"thing": number, "kind": "Booth", "at": at, "turn": 0, "size": [1800, high, 700]});
    let wall = |turn: i32| json!({"thing": 2, "kind": "Wall", "at": [0, 0], "turn": turn, "size": [4000, 2600, 100]});
    let small = size([-2000, 2000, -2000, 2000], 4000);
    let wide = size([-3000, 3000, -2000, 2000], 4000);
    let deep = size([-3000, 3000, -2000, 5500], 4000);
    let low = size([-3000, 3000, -2000, 5500], 2600);
    let narrow = size([-2500, 3000, -2000, 5500], 2600);
    let [away, placed] = [[0, 0], [1400, -2300]];
    let one = json!([booth(1, away, 1100)]);
    let two = json!([booth(1, away, 1100), wall(0)]);
    let moved = json!([booth(1, placed, 1100), wall(0)]);
    let turned = json!([booth(1, placed, 1100), wall(300)]);
    let higher = json!([booth(1, placed, 1200), wall(300)]);
    let left = json!([wall(300)]);
    let again = json!([wall(300), booth(3, away, 1100)]);
    let none = json!([]);

    // (the event, its command, whether the engine takes it, the size, the haze and the things after it)
    let events: Vec<(&str, Value, bool, &Value, u8, &Value)> = vec![
        ("haze", haze(60), true, &small, 60, &none),
        (
            "the same haze is no step",
            haze(60),
            true,
            &small,
            60,
            &none,
        ),
        (
            "so 1 Undo takes the haze back",
            undo(),
            true,
            &small,
            0,
            &none,
        ),
        ("too much haze", haze(101), false, &small, 0, &none),
        ("haze again", haze(60), true, &small, 60, &none),
        ("a booth", add("Booth"), true, &small, 60, &one),
        ("a wall", add("Wall"), true, &small, 60, &two),
        (
            "the booth moves",
            put(1, json!({"At": placed})),
            true,
            &small,
            60,
            &moved,
        ),
        (
            "the wall turns",
            put(2, json!({"Turn": 300})),
            true,
            &small,
            60,
            &turned,
        ),
        (
            "the booth is higher",
            put(1, json!({"Size": [1800, 1200, 700]})),
            true,
            &small,
            60,
            &higher,
        ),
        ("Undo of the size", undo(), true, &small, 60, &turned),
        (
            "the same place is no step",
            put(1, json!({"At": placed})),
            true,
            &small,
            60,
            &turned,
        ),
        (
            "so Undo takes the turn back",
            undo(),
            true,
            &small,
            60,
            &moved,
        ),
        (
            "the wall turns again",
            put(2, json!({"Turn": 300})),
            true,
            &small,
            60,
            &turned,
        ),
        (
            "a booth too far away",
            put(1, json!({"At": [100_001, 0]})),
            false,
            &small,
            60,
            &turned,
        ),
        (
            "over a half turn",
            put(2, json!({"Turn": 1801})),
            false,
            &small,
            60,
            &turned,
        ),
        (
            "a booth too thin",
            put(1, json!({"Size": [9, 1100, 700]})),
            false,
            &small,
            60,
            &turned,
        ),
        (
            "a booth too large",
            put(1, json!({"Size": [100_001, 1100, 700]})),
            false,
            &small,
            60,
            &turned,
        ),
        (
            "no such booth to move",
            put(9, json!({"Turn": 0})),
            false,
            &small,
            60,
            &turned,
        ),
        (
            "no such booth to remove",
            remove(9),
            false,
            &small,
            60,
            &turned,
        ),
        ("the booth goes", remove(1), true, &small, 60, &left),
        (
            "the number after the highest one",
            add("Booth"),
            true,
            &small,
            60,
            &again,
        ),
        ("the last booth goes", remove(3), true, &small, 60, &left),
        ("Undo gives it back", undo(), true, &small, 60, &again),
        (
            "a new fixture changes the start size",
            par("PAR 2", 4),
            true,
            &wide,
            60,
            &again,
        ),
        ("a side", side("Front", 5500), true, &deep, 60, &again),
        ("Undo gives the start size", undo(), true, &wide, 60, &again),
        (
            "the side again",
            side("Front", 5500),
            true,
            &deep,
            60,
            &again,
        ),
        ("a new fixture", par("PAR 3", 7), true, &deep, 60, &again),
        (
            "a new fixture changes no own size",
            par("PAR 4", 10),
            true,
            &deep,
            60,
            &again,
        ),
        (
            "Lock",
            json!({"LockExecute": {"on": true}}),
            true,
            &deep,
            60,
            &again,
        ),
        (
            "the height while Lock is on",
            height(2600),
            true,
            &low,
            60,
            &again,
        ),
        (
            "no Lock",
            json!({"LockExecute": {"on": false}}),
            true,
            &low,
            60,
            &again,
        ),
        (
            "the left side",
            side("Left", -2500),
            true,
            &narrow,
            60,
            &again,
        ),
        (
            "a room of less than 1 m",
            side("Left", 2001),
            false,
            &narrow,
            60,
            &again,
        ),
        (
            "a room of more than 100 m",
            side("Front", 98_001),
            false,
            &narrow,
            60,
            &again,
        ),
        (
            "a side too far away",
            side("Right", 100_001),
            false,
            &narrow,
            60,
            &again,
        ),
        (
            "a side too far for a number",
            side("Left", i32::MIN),
            false,
            &narrow,
            60,
            &again,
        ),
        ("too low", height(999), false, &narrow, 60, &again),
        ("too high", height(100_001), false, &narrow, 60, &again),
        ("1 Undo takes the side back", undo(), true, &low, 60, &again),
    ];
    let mut places = picture(&mut socket).await["room"]["places"].take();
    assert_eq!(places[0]["at"][1], 4000, "it hangs from the top of now");
    for (event, sent, taken, size, haze, things) in events {
        let patches = sent.get("Patch").is_some();
        let reply = command(&mut socket, sent).await;
        assert_eq!(reply.get("Refused").is_none(), taken, "{event}: {reply}");
        let now = picture(&mut socket).await["room"].take();
        assert_eq!(&now["size"], size, "{event}");
        assert_eq!(now["haze"], haze, "{event}");
        assert_eq!(&now["things"], things, "{event}");
        if patches {
            places = now["places"].clone();
        }
        places[0]["at"][1] = size["height"].clone();
        assert_eq!(
            now["places"], places,
            "{event}: the lower room takes the lamp at its top down, and no fixture moves in another way"
        );
    }

    for _ in 2..16 {
        assert_eq!(command(&mut socket, add("Wall")).await, json!("Accepted"));
    }
    let truss = edit(json!("AddTruss"));
    assert_eq!(command(&mut socket, truss).await, json!("Accepted"));
    let full = picture(&mut socket).await["room"].take();
    assert_eq!(full["things"].as_array().unwrap().len(), 16);
    assert_eq!(full["trusses"].as_array().unwrap().len(), 1);
    let refused = command(&mut socket, add("Wall")).await;
    assert!(refused.get("Refused").is_some(), "17 things: {refused}");
    assert_eq!(picture(&mut socket).await["room"], full);
    stop(&mut socket, &mut first).await;
    let text: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
    assert_eq!(text["room"]["size"], low, "the file has the own size");

    let (mut second, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    let again = assert_show(&mut socket, &json!("Kept")).await;
    assert_eq!(again["room"], full, "the same room after a restart");
    stop(&mut socket, &mut second).await;
    let _ = std::fs::remove_file(&file);
}

/// 2 clients of one engine: `desk` sends, and `stream` only hears what changes. `all` are the
/// screens that both must have now, and `undo` is whether Undo has a step.
struct Screens {
    desk: Socket,
    stream: Socket,
    all: Vec<Value>,
    undo: bool,
    /// The highest id of a screen until now.
    last: Option<u64>,
}

impl Screens {
    /// 2 new clients of an engine that just started with the screens `all`.
    async fn at_start(listen: &str, all: Vec<Value>, last: Option<u64>) -> Self {
        let (desk, mut stream) = (connect(listen).await, connect(listen).await);
        let start = answer_to(&mut stream, &json!("Subscribe")).await["Picture"].take();
        assert_eq!(start["show"], "Kept");
        assert_eq!(start["screens"], json!(all), "all screens at the start");
        assert_eq!(start["steps"]["undo"], json!(null), "no step at the start");
        Self {
            desk,
            stream,
            all,
            undo: false,
            last,
        }
    }

    /// The picture has the screens `after`, and `stream` hears of those that `event` changed only.
    async fn shows(&mut self, event: &str, after: Vec<Value>, undo: bool) {
        let now = picture(&mut self.desk).await;
        assert_eq!(now["screens"], json!(after), "{event}");
        // the values of the programmer are steps too, and they come before these
        let step = &now["steps"]["undo"];
        let is_step = step.is_object() && step["of"] != "Values";
        assert_eq!(is_step, undo, "{event}: a step of Undo");
        if after != self.all {
            let put: Vec<_> = (after.iter())
                .filter(|screen| !self.all.contains(screen))
                .collect();
            let gone: Vec<_> = (self.all.iter())
                .map(|screen| &screen["id"])
                .filter(|id| after.iter().all(|screen| screen["id"] != **id))
                .collect();
            let heard = loop {
                let mut message = common::message(&mut self.stream).await;
                let screens = message["Changed"]["screens"].take();
                if !screens.is_null() {
                    break screens;
                }
            };
            assert_eq!(heard, json!({"put": put, "gone": gone}), "{event}");
        }
        self.all = after;
        self.undo = undo;
    }

    /// Sends `request`, which has the answer `reply` and leaves the screens `after`.
    async fn does(
        &mut self,
        event: &str,
        request: &Value,
        reply: &Value,
        after: &[&Value],
        undo: bool,
    ) {
        assert_eq!(answer_to(&mut self.desk, request).await, *reply, "{event}");
        let after = after.iter().map(|screen| (*screen).clone()).collect();
        self.shows(event, after, undo).await;
    }

    /// Sends `request`, which is refused and changes nothing.
    async fn refuses(&mut self, event: &str, request: &Value, reason: &Value) {
        let reply = answer_to(&mut self.desk, request).await;
        assert_eq!(reply, json!({"Refused": {"reason": reason}}), "{event}");
        let (same, undo) = (self.all.clone(), self.undo);
        self.shows(event, same, undo).await;
    }

    /// Puts a new screen: the screen with its id, which no screen had before.
    async fn adds(&mut self, event: &str, name: &str, data: &str, quiet: bool) -> Value {
        let mut request = json!({"PutScreen": {"screen": null, "name": name, "data": data}});
        if quiet {
            request["PutScreen"]["quiet"] = json!(true);
        }
        let reply = answer_to(&mut self.desk, &request).await;
        let id = (reply["Screen"]["screen"].as_u64())
            .unwrap_or_else(|| panic!("{event}: no id of a screen in {reply}"));
        assert!(Some(id) > self.last, "{event}: {id} after {:?}", self.last);
        self.last = Some(id);
        let screen = json!({"id": id, "name": name, "data": data});
        let mut after = self.all.clone();
        after.push(screen.clone());
        let undo = self.undo || !quiet;
        self.shows(event, after, undo).await;
        screen
    }
}

/// A screen is an id, a name and a text that the engine never reads. Each change of a screen is a
/// step of Undo that takes back only this screen, but a quiet one is no step. A refused change
/// changes nothing, another client hears only of the screens that changed, and no byte of the
/// output changes. After a restart all screens are equal.
#[tokio::test]
async fn a_screen_that_the_engine_does_not_know_is_equal_after_undo_and_a_restart() {
    const GRID: &str = r#"{"columns": 48, "rows": 2, "title": "Bühne ✓",
"widgets": [
{"widget": "Nobody knows me", "at": [1, 1, 24, 2]},
{"widget": "Nobody knows me", "at": [25, 1, 24, 2]}]}"#;
    // Red at full, and the dimmer at 0x8080 of 0xFFFF, which is 128 of 255.
    const HELD: [u8; 4] = [255, 0, 0, 128];

    let file = show_file("screens");
    let (mut first, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    let mut dimmed = par("PAR 1", 37);
    dimmed["Patch"]["mode"] = json!("RGB Dimmer");
    assert_eq!(
        patch_once_read(&mut socket, dimmed).await,
        json!({"Patched": {"fixture": 1}})
    );
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let set = json!({"SetOutput": {
        "output": 1, "kind": ddp, "universes": [1], "rate": null,
    }});
    assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    stop(&mut socket, &mut first).await;

    // The second start has the fixture and the output, and no step of Undo.
    let (mut second, listen) = engine(&file, false);
    let mut screens = Screens::at_start(&listen, Vec::new(), None).await;
    let half =
        json!({"SetIntensity": {"target": {"Fixture": {"fixture": 1}}, "intensity": 0x8080}});
    assert!(taken(&command(&mut screens.desk, half).await));
    assert!(taken(&command(&mut screens.desk, red_colour()).await));
    until_ddp(&udp, &HELD).await;

    let put = |screen: &Value| {
        json!({"PutScreen": {
            "screen": screen["id"], "name": screen["name"], "data": screen["data"],
        }})
    };
    let put_with = |screen: &Value, key: &str, value: Value| {
        let mut request = put(screen);
        request["PutScreen"][key] = value;
        request
    };
    let quiet = |screen: &Value| put_with(screen, "quiet", json!(true));
    let part = |screen: &Value| put_with(screen, "step", json!(7));
    let remove = |screen: &Value| json!({"RemoveScreen": {"screen": screen["id"]}});
    let with = |screen: &Value, key: &str, to: &str| {
        let mut other = screen.clone();
        other[key] = json!(to);
        other
    };
    let id_of = |screen: &Value| json!({"Screen": {"screen": screen["id"]}});
    let send = |command: Value| json!({"Send": {"command": command}});
    let undo = send(json!("Undo"));
    let lock = |on: bool| send(json!({"LockExecute": {"on": on}}));
    let accepted = json!("Accepted");
    let no_such = json!("NoSuchScreen");

    let s = &mut screens;
    // It has no name, and its text is no JSON.
    let b = s.adds("a quiet new screen", "", "not a grid {", true).await;
    let gone = s.adds("a new screen", "Club", GRID, false).await;
    let other = with(&gone, "data", "another text");
    s.does(
        "a new text",
        &put(&other),
        &id_of(&gone),
        &[&b, &other],
        true,
    )
    .await;
    s.does("Undo of the text", &undo, &id_of(&gone), &[&b, &gone], true)
        .await;
    s.does("Undo of the screen", &undo, &id_of(&gone), &[&b], false)
        .await;
    s.does("an equal Put", &put(&b), &id_of(&b), &[&b], false)
        .await;
    s.refuses("a Put of no screen", &put(&gone), &no_such).await;
    s.refuses("a quiet Put of no screen", &quiet(&gone), &no_such)
        .await;
    s.refuses("a removal of no screen", &remove(&gone), &no_such)
        .await;

    let a = s.adds("a grid", "Club", GRID, false).await;
    let c = s.adds("the same name and text", "Club", GRID, false).await;
    let renamed = with(&a, "name", "Küche \"2\"");
    s.does(
        "a name",
        &put(&renamed),
        &id_of(&a),
        &[&b, &renamed, &c],
        true,
    )
    .await;
    s.does("Undo of the name", &undo, &id_of(&a), &[&b, &a, &c], true)
        .await;

    let a2 = with(&a, "data", "a 2");
    let a3 = with(&a, "data", "a 3");
    let b2 = with(&b, "data", "b 2");
    let c2 = with(&c, "data", "c 2");
    let c3 = with(&c, "data", "c 3");
    s.does("a step of A", &put(&a2), &id_of(&a), &[&b, &a2, &c], true)
        .await;
    s.does("B, quiet", &quiet(&b2), &id_of(&b), &[&b2, &a2, &c], true)
        .await;
    s.does("Undo of A only", &undo, &id_of(&a), &[&b2, &a, &c], true)
        .await;
    s.does("A again", &put(&a2), &id_of(&a), &[&b2, &a2, &c], true)
        .await;
    s.does("A, quiet", &quiet(&a3), &id_of(&a), &[&b2, &a3, &c], true)
        .await;
    s.does("Undo of all of A", &undo, &id_of(&a), &[&b2, &a, &c], true)
        .await;

    let groups = picture(&mut s.desk).await["groups"].take();
    let front = send(json!({"SetGroup": {
        "name": "front", "members": [{"Fixture": {"fixture": 1}}],
    }}));
    s.does("a group", &front, &accepted, &[&b2, &a, &c], true)
        .await;
    assert_ne!(picture(&mut s.desk).await["groups"], groups);
    s.does("C, quiet", &quiet(&c2), &id_of(&c), &[&b2, &a, &c2], true)
        .await;
    s.does("Undo, group", &undo, &accepted, &[&b2, &a, &c2], true)
        .await;
    assert_eq!(picture(&mut s.desk).await["groups"], groups);

    s.does("part 1", &part(&a2), &id_of(&a), &[&b2, &a2, &c2], true)
        .await;
    s.does("part 2", &part(&a3), &id_of(&a), &[&b2, &a3, &c2], true)
        .await;
    s.does("part 3", &part(&c3), &id_of(&c), &[&b2, &a3, &c3], true)
        .await;
    s.does("Undo, 3 parts", &undo, &id_of(&c), &[&b2, &a, &c2], true)
        .await;
    s.does("a removal", &remove(&a), &accepted, &[&b2, &c2], true)
        .await;
    s.does("Undo, removal", &undo, &id_of(&a), &[&b2, &a, &c2], true)
        .await;

    s.does("before Lock", &put(&a2), &id_of(&a), &[&b2, &a2, &c2], true)
        .await;
    s.does("Lock", &lock(true), &accepted, &[&b2, &a2, &c2], true)
        .await;
    let locked = json!("Locked");
    s.refuses("a Put while Lock is on", &put(&a3), &locked)
        .await;
    s.refuses("a removal while Lock is on", &remove(&a), &locked)
        .await;
    s.refuses("Undo while Lock is on", &undo, &locked).await;
    let all = [&b2, &a3, &c2];
    s.does("quiet with Lock", &quiet(&a3), &id_of(&a), &all, true)
        .await;
    s.does("no Lock", &lock(false), &accepted, &all, true).await;

    let stale = json!("Stale");
    let show_id = picture(&mut s.desk).await["show_id"].as_u64().unwrap();
    let another_show = put_with(&a2, "show_id", json!(show_id + 1));
    s.refuses("a Put for another show", &another_show, &stale)
        .await;
    let mut another_show = remove(&a);
    another_show["RemoveScreen"]["show_id"] = json!(show_id + 1);
    s.refuses("a removal for another show", &another_show, &stale)
        .await;

    // The first letter has 2 bytes.
    const LARGE: usize = 1_000_000;
    let text = format!("ü{}", "x".repeat(LARGE));
    let d = s.adds("a large text", "Wände", &text, false).await;
    let d2 = with(&d, "data", &"y".repeat(LARGE));
    let all = [&b2, &a3, &c2, &d2];
    s.does("another large text", &put(&d2), &id_of(&d), &all, true)
        .await;
    s.does("no large text", &remove(&d2), &accepted, &all[..3], true)
        .await;
    let e = s.adds("a quiet large text", "Wände", &text, true).await;
    let all = [&b2, &a3, &c2, &d2, &e];
    s.does("Undo", &undo, &id_of(&d), &all, true).await;

    let udp = udp.into_std().unwrap();
    let mut packets = common::arrived(&udp);
    common::advance(listen.parse().unwrap(), 1000).await;
    let last = common::arrived(&udp);
    assert!(!last.is_empty(), "the output sends after the last change");
    packets.extend(last);
    for packet in packets {
        assert_eq!(packet.get(10 + 36..10 + 40), Some(&HELD[..]));
    }
    stop(&mut screens.desk, &mut second).await;

    let (mut third, listen) = engine(&file, false);
    let mut screens = Screens::at_start(&listen, screens.all, screens.last).await;
    let s = &mut screens;
    s.does("removal", &remove(&e), &accepted, &all[..4], true)
        .await;
    s.does("removal", &remove(&d2), &accepted, &all[..3], true)
        .await;
    s.adds("a new one after a restart", "Club", GRID, false)
        .await;
    stop(&mut screens.desk, &mut third).await;
    let _ = std::fs::remove_file(&file);
}

/// A row goes on in a new line after 24 fixtures, and the lines stand nearer when they are many:
/// so each start place of a large rig is inside the limits of a side of the room (VISUALIZER-ROOM).
#[tokio::test]
async fn each_start_place_of_300_fixtures_is_inside_the_room() {
    let file = old_show_file("start-places");
    let (mut running, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    for n in 0..300 {
        let strip = json!({"PatchStrip": {
            "name": format!("Lamp {}", n + 1), "pixels": 1, "color": "Rgb",
            "at": {"universe": 1 + n / 170, "address": 1 + 3 * (n % 170)},
        }});
        let reply = command(&mut socket, strip).await;
        assert_eq!(reply, json!({"Patched": {"fixture": n + 1}}));
    }
    let places = |picture: &Value| -> Vec<(i64, i64)> {
        let places = picture["room"]["places"].as_array().expect("the places");
        assert_eq!(places.len(), 300);
        let sides = &picture["room"]["size"]["sides"];
        let side = |at: usize| sides[at].as_i64().unwrap();
        assert!(side(1) - side(0) <= 100_000, "{sides}");
        assert!(side(3) - side(2) <= 100_000, "{sides}");
        (places.iter())
            .map(|place| {
                let [x, z] = [0, 2].map(|axis| place["at"][axis].as_i64().unwrap());
                assert!((side(0)..=side(1)).contains(&x), "{place} in {sides}");
                assert!((side(2)..=side(3)).contains(&z), "{place} in {sides}");
                (x, z)
            })
            .collect()
    };

    // One row: 12 lines of 24, and a line of 12 at the back. Each line is in the middle.
    let one_row = places(&picture(&mut socket).await);
    let wanted: Vec<_> = (0..300)
        .map(|n| {
            let (line, at, long) = (n / 24, n % 24, if n < 288 { 24 } else { 12 });
            (1200 * at - 600 * (long - 1), 15_000 - 2500 * line)
        })
        .collect();
    assert_eq!(one_row, wanted);

    // A group for each fixture, as pixel panels have: 300 lines in 90 m, the first one nearest.
    for fixture in 1..=300 {
        let group = json!({"SetGroup": {
            "name": format!("Group {fixture}"), "members": [{"Fixture": {"fixture": fixture}}],
        }});
        assert_eq!(command(&mut socket, group).await, json!("Accepted"));
    }
    let rows = places(&picture(&mut socket).await);
    assert!(rows.iter().all(|(x, _)| *x == 0), "{rows:?}");
    assert!(rows.windows(2).all(|two| two[1].1 < two[0].1), "{rows:?}");
    assert!(rows[0].1 - rows[299].1 <= 90_000, "{rows:?}");
    stop(&mut socket, &mut running).await;
    let _ = std::fs::remove_file(&file);
}

/// Sends universe 1 over DDP to `udp`, lights fixture 1 full white, waits for `bytes` from 37.
async fn full_white(socket: &mut Socket, udp: &UdpSocket, bytes: &[u8]) {
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let set = json!({"SetOutput": {
        "output": 1, "kind": ddp, "universes": [1], "rate": null,
    }});
    assert_eq!(command(socket, set).await, json!("Accepted"));
    let fixture = json!({"Fixture": {"fixture": 1}});
    let full = json!({"SetIntensity": {"target": fixture, "intensity": 65535}});
    let white =
        json!({"SetColour": {"target": fixture, "red": 65535, "green": 65535, "blue": 65535}});
    assert!(taken(&command(socket, full).await));
    assert!(taken(&command(socket, white).await));
    until_ddp(udp, bytes).await;
}

/// Eurolite LED IP PIX Strobe Frost, "7 Channel": red, green, blue, warm white, cold white,
/// strobe, frost. QLC+ declares both whites `White`: each takes the part red, green and blue
/// share, before and after the show is saved and opened without the library.
#[tokio::test]
async fn warm_and_cold_white_both_light_before_and_after_reopening() {
    let file = show_file("two-whites");
    let frost = json!({"Patch": {
        "name": "Frost", "maker": "Eurolite", "model": "LED IP PIX Strobe Frost",
        "mode": "7 Channel", "at": {"universe": 1, "address": 37},
    }});
    let white = [0, 0, 0, 255, 255, 0, 0];
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();

    let (mut first, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    assert_show(&mut socket, &json!("Kept")).await;
    assert_eq!(
        patch_once_read(&mut socket, frost).await,
        json!({"Patched": {"fixture": 1}})
    );
    full_white(&mut socket, &udp, &white).await;
    stop(&mut socket, &mut first).await;
    assert!(file.exists(), "saved");

    let (mut second, listen) = engine(&file, false);
    let mut socket = connect(&listen).await;
    assert_show(&mut socket, &json!("Kept")).await;
    full_white(&mut socket, &udp, &white).await;
    stop(&mut socket, &mut second).await;
    let _ = std::fs::remove_file(&file);
}

/// The reason is the same at the start and for Open. A wrong record says which thing it is, by its number
/// and its name, and which field is wrong: a cue also has its cue stack, or none when that is not there.
#[tokio::test]
async fn a_file_the_engine_cannot_open_is_left_alone_and_the_picture_says_why() {
    let mode = r#"{"name":"RGB","channels":[],"pixels":[],"layout":null,"degrees":null}"#;
    let rules = r#""rules":{"brightness":"Latest","other_end":"Reveal"}"#;
    let past = format!(
        r#"{{"patch":[{{"fixture":1,"name":"PAR","mode":"m","at":{{"universe":64000,"address":1}},"first":1}}],"groups":[],"looks":[],{rules},"modes":{{"m":{{"maker":"Generic","model":"Generic RGB","mode":{mode}}}}},"outputs":[]}}"#
    );
    // The cue stack Violet with the cue Drop. `change` makes 1 fault in it.
    let with_things = |change: fn(&mut Value)| {
        let mut show = json!({
            "version": 2, "patch": [], "groups": [],
            "things": [
                {"id": 4, "is": {"Stack": {
                    "name": "Violet", "priority": "Normal", "fade_out": 0, "solo_group": null,
                    "order": "Loop", "speed": "Normal", "unit": "Seconds",
                    "colour": null,
                }}},
                {"id": 7, "is": {"Cue": {
                    "stack": 4, "name": "Drop", "fade_in": 0, "hold": 1,
                }}},
            ],
            "order": {"Cue": [7]},
            "execute": [{
                "look": 4, "page": 1, "cell": [1, 1], "columns": 1, "rows": 1, "press": "Hybrid",
                "held": "AtOnce", "playback": "Button", "start": "Now",
            }],
            "rules": {"brightness": "Latest", "other_end": "Reveal"}, "modes": {}, "outputs": [],
        });
        change(&mut show);
        show.to_string()
    };
    let stack = |field: &str| json!({"Thing": {"kind": "Stack", "id": 4, "name": "Violet", "stack": null, "field": field}});
    let cue = |id: u32, stack: Value, field: &str| json!({"Thing": {"kind": "Cue", "id": id, "name": "Drop", "stack": stack, "field": field}});
    let violet = json!({"id": 4, "name": "Violet"});

    // With no fault it opens, so each reason below comes from its fault.
    let folder = common::new_folder("left-alone");
    let file = |name: &str| folder.join(format!("{name}.bossylights"));
    std::fs::write(file("correct"), with_things(|_| {})).unwrap();
    let (mut running, listen) = engine(&file("correct"), false);
    let mut socket = connect(&listen).await;
    assert_show(&mut socket, &json!("Kept")).await;
    stop(&mut socket, &mut running).await;

    // (case, the file, why)
    let cases = [
        (
            "broken",
            "not a show file".to_string(),
            json!({"Broken": {"line": 1, "column": 2}}),
        ),
        (
            "past_the_universes",
            past,
            json!({"Refused": {"reason": {"NoSuchUniverse": {"universes": 63_999}}}}),
        ),
        (
            "a_cue_stack_with_a_wrong_value",
            with_things(|show| show["things"][0]["is"]["Stack"]["fade_out"] = json!(-3)),
            stack("fade_out"),
        ),
        (
            "a_cue_stack_with_a_field_that_is_not_known",
            with_things(|show| show["things"][0]["is"]["Stack"]["volume"] = json!(1)),
            stack("volume"),
        ),
        (
            "a_cue_with_a_wrong_value",
            with_things(|show| show["things"][1]["is"]["Cue"]["hold"] = json!("long")),
            cue(7, violet.clone(), "hold"),
        ),
        (
            "a_cue_with_a_field_that_is_not_known",
            with_things(|show| show["things"][1]["is"]["Cue"]["volume"] = json!(1)),
            cue(7, violet, "volume"),
        ),
        (
            "a_cue_of_a_cue_stack_that_is_not_there",
            // Violet keeps its own cue, so this is the only fault.
            with_things(|show| {
                let mut cue = show["things"][1].clone();
                cue["id"] = json!(8);
                cue["is"]["Cue"]["stack"] = json!(9);
                show["things"].as_array_mut().unwrap().push(cue);
                show["order"]["Cue"] = json!([7, 8]);
            }),
            cue(8, Value::Null, "stack"),
        ),
    ];
    for (case, text, why) in cases {
        let file = file(case);
        std::fs::write(&file, &text).unwrap();
        let (mut running, listen) = engine(&file, false);
        let mut socket = connect(&listen).await;
        let picture = assert_show(&mut socket, &json!({"LeftAlone": {"why": why}})).await;
        assert_eq!(picture["patch"], json!([]), "{case}");
        assert_eq!(picture["show_name"], case, "{case}");
        let open = json!({"OpenShow": {"path": file}});
        assert_eq!(
            answer_to(&mut socket, &open).await,
            json!({"OpenFailed": {"why": why}}),
            "{case}"
        );
        // a change is not saved
        assert_eq!(
            command(&mut socket, strip("Strip", 1)).await,
            json!({"Patched": {"fixture": 1}}),
            "{case}"
        );
        stop(&mut socket, &mut running).await;
        assert_eq!(std::fs::read_to_string(&file).unwrap(), text, "{case}");
        assert!(!saving(&file).exists(), "{case}");
    }
    std::fs::remove_dir_all(&folder).unwrap();
}

/// A power cut or a crash can come as soon as the desk says "saved". No earlier change is lost then.
#[tokio::test]
async fn an_engine_that_ends_by_force_when_the_show_is_saved_loses_no_change() {
    let file = show_file("killed");
    let mut names = Vec::new();
    let mut states = Vec::new();
    for round in 0..4 {
        let (mut running, listen) = engine(&file, false);
        let mut socket = connect(&listen).await;
        let opened = assert_show(&mut socket, &json!("Kept")).await;
        let patch = opened["patch"].as_array().unwrap();
        let found: Vec<_> = patch.iter().map(|fixture| &fixture["name"]).collect();
        assert_eq!(found, names.iter().collect::<Vec<_>>(), "start {round}");
        for change in 0..3 {
            let name = format!("Strip {round}.{change}");
            let reply = command(&mut socket, strip(&name, 1 + 20 * names.len() as u16)).await;
            assert!(reply.get("Patched").is_some(), "{reply}");
            names.push(json!(name));
        }
        let picture = answer_to(&mut socket, &json!("Query")).await;
        states.push(picture["Picture"]["show"].clone());
        until_picture(&mut socket, "show", &json!("Kept")).await;
        running.engine.kill().unwrap();
        running.engine.wait().unwrap();
    }
    assert!(states.contains(&json!("Saving")), "{states:?}");
    let _ = std::fs::remove_file(&file);
}

/// While Record live records, the show counts as saved only when the file has each action up to now.
/// So a crash keeps the recording as a take, and its normal end gives the same take.
#[tokio::test]
async fn an_engine_that_ends_by_force_while_record_live_records_keeps_the_recording() {
    let file = show_file("recorded");
    let takes = || {
        let saved: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        saved["takes"].clone()
    };
    let folder = tempfile::tempdir().unwrap();
    common::silent_mp3(folder.path());
    let (mut running, listen) = engine(&file, false);
    let mut socket = connect(&listen).await;
    for request in [
        json!({"AddFolder": {"path": folder.path()}}),
        json!({"OpenSong": {"song": 0}}),
        json!({"RecordLive": {"on": true}}),
        json!("PlaySong"),
    ] {
        assert_eq!(answer_to(&mut socket, &request).await, "Accepted");
    }
    let mut recorded = json!(null);
    for (actions, change) in [
        (1, json!({"SetMaster": {"level": 200}})),
        (2, json!({"Blackout": {"on": true}})),
    ] {
        assert_eq!(command(&mut socket, change).await, "Accepted");
        loop {
            let picture = answer_to(&mut socket, &json!("Query")).await["Picture"].take();
            let tail = picture["record_live"]["tail"].as_array().unwrap().len();
            if tail == actions && picture["show"] == "Kept" {
                break;
            }
        }
        recorded = takes();
        let on_disk = recorded[0]["actions"].as_array().map(Vec::len);
        // in the file the recording ends now, and Blackout goes off at the end
        let off = usize::from(actions == 2);
        assert_eq!(on_disk, Some(actions + off), "{recorded}");
    }
    running.engine.kill().unwrap();
    running.engine.wait().unwrap();

    let (mut running, listen) = engine(&file, false);
    let mut socket = connect(&listen).await;
    assert_show(&mut socket, &json!("Kept")).await;
    assert_eq!(takes(), recorded, "after the start");
    // The next recording goes into its own take, also when it ends normally.
    for request in [
        json!({"OpenSong": {"song": 0}}),
        json!({"RecordLive": {"on": true}}),
        json!("PlaySong"),
        json!({"Send": {"command": {"SetMaster": {"level": 100}}}}),
        json!("PauseSong"),
        json!({"RecordLive": {"on": false}}),
    ] {
        assert_eq!(answer_to(&mut socket, &request).await, "Accepted");
    }
    stop(&mut socket, &mut running).await;
    assert_eq!(takes()[0], recorded[0]);
    assert_eq!(takes().as_array().unwrap().len(), 2);
    let _ = std::fs::remove_file(&file);
}

/// A report of VirtualDJ about `deck`: a trigger and its value.
fn deck_report(deck: u8, trigger: &str, value: Value) -> String {
    let trigger = format!("deck {deck} {trigger}");
    let report = json!({"evt": "subscribed", "trigger": trigger, "value": value});
    format!("{report}\n")
}

/// VirtualDJ says that `deck` has the song `file` and plays it at the place `at` in ms, and whether it is
/// the master deck.
fn deck_says(deck: u8, file: &Path, at: u64, master: bool) -> String {
    [
        ("get_filepath", json!(file)),
        ("loaded", json!("on")),
        ("play", json!("on")),
        ("masterdeck", json!(if master { "on" } else { "off" })),
        ("get_pitch_value", json!(100.0)),
        (PLACE, json!(at)),
    ]
    .map(|(trigger, value)| deck_report(deck, trigger, value))
    .concat()
}

/// The place of a deck in its song, in ms.
const PLACE: &str = "get_time elapsed absolute";

/// `deck` becomes the master deck, and the other one of 2 is it no more.
fn master_deck(deck: u8) -> String {
    [(3 - deck, "off"), (deck, "on")]
        .map(|(deck, is)| deck_report(deck, "masterdeck", json!(is)))
        .concat()
}

/// Each action of each take in the saved show `file`.
async fn takes_of(socket: &mut Socket, file: &Path) -> Vec<Value> {
    wait_for_saves(socket).await;
    let saved: Value = serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap();
    let takes = saved["takes"].as_array().unwrap().iter();
    takes
        .flat_map(|take| take["actions"].as_array().unwrap().clone())
        .collect()
}

/// The operator turns Record live on 1 time and plays the light through a mix of 2 songs. Each song has
/// its own take then, and with PERFORM on it gives the same light again. The file of the song before them
/// never comes, as while macOS asks the operator whether the app may use its folder.
#[tokio::test]
async fn a_dj_set_gives_each_song_its_own_take() {
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("Set.bossylights");
    common::silent_mp3(folder.path());
    let [one, two] = ["Friday.mp3", "Saturday.mp3"].map(|name| folder.path().join(name));
    let audio = std::fs::read(&one).unwrap();
    std::fs::write(&two, [&audio[..], &audio[..417 * 100]].concat()).unwrap();
    // 2 files that he did not add to the Song list
    let other = tempfile::tempdir().unwrap();
    let [three, tool] = ["Sunday.mp3", "Tool.wav"].map(|name| other.path().join(name));
    std::fs::write(&three, [&audio[..], &audio[..417 * 200]].concat()).unwrap();
    std::fs::write(&tool, "RIFF").unwrap();
    // to open a pipe waits until another program writes to it
    let [cloud, late] = ["Cloud.mp3", "Late.mp3"].map(|name| {
        let pipe = other.path().join(name);
        let made = Command::new("mkfifo").arg(&pipe).status().unwrap();
        assert!(made.success());
        pipe
    });
    let (mut running, listen) = engine(&file, false);
    let mut socket = connect(&listen).await;
    let address = listen.parse().unwrap();
    assert_eq!(
        answer_to(&mut socket, &json!({"AddFolder": {"path": folder.path()}})).await,
        "Accepted"
    );
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let output = json!({"SetOutput": {"output": 1, "kind": ddp, "universes": [1], "rate": null}});
    assert_eq!(command(&mut socket, output).await, "Accepted");
    for (stack, start) in [(1, 1), (2, 11)] {
        command(&mut socket, strip(&format!("Strip {stack}"), start)).await;
        let target = json!({"Fixture": {"fixture": stack}});
        command(
            &mut socket,
            json!({"SetIntensity": {"target": target, "intensity": 65535}}),
        )
        .await;
        command(
            &mut socket,
            json!({"SetColour": {"target": target, "red": 65535, "green": 0, "blue": 0}}),
        )
        .await;
        command(&mut socket, json!("Record")).await;
        command(&mut socket, json!({"StopStack": {"stack": stack}})).await;
        command(
            &mut socket,
            json!({"SetButtonPress": {"stack": stack, "press": "Toggle"}}),
        )
        .await;
    }
    let says = async |text: String| {
        let now = &common::advance(address, 1).await["now"];
        common::post(address, &format!("/test/os2l?time={now}"), text.as_bytes()).await;
    };
    // The read of a file needs real time, and the song goes on meanwhile.
    let until = async |socket: &mut Socket, is_so: &dyn Fn(&Value) -> bool| {
        while !is_so(&picture(socket).await) {
            common::advance(address, 1).await;
        }
    };
    // VirtualDJ is there, and the desk finds the songs of its decks
    says(deck_says(1, &one, 0, true) + &deck_says(2, &cloud, 0, false)).await;
    until(&mut socket, &|picture| {
        let decks = &picture["virtualdj"]["mixer"]["decks"];
        decks[0]["song"].to_string().contains("InList")
            && decks[1]["song"] == "Reading"
            && picture["file_waits"] == json!([cloud])
    })
    .await;
    says(
        [
            deck_says(1, &one, 0, true),
            deck_says(2, &two, 5_000, false),
        ]
        .concat(),
    )
    .await;
    until(&mut socket, &|picture| {
        let decks = picture["virtualdj"]["mixer"]["decks"].as_array();
        let found = |deck: &Value| deck["song"].to_string().contains("InList");
        let bare = |deck: &Value| deck["no_cues"] == true;
        picture["file_waits"] == json!([])
            && (decks.is_some_and(|decks| decks.len() == 2 && decks.iter().all(found)))
            && (decks.is_some_and(|decks| decks.iter().all(bare)))
    })
    .await;
    let tap = async |socket: &mut Socket, stack: u8| {
        command(socket, json!({"PressButton": {"stack": stack}})).await;
        command(socket, json!({"ReleaseButton": {"stack": stack}})).await;
    };
    let lit = async |socket: &mut Socket| {
        let sent = answer_to(socket, &json!({"Sent": {"output": 1}})).await;
        [0, 10].map(|at| sent["Sent"]["bytes"][at] == 255)
    };
    assert_eq!(
        answer_to(&mut socket, &json!({"RecordLive": {"on": true}})).await,
        "Accepted"
    );
    says(
        [
            deck_says(1, &one, 10_000, true),
            deck_says(2, &two, 0, false),
        ]
        .concat(),
    )
    .await;
    common::advance(address, 1_000).await;
    tap(&mut socket, 1).await;
    common::advance(address, 1_000).await;
    tap(&mut socket, 2).await;
    common::advance(address, 1_000).await;
    says(master_deck(2)).await;
    common::advance(address, 2_000).await;
    tap(&mut socket, 1).await;
    common::advance(address, 3_000).await;
    assert_eq!(lit(&mut socket).await, [false, true]);
    // The desk says where the recording goes, and adds the song that is not in the Song list.
    let stores = async |socket: &mut Socket, wanted: &str| {
        until(socket, &|picture| {
            let plays = &picture["song_that_plays"];
            let says = match (&plays["not_stored"], plays["song"].as_u64()) {
                (Value::Null, Some(song)) => {
                    &picture["songs"][usize::try_from(song).unwrap()]["path"]
                }
                (why, _) => why,
            };
            says.as_str().is_some_and(|says| says.ends_with(wanted))
        })
        .await;
    };
    stores(&mut socket, "Saturday.mp3").await;
    says(deck_says(1, &tool, 0, true) + &deck_report(2, "masterdeck", json!("off"))).await;
    stores(&mut socket, "NotMp3").await;
    // The desk stores the presses while it still reads the file, also when the file leaves its deck.
    says(deck_says(1, &late, 0, true)).await;
    until(&mut socket, &|picture| {
        let plays = &picture["song_that_plays"];
        [&plays["song"], &plays["deck"], &plays["not_stored"]]
            == [&json!(null), &json!(1), &json!(null)]
    })
    .await;
    says(deck_report(1, PLACE, json!(20_000))).await;
    for _ in 0..2 {
        tap(&mut socket, 1).await;
        common::advance(address, 2_000).await;
    }
    says(deck_report(1, PLACE, json!(0)) + &deck_says(1, &three, 0, true)).await;
    stores(&mut socket, "Sunday.mp3").await;
    says(deck_report(1, PLACE, json!(8_000))).await;
    tap(&mut socket, 1).await;
    common::advance(address, 2_000).await;
    // No press is lost while the people hear no deck: the decks stand, his song plays with no volume, and
    // then it stands again, for the light at the place that the people heard last.
    let [plays, stands] = ["on", "off"].map(|is| {
        [1, 2]
            .map(|deck| deck_report(deck, "play", json!(is)))
            .concat()
    });
    says(stands.clone() + &deck_report(1, PLACE, json!(10_000))).await;
    common::advance(address, 5_000).await;
    tap(&mut socket, 2).await;
    stores(&mut socket, "Sunday.mp3").await;
    let volumes = |is: u8| [1, 2].map(|deck| deck_report(deck, "volume", json!(is)));
    says(volumes(0).concat() + &plays + &deck_report(1, PLACE, json!(10_000))).await;
    common::advance(address, 3_000).await;
    tap(&mut socket, 1).await;
    stores(&mut socket, "Sunday.mp3").await;
    common::advance(address, 1_000).await;
    says(stands + &deck_report(1, PLACE, json!(14_000))).await;
    common::advance(address, 1_000).await;
    tap(&mut socket, 1).await;
    stores(&mut socket, "Sunday.mp3").await;
    says(volumes(1).concat()).await;
    // PERFORM off leaves Record live on, and with no song in the player it stores nothing.
    for on in [false, true] {
        assert_eq!(
            answer_to(&mut socket, &json!({"PerformSong": {"on": on}})).await,
            "Accepted"
        );
        common::advance(address, 100).await;
        assert_eq!(picture(&mut socket).await["record_live"]["on"], true);
        if !on {
            stores(&mut socket, "NoSong").await;
        }
    }
    assert_eq!(
        answer_to(&mut socket, &json!({"RecordLive": {"on": false}})).await,
        "Accepted"
    );
    // another show opens, then this one again, and now the file comes: its song gets its take
    wait_for_saves(&mut socket).await;
    let saved =
        || -> Value { serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap() };
    assert_eq!(saved()["late_takes"][0]["file"], json!(late));
    let next = other.path().join("Next.bossylights");
    for request in [
        json!({"NewShow": {"path": next}}),
        json!({"OpenShow": {"path": file}}),
        json!({"PerformSong": {"on": true}}),
    ] {
        assert_eq!(answer_to(&mut socket, &request).await, "Accepted");
    }
    let [pipe, comes] = ["pipe", "comes"].map(|name| other.path().join(name));
    std::fs::write(&comes, [&audio[..], &audio[..417 * 300]].concat()).unwrap();
    std::fs::hard_link(&late, &pipe).unwrap();
    std::fs::rename(&comes, &late).unwrap();
    std::fs::write(&pipe, std::fs::read(&late).unwrap()).unwrap();
    until(&mut socket, &|picture| {
        let songs = picture["song_cues"].as_array().unwrap();
        songs.iter().filter(|song| !song["take"].is_null()).count() == 4
    })
    .await;
    wait_for_saves(&mut socket).await;
    let saved = saved();
    assert!(saved["late_takes"].is_null());
    let said: Vec<Vec<(u64, String)>> = (saved["takes"].as_array().unwrap().iter())
        .map(|take| {
            (take["actions"].as_array().unwrap().iter())
                .map(|action| {
                    // to the nearest second, because each command runs a frame
                    let at = (action["at"].as_u64().unwrap() + 500) / 1_000;
                    (at, format!("{} {}", action["thing"], action["did"]))
                })
                .collect()
        })
        .collect();
    let at = |said: &[(u64, String)]| said.iter().map(|(at, _)| *at).collect::<Vec<_>>();
    assert_eq!(said.len(), 4, "{saved}");
    assert_eq!(
        at(&said[0]),
        [11, 12, 15],
        "the first song keeps its look, and what he stops while the people still hear it ends there"
    );
    assert_eq!(at(&said[1]), [1, 2, 5], "what he had on, and its Off");
    let offs = |take: usize, from: u64| {
        let said = said[take].iter().filter(|(at, _)| *at >= from);
        said.map(|(at, did)| (*at, did.contains("Off")))
            .collect::<Vec<_>>()
    };
    assert_eq!(
        offs(2, 0),
        [(8, false), (8, false), (10, true), (10, false), (13, true)],
        "each press, also while the people hear no deck"
    );
    assert_eq!(
        offs(3, 20),
        [(20, false), (20, false), (22, true)],
        "each press while the desk reads the file"
    );
    let recorded = |take: usize| saved["takes"][take]["recorded"].as_u64();
    assert!(recorded(0).is_some() && recorded(0) <= recorded(1) && recorded(1) <= recorded(2));

    // He records 2 more parts of the first song while its deck stands, has a hand on the jog wheel or plays
    // in reverse. No press is lost, and what he starts and stops at 1 place has no length in the song.
    command(&mut socket, json!("ReleaseAll")).await;
    let motion = |trigger: &str, is: &str, place: u64| {
        deck_report(1, trigger, json!(is)) + &deck_report(1, PLACE, json!(place))
    };
    // (what the deck says, the cue stack that he presses, the time after it in ms)
    let [wheel, reverse] = ["touchwheel_touch", "reverse"];
    let stands_first = vec![
        (deck_report(1, "play", json!("off")), 1, 1_000),
        (String::new(), 1, 0),
        (String::new(), 2, 1_000),
        (motion("play", "on", 2_000), 0, 1_000),
        (motion(wheel, "on", 3_000), 1, 1_000),
        (motion(wheel, "off", 3_000), 0, 1_000),
        (motion(reverse, "on", 4_000), 2, 500),
        (String::new(), 1, 500),
    ];
    let goes_back = vec![
        (String::new(), 1, 1_000),
        (motion(reverse, "on", 7_000), 1, 500),
        (String::new(), 2, 500),
        (motion(reverse, "off", 6_000), 0, 2_000),
        (String::new(), 2, 100),
    ];
    for (place, steps) in [(2_000, stands_first), (6_000, goes_back)] {
        let on_deck = motion(reverse, "off", 30_000) + &deck_says(1, &one, place, true);
        says(on_deck + &deck_report(2, "masterdeck", json!("off"))).await;
        stores(&mut socket, "Friday.mp3").await;
        let before = picture(&mut socket).await["song_cues"].clone();
        says(deck_report(1, PLACE, json!(place))).await;
        answer_to(&mut socket, &json!({"RecordLive": {"on": true}})).await;
        for (report, stack, after) in steps {
            if !report.is_empty() {
                says(report).await;
                // 1 frame with what the deck does now
                common::advance(address, 25).await;
            }
            if stack > 0 {
                tap(&mut socket, stack).await;
            }
            common::advance(address, after).await;
            stores(&mut socket, "Friday.mp3").await;
        }
        answer_to(&mut socket, &json!({"RecordLive": {"on": false}})).await;
        until(&mut socket, &|picture| picture["song_cues"] != before).await;
    }

    // Backspin says no reverse: the place goes back while the deck plays, the deck stops, and the song goes on at
    // another place. What he starts and stops before that is not in the take. A pad that he still holds has its
    // length from the place where the song goes on. A short hit keeps its length.
    command(&mut socket, json!("ReleaseAll")).await;
    command(
        &mut socket,
        json!({"SetButtonPress": {"stack": 1, "press": "Flash"}}),
    )
    .await;
    // (the start in the song, whether the deck spins back, the time after which he releases the pad once the
    // song goes on, the entries of the take: place, and length of a hit, in tenths of a second)
    for (start, spins, held, entries) in [
        (40_000_u64, true, None, vec![]),
        (60_000, true, Some(2_000), vec![(680, None), (700, None)]),
        (80_000, false, Some(100), vec![(800, Some(1))]),
    ] {
        says(deck_says(1, &one, start, true)).await;
        stores(&mut socket, "Friday.mp3").await;
        let before = takes_of(&mut socket, &file).await;
        answer_to(&mut socket, &json!({"RecordLive": {"on": true}})).await;
        common::advance(address, 25).await;
        if spins {
            for back in 1..=40 {
                says(deck_report(1, PLACE, json!(start - back * 80))).await;
                common::advance(address, 20).await;
                if back == 3 {
                    command(&mut socket, json!({"PressButton": {"stack": 1}})).await;
                }
            }
            says(deck_report(1, "play", json!("off"))).await;
            common::advance(address, 1_500).await;
            if held.is_none() {
                command(&mut socket, json!({"ReleaseButton": {"stack": 1}})).await;
            }
            says(
                deck_report(1, "play", json!("on")) + &deck_report(1, PLACE, json!(start + 8_000)),
            )
            .await;
            common::advance(address, 25).await;
        } else {
            command(&mut socket, json!({"PressButton": {"stack": 1}})).await;
        }
        if let Some(after) = held {
            common::advance(address, after).await;
            command(&mut socket, json!({"ReleaseButton": {"stack": 1}})).await;
        }
        common::advance(address, 1_000).await;
        answer_to(&mut socket, &json!({"RecordLive": {"on": false}})).await;
        common::advance(address, 1_000).await;
        let takes = takes_of(&mut socket, &file).await;
        let new: Vec<(u64, Option<u64>)> = (takes.iter())
            .filter(|action| !before.contains(action))
            .map(|action| {
                let at = action["at"].as_u64().unwrap();
                let length = action["did"]["Held"]["length"].as_u64();
                ((at + 50) / 100, length.map(|length| (length + 50) / 100))
            })
            .collect();
        assert_eq!(new, entries, "from {start}: {takes:?}");
    }

    // He mixes from song A to song B and then stops a cue stack, lets a value go and puts the master back.
    // While the people still hear A, the recording of A ends there too. Else A keeps its look.
    command(
        &mut socket,
        json!({"SetButtonPress": {"stack": 1, "press": "Toggle"}}),
    )
    .await;
    // (the start of A, what the DJ does with A after the mix, the seconds from there at which the takes let
    // things go: A at 7, B at 12, the third song at 22)
    let lets_go = [
        json!("Release"),
        json!({"Line": [[0, 255]]}),
        json!({"Off": {}}),
    ];
    // the later places come first, because a kept look plays on to the end of its song
    for (start, then, ends) in [
        (
            260_000_u64,
            deck_says(1, &three, 280_000, false),
            vec![12, 22],
        ),
        (240_000, deck_report(1, "play", json!("off")), vec![12]),
        (220_000, deck_report(1, "volume", json!(0)), vec![12]),
        (200_000, String::new(), vec![7, 12]),
    ] {
        command(&mut socket, json!("ReleaseAll")).await;
        let decks = deck_says(1, &one, start, true) + &deck_says(2, &two, start + 5_000, false);
        says(deck_report(1, "volume", json!(1)) + &decks).await;
        stores(&mut socket, "Friday.mp3").await;
        let before = takes_of(&mut socket, &file).await;
        answer_to(&mut socket, &json!({"RecordLive": {"on": true}})).await;
        common::advance(address, 1_000).await;
        let target = json!({"Fixture": {"fixture": 2}});
        for change in [
            json!({"PressButton": {"stack": 1}}),
            json!({"ReleaseButton": {"stack": 1}}),
            json!({"SetIntensity": {"target": target, "intensity": 30_000}}),
            json!({"SetMaster": {"level": 200}}),
        ] {
            command(&mut socket, change).await;
        }
        common::advance(address, 1_000).await;
        says(master_deck(2)).await;
        // 1 frame with what the deck does now
        common::advance(address, 25).await;
        // with no press, a song is stored from 4 beats on
        common::advance(address, 3_000).await;
        let third = then.contains("Sunday.mp3");
        if !then.is_empty() {
            says(then).await;
        }
        common::advance(address, 1_000).await;
        if third {
            says(master_deck(1)).await;
            common::advance(address, 25).await;
        }
        common::advance(address, 1_000).await;
        for change in [
            json!({"PressButton": {"stack": 1}}),
            json!({"ReleaseButton": {"stack": 1}}),
            json!({"Release": {"target": null, "fade": 0}}),
            json!({"SetMaster": {"level": 255}}),
        ] {
            command(&mut socket, change).await;
        }
        common::advance(address, 1_000).await;
        answer_to(&mut socket, &json!({"RecordLive": {"on": false}})).await;
        common::advance(address, 1_000).await;
        let takes = takes_of(&mut socket, &file).await;
        let mut new: Vec<(u64, String)> = (takes.iter())
            .filter(|action| !before.contains(action) && lets_go.contains(&action["did"]))
            .map(|action| {
                let at = action["at"].as_u64().unwrap();
                ((at - start) / 1_000, action["did"].to_string())
            })
            // the level that a master had at the start of a pass lets nothing go
            .filter(|&(at, _)| at > 0)
            .collect();
        new.sort();
        let wanted: Vec<(u64, String)> = (ends.iter())
            .flat_map(|&at| lets_go.iter().map(move |did| (at, did.to_string())))
            .collect();
        assert_eq!(new, wanted, "from {start}: {takes:?}");
    }

    // The next set, in the other order: only the recording gives light.
    command(&mut socket, json!("ReleaseAll")).await;
    says(deck_report(1, reverse, json!("off"))).await;
    for (deck, place, light) in [
        (2, 500, [false, false]),
        (2, 3_000, [true, true]),
        (2, 6_500, [false, true]),
        (1, 2_300, [false, true]),
        (1, 3_300, [true, true]),
        (1, 4_300, [false, false]),
        (1, 6_300, [false, true]),
        (1, 7_300, [false, true]),
        (1, 8_300, [false, false]),
        (1, 10_500, [false, false]),
        (1, 11_500, [true, false]),
        (1, 12_800, [true, true]),
    ] {
        // a place before the last report is a jump, and one after it can be a late report
        says(deck_report(deck, PLACE, json!(30_000))).await;
        let file = [&one, &two][usize::from(deck) - 1];
        says(master_deck(deck) + &deck_says(deck, file, place, true)).await;
        common::advance(address, 200).await;
        assert_eq!(lit(&mut socket).await, light, "deck {deck} at {place} ms");
        // his recording is the only light, so each cue stack that is on is in the line of the song
        let now = picture(&mut socket).await;
        let running = &now["playing_songs"];
        assert_eq!(now["song_that_plays"]["deck"], deck);
        assert_eq!(now["song_that_plays"]["song"], running[0]["song"]);
        let of_deck = &now["virtualdj"]["mixer"]["decks"][usize::from(deck) - 1];
        assert_eq!(of_deck["no_cues"], false, "{of_deck}");
        assert_eq!(running.as_array().unwrap().len(), 1, "{running}");
        assert_eq!(running[0]["deck"], deck);
        for (stack, is) in (1..).zip(light) {
            let on = running[0]["stacks"].as_array().unwrap();
            assert_eq!(
                on.contains(&json!(stack)),
                is,
                "cue stack {stack}: {running}"
            );
        }
    }
    // The decks stand, and the light stays on: each place says the same about the song, also with PERFORM off
    // and another song open.
    says(
        [1, 2]
            .map(|deck| deck_report(deck, "play", json!("off")))
            .concat(),
    )
    .await;
    let uses_virtualdj = async |socket: &mut Socket| {
        let engine = answer_to(socket, &json!({"Engine": {"text": false}})).await;
        let needs = engine["Engine"]["needs"].as_array().unwrap();
        (needs.iter()).any(|need| need["part"]["kind"] == "virtualdj")
    };
    assert!(uses_virtualdj(&mut socket).await);
    let open = |song: u8| json!({"OpenSong": {"song": song}});
    let off = json!({"PerformSong": {"on": false}});
    for requests in [vec![open(0), off], vec![open(1)]] {
        for request in &requests {
            assert_eq!(answer_to(&mut socket, request).await, "Accepted");
        }
        common::advance(address, 300).await;
        assert!(!uses_virtualdj(&mut socket).await, "{requests:?}");
        let now = picture(&mut socket).await;
        let says = ["song_that_plays", "playing_songs"].map(|part| {
            let of = if now[part].is_array() {
                &now[part][0]
            } else {
                &now[part]
            };
            (of["song"].clone(), of["runs"].clone())
        });
        let stands = (json!(0), json!(false));
        assert_eq!(says, [stands.clone(), stands], "{requests:?}");
    }
    stop(&mut socket, &mut running).await;
}

#[tokio::test]
async fn a_save_that_cannot_be_written_leaves_the_file_as_it_was_until_the_next_save() {
    let file = show_file("not_saved");
    let (mut running, listen) = engine(&file, false);
    let mut socket = connect(&listen).await;
    assert_show(&mut socket, &json!("Kept")).await;
    assert_eq!(
        command(&mut socket, strip("A", 1)).await,
        json!({"Patched": {"fixture": 1}})
    );
    assert_save_status(&mut socket, &json!("Kept")).await;
    let saved = saved_text(&file, "\"A\"");

    // The containing folder is writable; replacing a read-only show still must fail.
    let permissions = std::fs::metadata(&file).unwrap().permissions();
    let mut readonly = permissions.clone();
    readonly.set_readonly(true);
    std::fs::set_permissions(&file, readonly).unwrap();
    assert_eq!(
        command(&mut socket, strip("B", 20)).await,
        json!({"Patched": {"fixture": 2}})
    );
    assert_save_status(&mut socket, &json!("NotSaved")).await;
    assert_eq!(std::fs::read_to_string(&file).unwrap(), saved);

    std::fs::set_permissions(&file, permissions).unwrap();
    assert_eq!(
        command(&mut socket, strip("C", 40)).await,
        json!({"Patched": {"fixture": 3}})
    );
    assert_save_status(&mut socket, &json!("Kept")).await;
    stop(&mut socket, &mut running).await;
    let text = std::fs::read_to_string(&file).unwrap();
    for name in ["\"A\"", "\"B\"", "\"C\""] {
        assert!(text.contains(name), "{name}: {text}");
    }
    let _ = std::fs::remove_file(&file);
}

/// A show of version 1 with the line `version`, in bytes that no writer makes.
fn old_show(version: &str) -> String {
    format!(
        r#"{{ {version} "patch": [],  "groups": [], "looks": [],
"rules": {{"other_end": "Stay"}}, "modes": {{}}, "outputs": [] }}"#
    )
}

/// The app of last year cannot open the new file, so the first save of an old show copies the old file:
/// 1 time, with each byte, also when it has no version. The copy never takes the place of another file. Save
/// as leaves the old file as it is, so it needs no copy, and a file of version 2 needs none. `old_file` of
/// the picture is the name of the copy, from this save until another show opens.
#[tokio::test]
async fn the_first_save_of_an_old_show_keeps_the_old_file_beside_the_new_one() {
    let folder = common::new_folder("old-format");
    let file = |name: &str| folder.join(format!("{name}.bossylights"));
    let copy = |name: &str| file(&format!("{name} (old format)"));
    let old = [
        ("Club", old_show(r#""version": 1,"#)),
        ("Bar", old_show("")),
        ("Hall", old_show(r#""version": 1,"#)),
    ];
    for (name, text) in &old {
        std::fs::write(file(name), text).unwrap();
    }
    std::fs::write(copy("Bar"), "another file").unwrap();
    let mut files = names_in(&folder);
    let (mut running, listen) = engine(&file("Club"), false);
    let mut socket = connect(&listen).await;
    assert_show(&mut socket, &json!("Kept")).await;
    let mut watching = connect(&listen).await;
    assert!(answer_to(&mut watching, &json!("Subscribe")).await["Picture"].is_object());
    let mut address = 0;
    let open = |name: &str| json!({"OpenShow": {"path": file(name)}});
    let save_as = |name: &str| json!({"SaveShowAs": {"path": file(name)}});
    let new = |name: &str| json!({"NewShow": {"path": file(name)}});
    // (the requests, the show that the operator edits after them, the copy of its old file)
    for (requests, name, kept) in [
        (vec![], "Club", Some("Club (old format).bossylights")),
        (
            vec![open("Bar")],
            "Bar",
            Some("Bar (old format 2).bossylights"),
        ),
        (vec![open("Club")], "Club", None),
        (vec![open("Hall"), save_as("New")], "New", None),
        // New replaces a file that is there, also the file of the show.
        (vec![new("New")], "New", None),
    ] {
        for request in requests {
            let reply = answer_to(&mut socket, &request).await;
            assert_eq!(reply, json!("Accepted"), "{request}");
        }
        if name == "New" && !files.iter().any(|file| file == "New.bossylights") {
            files.push("New.bossylights".into());
            files.sort();
        }
        assert_eq!(names_in(&folder), files, "{name} before an edit");
        let opened = assert_show(&mut socket, &json!("Kept")).await;
        assert_eq!(
            opened.get("old_file"),
            Some(&Value::Null),
            "{name} before an edit"
        );
        if let Some(kept) = kept {
            files.push(kept.into());
            files.sort();
        }
        for edit in ["A", "B", "C"] {
            address += 10;
            let patched = command(&mut socket, strip(edit, address)).await;
            assert!(patched["Patched"].is_object(), "{name}, {edit}: {patched}");
            wait_for_saves(&mut socket).await;
            let picture = assert_show(&mut socket, &json!("Kept")).await;
            assert_eq!(
                picture.get("old_file"),
                Some(&json!(kept)),
                "{name}, {edit}"
            );
            let saved: Value =
                serde_json::from_str(&saved_text(&file(name), &format!("\"{edit}\""))).unwrap();
            assert_eq!(saved["version"], 2, "{name}, {edit}");
            assert_eq!(names_in(&folder), files, "{name}, {edit}");
        }
        // A client that only listens gets the name too.
        if let Some(kept) = kept {
            until_changed(&mut watching, "/old_file", &json!(kept)).await;
        }
    }
    stop(&mut socket, &mut running).await;
    let bar = file("Bar (old format 2)");
    for ((_, text), kept) in old.iter().zip([copy("Club"), bar, file("Hall")]) {
        assert_eq!(
            std::fs::read_to_string(&kept).unwrap(),
            *text,
            "{}",
            kept.display()
        );
    }
    assert_eq!(
        std::fs::read_to_string(copy("Bar")).unwrap(),
        "another file"
    );
    std::fs::remove_dir_all(&folder).unwrap();
}

/// An old show is not saved while its copy or its new file cannot be written: the old file stays, and the
/// picture says it. The next save after that is as the first one.
#[tokio::test]
async fn an_old_show_that_cannot_be_kept_is_not_saved_until_the_next_save() {
    for case in ["the folder is read only", "the show is read only"] {
        let folder = common::new_folder("not-kept");
        let file = folder.join("Club.bossylights");
        let copy = folder.join("Club (old format).bossylights");
        let old = old_show(r#""version": 1,"#);
        std::fs::write(&file, &old).unwrap();
        let closed = if case == "the folder is read only" {
            &folder
        } else {
            &file
        };
        let permissions = std::fs::metadata(closed).unwrap().permissions();
        let mut readonly = permissions.clone();
        readonly.set_readonly(true);
        std::fs::set_permissions(closed, readonly).unwrap();
        let (mut running, listen) = engine(&file, false);
        let mut socket = connect(&listen).await;
        assert_show(&mut socket, &json!("Kept")).await;
        assert_eq!(
            command(&mut socket, strip("A", 1)).await,
            json!({"Patched": {"fixture": 1}})
        );
        wait_for_saves(&mut socket).await;
        assert_eq!(std::fs::read_to_string(&file).unwrap(), old, "{case}");
        let picture = assert_show(&mut socket, &json!("NotSaved")).await;
        assert_eq!(picture.get("old_file"), Some(&Value::Null), "{case}");
        assert_eq!(
            answer_to(&mut socket, &json!("RetrySave")).await,
            json!({"SaveFailed": {"why": "CannotWrite"}}),
            "{case}"
        );
        assert_eq!(std::fs::read_to_string(&file).unwrap(), old, "{case}");

        std::fs::set_permissions(closed, permissions).unwrap();
        assert_eq!(
            command(&mut socket, strip("B", 20)).await,
            json!({"Patched": {"fixture": 2}})
        );
        wait_for_saves(&mut socket).await;
        let picture = assert_show(&mut socket, &json!("Kept")).await;
        assert_eq!(
            picture["old_file"], "Club (old format).bossylights",
            "{case}"
        );
        saved_text(&file, "\"B\"");
        assert_eq!(std::fs::read_to_string(&copy).unwrap(), old, "{case}");
        stop(&mut socket, &mut running).await;
        std::fs::remove_dir_all(&folder).unwrap();
    }
}

/// Hand-worked recovery rows from docs/history/process/plans/399.md. A failed Save As leaves the old
/// destination alone; a successful one flushes this snapshot and moves future saves.
#[tokio::test]
async fn save_recovery_keeps_the_original_and_flushes_the_selected_copy() {
    let original = show_file("recovery").with_extension("bossylights");
    let copy = show_file("recovered").with_extension("bossylights");
    let untouched = b"unreadable show";
    std::fs::write(&original, untouched).unwrap();
    let (mut running, listen) = engine(&original, true);
    let mut socket = connect(&listen).await;
    let save_as = |file: &Path| json!({"SaveShowAs": {"path": file}});
    let failed = |why: &str| json!({"SaveFailed": {"why": why}});
    let initial = answer_to(&mut socket, &json!("Query")).await["Picture"]["show"].clone();
    assert!(initial.get("LeftAlone").is_some());
    assert_eq!(
        patch_once_read(&mut socket, par("first", 1)).await,
        json!({"Patched": {"fixture": 1}})
    );
    // The longest path passes the check, and no file system takes it.
    let prefix = std::env::temp_dir()
        .join("a")
        .to_string_lossy()
        .into_owned();
    let longest = format!(
        "{prefix}{}.bossylights",
        "a".repeat(MOST_PATH - prefix.len() - ".bossylights".len())
    );
    let mut over = longest.clone();
    over.insert(prefix.len(), 'a');
    for (request, reason) in [
        (json!("RetrySave"), "ChooseFile"),
        (save_as(Path::new("relative.bossylights")), "InvalidPath"),
        (save_as(&copy.with_extension("txt")), "InvalidPath"),
        (
            save_as(&copy.with_file_name("\0.bossylights")),
            "InvalidPath",
        ),
        (save_as(Path::new(&longest)), "CannotWrite"),
        (save_as(Path::new(&over)), "InvalidPath"),
    ] {
        assert_eq!(
            answer_to(&mut socket, &request).await,
            failed(reason),
            "{request}"
        );
        assert_eq!(
            answer_to(&mut socket, &json!("Query")).await["Picture"]["show"],
            initial
        );
    }
    // Save as replaces a file that is there, and it saves the file of the show.
    std::fs::write(&copy, "another file").unwrap();
    for _ in ["a file that is there", "the file of the show"] {
        assert_eq!(
            answer_to(&mut socket, &save_as(&copy)).await,
            json!("Accepted")
        );
        assert_show(&mut socket, &json!("Kept")).await;
        assert!(
            std::fs::read_to_string(&copy)
                .unwrap()
                .contains("\"first\"")
        );
    }
    std::fs::create_dir(saving(&copy)).unwrap();
    assert_eq!(
        command(&mut socket, par("second", 10)).await,
        json!({"Patched": {"fixture": 2}})
    );
    assert_save_status(&mut socket, &json!("NotSaved")).await;
    assert_eq!(
        answer_to(&mut socket, &json!("RetrySave")).await,
        failed("CannotWrite")
    );
    std::fs::remove_dir(saving(&copy)).unwrap();
    let staging = saving(&copy);
    let staging_bytes = b"interrupted write";
    std::fs::write(&staging, staging_bytes).unwrap();
    assert_eq!(
        answer_to(&mut socket, &json!("RetrySave")).await,
        json!("Accepted")
    );
    assert!(
        std::fs::read_to_string(&copy)
            .unwrap()
            .contains("\"second\"")
    );
    assert_show(&mut socket, &json!("Kept")).await;
    assert_eq!(
        command(&mut socket, par("third", 20)).await,
        json!({"Patched": {"fixture": 3}})
    );
    stop(&mut socket, &mut running).await;
    assert!(
        std::fs::read_to_string(&copy)
            .unwrap()
            .contains("\"third\"")
    );
    assert_eq!(std::fs::read(&original).unwrap(), untouched);
    assert_eq!(std::fs::read(&staging).unwrap(), staging_bytes);
    std::fs::remove_file(staging).unwrap();
    std::fs::remove_file(copy).unwrap();
    std::fs::remove_file(original).unwrap();
}

/// A failed Save As keeps both the reported state and the current autosave destination.
/// Make the rejected location writable afterwards: a later edit must never land there.
#[tokio::test]
async fn a_failed_save_as_preserves_each_state_and_the_next_edits_destination() {
    // `show` is missing when the reader meets `}`, at column 2.
    let unopened = "{}";
    let left = json!({"LeftAlone": {"why": {"Broken": {"line": 1, "column": 2}}}});
    for expected in [
        json!("Kept"),
        json!("NotSaved"),
        json!("None"),
        left.clone(),
    ] {
        let folder = tempfile::tempdir().unwrap();
        let original = folder.path().join("original.bossylights");
        let missing = folder.path().join("missing");
        let rejected = missing.join("rejected.bossylights");
        if expected == left {
            std::fs::write(&original, unopened).unwrap();
        }
        let start = (expected != "None").then_some(original.as_path());
        let (mut running, listen) = engine_with_show(start, false);
        let mut socket = connect(&listen).await;
        let failed = json!({"SaveFailed": {"why": "CannotWrite"}});
        if expected == "NotSaved" {
            std::fs::create_dir(saving(&original)).unwrap();
            assert_eq!(answer_to(&mut socket, &json!("RetrySave")).await, failed);
        }
        assert_eq!(
            answer_to(&mut socket, &json!("Query")).await["Picture"]["show"],
            expected
        );
        let save_as = json!({"SaveShowAs": {"path": rejected}});
        assert_eq!(answer_to(&mut socket, &save_as).await, failed, "{expected}");
        assert_eq!(
            answer_to(&mut socket, &json!("Query")).await["Picture"]["show"],
            expected,
            "{expected}: failed Save As changed the status"
        );

        std::fs::create_dir(missing).unwrap();
        if expected == "NotSaved" {
            std::fs::remove_dir(saving(&original)).unwrap();
        }
        assert_eq!(
            command(&mut socket, strip("Next edit", 1)).await,
            json!({"Patched":{"fixture":1}})
        );
        if expected == left || expected == "None" {
            assert_eq!(
                answer_to(&mut socket, &json!("RetrySave")).await,
                json!({"SaveFailed": {"why": "ChooseFile"}})
            );
        } else {
            wait_for_saves(&mut socket).await;
            saved_text(&original, "\"Next edit\"");
        }
        stop(&mut socket, &mut running).await;
        assert!(
            !rejected.exists(),
            "{expected}: the rejected file became the destination"
        );
        if expected == left {
            assert_eq!(std::fs::read_to_string(&original).unwrap(), unopened);
        } else if expected == "None" {
            assert!(!original.exists());
        } else {
            let saved: Value = serde_json::from_slice(&std::fs::read(&original).unwrap()).unwrap();
            assert_eq!(saved["patch"][0]["name"], "Next edit", "{expected}");
        }
    }
}

/// A folder this test run can write to and empty, not there yet.
#[cfg(unix)]
fn show_folder(name: &str) -> PathBuf {
    let folder =
        std::env::temp_dir().join(format!("bossylights-show-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir(&folder).unwrap();
    folder
}

#[cfg(unix)]
#[tokio::test]
async fn a_save_whose_folder_cannot_be_synced_is_not_saved_until_the_next_save() {
    use std::os::unix::fs::PermissionsExt;
    let mode = |bits| std::fs::Permissions::from_mode(bits);
    let folder = show_folder("unsynced");
    let file = folder.join("show.json");
    let (mut running, listen) = engine(&file, false);
    let mut socket = connect(&listen).await;
    assert_show(&mut socket, &json!("Kept")).await;
    assert_eq!(
        command(&mut socket, strip("A", 1)).await,
        json!({"Patched": {"fixture": 1}})
    );
    wait_for_saves(&mut socket).await;
    saved_text(&file, "\"A\"");

    // files can be made and renamed in the folder, the folder cannot be opened to sync it
    std::fs::set_permissions(&folder, mode(0o300)).unwrap();
    assert_eq!(
        command(&mut socket, strip("B", 20)).await,
        json!({"Patched": {"fixture": 2}})
    );
    assert_save_status(&mut socket, &json!("NotSaved")).await;
    std::fs::set_permissions(&folder, mode(0o700)).unwrap();
    // renamed, but not safe from a power cut
    saved_text(&file, "\"B\"");

    assert_eq!(
        command(&mut socket, strip("C", 40)).await,
        json!({"Patched": {"fixture": 3}})
    );
    assert_save_status(&mut socket, &json!("Kept")).await;
    stop(&mut socket, &mut running).await;
    assert!(std::fs::read_to_string(&file).unwrap().contains("\"C\""));
    let _ = std::fs::remove_dir_all(&folder);
}

#[cfg(unix)]
#[tokio::test]
async fn a_file_of_a_terabyte_is_not_read_whole_and_left_alone() {
    let folder = show_folder("terabyte");
    let file = folder.join("show.json");
    // sparse: no room on the disk, but read whole it would not end in the 10 s below
    let terabyte = 1 << 40;
    std::fs::File::create(&file)
        .unwrap()
        .set_len(terabyte)
        .unwrap();
    let (mut running, listen) = engine(&file, false);
    let mut socket = connect(&listen).await;
    let why = json!({"Broken": {"line": 1, "column": 1}});
    assert_show(&mut socket, &json!({"LeftAlone": {"why": why}})).await;
    stop(&mut socket, &mut running).await;
    assert_eq!(std::fs::metadata(&file).unwrap().len(), terabyte);
    let _ = std::fs::remove_dir_all(&folder);
}

/// OLD-PATCH, at the start of the engine: the motor of a saved fixture rests at 10, and a library
/// has it at another value. Of 2 files with the same maker and model the first by name counts,
/// as on the shelf. A cue holds the iris open, and the range of the iris
/// is of the same data (ALL-FADERS).
#[tokio::test]
async fn a_show_opens_with_the_first_definition_by_name() {
    const SAID: &str = "the show does not open with the fixture data of the library of today";
    let open = |motor: u8| motor.max(100);
    let definition = |file: &Path, model: &str, motor: u8| {
        let (open, pulse) = (open(motor), open(motor) + 1);
        let text = format!(
            "<FixtureDefinition><Manufacturer>Example</Manufacturer><Model>{model}</Model><Type>Effect</Type>
             <Channel Name=\"Motor\" Default=\"{motor}\"><Group Byte=\"0\">Effect</Group></Channel>
             <Channel Name=\"Iris\"><Group Byte=\"0\">Beam</Group>
             <Capability Min=\"0\" Max=\"{open}\">Iris closed to open</Capability>
             <Capability Min=\"{pulse}\" Max=\"255\">Iris pulse</Capability></Channel>
             <Mode Name=\"2ch\"><Channel Number=\"0\">Motor</Channel><Channel Number=\"1\">Iris</Channel></Mode></FixtureDefinition>"
        );
        std::fs::write(file, text).unwrap();
    };
    let folder = tempfile::tempdir().unwrap();
    let show = folder.path().join("show.json");
    let library = folder.path().join("saved");
    std::fs::create_dir(&library).unwrap();
    definition(&library.join("a.qxf"), "Small", 10);
    definition(&library.join("z.qxf"), "Large", 0);
    let (mut first, listen) = engine_with_fixtures(Some(("--show", &show)), Some(&library));
    let mut socket = connect(&listen).await;
    for (n, model) in [(1, "Small"), (2, "Large")] {
        let patch = json!({"Patch": {
            "name": model, "maker": "Example", "model": model, "mode": "2ch",
            "at": {"universe": 1, "address": 35 + 2 * n},
        }});
        assert_eq!(
            patch_once_read(&mut socket, patch).await,
            json!({"Patched": {"fixture": n}})
        );
    }
    for edit in [place_x(&[1], 1500), json!({"EditRoom": {"Haze": 60}})] {
        assert_eq!(command(&mut socket, edit).await, json!("Accepted"));
    }
    let kept_room = picture(&mut socket).await["room"].clone();
    let open_iris = json!({"SetProperty": {
        "target": {"Fixture": {"fixture": 1}},
        "value": {"Control": {"control": 20, "setting": {"Amount": 65535}}},
    }});
    for press in [open_iris, json!("Record"), json!("ReleaseAll")] {
        let reply = command(&mut socket, press).await;
        assert_eq!(reply.get("Refused"), None);
    }
    let old = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let to = old.local_addr().unwrap().to_string();
    let set = json!({"SetOutput": {
        "output": 1, "kind": {"Ddp": {"address": to, "color": "Rgb"}},
        "universes": [1], "rate": null,
    }});
    assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    stop(&mut socket, &mut first).await;
    let saved = std::fs::read_to_string(&show).unwrap();

    // (case, the motor in each file of today, the motor at the output)
    type Case = (&'static str, &'static [(&'static str, u8)], u8);
    let cases: [Case; 2] = [
        ("one file", &[("a.qxf", 200)], 200),
        (
            "2 files with the same maker and model",
            &[("b.qxf", 90), ("a.qxf", 200)],
            200,
        ),
    ];
    for (n, (case, files, motor)) in cases.into_iter().enumerate() {
        let library = folder.path().join(n.to_string());
        std::fs::create_dir(&library).unwrap();
        for &(name, motor) in files {
            definition(&library.join(name), "Small", motor);
        }
        let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let text = saved.replace(&to, &udp.local_addr().unwrap().to_string());
        std::fs::write(&show, text).unwrap();

        let (mut second, listen) = engine_with_fixtures(Some(("--show", &show)), Some(&library));
        let mut socket = connect(&listen).await;
        assert_show(&mut socket, &json!("Kept")).await;
        let mut packet = vec![0; 1500];
        udp.recv(&mut packet).await.unwrap();
        assert_eq!(packet[10 + 36], motor, "{case}: the output");
        assert_ne!(packet[10 + 37], open(motor), "{case}: before the cue");
        let press = json!({"PressButton": {"stack": 1}});
        let started = command(&mut socket, press).await;
        assert_eq!(started.get("Refused"), None, "{case}: the cue");
        until_ddp(&udp, &[motor, open(motor)]).await;
        assert_eq!(
            picture(&mut socket).await["room"],
            kept_room,
            "{case}: the room and the place of each fixture"
        );
        stop(&mut socket, &mut second).await;
        let said = stderr_of(&mut second);
        assert!(!said.contains(SAID), "{case}: the engine says: {said}");
    }
}

/// Fixture 1 in red, in the programmer.
fn red_colour() -> Value {
    json!({"SetColour": {"target": {"Fixture": {"fixture": 1}},
        "red": 65535, "green": 0, "blue": 0}})
}

#[tokio::test]
async fn a_refused_edit_after_a_save_that_failed_leaves_the_file_as_it_was() {
    let file = show_file("refused");
    let (mut running, listen) = engine(&file, true);
    let mut socket = connect(&listen).await;
    assert_show(&mut socket, &json!("Kept")).await;
    assert_eq!(
        patch_once_read(&mut socket, par("PAR 1", 37)).await,
        json!({"Patched": {"fixture": 1}})
    );
    // cue stack 1 plays
    let recorded = common::record(&mut socket, &[red_colour()]).await;
    assert!(recorded.get("Started").is_some(), "{recorded}");
    wait_for_saves(&mut socket).await;
    let saved = saved_text(&file, "\"Cue stack 1\"");

    // the new file cannot be made: a folder has its name
    std::fs::create_dir(saving(&file)).unwrap();
    // cue stack 2, its play released
    let recorded = common::record(&mut socket, &[red_colour()]).await;
    let release = json!({"ReleaseHold": {"play": recorded["Started"]["play"]}});
    assert_eq!(command(&mut socket, release).await, json!("Accepted"));
    assert_save_status(&mut socket, &json!("NotSaved")).await;
    std::fs::remove_dir(saving(&file)).unwrap();
    let before = answer_to(&mut socket, &json!("Query")).await["Picture"].clone();
    // refused edits and a press: none of them saves cue stack 2
    let refused = [
        (
            json!({"Unpatch": {"fixtures": [2]}}),
            json!({"Refused": {"reason": "NotPatched"}}),
        ),
        (
            json!({"SetChannel": {"channel": {"universe": 1, "address": 1}, "value": 91}}),
            json!("Accepted"),
        ),
    ];
    for (edit, reply) in refused {
        assert_eq!(command(&mut socket, edit.clone()).await, reply, "{edit}");
    }
    // the picture after the replies: what the file keeps did not change, so the keeper has
    // no change to save, and the file and the picture say so
    let after = answer_to(&mut socket, &json!("Query")).await["Picture"].clone();
    assert_eq!(
        kept(&after),
        kept(&before),
        "a refusal or a press changed what the file keeps"
    );
    assert!(
        std::fs::read_to_string(&file).unwrap() == saved,
        "saved by a refusal or a press"
    );
    assert_eq!(after["show"], json!("NotSaved"));

    // the next accepted edit saves both
    let recorded = common::record(&mut socket, &[red_colour()]).await;
    assert!(recorded.get("Started").is_some(), "{recorded}");
    assert_save_status(&mut socket, &json!("Kept")).await;
    stop(&mut socket, &mut running).await;
    let text = std::fs::read_to_string(&file).unwrap();
    for name in ["\"Cue stack 1\"", "\"Cue stack 2\"", "\"Cue stack 3\""] {
        assert!(text.contains(name), "{name}: {text}");
    }
    let _ = std::fs::remove_file(&file);
}

/// The test definition of a Generic RGB, read when the test is built.
const GENERIC_RGB: &[u8] =
    include_bytes!("../../fixture-library/tests/definitions/Generic-Generic-RGB.qxf");

#[tokio::test]
async fn an_edit_admitted_before_the_keeper_first_looks_is_saved_on_stop() {
    use engine_server::show::{Kept, keep};
    let file = show_file("first-edit");
    let library = [fixture_library::parse("Generic-Generic-RGB.qxf", GENERIC_RGB).unwrap()];
    let (_engine, mut sender, wakes) = engine::Engine::start_stepped(
        engine_core::Universes::new(1).unwrap(),
        Box::new(outputs::open),
    )
    .unwrap();
    wakes.hold().unwrap();
    // as `serve` starts: the file opened, the keeper made
    let opened = Kept::of(&sender);
    let (patches, _) = tokio::sync::watch::channel(opened.clone());
    let (state, _) = tokio::sync::watch::channel(engine_core::ShowFile::Kept);
    let (stop, _) = tokio::sync::watch::channel(false);
    let (_saves, keeper) = keep(
        Some(file.clone()),
        opened,
        patches.subscribe(),
        state,
        stop.subscribe(),
    );
    // a PAR patched before the keeper first runs, then Stop
    let par = serde_json::from_value(par("PAR", 1)).unwrap();
    sender.begin(par, &library).unwrap();
    patches.send_if_modified(|kept| kept.follow(&sender));
    stop.send_replace(true);
    keeper.await;
    let saved = std::fs::read_to_string(&file).unwrap_or_default();
    assert!(
        saved.contains("\"PAR\""),
        "the first edit is saved: {saved:?}"
    );
    let _ = std::fs::remove_file(&file);
}

#[test]
fn a_show_open_is_atomic_if_admission_runs_out_of_room() {
    use cue_stacks::Show;
    use engine::{Engine, QUEUE};
    use engine_core::{
        ChannelNumbers, Color, Command, PatchCommand, Pixels, ShowFile, Text, Unopened,
    };
    use engine_core::{Refusal, Universes};

    // The open on a desk whose queue has `free` places left: the answer and the fixtures after it.
    let open = |free: usize| {
        let (_engine, mut sender, wakes) = Engine::start_stepped(
            Universes::new(1).unwrap(),
            Box::new(|_| unreachable!("a one-universe patch needs no output")),
        )
        .unwrap();
        wakes.hold().unwrap();
        let at = ChannelNumbers {
            universe: 1,
            address: 1,
        };
        let patch = sender
            .patch()
            .update(
                PatchCommand::PatchStrip {
                    name: Text::new("Strip").unwrap(),
                    pixels: Pixels::try_from(1).unwrap(),
                    color: Color::Rgb,
                    at,
                },
                &[],
            )
            .unwrap()
            .0
            .unwrap();
        let path = show_file("review-atomic");
        std::fs::write(&path, show_file::write(&patch, &Show::new()).unwrap()).unwrap();
        for _ in 0..QUEUE - free {
            sender
                .send(Command::SetChannel {
                    channel: at,
                    value: 7,
                })
                .unwrap();
        }
        let result = engine_server::show::open(&path, &mut sender).unwrap();
        std::fs::remove_file(&path).unwrap();
        (result, sender.patch().fixtures().len())
    };
    // A full queue refuses the open. The open needs the least count of free places that keeps it.
    let needed = (0..=QUEUE)
        .find(|&free| open(free).0 == ShowFile::Kept)
        .unwrap();
    let short = needed - 1;
    assert_eq!(
        [open(needed), open(short)],
        [
            (ShowFile::Kept, 1),
            (
                ShowFile::LeftAlone {
                    why: Unopened::Refused {
                        reason: Refusal::QueueFull
                    },
                },
                0,
            ),
        ]
    );
}

/// What a show file holds, for the rows of the open.
#[derive(Clone, Copy)]
enum Holds {
    NotThere,
    AFolder,
    NotJson,
    /// A strip from 1:510 into universe 2: no output streams them at start.
    AcrossTwoUniverses,
    /// A dimmer, cue stack 1 on it, and Mixer settings other than the defaults.
    ADimmerAndACueStack,
}

/// The free places of the queue before the open, for the rows of the open.
#[derive(Clone, Copy)]
enum Room {
    /// The queue is empty.
    Plenty,
    /// The least that the open needs: it fits.
    Just,
    /// One place less than the open needs: it does not fit.
    OneShort,
}

/// Every row of the open of a show file: all or nothing. Each
/// `LeftAlone` row leaves the patch, the show and the Mixer's settings as they start;
/// only `Kept` takes them, together. The open needs room in the queue for its writers
/// and settings in one chunk. The test fills the queue until the open is refused, then
/// gives places back until the open fits.
#[test]
fn a_show_opens_whole_or_not_at_all() {
    use cue_stacks::Show;
    use engine::{Engine, QUEUE};
    use engine_core::{
        ChannelNumbers, Color, MixRules, OtherEnd, PatchCommand, Pixels, ShowFile, Text, Unopened,
    };
    use engine_core::{Command, Refusal, Universes};

    let dimmer = r#"{
          "patch": [{"fixture":1,"name":"Dimmer","mode":"m","at":{"universe":1,"address":1},"first":1}],
          "groups": [],
          "looks": [{"look":1,"name":"Full","cue":{"entries":[{"light":1,"count":1,"values":{"intensity":100}}]}}],
          "rules": {"brightness":"Highest","other_end":"Stay"},
          "modes": {"m":{"maker":"Example","model":"Dimmer","mode":{
            "name":"1ch","channels":[{"name":"Dimmer","byte":"Coarse","default":null,"direction":null,"ranges":[]}],
            "pixels":[],"layout":null,"degrees":null
          }}},
          "outputs": []
        }"#
    .to_string();
    let set = MixRules {
        other_end: OtherEnd::Stay,
    };
    let unset = MixRules::default();
    let left = |reason| ShowFile::LeftAlone {
        why: Unopened::Refused { reason },
    };
    // (case, what the file holds, the room in the queue before the open, the answer,
    // fixtures, cue stacks and settings after)
    let cases = [
        (
            "not there",
            Holds::NotThere,
            Room::Plenty,
            ShowFile::Kept,
            0,
            0,
            unset,
        ),
        (
            "not there, no room",
            Holds::NotThere,
            Room::OneShort,
            left(Refusal::QueueFull),
            0,
            0,
            unset,
        ),
        (
            "a folder",
            Holds::AFolder,
            Room::Plenty,
            ShowFile::LeftAlone {
                why: Unopened::CannotRead,
            },
            0,
            0,
            unset,
        ),
        (
            "not JSON",
            Holds::NotJson,
            Room::Plenty,
            ShowFile::LeftAlone {
                why: Unopened::Broken { line: 1, column: 1 },
            },
            0,
            0,
            unset,
        ),
        (
            "a strip no output streams",
            Holds::AcrossTwoUniverses,
            Room::Plenty,
            ShowFile::Kept,
            1,
            0,
            unset,
        ),
        (
            "a dimmer and a cue stack",
            Holds::ADimmerAndACueStack,
            Room::Just,
            ShowFile::Kept,
            1,
            1,
            set,
        ),
        (
            "a dimmer and a cue stack, no room",
            Holds::ADimmerAndACueStack,
            Room::OneShort,
            left(Refusal::QueueFull),
            0,
            0,
            unset,
        ),
    ];
    // The open of a show file that `holds` on a desk whose queue has `free` places left:
    // the answer, and the fixtures, cue stacks and settings after.
    let open = |holds: Holds, free: usize| {
        let (_engine, mut sender, wakes) = Engine::start_stepped(
            Universes::new(2).unwrap(),
            Box::new(|_| unreachable!("the open opens no output")),
        )
        .unwrap();
        wakes.hold().unwrap();
        let path = show_file("open-rows");
        match holds {
            Holds::NotThere => {}
            Holds::AFolder => std::fs::create_dir(&path).unwrap(),
            Holds::NotJson => std::fs::write(&path, "x").unwrap(),
            Holds::AcrossTwoUniverses => {
                let strip = PatchCommand::PatchStrip {
                    name: Text::new("Across").unwrap(),
                    pixels: Pixels::try_from(2).unwrap(),
                    color: Color::Rgb,
                    at: ChannelNumbers {
                        universe: 1,
                        address: 510,
                    },
                };
                let patch = sender.patch().update(strip, &[]).unwrap().0.unwrap();
                let text = show_file::write(&patch, &Show::new()).unwrap();
                std::fs::write(&path, text).unwrap();
            }
            Holds::ADimmerAndACueStack => std::fs::write(&path, &dimmer).unwrap(),
        }
        for _ in 0..QUEUE - free {
            sender.send(Command::SetMaster { level: 255 }).unwrap();
        }
        let opened = engine_server::show::open(&path, &mut sender).unwrap();
        if path.is_dir() {
            std::fs::remove_dir(&path).unwrap();
        } else if path.exists() {
            std::fs::remove_file(&path).unwrap();
        }
        let now = sender.show();
        (
            opened,
            sender.patch().fixtures().len(),
            now.rows().count(),
            now.rules(),
        )
    };
    // A full queue refuses the open. It needs the least count of free places that keeps it.
    let needed = |holds| {
        (0..=QUEUE)
            .find(|&free| open(holds, free).0 == ShowFile::Kept)
            .unwrap()
    };
    for (case, holds, room, answer, fixtures, show, rules) in cases {
        let free = match room {
            Room::Plenty => QUEUE,
            Room::Just => needed(holds),
            Room::OneShort => needed(holds) - 1,
        };
        assert_eq!(open(holds, free), (answer, fixtures, show, rules), "{case}");
    }
}

/// Resolve the explicit startup link once. Retargeting it later must neither redirect
/// a save to another show nor leave the originally opened show unsaved.
#[cfg(unix)]
#[tokio::test]
async fn a_startup_link_keeps_saving_the_show_it_opened() {
    let folder = show_folder("startup-link");
    let link = folder.join("current");
    let opened = folder.join("first.bossylights");
    let other = folder.join("second.bossylights");
    let empty = json!({
        "patch": [], "groups": [], "looks": [], "modes": {}, "outputs": [],
        "rules": {"brightness":"Latest", "other_end":"Reveal"},
    });
    std::fs::write(&opened, empty.to_string()).unwrap();
    std::os::unix::fs::symlink(&opened, &link).unwrap();
    let (mut running, listen) = engine(&link, false);
    let mut socket = connect(&listen).await;
    assert_show(&mut socket, &json!("Kept")).await;

    std::fs::remove_file(&link).unwrap();
    std::fs::write(&other, b"leave the other file alone").unwrap();
    std::os::unix::fs::symlink(&other, &link).unwrap();
    assert_eq!(
        command(&mut socket, strip("First show", 1)).await,
        json!({"Patched": {"fixture": 1}})
    );
    assert_eq!(
        answer_to(&mut socket, &json!("RetrySave")).await,
        json!("Accepted")
    );
    stop(&mut socket, &mut running).await;
    let saved: Value = serde_json::from_slice(&std::fs::read(&opened).unwrap()).unwrap();
    assert_eq!(saved["patch"][0]["name"], "First show");
    assert_eq!(
        std::fs::read_to_string(&link).unwrap(),
        "leave the other file alone"
    );
    assert!(link.is_symlink());
    std::fs::remove_dir_all(folder).unwrap();
}

#[cfg(unix)]
#[tokio::test]
async fn a_dangling_show_link_is_left_alone() {
    let folder = show_folder("dangling-link");
    let skip = folder.join("absent");
    let link = folder.join("current");
    std::os::unix::fs::symlink(&skip, &link).unwrap();
    let (mut running, listen) = engine(&link, false);
    let mut socket = connect(&listen).await;
    let picture = answer_to(&mut socket, &json!("Query")).await;
    assert_eq!(
        picture["Picture"]["show"],
        json!({"LeftAlone": {"why":"CannotRead"}})
    );
    assert_eq!(
        answer_to(&mut socket, &json!("RetrySave")).await,
        json!({"SaveFailed": {"why": "ChooseFile"}})
    );
    stop(&mut socket, &mut running).await;
    assert!(link.is_symlink());
    assert!(!skip.exists());
    std::fs::remove_dir_all(folder).unwrap();
}

#[cfg(unix)]
#[tokio::test]
async fn a_new_show_stays_in_the_folder_selected_at_startup_or_save_as() {
    for source in ["save as", "startup"] {
        let folder = show_folder(source);
        let selected = folder.join("selected");
        let first = folder.join("first");
        let other = folder.join("other");
        let name = "Friday.bossylights";
        let path = selected.join(name);
        std::fs::create_dir(&first).unwrap();
        std::fs::create_dir(&other).unwrap();
        std::fs::write(other.join(name), b"another show").unwrap();
        std::os::unix::fs::symlink(&first, &selected).unwrap();

        let initial = if source == "startup" {
            path.clone()
        } else {
            folder.join("original")
        };
        let (mut running, listen) = engine(&initial, false);
        let mut socket = connect(&listen).await;
        assert_show(&mut socket, &json!("Kept")).await;
        if source == "save as" {
            assert_eq!(
                answer_to(&mut socket, &json!({"SaveShowAs":{"path":path}})).await,
                json!("Accepted")
            );
        }
        std::fs::remove_file(&selected).unwrap();
        std::os::unix::fs::symlink(&other, &selected).unwrap();
        assert_eq!(
            command(&mut socket, strip("First venue", 1)).await,
            json!({"Patched": {"fixture": 1}})
        );
        stop(&mut socket, &mut running).await;
        assert!(
            std::fs::read(other.join(name)).unwrap() == b"another show",
            "{source} overwrote a different show"
        );
        let saved: Value =
            serde_json::from_slice(&std::fs::read(first.join(name)).unwrap()).unwrap();
        assert_eq!(saved["patch"][0]["name"], "First venue", "{source}");
        std::fs::remove_dir_all(folder).unwrap();
    }
}

#[tokio::test]
async fn a_new_show_can_retry_after_its_missing_folder_is_created() {
    let folder = tempfile::tempdir().unwrap();
    let parent = folder.path().join("soon");
    let path = parent.join("Friday.bossylights");
    let (mut running, listen) = engine(&path, false);
    let mut socket = connect(&listen).await;
    assert_eq!(
        command(&mut socket, strip("Friday", 1)).await,
        json!({"Patched": {"fixture": 1}})
    );
    assert_save_status(&mut socket, &json!("NotSaved")).await;
    std::fs::create_dir(&parent).unwrap();
    assert_eq!(
        answer_to(&mut socket, &json!("RetrySave")).await,
        json!("Accepted")
    );
    stop(&mut socket, &mut running).await;
    let saved: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    assert_eq!(saved["patch"][0]["name"], "Friday");
}

/// The locator of a test: `show-location` in a folder of its own.
const LOCATOR: &str = "show-location";

/// Most bytes of a show path, in Save as and in a locator: 128 KiB.
const MOST_PATH: usize = 128 * 1024;

/// What an engine that has ended wrote to stderr.
fn stderr_of(Running { engine, .. }: &mut Running) -> String {
    let mut text = String::new();
    std::io::Read::read_to_string(engine.stderr.as_mut().unwrap(), &mut text).unwrap();
    text
}

/// The names in `folder`, sorted.
fn names_in(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

/// The bytes of `locator` once the desk saved its show: with no locator, the first save makes it.
fn locator_after(locator: &Path) -> Option<Vec<u8>> {
    let folder = locator.parent().unwrap();
    if names_in(folder).is_empty() {
        let show = folder.canonicalize().unwrap().join("Show.bossylights");
        return Some(format!("{}\n", show.display()).into_bytes());
    }
    bytes_of(locator)
}

/// The bytes of `path`, or `None` for anything but a file this test can read.
fn bytes_of(path: &Path) -> Option<Vec<u8>> {
    std::fs::read(path).ok()
}

#[cfg(unix)]
fn set_mode(path: &Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
}

/// A locator's line for the show `name` beside it.
fn beside(locator: &Path, name: &str) -> String {
    format!("{}\n", locator.with_file_name(name).display())
}

/// A locator that holds this text.
fn write_locator(locator: &Path, text: &[u8]) {
    std::fs::write(locator, text).unwrap();
}

/// A locator that holds `text`: the path of a show file, which is there.
fn name_a_show(locator: &Path, text: &str) {
    write_locator(locator, text.as_bytes());
    std::fs::write(text.trim_end(), old_show(r#""version": 2,"#)).unwrap();
}

/// A row of table B: the row, the locator before start, `Picture.show`, the file an edit
/// lands in, the names in the folder after.
type AtStart = (
    &'static str,
    fn(&Path),
    Value,
    Option<&'static str>,
    &'static [&'static str],
);

/// Table B of `docs/history/process/plans/398-slice-3.md`: the show the locator names at start, where an edit
/// lands, and that nothing else is written, not even by Retry save (C1). With no locator, the first
/// save makes it.
#[cfg(unix)]
#[tokio::test]
async fn a_locator_names_the_show_at_start_and_nothing_else_is_written() {
    let broken = |line| json!({"LeftAlone": {"why": {"Broken": {"line": line, "column": 1}}}});
    let cannot_read = json!({"LeftAlone": {"why": "CannotRead"}});
    // Stderr names the locator unless the show is kept.
    let cases: [AtStart; 16] = [
        (
            "B1 not there",
            |_| {},
            json!("Kept"),
            Some("Show.bossylights"),
            &["Show.bossylights", LOCATOR],
        ),
        (
            "B2 one path",
            |l| name_a_show(l, &beside(l, "named.bossylights")),
            json!("Kept"),
            Some("named.bossylights"),
            &["named.bossylights", LOCATOR],
        ),
        (
            "B2 no newline",
            |l| name_a_show(l, beside(l, "named.bossylights").trim_end()),
            json!("Kept"),
            Some("named.bossylights"),
            &["named.bossylights", LOCATOR],
        ),
        (
            "B3 a folder",
            |l| std::fs::create_dir(l).unwrap(),
            cannot_read.clone(),
            None,
            &[LOCATOR],
        ),
        (
            "B3 a dangling link",
            |l| std::os::unix::fs::symlink(l.with_file_name("absent"), l).unwrap(),
            cannot_read.clone(),
            None,
            &[LOCATOR],
        ),
        (
            "B3 no rights",
            |l| {
                write_locator(l, beside(l, "named.bossylights").as_bytes());
                set_mode(l, 0o000);
            },
            cannot_read,
            None,
            &[LOCATOR],
        ),
        (
            "B4 empty",
            |l| write_locator(l, b""),
            broken(1),
            None,
            &[LOCATOR],
        ),
        (
            "B4 relative",
            |l| write_locator(l, b"named.bossylights\n"),
            broken(1),
            None,
            &[LOCATOR],
        ),
        (
            "B4 not UTF-8",
            |l| write_locator(l, b"/\xff.bossylights\n"),
            broken(1),
            None,
            &[LOCATOR],
        ),
        (
            "B4 two lines",
            |l| {
                write_locator(
                    l,
                    format!(
                        "{}{}",
                        beside(l, "named.bossylights"),
                        beside(l, "named.bossylights")
                    )
                    .as_bytes(),
                )
            },
            broken(2),
            None,
            &[LOCATOR],
        ),
        (
            "B4 not .bossylights",
            |l| write_locator(l, beside(l, "named.json").as_bytes()),
            broken(1),
            None,
            &[LOCATOR],
        ),
        (
            "B4 a NUL",
            |l| write_locator(l, beside(l, "\0.bossylights").as_bytes()),
            broken(1),
            None,
            &[LOCATOR],
        ),
        (
            "B4 CR LF",
            |l| {
                write_locator(
                    l,
                    beside(l, "named.bossylights")
                        .replace('\n', "\r\n")
                        .as_bytes(),
                )
            },
            broken(1),
            None,
            &[LOCATOR],
        ),
        (
            "B4 an empty second line",
            |l| {
                write_locator(
                    l,
                    format!("{}\n", beside(l, "named.bossylights")).as_bytes(),
                )
            },
            broken(2),
            None,
            &[LOCATOR],
        ),
        (
            "B4 longer than the longest path",
            |l| {
                write_locator(
                    l,
                    format!("/{}.bossylights\n", "a".repeat(MOST_PATH)).as_bytes(),
                )
            },
            broken(1),
            None,
            &[LOCATOR],
        ),
        (
            "B4 longer, then a second line",
            |l| {
                let long = format!("/{}.bossylights\n", "a".repeat(MOST_PATH));
                write_locator(l, (long + &beside(l, "named.bossylights")).as_bytes())
            },
            broken(1),
            None,
            &[LOCATOR],
        ),
    ];
    for (row, before, show, lands, after) in cases {
        let folder = tempfile::tempdir().unwrap();
        let locator = folder.path().join(LOCATOR);
        before(&locator);
        let locator_bytes = locator_after(&locator);
        let (mut running, listen) = engine_with_locator(&locator, false);
        let mut socket = connect(&listen).await;
        assert_eq!(
            answer_to(&mut socket, &json!("Query")).await["Picture"]["show"],
            show,
            "{row}"
        );
        assert_eq!(
            command(&mut socket, strip("Edit", 1)).await,
            json!({"Patched": {"fixture": 1}}),
            "{row}"
        );
        if let Some(name) = lands {
            wait_for_saves(&mut socket).await;
            saved_text(&folder.path().join(name), "\"Edit\"");
        }
        // C1: Retry save writes the show it opened, never the locator
        let retried = if lands.is_some() {
            json!("Accepted")
        } else {
            json!({"SaveFailed": {"why": "ChooseFile"}})
        };
        assert_eq!(
            answer_to(&mut socket, &json!("RetrySave")).await,
            retried,
            "{row}"
        );
        stop(&mut socket, &mut running).await;
        let said = stderr_of(&mut running);
        let named = said.contains(&format!("show locator {}", locator.display()));
        assert_eq!(named, show != "Kept", "{row}: {said}");
        assert_eq!(names_in(folder.path()), after, "{row}");
        assert_eq!(
            bytes_of(&locator),
            locator_bytes,
            "{row}: the locator changed"
        );
        if locator.is_file() {
            set_mode(&locator, 0o644);
        }
    }
}

/// What a Save as leaves in the locator.
enum Names {
    /// The new show file, its folder resolved, and a newline.
    New,
    /// The bytes it had before, or what the first save writes.
    AsBefore,
}

/// A row of table C: the row, the locator before start, a break before Save as, Save as
/// into a missing folder, its reply, the locator after, the file the next edit lands in,
/// the names in the folder after.
type SavedAs = (
    &'static str,
    fn(&Path),
    fn(&Path),
    bool,
    Value,
    Names,
    Option<&'static str>,
    &'static [&'static str],
);

/// Table C of `docs/history/process/plans/398-slice-3.md`: a Save as names its new file in the locator, or
/// does not happen; edits and Retry save never touch the locator.
#[cfg(unix)]
#[tokio::test]
async fn a_save_as_names_its_file_in_the_locator_or_does_not_happen() {
    let failed = json!({"SaveFailed": {"why": "CannotWrite"}});
    let cases: [SavedAs; 6] = [
        (
            "C2",
            |_| {},
            |_| {},
            false,
            json!("Accepted"),
            Names::New,
            Some("Friday.bossylights"),
            &["Friday.bossylights", LOCATOR],
        ),
        (
            "C3 locator staging taken",
            |_| {},
            |l| std::fs::create_dir(engine_server::show::saving(l)).unwrap(),
            false,
            failed.clone(),
            Names::AsBefore,
            Some("Show.bossylights"),
            &["Show.bossylights", "show-location.saving"],
        ),
        (
            "C3 locator read-only",
            |l| {
                name_a_show(l, &beside(l, "Show.bossylights"));
                set_mode(l, 0o444);
            },
            |_| {},
            false,
            failed.clone(),
            Names::AsBefore,
            Some("Show.bossylights"),
            &["Show.bossylights", LOCATOR],
        ),
        (
            "C3 from B3",
            |l| std::fs::create_dir(l).unwrap(),
            |_| {},
            false,
            failed.clone(),
            Names::AsBefore,
            None,
            &[LOCATOR],
        ),
        (
            "C4",
            |_| {},
            |_| {},
            true,
            failed,
            Names::AsBefore,
            Some("Show.bossylights"),
            &["Show.bossylights", LOCATOR],
        ),
        (
            "C5 from B4",
            |l| write_locator(l, b"relative.bossylights\n"),
            |_| {},
            false,
            json!("Accepted"),
            Names::New,
            Some("Friday.bossylights"),
            &["Friday.bossylights", LOCATOR],
        ),
    ];
    for (row, before, broken, missing, reply, names, lands, after) in cases {
        let folder = tempfile::tempdir().unwrap();
        let locator = folder.path().join(LOCATOR);
        before(&locator);
        let target = if missing {
            folder.path().join("missing/Friday.bossylights")
        } else {
            folder.path().join("Friday.bossylights")
        };
        let (mut running, listen) = engine_with_locator(&locator, false);
        let mut socket = connect(&listen).await;
        broken(&locator);
        let locator_bytes = locator_after(&locator);
        let save_as = json!({"SaveShowAs": {"path": target}});
        assert_eq!(answer_to(&mut socket, &save_as).await, reply, "{row}");
        assert_eq!(
            command(&mut socket, strip("Next edit", 1)).await,
            json!({"Patched": {"fixture": 1}}),
            "{row}"
        );
        if let Some(name) = lands {
            wait_for_saves(&mut socket).await;
            saved_text(&folder.path().join(name), "\"Next edit\"");
        }
        stop(&mut socket, &mut running).await;
        let resolved = folder
            .path()
            .canonicalize()
            .unwrap()
            .join("Friday.bossylights");
        let expected = match names {
            Names::New => Some(format!("{}\n", resolved.display()).into_bytes()),
            Names::AsBefore => locator_bytes,
        };
        assert_eq!(bytes_of(&locator), expected, "{row}: the locator");
        assert_eq!(names_in(folder.path()), after, "{row}");
        if locator.is_file() {
            set_mode(&locator, 0o644);
        }
    }
}

/// A show saved as with a locator opens from it at the next start, without the library,
/// and lights up on DDP.
#[tokio::test]
async fn a_show_saved_as_opens_from_the_locator_and_lights_up() {
    let folder = tempfile::tempdir().unwrap();
    let locator = folder.path().join(LOCATOR);
    let friday = folder.path().join("Friday.bossylights");
    let (mut first, listen) = engine_with_locator(&locator, true);
    let mut socket = connect(&listen).await;
    assert_eq!(
        patch_once_read(&mut socket, par("PAR 1", 37)).await,
        json!({"Patched": {"fixture": 1}})
    );
    let save_as = json!({"SaveShowAs": {"path": friday}});
    assert_eq!(answer_to(&mut socket, &save_as).await, json!("Accepted"));
    // only in Friday: the default holds PAR 1 alone
    assert_eq!(
        command(&mut socket, par("PAR 2", 40)).await,
        json!({"Patched": {"fixture": 2}})
    );
    stop(&mut socket, &mut first).await;

    let (mut second, listen) = engine_with_locator(&locator, false);
    let mut socket = connect(&listen).await;
    let after = assert_show(&mut socket, &json!("Kept")).await;
    let names: Vec<&Value> = after["patch"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| &row["name"])
        .collect();
    assert_eq!(names, [&json!("PAR 1"), &json!("PAR 2")]);
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let set = json!({"SetOutput": {
        "output": 1, "kind": ddp, "universes": [1], "rate": null,
    }});
    assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    let par = json!({"Fixture": {"fixture": 1}});
    let full = json!({"SetIntensity": {"target": par, "intensity": 65535}});
    let red = json!({"SetColour": {"target": par, "red": 65535, "green": 0, "blue": 0}});
    assert!(taken(&command(&mut socket, full).await));
    assert!(taken(&command(&mut socket, red).await));
    until_ddp(&udp, &[255, 0, 0]).await;
    stop(&mut socket, &mut second).await;
}

/// The bytes of output 1 for the strip at address 37, in the last frame.
async fn strip_bytes(socket: &mut Socket) -> Value {
    let sent = answer_to(socket, &json!({"Sent": {"output": 1}})).await;
    json!(sent["Sent"]["bytes"].as_array().unwrap()[36..45])
}

/// The picture after the newest copy in `history` has the state of the show file `show`.
async fn until_copied(socket: &mut Socket, show: &Path, history: &Path) -> Value {
    wait_for_saves(socket).await;
    let saved = std::fs::read(show).unwrap();
    loop {
        let picture = answer_to(socket, &json!("Query")).await["Picture"].take();
        let newest = &picture["copies"]["times"][0];
        if bytes_of(&history.join(format!("{newest}.copy"))).as_ref() == Some(&saved) {
            return picture;
        }
    }
}

/// The show files in `folder`. While a cue stack plays, `.<name>.bossylights.playing` is there too, for Play
/// again.
fn shows_in(folder: &Path) -> Vec<String> {
    let mut names = names_in(folder);
    names.retain(|name| name.ends_with(".bossylights"));
    names
}

/// What a new name of the show must not change in `picture`.
fn unnamed(picture: &Value) -> [Value; 6] {
    let parts = [
        "/show_id",
        "/show",
        "/state/plays",
        "/patch",
        "/recent_files",
        "/copies",
    ];
    parts.map(|part| picture.pointer(part).unwrap().clone())
}

/// A name that is refused: the case, the name, why, what stops the write, and what lets it go on.
type Refused<'a> = (&'a str, &'a str, &'a str, &'a dyn Fn(), &'a dyn Fn());

/// The new name of a show is the new name of its file. Its copies go with it, the locator names the new
/// file, the old name is no recent show, and what plays goes on in the same show. A refused name changes
/// nothing on the disk, in the picture and at the output. The copies of an earlier show with the new name stay
/// on the disk beside them, also for a new file of Save as.
#[tokio::test]
async fn a_new_name_of_the_show_renames_its_file_and_its_copies_or_changes_nothing() {
    let root = common::new_folder("rename-show").canonicalize().unwrap();
    let [shows, copies, state] = ["shows", "copies", "state"].map(|name| root.join(name));
    for folder in [&shows, &copies, &state] {
        std::fs::create_dir(folder).unwrap();
    }
    let locator = state.join(LOCATOR);
    let file = |name: &str| shows.join(format!("{name}.bossylights"));
    // The copies of a show are in a folder with the full path of its file.
    let history = |name: &str| copies.join(file(name).strip_prefix("/").unwrap());
    let start = || engine_with_flags([("--show-locator", &*locator), ("--copies", &*copies)]);
    let rename = |name: &str| json!({"RenameShow": {"name": name}});
    write_locator(
        &locator,
        format!("{}\n", file("Garage").display()).as_bytes(),
    );

    // The last copy of 2 shows whose files are gone.
    let earlier = ["Friday", "Club night"].map(|name| {
        std::fs::create_dir_all(history(name)).unwrap();
        std::fs::write(history(name).join("1.copy"), name).unwrap();
        (
            name,
            history(name).with_file_name(format!("{name}.bossylights (earlier)")),
        )
    });

    // Friday is a recent show. Garage has a red strip in a cue stack that plays, and 2 or more copies.
    let (mut first, listen) = start();
    let mut socket = connect(&listen).await;
    for request in [
        json!({"SaveShowAs": {"path": file("Friday")}}),
        json!({"NewShow": {"path": file("Garage")}}),
    ] {
        assert_eq!(
            answer_to(&mut socket, &request).await,
            json!("Accepted"),
            "{request}"
        );
    }
    let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let set = json!({"SetOutput": {"output": 1, "kind": ddp, "universes": [1], "rate": null}});
    assert_eq!(command(&mut socket, set).await, json!("Accepted"));
    assert_eq!(
        command(&mut socket, strip("Strip", 37)).await,
        json!({"Patched": {"fixture": 1}})
    );
    common::saved_cue(&mut socket, [255, 0, 0]).await;
    let play = command(&mut socket, json!({"StartStack": {"stack": 1}})).await;
    assert!(play["Started"].is_object(), "{play}");
    let red = json!([255, 0, 0, 255, 0, 0, 255, 0, 0]);
    // The next command runs 1 more frame.
    let before_edit = strip("Next frame", 100);
    assert_eq!(
        command(&mut socket, before_edit).await,
        json!({"Patched": {"fixture": 2}})
    );
    assert_eq!(strip_bytes(&mut socket).await, red);
    let before = until_copied(&mut socket, &file("Garage"), &history("Garage")).await;
    assert_eq!(before["show_name"], "Garage");
    assert_eq!(before["show_folder"], json!(shows));
    assert_eq!(before["recent_files"], json!([file("Friday")]));
    let times = before["copies"]["times"].as_array().unwrap().clone();
    assert!(times.len() >= 2, "{times:?}");
    let kept_copies = names_in(&history("Garage"));

    let nothing = || {};
    let refused: [Refused; 5] = [
        (
            "a name that exists",
            "Friday",
            "AlreadyExists",
            &nothing,
            &nothing,
        ),
        ("an empty name", "", "EmptyName", &nothing, &nothing),
        ("a slash", "Club/night", "SlashInName", &nothing, &nothing),
        (
            "a folder that cannot be written",
            "Club night",
            "CannotWrite",
            &|| set_mode(&shows, 0o555),
            &|| set_mode(&shows, 0o755),
        ),
        (
            "a locator that cannot be written",
            "Club night",
            "CannotWrite",
            &|| std::fs::create_dir(saving(&locator)).unwrap(),
            &|| std::fs::remove_dir(saving(&locator)).unwrap(),
        ),
    ];
    let disk = || {
        (
            shows_in(&shows),
            names_in(&history("Garage")),
            bytes_of(&locator),
            bytes_of(&file("Garage")),
            bytes_of(&file("Friday")),
        )
    };
    let on_disk = disk();
    for (case, name, why, stops, goes_on) in refused {
        stops();
        let reply = answer_to(&mut socket, &rename(name)).await;
        goes_on();
        assert_eq!(reply, json!({"SaveFailed": {"why": why}}), "{case}");
        assert!(disk() == on_disk, "{case}: a file changed");
        let after = assert_show(&mut socket, &json!("Kept")).await;
        assert_eq!(after["show_name"], "Garage", "{case}");
        assert_eq!(unnamed(&after), unnamed(&before), "{case}");
        assert_eq!(strip_bytes(&mut socket).await, red, "{case}");
    }

    // The new name.
    assert_eq!(
        answer_to(&mut socket, &rename("Club night")).await,
        json!("Accepted")
    );
    let after = until_picture(&mut socket, "show_name", &json!("Club night")).await;
    assert_eq!(unnamed(&after), unnamed(&before));
    assert_eq!(
        shows_in(&shows),
        ["Club night.bossylights", "Friday.bossylights"]
    );
    assert_eq!(bytes_of(&file("Club night")), on_disk.3);
    assert_eq!(names_in(&history("Club night")), kept_copies);
    assert!(
        !history("Garage").exists(),
        "a new show Garage starts with no copies"
    );

    for (name, folder) in &earlier {
        assert_eq!(names_in(folder), ["1.copy"], "{name}");
        assert_eq!(
            bytes_of(&folder.join("1.copy")).unwrap(),
            name.as_bytes(),
            "{name}"
        );
        assert!(!history(name).join("1.copy").exists(), "{name}");
    }

    // The next edit runs 1 more frame, with the same light. It goes into the new file.
    assert_eq!(
        command(&mut socket, strip("After", 200)).await,
        json!({"Patched": {"fixture": 3}})
    );
    assert_eq!(strip_bytes(&mut socket).await, red);
    let edited = until_copied(&mut socket, &file("Club night"), &history("Club night")).await;
    saved_text(&file("Club night"), "\"After\"");
    assert!(!file("Garage").exists());
    let more = edited["copies"]["times"].as_array().unwrap();
    assert_eq!(more[1..], times[..], "1 more copy");
    stop(&mut socket, &mut first).await;

    // Nothing of the old name is left, also not the file for Play again.
    let mut left = names_in(&shows);
    left.retain(|name| name.starts_with("Garage"));
    assert_eq!(left, [""; 0]);

    // The next start opens the file with the new name. A copy from before the new name opens.
    let (mut second, listen) = start();
    let mut socket = connect(&listen).await;
    let opened = assert_show(&mut socket, &json!("Kept")).await;
    assert_eq!(opened["show_name"], "Club night");
    assert_eq!(opened["recent_files"], json!([file("Friday")]));
    assert_eq!(opened["patch"].as_array().unwrap().len(), 3);
    let recover = json!({"RecoverCopy": {"copy": times[0], "path": file("Back")}});
    assert_eq!(answer_to(&mut socket, &recover).await, json!("Accepted"));
    assert_eq!(bytes_of(&file("Back")), on_disk.3);
    stop(&mut socket, &mut second).await;
    std::fs::remove_dir_all(&root).unwrap();
}

/// The text of one test: its doc comment, its attribute and its body. The doc comment
/// starts after the blank line before the test. The body ends at the first closing
/// brace in column 0.
fn text_of<'a>(source: &'a str, name: &str) -> &'a str {
    let Some(at) = source.find(&format!("fn {name}(")) else {
        return "";
    };
    let start = source[..at].rfind("\n\n").map_or(0, |blank| blank + 2);
    let end = source[at..]
        .find("\n}\n")
        .map_or(source.len(), |close| at + close + 3);
    &source[start..end]
}

/// A count of queue places that is a number in the text: the queue limit with a sign
/// and a digit, or a digit run before "place" or "places".
fn fixed_count(text: &str) -> Option<&str> {
    let bytes = text.as_bytes();
    let word = |at: usize| {
        bytes
            .get(at)
            .is_some_and(|b| b.is_ascii_alphanumeric() || *b == b'_')
    };
    let limit = concat!("QUE", "UE");
    for (at, _) in text.match_indices(limit) {
        let after = text[at + limit.len()..].trim_start();
        if let Some(rest) = after.strip_prefix(['-', '+'])
            && rest.trim_start().starts_with(|c: char| c.is_ascii_digit())
        {
            return Some(&text[at..at + limit.len()]);
        }
    }
    for (at, _) in text.match_indices(|c: char| c.is_ascii_digit()) {
        if at > 0 && word(at - 1) {
            continue;
        }
        let digits = text[at..].bytes().take_while(u8::is_ascii_digit).count();
        let rest = &text[at + digits..];
        let Some(noun) = rest
            .strip_prefix(char::is_whitespace)
            .map(str::trim_start)
            .and_then(|rest| rest.strip_prefix("place"))
        else {
            continue;
        };
        let plural = noun.strip_prefix('s').unwrap_or(noun);
        if !plural.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_') {
            return Some(&text[at..at + digits]);
        }
    }
    None
}

/// The two tests that fill the queue give no count of queue places as a number. The
/// room that is left comes from the commands that the open needs.
#[test]
fn the_tests_of_a_refused_show_open_give_no_count_of_queue_places() {
    let source = include_str!("show.rs");
    for name in [
        "a_show_open_is_atomic_if_admission_runs_out_of_room",
        "a_show_opens_whole_or_not_at_all",
    ] {
        let text = text_of(source, name);
        assert!(!text.is_empty(), "show.rs has the test {name}");
        assert_eq!(
            fixed_count(text),
            None,
            "the test {name} gives a count of queue places as a number"
        );
    }
}
