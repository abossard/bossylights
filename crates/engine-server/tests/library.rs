//! End to end: the engine process reads a folder of fixture definitions while it runs,
//! shows in the state how many it read and how many failed, and answers `Search`, `Types`,
//! `Fixture` and `Failures`. A broken file is counted and named; the engine runs on.

mod common;
mod test_waits;

use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::{fs, process};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// The folder `name` in the test build's own temporary folder, made empty: a later run
/// that gets the same process id finds nothing of an earlier one in it.
fn empty(name: &str) -> PathBuf {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(&folder).unwrap();
    folder
}

/// The test definitions of the fixture library, and one broken file in a maker folder.
/// A folder per test: the tests of this binary run side by side, and one copying the
/// files again must not reach another's engine while it reads them.
fn folder(test: &str) -> PathBuf {
    let folder = empty(&format!("fixtures-{}-{test}", process::id()));
    let definitions =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixture-library/tests/definitions");
    fs::create_dir(folder.join("Broken")).unwrap();
    for entry in fs::read_dir(definitions).unwrap() {
        let path = entry.unwrap().path();
        fs::copy(&path, folder.join(path.file_name().unwrap())).unwrap();
    }
    fs::write(folder.join("Broken/broken.qxf"), "<FixtureDefinition>").unwrap();
    folder
}

/// The names in `folder`, sorted.
fn names(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

/// A later run that gets the same process id makes the same folder: a file gone from the
/// definitions since must be gone from it too.
#[test]
fn a_later_folder_of_the_same_name_holds_only_the_definitions_of_now() {
    let definitions =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixture-library/tests/definitions");
    fs::write(folder("again").join("Gone-Gone.qxf"), "<FixtureDefinition>").unwrap();
    let mut now = names(&definitions);
    now.push("Broken".to_string());
    now.sort();
    assert_eq!(names(&folder("again")), now);
}

/// An engine process and where it listens, killed when the test ends however it ends.
struct Running(Child, String);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Starts an engine with these extra arguments on a port the system gives, and connects
/// once it listens.
async fn engine(args: &[&str]) -> (Running, Socket) {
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
            .args(args)
            .stdout(Stdio::piped())
            .spawn()
            .unwrap(),
        String::new(),
    );
    let mut line = String::new();
    BufReader::new(running.0.stdout.as_mut().unwrap())
        .read_line(&mut line)
        .unwrap();
    running.1 = listening_on(&line);
    let (socket, _) = tokio_tungstenite::connect_async(format!("ws://{}/api", running.1))
        .await
        .unwrap();
    (running, socket)
}

/// The address in the engine's "listening on http://<address>, ..." line.
fn listening_on(line: &str) -> String {
    line.split_once("listening on http://")
        .and_then(|(_, rest)| rest.split_once(','))
        .map(|(address, _)| address.to_string())
        .unwrap_or_else(|| panic!("not listening: {line}"))
}

async fn next(socket: &mut Socket) -> Value {
    let message = socket.next().await.unwrap().unwrap();
    serde_json::from_str(message.to_text().unwrap()).unwrap()
}

/// Subscribes and waits for the library to be past `Reading`; returns its state.
async fn read(socket: &mut Socket) -> Value {
    socket.send(Message::text("\"Subscribe\"")).await.unwrap();
    loop {
        let reply = next(socket).await;
        let library = reply
            .get("Picture")
            .or_else(|| reply.get("Changed"))
            .unwrap()["library"]
            .clone();
        if library != json!("Reading") {
            return library;
        }
    }
}

/// The answer to `request`, past the `Changed` of a subscription.
async fn ask(socket: &mut Socket, request: &Value) -> Value {
    socket
        .send(Message::text(request.to_string()))
        .await
        .unwrap();
    loop {
        let reply = next(socket).await;
        if reply.get("Changed").is_none() {
            return reply;
        }
    }
}

