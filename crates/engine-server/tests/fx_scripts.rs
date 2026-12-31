//! The FX scripts at the public API of the engine process: the request `FxScripts` reads the
//! shipped folder (`--fx-scripts`) and the folder of the operator (`--own-fx-scripts`) at each
//! request, and answers each script with its file and its name, and each broken file with its
//! path and the reason. A file of the operator replaces the shipped file with the same name, so
//! he can add a script and change one with no build and no restart. The library comes only from
//! the shipped folder. The preview of an FX shows what its script draws, or why it draws nothing.

use engine_core::{FxScript, Text};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::fs;
use std::io::{BufRead, BufReader};
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::LazyLock;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// An engine process, killed when the test ends however it ends.
struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Starts an engine that reads the FX scripts of `folders`, each with its flag, and connects
/// once it listens.
async fn engine(folders: &[(&str, &PathBuf)]) -> (Running, Socket) {
    let mut command = Command::new(env!("CARGO_BIN_EXE_bossylights-engine"));
    command.args([
        "--listen",
        "127.0.0.1:0",
        "--os2l",
        "127.0.0.1:0",
        "--os2l-name",
        &format!("Bossylights test {} FX scripts", std::process::id()),
    ]);
    for (flag, folder) in folders {
        command.arg(flag).arg(folder);
    }
    let mut running = Running(command.stdout(Stdio::piped()).spawn().unwrap());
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

/// The next message of the engine.
async fn message(socket: &mut Socket) -> Value {
    let message = socket.next().await.unwrap().unwrap();
    serde_json::from_str(message.to_text().unwrap()).unwrap()
}

/// The next message after `request`.
async fn ask(socket: &mut Socket, request: Value) -> Value {
    socket
        .send(Message::text(request.to_string()))
        .await
        .unwrap();
    message(socket).await
}

/// Sends `request`, which the engine accepts, and waits for a light whose scripts with no good picture
/// are `scripts`. A script can wait first, and the first light can be the one from before the last edit.
async fn preview_with(socket: &mut Socket, request: Value, scripts: Value) -> Value {
    let mut next = ask(socket, request).await;
    loop {
        if next.get("Light").is_none() {
            assert!(next == "Accepted" || next == *MADE_NOTHING, "{next}");
        } else if next["Light"]["at"][0]["scripts"] == scripts {
            return next["Light"]["at"][0].clone();
        }
        next = message(socket).await;
    }
}

/// The answer to a `Change` that makes no thing.
static MADE_NOTHING: LazyLock<Value> = LazyLock::new(|| json!({"Made": {"made": []}}));

/// The light of the only cue of the show, when the picture has the cue.
async fn light_of_cue(socket: &mut Socket) -> Value {
    let mut light = Value::Null;
    while light.is_null() {
        let picture = ask(socket, json!("Query")).await;
        light = picture["Picture"]["cues"][0]["cue"].clone();
    }
    let fields = light.as_object_mut().unwrap();
    for own in ["fade_in", "hold", "note", "refers_to"] {
        fields.remove(own);
    }
    light
}

/// The request that gives the only cue of the show the light `light` with the script `file` on the group
/// `strip` as its only FX.
fn draws(light: &Value, file: &str) -> Value {
    let script = FxScript::first(Text::new(file).unwrap());
    let mut light = light.clone();
    light["fx"] = json!([
        {"group": "strip", "kind": {"Script": script}, "speed": 100, "size": 100},
    ]);
    let cue = json!({"kind": "Cue", "id": 1});
    json!({"Change": {"edits": [{"Set": {"of": cue, "to": {"light": light}}}]}})
}

/// The reply to the request `FxScripts`.
async fn reply(socket: &mut Socket) -> Value {
    ask(socket, json!("FxScripts")).await
}

/// The file and the name of each script, and the path and the reason of each failure.
async fn scripts(socket: &mut Socket) -> (Vec<(String, String)>, Vec<(PathBuf, Value)>) {
    let reply = reply(socket).await;
    let list = |key: &str| {
        reply["FxScripts"][key]
            .as_array()
            .unwrap_or_else(|| panic!("no {key} in {reply}"))
    };
    let text = |value: &Value| {
        value
            .as_str()
            .unwrap_or_else(|| panic!("no text in {reply}"))
            .to_string()
    };
    (
        list("scripts")
            .iter()
            .map(|one| (text(&one["file"]), text(&one["name"])))
            .collect(),
        list("failures")
            .iter()
            .map(|one| (text(&one["path"]).into(), one["why"].clone()))
            .collect(),
    )
}

/// A script of the operator with this name, which draws nothing.
fn script(name: &str) -> String {
    script_with(name, "")
}

/// The same, and `draws` fills its `cells`.
fn script_with(name: &str, draws: &str) -> String {
    format!(
        r#"(function () {{
    var algo = {{ apiVersion: 3, name: "{name}", usesAudio: false, acceptColors: 1, properties: [] }};
    algo.rgbMapStepCount = function () {{ return 1; }};
    algo.rgbMapSetColors = function () {{}};
    algo.rgbMap = function (width, height) {{
        var cells = new Float32Array(width * height * 3);
        {draws}
        return cells;
    }};
    return algo;
}})();"#
    )
}

