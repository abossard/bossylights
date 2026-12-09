//! The play of a pad (`docs/design/slice.md`): a press takes the slot of the same look at the
//! same rank, or else the first free slot, and the next generation.

use browser_engine::Browser;
use core::time::Duration;
use engine_core::Universes;
use serde_json::{Value, json};

#[test]
fn a_press_takes_the_slot_of_its_look_and_rank_or_the_first_free_one() {
    // (presses: look and rank, the slot and generation of each play it starts)
    type Case<'a> = (&'a [(u16, &'a str)], &'a [(u64, u64)]);
    let cases: [Case; 5] = [
        (&[(1, "Manual")], &[(0, 1)]),
        (&[(1, "Manual"), (1, "Manual")], &[(0, 1), (0, 2)]),
        (&[(1, "Manual"), (2, "Manual")], &[(0, 1), (1, 2)]),
        (
            &[(1, "Manual"), (2, "Manual"), (1, "Manual")],
            &[(0, 1), (1, 2), (0, 3)],
        ),
        (&[(1, "Manual"), (1, "Show")], &[(0, 1), (1, 2)]),
    ];
    for (presses, expected) in cases {
        let mut engine = Browser::new(Universes::new(1).unwrap());
        let mut at = Duration::ZERO;
        let mut send = |command: Value| {
            at += Duration::from_millis(25);
            let request = json!({"Send": {"command": command}}).to_string();
            serde_json::from_str::<Value>(&engine.request(&request, at)).unwrap()
        };
        let strip = json!({"PatchStrip": {"name": "Bar", "pixels": 1, "color": "Rgb", "at": {"universe": 1, "address": 1}}});
        assert_eq!(send(strip), json!({"Patched": {"fixture": 1}}));
        for look in [1, 2] {
            let step = json!({"PutStep": {"look": look, "name": "L", "step": {"target": {"Fixture": {"fixture": 1}}, "values": {"intensity": 65535}}}});
            assert_eq!(send(step), json!("Accepted"));
        }
        let started: Vec<(u64, u64)> = (presses.iter())
            .map(|(look, rank)| {
                let reply = send(json!({"StartLook": {"look": look, "rank": rank}}));
                let play = &reply["Started"]["play"];
                (
                    play["slot"].as_u64().unwrap(),
                    play["generation"].as_u64().unwrap(),
                )
            })
            .collect();
        assert_eq!(started, expected, "{presses:?}");
    }
}