/// The replies to patching each of `modes` (by name, at addresses 1, 2, ...) from files
/// `mixed.qxf`, then `twin.qxf`, each of maker Example and model Mixed, whose modes are
/// `files`, then the Failures.
async fn patch_each(case: usize, files: &[String], modes: &[&str]) -> (Vec<Value>, Value) {
    let folder = empty(&format!("mixed-{}-{case}", process::id()));
    for (name, xml) in ["mixed.qxf", "twin.qxf"].into_iter().zip(files) {
        fs::write(
            folder.join(name),
            format!(
                "<FixtureDefinition>\n <Manufacturer>Example</Manufacturer><Model>Mixed</Model><Type>Color Changer</Type>\n <Channel Name=\"Red\" Preset=\"IntensityRed\"/>{xml}\n</FixtureDefinition>"
            ),
        )
        .unwrap();
    }
    let (_running, mut socket) = engine(&["--fixtures", folder.to_str().unwrap()]).await;
    read(&mut socket).await;
    fs::remove_dir_all(folder).unwrap();
    let mut replies = Vec::new();
    for (mode, address) in modes.iter().zip(1..) {
        let patch = json!({"Send": {"command": {"Patch": {
            "name": mode, "maker": "Example", "model": "Mixed", "mode": mode,
            "at": {"universe": 1, "address": address}
        }}}});
        replies.push(ask(&mut socket, &patch).await);
    }
    let failures = ask(&mut socket, &json!("Failures")).await;
    (replies, failures["Failures"]["failures"].clone())
}

/// The files' modes, the modes patched, each reply, the Failures rows (file, line, why).
type MixedCase<'a> = (
    Vec<String>,
    Vec<&'a str>,
    Vec<Value>,
    Vec<(&'a str, Option<u32>, Value)>,
);

// the files' modes, the modes patched, each reply, the Failures rows
#[tokio::test]
async fn a_refused_mode_is_listed_and_the_files_other_modes_patch() {
    let mode = |name: &str, head: &str| {
        format!(
            "\n <Mode Name=\"{name}\"><Channel Number=\"0\">Red</Channel><Head><Channel>{head}</Channel></Head></Mode>"
        )
    };
    let good = "\n <Mode Name=\"Good\"><Channel Number=\"0\">Red</Channel></Mode>";
    let patched = json!({"Patched": {"fixture": 1}});
    let refused = |reason: &str| json!({"Refused": {"reason": reason}});
    // A head of one channel that names channel 1 (counted from 0): past the mode's end.
    let past_end = |mode: &str| json!({"ModeRefused": {"mode": mode, "problem": {"HeadPastEnd": {"head": 0, "channel": 1, "channels": 1}}}});
    let past = past_end("Broken");
    let cases: [MixedCase; 5] = [
        (
            vec![format!("{}{good}", mode("Broken", "1"))],
            vec!["Broken", "Good"],
            vec![refused("NoSuchMode"), patched.clone()],
            vec![("mixed.qxf", Some(4), past.clone())],
        ),
        (
            vec![format!("{}{good}", mode("Broken", "bad"))],
            vec!["Broken", "Good"],
            vec![refused("NoSuchMode"), patched.clone()],
            vec![(
                "mixed.qxf",
                Some(4),
                json!({"ModeRefused": {"mode": "Broken", "problem": {"BadNumber": {"what": "Head channel", "text": "bad"}}}}),
            )],
        ),
        (
            vec![format!("{}{}", mode("Broken", "1"), mode("Also", "1"))],
            vec!["Broken"],
            vec![refused("NoSuchFixture")],
            vec![
                ("mixed.qxf", Some(4), past.clone()),
                ("mixed.qxf", Some(5), past_end("Also")),
            ],
        ),
        (
            vec![String::new()],
            vec!["Good"],
            vec![refused("NoSuchFixture")],
            vec![(
                "mixed.qxf",
                Some(1),
                json!({"Definition": {"problem": "NoMode"}}),
            )],
        ),
        // a second file of the same maker and model stays off the shelf, its refused mode listed
        (
            vec![good.to_string(), format!("{good}{}", mode("Broken", "1"))],
            vec!["Good", "Broken"],
            vec![patched, refused("NoSuchMode")],
            vec![
                (
                    "twin.qxf",
                    None,
                    json!({"SameModelAs": {"file": "mixed.qxf"}}),
                ),
                ("twin.qxf", Some(5), past),
            ],
        ),
    ];
    for (case, (files, modes, replies, rows)) in cases.into_iter().enumerate() {
        let rows: Vec<Value> = (rows.into_iter())
            .map(|(file, line, why)| json!({"file": file, "line": line, "why": why}))
            .collect();
        let answer = patch_each(case, &files, &modes).await;
        assert_eq!(answer, (replies, Value::from(rows)), "{files:?}");
    }
}

