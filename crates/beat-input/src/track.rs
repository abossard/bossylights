//! The song time of one deck of VirtualDJ between its reports (SONG-FOLLOW). A calculation.
//!
//! ```text
//! the reports of each read --> Track::take --> the course of the deck --> `decks.rs` picks a deck
//!                                         \--> the error of the course before the report
//! ```

use crate::decks::Deck;
use engine_core::{Course, Followed};
use std::sync::Arc;
use std::time::Duration;

/// A deck that plays and tells no song time for this time plays from its old place, in ns.
const NO_TIME: i64 = 1_000_000_000;

/// One deck, as its reports said until now. It keeps its course when the link ends, so a deck
/// that played goes on.
#[derive(Default)]
pub(crate) struct Track {
    path: Option<Arc<str>>,
    plays: bool,
    pub(crate) master: bool,
    /// From 0 to 1. `None` while VirtualDJ did not say it.
    pub(crate) volume: Option<f64>,
    /// In millionths of the speed of the song file.
    pitch: i32,
    /// `None` until the deck reports the first song time of its song.
    run: Option<SongTime>,
    /// The engine time from which on the deck plays and has told no song time.
    waits: Option<i64>,
}

/// How a deck goes on from a song time.
#[derive(Clone, Copy)]
struct Moves {
    /// In millionths of the speed of the song file.
    speed: i32,
    wraps: Option<(i64, i64)>,
    /// The end of the song.
    end: Option<i64>,
}

impl Moves {
    /// The course that is at `at` at the engine time `time`.
    fn from(self, at: i64, time: i64) -> Course {
        let course = Course::run(at, time, self.speed);
        course.looped(self.wraps).up_to(self.end)
    }
}

/// The song time of a deck. Each time is in nanoseconds.
#[derive(Clone, Copy)]
struct SongTime {
    course: Course,
    /// `None` in a new connection, until the deck reports a song time there.
    last: Option<Told>,
}

/// The last song time that a deck reported.
#[derive(Clone, Copy)]
struct Told {
    said: i64,
    /// The engine time at which it came.
    came: i64,
    /// How far the course is ahead of this report and of each of the 2 before it.
    ahead: [i64; 3],
}

impl Track {
    /// Takes `deck`, as the reports that came at the engine time `time` in nanoseconds leave it.
    /// `timed` is the last song time in these reports, in ms. Gives the difference of the course
    /// from `timed`, when the deck ran before.
    pub(crate) fn take(&mut self, deck: &Deck, timed: Option<f64>, time: i64) -> Option<Duration> {
        if deck.elapsed.is_none() && timed.is_none() {
            // a new connection that did not tell the song time yet: the last course goes on
            return None;
        }
        if !deck.loaded {
            *self = Self::default();
            return None;
        }
        let other =
            matches!((&self.path, &deck.song.path), (Some(last), Some(path)) if last != path);
        // the song time of another song is not valid until the deck reports one of its new song
        let before = self.run.filter(|_| !other);
        let said = timed.map(|ms| (ms * 1e6).round() as i64);
        let pitch = (deck.pitch.unwrap_or(100.0) * 1e4).round() as i32;
        let motion = deck.motion;
        // a touched jog wheel stops the song, and the deck still plays it
        let speed = match (deck.playing && !motion.touched, motion.reverse) {
            (false, _) => 0,
            (true, false) => pitch,
            (true, true) => -pitch,
        };
        let moves = Moves {
            speed,
            wraps: motion.wraps(),
            // VirtualDJ gives whole seconds
            end: (deck.song.length)
                .filter(|length| *length > 0.0)
                .map(|length| ((length + 1.0) * 1e9) as i64),
        };
        let run = match said {
            Some(said) => Some(SongTime::told(before, said, moves, time)),
            None if motion.touched => before.map(SongTime::stood),
            None => before.map(|before| before.turned(moves, time)),
        };
        let stands = speed != 0 && !run.is_some_and(|run| run.course.runs());
        let waits = stands.then(|| self.waits.filter(|_| !other).unwrap_or(time));
        let late = waits.filter(|since| time - since >= NO_TIME);
        *self = Self {
            path: deck.song.path.clone().or_else(|| self.path.take()),
            plays: deck.playing,
            master: deck.master,
            volume: deck.volume,
            pitch,
            run: match late {
                Some(since) => Some(SongTime {
                    course: moves.from(run.map_or(0, |run| run.course.at(since)), since),
                    last: None,
                }),
                None => run,
            },
            waits: waits.filter(|_| late.is_none()),
        };
        let ran = before.filter(|before| before.course.runs())?;
        let error = ran.course.between(ran.course.at(time), said?);
        Some(Duration::from_nanos(error.unsigned_abs()))
    }

