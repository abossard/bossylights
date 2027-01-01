//! A show that is far larger than each number that the engine once allowed: it opens, it plays with
//! the correct DMX values, it is saved, and it opens and plays again. The load has a row for each
//! output.

#[path = "common/mod.rs"]
mod common;

use common::{FRAME_TIME, advance, answer, arrived, command, connect, send, taken, wait_for_saves};
use engine_core::Universes;
use engine_server::{Files, FxFolders, Sources, Virtual, show::Source};
use serde_json::{Value, json};
use std::net::{Ipv4Addr, SocketAddr};
use std::path::Path;

const FIXTURES: usize = 2_000;
const UNIVERSES: usize = 200;
/// The lights of the first cue. Each one has another value.
const VALUES: usize = 1_000;
const STACKS: usize = 500;
const CUES_OF_A_STACK: usize = 10;
/// The cue stacks that play at the same time.
const PLAYS: usize = 60;
const OUTPUTS: usize = 20;

/// Universe and address of the fixture `at`, counted from 0: a dimmer with 16 bits.
fn place(at: usize) -> (usize, usize) {
    (1 + at % UNIVERSES, 1 + 2 * (at / UNIVERSES))
}

/// The value of the fixture `at` in the first cue, in 1/100 percent.
fn value(at: usize) -> u32 {
    10 * (at as u32 + 1)
}

fn show() -> Value {
    let key = "Generic / Dimmer / 16 bit";
    let patch: Vec<_> = (0..FIXTURES)
        .map(|at| {
            let (universe, address) = place(at);
            json!({"fixture": at + 1, "name": format!("Dimmer {}", at + 1), "mode": key,
                "at": {"universe": universe, "address": address}, "first": at + 1})
        })
        .collect();
    let row = |fixture: usize, percent: Value| json!({"on": [{"kind": "Fixture", "id": fixture}], "what": {"Amount": {"of": "Intensity", "at": percent}}});
    let first: Vec<_> = (0..VALUES)
        .map(|at| row(at + 1, json!(f64::from(value(at)) / 100.0)))
        .collect();
    // the cues of the other cue stacks have 1 fixture each, after those of the first one
    let cues = (0..STACKS * CUES_OF_A_STACK)
        .map(|cue| {
            let stack = cue / CUES_OF_A_STACK;
            let rows = if cue == 0 {
                first.clone()
            } else {
                vec![row(VALUES + stack, json!(100))]
            };
            // the cues of cue stack 1 wait for Go
            let next = if stack == 0 { "Go" } else { "Hold" };
            json!({"id": cue + 1, "is": {"Cue": {"stack": stack + 1, "next": next, "values": {"rows": rows}}}})
        });
    let stacks = (1..=STACKS)
        .map(|stack| json!({"id": stack, "is": {"Stack": {"name": format!("Stack {stack}")}}}));
    let page = json!({"id": 1, "is": {"Page": {}}});
    let things: Vec<_> = stacks.chain(cues).chain([page]).collect();
    let channel = |name: &str, byte: &str| {
        json!({"name": name, "declared": {"preset": name}, "byte": byte, "default": 0,
            "direction": null, "ranges": []})
    };
    json!({"version": 2, "patch": patch, "things": things, "groups": [],
        "rules": {"other_end": "Reveal"},
        "modes": {key: {"maker": "Generic", "model": "Dimmer", "mode": {
            "name": "16 bit",
            "channels": [channel("IntensityDimmer", "Coarse"), channel("IntensityDimmerFine", "Fine")],
            "pixels": [], "layout": null, "degrees": null,
        }}},
    })
}