#[tokio::test]
async fn the_state_shows_how_far_the_library_is_read() {
    let folder = folder("state");
    let missing = folder.join("missing");
    // (the arguments, the state, how many types there are)
    let cases: [(Vec<&str>, Value, usize); 3] = [
        (vec![], json!("NoFolder"), 0),
        (
            vec!["--fixtures", missing.to_str().unwrap()],
            json!("CannotOpen"),
            0,
        ),
        (
            vec!["--fixtures", folder.to_str().unwrap()],
            json!({"Read": {"read": 11, "failed": 3}}),
            11,
        ),
    ];
    for (args, expected, count) in cases {
        let (_running, mut socket) = engine(&args).await;
        assert_eq!(read(&mut socket).await, expected, "{args:?}");
        let answer = ask(&mut socket, &json!("Types")).await;
        let types = answer["Types"]["types"].as_array().map(Vec::len);
        assert_eq!(types, Some(count), "{args:?}: {answer}");
    }
}

#[tokio::test]
async fn the_library_answers_search_fixture_and_failures() {
    let folder = folder("answers");
    let (_running, mut socket) = engine(&["--fixtures", folder.to_str().unwrap()]).await;
    read(&mut socket).await;
    let rgbw = json!({
        "maker": "Generic",
        "model": "Generic RGBW",
        "kind": "ColorChanger",
        "modes": [
            {"name": "RGBW", "channels": 4},
            {"name": "WRGB", "channels": 4},
            {"name": "RGBW Dimmer", "channels": 5},
            {"name": "WRGB Dimmer", "channels": 5},
            {"name": "Dimmer RGBW", "channels": 5},
            {"name": "Dimmer WRGB", "channels": 5},
        ],
    });
    let first_mode = json!({
        "name": "RGBW",
        "channels": [
            {"name": "Red", "function": "Red"},
            {"name": "Green", "function": "Green"},
            {"name": "Blue", "function": "Blue"},
            {"name": "White", "function": "White"},
        ],
        "left_out": null,
    });
    let failures = json!([
        {
            "file": "Broken/broken.qxf",
            "line": 1,
            "why": {"Definition": {"problem": {"NotXml": "the root node was opened but never closed"}}},
        },
        {
            "file": "Eurolite-LED-IP-PIX-Strobe-Frost.qxf",
            "line": 297,
            "why": {"ModeRefused": {"mode": "33 Channel", "problem": {"CellsShifted": {"by": -1}}}},
        },
        {
            "file": "Eurolite-LED-IP-PIX-Strobe-Frost.qxf",
            "line": 475,
            "why": {"ModeRefused": {"mode": "32 Channel", "problem": {"HeadPastEnd": {"head": 11, "channel": 32, "channels": 32}}}},
        },
    ]);
    // (request, where in the answer, expected)
    let cases: [(Value, &str, Value); 8] = [
        (
            json!({"Search": {"text": "rgbw"}}),
            "/Found/fixtures/0",
            rgbw,
        ),
        (
            json!({"Search": {"text": "nothing like it"}}),
            "/Found/fixtures",
            json!([]),
        ),
        (
            json!({"Fixture": {"maker": "Generic", "model": "Generic RGBW"}}),
            "/Fixture/modes/0",
            first_mode,
        ),
        // X-240Bar "14 Channel": 4 heads, the fixture's grid is 8 x 1 (another mode's).
        (
            json!({"Fixture": {"maker": "XStatic", "model": "X-240Bar RGB"}}),
            "/Fixture/modes/4/left_out",
            json!({"width": 8, "height": 1, "heads": 4}),
        ),
        (
            json!({"Fixture": {"maker": "XStatic", "model": "X-240Bar RGB"}}),
            "/Fixture/modes/5/left_out",
            Value::Null,
        ),
        (
            json!({"Fixture": {"maker": "Generic", "model": "BL63 10\" LED Bar"}}),
            "",
            json!({"Refused": {"reason": "NoSuchFixture"}}),
        ),
        (json!("Failures"), "/Failures/failures", failures),
        (
            json!("Query"),
            "/Picture/library",
            json!({"Read": {"read": 11, "failed": 3}}),
        ),
    ];
    for (request, pointer, expected) in cases {
        let answer = ask(&mut socket, &request).await;
        assert_eq!(
            answer.pointer(pointer),
            Some(&expected),
            "{request}: {answer}"
        );
    }
}

/// A type: the maker, the model, the kind, each mode with its channels, and the place of the mode
/// that a new fixture gets.
type TypeRow = (
    &'static str,
    &'static str,
    &'static str,
    &'static [(&'static str, u16)],
    usize,
);

