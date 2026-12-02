use super::{Command, Kind, OutputNumber, RunNumbers};
use serde_json::json;

/// Expected answers: `docs/engine.md` (an edit is prepared off the front or opens a device;
/// the press table: what a hold and a release pay) and theory idea 8 (the show file keeps
/// the project, a press is the performance). Each command as the app sends it; an output's
/// kind is the crate's own test kind, as engine-core names no device.
#[test]
fn each_command_has_the_kind_the_docs_give_it() {
    let fixture = json!({"Fixture": {"fixture": 1}});
    let channel = json!({"universe": 1, "address": 1});
    let grab = json!({"generation": 1});
    let play = json!({"slot": 0, "generation": 1});
    let intensity = json!({"Intensity": 0});
    let red = json!({"red": 65535, "green": 0, "blue": 0});
    let set_output = Command::SetOutput {
        output: OutputNumber::try_from(1).unwrap(),
        kind: crate::OTHER,
        universes: RunNumbers { first: 1, count: 1 },
        rate: None,
    };
    let cases = [
        (
            json!({"Patch": {"name": "PAR", "maker": "Generic", "model": "Generic RGB", "mode": "RGB", "at": channel}}),
            Kind::Edit,
        ),
        (
            json!({"PatchStrip": {"name": "Pixel", "pixels": 3, "color": "Rgb", "at": channel}}),
            Kind::Edit,
        ),
        (json!({"Move": {"fixture": 1, "at": channel}}), Kind::Edit),
        (json!({"Unpatch": {"fixture": 1}}), Kind::Edit),
        (json!({"Rename": {"fixture": 1, "name": "PAR"}}), Kind::Edit),
        (
            json!({"SetGroup": {"name": "row", "members": [{"Fixture": {"fixture": 1}}]}}),
            Kind::Edit,
        ),
        (json!({"RemoveGroup": {"name": "row"}}), Kind::Edit),
        (
            json!({"PutStep": {"look": 1, "name": "red", "step": {"target": fixture, "values": {"colour": red}}}}),
            Kind::Edit,
        ),
        (
            json!({"PutPattern": {"look": 1, "name": "wave", "pattern": {"Wave": {"target": {"Group": {"group": "row"}}, "period": 2, "palette": {"Inline": [{"red": 255, "green": 0, "blue": 0}]}}}}}),
            Kind::Edit,
        ),
        (
            json!({"PutSequence": {"look": 2, "name": "sequence", "sequence": {"items": [{"look": 1}]}}}),
            Kind::Edit,
        ),
        (json!({"RemoveLook": {"look": 1}}), Kind::Edit),
        (
            json!({"SetMixRules": {"rules": {"brightness": "Latest", "other_end": "Stay"}}}),
            Kind::Edit,
        ),
        (json!({"RemoveOutput": {"output": 1}}), Kind::Output),
        (
            json!({"SetAcceptableDelay": {"output": 1, "delay_us": 5000}}),
            Kind::Output,
        ),
        (
            json!({"SetIntensity": {"target": fixture, "intensity": 0}}),
            Kind::Hold,
        ),
        (
            json!({"SetColour": {"target": fixture, "red": 0, "green": 0, "blue": 0}}),
            Kind::Hold,
        ),
        (
            json!({"SetProperty": {"target": fixture, "value": intensity}}),
            Kind::Hold,
        ),
        (
            json!({"UpdateGrab": {"grab": grab, "value": intensity}}),
            Kind::Hold,
        ),
        (json!({"EndGrab": {"grab": grab}}), Kind::Release),
        (
            json!({"ReleaseIntensity": {"target": fixture}}),
            Kind::Release,
        ),
        (json!({"ReleaseColour": {"target": fixture}}), Kind::Release),
        (
            json!({"ReleaseProperty": {"target": fixture, "property": "Colour"}}),
            Kind::Release,
        ),
        (json!("ReleaseAll"), Kind::Release),
        (
            json!({"SetChannel": {"channel": channel, "value": 1}}),
            Kind::Free,
        ),
        (json!({"ReleaseChannel": {"channel": channel}}), Kind::Free),
        (json!("ReleaseChannels"), Kind::Free),
        (json!({"Blackout": {"on": true}}), Kind::Free),
        (json!({"SetBlackoutLatch": {"on": true}}), Kind::Free),
        (json!({"SetMaster": {"level": 128}}), Kind::Free),
        (json!({"StartLook": {"look": 1}}), Kind::Free),
        (json!({"StopLook": {"play": play}}), Kind::Free),
        (json!({"EndFlash": {"play": play}}), Kind::Free),
        (json!({"ReleaseHold": {"play": play}}), Kind::Free),
        (json!({"SetInternalTempo": {"bpm": 120}}), Kind::Free),
        (json!("TapTempo"), Kind::Free),
        (json!("ReleaseTempo"), Kind::Free),
    ];
    // 36 as the app sends them, and the output with the crate's test kind: 37
    assert_eq!(cases.len() + 1, 37);
    assert_eq!(set_output.kind(), Kind::Output, "SetOutput");
    for (sent, kind) in cases {
        let command: Command =
            serde_json::from_value(sent.clone()).unwrap_or_else(|error| panic!("{sent}: {error}"));
        assert_eq!(command.kind(), kind, "{sent}");
    }
}
