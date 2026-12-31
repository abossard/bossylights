//! The tempo and the beats of a sound (AUDIO-LOCK).
//!
//! ```text
//! samples --> rise of the sound, 120 times a second --> tempo from the last 8 s
//!                                                   --> exact tempo and time of the beats, from up to 30 s
//!                                                   --> which quarter of a beat has the kick
//! ```
//!
//! The tracker gives a grid: the time of 1 beat, and the length of a beat. A beat is at the attack of
//! the kick. When the kick stops, the grid goes on, and the tracker says if it is still sure.
//!
//! It is a calculation: equal samples give equal beats. It allocates only in [`Tracker::new`], and it
//! keeps the last 30 s.
#![forbid(unsafe_code)]

mod onset;
mod waves;

pub use onset::RATE;

use onset::{Onset, STEP, STEPS};
use waves::{Middled, Series, turn};

/// The samples of a block.
pub const BLOCK: usize = 2 * STEP;

/// The tempos that the tracker gives, in beats a minute: a faster song gives half of its tempo.
const LEAST: f64 = 72.0;
/// The tempos that it compares: from 72 to 144, in steps of 0.5.
const TEMPOS: usize = 145;
const TEMPO_STEP: f64 = 0.5;
/// The steps in 4 beats of the slowest tempo.
const LAGS: usize = (4.0 * 60.0 / LEAST * STEPS) as usize + 2;

/// The attack of a kick is this long before the end of the step with the largest rise, in s: the
/// median of 41 songs.
const LATE: f64 = 0.0255;
/// The rise of a beat is at most this many steps from its place.
const NEAR: usize = 4;

/// The steps between 2 looks at the tempo: 0.5 s.
const LOOK: u64 = 60;
/// The places in a beat that the tracker compares.
const PLACES: usize = 64;
const QUARTER: usize = PLACES / 4;

/// The part of what the tracker knows about the 4 quarters of a beat that the loudest kick replaces.
const QUARTER_GOES: f64 = 0.1;
/// Another quarter becomes the beat when it is more probable by this much, as a logarithm.
const QUARTER_SURE: f64 = 1.5;

/// The beats of the sound.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Grid {
    /// The time of a beat, in s from the first sample of the sound.
    pub beat: f64,
    /// The time from a beat to the next one, in s.
    pub period: f64,
    /// False while the sound does not show the beat, so that it can be another one.
    pub sure: bool,
}

/// The tempo and the time of the beats that the tracker holds.
#[derive(Clone, Copy, Debug)]
struct Lock {
    /// The beats of a second.
    hz: f64,
    /// The time of a beat, in s of the steps.
    at: f64,
    /// From when on the sound has this tempo.
    since: f64,
}

/// How long something is there, in looks in a row.
#[derive(Clone, Copy, Debug, Default)]
struct Rows {
    /// Another tempo is better.
    tempo: u32,
    /// The last beats do not fit the tempo.
    lost: u32,
    /// The last beats are late, or early.
    drift: u32,
    late: bool,
}

pub struct Tracker {
    onset: Onset,
    /// The rise of the sound in all bands, for the tempo and the time of the beats.
    all: Series,
    /// The rise that looks like a kick.
    kick: Series,
    /// How well the last seconds fit each tempo.
    fits: [f64; TEMPOS],
    lock: Option<Lock>,
    rows: Rows,
    /// The best value of `fits` for the tempo of the lock in the last time: 1/e after 60 s.
    clear: f64,
    /// How much of the last 3 s fits the lock at its best: 1/e after 25 s.
    held: f64,
    /// How probable the kick is at the beat and 1/4, 1/2 and 3/4 beat after it, as logarithms.
    quarters: [f64; 4],
    /// The loudest kick of this beat, from 0 to 1.
    loudest: f64,
    /// The time of the last quarter that counts in `quarters`.
    quarter_at: f64,
    /// The beat was more probable than the other quarters by [`QUARTER_SURE`], and none was better since.
    sure: bool,
}

