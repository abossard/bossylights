//! The Playhead of the open song (SONG-PLAY-RUN, SONG-FOLLOW), and of the song on each side of the
//! crossfader (DECK-SHOWS): a song time that runs on a [`Course`]. Only a time moves it, and no beat
//! and no bar does (owner, 2026-12-17). A calculation.
//!
//! ```text
//! Play, Pause, Jump, PERFORM, a song opens --> Transport --+
//! the place of the sound ---------------------> Transport --+--> Playhead --> the song time now
//! the decks of VirtualDJ ---------------------> Follow -----+
//! ```
//!
//! PERFORM decides which of the two gives the course: the desk while it is off, the deck while
//! it is on.

use crate::{BeatGrid, DeckFile, Side};
use core::time::Duration;

/// The speed of the song file, in millionths of it: 100 %.
const FULL_SPEED: i32 = 1_000_000;

/// The speed of a course for the speed `times` of the player.
fn course_speed(times: u8) -> i32 {
    FULL_SPEED * i32::from(times)
}

/// An engine time or a song time in nanoseconds.
fn nanos(time: Duration) -> i64 {
    i64::try_from(time.as_nanos()).unwrap_or(i64::MAX)
}

/// [`nanos`] of an engine time back as a time.
fn time(nanos: i64) -> Duration {
    Duration::from_nanos(nanos.max(0).unsigned_abs())
}

/// How a song time runs on the engine time: it is `at` at the engine time `from`, and it goes on
/// from there with `speed`, in millionths of the speed of the song file. Below 0 it goes back,
/// and at 0 it holds. With `wraps`, the start and the end of a loop, it goes round: from the end
/// to the start, and back from the start to the end. It goes on up to `end`, the end of the song. Each time
/// is in nanoseconds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Course {
    at: i64,
    from: i64,
    speed: i32,
    /// The end is after the start. Only a course that goes on has a loop.
    wraps: Option<(i64, i64)>,
    /// It is after `at`. Only a course that goes forward has one.
    end: Option<i64>,
}

impl Course {
    /// It holds at the song time `at`.
    pub const fn held(at: i64) -> Self {
        Self {
            at,
            from: 0,
            speed: 0,
            wraps: None,
            end: None,
        }
    }

    /// It is `at` at the engine time `from` and goes on with `speed`. With the speed 0 it holds:
    /// 2 courses that hold at one place are equal.
    pub const fn run(at: i64, from: i64, speed: i32) -> Self {
        if speed == 0 {
            Self::held(at)
        } else {
            Self {
                at,
                from,
                speed,
                wraps: None,
                end: None,
            }
        }
    }

    /// The same course, which goes round the loop `wraps` from its start to its end. A course
    /// that holds has no loop, and a loop with no length is none.
    pub fn looped(self, wraps: Option<(i64, i64)>) -> Self {
        let wraps = wraps.filter(|&(start, end)| self.runs() && end.saturating_sub(start) > 0);
        Self { wraps, ..self }
    }

    /// The same course, which goes on up to the song time `end`.
    pub fn up_to(self, end: Option<i64>) -> Self {
        let end = end.filter(|&end| self.speed > 0 && self.at < end);
        Self { end, ..self }
    }

    /// Its end, when it is there at the engine time `now`.
    fn ended(self, now: i64) -> Option<i64> {
        self.end.filter(|&end| self.at(now) >= end)
    }

    /// The engine time at which it is at its end. `None` for a course that never gets there.
    pub(crate) fn ends_at(self) -> Option<i64> {
        let way = i128::from(self.end?.saturating_sub(self.at)) * i128::from(FULL_SPEED);
        let speed = i128::from(self.speed);
        let there = i64::try_from((way + speed - 1).checked_div(speed)?).ok()?;
        let at = self.from.saturating_add(there);
        // a loop before the end holds it
        self.ended(at).and(Some(at))
    }

