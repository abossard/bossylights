//! A saved cue holds a cue and no other definition, read through its public `Deserialize`.

use engine_core::*;
use serde_json::json;

#[test]
fn a_saved_row_holds_a_cue_and_no_wave() {
    let cue = Cue::new(&[CueEntry {
        light: 1,
        count: 1,
        values: CueValues::default(),
    }])
    .unwrap();
    // the key `pattern` is from a build that had the Wave
    let wave = json!({"Wave": {"target": {"Matrix": {"fixture": 1}}, "period": 1, "palette": {"Cue": {"stack": 1}}}});
    let keys = [("cue", json!(cue)), ("pattern", wave)];
    // every subset of the two keys: only the cue alone is a saved cue stack
    for present in 0..4_usize {
        let mut row = json!({ "stack": 1, "name": "row" });
        for (bit, (key, value)) in keys.iter().enumerate() {
            if present & (1 << bit) != 0 {
                row[key] = value.clone();
            }
        }
        let read = serde_json::from_value::<SavedCue>(row).ok();
        let expected = (present == 1).then_some(cue);
        assert_eq!(read.map(|stack| stack.cue), expected, "keys {present:02b}");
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
