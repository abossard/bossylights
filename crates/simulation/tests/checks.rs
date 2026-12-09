//! The checks of `model/Slice.tla` on traces (`research/simulation-testing.md`). Each invariant
//! has a good row and broken rows. The broken rows hold the five faults that TLC finds in broken
//! copies of the spec (`docs/design/slice.md`). Each event goes to a JSON line and back first.

use serde_json::{Value, json};
use simulation::Invariant::{
    BlackoutDark, FrameIsAFunctionOfState, GenerationNeverZero, LatestPressWins,
    MarkerHoldsAllBefore, MasterKeptUnderBlackout, PlayIdsUnique, RefusalChangesNothing,
    RepliesInSendOrder, TypeOK,
};
use simulation::{Checker, Event, Invariant, Mark, Observation, Play, Refusal, Reply};

const WARM: [u8; 3] = [255, 128, 0];
const BLUE: [u8; 3] = [0, 0, 255];
const UNLIT: [u8; 3] = [0; 3];
const UNSAVED: u16 = 99;

/// Looks 1 and 2 of the slice setup and 31 more: the 33rd look finds no free play.
fn looks() -> Vec<(u16, [u8; 3])> {
    let mut looks = vec![(1, WARM), (2, BLUE)];
    looks.extend((3..=33).map(|look| (look, [0, 0, 0])));
    looks
}

fn send(hand: u8, n: usize, command: Value) -> Event {
    Event::Send { hand, n, command }
}

fn take(hand: u8, n: usize, reply: Reply) -> Event {
    Event::TakeHead { hand, n, reply }
}

fn started(slot: u8, generation: u32) -> Reply {
    Reply::Started { slot, generation }
}

fn press(look: u16) -> Value {
    json!({"StartLook": {"look": look}})
}

fn master(level: u8) -> Value {
    json!({"SetMaster": {"level": level}})
}

fn blackout(on: bool) -> Value {
    json!({"Blackout": {"on": on}})
}

fn latch(on: bool) -> Value {
    json!({"SetBlackoutLatch": {"on": on}})
}

fn marker() -> Value {
    json!({"SetChannel": {"channel": {"universe": 1, "address": 512}, "value": 77}})
}

fn mark(hand: u8, held: u8, byte: u8) -> Mark {
    Mark { hand, held, byte }
}

/// A lit picture: `plays` as slot, generation and look, and `pixel` on both pixels.
fn lit(master: u8, plays: &[(u8, u32, u16)], pixel: [u8; 3]) -> Observation {
    let [red, green, blue] = pixel;
    Observation {
        master,
        latched: false,
        holders: 0,
        dark: false,
        plays: plays
            .iter()
            .map(|&(slot, generation, look)| Play {
                slot,
                generation,
                look,
            })
            .collect(),
        light: [red, green, blue, red, green, blue],
        marks: vec![],
        taken: None,
    }
}

/// A picture under the Blackout hold of one hand.
fn dark(master: u8, plays: &[(u8, u32, u16)]) -> Observation {
    Observation {
        holders: 1,
        dark: true,
        ..lit(master, plays, UNLIT)
    }
}

fn tick(observation: Observation) -> Event {
    Event::Tick(observation)
}

fn dropped(hand: u8) -> Event {
    Event::Drop { hand }
}

/// Hand 0 holds Blackout: one place of the queue for the command, one kept for its let-go. 254
/// Masters take the rest. Then the press of look 1 gets `pressed`, the let-go fits, a wake drains
/// the queue and look 1 plays.
fn full_queue(pressed: Reply) -> Vec<Event> {
    let masters = (2..=255).flat_map(|n| [send(0, n, master(100)), take(0, n, Reply::Accepted)]);
    [send(0, 1, blackout(true)), take(0, 1, Reply::Accepted)]
        .into_iter()
        .chain(masters)
        .chain([
            send(0, 256, press(1)),
            take(0, 256, pressed),
            send(0, 257, blackout(false)),
            take(0, 257, Reply::Accepted),
            tick(lit(100, &[], UNLIT)),
            send(0, 258, press(1)),
            take(0, 258, started(0, 1)),
        ])
        .collect()
}

/// The first failure of a trace: its invariant and the index of its event.
type Outcome = Result<(), (Invariant, usize)>;

fn check(events: &[Event]) -> Outcome {
    let mut checker = Checker::new(&looks());
    events.iter().try_for_each(|event| {
        let line = serde_json::to_string(event).unwrap();
        let again: Event = serde_json::from_str(&line).unwrap();
        assert_eq!(&again, event, "{line}");
        checker
            .see(&again)
            .map_err(|failure| (failure.invariant, failure.event))
    })
}

