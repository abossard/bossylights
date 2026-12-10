//! A saved look row holds exactly one definition, read through its public `Deserialize`.

use engine_core::*;
use serde_json::json;

#[test]
fn a_saved_row_holds_exactly_one_definition() {
    let cue = Cue::new(&[CueEntry {
        light: 1,
        count: 1,
        values: CueValues::default(),
    }])
    .unwrap();
    let sequence = Sequence::new(&[]).unwrap();
    let pattern = Pattern::Wave {
        target: WaveTarget::Matrix { fixture: 1 },
        period: Period::new(1).unwrap(),
        palette: Palette::Cue { look: 1 },
    };
    let keys = [
        ("cue", serde_json::to_value(cue).unwrap()),
        ("sequence", serde_json::to_value(sequence).unwrap()),
        ("pattern", serde_json::to_value(pattern).unwrap()),
    ];
    let expected = [
        Definition::Cue(cue),
        Definition::Sequence(sequence),
        Definition::Pattern(pattern),
    ];
    // every subset of the three keys: only a single key is a saved look
    for present in 0..8_usize {
        let mut row = json!({ "look": 1, "name": "row" });
        for (bit, (key, value)) in keys.iter().enumerate() {
            if present & (1 << bit) != 0 {
                row[key] = value.clone();
            }
        }
        let read: Result<SavedLook, _> = serde_json::from_value::<SavedLook>(row);
        let single = present.count_ones() == 1;
        assert_eq!(read.is_ok(), single, "keys {present:03b}");
        if single {
            let which = present.trailing_zeros() as usize;
            assert_eq!(
                read.unwrap().definition,
                expected[which],
                "keys {present:03b}"
            );
        }
    }
}