/// `Types` lists each type one time, by maker and model, with the first mode that has a dimmer and a
/// colour. The modes are those of the definitions, read by hand.
#[tokio::test]
async fn the_types_are_listed_with_the_mode_for_a_new_fixture() {
    const MIXER: &str = r#"<FixtureDefinition>
 <Manufacturer>Example</Manufacturer><Model>Mixer</Model><Type>Follow Spot</Type>
 <Channel Name="Dimmer" Preset="IntensityMasterDimmer"/>
 <Channel Name="Red" Preset="IntensityRed"/>
 <Channel Name="Cyan" Preset="IntensityCyan"/>
 <Channel Name="Magenta" Preset="IntensityMagenta"/>
 <Channel Name="Yellow" Preset="IntensityYellow"/>
 <Mode Name="Dimmer Red"><Channel Number="0">Dimmer</Channel><Channel Number="1">Red</Channel></Mode>
 <Mode Name="CMY"><Channel Number="0">Cyan</Channel><Channel Number="1">Magenta</Channel><Channel Number="2">Yellow</Channel></Mode>
 <Mode Name="Dimmer CM"><Channel Number="0">Dimmer</Channel><Channel Number="1">Cyan</Channel><Channel Number="2">Magenta</Channel></Mode>
 <Mode Name="Dimmer CMY"><Channel Number="0">Dimmer</Channel><Channel Number="1">Cyan</Channel><Channel Number="2">Magenta</Channel><Channel Number="3">Yellow</Channel></Mode>
</FixtureDefinition>"#;
    let folder = empty(&format!("types-{}", process::id()));
    let repository = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    // By the names of the copies the types have another order, and the Generic RGB is there twice.
    let files = [
        "crates/fixture-library/tests/definitions/XStatic-X-240Bar-RGB.qxf",
        "fixtures/qlcplus/Varytec/Varytec-Hero-Spot-60.qxf",
        "crates/rig/tests/definitions/Proel-Analogue-Dimmer-6Ch.qxf",
        "crates/fixture-library/tests/definitions/JB-Systems-Lounge-Laser-DMX.qxf",
        "crates/fixture-library/tests/definitions/Generic-Generic-RGBW.qxf",
        "crates/fixture-library/tests/definitions/Generic-Generic-RGB.qxf",
        "crates/fixture-library/tests/definitions/Generic-Generic-RGB.qxf",
        "crates/fixture-library/tests/definitions/Eurolite-LED-IP-PIX-Strobe-Frost.qxf",
        "crates/fixture-library/tests/definitions/American-DJ-Ultra-Bar-6.qxf",
    ];
    for (n, file) in files.iter().enumerate() {
        fs::copy(repository.join(file), folder.join(format!("{n}.qxf"))).unwrap();
    }
    fs::write(folder.join("mixer.qxf"), MIXER).unwrap();
    let rows: [TypeRow; 9] = [
        (
            "American DJ",
            "Ultra Bar 6",
            "LED Bar (Beams)",
            &[
                ("3 Channels mode", 3),
                ("5 Channels mode", 5),
                ("6 Channels mode", 6),
                ("7 Channels mode", 7),
                ("8 Channels mode", 8),
                ("9 Channels mode", 9),
                ("11 Channels mode", 11),
            ],
            1,
        ),
        // The modes 33 Channel and 32 Channel are refused, so they are in no list.
        (
            "Eurolite",
            "LED IP PIX Strobe Frost",
            "Color Changer",
            &[
                ("35 Channel", 35),
                ("26 Channel", 26),
                ("25 Channel", 25),
                ("19 Channel", 19),
                ("11 Channel", 11),
                ("7 Channel", 7),
            ],
            3,
        ),
        (
            "Example",
            "Mixer",
            "Follow Spot",
            &[
                ("Dimmer Red", 2),
                ("CMY", 3),
                ("Dimmer CM", 3),
                ("Dimmer CMY", 4),
            ],
            3,
        ),
        (
            "Generic",
            "Generic RGB",
            "Color Changer",
            &[
                ("RGB", 3),
                ("GRB", 3),
                ("BGR", 3),
                ("RGB Dimmer", 4),
                ("Dimmer RGB", 4),
            ],
            3,
        ),
        (
            "Generic",
            "Generic RGBW",
            "Color Changer",
            &[
                ("RGBW", 4),
                ("WRGB", 4),
                ("RGBW Dimmer", 5),
                ("WRGB Dimmer", 5),
                ("Dimmer RGBW", 5),
                ("Dimmer WRGB", 5),
            ],
            2,
        ),
        // No mode of the laser and of the dimmer has a colour.
        (
            "JB Systems",
            "Lounge Laser DMX",
            "Laser",
            &[("1-Channel", 1), ("7-Channel", 7)],
            0,
        ),
        (
            "Proel",
            "Analogue Dimmer 6Ch",
            "Dimmer",
            &[("6Ch Mode", 6), ("1Ch Group Mode", 1)],
            0,
        ),
        // The first mode has a dimmer and no colour, the second one has a colour wheel too.
        (
            "Varytec",
            "Hero Spot 60",
            "Moving Head",
            &[("8 Channel", 8), ("14 Channel", 14)],
            1,
        ),
        (
            "XStatic",
            "X-240Bar RGB",
            "LED Bar (Pixels)",
            &[
                ("2 Channel", 2),
                ("3 Channel", 3),
                ("4 Channel", 4),
                ("7 Channel", 7),
                ("14 Channel", 14),
                ("26 Channel", 26),
            ],
            2,
        ),
    ];
    let types: Vec<Value> = (rows.into_iter())
        .map(|(maker, model, kind, modes, mode)| {
            let modes: Vec<Value> = (modes.iter())
                .map(|(name, channels)| json!({"name": name, "channels": channels}))
                .collect();
            json!({"maker": maker, "model": model, "kind": kind, "modes": modes, "mode": mode})
        })
        .collect();

    let (_running, mut socket) = engine(&["--fixtures", folder.to_str().unwrap()]).await;
    // `Search` reads the same library: when it finds nothing after the answer, the library was not
    // read at the time of the answer.
    loop {
        let early = ask(&mut socket, &json!("Types")).await;
        let found = ask(&mut socket, &json!({"Search": {"text": "rgb"}})).await;
        if found["Found"]["fixtures"] != json!([]) {
            break;
        }
        assert_eq!(early, json!({"Types": {"types": []}}));
    }
    let answer = ask(&mut socket, &json!("Types")).await;
    assert_eq!(answer, json!({"Types": {"types": types}}));
}