    /// The song time at the engine time `now`.
    pub fn at(self, now: i64) -> i64 {
        let ran = i128::from(now) - i128::from(self.from);
        let at = i128::from(self.at) + ran * i128::from(self.speed) / i128::from(FULL_SPEED);
        let at = i64::try_from(at).unwrap_or(if at < 0 { i64::MIN } else { i64::MAX });
        // Only a course that goes into the end of its loop goes round: one that is past it
        // already goes on.
        match self.wraps {
            Some((start, end)) if self.speed > 0 && self.at < end && at >= end => {
                start + (at - end) % end.saturating_sub(start)
            }
            Some((start, end)) if self.speed < 0 && self.at >= start && at < start => {
                end - start.saturating_sub(at) % end.saturating_sub(start)
            }
            _ => self.end.map_or(at, |end| at.min(end)),
        }
    }

    /// The course that goes on with `speed` and `wraps` from its place at the engine time `now`.
    pub fn turned(self, speed: i32, wraps: Option<(i64, i64)>, now: i64) -> Self {
        let next = (Self::run(self.at(now), now, speed).looped(wraps)).up_to(self.end);
        if (next.speed, next.wraps) == (self.speed, self.wraps) {
            self
        } else {
            next
        }
    }

    /// The way from the song time `from` to the song time `to`, forward above 0. Between 2
    /// places of a loop it is the shortest way round.
    pub fn between(self, from: i64, to: i64) -> i64 {
        let way = to.saturating_sub(from);
        match self.wraps {
            Some((start, end)) if (start..=end).contains(&from) && (start..=end).contains(&to) => {
                let length = end.saturating_sub(start);
                way.saturating_add(length / 2).rem_euclid(length) - length / 2
            }
            _ => way,
        }
    }

    /// The song time `by` behind `here` in the direction of the course. From a place of the loop
    /// it does not leave the loop.
    pub fn behind(self, here: i64, by: i64) -> i64 {
        let behind = here.saturating_sub(by.saturating_mul(self.way()));
        match self.wraps {
            Some((start, end)) if (start..=end).contains(&here) => behind.clamp(start, end),
            _ => behind,
        }
    }

    /// 1 forward, -1 back, and 0 while it holds.
    pub const fn way(self) -> i64 {
        self.speed.signum() as i64
    }

    /// Its speed, in millionths of the speed of the song file.
    pub(crate) const fn speed(self) -> i32 {
        self.speed
    }

    /// Whether it goes on.
    pub const fn runs(self) -> bool {
        self.speed != 0
    }
}

/// What VirtualDJ says about the song with the audio hash `song`. It is `None` with a `file` while the desk
/// does not know the song of a deck.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SongOnDeck {
    pub song: Option<[u8; 32]>,
    /// The file that the deck has.
    pub file: Option<DeckFile>,
    /// The deck that has it: `None` while no deck has it.
    pub deck: Option<Followed>,
    /// The level that the crossfader gives its show, from 0 to 255 (DECK-SHOWS).
    pub level: u8,
    /// The song time in ns that the people heard last, while they hear no deck: the song stands there, and
    /// its deck moves it when they hear it again.
    pub last_heard: Option<i64>,
}

impl SongOnDeck {
    /// No song.
    pub const NONE: Self = Self {
        song: None,
        file: None,
        deck: None,
        level: u8::MAX,
        last_heard: None,
    };
}

impl Default for SongOnDeck {
    fn default() -> Self {
        Self::NONE
    }
}

/// The song that the people hear on a deck, also one that is not in the list.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HeardSong {
    pub course: Course,
    /// The beat grid that VirtualDJ gives. `None` while it gives none.
    pub grid: Option<BeatGrid>,
}

/// What VirtualDJ says about the song that was the open song, and about each side of the
/// crossfader, in the order of [`crate::Side::ALL`].
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Follow {
    pub open: SongOnDeck,
    /// Whether VirtualDJ is connected. After a lost link a deck keeps its last course.
    pub linked: bool,
    /// The song of each side. A song whose deck lost it stays, with no deck, until a deck of the side
    /// has another one. A song is on 1 side only, also when decks of both sides have it.
    pub sides: [SongOnDeck; 2],
    /// The side of the master song: the song that the people hear, or that they heard last. `None` before the
    /// first one. The side has no song while the master song is not in the list.
    pub master: Option<Side>,
    /// `None` while the people hear no deck.
    pub heard: Option<HeardSong>,
}

/// A song time that the deck reported.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Report {
    /// The engine time at which it came.
    pub at: Duration,
    /// How far the course of the deck before the report was from it.
    pub off: Duration,
}

