//! One deck of VirtualDJ, and its song time between 2 reports (SONG-FOLLOW): table 2 of
//! `design/round4/DJ-STATES.md`. A calculation.

use super::{DeckFile, DeckSays, Moves, Song};
use crate::{BeatGrid, Course, Followed};
use core::time::Duration;

/// A deck that plays and tells no song time for this time plays from its old place, in ns.
const NO_TIME: i64 = 1_000_000_000;

/// A report that is less than this before the last one says that the deck goes back, in ns. A report
/// that is more before it is a jump.
const SPIN: i64 = 250_000_000;

/// One deck, as its reports said until now. It keeps its course when the link ends, so a deck
/// that played goes on.
#[derive(Debug, Default)]
pub(super) struct Track {
    pub(super) file: Option<DeckFile>,
    pub(super) song: Option<Song>,
    plays: bool,
    pub(super) master: bool,
    /// From 0 to 1. `None` while VirtualDJ did not say it.
    pub(super) volume: Option<f64>,
    /// In millionths of the speed of the song file.
    pitch: i32,
    pub(super) grid: Option<BeatGrid>,
    /// `None` until the deck reports the first song time of its song.
    run: Option<SongTime>,
    /// The engine time from which on the deck plays and has told no song time.
    waits: Option<i64>,
    moves: Moves,
}

impl Moves {
    /// The course that is at `at` at the engine time `time`.
    fn from(self, at: i64, time: i64) -> Course {
        let course = Course::run(at, time, self.speed);
        course.looped(self.wraps).up_to(self.end)
    }
}

/// The song time of a deck. Each time is in nanoseconds.
#[derive(Clone, Copy, Debug)]
struct SongTime {
    course: Course,
    /// `None` in a new connection, until the deck reports a song time there.
    last: Option<Told>,
}

/// The last song time that a deck reported.
#[derive(Clone, Copy, Debug)]
struct Told {
    said: i64,
    /// The engine time at which it came.
    came: i64,
    /// How far the course is ahead of this report and of each of the 2 before it.
    ahead: [i64; 3],
}

impl Track {
    /// Takes what the deck `says` at the engine time `time` in nanoseconds. Gives the difference of the
    /// course from the song time that it told, when the deck ran before.
    pub(super) fn take(&mut self, says: &DeckSays, time: i64) -> Option<Duration> {
        let other = matches!((self.file, says.file), (Some(last), Some(file)) if last != file);
        // the song time of another song is not valid until the deck reports one of its new song
        let before = self.run.filter(|_| !other);
        let moves = says.moves;
        let run = match says.told {
            Some(said) => Some(SongTime::told(before, said, moves, time)),
            None if says.touched => before.map(SongTime::stood),
            None => before.map(|before| before.turned(moves, time)),
        };
        let place = run.map_or(0, |run| run.course.at(time));
        let stands = moves.speed != 0
            && !run.is_some_and(|run| run.course.runs())
            && moves.end.is_none_or(|end| place < end);
        *self = Self {
            file: says.file.or(self.file),
            song: if says.file.is_some() {
                says.song
            } else {
                self.song
            },
            plays: says.plays,
            master: says.master,
            volume: says.volume,
            pitch: says.pitch,
            grid: says.grid,
            run,
            waits: stands.then(|| {
                let since = self.waits.filter(|_| !other && says.told.is_none());
                since.unwrap_or(time)
            }),
            moves,
        };
        let ran = before.filter(|before| before.course.runs())?;
        let error = ran.course.between(ran.course.at(time), says.told?);
        Some(Duration::from_nanos(error.unsigned_abs()))
    }

    /// The next reports come from another connection. The course goes on until the deck tells its
    /// first song time there, and the deck is at this song time.
    pub(super) fn reconnected(&mut self) {
        if let Some(run) = &mut self.run {
            run.last = None;
        }
    }

    /// The song of `file` is `song`.
    pub(super) fn known(&mut self, file: DeckFile, song: Option<Song>) {
        if self.file == Some(file) {
            self.song = song;
        }
    }

    /// The engine time at which the deck changes with no report: it told no song time after its start, or it
    /// comes to the end of its song.
    pub(super) fn due(&self) -> Option<i64> {
        let ends = || self.run?.course.ends_at();
        self.waits.map(|since| since + NO_TIME).or_else(ends)
    }

    /// The deck at the engine time `time`: what is due by then counts.
    pub(super) fn passed(&mut self, time: i64) {
        if self.due().is_none_or(|due| due > time) {
            return;
        }
        let place = |at| self.run.map_or(0, |run| run.course.at(at));
        let course = match self.waits.take() {
            Some(since) => self.moves.from(place(since), since),
            None => {
                self.plays = false;
                Course::held(place(time))
            }
        };
        self.run = Some(SongTime { course, last: None });
    }

    /// The deck with the number `number`, for the Playhead. `None` until it has a song time.
    pub(super) fn followed(&self, number: u8) -> Option<Followed> {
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
    /// `said`, unless this report can be late ([`Self::late`]). A deck that goes back holds there
    /// ([`Self::goes_back`]).
    fn told(before: Option<Self>, said: i64, moves: Moves, time: i64) -> Self {
        // the course from the report as it is
        let taken = moves.from(said, time);
        let (at, ahead) = before
            .and_then(|before| before.late(taken, said, time))
            .unwrap_or((said, [0; 3]));
        let course = if before.is_some_and(|before| before.goes_back(taken, said)) {
            Course::held(said)
        } else {
            moves.from(at, time)
        };
        Self {
            course,
            last: Some(Told {
                said,
                came: time,
                ahead,
            }),
        }
    }

    /// Whether the report `said` is a little before the last one while the deck plays forward, on the
    /// course `taken`: the DJ spins it back, as with Backspin, and VirtualDJ says no reverse.
    fn goes_back(self, taken: Course, said: i64) -> bool {
        let back = self.last.map(|last| last.said - said);
        taken.way() > 0 && back.is_some_and(|back| (1..SPIN).contains(&back))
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