/// A named pipe never ends while nobody writes to it: it is a failure, and the rest is read.
#[cfg(unix)]
#[tokio::test]
async fn a_named_pipe_is_a_failure_and_the_rest_is_read() {
    let folder = empty(&format!("pipe-{}", process::id()));
    let rgb = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../fixture-library/tests/definitions/Generic-Generic-RGB.qxf");
    fs::copy(rgb, folder.join("rgb.qxf")).unwrap();
    let made = Command::new("mkfifo")
        .arg(folder.join("pipe.qxf"))
        .status()
        .unwrap();
    assert!(made.success());
    let (_running, mut socket) = engine(&["--fixtures", folder.to_str().unwrap()]).await;
    let library = read(&mut socket).await;
    assert_eq!(library, json!({"Read": {"read": 1, "failed": 1}}));
    let failures = ask(&mut socket, &json!("Failures")).await;
    assert_eq!(
        failures,
        json!({"Failures": {"failures": [
            {"file": "pipe.qxf", "line": null, "why": "NotAFile"},
        ]}})
    );
}

/// Every client sees one library per frame: a subscriber and a client that asks see the
/// same one in each frame, also in the frame the library is read. The engine runs in
/// virtual time, so a frame comes only with a command. A frame has a second picture when
/// the library is read after its first one: the last picture of a frame is the one to
/// compare.
#[tokio::test]
async fn every_client_sees_the_same_library_in_the_same_frame() {
    let folder = folder("same-frame");
    let (running, mut subscriber) =
        engine(&["--clock", "virtual", "--fixtures", folder.to_str().unwrap()]).await;
    let (mut asker, _) = tokio_tungstenite::connect_async(format!("ws://{}/api", running.1))
        .await
        .unwrap();
    // The library of the last picture of each frame, as each client saw it. A reply that is
    // no picture, such as a health report, is none of them.
    let keep = |seen: &mut BTreeMap<u64, Value>, reply: &Value| {
        if let Some(picture) = reply.get("Picture").or_else(|| reply.get("Changed")) {
            seen.insert(
                picture["state"]["frame"].as_u64().unwrap(),
                picture["library"].clone(),
            );
        }
    };
    let mut subscribed = BTreeMap::new();
    let mut asked = BTreeMap::new();

    // The frame the library is read in: the engine time stands still, so it is one frame.
    subscriber
        .send(Message::text("\"Subscribe\""))
        .await
        .unwrap();
    while subscribed
        .last_key_value()
        .is_none_or(|(_, library)| *library == json!("Reading"))
    {
        keep(&mut subscribed, &next(&mut subscriber).await);
    }
    keep(&mut asked, &ask(&mut asker, &json!("Query")).await);
    assert_eq!(asked, subscribed);

    // Each command runs one engine frame, and both clients see it.
    for value in [255, 128, 0] {
        let set = json!({"Send": {"command": {"SetChannel": {
            "channel": {"universe": 1, "address": 1}, "value": value
        }}}});
        assert!(common::taken(&ask(&mut asker, &set).await));
        keep(&mut asked, &ask(&mut asker, &json!("Query")).await);
        let frame = *asked.last_key_value().unwrap().0;
        while !subscribed.contains_key(&frame) {
            keep(&mut subscribed, &next(&mut subscriber).await);
        }
    }
    assert_eq!(asked, subscribed);
}