/// The deck that the Playhead follows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Followed {
    /// From 1.
    pub number: u8,
    /// Whether it plays the song. The song time of a deck that does not play holds.
    pub plays: bool,
    /// The pitch in millionths of the speed of the song file.
    pub pitch: i32,
    /// Its song time.
    pub course: Course,
}

/// What a press in the transport of the layout Song does to the Playhead of the open song
/// (SONG-PLAY-RUN, A 168).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Transport {
    /// Play: the Playhead runs from its place on the engine time.
    Play,
    /// Pause: the Playhead holds at its place.
    Pause,
    /// The song with this audio hash opens, or no song is open: the Playhead is at the start and
    /// holds.
    Open(Option<[u8; 32]>),
    /// Jump (SONG-JUMP, A 170): the Playhead takes the song time `0`, forward or back, and it
    /// keeps its state: it runs on from there, or it holds there.
    Jump(Duration),
    /// The sound of the song was at the song time `at` at the engine time `heard`. A window that plays
    /// the sound reports it: the sound is the clock of the player of the desk. It counts only for the Playhead with the same
    /// `placed` ([`Playhead::placed`]) while it runs on the course of the desk.
    Sound {
        placed: u32,
        at: Duration,
        heard: Duration,
    },
    /// The player of the desk plays with this speed, 1 at first. PERFORM sets it to 1.
    Speed(u8),
    /// PERFORM (SONG-PERFORM, A 175) turns `on` or off. While it is on, the Playhead follows the
    /// deck that has the open song. With no such deck, and when PERFORM turns off, it holds at
    /// its place.
    Perform(bool),
    /// The show of the song gives light at the place of the Playhead, also when the Playhead holds
    /// (SONG-CUES). The Playhead goes on as it was.
    Show,
    /// Stop at the line of this song in Running, while another song is the master song: its show gives no light
    /// until it is the master song, its deck gets another song, or PERFORM changes.
    Stop([u8; 32]),
    /// Stop at the line of a cue stack that the show of `song` plays and that is of no take: this cue stack is off
    /// up to its next start ([`crate::SongStops`]). The Playheads do not change.
    StopStack { song: [u8; 32], stack: u16 },
    /// The file of the open song ends at this song time, or `None` for a song with no file. There a
    /// Playhead that runs holds, and the show of the song ends.
    End(Option<Duration>),
}

/// The Playhead of the open song (SONG-PLAY-RUN, A 168), or of the song on a side of the crossfader,
/// which only a deck moves (DECK-SHOWS): its song time runs on the course of the
/// desk, or on the course of the deck of VirtualDJ while PERFORM is on (SONG-FOLLOW). At first
/// it is at the start and holds, and PERFORM is off (SONG-PERFORM, A 175): the front takes no
/// Play, Pause or Jump while it is on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Playhead {
    course: Course,
    perform: bool,
    /// The audio hash of the song. A deck with another song moves nothing, so the order in which
    /// a song opens and VirtualDJ speaks about it does not count.
    song: Option<[u8; 32]>,
    follow: SongOnDeck,
    linked: bool,
    /// The engine time at which the Playhead first ran since the show of the song started, or at
    /// which [`Transport::Show`] came.
    ran: Option<Duration>,
    /// The end of the file of the song.
    end: Option<Duration>,
    /// It ran to the end of the file, and nothing moved it since.
    ended: bool,
    /// The speed of the player of the desk.
    speed: u8,
    /// How often a song that opens, Play or a jump set the place.
    placed: u32,
}

impl Playhead {
    /// At the start of the song, and it holds.
    pub const START: Self = Self {
        course: Course::held(0),
        perform: false,
        song: None,
        follow: SongOnDeck::NONE,
        linked: false,
        ran: None,
        end: None,
        ended: false,
        speed: 1,
        placed: 0,
    };

    /// The Playhead of `song` before its first run. `perform` says whether PERFORM is on.
    pub(crate) const fn new(song: Option<[u8; 32]>, perform: bool) -> Self {
        Self {
            song,
            perform,
            ..Self::START
        }
    }

    /// Its song time at the engine time `now`. A deck can go back to before the start of the
    /// song: there it is at the start.
    pub fn at(self, now: Duration) -> Duration {
        Duration::from_nanos(self.course.at(nanos(now)).max(0).unsigned_abs())
    }