/// Opens the show `file` on a new engine in virtual time.
async fn open(file: &Path) -> SocketAddr {
    let (engine, sender, clock) = Virtual::start(Universes::ALL).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let files = Files {
        fixtures: None,
        show: Some(Source::File(file.to_owned())),
        song_data: None,
        musicky_setting: None,
        copies: None,
        fx_scripts: FxFolders::default(),
        engine_rules: None,
        session_logs: None,
        doctor: None,
    };
    let sources = Sources::default();
    tokio::spawn(engine_server::serve_with(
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
    address
}

/// The first cue gives each light its own value, and each other cue stack that plays gives full.
async fn plays(address: SocketAddr) -> Value {
    let mut socket = connect(address).await;
    for stack in 1..=PLAYS {
        let start = json!({"StartStack": {"stack": stack, "when": "Now", "at_once": true}});
        let reply = command(&mut socket, start).await;
        assert!(reply["Started"].is_object(), "cue stack {stack}: {reply}");
    }
    advance(address, 100).await;
    send(&mut socket, &json!("Query")).await;
    let mut picture = answer(&mut socket).await["Picture"].take();
    let word = |at: usize| {
        let (universe, address) = place(at);
        let row = &picture["frame"][universe - 1];
        [0, 1].map(|byte| row[address - 1 + byte].as_u64().unwrap() as u32)
    };
    for at in 0..FIXTURES {
        let wanted = match at {
            _ if at < VALUES => (value(at) * 65_535 + 5_000) / 10_000,
            _ if (1..PLAYS).contains(&(at + 1 - VALUES)) => 65_535,
            _ => 0,
        };
        let [coarse, fine] = word(at);
        let sent = 256 * coarse + fine;
        assert!(
            sent.abs_diff(wanted) <= 1,
            "light {}: {sent}, not {wanted}",
            at + 1
        );
    }
    picture.take()
}

#[tokio::test]
async fn a_show_with_2000_fixtures_and_5000_cues_plays_and_is_saved() {
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("Large.bossylights");
    std::fs::write(&file, show().to_string()).unwrap();

    let address = open(&file).await;
    let picture = plays(address).await;
    let count = |picture: &Value, of: &str| picture[of].as_array().unwrap().len();
    assert_eq!(count(&picture, "patch"), FIXTURES);
    assert_eq!(count(&picture, "cues"), STACKS * CUES_OF_A_STACK);

    // more outputs than there were, a group with each fixture, and a universe with a high number
    let mut socket = connect(address).await;
    let devices: Vec<_> = (0..OUTPUTS)
        .map(|_| std::net::UdpSocket::bind("127.0.0.1:0").unwrap())
        .collect();
    for (at, device) in devices.iter().enumerate() {
        let to = device.local_addr().unwrap().to_string();
        let output = json!({"SetOutput": {"output": at + 1, "rate": null, "universes": [at + 1],
            "kind": {"Ddp": {"address": to, "color": "Rgb"}}}});
        assert!(
            taken(&command(&mut socket, output).await),
            "output {}",
            at + 1
        );
    }
    let members: Vec<_> = (1..=FIXTURES)
        .map(|fixture| json!({"Fixture": {"fixture": fixture}}))
        .collect();
    let group = json!({"SetGroup": {"name": "All", "members": members}});
    assert!(taken(&command(&mut socket, group).await));
    let far = json!({"SetChannel": {"channel": {"universe": 63_999, "address": 512}, "value": 91}});
    assert!(taken(&command(&mut socket, far).await));
    // the picture has the bytes of this universe, and nothing for each unused one before it
    advance(address, 100).await;
    send(&mut socket, &json!("Query")).await;
    let far = answer(&mut socket).await["Picture"].take();
    for rows in [&far["universes"], &far["frame"]] {
        assert_eq!(rows[63_998][511], 91);
        assert_eq!(rows[UNIVERSES], json!([]));
    }
    let gone = json!({"ReleaseChannel": {"channel": {"universe": 63_999, "address": 512}}});
    assert!(taken(&command(&mut socket, gone).await));
    advance(address, 100).await;
    for (at, device) in devices.iter().enumerate() {
        // the lights 1, 201, 401 of the universe, and so on
        let wanted: Vec<u8> = (0..5)
            .map(|row| (value(at + row * UNIVERSES) * 65_535 + 5_000) / 10_000)
            .map(|word| u8::try_from(word / 256).unwrap())
            .collect();
        let is_right = |packet: &Vec<u8>| {
            let bytes = packet.iter().skip(10).step_by(2).zip(&wanted);
            bytes.clone().count() == wanted.len()
                && bytes
                    .into_iter()
                    .all(|(byte, wanted)| byte.abs_diff(*wanted) <= 1)
        };
        while !arrived(device).iter().any(is_right) {
            advance(address, FRAME_TIME).await;
        }
    }
    wait_for_saves(&mut socket).await;
    // the load has a row for each output, with the frames that it sent
    send(&mut socket, &json!("Load")).await;
    let load = answer(&mut socket).await;
    let rows = load["Load"]["outputs"].as_array().unwrap();
    assert_eq!(rows.len(), OUTPUTS);
    assert!(
        rows.iter()
            .all(|row| row["lateness"]["count"].as_u64() > Some(0))
    );
    send(&mut socket, &json!("Stop")).await;

    let address = open(&file).await;
    let again = plays(address).await;
    assert_eq!(count(&again, "patch"), FIXTURES);
    assert_eq!(again["cues"], picture["cues"]);
    assert_eq!(count(&again, "groups"), 1);
    send(&mut connect(address).await, &json!("Stop")).await;
}
