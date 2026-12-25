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
    let pattern = Pattern::Wave {
        target: WaveTarget::Matrix { fixture: 1 },
        period: Period::new(1).unwrap(),
        palette: Palette::Cue { look: 1 },
    };
    let keys = [
        ("cue", serde_json::to_value(cue).unwrap()),
        ("pattern", serde_json::to_value(pattern).unwrap()),
    ];
    let expected = [Definition::Cue(cue), Definition::Pattern(pattern)];
    // every subset of the two keys: only a single key is a saved look
    for present in 0..4_usize {
        let mut row = json!({ "look": 1, "name": "row" });
        for (bit, (key, value)) in keys.iter().enumerate() {
            if present & (1 << bit) != 0 {
                row[key] = value.clone();
            }
        }
        let read: Result<SavedLook, _> = serde_json::from_value::<SavedLook>(row);
        let single = present.count_ones() == 1;
        assert_eq!(read.is_ok(), single, "keys {present:02b}");
        if single {
            let which = present.trailing_zeros() as usize;
            assert_eq!(
                read.unwrap().definition,
                expected[which],
                "keys {present:02b}"
            );
        }
    }
}

/// FX-LAYERS: a show file from before the layers has no `gives` and no `join` for a script. It gives
/// its colours and covers the layers below it, as before.
#[test]
fn a_script_with_no_layer_settings_gives_its_colours_and_covers() {
    let of = |changes: &[FxChange]| {
        (changes.iter()).fold(CueFx::added(Text::new("all").unwrap()), |fx, change| {
            fx.with(*change).unwrap()
        })
    };
    let script = FxChange::Script(Text::new("fx.js").unwrap());
    let new = of(&[script]);
    let set = [
        FxChange::Gives(FxGives::Colour),
        FxChange::Join(FxJoin::Normal),
    ];
    assert_eq!(new, of(&[&[script][..], &set].concat()));
    let mut row = serde_json::to_value(new).unwrap();
    let settings = row["kind"]["Script"].as_object_mut().unwrap();
    for setting in ["gives", "join"] {
        assert!(settings.remove(setting).is_some(), "{setting}");
    }
    assert_eq!(serde_json::from_value::<CueFx>(row).unwrap(), new);
}