    /// Whether it runs: then Play shows pressed.
    pub const fn runs(self) -> bool {
        self.course.runs()
    }

    /// Whether it ran to the end of the file of its song: then the show of the song ends.
    pub const fn ended(self) -> bool {
        self.ended
    }

    /// The Playhead in the frame at the engine time `now`: at the end of the file it holds. While
    /// PERFORM is on, the decks say when their songs end.
    pub fn in_frame(self, now: Duration) -> Self {
        let runs = !self.perform && self.runs_forward();
        match self.end.filter(|end| runs && self.at(now) >= *end) {
            Some(end) => Self {
                course: Course::held(nanos(end)),
                ended: true,
                ..self
            },
            None => self,
        }
    }

    /// Whether it runs forward: a deck can play in reverse.
    pub const fn runs_forward(self) -> bool {
        self.course.way() > 0
    }

    /// The speed of the player of the desk.
    pub const fn speed(self) -> u8 {
        self.speed
    }

    /// It grows with each action that sets the place: a song opens, Play, a jump. The sound of the
    /// song takes the place of the Playhead then, and only then.
    pub const fn placed(self) -> u32 {
        self.placed
    }

    /// How long it needs to go on by `by`. `None` when it does not run forward.
    pub fn until(self, by: Duration) -> Option<Duration> {
        by.saturating_mul(FULL_SPEED.unsigned_abs())
            .checked_div(u32::try_from(self.course.speed).ok()?)
    }

    /// Whether PERFORM is on.
    pub const fn perform(self) -> bool {
        self.perform
    }

    /// The audio hash of the song.
    pub const fn song(self) -> Option<[u8; 32]> {
        self.song
    }

    /// From when on the show of the song can give light: `None` before it. PERFORM starts the show
    /// before a deck plays the song, so it is the first run of the Playhead.
    /// [`Transport::Show`] gives the light at once.
    pub(crate) const fn ran(self) -> Option<Duration> {
        self.ran
    }

    /// What VirtualDJ says about the deck that has the song. `None` while PERFORM is off or
    /// no deck has it.
    pub fn followed(self) -> Option<Followed> {
        (self.follow.deck).filter(|_| self.perform && self.follow.song == self.song)
    }

    /// The file of the song on its deck, also while the desk does not know the song. `None` while PERFORM is
    /// off or no deck had the song.
    pub fn file(self) -> Option<DeckFile> {
        (self.follow.file).filter(|_| self.perform && self.follow.song == self.song)
    }

    /// The level that the crossfader gives the show of the song, full with no word of VirtualDJ about
    /// the song.
    pub(crate) fn level(self) -> u8 {
        if self.follow.song == self.song {
            self.follow.level
        } else {
            u8::MAX
        }
    }

    /// What VirtualDJ said last, as [`Self::heard`] takes it.
    pub(crate) const fn hearing(self) -> (SongOnDeck, bool) {
        (self.follow, self.linked)
    }

    /// The course of its song time.
    pub const fn course(self) -> Course {
        self.course
    }

    /// Whether VirtualDJ is connected, as it said last.
    pub const fn linked(self) -> bool {
        self.linked
    }

    /// The Playhead when the show of the song starts at the engine time `now`: the show gives no
    /// light until it runs.
    pub fn with_new_show(self, now: Duration) -> Self {
        Self {
            ran: None,
            ended: false,
            ..self
        }
        .led(nanos(now))
    }

