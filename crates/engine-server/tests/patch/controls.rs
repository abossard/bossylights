//! `Controls` on a real engine (#396): what the app asks, what the engine answers, and a
//! channel named in the answer driving its byte on the wire.

use super::common::{self, Heard, Socket, advance, answer, command, connect, record, send, taken};
use super::ddp::{Desk, raw};
use super::{open_virtual, patch_once_read};
use engine::Open;
use engine_core::Universes;
use engine_server::Virtual;
use fixture_library::Kind;
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The channel of the control labelled `label` in the fixture's own cell.
fn channel_of(controls: &Value, label: &str) -> Value {
    controls["Controls"]["cells"][0]["controls"]
        .as_array()
        .unwrap()
        .iter()
        .find_map(|control| {
            let level = &control["Level"];
            (level["label"] == label).then(|| level["value"]["Byte"]["channel"].clone())
        })
        .unwrap_or_else(|| panic!("{label} in {controls}"))
}

/// Expected answers: the request table of `docs/history/process/plans/396.md` and the Eurolite's DMX chart
/// (`7 Channel`: Frost is channel 7).
#[tokio::test]
async fn the_engine_answers_the_controls_of_a_patched_fixture_and_its_channel_drives_dmx() {
    let mut desk = Desk::patch(
        "../../fixtures/qlcplus/Eurolite",
        "Frost",
        "Eurolite",
        "LED IP PIX Strobe Frost",
        "7 Channel",
    )
    .await;
    let socket = &mut desk.socket;
    // Controls reads the newest picture, as Query does: ask once a picture shows the fixture
    for poll in 0.. {
        assert!(poll < 1000, "no picture shows fixture 1");
        send(socket, &json!("Query")).await;
        let picture = answer(socket).await;
        if picture["Picture"]["patch"]
            .as_array()
            .is_some_and(|p| !p.is_empty())
        {
            break;
        }
    }
    for (request, reply) in [
        (
            json!({"Controls": {"fixture": 9}}),
            json!({"Refused": {"reason": "NotPatched"}}),
        ),
        (
            json!({"Controls": {"fixture": 1, "x": 1}}),
            json!({"Refused": {"reason": "NotACommand"}}),
        ),
        (
            json!({"Controls": {"fixture": "1"}}),
            json!({"Refused": {"reason": "NotACommand"}}),
        ),
    ] {
        send(socket, &request).await;
        assert_eq!(answer(socket).await, reply, "{request}");
    }
    send(socket, &json!({"Controls": {"fixture": 1}})).await;
    let controls = answer(socket).await;
    assert_eq!(controls["Controls"]["fixture"], 1, "{controls}");
    let frost = channel_of(&controls, "Frost");
    assert_eq!(frost, json!({"universe": 1, "address": 7}));

    let address = frost["address"].as_u64().unwrap() as usize;
    desk.send(raw(address, 200)).await;
    desk.expect(&[0, 0, 0, 0, 0, 0, 200]).await;
}

async fn patch(
    open: Open,
    folder: &str,
    maker: &str,
    model: &str,
    mode: &str,
    address: u16,
) -> (SocketAddr, Socket) {
    let (engine, sender, clock) = Virtual::start_with(Universes::ONE, open).unwrap();
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join(folder);
    let served = common::serve_virtual(engine, sender, clock, Some(folder)).await;
    let mut socket = connect(served).await;
    let patch = json!({"Patch": {
        "name": model, "maker": maker, "model": model, "mode": mode,
        "at": {"universe": 1, "address": address},
    }});
    assert_eq!(
        patch_once_read(&mut socket, &patch).await,
        json!({"Patched": {"fixture": 1}})
    );
    (served, socket)
}

async fn until_patched(socket: &mut Socket) {
    loop {
        send(socket, &json!("Query")).await;
        let reply = answer(socket).await;
        if reply["Picture"]["patch"][0]["fixture"] == 1 {
            return;
        }
    }
}

async fn read_controls(socket: &mut Socket) -> Value {
    send(socket, &json!({"Controls": {"fixture": 1}})).await;
    let reply = answer(socket).await;
    assert_eq!(reply["Controls"]["fixture"], 1, "{reply}");
    reply
}

fn channel_rule(reply: &Value, address: u16) -> &Value {
    let at = json!({"universe": 1, "address": address});
    reply["Controls"]["cells"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|cell| cell["channels"].as_array().unwrap())
        .find(|rule| rule["channel"] == at)
        .unwrap_or_else(|| panic!("no channel at {at} in {reply}"))
}

/// Require a new message since the previous observed value, not a match in old frames.
/// The engine runs more frames until the fake adapter has it.
async fn dmx_at_1(address: SocketAddr, heard: &Heard, after: usize, expected: [u8; 4]) -> usize {
    loop {
        let (count, seen) = {
            let frames = heard.lock().unwrap();
            (
                frames.len(),
                frames
                    .last()
                    .map(|frame| [frame[0], frame[1], frame[2], frame[3]]),
            )
        };
        if count > after && seen == Some(expected) {
            return count;
        }
        advance(address, 1).await;
    }
}