    /// The next reports come from another connection. The course goes on until the deck tells its
    /// first song time there, and the deck is at this song time.
    pub(crate) fn reconnected(&mut self) {
        if let Some(run) = &mut self.run {
            run.last = None;
        }
    }

    /// The path of the song of the deck.
    pub(crate) fn path(&self) -> Option<&Arc<str>> {
        self.path.as_ref()
    }

    /// The deck with the number `number`, for the Playhead. `None` until it has a song time.
    pub(crate) fn followed(&self, number: u8) -> Option<Followed> {
        Some(Followed {
            number,
            plays: self.plays,
            pitch: self.pitch,
            course: self.run?.course,
        })
    }
}

impl SongTime {
    /// The deck reported the song time `said` at the engine time `time`, and it `moves` on. It is at
    /// `said`, unless this report can be late ([`Self::late`]).
    fn told(before: Option<Self>, said: i64, moves: Moves, time: i64) -> Self {
        // the course from the report as it is
        let taken = moves.from(said, time);
        let (at, ahead) = before
            .and_then(|before| before.late(taken, said, time))
            .unwrap_or((said, [0; 3]));
        Self {
            course: moves.from(at, time),
            last: Some(Told {
                said,
                came: time,
                ahead,
            }),
        }
    }

    /// Where the deck is at the engine time `time` when its report `said` can have come late, and
    /// how far this place is ahead of the last 3 reports. `None` when the deck is at `said`, on the
    /// course `taken`.
    ///
    /// A report can come late and never early, and VirtualDJ sends its reports in their order. So
    /// a song time before the last one, or ahead of the course, is where the deck is. A song time
    /// between the two came late, or the deck is slower than its pitch. The least late of the last
    /// 4 reports decides: the course goes back to it, and by at most the time since the last
    /// report. So it waits for a slow deck, and the late reports of one break do not take it back.
    /// Before and ahead are in the direction of the deck.
    fn late(self, taken: Course, said: i64, time: i64) -> Option<(i64, [i64; 3])> {
        let last = (self.last).filter(|_| taken.runs() && self.course.way() == taken.way())?;
        let here = self.course.at(time);
        let forward = |from, to| taken.between(from, to) * taken.way();
        let now = forward(said, here);
        if forward(last.said, said) < 0 || now <= 0 {
            return None;
        }
        let [first, second, third] = last.ahead;
        let give = (time - last.came)
            .min(now)
            .min(first)
            .min(second)
            .min(third);
        let ahead = [now, first, second].map(|way| way - give);
        Some((taken.behind(here, give), ahead))
    }

    /// The deck `moves` on from the engine time `time`, and it reported no song time. A deck that starts
    /// holds until its first song time (R6 of the song time), or up to [`NO_TIME`].
    fn turned(self, moves: Moves, time: i64) -> Self {
        if self.course.runs() {
            Self {
                course: self.course.turned(moves.speed, moves.wraps, time),
                ..self
            }
        } else {
            self
        }
    }

    /// The jog wheel is touched: the deck is at the last song time that it reported.
    fn stood(self) -> Self {
        let course = (self.last).map_or(self.course, |last| Course::held(last.said));
        Self { course, ..self }
    }
}
