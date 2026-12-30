//! DECK-SHOWS: which show of the decks gives light, from the reports of VirtualDJ to the DMX values.
//! The time stands still until the test lets a frame through.

use beat_input::{Replay, SideSongs, VirtualDj};
use cue_stacks::SongMaps;
use engine::Engine;
use engine_core::{
    ChannelNumbers, Color, Command, OtherEnd, PhaseCell, Pixels, Press, SongScope, Target, Text,
    Universes,
};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Cue stack 1 is linked to this song: light 1 is red. The GigBAR 2 is white at full, and its cue also has
/// 2 channel values of the operator: [`STROBE`] and [`RED_LASER`].
const A: [u8; 32] = [1; 32];
/// Cue stack 2 is linked to this song: light 2 is red.
const B: [u8; 32] = [2; 32];
/// A song with no Song link.
const C: [u8; 32] = [3; 32];
/// No track is on the deck.
const NONE: [u8; 32] = [0; 32];

const GIG_BAR: &[u8] = include_bytes!("../../../fixtures/qlcplus/Chauvet/Chauvet-GigBAR-2.qxf");
/// The channel that dims from 0 to 127 and strobes above, with a strobe.
const STROBE: (u16, u8) = (15, 200);
/// The channel of the red laser, with its "On".
const RED_LASER: (u16, u8) = (17, 30);
/// The channel of the green laser: only a colour, an intensity and the value at rest go to it.
const GREEN_LASER: u16 = 18;

#[derive(Clone, Copy, Debug)]
enum Does {
    /// The deck has this song, and it plays or stands. Deck 1 is the master deck.
    Deck(u8, [u8; 32], bool),
    Crossfader(f64),
    LinkLost,
    Open([u8; 32]),
    /// The song opens, and VirtualDJ does not know it yet.
    OpenFirst([u8; 32]),
    Perform(bool),
    Blackout(bool),
}
use Does::{Blackout, Crossfader, Deck, LinkLost, Open, OpenFirst, Perform};

fn path(song: [u8; 32]) -> String {
    format!("/{}.mp3", song[0])
}

fn said(trigger: &str, value: &str) -> String {
    format!("{{\"evt\":\"subscribed\",\"trigger\":\"{trigger}\",\"value\":{value}}}\n")
}

/// What VirtualDJ sends about a deck.
fn deck(number: u8, song: [u8; 32], plays: bool) -> String {
    let switch = |on| if on { "\"on\"" } else { "\"off\"" };
    let file = if song == NONE {
        String::new()
    } else {
        path(song)
    };
    [
        ("get_filepath", format!("\"{file}\"").as_str()),
        ("loaded", switch(song != NONE)),
        ("play", switch(plays)),
        ("masterdeck", switch(number == 1)),
        ("get_pitch_value", "100.0"),
        ("get_time elapsed absolute", "1000.0"),
    ]
    .map(|(trigger, value)| said(&format!("deck {number} {trigger}"), value))
    .concat()
}