/// Expected answers: Who wins, rules 1 to 3, and Generic RGB in mode `Dimmer RGB`.
#[tokio::test]
async fn controls_reports_the_dimmer_rule_while_dmx_shows_which_cue_stack_wins() {
    let heard = Heard::default();
    let (served, mut socket) = patch(
        open_virtual(Some(Arc::clone(&heard))),
        "../fixture-library/tests/definitions",
        "Generic",
        "Generic RGB",
        "Dimmer RGB",
        1,
    )
    .await;
    assert_eq!(
        command(
            &mut socket,
            json!({"SetOutput": {
                "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
                "universes": {"first": 1, "count": 1}, "rate": null,
            }})
        )
        .await,
        "Accepted"
    );

    until_patched(&mut socket).await;
    let mut after = 0;
    for (stack, byte, out) in [(1, 192_u8, 192), (2, 64, 192)] {
        let level = json!({"SetIntensity": {"target": {"Fixture": {"fixture": 1}},
            "intensity": u16::from(byte) * 257}});
        let recorded = record(&mut socket, &[level]).await;
        // Record starts the cue stack: release it, then start it again
        let release = json!({"ReleaseHold": {"play": recorded["Started"]["play"]}});
        assert_eq!(
            command(&mut socket, release).await,
            "Accepted",
            "{recorded}"
        );
        let start = command(&mut socket, json!({"StartStack": {"stack": stack}})).await;
        assert!(start["Started"]["play"].is_object(), "{start}");
        after = dmx_at_1(served, &heard, after, [out, 0, 0, 0]).await;
    }

    let reply = read_controls(&mut socket).await;
    for (address, function, expected) in [
        (1, "Dimmer", "Highest"),
        (2, "Red", "Latest"),
        (3, "Green", "Latest"),
        (4, "Blue", "Latest"),
    ] {
        let rule = channel_rule(&reply, address);
        assert_eq!(rule["function"], function, "channel 1:{address}");
        assert_eq!(rule["ties"], expected, "{function} at 1:{address}");
    }
    send(&mut socket, &json!({"Controls": {"fixture": 9}})).await;
    assert_eq!(
        answer(&mut socket).await,
        json!({"Refused": {"reason": "NotPatched"}})
    );
}

/// Expected answers: Robe `1 - 27-Channel`, patched at 1:101, and Who wins, rules 1 to 3.
#[tokio::test]
async fn controls_reports_one_rule_for_both_dimmer_bytes_at_a_patch_offset() {
    let (_, mut socket) = patch(
        Box::new(outputs::open_virtual),
        "../rig/tests/definitions",
        "Robe",
        "ColorSpot 575 AT",
        "1 - 27-Channel",
        101,
    )
    .await;
    until_patched(&mut socket).await;
    let reply = read_controls(&mut socket).await;
    for (address, name, expected) in [
        (126, "Dimmer", "Highest"),
        (127, "Dimmer Fine", "Highest"),
        (118, "Frost", "Latest"),
        (119, "Frost Fine", "Latest"),
    ] {
        let rule = channel_rule(&reply, address);
        assert_eq!(rule["name"], name, "channel 1:{address}");
        assert_eq!(rule["ties"], expected, "{name} at 1:{address}");
    }
}

/// The repository: the owner's fixtures and the shipped library are under it.
fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// A folder of copies of `files` (from the repository) and of `written` (name, text).
fn definitions(files: &[&str], written: &[(String, String)]) -> tempfile::TempDir {
    let folder = tempfile::tempdir().unwrap();
    for file in files {
        let from = root().join(file);
        std::fs::copy(&from, folder.path().join(from.file_name().unwrap())).unwrap();
    }
    for (name, text) in written {
        std::fs::write(folder.path().join(name), text).unwrap();
    }
    folder
}

/// A desk of four universes that reads the definitions in `folder`.
async fn desk(folder: &Path) -> Socket {
    let (engine, sender, clock) =
        Virtual::start_with(Universes::new(4).unwrap(), Box::new(outputs::open_virtual)).unwrap();
    connect(common::serve_virtual(engine, sender, clock, Some(folder.to_path_buf())).await).await
}

/// A `Patch` of the mode `mode` of the definition `file` (from the repository), named `name`,
/// at universe 1 and `address`.
fn patch_of(file: &str, mode: &str, name: &str, address: u16) -> Value {
    let bytes = std::fs::read(root().join(file)).unwrap();
    let fixture = fixture_library::parse(file, &bytes).unwrap();
    json!({"Patch": {
        "name": name, "maker": fixture.maker, "model": fixture.model, "mode": mode,
        "at": {"universe": 1, "address": address}
    }})
}

