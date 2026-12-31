//! An engine that ends or opens another show while Record live records puts the pass into the show
//! file, for each way to do it.

use super::{engine_command, exited, listening, spawn, stderr};
use crate::common::{answer, command, connect, message, send};
use serde_json::{Value, json};
use std::process::Command;

/// The last action goes to the engine in one turn with the end.
// proves: SMALL-REST QUIT-KEEPS-TAKE
#[tokio::test]
async fn each_end_of_the_engine_and_each_other_show_keeps_the_pass_that_runs() {
    // it stays on, so the take has it also when the recording ends in the same ms
    let intensity = json!({"Send": {"command": {"SetIntensity": {
        "target": {"Fixture": {"fixture": 1}}, "intensity": 65535
    }}}});
    let pause = json!("PauseSong");
    for (end, turn) in [
        ("Stop", vec![&intensity]),
        ("StopAndKeep", vec![&intensity]),
        ("SIGTERM", vec![&intensity]),
        // The pass ended, and its take is not in the show yet.
        ("Stop", vec![&intensity, &pause]),
        // Another show opens, and the engine goes on.
        ("NewShow", vec![&intensity]),
        ("NewShow", vec![&intensity, &pause]),
        ("OpenShow", vec![&intensity]),
        ("OpenShow", vec![&intensity, &pause]),
    ] {
        let folder = tempfile::tempdir().unwrap();
        let show = folder.path().join("Show.bossylights");
        std::fs::copy(
            concat!(env!("CARGO_MANIFEST_DIR"), "/../../e2e/garage.bossylights"),
            &show,
        )
        .unwrap();
        crate::common::silent_mp3(folder.path());
        let mut launch = engine_command("127.0.0.1:0", None);
        launch.env("HOME", folder.path()).arg("--show").arg(&show);
        let mut engine = spawn(launch);
        let address = listening(&mut engine).parse().unwrap();
        let mut desk = connect(address).await;
        for each in [
            json!({"AddFolder": {"path": folder.path()}}),
            json!({"OpenSong": {"song": 0}}),
            json!({"RecordLive": {"on": true}}),
            json!("PlaySong"),
        ] {
            send(&mut desk, &each).await;
            assert_eq!(answer(&mut desk).await, "Accepted");
        }
        let mut watch = connect(address).await;
        send(&mut watch, &json!("Subscribe")).await;
        // The first action is in a picture: the pass runs.
        assert_eq!(
            command(&mut desk, json!({"SetMaster": {"level": 200}})).await,
            "Accepted"
        );
        while !message(&mut watch)
            .await
            .to_string()
            .contains("\"tail\":[{")
        {}

        for request in &turn {
            send(&mut desk, request).await;
        }
        if end == "SIGTERM" {
            for _ in &turn {
                answer(&mut desk).await;
            }
            let mut term = Command::new("kill");
            term.args(["-TERM", &engine.0.id().to_string()]);
            assert!(term.status().unwrap().success());
        } else if ["NewShow", "OpenShow"].contains(&end) {
            let other = folder.path().join("Other.bossylights");
            if end == "OpenShow" {
                std::fs::copy(&show, &other).unwrap();
            }
            send(&mut desk, &json!({end: {"path": other}})).await;
            for _ in &turn {
                answer(&mut desk).await;
            }
            assert_eq!(answer(&mut desk).await, "Accepted", "{end}");
            send(&mut desk, &json!("Stop")).await;
        } else {
            send(&mut desk, &json!(end)).await;
        }
        let status = exited(&mut engine);
        assert_eq!(status.code(), Some(0), "{end}: {}", stderr(&mut engine));

        let saved: Value = serde_json::from_slice(&std::fs::read(&show).unwrap()).unwrap();
        let takes = saved["takes"].as_array().map_or(&[][..], Vec::as_slice);
        let actions: Vec<usize> = (takes.iter())
            .map(|take| take["actions"].as_array().unwrap().len())
            .collect();
        assert_eq!(
            actions,
            [2],
            "{end} after {turn:?}: 1 take with the Grand Master and the intensity: {takes:?}"
        );
    }
}