/// Each case starts with PERFORM off, the song C open and no deck. Each step has the DMX values of
/// the shows A and B after it, and the open song follows a deck that has it. The strobe and the laser
/// that the operator set in the show A stay as set while it gives light, also at a level below full, and
/// no colour and no intensity turns the other laser on (RIG-VARIETY).
#[test]
fn the_show_of_a_song_goes_with_it_and_the_crossfader_sets_its_level() {
    type Step<'a> = (&'a [Does], [u8; 2]);
    let both_play = [
        Crossfader(0.5),
        Deck(1, A, true),
        Deck(2, B, true),
        Perform(true),
    ];
    let cases: [(&str, OtherEnd, &[Step<'_>]); 8] = [
        (
            "a show between the ends of the crossfader has a part of its light, and Blackout makes it dark",
            OtherEnd::Reveal,
            &[
                (&both_play, [255, 255]),
                (&[Crossfader(0.75)], [128, 255]),
                (&[Crossfader(0.95)], [26, 255]),
                (&[Blackout(true)], [0, 0]),
                (&[Blackout(false)], [26, 255]),
                (&[Crossfader(1.0)], [0, 255]),
                (&[Crossfader(0.25)], [255, 128]),
            ],
        ),
        (
            "a song that goes to the other side keeps its Playhead, and a new song has not run yet",
            OtherEnd::Stay,
            &[
                (&both_play, [255, 255]),
                (&[Deck(1, A, false), Deck(2, B, false)], [255, 255]),
                (&[Deck(1, B, false)], [0, 255]),
                (&[Deck(2, A, false)], [0, 255]),
                (&[Deck(2, A, true)], [255, 255]),
            ],
        ),
        (
            "a song that opens keeps its Playhead",
            OtherEnd::Stay,
            &[
                (&both_play, [255, 255]),
                (&[Deck(2, B, false)], [255, 255]),
                (&[Open(B)], [255, 255]),
                (&[Perform(false)], [0, 255]),
            ],
        ),
        (
            "a song that opens never follows the deck of the song before it",
            OtherEnd::Reveal,
            &[
                (&[Open(A)], [0, 0]),
                (&both_play, [255, 255]),
                (&[OpenFirst(B)], [255, 255]),
                (&[OpenFirst(C)], [255, 255]),
                (&[OpenFirst(A)], [255, 255]),
            ],
        ),
        (
            "2 decks change their songs, and a lost link ends no show",
            OtherEnd::Reveal,
            &[
                (&both_play, [255, 255]),
                (&[Deck(1, B, true), Deck(2, A, true)], [255, 255]),
                (&[LinkLost], [255, 255]),
            ],
        ),
        (
            "a show at the level 0 is no light, so the open song holds its cue",
            OtherEnd::Reveal,
            &[
                (&[Open(A)], [0, 0]),
                (&both_play, [255, 255]),
                (&[Crossfader(0.0)], [255, 0]),
                (&[Deck(1, A, false)], [255, 0]),
                (&[Crossfader(0.5)], [0, 255]),
                (&[Crossfader(0.0), Deck(1, NONE, false)], [255, 0]),
                (&[Deck(1, C, true)], [255, 0]),
                (&[Crossfader(1.0)], [0, 255]),
            ],
        ),
        (
            "the open song has the level of its deck, also when the side of this deck has another song",
            OtherEnd::Reveal,
            &[
                (
                    &[
                        Open(B),
                        Crossfader(0.5),
                        Deck(1, C, true),
                        Deck(3, B, true),
                        Perform(true),
                    ],
                    [0, 255],
                ),
                (&[Crossfader(1.0)], [0, 0]),
                (&[Crossfader(0.75)], [0, 128]),
                (&[Crossfader(0.5), Deck(2, A, true)], [255, 0]),
            ],
        ),
        (
            "with Reveal a song gives no light while its deck stands",
            OtherEnd::Reveal,
            &[
                (&both_play, [255, 255]),
                (&[Deck(2, B, false)], [255, 0]),
                (&[Deck(2, B, true)], [255, 255]),
                (&[Perform(false)], [0, 0]),
            ],
        ),
    ];
    let library = [fixture_library::parse("Chauvet-GigBAR-2.qxf", GIG_BAR).unwrap()];
    let text = |of| Text::new(of).unwrap();
    for (case, other_end, steps) in cases {
        let (mut engine, mut sender, wakes) =
            Engine::start_virtual(Universes::ONE, Box::new(outputs::open)).unwrap();
        let virtualdj = VirtualDj::default();
        let sides = Arc::new(Mutex::new(None::<SideSongs>));
        let told = Arc::clone(&sides);
        virtualdj.tell_sides(move |songs| *told.lock().unwrap() = Some(songs));
        virtualdj.lead(engine.follows().unwrap());
        virtualdj.songs([A, B, C].map(|song| (path(song).into(), Some(song))));
        let mut replay = Replay::of(&virtualdj);
        let mut at = Duration::from_millis(100);

        sender
            .send(Command::PatchStrip {
                name: Text::new("Strip").unwrap(),
                pixels: Pixels::try_from(2).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
            })
            .unwrap();
        let gig_bar = Command::Patch {
            name: text("GigBAR"),
            maker: text("Chauvet"),
            model: text("GigBAR 2"),
            mode: text("11-channel"),
            at: ChannelNumbers {
                universe: 1,
                address: 11,
            },
        };
        sender.begin(gig_bar, &library).unwrap();
        for (song, number) in [(A, 1), (B, 2)] {
            sender.open_song(song, SongMaps::default()).unwrap();
            if song == A {
                let target = Target::Fixture { fixture: 2 };
                let set = |(address, value)| Command::SetChannel {
                    channel: ChannelNumbers {
                        universe: 1,
                        address,
                    },
                    value,
                };
                for command in [
                    Command::SetColour {
                        target: target.clone(),
                        red: u16::MAX,
                        green: u16::MAX,
                        blue: u16::MAX,
                    },
                    Command::SetIntensity {
                        target,
                        intensity: u16::MAX,
                    },
                    set(STROBE),
                    set(RED_LASER),
                ] {
                    sender.send(command).unwrap();
                }
            }
            for command in [
                Command::SetColour {
                    target: Target::Light {
                        light: number.into(),
                    },
                    red: u16::MAX,
                    green: 0,
                    blue: 0,
                },
                Command::Record,
                Command::ReleaseAll,
                Command::PutPhaseStack {
                    cell: PhaseCell::Song {
                        of: SongScope::Whole,
                        hit: false,
                    },
                    stack: number,
                    alone: false,
                },
            ] {
                sender.send(command).unwrap();
            }
        }
        sender.send(Command::SetOtherEnd { other_end }).unwrap();
        sender.open_song(C, SongMaps::default()).unwrap();
        virtualdj.open(Some(C));

        let (mut decks, mut open, mut performs) = ([NONE; 3], C, false);
        for (does, lit) in std::iter::once(&(&[][..], [0, 0])).chain(steps) {
            for &act in *does {
                let bytes = match act {
                    Deck(number, song, plays) => {
                        decks[usize::from(number) - 1] = song;
                        deck(number, song, plays)
                    }
                    Crossfader(place) => said("crossfader", &format!("{place:?}")),
                    LinkLost => String::new(),
                    Open(song) | OpenFirst(song) => {
                        sender.open_song(song, SongMaps::default()).unwrap();
                        if matches!(act, Open(_)) {
                            virtualdj.open(Some(song));
                        }
                        open = song;
                        continue;
                    }
                    Blackout(on) => {
                        sender
                            .send(Command::Blackout {
                                on,
                                press: Press::Flash,
                            })
                            .unwrap();
                        continue;
                    }
                    Perform(on) => {
                        sender.perform_song(on).unwrap();
                        performs = on;
                        continue;
                    }
                };
                let now = i64::try_from(at.as_nanos()).unwrap();
                replay.give(now, bytes.as_bytes());
                replay.arrive(now, &mut Vec::new());
            }
            let told = sides.lock().unwrap().take();
            if let Some(songs) = told {
                let songs = songs.map(|song| song.map(|song| (song, SongMaps::default())));
                sender.deck_songs(songs).unwrap();
            }
            // a song starts to run in the first frame, and gives light in the next one
            for _ in 0..2 {
                engine.latest(); // asks for the picture of the next frame
                wakes.wake_at(at).unwrap();
                at += Duration::from_millis(25);
                wakes.set_time(at);
            }
            let picture = engine.latest();
            assert_eq!(
                [picture.sent(1, 1), picture.sent(1, 4)],
                *lit,
                "{case}: the shows A and B after {does:?}"
            );
            let set = |(_, value): (u16, u8)| if lit[0] > 0 { value } else { 0 };
            assert_eq!(
                [STROBE.0, RED_LASER.0, GREEN_LASER].map(|address| picture.sent(1, address)),
                [set(STROBE), set(RED_LASER), 0],
                "{case}: the strobe and the 2 lasers after {does:?}"
            );
            let follows = picture.performance().playhead().followed();
            let has_it = |deck: u8| decks[usize::from(deck) - 1] == open;
            assert!(
                follows.map_or(!performs || !decks.contains(&open), |deck| performs
                    && has_it(deck.number)),
                "{case}: the open song {} follows {follows:?} after {does:?}",
                open[0]
            );
            assert!(
                picture.active_plays().all(|play| play.stack().is_none()),
                "{case}: the show of a song is no cue stack, after {does:?}"
            );
        }
        wakes.run();
    }
}