/// Patches `patch` (a `Patch` or a `PatchStrip`), asks its `Controls` once the picture
/// shows it, then unpatches it. The answer.
async fn controls_of(socket: &mut Socket, patch: &Value) -> Value {
    patched_controls(socket, patch)
        .await
        .unwrap_or_else(|refused| panic!("{patch}: {refused}"))
}

/// As [`controls_of`], or the reply that refused the patch.
async fn patched_controls(socket: &mut Socket, patch: &Value) -> Result<Value, Value> {
    let reply = patch_once_read(socket, patch).await;
    let fixture = reply["Patched"]["fixture"].clone();
    if !fixture.is_u64() {
        return Err(reply);
    }
    let name = patch.as_object().unwrap().values().next().unwrap()["name"].clone();
    for poll in 0.. {
        assert!(poll < 1000, "no picture shows {name}");
        send(socket, &json!("Query")).await;
        let picture = answer(socket).await;
        let patched = picture["Picture"]["patch"].as_array().unwrap();
        if patched.iter().any(|f| f["name"] == name) {
            break;
        }
    }
    send(socket, &json!({"Controls": {"fixture": fixture}})).await;
    let controls = answer(socket).await;
    let unpatch = json!({"Unpatch": {"fixture": fixture}});
    assert!(taken(&command(socket, unpatch).await), "{name}");
    Ok(controls)
}

/// The channel `c` in short: its address, with its universe when that is not 1.
fn at(c: &Value) -> String {
    let (universe, address) = (&c["universe"], &c["address"]);
    if universe == 1 {
        address.to_string()
    } else {
        format!("{universe}.{address}")
    }
}

fn value(v: &Value) -> String {
    if let Some(byte) = v.get("Byte") {
        at(&byte["channel"])
    } else {
        format!("{}+{}", at(&v["Word"]["coarse"]), at(&v["Word"]["fine"]))
    }
}

/// An axis in short: `none` for one that the head does not have.
fn axis(a: &Value) -> String {
    if a.is_null() {
        return "none".to_string();
    }
    format!(
        "{} {}-{} beyond {}",
        value(&a["value"]),
        a["travel"]["low"],
        a["travel"]["high"],
        a["beyond"].as_array().unwrap().len()
    )
}

fn guard(control: &Value) -> &'static str {
    if control["guarded"] == true {
        " guarded"
    } else {
        ""
    }
}

/// The cells of a `Controls` answer.
fn cells(controls: &Value) -> &Vec<Value> {
    controls["Controls"]["cells"]
        .as_array()
        .unwrap_or_else(|| panic!("no cells: {controls}"))
}

/// One line per run of cells: who, count and stride, then each control in short.
fn lines(controls: &Value) -> Vec<String> {
    cells(controls)
        .iter()
        .map(|cell| {
            let who = cell["cell"]
                .as_u64()
                .map_or("own".into(), |c| format!("cell {c}"));
            let shown: Vec<String> = cell["controls"]
                .as_array()
                .unwrap()
                .iter()
                .map(|control| {
                    let (kind, c) = control.as_object().unwrap().iter().next().unwrap();
                    let label = c["label"].as_str().unwrap_or_default();
                    match kind.as_str() {
                        "Colour" => {
                            let parts: Vec<String> = (c["parts"].as_array().unwrap().iter())
                                .map(|p| {
                                    format!(
                                        "{} {}",
                                        p["label"].as_str().unwrap(),
                                        value(&p["value"])
                                    )
                                })
                                .collect();
                            format!("Colour [{}]", parts.join(", "))
                        }
                        "Position" => {
                            format!("Position pan {} tilt {}", axis(&c["pan"]), axis(&c["tilt"]))
                        }
                        "Choice" => format!(
                            "Choice {label} {} ({}){}",
                            value(&c["value"]),
                            c["choices"].as_array().unwrap().len(),
                            guard(c)
                        ),
                        "Level" => format!("Level {label} {}{}", value(&c["value"]), guard(c)),
                        other => panic!("a control {other}"),
                    }
                })
                .collect();
            format!(
                "{who} x{} /{}: {}",
                cell["count"],
                cell["stride"],
                shown.join("; ")
            )
        })
        .collect()
}