impl Default for Tracker {
    fn default() -> Self {
        Self::new()
    }
}

impl Tracker {
    pub fn new() -> Self {
        Self {
            onset: Onset::new(),
            all: Series::new(),
            kick: Series::new(),
            fits: [0.0; TEMPOS],
            lock: None,
            rows: Rows::default(),
            clear: 0.0,
            held: 0.0,
            quarters: [0.0; 4],
            loudest: 0.0,
            quarter_at: 0.0,
            sure: false,
        }
    }

    /// Takes the next block of the sound.
    pub fn push(&mut self, block: &[f32; BLOCK]) {
        for step in block.as_chunks::<STEP>().0 {
            let rise = self.onset.step(step);
            self.all.push(rise.all);
            self.kick.push(rise.kick);
            if self.all.steps().is_multiple_of(LOOK) {
                self.look();
            }
            self.count_quarters();
        }
    }

    /// The beats of the sound, or `None` before the tracker found a tempo.
    pub fn grid(&self) -> Option<Grid> {
        self.lock.map(|lock| Grid {
            beat: lock.at - LATE,
            period: 1.0 / lock.hz,
            sure: self.sure && self.rows.tempo == 0,
        })
    }

    /// The time at the end of the last step, in s.
    fn now(&self) -> f64 {
        self.all.steps() as f64 / STEPS
    }

    /// Looks at the last seconds: the tempo and the time of the beats.
    fn look(&mut self) {
        if let Some(lock) = self.lock {
            let part = self.exact(lock.hz, 3.0, 0.02 / 60.0).1;
            self.held = (self.held * 0.98).max(part);
            self.rows.lost = if part < 0.4 * self.held {
                self.rows.lost + 1
            } else {
                0
            };
        }
        // When the last beats do not fit the tempo, only the newest seconds count.
        let (seconds, stays) = if self.rows.lost >= 3 {
            (4.5, 0.5)
        } else {
            (8.0, 0.7)
        };
        let Some(best) = self.compare_tempos(seconds, stays) else {
            return;
        };
        let best_hz = (LEAST + TEMPO_STEP * best as f64) / 60.0;
        let now = self.now();
        let Some(lock) = self.lock else {
            self.begin(best_hz, 8.0, now - now.min(3.0));
            return;
        };

        let own = self.fit_near(lock.hz * 60.0);
        self.clear = (self.clear * 0.9917).max(own);
        let ratio = best_hz / lock.hz;
        if (ratio - 1.0).abs() > 0.008 && self.fits[best] > 1.25 * own {
            self.rows.tempo += 1;
        } else {
            self.rows.tempo = 0;
        }
        // Another rhythm of the same song has a simple ratio to the tempo, and a part with no kick
        // has only a weak tempo. Both must stay for 12 s, and a new song for 1.5 s.
        let same_song = now - lock.since > 10.0
            && [0.5, 2.0 / 3.0, 0.75, 4.0 / 3.0, 1.5, 2.0]
                .iter()
                .any(|simple| (ratio / simple - 1.0_f64).abs() < 0.012);
        let weak = self.fits[best] < 0.5 * self.clear;
        if self.rows.tempo >= if same_song || weak { 24 } else { 3 } {
            self.begin(best_hz, 4.0, now - 4.0);
            self.clear = self.fits[best];
            return;
        }
        self.follow(lock);
    }

    /// Starts with the tempo near `hz`, from the last `seconds`.
    fn begin(&mut self, hz: f64, seconds: f64, since: f64) {
        let now = self.now();
        let (hz, _) = self.exact(hz, seconds, 1.2 / 60.0);
        let at = self.beat_near(hz, now, seconds, 0);
        self.lock = Some(Lock { hz, at, since });
        self.rows = Rows::default();
        self.held = 0.0;
        self.quarters = [0.0; 4];
        self.quarter_at = now - seconds.min(now);
        self.sure = false;
        self.count_quarters();
        self.take_quarter(0.0);
    }

