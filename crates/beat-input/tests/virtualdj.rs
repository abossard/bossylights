//! The bytes of a connection of VirtualDJ in virtual time: each piece waits for its engine
//! time (VDJ-OS2L-LINK), and the reports of the decks give the master song.

use beat_input::{Replay, VirtualDj};
use engine_core::{Side, SourceBeat, TempoSource};

/// A beat message of VirtualDJ: its place in the song, a change and its tempo.
const BEAT: &[u8] = br#"{"evt":"beat","change":true,"pos":4,"bpm":126}"#;

/// The beat that `BEAT` gives when its bytes arrive at the engine time `time`.
fn beat(time: i64) -> SourceBeat {
    SourceBeat::new(TempoSource::VirtualDJ, time, Some(126_000))
        .unwrap()
        .in_song(Some(4), true)
}

#[test]
fn a_piece_gives_its_beat_at_its_engine_time_and_not_before() {
    let mut replay = Replay::new();
    replay.give(1_000, BEAT);
    replay.give(3_000, BEAT);
    for (until, expected) in [
        (999, vec![]),
        (1_000, vec![beat(1_000)]),
        (2_999, vec![]),
        (3_000, vec![beat(3_000)]),
    ] {
        let mut beats = Vec::new();
        replay.arrive(until, &mut beats);
        assert_eq!(beats, expected, "by the engine time {until}");
    }
}

/// What VirtualDJ says about a deck, or the crossfader.
#[derive(Clone, Copy, Debug)]
enum Says {
    /// The deck has the song with this number, and it plays or stands.
    Deck(u8, u8, bool),
    /// The deck is the master deck, or it is not.
    Master(u8, bool),
    Volume(u8, f64),
    Crossfader(f64),
}
use Says::{Crossfader, Deck, Master, Volume};

/// The messages of `says`.
fn bytes(says: Says) -> String {
    let switch = |on| if on { "\"on\"" } else { "\"off\"" };
    let of = |deck: u8, reports: &[(&str, &str)]| {
        let said = |(trigger, value): &(&str, &str)| {
            format!(
                "{{\"evt\":\"subscribed\",\"trigger\":\"deck {deck} {trigger}\",\"value\":{value}}}\n"
            )
        };
        reports.iter().map(said).collect()
    };
    match says {
        Deck(deck, song, plays) => of(
            deck,
            &[
                ("get_filepath", &format!("\"/{song}.mp3\"")),
                ("loaded", switch(true)),
                ("play", switch(plays)),
                ("get_time elapsed absolute", "1000"),
            ],
        ),
        Master(deck, on) => of(deck, &[("masterdeck", switch(on))]),
        Volume(deck, volume) => of(deck, &[("volume", &volume.to_string())]),
        Crossfader(place) => {
            format!("{{\"evt\":\"subscribed\",\"trigger\":\"crossfader\",\"value\":{place}}}\n")
        }
    }
}

/// After each step: the side of the master song, and the song on it. The song 9 is not in the Song list.
#[test]
fn the_master_song_is_on_the_master_deck_that_plays_and_that_you_can_hear() {
    type Step<'a> = (&'a [Says], Option<(Side, Option<u8>)>);
    let left = |song| Some((Side::Left, Some(song)));
    let right = |song| Some((Side::Right, Some(song)));
    let mix = [
        Crossfader(0.5),
        Deck(1, 1, true),
        Master(1, true),
        Deck(2, 2, true),
    ];
    let cases: [(&str, &[Step<'_>]); 9] = [
        (
            "no deck plays",
            &[(&[Deck(1, 1, false), Master(1, true)], None)],
        ),
        (
            "the master deck changes",
            &[
                (&mix, left(1)),
                (&[Master(1, false), Master(2, true)], right(2)),
            ],
        ),
        (
            "the master deck pauses, and the other one plays",
            &[(&mix, left(1)), (&[Deck(1, 1, false)], right(2))],
        ),
        (
            "only a song in the headphones plays",
            &[
                (&[Volume(1, 0.0), Deck(1, 1, true), Master(1, true)], None),
                (&[Volume(1, 0.1)], left(1)),
            ],
        ),
        (
            "the song pauses while a song in the headphones plays",
            &[
                (&mix, left(1)),
                (&[Volume(2, 0.0), Deck(1, 1, false)], left(1)),
                (&[Volume(2, 1.0), Crossfader(0.0)], left(1)),
                (&[Crossfader(0.1)], right(2)),
            ],
        ),
        (
            "all decks pause",
            &[
                (&mix, left(1)),
                (&[Deck(2, 2, false), Deck(1, 1, false)], left(1)),
            ],
        ),
        (
            "2 decks on 1 side",
            &[
                (&mix, left(1)),
                (
                    &[Deck(3, 3, true), Master(1, false), Master(3, true)],
                    left(3),
                ),
                (&[Master(3, false), Master(1, true)], left(1)),
                (
                    &[Deck(1, 1, false), Volume(2, 0.0), Volume(3, 0.0)],
                    left(1),
                ),
            ],
        ),
        (
            "1 song on 2 decks",
            &[
                (&mix, left(1)),
                (&[Deck(2, 1, true)], left(1)),
                (&[Master(1, false), Master(2, true)], right(1)),
            ],
        ),
        (
            "the song of the master deck is not in the list",
            &[
                (&mix, left(1)),
                (&[Deck(1, 9, true)], Some((Side::Left, None))),
            ],
        ),
    ];
    for (case, steps) in cases {
        let virtualdj = VirtualDj::default();
        let (way, mut hears) = rtrb::RingBuffer::new(64);
        virtualdj.lead(way);
        virtualdj.songs([1, 2, 3, 9].map(|song| {
            (
                format!("/{song}.mp3").into(),
                (song < 9).then_some([song; 32]),
            )
        }));
        let mut replay = Replay::of(&virtualdj);
        let mut follow = engine_core::Follow::default();
        for (time, (says, expected)) in (1..).zip(steps) {
            let messages: String = says.iter().copied().map(bytes).collect();
            replay.give(time, messages.as_bytes());
            replay.arrive(time, &mut Vec::new());
            while let Ok(heard) = hears.pop() {
                follow = heard.follow;
            }
            let song = |side: Side| side.of(&follow.sides).song.map(|song| song[0]);
            assert_eq!(
                follow.master.map(|side| (side, song(side))),
                *expected,
                "{case}: after {says:?}"
            );
        }
    }
}
