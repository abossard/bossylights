//! DECK-SHOWS: which show of the decks gives light, from the reports of VirtualDJ to the DMX values.
//! The time stands still until the test lets a frame through.

use beat_input::{Came, EventLog, Replay, VirtualDj, read};
use cue_stacks::{Deed, Pass, PhaseMap, SongMaps};
use engine::{Engine, Sender, Wakes};
use engine_core::{
    ChannelNumbers, Color, Command, OtherEnd, PhaseCell, PhaseLabel, Pixels, Press, SelectedGrid,
    SongScope, Target, Text, Universes,
};
use show::Edit;
use std::time::Duration;

/// Cue stack 1 is linked to this song: light 1 is red. The GigBAR 2 is white at full, and its cue also has
/// 2 channel values of the operator: [`STROBE`] and [`RED_LASER`].
const A: [u8; 32] = [1; 32];
/// Cue stack 2 is linked to this song: light 2 is red.
const B: [u8; 32] = [2; 32];
/// A song with no Song link.
const C: [u8; 32] = [3; 32];
/// The cue stacks of the takes of A and B.
const TAKE_A: u16 = 3;
const TAKE_B: u16 = 4;
const MASTER_1_ON: Does = Says(1, "masterdeck", "\"on\"");
const MASTER_1_OFF: Does = Says(1, "masterdeck", "\"off\"");
const MASTER_2_ON: Does = Says(2, "masterdeck", "\"on\"");
const MASTER_2_OFF: Does = Says(2, "masterdeck", "\"off\"");
const FULL_SONG: PhaseCell = PhaseCell::Song {
    of: SongScope::Whole,
    hit: false,
};
/// No track is on the deck.
const NONE: [u8; 32] = [0; 32];