/// Expected answers: the maker's DMX charts, as the `.qxf` files in `fixtures/qlcplus` write
/// them.
#[tokio::test]
async fn the_controls_of_the_owners_fixtures_follow_their_charts() {
    let etc = "fixtures/qlcplus/ETC/ETC-s4-Lustr2.qxf";
    let eurolite = "fixtures/qlcplus/Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf";
    let hazer = "fixtures/qlcplus/Stairville/Stairville-Hz-200-DMX.qxf";
    let folder = definitions(&[etc, eurolite, hazer], &[]);
    let mut socket = desk(folder.path()).await;
    let cases: [(&str, &str, &[&str]); 3] = [
        (
            etc,
            "RGB Plus 7",
            // ten colour channels, more than a compound holds: a Level each (#393)
            &[
                "own x1 /0: Choice Fan Control 6 (2) guarded; Choice Plus 7 Control 8 (2); Level Red Additive XF 1; Level Green Additive XF 2; Level Blue Additive XF 3; Level No function 4; Level Strobe 5 guarded; Level No function (Plus 7) 7; Level Red 9; Level Green 10; Level Blue 11; Level Lime 12; Level Amber 13; Level Cyan 14; Level Indigo 15",
            ],
        ),
        (
            eurolite,
            "7 Channel",
            // both whites are colour parts (#393)
            &[
                "own x1 /0: Colour [Red 1, Green 2, Blue 3, Warm white 4, Cold white 5]; Choice Strobe 6 (2) guarded; Level Frost 7 guarded",
            ],
        ),
        (
            hazer,
            "Default",
            // each one range over every byte: faders
            &["own x1 /0: Level Haze 1 guarded; Level Fan Speed 2 guarded"],
        ),
    ];
    for (file, mode, expected) in cases {
        let controls = controls_of(&mut socket, &patch_of(file, mode, mode, 1)).await;
        assert_eq!(lines(&controls), expected, "{file} {mode}");
    }
}

/// Expected answers: the files' own channel lists and heads. Beam Ball tilt: positions up
/// to 191, endless rotation above (`rig/tests/mover_properties_to_bytes.rs`). Elation EVC
/// MH: 16-bit pan, tilt and focus, the fine byte of focus inside its choice.
#[tokio::test]
async fn positions_words_and_cells_keep_every_channel_once() {
    let ball = "fixtures/qlcplus/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf";
    let elation = "crates/fixture-library/tests/definitions/Elation-EVC-MH.qxf";
    let folder = definitions(&[ball, elation], &[]);
    let mut socket = desk(folder.path()).await;
    let cases: [(&str, &str, &[&str]); 2] = [
        (
            ball,
            "15-Channel",
            &[
                "own x1 /0: Position pan 1 0-255 beyond 0 tilt 2 0-191 beyond 3; Choice Strobe 5 (2) guarded; Choice Scenes/Programmes 14 (18) guarded; Choice Microphone Sensitivity 15 (1) guarded; Level Pan/Tilt Speed 3; Level Master Dimmer 4",
                // the names differ: two rows, cell 1 never takes the names of cell 0
                "cell 0 x1 /0: Colour [Red Side A 6, Green Side A 7, Blue Side A 8, White Side A 9]",
                "cell 1 x1 /0: Colour [Red Side B 10, Green Side B 11, Blue Side B 12, White Side B 13]",
            ],
        ),
        (
            elation,
            "12-CH",
            &[
                "own x1 /0: Position pan 1+2 0-255 beyond 0 tilt 3+4 0-255 beyond 0; Colour [Warm White LED 7, Cool White LED 8]; Choice LED Color Temperature 6 (2); Choice Focus Coarse 10+11 (2); Choice Function 12 (6) guarded; Level Pan / Tilt Speed 5; Level Zoom 9",
            ],
        ),
    ];
    for (file, mode, expected) in cases {
        let controls = controls_of(&mut socket, &patch_of(file, mode, mode, 1)).await;
        assert_eq!(lines(&controls), expected, "{file} {mode}");
    }
}

/// A definition of maker A and model `model` with one mode M.
fn inline(model: &str, channels: &str, mode: &str) -> String {
    format!(
        "<FixtureDefinition><Manufacturer>A</Manufacturer><Model>{model}</Model><Type>Other</Type>{channels}<Mode Name=\"M\">{mode}</Mode></FixtureDefinition>"
    )
}

/// A `Patch` of the mode M of maker A and model `model` at address 1.
fn patch_inline(model: &str) -> Value {
    json!({"Patch": {
        "name": model, "maker": "A", "model": model, "mode": "M",
        "at": {"universe": 1, "address": 1}
    }})
}

/// Where a head starts, and whether its dimmer acts on its pan.
type Head = (u16, bool);