    /// The exact tempo and the time of the beats, from the time that has the tempo of `lock`.
    fn follow(&mut self, mut lock: Lock) {
        let now = self.now();
        let seconds = (now - lock.since).clamp(4.0, 30.0);
        if self.exact(lock.hz, 6.0, 0.02 / 60.0).1 > 0.10 {
            lock.hz = self.exact(lock.hz, seconds, 0.6 / seconds).0;
            lock.at = self.beat_near(lock.hz, lock.at, seconds, 3);
        }
        // A person moves the tempo: the last 3 s are beside the beats of the longer time.
        let part = self.exact(lock.hz, 3.0, 1.0 / 60.0).1;
        if part > 0.25 && part > 0.6 * self.held {
            let places = self.places(lock.hz, lock.at, 3.0);
            let off = top_near(&places, 0, 7);
            let ms = off / lock.hz * 1000.0;
            let goes_on = self.rows.drift == 0 || (ms > 0.0) == self.rows.late;
            if ms.abs() > 9.0 && goes_on {
                self.rows.drift += 1;
                self.rows.late = ms > 0.0;
            } else {
                self.rows.drift = 0;
            }
            if self.rows.drift >= 3 && seconds > 4.5 {
                self.rows.drift = 0;
                lock.since = now - 4.0;
                lock.hz = self.exact(lock.hz, 4.0, 3.0 / 60.0).0;
                lock.at = self.beat_near(lock.hz, lock.at, 4.0, 3);
            }
        }
        self.lock = Some(lock);
    }

    /// Compares the tempos in the last `seconds`, keeps the part `stays` of the values before, and
    /// gives the best one. A tempo fits when the rises repeat after 1 to 4 beats, and when they are
    /// on a wave with 1, 2 or 4 periods in a beat: only the right tempo has both.
    fn compare_tempos(&mut self, seconds: f64, stays: f64) -> Option<usize> {
        let values = Middled::of(self.all.last(seconds));
        if (values.count() as f64) < 2.5 * STEPS || values.power() < 1e-4 {
            return None;
        }
        let mut repeats = [0.0; LAGS];
        let longest = LAGS.min(3 * values.count() / 4);
        for (lag, repeats) in repeats.iter_mut().take(longest).enumerate() {
            *repeats = values.repeats(lag);
        }
        for (tempo, fit) in self.fits.iter_mut().enumerate() {
            let hz = (LEAST + TEMPO_STEP * tempo as f64) / 60.0;
            let (mut sum, mut weights) = (0.0, 0.0);
            for (beats, weight) in [(1.0, 1.0), (2.0, 0.8), (3.0, 0.6), (4.0, 0.6)] {
                let lag = beats / hz * STEPS;
                let whole = lag as usize;
                if whole + 1 < longest {
                    let (a, b) = (repeats[whole], repeats[whole + 1]);
                    sum += weight * (a + (lag - whole as f64) * (b - a));
                    weights += weight;
                }
            }
            let waves = [(1.0, 1.0), (2.0, 0.7), (4.0, 0.5)]
                .map(|(periods, weight)| weight * values.on_wave(periods * hz));
            let now = (sum / weights).max(0.0) * waves.iter().sum::<f64>();
            *fit = stays * *fit + (1.0 - stays) * now;
        }
        let best = (0..TEMPOS).max_by(|a, b| self.fits[*a].total_cmp(&self.fits[*b]))?;
        (self.fits[best] >= 0.01).then_some(best)
    }

    /// How well the tempo `bpm` fits.
    fn fit_near(&self, bpm: f64) -> f64 {
        let place = (bpm - LEAST) / TEMPO_STEP;
        (self.fits.iter().enumerate())
            .filter(|(tempo, _)| (*tempo as f64 - place).abs() <= 1.0)
            .fold(0.0, |best, (_, fit)| fit.max(best))
    }

    /// The exact tempo at most `range` from `hz` in the last `seconds`, and the part of the rises
    /// that it explains.
    fn exact(&self, hz: f64, seconds: f64, range: f64) -> (f64, f64) {
        waves::exact(self.all.last(seconds), hz, range)
    }

