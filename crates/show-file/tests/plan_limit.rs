use engine_core::{ChannelNumbers, Color, Lights, PatchCommand, Pixels, Text, Universes};
use looks::Looks;
use rig::{Patch, Whole};
use serde_json::{Value, json};
use std::num::NonZeroU16;

#[test]
fn a_show_near_its_compiled_plan_limit_opens() {
    // With this strip width these wave plans fit in the 64 MiB limit, and one more does not.
    const WAVES: u16 = 625;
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
    let text = show_file::write(&patch.unwrap(), &Looks::new(), &[]).unwrap();
    let mut file: Value = serde_json::from_str(&text).unwrap();
    let wave = |look| {
        json!({"look": look, "name": "Wave", "pattern": {"Wave": {
            "target": {"Matrix": {"fixture": 1}}, "period": 1,
            "palette": {"Inline": [{"red": 65535, "green": 0, "blue": 0}]}
        }}})
    };
    file["looks"] = json!((1..=WAVES).map(wave).collect::<Vec<_>>());

    let (_, restored, _) = show_file::read(&file.to_string(), &empty).unwrap();
    assert_eq!(restored.rows().count(), usize::from(WAVES));
}
