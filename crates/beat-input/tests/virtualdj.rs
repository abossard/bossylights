//! The bytes of a connection of VirtualDJ in virtual time: each piece waits for its engine
//! time (VDJ-OS2L-LINK), and the reports of the decks give the master song.

use beat_input::{Connection, EventLog, Replay, VirtualDj, play, read};
use engine_core::{DeckEvent, Side, SourceBeat, TempoSource};
use std::collections::HashMap;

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
    /// The deck is at this song time in ms.
    Place(u8, u16),
    /// The deck has no song.
    Eject(u8),
    /// How many decks VirtualDJ has.
    Decks(u8),
    /// It says nothing: another show opens in the desk.
    ShowOpens,
}
use Says::{Crossfader, Deck, Decks, Eject, Master, Place, ShowOpens, Volume};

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
        Place(deck, ms) => of(deck, &[("get_time elapsed absolute", &ms.to_string())]),
        Eject(deck) => of(deck, &[("get_filepath", "\"\""), ("loaded", switch(false))]),
        Crossfader(place) => {
            format!("{{\"evt\":\"subscribed\",\"trigger\":\"crossfader\",\"value\":{place}}}\n")
        }
        Decks(count) => {
            format!("{{\"evt\":\"subscribed\",\"trigger\":\"get_decks\",\"value\":{count}}}\n")
        }
        ShowOpens => String::new(),
    }
}

/// The states of the decks after the events that wait in `came`, which have no other time than `now`.
fn take(
    decks: &mut engine_core::Decks,
    came: &mut rtrb::Consumer<DeckEvent>,
    now: i64,
) -> Vec<DeckEvent> {
    let events: Vec<_> = std::iter::from_fn(|| came.pop().ok()).collect();
    for DeckEvent { at, news } in &events {
        decks.step(at.unwrap_or(now), *news);
    }
    events
}

/// Table 4 of `design/round4/DJ-STATES.md`. After each step: the side of the master song, the song on it,
/// and the place in ms at which it stands while nobody hears it. The song 9 is not in the Song list.
/// Then the list of the events gives another VirtualDJ the same states.
#[test]
fn the_master_song_is_on_the_master_deck_that_plays_and_that_you_can_hear() {
    type Step<'a> = (&'a [Says], Option<(Side, Option<u8>, Option<i64>)>);
    let left = |song| Some((Side::Left, Some(song), None));
    let right = |song| Some((Side::Right, Some(song), None));
    let last_left = |song, place| Some((Side::Left, Some(song), Some(place)));
    let mix = [
        Crossfader(0.5),
        Deck(1, 1, true),
        Master(1, true),
        Deck(2, 2, true),
    ];
    let cases: [(&str, &[Step<'_>]); 17] = [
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
                (&[Volume(2, 0.0), Deck(1, 1, false)], last_left(1, 1000)),
                (&[Volume(2, 1.0), Crossfader(0.0)], last_left(1, 1000)),
                (&[Crossfader(0.1)], right(2)),
            ],
        ),
        (
            "all decks pause",
            &[
                (&mix, left(1)),
                (&[Deck(2, 2, false), Deck(1, 1, false)], last_left(1, 1000)),
            ],
        ),
        (
            "the deck stops and moves, and it plays again",
            &[
                (&mix[..3], left(1)),
                (&[Deck(1, 1, false), Place(1, 5000)], last_left(1, 1000)),
                (&[Place(1, 7000)], last_left(1, 1000)),
                (&[Deck(1, 1, true)], left(1)),
            ],
        ),
        (
            "the deck stops and gets the next song",
            &[
                (&mix[..3], left(1)),
                (&[Deck(1, 1, false)], last_left(1, 1000)),
                (&[Deck(1, 3, false)], last_left(1, 1000)),
                (&[Place(1, 5000)], last_left(1, 1000)),
                (&[Deck(1, 3, true)], left(3)),
            ],
        ),
        (
            "the deck stops and gets the next song in 1 read",
            &[
                (&mix[..3], left(1)),
                (&[Deck(1, 3, false)], last_left(1, 1000)),
            ],
        ),
        (
            "the deck gets the next song and plays on",
            &[(&mix[..3], left(1)), (&[Deck(1, 3, true)], left(3))],
        ),
        (
            "the deck ejects, and another one plays",
            &[
                (&mix[..3], left(1)),
                (&[Eject(1)], last_left(1, 1000)),
                (&[Deck(2, 2, true)], right(2)),
            ],
        ),
        (
            "VirtualDJ has fewer decks",
            &[
                (&[Deck(1, 1, false), Deck(3, 3, true)], left(3)),
                (&[Decks(2)], last_left(3, 1000)),
            ],
        ),
        (
            "the song that the people heard last is on another deck too",
            &[
                (&mix[..3], left(1)),
                (&[Deck(1, 1, false), Deck(2, 1, false)], last_left(1, 1000)),
                (&[Deck(2, 1, true)], right(1)),
            ],
        ),
        (
            "another show opens",
            &[
                (&mix[..3], left(1)),
                (&[ShowOpens], left(1)),
                (&[Deck(1, 1, false)], last_left(1, 1000)),
                (&[ShowOpens], None),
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
                    last_left(1, 1000),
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
                (&[Deck(1, 9, true)], Some((Side::Left, None, None))),
            ],
        ),
    ];
    for (case, steps) in cases {
        let folder = tempfile::tempdir().unwrap();
        let virtualdj = VirtualDj::default();
        virtualdj.log(EventLog::start(folder.path().into(), 0).unwrap());
        let (way, mut hears) = rtrb::RingBuffer::new(256);
        virtualdj.lead(way);
        let mut heard_all = Vec::new();
        virtualdj.songs([1, 2, 3, 9].map(|song| {
            (
                format!("/{song}.mp3").into(),
                (song < 9).then_some([song; 32]),
            )
        }));
        let mut replay = Replay::of(&virtualdj);
        let mut decks = engine_core::Decks::new();
        for (time, (says, expected)) in (1..).zip(steps) {
            let messages: String = says.iter().copied().map(bytes).collect();
            replay.give(time, messages.as_bytes());
            replay.arrive(time, &mut Vec::new());
            if matches!(says, [ShowOpens]) {
                virtualdj.open(None);
            }
            heard_all.extend(take(&mut decks, &mut hears, time));
            let follow = decks.follow();
            let state = |side: Side| {
                let on = side.of(&follow.sides);
                let stands = on.last_heard.map(|at| at / 1_000_000);
                (side, on.song.map(|song| song[0]), stands)
            };
            assert_eq!(
                follow.master.map(state),
                *expected,
                "{case}: after {says:?}"
            );
        }
        // the end of the connection, and then the last lines of the file
        drop((replay, virtualdj));
        heard_all.extend(take(&mut decks, &mut hears, i64::MAX));
        let file = std::fs::read_dir(folder.path()).unwrap().next();
        let again = VirtualDj::default();
        let (way, mut hears) = rtrb::RingBuffer::new(256);
        again.lead(way);
        play(
            read(&file.unwrap().unwrap().path()).unwrap(),
            &again,
            &mut Vec::new(),
        );
        let again: Vec<_> = std::iter::from_fn(|| hears.pop().ok()).collect();
        assert_eq!(again, heard_all, "{case}: the list again");
    }
}