/// Heads of five channels at `starts`: pan and tilt with their fines, and a dimmer that acts
/// on the head's pan when `acts`. A gap between heads is a speed channel of the fixture's own.
fn movers(model: &str, heads: &[Head]) -> String {
    let names = ["Pan", "Pan fine", "Tilt", "Tilt fine", "Dimmer"];
    let end = heads.iter().map(|(start, _)| start + 5).max().unwrap_or(0);
    let mut mode = String::new();
    for number in 0..end {
        let head = heads
            .iter()
            .find(|(start, _)| (*start..start + 5).contains(&number));
        let (name, acts) = head.map_or(("Speed", String::new()), |(start, acts)| {
            let acts = if *acts && number == start + 4 {
                format!(" ActsOn=\"{start}\"")
            } else {
                String::new()
            };
            (names[usize::from(number - start)], acts)
        });
        mode += &format!("<Channel Number=\"{number}\"{acts}>{name}</Channel>");
    }
    for (start, _) in heads {
        let channels: String = (*start..start + 5)
            .map(|n| format!("<Channel>{n}</Channel>"))
            .collect();
        mode += &format!("<Head>{channels}</Head>");
    }
    inline(
        model,
        r#"<Channel Name="Pan" Preset="PositionPan"/><Channel Name="Pan fine" Preset="PositionPanFine"/>
        <Channel Name="Tilt" Preset="PositionTilt"/><Channel Name="Tilt fine" Preset="PositionTiltFine"/>
        <Channel Name="Dimmer" Preset="IntensityDimmer"/><Channel Name="Speed" Preset="SpeedPanTiltSlowFast"/>"#,
        &mode,
    )
}

/// Expected answers, hand-worked: heads of a moving bar join when everything but their
/// addresses is the same, 16-bit pan and tilt and what a channel acts on moved along.
#[tokio::test]
async fn heads_join_only_when_their_controls_and_rules_move_along() {
    let position = |pan: u16, tilt: u16| {
        format!(
            "Position pan {pan}+{} 0-255 beyond 0 tilt {tilt}+{} 0-255 beyond 0",
            pan + 1,
            tilt + 1
        )
    };
    let cases: [(&str, &[Head], Vec<String>); 3] = [
        (
            "two alike",
            &[(0, true), (5, true)],
            vec![format!("cell 0 x2 /5: {}; Level Dimmer 5", position(1, 3))],
        ),
        // the controls are the same, the rules are not: cell 1's dimmer acts on nothing
        (
            "rules differ",
            &[(0, true), (5, false)],
            vec![
                format!("cell 0 x1 /0: {}; Level Dimmer 5", position(1, 3)),
                format!("cell 1 x1 /0: {}; Level Dimmer 10", position(6, 8)),
            ],
        ),
        // cell 2 is 6 on from cell 1, not 5
        (
            "a gap",
            &[(0, true), (5, true), (11, true)],
            vec![
                "own x1 /0: Level Speed 11".to_string(),
                format!("cell 0 x2 /5: {}; Level Dimmer 5", position(1, 3)),
                format!("cell 2 x1 /0: {}; Level Dimmer 16", position(12, 14)),
            ],
        ),
    ];
    let written: Vec<(String, String)> = (cases.iter())
        .map(|(model, heads, _)| (format!("{model}.qxf"), movers(model, heads)))
        .collect();
    let folder = definitions(&[], &written);
    let mut socket = desk(folder.path()).await;
    for (model, heads, expected) in cases {
        let controls = controls_of(&mut socket, &patch_inline(model)).await;
        assert_eq!(lines(&controls), expected, "{heads:?}");
    }
}

/// Expected answers, hand-worked: a pan that spins below and above its positions keeps
/// them in `beyond`, never its travel; the degrees come from the file. A head with only a pan
/// or only a tilt has a position too.
#[tokio::test]
async fn an_axis_keeps_its_travel_the_ranges_beyond_and_the_files_degrees() {
    let spinner = inline(
        "Spinner",
        r#"<Channel Name="Pan"><Group Byte="0">Pan</Group>
          <Capability Min="0" Max="9">Stop</Capability>
          <Capability Min="10" Max="200">Manual position</Capability>
          <Capability Min="201" Max="255">Clockwise spin</Capability></Channel>
        <Channel Name="Tilt" Preset="PositionTilt"/>
        <Physical><Focus Type="Head" PanMax="360" TiltMax="270"/></Physical>"#,
        r#"<Channel Number="0">Pan</Channel><Channel Number="1">Tilt</Channel>"#,
    );
    // a head with only a tilt, and a bar with 1 pan for 2 heads that each tilt
    let axes = r#"<Channel Name="Pan" Preset="PositionPan"/>
        <Channel Name="Tilt" Preset="PositionTilt"/>
        <Channel Name="Tilt fine" Preset="PositionTiltFine"/>
        <Physical><Focus Type="Head" PanMax="360" TiltMax="185"/></Physical>"#;
    let tilter = inline(
        "Tilter",
        axes,
        r#"<Channel Number="0">Tilt</Channel><Channel Number="1">Tilt fine</Channel>"#,
    );
    let bar = inline(
        "Bar",
        axes,
        r#"<Channel Number="0">Pan</Channel><Channel Number="1">Tilt</Channel><Channel Number="2">Tilt</Channel>
        <Head><Channel>1</Channel></Head><Head><Channel>2</Channel></Head>"#,
    );
    let folder = definitions(
        &[],
        &[
            ("spinner.qxf".into(), spinner),
            ("tilter.qxf".into(), tilter),
            ("bar.qxf".into(), bar),
        ],
    );
    let mut socket = desk(folder.path()).await;
    let controls = controls_of(&mut socket, &patch_inline("Spinner")).await;
    assert_eq!(
        lines(&controls),
        ["own x1 /0: Position pan 1 10-200 beyond 2 tilt 2 0-255 beyond 0"]
    );
    let position = &cells(&controls)[0]["controls"][0]["Position"];
    let beyond: Vec<(&str, u64)> = (position["pan"]["beyond"].as_array().unwrap().iter())
        .map(|c| (c["label"].as_str().unwrap(), c["byte"].as_u64().unwrap()))
        .collect();
    assert_eq!(beyond, [("Stop", 4), ("Clockwise spin", 228)]);
    assert_eq!(position["degrees"], json!({"pan": 360, "tilt": 270}));
    let one_axis: [(&str, &[&str]); 2] = [
        (
            "Tilter",
            &["own x1 /0: Position pan none tilt 1+2 0-255 beyond 0"],
        ),
        (
            "Bar",
            &[
                "own x1 /0: Position pan 1 0-255 beyond 0 tilt none",
                "cell 0 x2 /1: Position pan none tilt 2 0-255 beyond 0",
            ],
        ),
    ];
    for (model, expected) in one_axis {
        let controls = controls_of(&mut socket, &patch_inline(model)).await;
        assert_eq!(lines(&controls), expected, "{model}");
    }
}

