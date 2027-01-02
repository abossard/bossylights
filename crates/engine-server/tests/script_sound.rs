//! The way of the sound to an FX script: the audio input of the engine, the analysis, the script, and the DMX
//! values of the fixture. The script gets the same levels as from the analysis alone, which the example `music`
//! of `fx-script` uses to measure each script. The preview of the FX moves with the same sound.

#[path = "common/mod.rs"]
mod common;
#[allow(dead_code, reason = "this test uses only a part of the sounds")]
#[path = "../../audio/tests/sounds/mod.rs"]
mod sounds;

use audio::{Analyser, HOP, Parameters, RATE};
use common::{advance, command, connect, post, send};
use engine_core::Universes;
use engine_server::{FxFolders, Virtual};
use serde_json::json;
use std::collections::BTreeSet;
use std::fs;
use std::net::UdpSocket;

/// The engine time of the first sample, in ms. The cue stack starts before it.
const SOUND: f64 = 500.0;

/// 3 pixels show the low, the mid and the high power.
const POWERS: &str = r#"(function () {
    var algo = { apiVersion: 3, name: "Powers", usesAudio: true, acceptColors: 1, properties: [] };
    algo.rgbMapStepCount = function () { return 1; };
    algo.rgbMapSetColors = function () {};
    algo.rgbMap = function (width, height, rgb, step, audio) {
        var cells = new Float32Array(width * height * 3);
        [audio.low, audio.mid, audio.high].forEach(function (power, at) { cells[at * 3 + 2] = power; });
        return cells;
    };
    return algo;
})();"#;

#[tokio::test]
async fn a_script_hears_the_levels_of_the_analysis_at_the_time_of_its_frame() {
    let own = tempfile::tempdir().unwrap();
    fs::write(own.path().join("powers.js"), POWERS).unwrap();
    let shipped = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fx-scripts");
    let folders = FxFolders {
        shipped: Some(shipped.into()),
        own: Some(own.path().into()),
    };
    let (engine, sender, clock) = Virtual::start(Universes::ONE).unwrap();
    let address = common::serve_scripts(engine, sender, clock, None, folders).await;
    let device = UdpSocket::bind("127.0.0.1:0").unwrap();
    let ddp = json!({"Ddp": {"address": device.local_addr().unwrap().to_string(), "color": "Rgb"}});
    let mut socket = connect(address).await;
    assert!(
        post(address, "/test/inputs", br#"["Mixer"]"#)
            .await
            .starts_with("HTTP/1.1 200")
    );
    for set in [
        json!({"PatchStrip": {
            "name": "Strip", "pixels": 3, "color": "Rgb", "at": {"universe": 1, "address": 1},
        }}),
        json!({"SetOutput": {"output": 1, "kind": ddp, "universes": [1], "rate": "60"}}),
        json!({"SetGroup": {"name": "strip", "members": [{"Fixture": {"fixture": 1}}]}}),
        json!({"SetProperty": {
            "target": {"Group": {"group": "strip"}}, "value": {"Intensity": 65535},
        }}),
        json!("Record"),
        json!({"SetAudioInput": {"input": "Mixer"}}),
    ] {
        let reply = command(&mut socket, set.clone()).await;
        assert!(reply.get("Refused").is_none(), "{set}: {reply}");
    }
    let fx = json!({"Own": {
        "layers": [{"key": 1, "draws": {"Script": "powers.js"}}], "drives": ["Colour"], "white": "Rgb",
    }});
    let on = json!([{"kind": "Group", "id": 1}]);
    let row = json!({"key": 1, "on": on, "fx": fx});
    let cue = json!({"kind": "Cue", "id": 1});
    send(
        &mut socket,
        &json!({"Change": {"edits": [{"Do": {"Give": {"to": cue, "values": {"fx": [row]}}}}]}}),
    )
    .await;
    let made = common::message(&mut socket).await;
    assert!(made.get("Made").is_some(), "{made}");
    let started = command(&mut socket, json!({"StartStack": {"stack": 1}})).await;
    assert!(started.get("Started").is_some(), "{started}");

    let sound = sounds::samples("house_128");
    let sent = post(
        address,
        &format!("/test/samples?time={SOUND}&input=1"),
        &sounds::bytes(&sound),
    )
    .await;
    assert!(sent.starts_with("HTTP/1.1 200"), "{sent}");
    let mut analyser = Analyser::new(Parameters::default());
    let blocks = sounds::blocks(&sound);
    let heard = blocks.iter().map(|block| analyser.push(block).powers);
    let expected: Vec<[u8; 3]> = heard
        .map(|powers| {
            [powers.low, powers.mid, powers.high].map(|power| (power * 255.0).round() as u8)
        })
        .collect();

    advance(address, 1000).await;
    common::arrived(&device);
    let times = advance(address, 4000).await["outputs"][0]["times"].take();
    let frames = common::arrived(&device);
    let times = times.as_array().unwrap();
    assert_eq!(frames.len(), times.len());
    let mut loudest = [0; 3];
    for (frame, time) in frames.iter().zip(times) {
        let time = time.as_f64().unwrap();
        // the blocks that ended by the time of the frame
        let ended = ((time - SOUND) * f64::from(RATE) / 1000.0 / HOP as f64 + 1e-6) as usize;
        let pixels: [u8; 3] = [0, 1, 2].map(|pixel| frame[10 + 3 * pixel]);
        let wanted = expected[ended - 1];
        let same = pixels
            .iter()
            .zip(wanted)
            .all(|(one, other)| one.abs_diff(other) <= 1);
        assert!(same, "at {time} ms: {pixels:?} and not {wanted:?}");
        loudest = [0, 1, 2].map(|at| loudest[at].max(wanted[at]));
    }
    assert!(
        loudest.iter().all(|power| *power > 50),
        "the sound has each power: {loudest:?}"
    );

    // while the show stays the same, each frame has another light for the preview
    let of = json!({"Values": {"fx": [{"on": on, "fx": fx}]}});
    let topic = json!({"id": 1, "light": of, "at": "Now"});
    send(&mut socket, &json!({"Watch": {"topics": [topic]}})).await;
    let mut lights = BTreeSet::new();
    while lights.len() < 10 {
        let next = common::message(&mut socket).await;
        assert!(next.get("Refused").is_none(), "{next}");
        if let Some(light) = next.get("Light") {
            lights.insert(light["at"][0]["fixtures"][0]["rgb"].to_string());
            advance(address, common::FRAME_TIME).await;
        }
    }
}