/// What a connection of VirtualDJ does. Each one has a letter.
#[derive(Clone, Copy, Debug)]
enum Does {
    Opens(char),
    /// At this time in ms: deck 1 plays the song with this number, and a beat comes.
    Sends(char, i64, u8),
    Closes(char),
}
use Does::{Closes, Opens, Sends};

/// Table 1 of `design/round4/DJ-STATES.md`. After each step: whether VirtualDJ is connected, the song
/// on deck 1, and how many beats the step gave.
#[test]
fn the_connection_that_counts_gives_the_decks_and_the_beats() {
    type Step = (Does, (bool, Option<u8>, usize));
    let c_sends = [
        (Opens('C'), (true, None, 0)),
        (Sends('C', 0, 1), (true, Some(1), 1)),
    ];
    let both = [
        c_sends[0],
        c_sends[1],
        (Opens('D'), (true, Some(1), 0)),
        (Sends('D', 500, 2), (true, Some(1), 0)),
    ];
    let cases: [(&str, &[Step], &[Step]); 9] = [
        (
            "C sends again",
            &c_sends,
            &[(Sends('C', 10, 3), (true, Some(3), 1))],
        ),
        (
            "C goes on beside D",
            &both,
            &[(Sends('C', 600, 3), (true, Some(3), 1))],
        ),
        ("C closes", &both, &[(Closes('C'), (true, Some(2), 0))]),
        (
            "the last one closes",
            &c_sends,
            &[(Closes('C'), (false, Some(1), 0))],
        ),
        (
            "D closes",
            &both,
            &[
                (Closes('D'), (true, Some(1), 0)),
                (Sends('C', 600, 3), (true, Some(3), 1)),
            ],
        ),
        (
            "C is silent and sends again",
            &both,
            &[(Sends('C', 2000, 3), (true, Some(3), 1))],
        ),
        (
            "C is silent, and then D sends",
            &both,
            &[
                (Sends('D', 999, 2), (true, Some(1), 0)),
                (Sends('D', 1000, 2), (true, Some(2), 1)),
                (Sends('C', 1001, 1), (true, Some(2), 0)),
                (Closes('C'), (true, Some(2), 0)),
            ],
        ),
        (
            "C never sent",
            &[c_sends[0], (Opens('D'), (true, None, 0))],
            &[(Sends('D', 1, 2), (true, Some(2), 1))],
        ),
        (
            "C closes, and D sent after E",
            &both,
            &[
                (Opens('E'), (true, Some(1), 0)),
                (Sends('E', 600, 3), (true, Some(1), 0)),
                (Sends('D', 700, 2), (true, Some(1), 0)),
                (Closes('C'), (true, Some(2), 0)),
            ],
        ),
    ];
    for (case, before, steps) in cases {
        let virtualdj = VirtualDj::default();
        let (way, mut hears) = rtrb::RingBuffer::new(256);
        virtualdj.lead(way);
        virtualdj.songs([1, 2, 3].map(|song| (format!("/{song}.mp3").into(), Some([song; 32]))));
        let mut connections = HashMap::new();
        let mut decks = engine_core::Decks::new();
        for (does, expected) in before.iter().chain(steps) {
            let mut beats = Vec::new();
            match *does {
                Opens(name) => {
                    connections.insert(name, Connection::of(&virtualdj));
                }
                Sends(name, ms, song) => {
                    let bytes = [bytes(Deck(1, song, true)).as_bytes(), BEAT].concat();
                    let connection = connections.get_mut(&name).unwrap();
                    connection.push(ms * 1_000_000, &bytes, &mut beats);
                }
                Closes(name) => drop(connections.remove(&name)),
            }
            take(&mut decks, &mut hears, 0);
            let follow = decks.follow();
            let song = Side::Left.of(&follow.sides).song.map(|song| song[0]);
            let now = (virtualdj.view().is_some(), song, beats.len());
            assert_eq!(now, *expected, "{case}: after {does:?}");
            assert_eq!(follow.linked, expected.0, "{case}: after {does:?}");
        }
    }
}