    /// The Playhead after `transport` at the engine time `now`. A song that opens leaves
    /// PERFORM as it is.
    pub fn after(self, transport: Transport, now: Duration) -> Self {
        let from = nanos(now);
        let here = self.course.at(from);
        let next = match transport {
            // at the end, Play starts the song again
            Transport::Play => Self {
                course: Course::run(
                    if self.end.is_some_and(|end| here >= nanos(end)) {
                        0
                    } else {
                        here
                    },
                    from,
                    course_speed(self.speed),
                ),
                ended: false,
                placed: self.placed.wrapping_add(u32::from(!self.runs())),
                ..self
            },
            Transport::Pause => Self {
                course: Course::held(here),
                ..self
            },
            Transport::Open(song) => Self {
                course: Course::held(0),
                song,
                ran: None,
                end: None,
                ended: false,
                placed: self.placed.wrapping_add(1),
                ..self
            },
            Transport::Jump(at) => Self {
                course: Course::run(nanos(at), from, self.course.speed),
                ended: false,
                placed: self.placed.wrapping_add(1),
                ..self
            },
            Transport::Sound { placed, at, heard } => Self {
                course: if placed == self.placed && self.runs() && !self.perform {
                    Course::run(nanos(at), nanos(heard), self.course.speed)
                } else {
                    self.course
                },
                ..self
            },
            Transport::Speed(speed) => Self {
                course: if self.runs() && !self.perform {
                    Course::run(here, from, course_speed(speed))
                } else {
                    self.course
                },
                speed,
                ..self
            },
            Transport::Perform(perform) => Self {
                course: Course::held(here),
                perform,
                speed: 1,
                ..self
            },
            Transport::Show => Self {
                ran: self.ran.or(Some(now)),
                ..self
            },
            Transport::End(end) => Self { end, ..self },
            Transport::Stop(_) | Transport::StopStack { .. } => self,
        };
        next.led(from)
    }

    /// The Playhead after VirtualDJ said `follow`, at the engine time `now`.
    pub fn heard(self, (follow, linked): (SongOnDeck, bool), now: Duration) -> Self {
        Self {
            follow,
            linked,
            ..self
        }
        .led(nanos(now))
    }

    /// The song time at which the song stands because the people hear no deck ([`SongOnDeck::last_heard`]).
    pub(crate) fn last_heard(self) -> Option<i64> {
        (self.follow.last_heard).filter(|_| self.follow.song == self.song)
    }

    /// The Playhead while the people do not hear the song: it stands at its place of the engine time `now`,
    /// whatever its deck does.
    pub(crate) fn stands(self, now: Duration) -> Self {
        let at = self.course.at(nanos(now));
        Self {
            course: Course::held(at),
            follow: SongOnDeck {
                deck: None,
                last_heard: Some(at),
                ..self.follow
            },
            ..self
        }
    }

    /// Whether the people hear the song now: its deck plays, at a level above 0.
    pub fn is_heard(self) -> bool {
        self.follow.deck.is_some_and(|deck| deck.plays) && self.level() > 0
    }

    /// The Playhead at whose place Record live stores a press. While the people hear no deck, a deck that
    /// still plays the song forward gives the place. With no such deck it is the place that they heard last.
    pub(crate) fn of_presses(self) -> Self {
        let silent = self.last_heard().and(self.followed());
        silent
            .filter(|deck| deck.plays && deck.course.way() > 0)
            .map_or(self, |deck| Self {
                course: deck.course,
                ..self
            })
    }

    /// Whether Record live stores a press at its place: the song runs forward, it stands because the
    /// people hear no deck, or its deck plays in reverse or has a hand on the jog wheel.
    pub fn takes_presses(self) -> bool {
        self.runs_forward() || self.perform && self.last_heard().is_some() || self.is_turned()
    }

    /// Whether its deck plays and does not go forward: in reverse, or with a hand on the jog wheel.
    fn is_turned(self) -> bool {
        self.followed().is_some_and(|deck| deck.plays) && !self.runs_forward()
    }

    /// The Playhead for the presses at the engine time `now`, after the song time `last` in the same song.
    /// While its deck plays and does not go forward, the song stands, and it never goes back.
    #[must_use]
    pub fn not_back(self, last: Duration, now: Duration) -> Self {
        if !self.is_turned() {
            return self;
        }
        Self {
            course: Course::held(nanos(self.at(now).max(last))),
            ..self
        }
    }

    /// While PERFORM is on, the deck that has the song gives the course. With no such deck
    /// the Playhead holds at its place at the engine time `now`.
    fn led(self, now: i64) -> Self {
        let course = match (self.perform, self.last_heard(), self.followed()) {
            (true, Some(at), _) => Course::held(at),
            (true, None, Some(deck)) => deck.course,
            (true, None, None) => Course::held(self.course.at(now)),
            (false, ..) => self.course,
        };
        Self {
            course,
            ran: (self.ran).or_else(|| course.runs().then(|| time(now))),
            ..self
        }
    }
}
