//! `Controls` on a real engine (#396): what the app asks, what the engine answers, and a
//! channel named in the answer driving its byte on the wire.

use super::common::{
    self, ExclusiveDmx, HANG_GUARD, Heard, Socket, answer, command, connect, send, taken,
};
use super::ddp::{Desk, raw};
use super::patch_once_read;
use engine::{Engine, Open, Universes};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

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
        "../../research/rig-viz/fixtures/Eurolite",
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
) -> Socket {
    let (engine, sender) = Engine::start_with(Universes::ONE, open).unwrap();
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join(folder);
    let mut socket = connect(common::serve(engine, sender, Some(folder)).await).await;
    let patch = json!({"Patch": {
        "name": model, "maker": maker, "model": model, "mode": mode,
        "at": {"universe": 1, "address": address},
    }});
    assert_eq!(
        patch_once_read(&mut socket, &patch).await,
        json!({"Patched": {"fixture": 1}})
    );
    socket
}

async fn set_brightness(socket: &mut Socket, brightness: &str) {
    let rules =
        json!({"SetMixRules": {"rules": {"brightness": brightness, "other_end": "Reveal"}}});
    assert_eq!(command(socket, rules).await, "Accepted");
    until_brightness(socket, brightness).await;
}

async fn until_brightness(socket: &mut Socket, brightness: &str) {
    tokio::time::timeout(HANG_GUARD, async {
        loop {
            send(socket, &json!("Query")).await;
            let reply = answer(socket).await;
            let picture = &reply["Picture"];
            if picture["patch"][0]["fixture"] == 1
                && picture["state"]["rules"]["brightness"] == brightness
            {
                return;
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("hang: Query did not show fixture 1 with {brightness}"));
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
async fn dmx_at_1(heard: &Heard, after: usize, expected: [u8; 4]) -> usize {
    let started = Instant::now();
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
        assert!(
            started.elapsed() < HANG_GUARD, // guard
            "hang: expected DMX {expected:?} after message {after}; got {seen:?} at {count}"
        );
        tokio::time::sleep(Duration::from_millis(1)).await; // poll
    }
}

/// Expected answers: Who wins, rules 1 to 3, and Generic RGB in mode `Dimmer RGB`.
#[tokio::test]
async fn controls_reports_both_dimmer_rules_while_dmx_shows_which_look_wins() {
    let (open, dmx) = ExclusiveDmx::new();
    let mut socket = patch(
        open,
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

    until_brightness(&mut socket, "Latest").await;
    let mut after = 0;
    for (look, byte) in [(1, 192_u8), (2, 64)] {
        let put = json!({"PutStep": {"look": look, "name": format!("Dimmer {byte}"), "step": {
            "target": {"Fixture": {"fixture": 1}}, "values": {"intensity": u16::from(byte) * 257},
        }}});
        assert_eq!(command(&mut socket, put).await, "Accepted");
        let start = command(
            &mut socket,
            json!({"StartLook": {"look": look, "rank": "Show"}}),
        )
        .await;
        assert!(start["Started"]["play"].is_object(), "{start}");
        after = dmx_at_1(&dmx.heard, after, [byte, 0, 0, 0]).await;
    }

    for (brightness, bytes) in [("Highest", [192, 0, 0, 0]), ("Latest", [64, 0, 0, 0])] {
        set_brightness(&mut socket, brightness).await;
        after = dmx_at_1(&dmx.heard, after, bytes).await;
        eprintln!("Query: {brightness}; DMX slots 1 to 4: {bytes:?} (message {after})");
        let reply = read_controls(&mut socket).await;
        for (address, function, expected) in [
            (1, "Dimmer", brightness),
            (2, "Red", "Latest"),
            (3, "Green", "Latest"),
            (4, "Blue", "Latest"),
        ] {
            let rule = channel_rule(&reply, address);
            assert_eq!(rule["function"], function, "channel 1:{address}");
            assert_eq!(
                rule["ties"], expected,
                "{brightness}: {function} at 1:{address}"
            );
        }
        send(&mut socket, &json!({"Controls": {"fixture": 9}})).await;
        assert_eq!(
            answer(&mut socket).await,
            json!({"Refused": {"reason": "NotPatched"}})
        );
    }
}

/// Expected answers: Robe `1 - 27-Channel`, patched at 1:101, and Who wins, rules 1 to 3.
#[tokio::test]
async fn controls_reports_one_rule_for_both_dimmer_bytes_at_a_patch_offset() {
    let mut socket = patch(
        Box::new(outputs::open),
        "../rig/tests/definitions",
        "Robe",
        "ColorSpot 575 AT",
        "1 - 27-Channel",
        101,
    )
    .await;
    for brightness in ["Highest", "Latest"] {
        set_brightness(&mut socket, brightness).await;
        let reply = read_controls(&mut socket).await;
        for (address, name, expected) in [
            (126, "Dimmer", brightness),
            (127, "Dimmer Fine", brightness),
            (118, "Frost", "Latest"),
            (119, "Frost Fine", "Latest"),
        ] {
            let rule = channel_rule(&reply, address);
            assert_eq!(rule["name"], name, "channel 1:{address}");
            assert_eq!(
                rule["ties"], expected,
                "{brightness}: {name} at 1:{address}"
            );
        }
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
    let (engine, sender) = Engine::start(Universes::new(4).unwrap()).unwrap();
    connect(common::serve(engine, sender, Some(folder.to_path_buf())).await).await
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

fn axis(a: &Value) -> String {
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

/// Expected answers: the maker's DMX charts, as the `.qxf` files in
/// `research/rig-viz/fixtures` and `fixtures/qlcplus` write them.
#[tokio::test]
async fn the_controls_of_the_owners_fixtures_follow_their_charts() {
    let etc = "fixtures/qlcplus/ETC/ETC-s4-Lustr2.qxf";
    let eurolite = "research/rig-viz/fixtures/Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf";
    let hazer = "research/rig-viz/fixtures/Stairville/Stairville-Hz-200-DMX.qxf";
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

/// Expected answers, hand-worked: 170 pixels of 3 channels fill 510 of 512 addresses, and a
/// strip takes the channels that follow, over the end of a universe.
#[tokio::test]
async fn neighbours_that_differ_only_in_their_addresses_are_one_run_in_one_universe() {
    let folder = definitions(&[], &[]);
    let mut socket = desk(folder.path()).await;
    // a fixture over two universes needs one output that streams both
    let udp = tokio::net::UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let ddp = json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let output = json!({"SetOutput": {
        "output": 1, "kind": ddp, "universes": {"first": 1, "count": 2}, "rate": null
    }});
    assert!(taken(&command(&mut socket, output).await));
    let cases: [(u16, u16, &[&str]); 3] = [
        (170, 1, &["cell 0 x170 /3: Colour [Red 1, Green 2, Blue 3]"]),
        (
            200,
            1,
            &[
                "cell 0 x170 /3: Colour [Red 1, Green 2, Blue 3]",
                // a strip runs on over the end of a universe: pixel 170 is in both
                "cell 170 x1 /0: Colour [Red 511, Green 512, Blue 2.1]",
                "cell 171 x29 /3: Colour [Red 2.2, Green 2.3, Blue 2.4]",
            ],
        ),
        // from 508: pixel 1 runs over the end of universe 1, pixel 2 starts in universe 2
        (
            3,
            508,
            &[
                "cell 0 x1 /0: Colour [Red 508, Green 509, Blue 510]",
                "cell 1 x1 /0: Colour [Red 511, Green 512, Blue 2.1]",
                "cell 2 x1 /0: Colour [Red 2.2, Green 2.3, Blue 2.4]",
            ],
        ),
    ];
    for (pixels, address, expected) in cases {
        let strip = json!({"PatchStrip": {
            "name": format!("{pixels} at {address}"), "pixels": pixels, "color": "Rgb",
            "at": {"universe": 1, "address": address}
        }});
        let controls = controls_of(&mut socket, &strip).await;
        assert_eq!(lines(&controls), expected, "{pixels} at {address}");
    }
}

/// Expected answers: the files' own channel lists and heads. Beam Ball tilt: positions up
/// to 191, endless rotation above (`rig/tests/mover_properties_to_bytes.rs`). Elation EVC
/// MH: 16-bit pan, tilt and focus, the fine byte of focus inside its choice.
#[tokio::test]
async fn positions_words_and_cells_keep_every_channel_once() {
    let ball = "research/rig-viz/fixtures/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf";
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
/// them in `beyond`, never its travel; the degrees come from the file.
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
    let folder = definitions(&[], &[("spinner.qxf".into(), spinner)]);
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

const HERO: &str = "research/rig-viz/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf";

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

/// A property over every mode of the `.qxf` files under `folders`: each channel is in exactly
/// one control and has exactly one rule, in every cell of every run. Gives the number of files,
/// of modes and of modes that the patch refuses.
async fn sweep(folders: &[&str]) -> (usize, usize, usize) {
    let mut files = Vec::new();
    for folder in folders {
        qxf_files(&root().join(folder), &mut files);
    }
    let names: Vec<String> = (files.iter())
        .map(|file| file.strip_prefix(root()).unwrap().display().to_string())
        .collect();
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    let folder = definitions(&names, &[]);
    let mut socket = desk(folder.path()).await;
    let (mut modes, mut refused) = (0, 0);
    for file in &names {
        let bytes = std::fs::read(root().join(file)).unwrap();
        let Ok(fixture) = fixture_library::parse(file, &bytes) else {
            continue;
        };
        for mode in &fixture.modes {
            let what = format!("{file} {}", mode.name);
            let patch = patch_of(file, &mode.name, &what, 1);
            let Ok(controls) = patched_controls(&mut socket, &patch).await else {
                refused += 1;
                continue;
            };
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
            modes += 1;
        }
    }
    (names.len(), modes, refused)
}

/// The sweep over the owner's fixtures and the library's test definitions.
#[tokio::test]
async fn every_channel_of_every_mode_is_in_one_control_and_one_rule() {
    let folders = [
        "crates/fixture-library/tests/definitions",
        "research/rig-viz/fixtures",
    ];
    let (_, modes, refused) = sweep(&folders).await;
    assert!(modes >= 59, "{modes} modes, {refused} refused");
}

/// The sweep over each shipped fixture file. Over the wire it takes some minutes.
#[tokio::test]
#[ignore = "an NFR test, some minutes: npm run test:nfr runs it"]
async fn every_channel_of_every_mode_of_the_shipped_library_is_in_one_control_and_one_rule() {
    let (files, modes, refused) = sweep(&["fixtures/qlcplus"]).await;
    assert!(
        files >= 1782 && modes > 1782,
        "{files} files, {modes} modes, {refused} refused"
    );
}