#[test]
fn each_invariant_passes_its_good_row_and_fails_its_broken_rows() {
    let full: Vec<Event> = (1..=32_u8)
        .flat_map(|look| {
            let n = usize::from(look);
            [
                send(0, n, press(look.into())),
                take(0, n, started(look - 1, u32::from(look))),
            ]
        })
        .chain([
            send(0, 33, press(33)),
            take(
                0,
                33,
                Reply::Refused {
                    reason: Refusal::PlayFull,
                },
            ),
            send(0, 34, press(1)),
            take(0, 34, started(0, 33)),
        ])
        .collect();
    let rows: Vec<(&str, Vec<Event>, Outcome)> = vec![
        (
            "TypeOK: a pressed look plays",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                tick(lit(255, &[(0, 1, 1)], WARM)),
            ],
            Ok(()),
        ),
        (
            "TypeOK: a play of a look that is not saved",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                tick(lit(255, &[(0, 1, UNSAVED)], WARM)),
            ],
            Err((TypeOK, 2)),
        ),
        (
            "TypeOK: a play in a slot past PLAYS",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                tick(lit(255, &[(32, 1, 1)], WARM)),
            ],
            Err((TypeOK, 2)),
        ),
        (
            "TypeOK: a Started slot past PLAYS",
            vec![send(0, 1, press(1)), take(0, 1, started(32, 1))],
            Err((TypeOK, 1)),
        ),
        (
            "TypeOK: a command outside the slice",
            vec![send(0, 1, json!({"StopLook": {"look": 1}}))],
            Err((TypeOK, 0)),
        ),
        (
            "TypeOK: a held marker value that is not 0 or 77",
            vec![tick(Observation {
                marks: vec![mark(0, 5, 5)],
                ..lit(255, &[], UNLIT)
            })],
            Err((TypeOK, 0)),
        ),
        (
            "RepliesInSendOrder: two replies in send order",
            vec![
                send(0, 1, master(128)),
                send(0, 2, press(1)),
                take(0, 1, Reply::Accepted),
                take(0, 2, started(0, 1)),
                tick(lit(128, &[(0, 1, 1)], [128, 64, 0])),
            ],
            Ok(()),
        ),
        (
            "RepliesInSendOrder: two replies exchanged",
            vec![
                send(0, 1, master(128)),
                send(0, 2, press(1)),
                take(0, 2, started(0, 1)),
            ],
            Err((RepliesInSendOrder, 2)),
        ),
        (
            "RepliesInSendOrder: a reply without a request",
            vec![take(0, 1, Reply::Accepted)],
            Err((RepliesInSendOrder, 0)),
        ),
        (
            "RepliesInSendOrder: Started for a look that is not saved",
            vec![send(0, 1, press(UNSAVED)), take(0, 1, started(0, 1))],
            Err((RepliesInSendOrder, 1)),
        ),
        (
            "RepliesInSendOrder: a send number that skips one",
            vec![send(0, 2, master(1))],
            Err((RepliesInSendOrder, 0)),
        ),
        (
            "RepliesInSendOrder: the generations of one hand fall",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                send(1, 1, press(2)),
                take(1, 1, started(1, 2)),
                send(0, 2, press(1)),
                take(0, 2, started(2, 1)),
            ],
            Err((RepliesInSendOrder, 5)),
        ),
        (
            "FrameIsAFunctionOfState: one rounding to the nearest",
            vec![
                send(0, 1, press(1)),
                send(0, 2, master(1)),
                take(0, 1, started(0, 1)),
                take(0, 2, Reply::Accepted),
                tick(lit(1, &[(0, 1, 1)], [1, 1, 0])),
            ],
            Ok(()),
        ),
        (
            "FrameIsAFunctionOfState: the core rounds down",
            vec![
                send(0, 1, press(1)),
                send(0, 2, master(1)),
                take(0, 1, started(0, 1)),
                take(0, 2, Reply::Accepted),
                tick(lit(1, &[(0, 1, 1)], [1, 0, 0])),
            ],
            Err((FrameIsAFunctionOfState, 4)),
        ),
        (
            "FrameIsAFunctionOfState: bytes 4 to 6 are not bytes 1 to 3",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                tick(Observation {
                    light: [255, 128, 0, 0, 0, 0],
                    ..lit(255, &[(0, 1, 1)], WARM)
                }),
            ],
            Err((FrameIsAFunctionOfState, 2)),
        ),
        (
            "FrameIsAFunctionOfState: a marker byte that is not its held value",
            vec![tick(Observation {
                marks: vec![mark(0, 0, 77)],
                ..lit(255, &[], UNLIT)
            })],
            Err((FrameIsAFunctionOfState, 0)),
        ),
        (
            "FrameIsAFunctionOfState: lit while the latch is on",
            vec![
                send(0, 1, latch(true)),
                take(0, 1, Reply::Accepted),
                tick(Observation {
                    latched: true,
                    ..lit(255, &[], UNLIT)
                }),
            ],
            Err((FrameIsAFunctionOfState, 2)),
        ),
        (
            "BlackoutDark: the marker goes dark under Blackout",
            vec![
                send(0, 1, press(1)),
                send(0, 2, blackout(true)),
                send(0, 3, marker()),
                take(0, 1, started(0, 1)),
                take(0, 2, Reply::Accepted),
                take(0, 3, Reply::Accepted),
                tick(Observation {
                    marks: vec![mark(0, 77, 0)],
                    ..dark(255, &[(0, 1, 1)])
                }),
            ],
            Ok(()),
        ),
        (
            "BlackoutDark: the marker is 77 under Blackout",
            vec![
                send(0, 1, press(1)),
                send(0, 2, blackout(true)),
                send(0, 3, marker()),
                take(0, 1, started(0, 1)),
                take(0, 2, Reply::Accepted),
                take(0, 3, Reply::Accepted),
                tick(Observation {
                    marks: vec![mark(0, 77, 77)],
                    ..dark(255, &[(0, 1, 1)])
                }),
            ],
            Err((BlackoutDark, 6)),
        ),
        (
            "BlackoutDark: a lit byte under Blackout",
            vec![
                send(0, 1, press(1)),
                send(0, 2, blackout(true)),
                take(0, 1, started(0, 1)),
                take(0, 2, Reply::Accepted),
                tick(Observation {
                    light: [255, 128, 0, 255, 128, 0],
                    ..dark(255, &[(0, 1, 1)])
                }),
            ],
            Err((BlackoutDark, 4)),
        ),
        (
            "FrameIsAFunctionOfState: the output takes the bytes of the picture",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                tick(Observation {
                    taken: Some(lit(255, &[], WARM).light),
                    ..lit(255, &[(0, 1, 1)], WARM)
                }),
            ],
            Ok(()),
        ),
        (
            "FrameIsAFunctionOfState: the output takes other bytes than the picture",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                tick(Observation {
                    taken: Some([0; 6]),
                    ..lit(255, &[(0, 1, 1)], WARM)
                }),
            ],
            Err((FrameIsAFunctionOfState, 2)),
        ),
        (
            "MarkerHoldsAllBefore: a dropped hand holds no Blackout",
            vec![
                send(0, 1, blackout(true)),
                take(0, 1, Reply::Accepted),
                dropped(0),
                send(0, 2, marker()),
                take(0, 2, Reply::Accepted),
                tick(Observation {
                    marks: vec![mark(0, 77, 77)],
                    ..lit(255, &[], UNLIT)
                }),
            ],
            Ok(()),
        ),
        (
            "MarkerHoldsAllBefore: dark after the hand that held Blackout dropped",
            vec![
                send(0, 1, blackout(true)),
                take(0, 1, Reply::Accepted),
                dropped(0),
                send(0, 2, marker()),
                take(0, 2, Reply::Accepted),
                tick(Observation {
                    marks: vec![mark(0, 77, 0)],
                    ..dark(255, &[])
                }),
            ],
            Err((MarkerHoldsAllBefore, 5)),
        ),
        (
            "MasterKeptUnderBlackout: Blackout on and off keeps Master",
            vec![
                send(0, 1, master(128)),
                send(0, 2, blackout(true)),
                take(0, 1, Reply::Accepted),
                take(0, 2, Reply::Accepted),
                tick(dark(128, &[])),
                send(0, 3, blackout(false)),
                take(0, 3, Reply::Accepted),
                tick(lit(128, &[], UNLIT)),
            ],
            Ok(()),
        ),
        (
            "MasterKeptUnderBlackout: Blackout sets Master to 0",
            vec![
                send(0, 1, blackout(true)),
                take(0, 1, Reply::Accepted),
                tick(dark(0, &[])),
            ],
            Err((MasterKeptUnderBlackout, 2)),
        ),
        (
            "RefusalChangesNothing: a refused look changes no picture",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                tick(lit(255, &[(0, 1, 1)], WARM)),
                send(0, 2, press(UNSAVED)),
                take(
                    0,
                    2,
                    Reply::Refused {
                        reason: Refusal::NoSuchLook,
                    },
                ),
                tick(lit(255, &[(0, 1, 1)], WARM)),
            ],
            Ok(()),
        ),
        (
            "RefusalChangesNothing: the 33rd look finds no free play",
            full,
            Ok(()),
        ),
        (
            "RepliesInSendOrder: a full queue refuses a press, the let-go of a hold fits",
            full_queue(Reply::Refused {
                reason: Refusal::QueueFull,
            }),
            Ok(()),
        ),
        (
            "RepliesInSendOrder: a full queue starts a press",
            full_queue(started(0, 1)),
            Err((RepliesInSendOrder, 511)),
        ),
        (
            "RefusalChangesNothing: a refused look counts the generation up",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                send(0, 2, press(UNSAVED)),
                take(
                    0,
                    2,
                    Reply::Refused {
                        reason: Refusal::NoSuchLook,
                    },
                ),
                send(0, 3, press(2)),
                take(0, 3, started(1, 3)),
            ],
            Err((RefusalChangesNothing, 5)),
        ),
        (
            "RefusalChangesNothing: a refused look changes the picture",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                tick(lit(255, &[(0, 1, 1)], WARM)),
                send(0, 2, press(UNSAVED)),
                take(
                    0,
                    2,
                    Reply::Refused {
                        reason: Refusal::NoSuchLook,
                    },
                ),
                tick(lit(0, &[(0, 1, 1)], UNLIT)),
            ],
            Err((RefusalChangesNothing, 5)),
        ),
        (
            "GenerationNeverZero: a press of a playing look gets a new generation",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                send(0, 2, press(1)),
                take(0, 2, started(0, 2)),
                tick(lit(255, &[(0, 2, 1)], WARM)),
            ],
            Ok(()),
        ),
        (
            "GenerationNeverZero: a Started reply with generation 0",
            vec![send(0, 1, press(1)), take(0, 1, started(0, 0))],
            Err((GenerationNeverZero, 1)),
        ),
        (
            "GenerationNeverZero: a play with generation 0",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                tick(lit(255, &[(0, 0, 1)], WARM)),
            ],
            Err((GenerationNeverZero, 2)),
        ),
        (
            "PlayIdsUnique: two hands get two plays",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                send(1, 1, press(2)),
                take(1, 1, started(1, 2)),
            ],
            Ok(()),
        ),
        (
            "PlayIdsUnique: two hands get the same play",
            vec![
                send(0, 1, press(1)),
                take(0, 1, started(0, 1)),
                send(1, 1, press(2)),
                take(1, 1, started(0, 1)),
            ],
            Err((PlayIdsUnique, 3)),
        ),
        (
            "MarkerHoldsAllBefore: the marker shows the press before it",
            vec![
                send(0, 1, press(1)),
                send(0, 2, marker()),
                take(0, 1, started(0, 1)),
                take(0, 2, Reply::Accepted),
                tick(Observation {
                    marks: vec![mark(0, 77, 77)],
                    ..lit(255, &[(0, 1, 1)], WARM)
                }),
            ],
            Ok(()),
        ),
        (
            "MarkerHoldsAllBefore: the marker is read before the queue takes it",
            vec![
                send(0, 1, press(1)),
                send(0, 2, marker()),
                tick(Observation {
                    marks: vec![mark(0, 77, 77)],
                    ..lit(255, &[], UNLIT)
                }),
            ],
            Err((MarkerHoldsAllBefore, 2)),
        ),
        (
            "MarkerHoldsAllBefore: the marker shows without the Blackout before it",
            vec![
                send(0, 1, blackout(true)),
                send(0, 2, marker()),
                take(0, 1, Reply::Accepted),
                take(0, 2, Reply::Accepted),
                tick(Observation {
                    marks: vec![mark(0, 77, 77)],
                    ..lit(255, &[], UNLIT)
                }),
            ],
            Err((MarkerHoldsAllBefore, 4)),
        ),
        (
            "LatestPressWins: the latest press shows",
            vec![
                send(0, 1, press(1)),
                send(0, 2, press(2)),
                take(0, 1, started(0, 1)),
                take(0, 2, started(1, 2)),
                tick(lit(255, &[(0, 1, 1), (1, 2, 2)], BLUE)),
            ],
            Ok(()),
        ),
        (
            "LatestPressWins: the lowest slot wins",
            vec![
                send(0, 1, press(1)),
                send(0, 2, press(2)),
                take(0, 1, started(0, 1)),
                take(0, 2, started(1, 2)),
                tick(lit(255, &[(0, 1, 1), (1, 2, 2)], WARM)),
            ],
            Err((LatestPressWins, 4)),
        ),
        (
            "LatestPressWins: the highest generation is not the latest press",
            vec![
                send(0, 1, press(1)),
                send(0, 2, press(2)),
                take(0, 1, started(0, 1)),
                take(0, 2, started(1, 2)),
                tick(lit(255, &[(0, 2, 1), (1, 1, 2)], BLUE)),
            ],
            Err((LatestPressWins, 4)),
        ),
    ];
    let actual: Vec<_> = rows
        .iter()
        .map(|(name, events, _)| (*name, check(events)))
        .collect();
    let expected: Vec<_> = rows
        .iter()
        .map(|(name, _, result)| (*name, *result))
        .collect();
    assert_eq!(actual, expected);
}