/// The name of the script in `file`.
fn name<'a>(scripts: &'a [(String, String)], file: &str) -> Option<&'a str> {
    scripts
        .iter()
        .find(|(one, _)| one == file)
        .map(|(_, name)| name.as_str())
}

/// The kind of a reason, for which the UI has the words, and its detail: the message of the
/// JavaScript engine or the error number of the system.
fn reason(why: &Value) -> (String, String) {
    let Some((kind, detail)) = why.as_object().and_then(|one| one.iter().next()) else {
        return (why.as_str().unwrap().to_string(), String::new());
    };
    let detail = match detail.get("text") {
        Some(text) => text.as_str().unwrap().to_string(),
        None => detail["with"].to_string(),
    };
    (kind.clone(), detail)
}

#[tokio::test]
async fn each_request_reads_the_shipped_scripts_and_the_scripts_of_the_operator() {
    let shipped = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fx-scripts");
    let temporary = tempfile::tempdir().unwrap();
    let own: PathBuf = temporary.path().join("fx-scripts");
    fs::create_dir(&own).unwrap();
    let write = |file: &str, text: &str| fs::write(own.join(file), text).unwrap();
    write("operator.js", &script("Operator wave"));
    write("audiofire.js", &script("Operator fire"));
    // The library of the shipped folder stays: with this one no script loads.
    write(
        "hsvutil.js",
        "throw new Error('the library of the operator');",
    );
    write("notes.txt", "not a script");
    // A broken file takes the shipped script with its name out of the list.
    write("audiosoap.js", "var algo = {");
    write("contract.js", "(function () { return {}; })();");
    write("endless.js", "while (true) {}");
    fs::create_dir(own.join("folder.js")).unwrap();
    symlink("nowhere", own.join("gone.js")).unwrap();
    write("thrown.js", "throw new Error('no light');");
    // The file, the kind of the reason and the start of its detail, in the order of the names.
    let broken = [
        ("audiosoap.js", "Syntax", "SyntaxError"),
        ("contract.js", "Contract", "The script has no method"),
        ("endless.js", "Limit", ""),
        ("folder.js", "NotAFile", ""),
        ("gone.js", "CannotRead", "2"),
        ("thrown.js", "ThrownAtStart", "Error: no light"),
    ];

    let (_running, mut socket) =
        engine(&[("--fx-scripts", &shipped), ("--own-fx-scripts", &own)]).await;
    let (first, failures) = scripts(&mut socket).await;
    assert_eq!(
        first.len(),
        78,
        "70 less audiosoap.js, 8 shapes, and 1 new script"
    );
    assert!(first.is_sorted_by_key(|(file, _)| file), "{first:?}");
    assert_eq!(name(&first, "operator.js"), Some("Operator wave"));
    assert_eq!(name(&first, "audiofire.js"), Some("Operator fire"));
    assert_eq!(name(&first, "audiosoap.js"), None);
    assert_eq!(name(&first, "hsvutil.js"), None);
    assert_eq!(failures.len(), broken.len(), "{failures:?}");
    for ((path, why), (file, kind, start)) in failures.iter().zip(broken) {
        assert_eq!(*path, own.join(file), "the file of the operator");
        let (found, detail) = reason(why);
        assert_eq!(found, kind, "{file}: {why}");
        assert!(detail.starts_with(start), "{file}: {why}");
    }

    // What the controls of an FX need: how many colours the script takes, and its settings.
    let all = reply(&mut socket).await;
    let controls = |file: &str| {
        let all = all["FxScripts"]["scripts"].as_array().unwrap();
        let one = all.iter().find(|one| one["file"] == file).unwrap();
        let settings = one["properties"].as_array();
        let settings = settings.unwrap_or_else(|| panic!("no properties in {one}"));
        let named = settings
            .iter()
            .map(|each| [each["name"].clone(), each["display"].clone()]);
        (one["colours"].clone(), named.take(2).collect::<Vec<_>>())
    };
    assert_eq!(controls("operator.js"), (json!(1), vec![]));
    let rainbow = ["Speed", "Frequency"].map(|name| [json!(format!("preset{name}")), json!(name)]);
    assert_eq!(controls("huerainbow.js"), (json!(0), rainbow.to_vec()));

    write("later.js", &script("Later wave"));
    let (second, _) = scripts(&mut socket).await;
    assert_eq!(second.len(), 79);
    assert_eq!(name(&second, "later.js"), Some("Later wave"));

    // The operator adds a script in the window: the engine stores it, also in place of his old one. It
    // stores no script that does not load, and none beside his folder.
    let escape = "../escape.js";
    for (file, text, stored, why) in [
        ("added.js", script("Added wave"), Some("Added wave"), None),
        ("later.js", script("Later still"), Some("Later still"), None),
        ("wrong.js", "var algo = {".to_string(), None, Some("Syntax")),
        ("notes.txt", script("Notes"), None, Some("NotAFile")),
        (escape, script("Escape"), None, Some("NotAFile")),
    ] {
        let before = fs::read_to_string(own.join(file)).ok();
        let request = json!({ "AddFxScript": { "file": file, "text": text } });
        let answer = ask(&mut socket, request).await;
        let failures = answer["FxScripts"]["failures"].as_array().unwrap();
        let failure = failures.iter().find(|one| one["path"] == file);
        assert_eq!(
            failure.map(|one| reason(&one["why"]).0).as_deref(),
            why,
            "{file}"
        );
        assert_eq!(name(&scripts(&mut socket).await.0, file), stored);
        let now = fs::read_to_string(own.join(file)).ok();
        assert_eq!(
            now,
            if stored.is_some() { Some(text) } else { before },
            "{file}"
        );
    }
}

