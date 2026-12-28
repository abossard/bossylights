use cue_stacks::Show;
use engine_core::{
    CUES, ChannelNumbers, Color, Cue, CueEntry, CueFx, CueValues, FxChange, Lights, PatchCommand,
    Pixels, Refusal, Text, Universes, Unopened,
};
use rig::{Patch, Whole};
use serde_json::{Value, json};
use std::num::NonZeroU16;

#[test]
fn a_show_near_its_compiled_plan_limit_opens() {
    let empty = Patch::new(
        Universes::new(18).unwrap(),
        Lights::MOST,
        Whole(|_| NonZeroU16::MIN),
    );
    let (patch, _) = empty
        .update(
            PatchCommand::PatchStrip {
                name: Text::new("Wall").unwrap(),
                pixels: Pixels::try_from(2972).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
            },
            &[],
        )
        .unwrap();
    let text = show_file::write(&patch.unwrap(), &Show::new(), &[]).unwrap();
    let mut file: Value = serde_json::from_str(&text).unwrap();
    file["groups"] = json!([{"name": "Wall", "members": [{"Fixture": {"fixture": 1}}]}]);
    // Each cue stack has one cue. Its plan keeps the place of each pixel for each of its FX.
    let script = FxChange::Script(Text::new("fire.js").unwrap());
    let fx = CueFx::added(Text::new("Wall").unwrap())
        .with(script)
        .unwrap();
    let entry = CueEntry {
        light: 1,
        count: 1,
        values: CueValues::default(),
    };
    let cue = (Cue::new(&[entry]).unwrap())
        .with_fx(&[fx; Cue::FX])
        .unwrap();
    let mut open = |stacks: usize| {
        let row = |stack| json!({"look": stack, "name": "Wall", "cue": cue});
        file["looks"] = json!((1..=stacks).map(row).collect::<Vec<_>>());
        show_file::read(&file.to_string(), &empty)
    };
    let (_, one, _) = open(1).unwrap();
    let most = cue_stacks::PLAN_BYTES / one.plan(1).unwrap().bytes();
    assert!(most < CUES, "{most} cue stacks fill the room of the plans");

    let (_, restored, _) = open(most).unwrap();
    assert_eq!(restored.rows().count(), most);
    assert_eq!(
        open(most + 1).err(),
        Some(Unopened::Refused {
            reason: Refusal::WorkLimit
        })
    );
}
