//! The edits of the rules of Auto-DJ.

use engine_core::Real;
use serde_json::{Value, json};
use show::{Act, Edit, Part, Show};

/// `show` after `edits`, as a client sends them.
fn after(show: &Show, edits: Value) -> Show {
    let edits: Vec<Edit> = serde_json::from_value(edits).unwrap();
    show.after(&edits, Real::default()).unwrap().0
}

/// Each rule from the top: its id and its cue stacks.
fn rules(show: &Show) -> Vec<(u32, Vec<u16>)> {
    (show.rules())
        .map(|(id, rule)| (id, rule.stacks.clone()))
        .collect()
}

#[test]
fn each_edit_of_the_rules_is_1_step() {
    let drop = |span: Value| json!({ "path": [{ "is": "Drop" }], "at": 0, "span": span });
    let of = |id: u32| json!({ "kind": "Rule", "id": id });
    let start = after(
        &Show::default(),
        json!([
            { "Put": { "new": 1, "is": { "Stack": { "name": "Red" } } } },
            { "Put": { "new": 2, "is": { "Cue": { "stack": { "New": 1 } } } } },
            { "Put": { "new": 3, "is": { "Rule": { "place": drop(Value::Null), "stacks": [{ "New": 1 }] } } } },
        ]),
    );
    assert_eq!(rules(&start), [(1, vec![1])]);
    let first_bars = drop(json!({ "edge": "Start", "bars": 2 }));
    let new = json!([{ "Put": { "new": 1, "is": { "Rule": { "place": first_bars } } } }]);
    let two = after(&start, new);
    let steps = [
        (json!([]), Act::Add, "1", vec![(2, vec![]), (1, vec![1])]),
        (
            json!([{ "Set": { "of": of(1), "to": { "off": true } } }]),
            Act::Change,
            "2",
            vec![(2, vec![]), (1, vec![1])],
        ),
        (
            json!([{ "Order": { "of": of(1), "before": of(2) } }]),
            Act::Move,
            "2",
            vec![(1, vec![1]), (2, vec![])],
        ),
        (
            json!([{ "Do": { "Copy": of(1) } }]),
            Act::Add,
            "3",
            vec![(2, vec![]), (1, vec![1]), (3, vec![1])],
        ),
        (
            json!([{ "Remove": of(2) }]),
            Act::Remove,
            "1",
            vec![(1, vec![1])],
        ),
    ];
    for (edits, act, name, expected) in steps {
        let was = if act == Act::Add && name == "1" {
            &start
        } else {
            &two
        };
        let now = after(&two, edits);
        assert_eq!(rules(&now), expected, "{act:?}");
        let did = now.did(was).unwrap();
        assert_eq!((did.act, did.of, &*did.name), (act, Part::Rule, name));
        let back = now.without_step(show::How::Back, was, &now);
        assert_eq!(rules(&back), rules(was), "Undo of {act:?}");
    }
    let gone = json!([{ "Remove": { "kind": "Stack", "id": 1 } }]);
    assert_eq!(rules(&after(&two, gone)), [(2, vec![]), (1, vec![])]);
}