/// The bytes of `GET /fx/<file>/film`, or `None` for status 404.
async fn film(socket: &Socket, file: &str) -> Option<Vec<u8>> {
    let MaybeTlsStream::Plain(stream) = socket.get_ref() else {
        panic!("the engine has no TLS");
    };
    let address = stream.peer_addr().unwrap();
    let mut stream = TcpStream::connect(address).await.unwrap();
    let request =
        format!("GET /fx/{file}/film HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n");
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut answer = Vec::new();
    stream.read_to_end(&mut answer).await.unwrap();
    let end = answer
        .windows(4)
        .position(|four| four == b"\r\n\r\n")
        .unwrap();
    let (head, body) = answer.split_at(end + 4);
    let head = String::from_utf8_lossy(head);
    if head.starts_with("HTTP/1.1 404") {
        return None;
    }
    assert!(head.starts_with("HTTP/1.1 200"), "{head}");
    Some(body.to_vec())
}

/// The library of FX shows what each script draws to an example of music.
#[tokio::test]
async fn the_film_of_a_script_moves_and_a_script_that_is_not_there_has_none() {
    let shipped = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fx-scripts");
    let (_running, socket) = engine(&[("--fx-scripts", &shipped)]).await;
    let fire = film(&socket, "audiofire.js").await.unwrap();
    let (size, pictures) = fire.split_at(3);
    assert_eq!(size, [24, 6, 15]);
    let mut pictures = pictures.chunks(24 * 6 * 3);
    assert_eq!(pictures.len(), 60);
    let first = pictures.next().unwrap();
    assert!(pictures.any(|picture| picture != first));
    assert_eq!(film(&socket, "no-such.js").await, None);
}