const GIG_BAR: &[u8] = include_bytes!("../../../fixtures/qlcplus/Chauvet/Chauvet-GigBAR-2.qxf");
/// A moving head from channel 61 on: the intensity, the strobe, pan, tilt, their speed and the colour wheel.
const SPOT: &[u8] = include_bytes!("../../../fixtures/qlcplus/Shehds/Shehds-LED-Spot-100W.qxf");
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
    /// VirtualDJ says 1 thing about the deck: a trigger and its value.
    Says(u8, &'static str, &'static str),
    Crossfader(f64),
    LinkLost,
    Open([u8; 32]),
    /// The song opens, and VirtualDJ does not know it yet.
    OpenFirst([u8; 32]),
    Perform(bool),
    Blackout(bool),
    /// Off on the cue stack with this number.
    /// Stop in Running at a song that is not the one that plays.
    StopSong([u8; 32]),
    Off(u16),
    /// A tap on the button of the cue stack with this number, which has this press.
    Tap(Press, u16),
    StopAll,
    ReleaseAll,
    /// Tap in the dock, which sets the tempo.
    TapTempo,
    /// Automatic in Tempo: the source gives the tempo again.
    AutomaticTempo,
    /// Play, which the desk takes or not.
    Play(bool),
    /// The same show opens again, so no song is open.
    ShowOpens,
    /// So many frames of 25 ms go by.
    Wait(usize),
    /// The Playhead of the open song goes to this song time in ms.
    Jump(u64),
    /// The speed of the player of the desk.
    Speed(u8),
    AutoDj(bool),
    /// The edits of the show, as a client sends them.
    Edits(&'static str),
    /// 1 edit of the cues of the open song, as a client sends it.
    Cues(&'static str),
    /// Record live recorded in the song C that this cue stack plays from here to there, in ms.
    Recorded(u16, u64, u64),
    /// This cue stack comes to the open song, for the full song.
    Link(u16),
    /// It goes from there.
    Unlink(u16),
}
use Does::{
    AutoDj, AutomaticTempo, Blackout, Crossfader, Cues, Deck, Edits, Jump, Link, LinkLost, Off,
    Open, OpenFirst, Perform, Play, Recorded, ReleaseAll, Says, ShowOpens, Speed, StopAll,
    StopSong, Tap, TapTempo, Unlink, Wait,
};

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

fn text(of: &str) -> Text {
    Text::new(of).unwrap()
}

/// The engine with the show of the songs A and B, and a VirtualDJ. PERFORM is off, the song C is open and
/// no deck has a song.
struct Desk {
    engine: Engine,
    sender: Sender,
    wakes: Wakes,
    virtualdj: VirtualDj,
    replay: Replay,
    /// The songs of the sides, and the one that stays on, that the front took last.
    songs: ([Option<[u8; 32]>; 2], Option<[u8; 32]>),
    /// The phases of each song.
    maps: SongMaps,
    at: Duration,
}

impl Desk {
    fn new(other_end: OtherEnd) -> Self {
        let (mut engine, mut sender, wakes) =
            Engine::start_virtual(Universes::ONE, Box::new(outputs::open)).unwrap();
        let virtualdj = VirtualDj::default();
        virtualdj.lead(engine.decks().unwrap());
        virtualdj.songs([A, B, C].map(|song| (path(song).into(), Some(song))));
        let replay = Replay::of(&virtualdj);
        for (name, pixels, address) in [("Strip", 2, 1), ("Take A", 1, 31), ("Take B", 1, 41)] {
            let strip = Command::PatchStrip {
                name: text(name),
                pixels: Pixels::try_from(pixels).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address,
                },
            };
            sender.send(strip).unwrap();
        }
        let library = [
            ("Chauvet-GigBAR-2.qxf", GIG_BAR),
            ("Shehds-LED-Spot-100W.qxf", SPOT),
        ]
        .map(|(file, definition)| fixture_library::parse(file, definition).unwrap());
        for (maker, model, mode, address) in [
            ("Chauvet", "GigBAR 2", "11-channel", 11),
            ("Shehds", "LED Spot 100W", "14 Channel", 61),
        ] {
            let patch = Command::Patch {
                name: text(model),
                maker: text(maker),
                model: text(model),
                mode: text(mode),
                at: ChannelNumbers {
                    universe: 1,
                    address,
                },
            };
            sender.begin(patch, &library).unwrap();
        }
        for (song, number) in [(A, 1), (B, 2)] {
            sender.open_song(song, SongMaps::default()).unwrap();
            if song == A {
                let target = Target::Fixture { fixture: 4 };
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
            record_red(&mut sender, Target::Light { light: number });
            let whole = Command::PutPhaseStack {
                cell: FULL_SONG,
                stack: u16::try_from(number).unwrap(),
                alone: false,
            };
            sender.send(whole).unwrap();
        }
        sender.send(Command::SetOtherEnd { other_end }).unwrap();
        sender.open_song(C, SongMaps::default()).unwrap();
        virtualdj.open(Some(C));
        Self {
            engine,
            sender,
            wakes,
            virtualdj,
            replay,
            songs: ([None; 2], None),
            maps: SongMaps::default(),
            at: Duration::from_millis(100),
        }
    }

    fn does(&mut self, act: Does) {
        let bytes = match act {
            Deck(number, song, plays) => deck(number, song, plays),
            Says(number, trigger, value) => said(&format!("deck {number} {trigger}"), value),
            Crossfader(place) => said("crossfader", &format!("{place:?}")),
            LinkLost => String::new(),
            Open(song) | OpenFirst(song) => {
                self.sender.open_song(song, self.maps.clone()).unwrap();
                if matches!(act, Open(_)) {
                    self.virtualdj.open(Some(song));
                }
                return;
            }
            Blackout(on) => {
                let press = Press::Flash;
                return self.send(Command::Blackout { on, press });
            }
            Perform(on) => return self.sender.perform_song(on).unwrap(),
            StopSong(song) => return self.sender.stop_song_beside(song).unwrap(),
            Off(stack) => return self.send(Command::StopStack { stack }),
            Tap(press, stack) => {
                self.send(Command::SetButtonPress { stack, press });
                self.send(Command::PressButton { stack });
                return self.send(Command::ReleaseButton { stack });
            }
            Wait(count) => return self.frames(count),
            Speed(speed) => return self.sender.speed_song(speed).unwrap(),
            Jump(at) => return self.sender.jump_song(Duration::from_millis(at)).unwrap(),
            AutoDj(on) => return self.send(Command::SetAutoDj { on }),
            Edits(edits) => {
                let edits: Vec<Edit> = serde_json::from_str(edits).unwrap();
                let change = self.sender.base().prepare_change(&edits, Ok).unwrap();
                self.sender.admit(change).unwrap();
                return;
            }
            Cues(edit) => {
                let edit = serde_json::from_str(edit).unwrap();
                return self.send(Command::EditSongCues { edit });
            }
            Recorded(stack, from, to) => {
                let (full, holds, at_once) = (None, None, false);
                let mut pass = Pass::starting(Duration::ZERO, []);
                for (at, deed) in [
                    (from, Deed::On { stack, full, holds }),
                    (to, Deed::Off { stack, at_once }),
                ] {
                    pass.press(Duration::from_millis(at), deed, |_| text("stack"));
                }
                let take = (self.sender.base()).prepare_take(C, 1, &[pass], true, "");
                self.sender.admit(take).unwrap();
                return;
            }
            Link(stack) => {
                return self.send(Command::PutPhaseStack {
                    cell: FULL_SONG,
                    stack,
                    alone: true,
                });
            }
            Unlink(stack) => {
                return self.send(Command::RemovePhaseStack {
                    cell: FULL_SONG,
                    stack,
                });
            }
            StopAll => return self.send(Command::StopAll),
            TapTempo => return self.send(Command::TapTempo),
            AutomaticTempo => return self.send(Command::AutomaticTempo),
            ReleaseAll => return self.send(Command::ReleaseAll),
            Play(takes) => return assert_eq!(self.sender.play_song().is_ok(), takes, "Play"),
            ShowOpens => {
                let base = self.sender.show_base().unwrap();
                let (patch, show) = (self.sender.patch(), self.sender.show());
                let show = base.prepare(
                    (*patch).clone(),
                    (*show).clone(),
                    self.sender.group_masters(),
                );
                self.sender.replace_show(show.unwrap()).unwrap();
                return self.virtualdj.open(None);
            }
        };
        let now = i64::try_from(self.at.as_nanos()).unwrap();
        self.replay.give(now, bytes.as_bytes());
        self.replay.arrive(now, &mut Vec::new());
    }

    fn send(&mut self, command: Command) {
        let text = serde_json::to_string(&command).unwrap();
        self.virtualdj.pressed(self.at, &text);
        self.sender.send(command).unwrap();
    }

    /// The output thread takes the events of the decks, the front takes the songs of the sides, and `count`
    /// frames come.
    fn frames(&mut self, count: usize) {
        self.wake();
        let state = self.engine.latest().performance();
        let sides = state.sides().map(engine_core::Playhead::song);
        let stays_on = state.stays_on().and_then(engine_core::Playhead::song);
        if self.songs != (sides, stays_on) {
            self.songs = (sides, stays_on);
            let songs = sides.map(|song| song.map(|song| (song, self.maps.clone())));
            self.sender.deck_songs(songs, stays_on).unwrap();
        }
        for _ in 0..count {
            self.wake();
            self.at += Duration::from_millis(25);
            self.wakes.set_time(self.at);
        }
    }

    fn wake(&mut self) {
        self.engine.latest(); // asks for the picture of the next frame
        self.wakes.wake_at(self.at).unwrap();
    }
}

/// Records a cue stack in which `target` is red.
fn record_red(sender: &mut Sender, target: Target) {
    let red = Command::SetColour {
        target,
        red: u16::MAX,
        green: 0,
        blue: 0,
    };
    for command in [red, Command::Record, Command::ReleaseAll] {
        sender.send(command).unwrap();
    }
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
            "a show at the level 0 is no light, and the open song has none beside a master song, also one with no cues",
            OtherEnd::Reveal,
            &[
                (&[Open(A)], [0, 0]),
                (&both_play, [255, 255]),
                (&[Crossfader(0.0)], [255, 0]),
                (&[Deck(1, A, false)], [255, 0]),
                (&[Crossfader(0.5)], [0, 255]),
                (&[Crossfader(0.0), Deck(1, NONE, false)], [0, 0]),
                (&[Deck(1, C, true)], [0, 255]),
                (&[Crossfader(1.0)], [0, 255]),
            ],
        ),
        (
            "the side of the master deck has only the song of this deck, also beside the open song",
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
                    [0, 0],
                ),
                (&[Deck(2, A, true)], [255, 0]),
                (&[MASTER_1_OFF, Says(3, "masterdeck", "\"on\"")], [255, 255]),
                (&[Crossfader(0.75)], [255, 128]),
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
    for (case, other_end, steps) in cases {
        let mut desk = Desk::new(other_end);
        let (mut decks, mut open, mut performs) = ([NONE; 3], C, false);
        for (does, lit) in std::iter::once(&(&[][..], [0, 0])).chain(steps) {
            for &act in *does {
                match act {
                    Deck(number, song, _) => decks[usize::from(number) - 1] = song,
                    Open(song) | OpenFirst(song) => open = song,
                    Perform(on) => performs = on,
                    Says(..) | Crossfader(_) | LinkLost | Blackout(_) | Off(_) | Tap(..)
                    | StopAll | StopSong(_) | ReleaseAll | TapTempo | AutomaticTempo | Play(_)
                    | ShowOpens | Wait(_) | Jump(_) | Speed(_) | AutoDj(_) | Edits(_) | Cues(_)
                    | Recorded(..) | Link(_) | Unlink(_) => {}
                }
                desk.does(act);
            }
            // a song starts to run in the first frame, and gives light in the next one
            desk.frames(2);
            let picture = desk.engine.latest();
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
        desk.wakes.run();
    }
}

/// The place of deck 1 in its song, in ms.
const fn at(place: &'static str) -> Does {
    Says(1, "get_time elapsed absolute", place)
}

/// A song with a take has its cue stack for the full song, and its take has a cue stack that it turns on at
/// its start. The take of A turns it off at 3 s, on at 5 s and off at 7 s. The song C is open and has nothing. Each step has the DMX values of the cues of A and B, and
/// then of their takes, in the next frame.
#[test]
fn only_the_master_song_plays_its_take() {
    type Step<'a> = (&'a [Does], [[u8; 2]; 2]);
    let mix = [
        Crossfader(0.7),
        Deck(1, A, true),
        Deck(2, B, true),
        Perform(true),
    ];
    let toggle = Tap(Press::Toggle, TAKE_A);
    let hybrid = Tap(Press::Hybrid, TAKE_A);
    let one = [Crossfader(0.0), Deck(1, A, true), Perform(true)];
    // the people hear only C, which has no cues
    let next = [Deck(2, C, true), MASTER_1_OFF, MASTER_2_ON, Crossfader(1.0)];
    let cases: [(&str, &[Step<'_>]); 31] = [
        (
            "Stop at the song beside the master song",
            &[
                (&mix, [[153, 255], [255, 0]]),
                (&[StopSong(A)], [[153, 255], [255, 0]]),
                (&[StopSong(B)], [[153, 0], [255, 0]]),
                (&[Crossfader(0.5), Open(B)], [[255, 0], [255, 0]]),
                (&[Crossfader(0.7), Open(C)], [[153, 0], [255, 0]]),
                (&[MASTER_1_OFF, MASTER_2_ON], [[153, 255], [0, 255]]),
                (&[MASTER_2_OFF, MASTER_1_ON], [[153, 255], [255, 0]]),
                (&[StopSong(B)], [[153, 0], [255, 0]]),
                (
                    &[Deck(2, C, true), Wait(1), Deck(2, B, true), Wait(1)],
                    [[153, 255], [255, 0]],
                ),
                (
                    &[StopSong(B), Perform(false), Perform(true)],
                    [[153, 255], [255, 0]],
                ),
            ],
        ),
        (
            "a song with no cues on the other deck, and the song before stays on where the people heard it last",
            &[
                (&one, [[255, 0], [255, 0]]),
                (&next, [[255, 0], [255, 0]]),
                (
                    &[Says(1, "play", "\"off\""), at("4000.0")],
                    [[255, 0], [255, 0]],
                ),
                (&[Wait(120)], [[255, 0], [255, 0]]),
                (&[Deck(1, NONE, false)], [[255, 0], [255, 0]]),
                (&[Deck(1, B, false), Wait(1)], [[255, 0], [255, 0]]),
                (
                    &[Deck(1, B, true), MASTER_1_OFF, Crossfader(0.9)],
                    [[255, 51], [255, 0]],
                ),
                (&[Deck(1, B, false)], [[255, 0], [255, 0]]),
                (&[Open(B)], [[255, 0], [255, 0]]),
                (&[Tap(Press::Toggle, TAKE_B)], [[255, 0], [255, 255]]),
                (&[Off(TAKE_A)], [[255, 0], [0, 255]]),
                (&[ReleaseAll], [[255, 0], [255, 0]]),
                (
                    &[MASTER_2_OFF, Crossfader(0.0), Deck(1, B, true)],
                    [[0, 255], [0, 255]],
                ),
            ],
        ),
        (
            "a song with no cues on the same deck, until it has a cue stack",
            &[
                (&one, [[255, 0], [255, 0]]),
                (&[Deck(1, C, true)], [[255, 0], [255, 0]]),
                (&[Wait(120)], [[255, 0], [255, 0]]),
                (&[Link(2)], [[0, 255], [0, 0]]),
                (&[Unlink(2)], [[0, 0], [0, 0]]),
            ],
        ),
        (
            "the song that stays on is heard again, beside the song with no cues and then as the master song",
            &[
                (&one, [[255, 0], [255, 0]]),
                (&next, [[255, 0], [255, 0]]),
                (&[at("4000.0")], [[255, 0], [255, 0]]),
                (&[Crossfader(0.7)], [[255, 0], [0, 0]]),
                (&[MASTER_2_OFF, MASTER_1_ON], [[153, 0], [0, 0]]),
            ],
        ),
        (
            "Stop at the song that stays on, and it gives light again when it is the master song",
            &[
                (&one, [[255, 0], [255, 0]]),
                (&next, [[255, 0], [255, 0]]),
                (&[StopSong(A)], [[0, 0], [0, 0]]),
                (&[Crossfader(0.5)], [[0, 0], [0, 0]]),
                (&[MASTER_2_OFF, MASTER_1_ON], [[255, 0], [255, 0]]),
            ],
        ),
        (
            "Stop all while the song plays, and then the deck plays again: only PERFORM gives light again",
            &[
                (&one, [[255, 0], [255, 0]]),
                (&[StopAll], [[0, 0], [0, 0]]),
                (&[at("5050.0")], [[0, 0], [0, 0]]),
                (&[Deck(1, A, false)], [[0, 0], [0, 0]]),
                (&[Deck(1, A, true)], [[0, 0], [0, 0]]),
                (&[Perform(true), Wait(2)], [[255, 0], [255, 0]]),
            ],
        ),
        (
            "Stop all while the deck of the song is paused, and then the deck plays again",
            &[
                (&one, [[255, 0], [255, 0]]),
                (&[Deck(1, A, false)], [[255, 0], [255, 0]]),
                (&[StopAll], [[0, 0], [0, 0]]),
                (&[Deck(1, A, true)], [[0, 0], [0, 0]]),
            ],
        ),
        (
            "Stop all while a song only stays on",
            &[
                (&one, [[255, 0], [255, 0]]),
                (&next, [[255, 0], [255, 0]]),
                (&[StopAll], [[0, 0], [0, 0]]),
                (&[Crossfader(0.5)], [[0, 0], [0, 0]]),
                (&[MASTER_2_OFF, MASTER_1_ON], [[0, 0], [0, 0]]),
            ],
        ),
        (
            "the song that stays on loses its cues",
            &[
                (&one, [[255, 0], [255, 0]]),
                (&[Open(A)], [[255, 0], [255, 0]]),
                (&next, [[255, 0], [255, 0]]),
                (&[Unlink(1)], [[0, 0], [255, 0]]),
                (
                    &[Edits(r#"[{ "Remove": { "kind": "Stack", "id": 3 } }]"#)],
                    [[0, 0], [0, 0]],
                ),
            ],
        ),
        (
            "PERFORM goes off and on while a song stays on",
            &[
                (&one, [[255, 0], [255, 0]]),
                (&next, [[255, 0], [255, 0]]),
                (&[Perform(false), Perform(true), Wait(2)], [[0, 0], [0, 0]]),
            ],
        ),
        (
            "another show opens while a song stays on",
            &[
                (&one, [[255, 0], [255, 0]]),
                (&next, [[255, 0], [255, 0]]),
                (&[ShowOpens, Wait(2)], [[0, 0], [0, 0]]),
            ],
        ),
        (
            "the next song on the deck changes nothing before it plays",
            &[
                (&one, [[255, 0], [255, 0]]),
                (
                    &[Says(1, "play", "\"off\""), at("4000.0")],
                    [[255, 0], [255, 0]],
                ),
                (&[Deck(1, B, false)], [[255, 0], [255, 0]]),
                (&[Wait(20)], [[255, 0], [255, 0]]),
                (&[Deck(1, B, true), Wait(1)], [[0, 255], [0, 255]]),
            ],
        ),
        (
            "a deck that starts and tells no song time goes on after 1 s",
            &[
                (&[Deck(1, A, false), one[0], one[2]], [[0, 0], [0, 0]]),
                (&[Says(1, "play", "\"on\"")], [[0, 0], [0, 0]]),
                (&[Wait(38), Says(1, "volume", "1.0")], [[0, 0], [0, 0]]),
                (
                    &[Wait(4), Says(1, "volume", "0.9"), Wait(2)],
                    [[230, 0], [255, 0]],
                ),
                (&[Wait(50)], [[230, 0], [0, 0]]),
            ],
        ),
        (
            "with no connection a deck plays on after an Off of the take",
            &[
                (
                    &[one[0], Says(1, "get_songlength", "9"), one[1], one[2]],
                    [[255, 0], [255, 0]],
                ),
                (&[at("2900.0"), LinkLost], [[255, 0], [255, 0]]),
                (&[Wait(10)], [[255, 0], [0, 0]]),
            ],
        ),
        (
            "with no connection a deck stands at the end of its song",
            &[
                (
                    &[one[0], Says(1, "get_songlength", "1"), one[1], one[2]],
                    [[255, 0], [255, 0]],
                ),
                (&[at("1900.0"), LinkLost], [[255, 0], [255, 0]]),
                (&[Wait(100)], [[255, 0], [255, 0]]),
            ],
        ),
        (
            "another master deck",
            &[
                (&mix, [[153, 255], [255, 0]]),
                (&[MASTER_1_OFF, MASTER_2_ON], [[153, 255], [0, 255]]),
                (&[Crossfader(0.2)], [[255, 102], [0, 255]]),
            ],
        ),
        (
            "the master song keeps its light while no deck plays",
            &[
                (&mix, [[153, 255], [255, 0]]),
                (
                    &[Says(2, "volume", "0.0"), Says(1, "play", "\"off\"")],
                    [[153, 0], [255, 0]],
                ),
                (&[Says(1, "volume", "0.0")], [[0, 0], [255, 0]]),
                (&[Says(2, "volume", "0.5")], [[0, 128], [0, 255]]),
            ],
        ),
        (
            "Off on a cue stack of the take",
            &[
                (&mix, [[153, 255], [255, 0]]),
                (&[Off(TAKE_A)], [[153, 255], [0, 0]]),
                (&[MASTER_1_OFF, MASTER_2_ON], [[153, 255], [0, 255]]),
                (&[MASTER_2_OFF, MASTER_1_ON], [[153, 255], [255, 0]]),
            ],
        ),
        (
            "another song opens",
            &[
                (&mix, [[153, 255], [255, 0]]),
                (&[Open(B)], [[153, 255], [255, 0]]),
                (&[Open(A)], [[153, 255], [255, 0]]),
            ],
        ),
        (
            "Toggle on the cue stack that the take has on, and 50 ms after its Off and its On",
            &[
                (&mix, [[153, 255], [255, 0]]),
                (&[toggle], [[153, 255], [0, 0]]),
                (&[at("3050.0")], [[153, 255], [0, 0]]),
                (&[toggle], [[153, 255], [0, 0]]),
                (&[at("5050.0")], [[153, 255], [255, 0]]),
                (&[toggle], [[153, 255], [255, 0]]),
                (&[at("7600.0")], [[153, 255], [255, 0]]),
                (&[toggle], [[153, 255], [0, 0]]),
                (&[toggle], [[153, 255], [255, 0]]),
            ],
        ),
        (
            "Hybrid 50 ms after an On and 50 ms after an Off, and more than 1 beat after them",
            &[
                (&mix, [[153, 255], [255, 0]]),
                (&[at("5050.0")], [[153, 255], [255, 0]]),
                (&[hybrid], [[153, 255], [255, 0]]),
                (&[at("7050.0")], [[153, 255], [255, 0]]),
                (&[hybrid], [[153, 255], [0, 0]]),
                (&[hybrid], [[153, 255], [0, 0]]),
                (&[at("7600.0")], [[153, 255], [0, 0]]),
                (&[hybrid], [[153, 255], [255, 0]]),
            ],
        ),
        (
            "Off, then a loop that starts after the On",
            &[
                (&mix, [[153, 255], [255, 0]]),
                (&[Off(TAKE_A)], [[153, 255], [0, 0]]),
                (&[at("600.0")], [[153, 255], [0, 0]]),
                (&[at("5050.0")], [[153, 255], [255, 0]]),
            ],
        ),
        (
            "Stop all stops his cue stacks and the songs of both decks",
            &[
                (&mix, [[153, 255], [255, 0]]),
                (&[Tap(Press::Toggle, TAKE_B)], [[153, 255], [255, 255]]),
                (&[StopAll], [[0, 0], [0, 0]]),
                (&[at("5050.0")], [[0, 0], [0, 0]]),
            ],
        ),
        (
            "Release all leaves only the recording",
            &[
                (&mix, [[153, 255], [255, 0]]),
                (
                    &[Off(TAKE_A), Tap(Press::Toggle, TAKE_B)],
                    [[153, 255], [0, 255]],
                ),
                (&[ReleaseAll], [[153, 255], [255, 0]]),
            ],
        ),
        (
            "PERFORM with no open song, and then songs open",
            &[
                (
                    &[ShowOpens, mix[0], mix[1], mix[2], mix[3]],
                    [[153, 255], [255, 0]],
                ),
                (&[Off(TAKE_A)], [[153, 255], [0, 0]]),
                (&[Open(A)], [[153, 255], [0, 0]]),
                (&[Open(C)], [[153, 255], [0, 0]]),
            ],
        ),
        (
            "Play starts the open song when no deck plays",
            &[
                (&[Open(A)], [[0, 0], [0, 0]]),
                (&mix, [[153, 255], [255, 0]]),
                (&[Play(false)], [[153, 255], [255, 0]]),
                (
                    &[Says(2, "play", "\"off\""), Says(1, "play", "\"off\"")],
                    [[153, 0], [255, 0]],
                ),
                (&[Play(true)], [[255, 0], [255, 0]]),
            ],
        ),
        (
            "with PERFORM on, the player of the desk goes on until a deck plays",
            &[
                (&[Open(A), Play(true)], [[255, 0], [255, 0]]),
                (&[Perform(true)], [[255, 0], [255, 0]]),
                (&[Deck(2, B, false)], [[255, 0], [255, 0]]),
                (&[Wait(120)], [[255, 0], [0, 0]]),
                (&[mix[0], mix[1], mix[2]], [[153, 255], [255, 0]]),
                (&[Perform(false)], [[255, 0], [255, 0]]),
            ],
        ),
        (
            "Stop all while the player of the desk has a song and PERFORM waits, and then a deck plays",
            &[
                (&[Open(A), Play(true), Perform(true)], [[255, 0], [255, 0]]),
                (&[StopAll], [[0, 0], [0, 0]]),
                (&[Deck(2, B, true), Crossfader(0.5)], [[0, 0], [0, 0]]),
            ],
        ),
        (
            "Stop all while the player of the desk has a song behind the open one",
            &[
                (&[Open(A), Play(true), Open(C)], [[255, 0], [255, 0]]),
                (&[StopAll], [[0, 0], [0, 0]]),
                (&[Wait(120)], [[0, 0], [0, 0]]),
            ],
        ),
        (
            "PERFORM comes on and goes off while a song plays behind the open one",
            &[
                (&[Open(A), Play(true)], [[255, 0], [255, 0]]),
                (&[Open(C)], [[255, 0], [255, 0]]),
                (&[Perform(true)], [[255, 0], [255, 0]]),
                (&[Open(B)], [[255, 0], [255, 0]]),
                (&[Perform(false)], [[255, 0], [255, 0]]),
                (&[Perform(true)], [[255, 0], [255, 0]]),
                (&[Crossfader(1.0), Deck(2, B, true)], [[0, 255], [0, 255]]),
            ],
        ),
        (
            "PERFORM goes off",
            &[
                (&mix, [[153, 255], [255, 0]]),
                (&[Perform(false)], [[0, 0], [0, 0]]),
            ],
        ),
    ];
    for (case, steps) in cases {
        let mut desk = Desk::new(OtherEnd::Reveal);
        for (song, take, stack, fixture) in [(A, 1, TAKE_A, 2), (B, 2, TAKE_B, 3)] {
            record_red(&mut desk.sender, Target::Fixture { fixture });
            let mut pass = Pass::starting(Duration::ZERO, []);
            let (full, holds) = (None, None);
            let on = Deed::On { stack, full, holds };
            pass.press(Duration::ZERO, on.clone(), |_| text("stack"));
            if song == A {
                let at_once = false;
                let off = Deed::Off { stack, at_once };
                for (at, deed) in [(3, off.clone()), (5, on), (7, off)] {
                    pass.press(Duration::from_secs(at), deed, |_| text("stack"));
                }
            }
            let take = desk
                .sender
                .base()
                .prepare_take(song, take, &[pass], true, "");
            desk.sender.admit(take).unwrap();
        }
        // the songs run and give light before the first step ends
        let mut frames = 2;
        for (does, lit) in steps {
            for &act in *does {
                desk.does(act);
            }
            desk.frames(frames);
            frames = 1;
            let picture = desk.engine.latest();
            assert_eq!(
                [[1, 4], [31, 41]].map(|channels| channels.map(|at| picture.sent(1, at))),
                *lit,
                "{case}: after {does:?}"
            );
        }
        desk.wakes.run();
    }
}

/// The rules select cue stack 2 in the Intro, from 0 to 8 s, and cue stack 1 in the Drop, from 8 to 16 s.
/// Each case has 2 channels, as a rule those of the cue stacks 1 and 2, and each step has their DMX values. 2 frames
/// go by after each step.
#[test]
fn with_auto_dj_the_cue_stack_changes_at_the_bar() {
    type Step<'a> = (&'a [Does], [u8; 2]);
    const RULES: Does = Edits(
        r#"[{ "Put": { "new": 1, "is": { "Rule": { "place": { "path": [{ "is": "Intro" }], "at": 0 }, "stacks": [2] } } } },
            { "Put": { "new": 2, "is": { "Rule": { "place": { "path": [{ "is": "Drop" }], "at": 0 }, "stacks": [1] } } } }]"#,
    );
    const FADE_IN: Does =
        Edits(r#"[{ "Set": { "of": { "kind": "Cue", "id": 2 }, "to": { "fade_in": 1 } } }]"#);
    const FADE_OUT: Does =
        Edits(r#"[{ "Set": { "of": { "kind": "Stack", "id": 2 }, "to": { "fade_out": 2 } } }]"#);
    // cue stack 3 is the spot at 100 % in red, cue stack 4 is a Circle on it, and cue stack 5 has a cue with a red
    // strip and a cue that releases the strip and has this Circle, each for 1 s
    const WITH_SPOT: Does = Edits(
        r#"[{ "Put": { "new": 3, "is": { "Stack": { "name": "Spot" } } } },
            { "Put": { "new": 4, "is": { "Cue": { "stack": { "New": 3 }, "values": { "rows": [
                { "on": [{ "kind": "Fixture", "id": 5 }], "what": { "Amount": { "of": "Intensity", "at": 100 } } },
                { "on": [{ "kind": "Fixture", "id": 5 }], "what": { "Colour": { "red": 100, "green": 0, "blue": 0 } } }
            ] } } } } },
            { "Put": { "new": 5, "is": { "Stack": { "name": "Circle" } } } },
            { "Put": { "new": 6, "is": { "Cue": { "stack": { "New": 5 }, "values": { "fx": [{
                "on": [{ "kind": "Fixture", "id": 5 }],
                "fx": { "Own": { "drives": [], "white": "Rgb", "layers": [{ "key": 1, "draws": { "Move": {
                    "shape": "Circle", "width": 60, "height": 40, "turn": 0, "spread": 100
                } } }] } }
            }] } } } } },
            { "Put": { "new": 7, "is": { "Stack": { "name": "Red, then Circle" } } } },
            { "Put": { "new": 8, "is": { "Cue": { "stack": { "New": 7 }, "hold": 1, "next": "Hold", "values": { "rows": [
                { "on": [{ "kind": "Fixture", "id": 2 }], "what": { "Amount": { "of": "Intensity", "at": 100 } } },
                { "on": [{ "kind": "Fixture", "id": 2 }], "what": { "Colour": { "red": 100, "green": 0, "blue": 0 } } }
            ] } } } } },
            { "Put": { "new": 9, "is": { "Cue": { "stack": { "New": 7 }, "hold": 1, "next": "Hold", "values": { "rows": [
                { "on": [{ "kind": "Fixture", "id": 2 }], "what": { "Release": "Intensity" } },
                { "on": [{ "kind": "Fixture", "id": 2 }], "what": { "Release": "Colour" } }
            ] }, "contains": [{ "stack": 4 }] } } } },
            { "Set": { "of": { "kind": "Rule", "id": 2 }, "to": { "stacks": [3] } } }]"#,
    );
    const CIRCLE_IN_DROP: &[Does] = &[
        RULES,
        WITH_SPOT,
        Open(C),
        AutoDj(true),
        Play(true),
        Cues(r#"{ "Add": { "stacks": [[4, 4]], "at": 8000 } }"#),
        Cues(r#"{ "Place": { "cue": 0, "start": 8000, "end": 16000 } }"#),
        Jump(9_000),
    ];
    let cases: [(&str, [u16; 2], &[Step<'_>]); 8] = [
        (
            "an own Circle in the Drop: the intensity and the colour of the rule",
            [61, 66],
            &[
                (CIRCLE_IN_DROP, [255, 7]),
                (&[Jump(9_500)], [255, 7]),
                (&[AutoDj(false)], [0, 0]),
            ],
        ),
        (
            "an own Circle in the Drop: pan and tilt",
            [63, 64],
            &[
                (CIRCLE_IN_DROP, [129, 102]),
                (&[Jump(9_500)], [142, 130]),
                (&[AutoDj(false)], [141, 133]),
            ],
        ),
        (
            "an own cue stack in the Intro with a cue that sets an intensity and a cue that contains a Circle",
            [31, 4],
            &[
                (
                    &[
                        RULES,
                        WITH_SPOT,
                        Open(C),
                        AutoDj(true),
                        Play(true),
                        Cues(r#"{ "Add": { "stacks": [[5, 5]], "at": 4000 } }"#),
                        Cues(r#"{ "Place": { "cue": 0, "start": 4000, "end": 8000 } }"#),
                        Jump(4_200),
                    ],
                    [255, 0],
                ),
                (&[Jump(5_200)], [0, 255]),
                (&[Jump(6_200)], [255, 0]),
                (&[Jump(7_200)], [0, 255]),
            ],
        ),
        (
            "Off on a recorded cue stack, which plays from 2 s to 6 s",
            [1, 4],
            &[
                (
                    &[
                        RULES,
                        FADE_IN,
                        Recorded(1, 2_000, 6_000),
                        Open(C),
                        AutoDj(true),
                        Play(true),
                    ],
                    [0, 6],
                ),
                (&[Jump(3_000)], [255, 0]),
                (&[Off(1)], [0, 6]),
                (&[Wait(18)], [0, 134]),
                (&[Wait(40)], [0, 255]),
                (&[Wait(61)], [0, 255]),
                (&[Jump(6_475)], [0, 128]),
                (&[Jump(1_000)], [0, 255]),
                (&[Jump(3_000)], [255, 0]),
                (&[Tap(Press::Toggle, 1), Wait(40)], [0, 255]),
                (&[StopAll], [0, 0]),
                (&[Wait(6)], [0, 0]),
            ],
        ),
        (
            "a recorded cue stack in the song that is not the master song",
            [1, 4],
            &[
                (
                    &[
                        RULES,
                        Recorded(1, 0, 7_000),
                        Open(C),
                        AutoDj(true),
                        Crossfader(0.5),
                        Deck(1, A, true),
                        Deck(2, C, true),
                        Perform(true),
                    ],
                    [255, 255],
                ),
                (&[MASTER_1_OFF, MASTER_2_ON], [255, 0]),
                (&[MASTER_2_OFF, MASTER_1_ON], [255, 255]),
                (&[StopAll], [0, 0]),
            ],
        ),
        (
            "an own cue of the song from 4 s to 5 s, in the Intro",
            [1, 4],
            &[
                (&[RULES, FADE_IN, Open(C), AutoDj(true), Play(true)], [0, 6]),
                (
                    &[
                        Cues(r#"{ "Add": { "stacks": [[1, 1]], "at": 4000 } }"#),
                        Cues(r#"{ "Place": { "cue": 0, "start": 4000, "end": 5000 } }"#),
                        Jump(3_900),
                    ],
                    [0, 255],
                ),
                (&[Wait(4)], [255, 0]),
                (&[Jump(4_900)], [255, 0]),
                (&[Jump(5_475)], [0, 128]),
                (&[Jump(6_000)], [0, 255]),
                (&[Jump(4_500), Tap(Press::Toggle, 2)], [255, 6]),
                (&[Off(2)], [255, 0]),
                (&[AutoDj(false)], [255, 0]),
                (&[Jump(6_000)], [0, 0]),
                (&[FADE_OUT, AutoDj(true), Jump(4_475)], [255, 191]),
                (&[Jump(5_225)], [0, 64]),
                (&[Jump(5_975)], [0, 255]),
            ],
        ),
        (
            "the player of the desk",
            [1, 4],
            &[
                (&[RULES, Open(C), Play(true)], [0, 0]),
                (&[AutoDj(true)], [0, 255]),
                (&[Jump(7_800)], [0, 255]),
                (&[Wait(6)], [255, 0]),
                (&[Jump(15_800)], [255, 0]),
                (&[Wait(6)], [0, 0]),
                (&[Jump(1_000), Speed(8)], [0, 255]),
                (&[Wait(28)], [0, 255]),
                (&[Wait(4)], [255, 0]),
                (&[Speed(1), Jump(7_000)], [0, 255]),
                (&[Wait(6)], [0, 255]),
                (&[Jump(9_000)], [255, 0]),
                (
                    &[Edits(
                        r#"[{ "Set": { "of": { "kind": "Rule", "id": 2 }, "to": { "stacks": [2] } } }]"#,
                    )],
                    [0, 255],
                ),
                (&[AutoDj(false)], [0, 0]),
            ],
        ),
        (
            "VirtualDJ",
            [1, 4],
            &[
                (
                    &[
                        RULES,
                        Open(C),
                        Crossfader(0.0),
                        Deck(1, C, true),
                        Perform(true),
                    ],
                    [0, 0],
                ),
                (&[AutoDj(true)], [0, 255]),
                (&[at("7800.0")], [0, 255]),
                (&[Wait(6)], [255, 0]),
                (&[at("1000.0")], [0, 255]),
                (&[Says(1, "get_pitch_value", "150.0")], [0, 255]),
                (&[at("7800.0")], [0, 255]),
                (&[Wait(4)], [255, 0]),
                (
                    &[Crossfader(0.5), at("1000.0"), Deck(2, A, true)],
                    [255, 255],
                ),
                (&[Crossfader(0.75)], [255, 128]),
                (&[Crossfader(0.0), Tap(Press::Toggle, 1)], [255, 255]),
                (&[Off(1)], [0, 255]),
                (&[StopAll], [0, 0]),
                (&[Wait(6)], [0, 0]),
                (&[Perform(true), Wait(2)], [0, 255]),
                (&[AutoDj(false)], [0, 0]),
            ],
        ),
    ];
    let bars: Vec<Duration> = (0..=10).map(|bar| Duration::from_secs(bar * 2)).collect();
    let phases = [
        (PhaseLabel::Intro, 0, 4),
        (PhaseLabel::Drop, 4, 8),
        (PhaseLabel::Outro, 8, 10),
    ];
    let map = PhaseMap {
        phases: (phases.iter())
            .map(|&(label, start, end)| (label, bars[start]..bars[end]))
            .collect(),
        bars,
        beat: Duration::from_millis(500),
        saved: Vec::new(),
    };
    for (case, channels, steps) in cases {
        let mut desk = Desk::new(OtherEnd::Reveal);
        desk.maps = SongMaps(vec![(SelectedGrid::VirtualDj, map.clone())]);
        for (does, lit) in steps {
            for &act in *does {
                desk.does(act);
            }
            desk.frames(2);
            let picture = desk.engine.latest();
            assert_eq!(
                channels.map(|at| picture.sent(1, at)),
                *lit,
                "{case}: after {does:?}"
            );
        }
        desk.wakes.run();
    }
}

/// While VirtualDJ is connected, the desk has the tempo and the beat of the song that the people hear.
/// Each step has the tempo after it, and the beat of the bar when the step says it. The songs in the list
/// count on their own beat grid of 100 BPM in the second case.
#[test]
fn the_tempo_comes_from_the_song_that_the_people_hear() {
    type Step<'a> = (&'a [Does], f64, Option<f64>);
    const PLACE: &str = "get_time elapsed absolute";
    let song = |deck, bpm| {
        [
            Says(deck, "get_bpm", bpm),
            Says(deck, "get_firstbeat", "0.0"),
        ]
    };
    let ([bpm_1, first_1], [bpm_2, first_2]) = (song(1, "120.0"), song(2, "130.0"));
    let both = [
        Crossfader(0.0),
        bpm_1,
        first_1,
        Deck(1, A, true),
        bpm_2,
        first_2,
        Deck(2, B, true),
        Perform(true),
    ];
    let pitch = [
        Says(1, "get_pitch_value", "105.0"),
        Says(1, "get_bpm", "126.0"),
    ];
    let cases: [(&str, Option<u64>, &[Step<'_>]); 2] = [
        (
            "the tempo follows the deck",
            None,
            &[
                (&both, 120.0, Some(2.0)),
                (&pitch, 126.0, None),
                (&[Says(1, PLACE, "5750.0")], 126.0, Some(3.5)),
                (&[Says(2, PLACE, "9000.0"), TapTempo], 126.0, None),
                (&[Wait(200)], 126.0, None),
                (&[AutomaticTempo, Wait(200)], 126.0, None),
                (&[Crossfader(1.0), Says(2, PLACE, "0.0")], 130.0, Some(0.0)),
                (&[Says(2, "play", "\"off\"")], 130.0, None),
                (&[Says(2, "play", "\"on\""), Perform(false)], 130.0, None),
                (
                    &[Says(2, PLACE, "900.0"), Says(2, "get_bpm", "140.0")],
                    140.0,
                    None,
                ),
                // 1 tap ends nothing, and 4 taps at 150 BPM give the tempo
                (&[TapTempo, Says(2, "get_bpm", "130.0")], 130.0, None),
                (&[Wait(120)], 130.0, None),
                (
                    &[
                        TapTempo,
                        Wait(16),
                        TapTempo,
                        Wait(16),
                        TapTempo,
                        Wait(16),
                        TapTempo,
                        Says(2, "get_bpm", "140.0"),
                    ],
                    150.0,
                    None,
                ),
                (&[AutomaticTempo, Says(2, "get_bpm", "130.0")], 130.0, None),
                (&[LinkLost, Wait(200)], 130.0, None),
            ],
        ),
        (
            "the beat grid of the song counts, and the one of VirtualDJ with no such grid",
            Some(600),
            &[
                (&both, 100.0, Some(1000.0 / 600.0)),
                (&[Says(1, PLACE, "6300.0")], 100.0, Some(2.5)),
                (&[Deck(1, [9; 32], true)], 120.0, Some(2.0)),
            ],
        ),
    ];
    for (case, beat, steps) in cases {
        let mut desk = Desk::new(OtherEnd::Reveal);
        if let Some(beat) = beat.map(Duration::from_millis) {
            let map = PhaseMap {
                phases: Vec::new(),
                bars: (0..=10).map(|bar| beat * 4 * bar).collect(),
                beat,
                saved: Vec::new(),
            };
            desk.maps = SongMaps(vec![(SelectedGrid::VirtualDj, map)]);
        }
        for (does, bpm, beat) in steps {
            for &act in *does {
                desk.does(act);
            }
            desk.frames(2);
            let tempo = desk.engine.latest().performance().tempo();
            assert!(
                (tempo.bpm - bpm).abs() < 0.01,
                "{case}: {} BPM after {does:?}",
                tempo.bpm
            );
            // the picture is at most 3 frames after the step
            let late = beat.map(|beat| (tempo.beat - beat).rem_euclid(4.0));
            assert!(
                late.is_none_or(|late| late < 0.2),
                "{case}: the beat {} after {does:?}",
                tempo.beat
            );
        }
        desk.wakes.run();
    }
}

/// The desk writes the reports of VirtualDJ and the presses of the operator in 1 list. Another desk with the
/// same show gets this list, and it sends the same DMX values in each frame.
#[test]
fn a_list_of_the_events_gives_the_same_dmx_values_again() {
    let steps: [&[Does]; 9] = [
        &[Crossfader(0.5), Deck(1, A, true), Deck(2, B, true)],
        &[Tap(Press::Toggle, 1), Crossfader(0.75)],
        &[MASTER_1_OFF, Tap(Press::Toggle, 2), MASTER_2_ON],
        &[Blackout(true), Deck(1, A, false)],
        &[Crossfader(0.25), Blackout(false)],
        &[Deck(1, C, true), StopAll],
        &[Tap(Press::Toggle, 1), Deck(2, B, false)],
        &[Deck(2, A, true), ReleaseAll, Crossfader(1.0)],
        &[Tap(Press::Toggle, 2)],
    ];
    let desk = || {
        let mut desk = Desk::new(OtherEnd::Reveal);
        desk.does(Perform(true));
        desk.frames(2);
        desk
    };
    let sent = |desk: &mut Desk| -> Vec<u8> {
        desk.frames(1);
        let picture = desk.engine.latest();
        (1..=50).map(|address| picture.sent(1, address)).collect()
    };
    let folder = tempfile::tempdir().unwrap();
    let mut first = desk();
    first
        .virtualdj
        .log(EventLog::start(folder.path().into(), 0).unwrap());
    let mut frames = Vec::new();
    for step in steps {
        step.iter().for_each(|&act| first.does(act));
        for _ in 0..3 {
            frames.push((first.at, sent(&mut first)));
        }
    }
    let Desk {
        wakes,
        virtualdj,
        replay,
        ..
    } = first;
    wakes.run();
    drop((virtualdj, replay)); // the last lines of the file
    let distinct: std::collections::BTreeSet<_> = frames.iter().map(|(_, sent)| sent).collect();
    assert!(distinct.len() > 3, "only {distinct:?}");

    let file = std::fs::read_dir(folder.path()).unwrap().next();
    let file = file.unwrap().unwrap().path();
    let mut list = read(&file)
        .unwrap()
        .filter_map(beat_input::Entry::came)
        .peekable();
    let mut again = desk();
    for (at, expected) in &frames {
        assert_eq!(again.at, *at);
        let now = i64::try_from(at.as_nanos()).unwrap();
        while let Some((came, event)) = list.next_if(|(came, _)| *came <= now) {
            match event {
                Came::Bytes(bytes) => {
                    again.replay.give(came, &bytes);
                    again.replay.arrive(came, &mut Vec::new());
                }
                Came::Press(text) => again.send(serde_json::from_str(&text).unwrap()),
            }
        }
        assert_eq!(sent(&mut again), *expected, "the frame at {at:?}");
    }
    assert!(list.next().is_none(), "the desk took each event");
    again.wakes.run();
}

/// A loop of 2 beats, at 120 BPM from 4 to 5 s of the song. Record live gets 1 pass for each time round,
/// and the press of the last pass is the one that the song then plays.
#[test]
fn the_press_of_the_last_pass_of_a_loop_comes_again() {
    let mut desk = Desk::new(OtherEnd::Reveal);
    record_red(&mut desk.sender, Target::Fixture { fixture: 2 });
    let sent = |desk: &mut Desk| {
        desk.frames(2);
        desk.engine.latest().sent(1, 31)
    };
    let stack = |_| text("stack");
    let on = Deed::On {
        stack: TAKE_A,
        full: None,
        holds: None,
    };
    let off = Deed::Off {
        stack: TAKE_A,
        at_once: false,
    };
    // he presses the pad in each time round: on, then off, and on again at another place
    let mut passes = Vec::new();
    for (place, deed, lit) in [(4_200, on.clone(), 255), (4_200, off, 0), (4_600, on, 255)] {
        desk.does(Tap(Press::Toggle, TAKE_A));
        assert_eq!(sent(&mut desk), lit, "the press on the pad");
        let mut pass = Pass::starting(Duration::from_millis(4_000), []);
        pass.press(Duration::from_millis(place), deed, stack);
        pass.end(Duration::from_millis(5_000));
        passes.push(pass);
    }
    desk.does(Tap(Press::Toggle, TAKE_A));
    assert_eq!(sent(&mut desk), 0, "the pad is off again");

    let take = desk.sender.base().prepare_take(C, 1, &passes, true, "");
    desk.sender.admit(take).unwrap();
    desk.does(Play(true));
    for (at, lit) in [(4_400, 0), (4_800, 255)] {
        desk.does(Jump(at));
        assert_eq!(sent(&mut desk), lit, "the song alone, at {at} ms");
    }
}
