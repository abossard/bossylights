//! From the unit tests of `playback`, through the public API.

use engine_core::*;
use std::time::Duration;


fn id(slot: usize, generation: u32) -> PlayId {
    PlayId::new(slot, generation).unwrap()
}

/// Starts `play` at once, as the start order `order`.
fn now(plays: &mut Plays, play: PlayId, rank: Rank, order: u64) {
    plays.start(
        (play, 7, rank),
        When::Now,
        &Clock::START,
        Duration::ZERO,
        (order, &mut Launches::from(0).0),
    );
}

#[test]
fn a_play_ends_only_by_its_own_generation() {
    // (name, start, release, ends, plays after)
    let cases = [
        ("its own", id(3, 1), id(3, 1), true, 0),
        ("an ended generation", id(3, 2), id(3, 1), false, 1),
        ("another slot", id(3, 1), id(4, 1), false, 1),
    ];
    for (name, start, release, ends, after) in cases {
        for kept in [false, true] {
            let mut plays = Plays::NONE;
            now(&mut plays, start, Rank::Show, 1);
            if kept {
                plays.keep(start);
            }
            assert_eq!(plays.release(release), ends, "{name}, kept {kept}");
            assert_eq!(plays.iter().count(), after, "{name}, kept {kept}");
        }
    }
}

#[test]
fn only_its_own_generation_keeps_a_play() {
    // (name, start, keep, state after)
    let cases = [
        ("its own", id(3, 1), id(3, 1), PlayState::Kept),
        (
            "an ended generation",
            id(3, 2),
            id(3, 1),
            PlayState::Playing,
        ),
        ("another slot", id(3, 1), id(4, 1), PlayState::Playing),
    ];
    for (name, start, keep, state) in cases {
        let mut plays = Plays::NONE;
        now(&mut plays, start, Rank::Manual, 1);
        plays.keep(keep);
        let now: Vec<_> = plays.iter().map(|play| play.state).collect();
        assert_eq!(now, [state], "{name}");
    }
}

#[test]
fn ranks_order_manual_over_show_over_autopilot() {
    assert!(Rank::Manual > Rank::Show && Rank::Show > Rank::Autopilot);
    assert_eq!(Rank::default(), Rank::Manual);
}

#[test]
fn a_start_takes_the_place_of_the_play_in_its_slot() {
    let mut plays = Plays::NONE;
    now(&mut plays, id(0, 1), Rank::Manual, 1);
    now(&mut plays, id(0, 2), Rank::Manual, 2);
    let now: Vec<_> = plays.iter().copied().collect();
    assert_eq!(
        now,
        [Play {
            play: id(0, 2),
            look: 7,
            rank: Rank::Manual,
            state: PlayState::Playing,
            order: 2,
            start: Clock::START.beat_at(Duration::ZERO),
        }]
    );
    assert!(!plays.release(id(0, 1)));
}