/// The library comes only from the shipped folder: the desk names it when it is not there, and
/// it never takes the file of the operator for it.
#[tokio::test]
async fn the_library_of_the_operator_is_never_the_library() {
    let temporary = tempfile::tempdir().unwrap();
    let folder = |name: &str| {
        let folder = temporary.path().join(name);
        fs::create_dir(&folder).unwrap();
        folder
    };
    let (shipped, own) = (folder("shipped"), folder("own"));
    let missing = temporary.path().join("missing");
    fs::write(own.join("operator.js"), script("Operator wave")).unwrap();
    fs::write(own.join("hsvutil.js"), "throw new Error('own library');").unwrap();
    let operator = vec![("operator.js".to_string(), "Operator wave".to_string())];
    let no_library = (
        shipped.join("hsvutil.js"),
        json!({"CannotRead": {"with": 2}}),
    );
    // The folders, the scripts and the failures. The order of the flags has no meaning.
    let cases = [
        (vec![("--own-fx-scripts", &own)], operator.clone(), vec![]),
        (
            vec![("--own-fx-scripts", &own), ("--fx-scripts", &shipped)],
            operator,
            vec![no_library],
        ),
        (vec![("--own-fx-scripts", &missing)], vec![], vec![]),
    ];
    for (folders, found, failures) in cases {
        let (_running, mut socket) = engine(&folders).await;
        assert_eq!(scripts(&mut socket).await, (found, failures));
    }
}

/// A client watches a cue whose script has no file: the heads are dark in the preview, and it says why.
/// Then the script gives 1 colour to each cell, and each head has this colour. The load says what the
/// previews do, and the session log has the way of the first light of the topic.
// proves: f-cue-stacks
#[tokio::test]
async fn the_preview_of_a_cue_shows_what_its_script_draws() {
    let own = tempfile::tempdir().unwrap();
    // the hue 0 with a saturation of 60% at full: green and blue have 40% of the red
    let cells =
        "for (var at = 0; at < cells.length; at += 3) { cells[at + 1] = 0.6; cells[at + 2] = 1; }";
    let source = script_with("One colour", cells);
    fs::write(own.path().join("one.js"), source).unwrap();
    let own = own.path().to_path_buf();
    let logs = tempfile::tempdir().unwrap();
    let folder = logs.path().to_path_buf();
    let (_running, mut socket) =
        engine(&[("--own-fx-scripts", &own), ("--session-logs", &folder)]).await;
    let s = &mut socket;
    let log = |choice: &str| json!({"SessionLog": {"Choice": choice}});
    assert_eq!(ask(s, log("Traces")).await, "Accepted");
    let load = ask(s, json!("Load")).await;
    let none = json!({"watched": 0, "round": null, "age": null, "no_answer": 0});
    assert_eq!(load["Load"]["previews"], none);
    for command in [
        json!({"PatchStrip": {
            "name": "Strip", "pixels": 3, "color": "Rgb", "at": {"universe": 1, "address": 1},
        }}),
        json!({"SetGroup": {"name": "strip", "members": [{"Fixture": {"fixture": 1}}]}}),
        json!({"SetProperty": {
            "target": {"Group": {"group": "strip"}}, "value": {"Intensity": 65535},
        }}),
        json!("Record"),
    ] {
        let reply = ask(s, json!({"Send": {"command": command}})).await;
        assert!(reply.get("Refused").is_none(), "{command}: {reply}");
    }
    let light = light_of_cue(s).await;
    assert_eq!(ask(s, draws(&light, "gone.js")).await, *MADE_NOTHING);

    let topic = json!({"id": 1, "light": {"Cue": {"stack": 1, "cue": 1}}, "at": {"After": [0]}});
    let watch = json!({"Watch": {"topics": [topic]}});
    let gone = json!({"Fault": {"CannotRead": {"with": null}}});
    let named = json!([{"stack": 1, "cue": 1, "at": 1, "shows": gone}]);
    let at = preview_with(s, watch, named).await;
    assert_eq!(at["fixtures"][0]["rgb"], json!(vec![0; 9]), "{at}");

    let at = preview_with(s, draws(&light, "one.js"), json!([])).await;
    let head = [255, 102, 102];
    assert_eq!(at["fixtures"][0]["rgb"], json!([head; 3].concat()), "{at}");

    let load = ask(s, json!("Load")).await;
    let previews = &load["Load"]["previews"];
    assert_eq!(previews["watched"], 1, "{load}");
    for part in ["round", "age"] {
        let count = previews[part]["count"].as_u64();
        assert!(count >= Some(2), "{part}: {load}");
    }
    // the file has each line when the engine accepted Off
    assert_eq!(ask(s, log("Off")).await, "Accepted");
    let file = fs::read_dir(logs.path()).unwrap().next().unwrap().unwrap();
    let text = fs::read_to_string(file.path()).unwrap();
    let lines = text.lines().map(|line| serde_json::from_str(line).unwrap());
    let ways: Vec<Value> = lines
        .filter_map(|line: Value| line.get("preview").cloned())
        .collect();
    let [way] = &ways[..] else {
        panic!("1 topic has 1 first light: {ways:?}");
    };
    let times = ["at", "begun", "made", "taken"].map(|time| way[time].as_u64().unwrap());
    assert!(times.is_sorted(), "{way}");
}