/// The code of the test `every_client_sees_the_same_library_in_the_same_frame`, with no comment:
/// a comment that names a count is no count.
fn same_frame_test_code() -> String {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/library.rs");
    let code = code_without_comments(&fs::read_to_string(path).unwrap());
    let name = "every_client_sees_the_same_library_in_the_same_frame";
    let at = code
        .match_indices(&format!("fn {name}("))
        .map(|(at, _)| at)
        .next()
        .unwrap_or_else(|| panic!("tests/library.rs has the test {name}"));
    let line = code[..at].rfind('\n').map_or(0, |end| end + 1);
    let indent: String = code[line..at]
        .chars()
        .take_while(|c| c.is_whitespace())
        .collect();
    let end = code[at..].find(&format!("\n{indent}}}\n")).unwrap() + at;
    code[at..end + indent.len() + 3].to_string()
}

/// The code of a Rust source with no comment: a block comment and a line comment that
/// starts a line or follows a space are gone.
fn code_without_comments(source: &str) -> String {
    let (open, close) = (concat!("/", "*"), concat!("*", "/"));
    let mut kept = String::new();
    let mut rest = source;
    while let Some(from) = rest.find(open) {
        let Some(length) = rest[from + open.len()..].find(close) else {
            break;
        };
        kept.push_str(&rest[..from]);
        rest = &rest[from + open.len() + length + close.len()..];
    }
    kept.push_str(rest);
    let marker = concat!("/", "/");
    let before_comment = |line: &str| -> String {
        if line.starts_with(marker) {
            return String::new();
        }
        for (at, c) in line.char_indices() {
            let end = at + c.len_utf8();
            if c.is_whitespace() && line[end..].starts_with(marker) {
                return line[..end].to_string();
            }
        }
        line.to_string()
    };
    kept.split('\n')
        .map(before_comment)
        .collect::<Vec<_>>()
        .join("\n")
}