    /// How much the sound of the last `seconds` rises at each place of a beat. Place 0 is at `at`.
    fn places(&self, hz: f64, at: f64, seconds: f64) -> [f64; PLACES] {
        let values = self.all.last(seconds);
        let first = self.now() - (values.len() as f64 - 1.0) / STEPS;
        waves::places(values, hz, first - at)
    }

    /// The time of a beat near now, for the tempo `hz`. The rises of the last seconds are on the
    /// quarters of the beats, and the beat is at most 1/8 beat from a beat of the grid through
    /// `at`. From there the largest rise at most `near` places away gives the exact time.
    fn beat_near(&self, hz: f64, at: f64, seconds: f64, near: usize) -> f64 {
        let last = at + ((self.now() - at) * hz).floor() / hz;
        let places = self.places(hz, last, seconds.min(12.0));
        let in_quarter: [f64; QUARTER] =
            std::array::from_fn(|place| (places.iter().skip(place).step_by(QUARTER)).sum());
        let first = (0..QUARTER)
            .max_by(|a, b| in_quarter[*a].total_cmp(&in_quarter[*b]))
            .unwrap_or(0);
        let first = if first > QUARTER / 2 {
            first + PLACES - QUARTER
        } else {
            first
        };
        last + top_near(&places, first, near.max(3)) / hz
    }

    /// Reads the kick at each quarter of a beat that the sound has passed, and lets the most
    /// probable quarter be the beat.
    fn count_quarters(&mut self) {
        while let Some(lock) = self.lock {
            let quarter = 0.25 / lock.hz;
            let number = ((self.quarter_at - lock.at) / quarter + 1.5).floor();
            let at = lock.at + number * quarter;
            // how many steps ago the place was
            let ago = ((self.now() - at) * STEPS).round();
            if ago < NEAR as f64 {
                return;
            }
            self.quarter_at = at;
            let place = number.rem_euclid(4.0) as usize;
            let kick = self.kick.most(ago as usize, NEAR);
            // A loud kick counts more than a quiet part before it, and it replaces more.
            self.quarters[place] += 1.8 * kick * kick;
            self.loudest = self.loudest.max(kick);
            if place == 3 {
                self.take_quarter(QUARTER_SURE);
                let most = self.quarters.iter().copied().fold(f64::MIN, f64::max);
                let stays = 1.0 - QUARTER_GOES * self.loudest;
                self.quarters = self.quarters.map(|chance| (chance - most) * stays);
                self.loudest = 0.0;
            }
        }
    }

    /// The most probable quarter becomes the beat when it is better than the beat by more than
    /// `sure`.
    fn take_quarter(&mut self, sure: f64) {
        let best = (0..4)
            .max_by(|a, b| self.quarters[*a].total_cmp(&self.quarters[*b]))
            .unwrap_or(0);
        if let Some(lock) = &mut self.lock
            && self.quarters[best] > self.quarters[0] + sure
        {
            lock.at += best as f64 / 4.0 / lock.hz;
            self.quarters.rotate_left(best);
        }
        let [beat, others @ ..] = self.quarters;
        let lead = beat - others.into_iter().fold(f64::MIN, f64::max);
        self.sure = lead > QUARTER_SURE || (self.sure && lead > 0.0);
    }
}

/// The place of the largest value at most `near` places from `place`, between 2 places, in beats from
/// -0.5 to 0.5.
fn top_near(places: &[f64; PLACES], place: usize, near: usize) -> f64 {
    let at = |place: usize| places[place % PLACES];
    let from = place + PLACES - near;
    let top = (from..=from + 2 * near)
        .max_by(|a, b| at(*a).total_cmp(&at(*b)))
        .unwrap_or(from);
    let top = top as f64 + turn(at(top + PLACES - 1), at(top), at(top + 1));
    (top / PLACES as f64 + 0.5).rem_euclid(1.0) - 0.5
}