/// A script does not come back from its first picture, on the stage and in a preview. The operator corrects the
/// file: a new preview shows its colour, and so does the stage after the next press.
#[tokio::test]
async fn a_corrected_script_draws_after_one_that_does_not_answer() {
    let own = tempfile::tempdir().unwrap();
    let file = own.path().join("mine.js");
    // no limit of the engine stops this call of the language itself
    let endless = "var bytes = new Uint8Array(1);
        Object.defineProperty(bytes, 'length', { value: Number.MAX_SAFE_INTEGER });
        Array.prototype.fill.call(bytes, 0);";
    fs::write(&file, script_with("Mine", endless)).unwrap();
    let folder = own.path().to_path_buf();
    let (_running, mut socket) = engine(&[("--own-fx-scripts", &folder)]).await;
    let s = &mut socket;
    let send = |command: Value| json!({"Send": {"command": command}});
    for command in [
        json!({"PatchStrip": {
            "name": "Strip", "pixels": 1, "color": "Rgb", "at": {"universe": 1, "address": 1},
        }}),
        json!({"SetGroup": {"name": "strip", "members": [{"Fixture": {"fixture": 1}}]}}),
        json!({"SetProperty": {
            "target": {"Group": {"group": "strip"}}, "value": {"Intensity": 65535},
        }}),
        json!("Record"),
    ] {
        let reply = ask(s, send(command.clone())).await;
        assert!(reply.get("Refused").is_none(), "{command}: {reply}");
    }
    let light = light_of_cue(s).await;
    assert_eq!(ask(s, draws(&light, "mine.js")).await, *MADE_NOTHING);
    let watch = |id: u32| {
        let topic =
            json!({"id": id, "light": {"Cue": {"stack": 1, "cue": 1}}, "at": {"After": [0]}});
        json!({"Watch": {"topics": [topic]}})
    };
    let no_answer = json!([{"stack": 1, "cue": 1, "at": 1, "shows": "NoAnswer"}]);
    preview_with(s, watch(1), no_answer).await;

    let red = "cells[1] = 1; cells[2] = 1;";
    fs::write(&file, script_with("Mine", red)).unwrap();
    let at = preview_with(s, watch(2), json!([])).await;
    assert_eq!(at["fixtures"][0]["rgb"], json!([255, 0, 0]), "the preview");
    ask(s, json!({"Watch": {"topics": []}})).await;
    let started = ask(s, send(json!({"StartStack": {"stack": 1}}))).await;
    assert!(started.get("Refused").is_none(), "{started}");
    let mut on_stage = Value::Null;
    for _ in 0..2000 {
        on_stage = ask(s, json!("Lights")).await["Lights"]["fixtures"][0]["rgb"].take();
        if on_stage == json!([255, 0, 0]) {
            return;
        }
    }
    panic!("the stage shows {on_stage} after the press");
}
