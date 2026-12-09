//! The sometimes table of `research/simulation-testing.md`: each situation, one trace that
//! reaches it and one that almost does.

use serde_json::json;
use simulation::{Event, Observation, Play, Refusal, Reply, Situation, Sometimes};

fn send(n: usize, command: serde_json::Value) -> Event {
    Event::Send {
        hand: 0,
        n,
        command,
    }
}

fn take(n: usize, reply: Reply) -> Event {
    Event::TakeHead { hand: 0, n, reply }
}

/// A picture with Master full, the latch, the holders, dark, and these plays (slot, generation,
/// look).
fn tick(latched: bool, holders: u32, dark: bool, plays: &[(u8, u32, u16)]) -> Event {
    Event::Tick(Observation {
        master: 255,
        latched,
        holders,
        dark,
        plays: plays
            .iter()
            .map(|&(slot, generation, look)| Play {
                slot,
                generation,
                look,
            })
            .collect(),
        light: [0; 6],
        marks: vec![],
        taken: None,
    })
}

fn refused(reason: Refusal) -> Reply {
    Reply::Refused { reason }
}

fn started(slot: u8, generation: u32) -> Reply {
    Reply::Started { slot, generation }
}

#[test]
fn each_situation_is_seen_only_when_the_trace_reaches_it() {
    let press = |look: u16| json!({"StartLook": {"look": look}});
    let master = json!({"SetMaster": {"level": 9}});
    let calm = tick(false, 0, false, &[]);
    let dark = tick(true, 0, true, &[]);
    // (case, trace, the situation it reaches, or None)
    let cases: [(&str, Vec<Event>, Option<Situation>); 10] = [
        (
            "a press refused, no look",
            vec![send(1, press(99)), take(1, refused(Refusal::NoSuchLook))],
            Some(Situation::NoSuchLook),
        ),
        (
            "a press refused, no free play",
            vec![send(1, press(33)), take(1, refused(Refusal::PlayFull))],
            Some(Situation::PlayFull),
        ),
        (
            "a look that plays, pressed again",
            vec![
                tick(false, 0, false, &[(4, 1, 7)]),
                send(1, press(7)),
                take(1, started(4, 2)),
            ],
            Some(Situation::PressAgain),
        ),
        (
            "another look on the slot of an ended play",
            vec![
                tick(false, 0, false, &[(4, 1, 7)]),
                send(1, press(8)),
                take(1, started(4, 2)),
            ],
            None,
        ),
        (
            "Master set while dark",
            vec![
                dark.clone(),
                send(1, master.clone()),
                take(1, Reply::Accepted),
            ],
            Some(Situation::MasterWhileDark),
        ),
        (
            "Master set while lit",
            vec![calm.clone(), send(1, master), take(1, Reply::Accepted)],
            None,
        ),
        (
            "the hold and the latch on, then the hold let go",
            vec![tick(true, 1, true, &[]), dark.clone()],
            Some(Situation::LatchedHoldLetGo),
        ),
        (
            "the hold let go, the latch never on with it",
            vec![tick(false, 1, true, &[]), dark.clone()],
            None,
        ),
        (
            "the latch let go before the hold",
            vec![tick(true, 1, true, &[]), tick(false, 1, true, &[]), calm],
            None,
        ),
        ("only pictures", vec![dark.clone(), dark], None),
    ];
    for (case, trace, reached) in cases {
        let mut sometimes = Sometimes::default();
        trace.iter().for_each(|event| sometimes.see(event));
        let seen: Vec<_> = Situation::ALL
            .into_iter()
            .filter(|situation| !sometimes.missing().contains(situation))
            .collect();
        assert_eq!(seen, Vec::from_iter(reached), "{case}");
    }
}