fn is_word(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

/// True when `text` has `word` with no word character before it or after it.
fn has_word(text: &str, word: &str) -> bool {
    text.match_indices(word).any(|(at, _)| {
        (at == 0 || !is_word(text.as_bytes()[at - 1]))
            && text
                .as_bytes()
                .get(at + word.len())
                .is_none_or(|byte| !is_word(*byte))
    })
}

/// The text from `at`, with its leading space cut.
fn after_space(text: &str, at: usize) -> &str {
    text[at..].trim_start()
}

/// The text after each comparison sign `<` or `>` that is no part of `=>` or `->`, with an `=` and the space cut.
fn after_comparisons(code: &str) -> Vec<&str> {
    let bytes = code.as_bytes();
    (0..bytes.len())
        .filter(|&at| matches!(bytes[at], b'<' | b'>'))
        .filter(|&at| at == 0 || !matches!(bytes[at - 1], b'=' | b'-'))
        .map(|at| after_space(code, at + 1 + usize::from(bytes.get(at + 1) == Some(&b'='))))
        .collect()
}

/// A number that no requirement gives: a loop from 0 to a number (the copies of the
/// definitions), and a count compared with 5 or 200, or with a digit after `.count()`.
fn fixed_number(body: &str) -> Option<&str> {
    let from_zero = body.match_indices("0..").find(|(at, _)| {
        let rest = body[at + 3..].strip_prefix('=').unwrap_or(&body[at + 3..]);
        (*at == 0 || !is_word(body.as_bytes()[at - 1]))
            && rest.trim_start().starts_with(|c: char| c.is_ascii_digit())
    });
    let counted = body.match_indices(".count()").find(|(at, text)| {
        let rest = after_space(body, at + text.len());
        let rest = rest
            .strip_prefix(['<', '>'])
            .map(|rest| rest.strip_prefix('=').unwrap_or(rest));
        rest.is_some_and(|rest| rest.trim_start().starts_with(|c: char| c.is_ascii_digit()))
    });
    let compared = after_comparisons(body).into_iter().find(|rest| {
        ["5", "200"].iter().any(|number| {
            rest.strip_prefix(number)
                .is_some_and(|tail| tail.bytes().next().is_none_or(|byte| !is_word(byte)))
        })
    });
    from_zero
        .map(|(at, _)| &body[at..])
        .or(counted.map(|(at, _)| &body[at..]))
        .or(compared)
}

/// True when the code finds the first picture of a frame: a search from the start with the word `frame` in its test.
fn picks_the_first_picture(code: &str) -> bool {
    code.match_indices(".iter()").any(|(at, text)| {
        let search = || -> Option<bool> {
            let rest = after_space(code, at + text.len()).strip_prefix('.')?;
            let rest = rest
                .strip_prefix("find")
                .or_else(|| rest.strip_prefix("position"))?;
            let rest = rest.strip_prefix('(')?.trim_start().strip_prefix('|')?;
            let rest = rest[rest.find(['|', '\n'])?..].strip_prefix('|')?;
            Some(has_word(
                &rest[..rest.find([')', '\n']).unwrap_or(rest.len())],
                "frame",
            ))
        };
        search() == Some(true)
    })
}

/// True when the code finds the last picture of a frame: a search from the end, the last item, or a map that a later picture replaces.
fn picks_the_last_picture(code: &str) -> bool {
    [".rfind(", ".rev()", ".last()", ".insert(", ".and_modify("]
        .iter()
        .any(|form| code.contains(form))
        || code.match_indices(".collect::<").any(|(at, text)| {
            let rest = after_space(code, at + text.len());
            rest.starts_with("BTreeMap") || rest.starts_with("HashMap")
        })
}

/// True when the code asserts that a client saw the picture `Reading`: an `assert!` with `.any(` and the word.
fn needs_the_picture_reading(code: &str) -> bool {
    code.match_indices("assert!(").any(|(at, text)| {
        let from = at + text.len();
        let end = code[from..]
            .find(';')
            .map_or(code.len(), |length| from + length);
        let statement = &code[from..end];
        statement
            .find(".any(")
            .is_some_and(|any| statement[any..].contains("\"Reading\""))
    })
}

/// The test of the same library in the same frame starts its engine with the virtual clock,
/// and it has no number that no requirement gives, such as the copies of the definitions
/// or a fixed count of pictures: the clock gives the frames.
#[test]
fn the_same_library_test_runs_on_the_virtual_clock_with_no_fixed_count() {
    let body = same_frame_test_code();
    let flag = concat!("\"--", "clock\"");
    let virtual_clock = body.match_indices(flag).any(|(at, _)| {
        body[at + flag.len()..]
            .trim_start()
            .strip_prefix(',')
            .is_some_and(|rest| rest.trim_start().starts_with("\"virtual\""))
    });
    assert!(
        virtual_clock,
        "the test starts the engine with --clock virtual"
    );
    assert_eq!(
        fixed_number(&body),
        None,
        "the test has a number that no requirement gives: the copies of the definitions, or a fixed count of pictures"
    );
}

/// The test of the same library in the same frame compares the last picture of each frame:
/// a frame can have a second picture. It does not assert that a client saw the picture
/// `Reading`, because the engine can read the folder before the client looks.
#[test]
fn the_same_library_test_compares_the_last_picture_of_each_frame() {
    let body = same_frame_test_code();
    assert!(
        !picks_the_first_picture(&body),
        "the test compares the first picture of a frame, and a frame can have a second one"
    );
    assert!(
        picks_the_last_picture(&body),
        "the test compares the last picture of each frame"
    );
    assert!(
        !needs_the_picture_reading(&body),
        "the test asserts that a client saw the picture Reading, and the folder can be read before the client looks"
    );
}

/// The Generic RGB definition, its maker and model replaced.
fn named(maker: &str, model: &str) -> String {
    let definitions =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixture-library/tests/definitions");
    fs::read_to_string(definitions.join("Generic-Generic-RGB.qxf"))
        .unwrap()
        .replace(
            "<Manufacturer>Generic</Manufacturer>",
            &format!("<Manufacturer>{maker}</Manufacturer>"),
        )
        .replace(
            "<Model>Generic RGB</Model>",
            &format!("<Model>{model}</Model>"),
        )
}

/// A file of `size` bytes.
fn sized(file: &Path, size: usize) {
    let file = fs::File::create(file).unwrap();
    file.set_len(u64::try_from(size).unwrap()).unwrap();
}

/// A row of the failure table: the row, the folder's files, the state, the Failures rows.
type Shelved = (&'static str, fn(&Path), Value, Value);

/// Each `.qxf` file under the folder is read, or a Failures row says why (`wire::Why`).
#[cfg(unix)]
#[tokio::test]
async fn each_file_is_read_or_a_failure_says_why() {
    use std::os::unix::fs::{PermissionsExt, symlink};
    let failed =
        |file: &str, line: Option<u32>, why: Value| json!({"file": file, "line": line, "why": why});
    let too_large = |bytes: usize| {
        let most = fixture_library::MOST_BYTES;
        json!({"Definition": {"problem": {"TooLarge": {"bytes": bytes, "most": most}}}})
    };
    let most = fixture_library::MOST_BYTES;
    let cases: [Shelved; 7] = [
        (
            "empty",
            |_| {},
            json!({"Read": {"read": 0, "failed": 0}}),
            json!([]),
        ),
        (
            "in a maker folder",
            |f| {
                fs::create_dir(f.join("Generic")).unwrap();
                fs::write(f.join("Generic/rgb.qxf"), named("Generic", "Generic RGB")).unwrap();
            },
            json!({"Read": {"read": 1, "failed": 0}}),
            json!([]),
        ),
        (
            "gone and broken",
            |f| {
                symlink(f.join("absent"), f.join("a.qxf")).unwrap();
                fs::write(f.join("b.qxf"), "<FixtureDefinition>").unwrap();
            },
            json!({"Read": {"read": 0, "failed": 2}}),
            json!([
                failed("a.qxf", None, json!({"CannotRead": {"with": 2}})),
                failed(
                    "b.qxf",
                    Some(1),
                    json!({"Definition": {"problem": {"NotXml": "the root node was opened but never closed"}}})
                ),
            ]),
        ),
        (
            "a folder that cannot be listed",
            |f| {
                fs::create_dir(f.join("Locked")).unwrap();
                fs::set_permissions(f.join("Locked"), fs::Permissions::from_mode(0o000)).unwrap();
            },
            json!({"Read": {"read": 0, "failed": 1}}),
            json!([failed("Locked", None, json!({"CannotRead": {"with": 13}}))]),
        ),
        (
            "the same maker and model twice",
            |f| {
                fs::write(f.join("a.qxf"), named("Generic", "Generic RGB")).unwrap();
                fs::write(f.join("b.qxf"), named("Generic", "Generic RGB")).unwrap();
                fs::create_dir(f.join("Other")).unwrap();
                fs::write(f.join("Other/rgb.qxf"), named("Other", "Generic RGB")).unwrap();
            },
            json!({"Read": {"read": 2, "failed": 1}}),
            json!([failed(
                "b.qxf",
                None,
                json!({"SameModelAs": {"file": "a.qxf"}})
            )]),
        ),
        (
            "names of the most bytes a client may send",
            |f| {
                let most = "a".repeat(engine_core::Text::MOST);
                let over = "a".repeat(engine_core::Text::MOST + 1);
                fs::write(f.join("most.qxf"), named(&most, &most)).unwrap();
                fs::write(f.join("model.qxf"), named("Generic", &over)).unwrap();
                fs::write(f.join("maker.qxf"), named(&over, "Generic RGB")).unwrap();
            },
            json!({"Read": {"read": 1, "failed": 2}}),
            json!([
                failed("maker.qxf", None, json!({"TooLong": {"what": "Maker"}})),
                failed("model.qxf", None, json!({"TooLong": {"what": "Model"}})),
            ]),
        ),
        (
            "files of the most bytes a definition may have",
            |f| {
                let most = fixture_library::MOST_BYTES;
                let text = named("Generic", "Generic RGB");
                let padded = format!("{text}{}", " ".repeat(most - text.len()));
                fs::write(f.join("most.qxf"), padded).unwrap();
                sized(&f.join("over.qxf"), most + 1);
                sized(&f.join("twice.qxf"), 2 * most);
            },
            json!({"Read": {"read": 1, "failed": 2}}),
            json!([
                failed("over.qxf", None, too_large(most + 1)),
                failed("twice.qxf", None, too_large(2 * most)),
            ]),
        ),
    ];
    for (i, (row, files, state, failures)) in cases.into_iter().enumerate() {
        let folder = empty(&format!("why-{}-{i}", process::id()));
        files(&folder);
        let (_running, mut socket) = engine(&["--fixtures", folder.to_str().unwrap()]).await;
        assert_eq!(read(&mut socket).await, state, "{row}");
        let answer = ask(&mut socket, &json!("Failures")).await;
        assert_eq!(answer["Failures"]["failures"], failures, "{row}");
        let locked = folder.join("Locked");
        if locked.is_dir() {
            fs::set_permissions(locked, fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
}
