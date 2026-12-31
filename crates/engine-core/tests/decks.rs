//! The states of the decks change with the time only (tables 2 and 4 of `design/round4/DJ-STATES.md`).

use engine_core::{DeckFile, DeckNews, DeckSays, Decks, Moves};

const S: i64 = 1_000_000_000;

/// The deck plays the song with its number from the song time `told`, in s. The song ends at `end`, in s.
fn plays(number: u8, told: Option<i64>, end: i64) -> DeckNews {
    DeckNews::Deck(DeckSays {
        number,
        file: Some(DeckFile(number.into())),
        song: Some([number; 32]),
        plays: true,
        master: number == 1,
        volume: None,
        pitch: 1_000_000,
        grid: None,
        moves: Moves {
            speed: 1_000_000,
            wraps: None,
            end: Some(end * S),
        },
        touched: false,
        told: told.map(|told| told * S),
    })
}

/// No event comes after the ones at the start. The number of frames up to 10 s changes nothing.
#[test]
fn the_decks_are_the_same_with_1_frame_and_with_10() {
    // the deck of the master song at 10 s, and the place in s at which a song stands
    type Case<'a> = (&'a str, &'a [DeckNews], Option<u8>, Option<i64>);
    let cases: [Case<'_>; 4] = [
        ("a deck plays", &[plays(1, Some(0), 60)], Some(1), None),
        (
            "a deck tells no song time after its start",
            &[plays(1, None, 5)],
            None,
            Some(5),
        ),
        (
            "the master deck ends, and the other one plays on",
            &[plays(1, Some(0), 5), plays(2, Some(0), 60)],
            Some(2),
            None,
        ),
        (
            "both decks end: the last one is the song that the people heard last",
            &[plays(1, Some(0), 5), plays(2, Some(0), 7)],
            None,
            Some(7),
        ),
    ];
    for (case, news, master, stands) in cases {
        let after = |frames: i64| {
            let mut decks = Decks::new();
            let read = DeckNews::Read {
                count: None,
                crossfader: None,
            };
            for news in news.iter().chain([&read]) {
                decks.step(0, *news);
            }
            for frame in 1..=frames {
                decks.frame(frame * 10 * S / frames);
            }
            (decks.master(), decks.follow())
        };
        let (deck, follow) = after(1);
        let last = follow.sides.iter().find_map(|side| side.last_heard);
        assert_eq!((deck, last.map(|at| at / S)), (master, stands), "{case}");
        assert_eq!(after(10), (deck, follow), "{case}");
    }
}