/// A choice in short: its label, its byte, its band and what it does.
type Choice = (String, u64, Value, Value);

/// Each choice of the control `label` in a `Controls` answer.
fn choices_of(controls: &Value, label: &str) -> Vec<Choice> {
    let choices = cells(controls)
        .iter()
        .flat_map(|cell| cell["controls"].as_array().unwrap())
        .find_map(|control| {
            let choice = control.get("Choice")?;
            (choice["label"] == label).then(|| choice["choices"].as_array().unwrap())
        })
        .unwrap_or_else(|| panic!("no choice {label}: {controls}"));
    (choices.iter())
        .map(|c| {
            let label = c["label"].as_str().unwrap().to_string();
            (
                label,
                c["byte"].as_u64().unwrap(),
                c["band"].clone(),
                c["does"].clone(),
            )
        })
        .collect()
}

fn row(label: &str, byte: u64, band: &str, does: &str) -> Choice {
    let json = |text: &str| serde_json::from_str(text).unwrap();
    (label.to_string(), byte, json(band), json(does))
}

const HERO: &str = "fixtures/qlcplus/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf";

/// Expected answers: the Varytec's colour wheel in its file (`Res1`, `Res2`), and a byte
/// in the middle of each range, rounded down (10 to 19 gives 14).
#[tokio::test]
async fn a_choice_says_what_it_does_and_picks_the_middle_of_its_range() {
    let white = r#"{"Colour":{"colour":{"red":255,"green":255,"blue":255}}}"#;
    let split = r#"{"Colours":{"first":{"red":255,"green":255,"blue":255},"second":{"red":255,"green":0,"blue":0}}}"#;
    let red = r#"{"Colour":{"colour":{"red":255,"green":0,"blue":0}}}"#;
    let shutter = inline(
        "Shutter",
        r#"<Channel Name="Shutter"><Group Byte="0">Shutter</Group>
          <Capability Min="0" Max="9" Preset="ShutterClose">Closed</Capability>
          <Capability Min="10" Max="19" Preset="ShutterOpen">Open</Capability>
          <Capability Min="20" Max="255">Other</Capability></Channel>"#,
        r#"<Channel Number="0">Shutter</Channel>"#,
    );
    let folder = definitions(&[HERO], &[("shutter.qxf".into(), shutter)]);
    let mut socket = desk(folder.path()).await;
    let hero = controls_of(&mut socket, &patch_of(HERO, "16 Channel", "Hero", 1)).await;
    assert_eq!(
        choices_of(&hero, "Color wheel")[..3],
        [
            row("White", 2, "null", white),
            row("White, red", 9, "null", split),
            row("Red", 18, "null", red)
        ]
    );
    let shutter = controls_of(&mut socket, &patch_inline("Shutter")).await;
    assert_eq!(
        choices_of(&shutter, "Shutter"),
        [
            row("Closed", 4, "null", r#""Closed""#),
            row("Open", 14, "null", r#""Open""#),
            row("Other", 137, "null", "null"),
        ]
    );
}

/// Expected answers: the files' capabilities. A range that sweeps keeps its limits and which
/// way it grows (a speed rising or falling); a step has no band.
#[tokio::test]
async fn a_choice_that_sweeps_keeps_its_band() {
    let shehds = "crates/fixture-library/tests/definitions/Shehds-LED-Spot-100W.qxf";
    let folder = definitions(&[HERO, shehds], &[]);
    let mut socket = desk(folder.path()).await;
    let hero = controls_of(&mut socket, &patch_of(HERO, "16 Channel", "Hero", 1)).await;
    let shehds = controls_of(&mut socket, &patch_of(shehds, "14 Channel", "Shehds", 1)).await;
    let up = r#"{"Goes":{"direction":"Up"}}"#;
    let cases = [
        (
            &hero,
            "Spot: Stroboscope",
            1,
            row(
                "Spot: Stroboscope, increasing speed",
                130,
                r#"{"low":10,"high":250,"sense":"Rising"}"#,
                &format!(r#"{{"Strobe":{{"pace":{up}}}}}"#),
            ),
        ),
        (
            &hero,
            "Gobo wheel",
            8,
            row(
                "Gobo 1 Shake",
                82,
                "null",
                r#"{"Gobo":{"picture":"ClayPaky/gobo00067.svg","shakes":true}}"#,
            ),
        ),
        (
            &hero,
            "Gobo rotation",
            3,
            row(
                "Gobo 2: Counter-clockwise rotation, speed decreasing",
                194,
                r#"{"low":134,"high":255,"sense":"Falling"}"#,
                r#"{"Rotation":{"turn":{"CounterClockwise":{"pace":{"Goes":{"direction":"Down"}}}}}}"#,
            ),
        ),
        (&shehds, "Prism", 0, row("Open", 4, "null", r#""PrismOff""#)),
        (
            &shehds,
            "Prism",
            1,
            row("Prism Insertion", 12, "null", r#"{"Prism":{"faces":6}}"#),
        ),
        (
            &shehds,
            "Prism",
            2,
            row(
                "Prism Rotation",
                135,
                r#"{"low":15,"high":255,"sense":"Rising"}"#,
                &format!(r#"{{"Rotation":{{"turn":{{"Clockwise":{{"pace":{up}}}}}}}}}"#),
            ),
        ),
    ];
    for (controls, label, index, expected) in cases {
        assert_eq!(
            choices_of(controls, label)[index],
            expected,
            "{label} {index}"
        );
    }
}

/// Every `.qxf` file under `folder`.
fn qxf_files(folder: &Path, files: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(folder).unwrap().flatten() {
        let path = entry.path();
        if path.is_dir() {
            qxf_files(&path, files);
        } else if path.extension().is_some_and(|e| e == "qxf") {
            files.push(path);
        }
    }
}

/// The channels of a control value, as (universe, address).
fn channels_of(value: &Value) -> Vec<(u64, u64)> {
    let numbers = |c: &Value| {
        (
            c["universe"].as_u64().unwrap(),
            c["address"].as_u64().unwrap(),
        )
    };
    match value.get("Byte") {
        Some(byte) => vec![numbers(&byte["channel"])],
        None => vec![
            numbers(&value["Word"]["coarse"]),
            numbers(&value["Word"]["fine"]),
        ],
    }
}

/// The values of a control.
fn values(control: &Value) -> Vec<&Value> {
    let (kind, c) = control.as_object().unwrap().iter().next().unwrap();
    match kind.as_str() {
        "Colour" => c["parts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| &p["value"])
            .collect(),
        "Position" => vec![&c["pan"]["value"], &c["tilt"]["value"]],
        _ => vec![&c["value"]],
    }
}

/// A property over every mode of the `.qxf` files in `paths`, each a file or a folder: each
/// channel is in exactly one control and has exactly one rule, in every cell of every run, and the
/// patch accepts each mode. The strobes and speeds for Beam have no channel of a laser, and have each
/// strobe of a dimmer or a shutter whose label says that it goes from slow to fast. Gives the number
/// of files and of modes that it checks, and the number of files and of modes that the library of the
/// engine reads.
async fn sweep(paths: &[&str]) -> ((usize, usize), (usize, usize)) {
    let mut files = Vec::new();
    for path in paths {
        let path = root().join(path);
        if path.is_dir() {
            qxf_files(&path, &mut files);
        } else {
            files.push(path);
        }
    }
    // `definitions` keeps one file for each file name, so the sweep does the same
    files.sort_by_key(|file| file.file_name().map(ToOwned::to_owned));
    files.dedup_by_key(|file| file.file_name().map(ToOwned::to_owned));
    let names: Vec<String> = (files.iter())
        .map(|file| file.strip_prefix(root()).unwrap().display().to_string())
        .collect();
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    let folder = definitions(&names, &[]);
    let mut socket = desk(folder.path()).await;
    let (mut checked, mut read) = ((0, 0), (0, 0));
    let mut faults = Vec::new();
    for file in &names {
        let bytes = std::fs::read(root().join(file)).unwrap();
        let Ok(fixture) = fixture_library::parse(file, &bytes) else {
            continue;
        };
        checked.0 += 1;
        for mode in &fixture.modes {
            let what = format!("{file} {}", mode.name);
            let patch = patch_of(file, &mode.name, &what, 1);
            let controls = (patched_controls(&mut socket, &patch).await)
                .unwrap_or_else(|reply| panic!("the patch refuses {what}: {reply}"));
            let mut all = Vec::new();
            for cell in cells(&controls) {
                let mut ruled: Vec<_> = (cell["channels"].as_array().unwrap().iter())
                    .flat_map(|rule| channels_of(&json!({"Byte": {"channel": rule["channel"]}})))
                    .collect();
                let mut controlled: Vec<_> = (cell["controls"].as_array().unwrap().iter())
                    .flat_map(values)
                    .flat_map(channels_of)
                    .collect();
                ruled.sort_unstable();
                controlled.sort_unstable();
                assert_eq!(controlled, ruled, "{what}, cell {}", cell["cell"]);
                let (count, stride) = (
                    cell["count"].as_u64().unwrap(),
                    cell["stride"].as_u64().unwrap(),
                );
                for k in 0..count {
                    all.extend(ruled.iter().map(|(u, a)| (*u, a + k * stride)));
                }
            }
            all.sort_unstable();
            all.dedup();
            assert_eq!(all.len(), mode.channels.len(), "{what}");
            let speeds = controls["Controls"]["speeds"].as_array().unwrap();
            for (channel, number) in mode.channels.iter().zip(1..) {
                let faders: Vec<&str> = (speeds.iter())
                    .filter(|speed| speed["channel"] == number)
                    .flat_map(|speed| speed["faders"].as_array().unwrap())
                    .map(|fader| fader["label"].as_str().unwrap())
                    .collect();
                let name = channel.name.to_ascii_lowercase();
                if fixture.kind == Kind::Laser || name.split(' ').any(|word| word == "laser") {
                    if !faders.is_empty() {
                        faults.push(format!("{what}: the laser {name} has {faders:?}"));
                    }
                    continue;
                }
                let gates = ["Intensity", "Shutter"];
                if !(channel.declared.group.as_deref()).is_some_and(|group| gates.contains(&group))
                {
                    continue;
                }
                for range in &channel.ranges {
                    let label = range.label.to_ascii_lowercase().replace("->", "to");
                    let goes = ["slow to fast", "fast to slow"];
                    if label.contains("strob")
                        && goes.iter().any(|goes| label.contains(goes))
                        && !faders.contains(&range.label.as_str())
                    {
                        faults.push(format!("{what}: {name} has no {:?}", range.label));
                    }
                }
            }
            checked.1 += 1;
        }
        // The library has read the fixture by now: a patch waits for it
        let asked = json!({"Fixture": {"maker": fixture.maker, "model": fixture.model}});
        send(&mut socket, &asked).await;
        let modes = answer(&mut socket).await["Fixture"]["modes"].clone();
        read.1 += modes
            .as_array()
            .unwrap_or_else(|| panic!("{file}: {modes}"))
            .len();
    }
    assert!(faults.is_empty(), "{}", faults.join("\n"));
    send(&mut socket, &json!("Query")).await;
    let library = answer(&mut socket).await["Picture"]["library"].clone();
    read.0 = usize::try_from(
        library["Read"]["read"]
            .as_u64()
            .unwrap_or_else(|| panic!("{library}")),
    )
    .unwrap();
    (checked, read)
}

/// The sweep over the owner's fixtures, the library's test definitions, and types with a laser or
/// with a strobe on the channel that dims covers each file and each mode that the library of the
/// engine reads.
#[tokio::test]
async fn every_channel_of_every_mode_is_in_one_control_and_one_rule() {
    let paths = [
        "crates/fixture-library/tests/definitions",
        "fixtures/qlcplus/American_DJ/American-DJ-Starball-LED-DMX.qxf",
        "fixtures/qlcplus/Chauvet/Chauvet-GigBAR-2.qxf",
        "fixtures/qlcplus/Eurolite/Eurolite-TMH-155.qxf",
        "fixtures/qlcplus/JB_Systems/JB-Systems-Super-Solar-White.qxf",
        "fixtures/qlcplus/Varytec/Varytec-Easy-Move-LED-XS-Wash.qxf",
        "fixtures/qlcplus/Cameo/Cameo-Thunderwash-600-UV.qxf",
        "fixtures/qlcplus/Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf",
        "fixtures/qlcplus/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf",
        "fixtures/qlcplus/Stairville/Stairville-Hz-200-DMX.qxf",
        "fixtures/qlcplus/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf",
    ];
    let (checked, read) = sweep(&paths).await;
    assert_eq!(
        checked, read,
        "(files, modes) that the sweep checks, and that the library reads"
    );
    assert!(read.1 > 0, "the library reads no mode");
}
