//! Playing cue stacks follow a continuous count of elapsed beats. Waiting cue stacks start on a
//! grid of beats and bars. A tap or a beat of a source can move the grid while elapsed
//! beats keep counting from the same position.
//!
//! Who sets the tempo
//!
//! ```text
//! Feed   --tap: aligns the grid-------------------------------------> OneTap
//! OneTap --a second tap, 200 ms to 2 s on: their interval----------> Tapped
//! OneTap --first nanosecond past 2 s, release, or set the list------> Feed
//! Tapped --tap: the mean of the intervals of the series-------------> Tapped
//! Tapped --a typed tempo, a new list: the list's driver--------------> Feed
//! any    --a beat of the selected source: its tempo, rule E for Audio---> Feed
//! ```
//!
//! A tap has an effect only while the selected [`TempoSource`] is Number. With another
//! source the clock drops the tap: it leaves the grid, the tempo and the state above as
//! they are. Selecting a source changes none of them either: it only starts rule E and
//! the rule of VirtualDJ again.
//!
//! The Beat offset moves the grid of the source Audio in time, in whole ms from -200 to 200:
//! a positive value moves it later. Rule E reads each beat with no offset, and the offset
//! moves the grid that rule E gives. A change of the offset moves the grid at once, also
//! with no beat, and changes no tempo and no elapsed count ([`Clock::offset`]).
//!
//! The switch Start on audio beats decides what a launch with Start Beat or Bar does while
//! Audio is selected. Off, it starts at once. On, it waits for the next beat or bar of the
//! grid. The beats of Audio move the grid in both states, and so drive FX
//! ([`Clock::start_on_audio`], [`Clock::next`]).
//!
//! The BPM range gives the tempo of each beat of Audio before rule E reads it: 72 to 144
//! takes it as it comes, 100 to 200 doubles or halves it into 100 to 200 BPM ([`BpmRange`]).
//! A selection of a range starts rule E again ([`Clock::bpm_range`]).
//!
//! The internal tempo drives when no taps hold. When one tap lapses, the clock releases
//! it at that instant and follows the internal tempo. A waiting cue stack keeps the time of a
//! beat crossed before the lapse, even on a later wake (`Dating`: Lapsed until the grid
//! moves again). The feed list of `docs/design/tempo-feeds.md` was removed on
//! 2026-12-09 (#673): no product path used it. It returns with #675.
//!
//! A tap under 200 ms after the last is a bounce: ignored. A tap more than 2 s after the
//! last starts a new series at the current tempo. The tempo is the mean of the intervals
//! between the last 8 taps of the series. An interval more than 1/4 away from this mean is
//! a new tempo: it starts a new series and sets the tempo alone ([`Taps`]). Intervals and
//! the lapse count from the time each tap was sent, even when it missed a frame. A tap marks
//! a beat: the first tap of a series keeps the number of the grid at an exact beat and moves
//! it on to the next one otherwise, and each later tap is the beat after the tap before it
//! (TAP-AVERAGE).
//!
//! A beat of a source ([`SourceBeat`]) has no due time: the clock applies it at the first
//! wake after it comes, also when its engine time is before the start of the grid or
//! before the engine time 0. The clock drops a beat of a source that is not selected, and
//! no other beat. A beat of VirtualDJ puts the beat of the grid nearest to its engine time
//! on that time at once, also a beat with `change`. Its tempo is the `bpm` of the beat, and
//! only with no `bpm` the time from the beat before ([`Dj`]). The tempo of the song, which
//! VirtualDJ sends with no beat, is the start value until 2 beats came. The `pos` of a beat
//! sets the bar: a bar starts on a `pos` that is a multiple of 4, and a waiting launch for
//! a bar follows the bar that a later beat sets (VDJ-BEATS). A beat of Audio follows rule
//! E of the spike `clock` ([`Heard`]): it moves the grid by half of its distance to the
//! nearest beat, and the tempo comes from the gaps between the beats, so a tempo number
//! that is wrong does not move the grid off the music (AUDIO-LOCK). The grid and the elapsed count have their own starts, so a beat
//! moves only the grid. The elapsed count never jumps. Only its rate changes. A tempo is
//! kept exactly (124 BPM is 124 beats a minute), and every decision on the grid is made by
//! [`Clock::crossing`].

use crate::TimeUnit;
use core::time::Duration;
use serde::{Deserialize, Serialize, Serializer};

/// Beats in a bar of the grid.
pub const BEATS_PER_BAR: u64 = 4;

/// One beat, in the fixed point the clock counts in.
const ONE: u64 = 1 << 32;

/// Taps closer than this are one tap bouncing.
const BOUNCE: Duration = Duration::from_millis(200);

/// Taps further apart than this make no interval; one tap lapses after it. A source with no
/// beat for longer than this sends no beat.
const LAPSE: Duration = Duration::from_secs(2);

/// The intervals between the last 8 taps.
const INTERVALS: usize = 7;

/// The beat lengths that rule E keeps for the tempo of Audio.
const LENGTHS: usize = 8;

/// Rule E takes the tempo of the gaps from this count of beat lengths on, takes a gap that is
/// far off the beats from this count of repeats on, and holds its gate of 1/4 beat from this
/// count of moves of the grid on.
const SURE: u32 = 4;

/// A beat in the nanoseconds of [`Since`]: 1 beat is 1 s, so a plan reads beats as it reads time.
const BEAT_NANOS: u64 = 1_000_000_000;

/// Two counts that are less than this apart are the same place, in [`ONE`]s: the clock rounds a
/// crossing to 1 ns and a count to its next part, and this is some of these steps.
const ROUNDING: u32 = 1 << 8;

/// A tempo the internal feed takes: 30 to 300 beats a minute.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "u16")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Bpm(u16);

impl Default for Bpm {
    fn default() -> Self {
        Self::FEED
    }
}

impl Bpm {
    pub const LEAST: Self = Self(30);
    pub const MOST: Self = Self(300);

    /// The internal feed's tempo until a client sets one.
    pub const FEED: Self = Self(124);

    /// `None` outside `LEAST` to `MOST`.
    pub const fn new(bpm: u16) -> Option<Self> {
        if Self::LEAST.0 <= bpm && bpm <= Self::MOST.0 {
            Some(Self(bpm))
        } else {
            None
        }
    }

    /// The nearest one to `tempo`.
    fn nearest(tempo: Tempo) -> Self {
        let Tempo { span, beats } = tempo;
        let span = span.max(1);
        let bpm = (beats * 60_000_000_000 + span / 2) / span;
        let bpm = u16::try_from(bpm).unwrap_or(u16::MAX);
        Self(bpm.clamp(Self::LEAST.0, Self::MOST.0))
    }

    /// Its beats in a minute, exactly: 124 BPM is no whole number of nanoseconds a beat.
    const fn tempo(self) -> Tempo {
        Tempo {
            span: 60_000_000_000,
            beats: self.0 as u64,
        }
    }
}

/// How fast the clock counts: `beats` beats in `span` nanoseconds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Tempo {
    span: u64,
    beats: u64,
}

impl Tempo {
    /// The tempo of a source: `milli` thousandths of a beat a minute, exactly.
    const fn of_milli(milli: u32) -> Self {
        let span = 60_000_000_000_000;
        let common = gcd(span, milli as u64);
        Self {
            span: span / common,
            beats: milli as u64 / common,
        }
    }

    /// One beat in `gap`, a tap's interval: 200 ms to 2 s.
    fn every(gap: Duration) -> Self {
        Self {
            span: u64::try_from(gap.as_nanos()).unwrap_or(u64::MAX),
            beats: 1,
        }
    }

    /// The tempo of the first `count` of `lengths`, 1 to 8 beat lengths in nanoseconds: the
    /// mean of the lengths in 10 % of their median, or the median when no length is that
    /// near.
    fn of_lengths(mut lengths: [u64; LENGTHS], count: usize) -> Self {
        let sorted = lengths.get_mut(..count).unwrap_or_default();
        sorted.sort_unstable();
        let middle = |at: usize| sorted.get(at).copied().unwrap_or(0);
        let twice_median = middle(count.saturating_sub(1) / 2) + middle(count / 2);
        let (span, beats) = sorted
            .iter()
            .filter(|length| 10 * (2 * **length).abs_diff(twice_median) <= twice_median)
            .fold((0, 0), |(span, beats), length| (span + length, beats + 1));
        if beats > 0 {
            Self { span, beats }
        } else {
            Self {
                span: twice_median,
                beats: 2,
            }
        }
    }

    /// The tempo doubled or halved until it is `least` beats a minute or more and below twice
    /// `least`. `self` has 1 beat or more in a span of 1 ns or more, as the tempo of each beat
    /// of a source has ([`source_tempo`]).
    fn within(self, least: u64) -> Self {
        // Beats a minute below `most`: 60 s times the beats below `most` times the span.
        let below = |tempo: Self, most: u64| {
            60_000_000_000 * u128::from(tempo.beats) < u128::from(most) * u128::from(tempo.span)
        };
        let mut tempo = self;
        while below(tempo, least) {
            tempo.beats *= 2;
        }
        while !below(tempo, 2 * least) {
            tempo.span *= 2;
        }
        tempo
    }

    /// Whether both count at the same rate.
    fn same(self, other: Self) -> bool {
        u128::from(self.span) * u128::from(other.beats)
            == u128::from(other.span) * u128::from(self.beats)
    }

    fn rate(self) -> u128 {
        u128::from(ONE) * u128::from(self.beats)
    }

    fn travel(self, time: Duration) -> u128 {
        time.as_nanos().saturating_mul(self.rate())
    }

    /// The parts of one beat in [`Count::parts`].
    fn beat(self) -> i128 {
        i128::from(ONE) * i128::from(self.span)
    }
}

/// The greatest common divisor of `a` and `b`, 1 or more for `b` above 0.
const fn gcd(a: u64, b: u64) -> u64 {
    if b == 0 { a } else { gcd(b, a % b) }
}

impl TryFrom<u16> for Bpm {
    type Error = &'static str;

    fn try_from(bpm: u16) -> Result<Self, Self::Error> {
        Self::new(bpm).ok_or("a tempo is 30 to 300 beats a minute")
    }
}

/// The Beat offset of the source Audio, in whole ms from -200 to 200: a positive value
/// moves the beats of the Tempo source Audio later. 0 is the first value.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "i16")]
pub struct BeatOffset(i16);

impl BeatOffset {
    pub const LEAST: Self = Self(-200);
    pub const MOST: Self = Self(200);

    /// `None` outside `LEAST` to `MOST`.
    pub const fn new(ms: i16) -> Option<Self> {
        if Self::LEAST.0 <= ms && ms <= Self::MOST.0 {
            Some(Self(ms))
        } else {
            None
        }
    }

    /// The offset in ms.
    pub const fn ms(self) -> i16 {
        self.0
    }

    /// The offset in nanoseconds.
    const fn nanos(self) -> i64 {
        self.0 as i64 * 1_000_000
    }
}

impl TryFrom<i16> for BeatOffset {
    type Error = &'static str;

    fn try_from(ms: i16) -> Result<Self, Self::Error> {
        Self::new(ms).ok_or("a Beat offset is -200 to 200 ms")
    }
}

/// The time between two reports of a deck that the desk asks VirtualDJ for, in whole ms from
/// 1 to 1000. 10 is the first value.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "u16")]
pub struct ReportPeriod(u16);

impl ReportPeriod {
    pub const LEAST: Self = Self(1);
    pub const MOST: Self = Self(1000);

    /// `None` outside `LEAST` to `MOST`.
    pub const fn new(ms: u16) -> Option<Self> {
        if Self::LEAST.0 <= ms && ms <= Self::MOST.0 {
            Some(Self(ms))
        } else {
            None
        }
    }

    /// The period in ms.
    pub const fn ms(self) -> u16 {
        self.0
    }
}

impl Default for ReportPeriod {
    fn default() -> Self {
        Self(10)
    }
}

impl TryFrom<u16> for ReportPeriod {
    type Error = &'static str;

    fn try_from(ms: u16) -> Result<Self, Self::Error> {
        Self::new(ms).ok_or("a report period is 1 to 1000 ms")
    }
}

/// When a play starts: at once, or on the first beat or bar of the grid on or after the
/// time the request was sent.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum When {
    #[default]
    Now,
    Beat,
    Bar,
}

/// Where the tempo comes from, as the operator selects it (M29). Number is the first value.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum TempoSource {
    #[default]
    Number,
    Audio,
    VirtualDJ,
}

/// The BPM range of the tempo source Audio, as the operator selects it. 72 to 144 is the
/// first value: the clock takes the tempo of a beat of Audio as it comes, and the analysis
/// of the fork gives half of a tempo above 144 BPM. 100 to 200 doubles a tempo below 100
/// BPM and halves a tempo of 200 BPM or more, so the grid of fast music has each of its
/// beats. The range changes no tempo of Number or VirtualDJ.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum BpmRange {
    #[default]
    From72To144,
    From100To200,
}

impl BpmRange {
    /// The tempo of a beat of Audio with the tempo `tempo` in this range.
    fn of(self, tempo: Tempo) -> Tempo {
        match self {
            Self::From72To144 => tempo,
            Self::From100To200 => tempo.within(100),
        }
    }
}

/// A beat that a tempo source sends to the clock (M29): its source, its engine time, and
/// the tempo of the source if it has one. VirtualDJ also sends the tempo of the song with
/// no beat (VDJ-BEATS). It has no due time: the clock applies it at the first wake after it
/// comes ([`Clock::beat`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SourceBeat {
    source: TempoSource,
    /// Nanoseconds since the engine started: below 0 for a beat before the start.
    time: i64,
    tempo: Option<Tempo>,
    mark: Mark,
    /// When its block of sound came, and when the analysis found it there, as `time`. A beat that
    /// comes with no sound has its own time for both.
    detected: [i64; 2],
}

/// What a [`SourceBeat`] marks at its time (VDJ-BEATS).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Mark {
    /// A beat. VirtualDJ also sends its place `pos` in the song, and `change` on the first
    /// beat after a change of track or of tempo.
    Beat { pos: Option<i64>, change: bool },
    /// No beat: the tempo of the song, which VirtualDJ sends as a command of its own.
    Song,
}

/// The tempo `milli_bpm`, in thousandths of a beat a minute: `None` outside 30 to 300 beats
/// a minute.
fn source_tempo(milli_bpm: u32) -> Option<Tempo> {
    (30_000..=300_000)
        .contains(&milli_bpm)
        .then(|| Tempo::of_milli(milli_bpm))
}

impl SourceBeat {
    /// The beat of `source` at `time`, in nanoseconds since the engine started, with the
    /// tempo `milli_bpm` in thousandths of a beat a minute. `None` for Number, which sends
    /// no beat, and for a tempo outside 30 to 300 beats a minute.
    pub fn new(source: TempoSource, time: i64, milli_bpm: Option<u32>) -> Option<Self> {
        let tempo = match milli_bpm {
            None => None,
            Some(milli) => Some(source_tempo(milli)?),
        };
        (source != TempoSource::Number).then_some(Self {
            source,
            time,
            tempo,
            mark: Mark::Beat {
                pos: None,
                change: false,
            },
            detected: [time; 2],
        })
    }

    /// The beat with its place `pos` in the song and `change`, as VirtualDJ sends them.
    /// The other sources send neither, and the clock reads them only for VirtualDJ.
    #[must_use]
    pub const fn in_song(self, pos: Option<i64>, change: bool) -> Self {
        Self {
            mark: Mark::Beat { pos, change },
            ..self
        }
    }

    /// The tempo of the song `milli_bpm`, in thousandths of a beat a minute, that `source`
    /// sends at `time` with no beat. `None` for a source other than VirtualDJ, and for a
    /// tempo outside 30 to 300 beats a minute.
    pub fn song(source: TempoSource, time: i64, milli_bpm: u32) -> Option<Self> {
        let tempo = source_tempo(milli_bpm)?;
        (source == TempoSource::VirtualDJ).then_some(Self {
            source,
            time,
            tempo: Some(tempo),
            mark: Mark::Song,
            detected: [time; 2],
        })
    }

    /// The beat, whose block of sound came at `came`, and which the analysis found there at `found`,
    /// in nanoseconds since the engine started. Only a trace reads them (BEAT-SOUND-DELAY).
    #[must_use]
    pub const fn detected(self, came: i64, found: i64) -> Self {
        Self {
            detected: [came, found],
            ..self
        }
    }

    /// How long after the beat its block of sound came, and the analysis found it, in nanoseconds.
    pub fn delays(&self) -> [u64; 2] {
        (self.detected).map(|at| u64::try_from(at.saturating_sub(self.time)).unwrap_or(0))
    }

    /// The engine time of the beat, in nanoseconds since the engine started.
    pub const fn time(&self) -> i64 {
        self.time
    }

    /// The source that sent the beat.
    pub const fn source(&self) -> TempoSource {
        self.source
    }
}

/// What the decoder of the link to VirtualDJ did with the bytes of one read, as the link
/// tells the tick: how many messages it read to their end, how many the grammar of JSON
/// stopped, and the time it took for all of them. The tick counts it in the load of the link
/// (A 186).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Decoded {
    pub messages: u32,
    pub refused: u32,
    pub work: Duration,
}

/// Who sets the tempo, and the last tap that counts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    Feed,
    OneTap { at: Duration },
    Tapped { at: Duration },
}

impl Source {
    fn lapse(self, by: Duration) -> Option<Duration> {
        match self {
            Self::OneTap { at } if by.saturating_sub(at) > LAPSE => {
                Some(at + LAPSE + Duration::from_nanos(1))
            }
            Self::Feed | Self::OneTap { .. } | Self::Tapped { .. } => None,
        }
    }
}

impl Serialize for Source {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let (index, name) = match self {
            Self::Feed => (0, "Feed"),
            Self::OneTap { .. } => (1, "OneTap"),
            Self::Tapped { .. } => (2, "Tapped"),
        };
        serializer.serialize_unit_variant("Source", index, name)
    }
}

/// The taps of one series (TAP-AVERAGE).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Taps {
    /// The beat of the grid that the last tap marked.
    beat: u64,
    /// The intervals between the taps in nanoseconds, the newest first: 0 for none.
    intervals: [u32; INTERVALS],
}

impl Taps {
    /// The first tap of a series marks `beat`.
    const fn first(beat: u64) -> Self {
        Self {
            beat,
            intervals: [0; INTERVALS],
        }
    }

    /// The next tap, `interval` after the last one, 200 ms to 2 s: it marks the next beat. An
    /// interval more than 1/4 away from the mean of the series starts a new series.
    fn next(self, interval: Duration) -> Self {
        let nanos = u32::try_from(interval.as_nanos()).unwrap_or(u32::MAX);
        let Tempo { span, beats } = self.tempo();
        let new = 4 * (u64::from(nanos) * beats).abs_diff(span) > span;
        let [a, b, c, d, e, f, _] = if new { [0; INTERVALS] } else { self.intervals };
        Self {
            beat: self.beat.saturating_add(1),
            intervals: [nanos, a, b, c, d, e, f],
        }
    }

    /// The mean of the intervals: no beats in no time after the first tap.
    fn tempo(self) -> Tempo {
        let taken = self.intervals.iter().filter(|nanos| **nanos > 0);
        taken.fold(Tempo { span: 0, beats: 0 }, |mean, nanos| Tempo {
            span: mean.span + u64::from(*nanos),
            beats: mean.beats + 1,
        })
    }
}

/// The clock as a picture shows it, at the time it was settled to.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Reading {
    /// The tempo in charge.
    pub bpm: f64,
    /// The internal feed's tempo.
    pub feed: Bpm,
    #[cfg_attr(feature = "ts", ts(type = "\"Feed\" | \"OneTap\" | \"Tapped\""))]
    pub source: Source,
    /// The source of the tempo that the operator selected.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub selected: TempoSource,
    /// The Beat offset of the source Audio, in ms.
    pub beat_offset: i16,
    /// Whether the selected source is VirtualDJ or Audio and sends no beat.
    pub no_beat: bool,
    /// Whether a launch with Start Beat or Bar waits for the beats of Audio while Audio is
    /// selected.
    pub start_on_audio: bool,
    /// The BPM range of the source Audio.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub bpm_range: BpmRange,
    /// Where the grid is, in beats: a whole number is a beat, a multiple of four a bar.
    pub beat: f64,
    /// Beats elapsed since the engine started. A play's own beat is this less its start.
    pub elapsed: f64,
}

/// A Q32 beat count and the fraction of its next count, in tempo.span parts.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct Count {
    whole: u64,
    part: u64,
}

impl Count {
    const fn whole(whole: u64) -> Self {
        Self { whole, part: 0 }
    }

    fn beat(beat: u64) -> Self {
        Self::whole(beat.saturating_mul(ONE))
    }

    fn parts(self, tempo: Tempo) -> u128 {
        u128::from(self.whole) * u128::from(tempo.span) + u128::from(self.part)
    }

    fn advance(self, parts: u128, tempo: Tempo) -> Self {
        let total = parts.saturating_add(u128::from(self.part));
        let span = u128::from(tempo.span);
        Self {
            whole: self
                .whole
                .saturating_add(u64::try_from(total / span).unwrap_or(u64::MAX)),
            part: (total % span) as u64,
        }
    }

    fn at_tempo(self, from: Tempo, to: Tempo) -> Self {
        // All internal feeds share one span, so changing BPM carries the part exactly.
        // A tap can use another span. Round up to its next part as for a grid crossing.
        let (_, part) = self.part_at_tempo(from, to);
        if part >= u128::from(to.span) {
            Self::whole(self.whole.saturating_add(1))
        } else {
            Self {
                whole: self.whole,
                part: part as u64,
            }
        }
    }

    /// The fraction of a Q32 count in the new tempo's parts, rounded down and up.
    fn part_at_tempo(self, from: Tempo, to: Tempo) -> (u128, u128) {
        let scaled = u128::from(self.part) * u128::from(to.span);
        let span = u128::from(from.span);
        (scaled / span, scaled.div_ceil(span))
    }
}

/// Elapsed Q32 beat counts, retaining the fraction measured by the clock.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BeatTime {
    count: Count,
    span: u64,
}

impl From<u64> for BeatTime {
    fn from(whole: u64) -> Self {
        Self {
            count: Count::whole(whole),
            span: 1,
        }
    }
}

impl BeatTime {
    /// Count in beats for the wire picture.
    pub(crate) fn beats(self) -> f64 {
        (self.count.whole as f64 + self.count.part as f64 / self.span as f64) / ONE as f64
    }

    pub(crate) fn after(self, other: Self) -> bool {
        (
            self.count.whole,
            u128::from(self.count.part) * u128::from(other.span),
        ) > (
            other.count.whole,
            u128::from(other.count.part) * u128::from(self.span),
        )
    }
}

/// The time and the beats from one moment to now, and how long a beat lasts now (CHASE-BEATS),
/// in whole nanoseconds. A beat counts as 1 s ([`BEAT_NANOS`]), so the plan of a cue stack
/// reads the count of its Time unit as a time ([`Since::of`]).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Since {
    time: u64,
    beats: u64,
    beat: u32,
}

impl Since {
    /// `time` at a tempo that does not change, where a beat lasts `beat`: for a cue stack in a
    /// song, which counts the beats on the grid of the song (SONG-SHOW).
    pub fn at_tempo(time: Duration, beat: Duration) -> Self {
        let beat = u32::try_from(whole_nanos(beat)).unwrap_or(u32::MAX).max(1);
        let time = whole_nanos(time);
        Self {
            time,
            beats: scaled(time, BEAT_NANOS, u64::from(beat)),
            beat,
        }
    }

    /// The count of `unit`.
    pub const fn of(self, unit: TimeUnit) -> Duration {
        Duration::from_nanos(match unit {
            TimeUnit::Seconds => self.time,
            TimeUnit::Beats => self.beats,
        })
    }

    /// Both counts since the later moment `at`.
    pub const fn after(self, at: Self) -> Self {
        Self {
            time: self.time.saturating_sub(at.time),
            beats: self.beats.saturating_sub(at.beats),
            beat: self.beat,
        }
    }

    /// Both counts at the moment `elapsed` earlier in `unit`. The count of the other unit comes
    /// from the length of a beat now, so it is right only when the tempo did not change since.
    pub fn before(self, unit: TimeUnit, elapsed: Duration) -> Self {
        let elapsed = whole_nanos(elapsed);
        let beat = u64::from(self.beat.max(1));
        let (time, beats) = match unit {
            TimeUnit::Seconds => (elapsed, scaled(elapsed, BEAT_NANOS, beat)),
            TimeUnit::Beats => (scaled(elapsed, beat, BEAT_NANOS), elapsed),
        };
        Self {
            time: self.time.saturating_sub(time),
            beats: self.beats.saturating_sub(beats),
            beat: self.beat,
        }
    }

    /// Both counts with `count` more.
    pub fn plus(self, count: Duration) -> Self {
        let count = whole_nanos(count);
        Self {
            time: self.time.saturating_add(count),
            beats: self.beats.saturating_add(count),
            beat: self.beat,
        }
    }
}

impl From<Duration> for Since {
    /// `time` at 60 beats a minute: for a plan that samples at a time and not at a clock.
    fn from(time: Duration) -> Self {
        let time = whole_nanos(time);
        Self {
            time,
            beats: time,
            beat: BEAT_NANOS as u32,
        }
    }
}

impl TimeUnit {
    /// The time that `count` of this unit lasts, when a beat lasts `beat`.
    pub fn time(self, count: Duration, beat: Duration) -> Duration {
        match self {
            Self::Seconds => count,
            Self::Beats => {
                Duration::from_nanos(scaled(whole_nanos(count), whole_nanos(beat), BEAT_NANOS))
            }
        }
    }
}

/// `count` times `to` / `from`.
fn scaled(count: u64, to: u64, from: u64) -> u64 {
    u64::try_from(u128::from(count) * u128::from(to) / u128::from(from)).unwrap_or(u64::MAX)
}

pub(crate) fn whole_nanos(time: Duration) -> u64 {
    u64::try_from(time.as_nanos()).unwrap_or(u64::MAX)
}

/// The beats of one play since its start (CHASE-BEATS), in [`ONE`]s. It counts the elapsed
/// beats of the clock, so a tempo changes only its rate. When the grid moves, it goes `off`
/// of a beat more, or less, in a straight line from the elapsed count `from` to `until`, the
/// next beat of the grid that is half a beat or more away. So it never jumps, never goes back,
/// and is on the beat again at that beat.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct BeatCount {
    /// The elapsed count at which it counts 0, without `off`.
    start: i64,
    /// The place of the grid between 2 beats at each whole beat of the play: 0 for a play that
    /// starts on a beat.
    phase: u32,
    off: i32,
    from: i64,
    until: i64,
}

impl BeatCount {
    /// The beats of a play that starts at `start` on `clock`: `on_beat` with Start Beat or Bar,
    /// else it keeps its distance to the beat.
    pub(crate) fn start(clock: &Clock, start: Duration, on_beat: bool) -> Self {
        let start = signed_count(clock.elapsed_at(start));
        let phase = if on_beat {
            0
        } else {
            // the grid and the elapsed count run at one rate from now to the start
            (clock.grid() as i64 + start - signed_count(clock.elapsed_now())) as u32
        };
        Self {
            start,
            phase,
            off: 0,
            from: start,
            until: start,
        }
        .follow(clock)
    }

    /// The beats of the same play, when it starts at `start` on a clock that changed.
    pub(crate) fn again(self, clock: &Clock, start: Duration) -> Self {
        Self::start(clock, start, self.phase == 0)
    }

    /// The part of `off` that it went at the elapsed count `elapsed`.
    fn moved(self, elapsed: i64) -> i64 {
        if elapsed >= self.until {
            return i64::from(self.off);
        }
        let gone = i128::from(self.off) * i128::from(elapsed.saturating_sub(self.from).max(0));
        (gone / i128::from(self.until.saturating_sub(self.from).max(1))) as i64
    }

    /// The beats at the elapsed count `elapsed`, below 0 before the start.
    fn at(self, elapsed: i64) -> i64 {
        elapsed
            .saturating_sub(self.start)
            .saturating_add(self.moved(elapsed))
    }

    /// The count after the grid of `clock` moved: it goes the nearest way to the beat. It stays
    /// as it is when the grid did not move.
    pub(crate) fn follow(self, clock: &Clock) -> Self {
        let now = signed_count(clock.elapsed_now());
        let grid = clock.grid();
        let count = self.at(now);
        // the places between 2 beats, around the circle: from half a beat back to half a beat on
        let off = (grid as u32)
            .wrapping_sub(self.phase)
            .wrapping_sub(count as u32) as i32;
        let more = i64::from(off) - (i64::from(self.off) - self.moved(now));
        if more.unsigned_abs() < u64::from(ROUNDING) {
            return Self {
                off: self.off.saturating_add(more as i32),
                ..self
            };
        }
        let beat = grid.saturating_add(ONE / 2).div_ceil(ONE);
        Self {
            start: now.saturating_sub(count),
            phase: self.phase,
            off,
            from: now,
            until: now.saturating_add(signed_count(beat.saturating_mul(ONE).saturating_sub(grid))),
        }
    }

    /// The time from `begun` to `now` and the beats of the play at `now`.
    pub(crate) fn since(self, clock: &Clock, begun: Duration, now: Duration) -> Since {
        let count = self.at(signed_count(clock.elapsed_at(now))).max(0);
        // to the nearest nanosecond: a count rounded down puts a cue 1 frame after its beat
        let beats =
            (u128::from(count.unsigned_abs()) * u128::from(BEAT_NANOS) + u128::from(ONE / 2)) >> 32;
        Since {
            time: whole_nanos(now.saturating_sub(begun)),
            beats: u64::try_from(beats).unwrap_or(u64::MAX),
            beat: u32::try_from(clock.period().as_nanos()).unwrap_or(u32::MAX),
        }
    }
}

/// A count in [`ONE`]s, with a sign.
fn signed_count(count: u64) -> i64 {
    i64::try_from(count).unwrap_or(i64::MAX)
}

/// Both counts at a change of grid or tempo, each with its own start: the elapsed count at
/// `from`, the grid at `grid_from`. A change of tempo takes both at one time. A beat of a
/// source moves only the grid. Their origin preserves fractional crossings.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Origin {
    from: Duration,
    elapsed: Count,
    grid_from: Duration,
    grid: Count,
    tempo: Tempo,
}

impl Origin {
    fn elapsed_after(&self, parts: u128) -> BeatTime {
        BeatTime {
            count: self.elapsed.advance(parts, self.tempo),
            span: self.tempo.span,
        }
    }

    /// When a freely running grid reaches this beat.
    fn crossing(&self, beat: u64) -> Duration {
        let nanos = self.distance_to(beat).div_ceil(self.tempo.rate());
        self.grid_from.saturating_add(Duration::from_nanos(
            u64::try_from(nanos).unwrap_or(u64::MAX),
        ))
    }

    /// The grid at `t`: a time before its start gives the grid at its start.
    fn grid_at(&self, t: Duration) -> Count {
        let since = t.saturating_sub(self.grid_from);
        self.grid.advance(self.tempo.travel(since), self.tempo)
    }

    /// The beat of the grid nearest to `time`, in nanoseconds since the engine started, and
    /// the parts from the grid at `time` to that beat: above 0 when the beat comes later.
    /// The grid runs on at its tempo before its start and before 0, too.
    fn nearest(&self, time: i64) -> (i128, i128) {
        let since = i128::from(time) - signed(self.grid_from);
        let place = signed_parts(self.grid, self.tempo) + since * signed_rate(self.tempo);
        let beat = self.tempo.beat();
        let nearest = (2 * place + beat).div_euclid(2 * beat);
        (nearest, nearest * beat - place)
    }

    /// Distance from the stored grid to a whole beat, in tempo.span parts.
    fn distance_to(&self, beat: u64) -> u128 {
        Count::beat(beat)
            .parts(self.tempo)
            .saturating_sub(self.grid.parts(self.tempo))
    }
}

/// `time` in nanoseconds, with a sign.
fn signed(time: Duration) -> i128 {
    i128::try_from(time.as_nanos()).unwrap_or(i128::MAX)
}

/// The parts of `count` at `tempo`, with a sign.
fn signed_parts(count: Count, tempo: Tempo) -> i128 {
    i128::try_from(count.parts(tempo)).unwrap_or(i128::MAX)
}

/// The parts that `tempo` counts in a nanosecond, with a sign.
fn signed_rate(tempo: Tempo) -> i128 {
    i128::try_from(tempo.rate()).unwrap_or(i128::MAX)
}

/// The grid at `at` that is `before` parts of `tempo` before the beat `beat` at `time`, in
/// nanoseconds since the engine started, and runs at `tempo`. A beat before the first beat
/// at `at` counts from the first beat on, as no count is below 0.
fn grid_through(beat: i128, before: i128, time: i64, at: Duration, tempo: Tempo) -> Count {
    let one = tempo.beat();
    let mut parts = beat * one - before + (signed(at) - i128::from(time)) * signed_rate(tempo);
    if parts < 0 {
        parts += (one - 1 - parts) / one * one;
    }
    let span = i128::from(tempo.span);
    Count {
        whole: u64::try_from(parts / span).unwrap_or(u64::MAX),
        part: u64::try_from(parts % span).unwrap_or(0),
    }
}

/// Which grid dates a time before the clock's origin: one state, one transition
/// ([`Dating::after`]), table in `tempo-feeds.md` 4a ("Dating").
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Dating {
    /// The origin's grid: a time before it is taken at its instant.
    Current,
    /// A one tap lapsed and its release moved the origin: a time before the origin is
    /// on the tapped grid, so a beat crossed before the lapse keeps its time.
    Lapsed { tapped: Origin },
}

/// What changes the dating: the only two writers are a lapse and a rebase.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DatingEvent {
    /// A one tap lapsed: `before` is the origin it had, `moved` whether the release
    /// moved the origin.
    Lapse { before: Origin, moved: bool },
    /// The counts are taken again at a new origin (tap, release, feed, list, lock, a
    /// heard beat off its crossing, a new tempo).
    Rebase,
}

impl Dating {
    /// Every transition.
    const fn after(self, event: DatingEvent) -> Self {
        match event {
            DatingEvent::Lapse {
                before,
                moved: true,
            } => Self::Lapsed { tapped: before },
            DatingEvent::Lapse { moved: false, .. } => self,
            DatingEvent::Rebase => Self::Current,
        }
    }
}

/// What the clock keeps of the beats of Audio for rule E of the spike `clock` (AUDIO-LOCK:
/// `E`, `octave` and `phase` of `harness/out/parallel-crates/spikes/clock/src/lib.rs`).
/// Audio sends each beat with the delay of the kick and the known error of its tempo
/// number taken off, so the clock takes the time as it comes, and the tempo number in the
/// BPM range. A selection of a tempo source or of a BPM range starts it again.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Heard {
    /// The engine time of the last beat that counts for the gaps, in nanoseconds.
    last: Option<i64>,
    /// The last gap between two such beats, in nanoseconds.
    gap: Option<i128>,
    /// The gaps in a row up to the last one that are each in 10 % of the gap before.
    repeats: u32,
    /// The last beat lengths in nanoseconds, the newest first, and how many of them count.
    lengths: [u64; LENGTHS],
    count: usize,
    /// The beats that moved the grid.
    taken: u32,
    /// The beats in a row that were more than 1/4 beat off the grid by about the same part
    /// of a beat, and the distance of the first of them to its nearest beat, in [`ONE`]s.
    misses: u32,
    miss_off: i128,
}

impl Heard {
    /// No beat of Audio yet.
    const NONE: Self = Self {
        last: None,
        gap: None,
        repeats: 0,
        lengths: [0; LENGTHS],
        count: 0,
        taken: 0,
        misses: 0,
        miss_off: 0,
    };

    /// The tempo part of rule E (`octave`) for a beat at `time` with the tempo number
    /// `unit`, and the tempo from `time` on: `None` keeps the tempo in use. A beat under
    /// 200 ms after the last one makes no gap, and a beat with no tempo number changes no
    /// tempo. A gap of up to 2 s in 1/8 beat of a whole count of beats of `unit` gives a
    /// beat length. A gap farther off, up to 1/4 beat, gives one only after 4 repeats, each in
    /// 10 % of the gap before it: a song with a new tempo repeats its gap again and again, and
    /// a rhythm has at most 4 equal gaps of 0.75 beat in a row (AUDIO-TEMPO-DRIFT). The tempo
    /// is `unit` before 4 lengths, then the tempo of the last 8.
    fn gap(self, time: i64, unit: Option<Tempo>) -> (Self, Option<Tempo>) {
        let gap = self.last.map(|last| i128::from(time) - i128::from(last));
        if gap.is_some_and(|gap| gap < signed(BOUNCE)) {
            return (self, None);
        }
        let repeats = match (self.gap, gap) {
            (Some(before), Some(gap)) if 10 * (gap - before).abs() <= before => {
                self.repeats.saturating_add(1)
            }
            (Some(_) | None, _) => 0,
        };
        let mut heard = Self {
            last: Some(time),
            gap,
            repeats,
            ..self
        };
        let Some(unit) = unit else {
            return (heard, None);
        };
        if let Some(gap) = gap.filter(|gap| *gap <= signed(LAPSE)) {
            let (scaled, span) = (gap * i128::from(unit.beats), i128::from(unit.span));
            let beats = (2 * scaled + span) / (2 * span);
            let off = (scaled - beats * span).abs();
            let near = if repeats >= SURE { 4 } else { 8 };
            if beats >= 1 && near * off <= span {
                heard.lengths.rotate_right(1);
                heard.lengths[0] = u64::try_from((2 * gap + beats) / (2 * beats)).unwrap_or(0);
                heard.count = (heard.count + 1).min(LENGTHS);
            }
        }
        let tempo = if heard.count >= SURE as usize {
            Tempo::of_lengths(heard.lengths, heard.count)
        } else {
            unit
        };
        (heard, Some(tempo))
    }

    /// The phase part of rule E (`phase`) for a beat `off` parts before its nearest beat of
    /// the grid, in a beat of `one` parts: the parts that the grid moves at the beat. Each
    /// of the first 4 moves is half of the distance. From then on a beat in 1/4 beat moves
    /// the grid by half of the distance, and a beat farther off moves nothing. But 4 such
    /// beats in a row, each in 1/4 beat of the first on the circle of 1 beat, move the grid
    /// the full distance.
    fn moved(self, off: i128, one: i128) -> (Self, i128) {
        let taken = Self {
            taken: self.taken.saturating_add(1),
            misses: 0,
            ..self
        };
        if self.taken < SURE || 4 * off.abs() <= one {
            return (taken, off / 2);
        }
        let whole = i128::from(ONE);
        let part = off * whole / one;
        // The distance to the first miss on the circle of 1 beat: +0.48 and -0.49 are 0.03.
        let apart = (part - self.miss_off + whole / 2).rem_euclid(whole) - whole / 2;
        let (misses, miss_off) = if self.misses == 0 || 4 * apart.abs() > whole {
            (1, part)
        } else {
            (self.misses + 1, self.miss_off)
        };
        if misses < SURE {
            (
                Self {
                    misses,
                    miss_off,
                    ..self
                },
                0,
            )
        } else {
            (taken, off)
        }
    }
}

/// What the clock keeps of the beats of VirtualDJ for its tempo (VDJ-BEATS). A selection of
/// a tempo source starts it again.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Dj {
    /// The beats that came, up to 2. Until 2 came, the tempo of the song sets the tempo.
    beats: u8,
    /// The engine time of the last beat, in nanoseconds.
    last: Option<i64>,
}

impl Dj {
    /// No beat of VirtualDJ yet.
    const NONE: Self = Self {
        beats: 0,
        last: None,
    };

    /// The beat at `time` came, and the tempo from it on: the tempo `bpm` of the beat, and
    /// with no `bpm` the time from the beat before as 1 beat, if it is 200 ms to 2 s and the
    /// beat has no `change`. `None` keeps the tempo in use.
    fn beat(self, time: i64, bpm: Option<Tempo>, change: bool) -> (Self, Option<Tempo>) {
        let gap = self
            .last
            .filter(|_| !change)
            .and_then(|last| u64::try_from(time.saturating_sub(last)).ok())
            .map(Duration::from_nanos)
            .filter(|gap| (BOUNCE..=LAPSE).contains(gap));
        let dj = Self {
            beats: self.beats.saturating_add(1).min(2),
            last: Some(time),
        };
        (dj, bpm.or(gap.map(Tempo::every)))
    }

    /// Whether the tempo of the song sets the tempo: until 2 beats came.
    const fn starts(self) -> bool {
        self.beats < 2
    }
}

/// The beat clock. Every change happens at the time it was settled to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Clock {
    /// The time the clock was settled to, since the engine started.
    at: Duration,
    /// The time the last settle asked for: when the event it comes before was sent.
    /// Earlier than `at` for an event sent before a frame it missed.
    sent: Duration,
    origin: Origin,
    /// Which grid dates a time before the origin (`tempo-feeds.md` 4a, "Dating").
    dating: Dating,
    /// The last action of the operator on the grid, the tempo, the list or the taps. A
    /// beat of a source marks no change.
    changed: Duration,
    feed: Bpm,
    /// A one tap that lapsed stays here: [`Clock::source`] tells it as the feed.
    source: Source,
    /// The taps of the last series. They count only while `source` has a last tap.
    taps: Taps,
    /// The source of the tempo that the operator selected: only Number takes taps.
    selected: TempoSource,
    /// Whether PERFORM is on: the source is then VirtualDJ, and `selected` stays for after it.
    performs: bool,
    /// The Beat offset: how much later than rule E gives it the grid of Audio is.
    offset: BeatOffset,
    /// Whether a launch with Start Beat or Bar waits for the beats of Audio while Audio is
    /// selected: off at first.
    start_on_audio: bool,
    /// The BPM range that gives the tempo of each beat of Audio.
    bpm_range: BpmRange,
    /// What rule E keeps of the beats of Audio since the last selection of a source or of a
    /// BPM range.
    heard: Heard,
    /// What the clock keeps of the beats of VirtualDJ since the last selection of a source.
    dj: Dj,
    /// When the last beat of the selected source came, since the last selection of a source.
    beat_came: Option<Duration>,
    /// The beats from the count of the grid to the beat that the picture shows, 0 to 3: a
    /// bar starts where that beat is a multiple of 4. The `pos` of a beat of VirtualDJ sets
    /// it, and the other sources keep it.
    bar: u64,
}

impl Clock {
    /// A new engine's clock: the internal feed at [`Bpm::FEED`], on beat zero.
    pub const START: Self = Self {
        at: Duration::ZERO,
        sent: Duration::ZERO,
        origin: Origin {
            from: Duration::ZERO,
            elapsed: Count::whole(0),
            grid_from: Duration::ZERO,
            grid: Count::whole(0),
            tempo: Bpm::FEED.tempo(),
        },
        dating: Dating::Current,
        changed: Duration::ZERO,
        feed: Bpm::FEED,
        source: Source::Feed,
        taps: Taps::first(0),
        selected: TempoSource::Number,
        performs: false,
        offset: BeatOffset(0),
        start_on_audio: false,
        bpm_range: BpmRange::From72To144,
        heard: Heard::NONE,
        dj: Dj::NONE,
        beat_came: None,
        bar: 0,
    };

    /// Who sets the tempo now: one tap lapses 2 s after it was sent.
    pub fn source(&self) -> Source {
        if self.source.lapse(self.at).is_some() {
            Source::Feed
        } else {
            self.source
        }
    }

    /// The operator selects `selected` as the source of the tempo. The grid, its bar, the
    /// tempo and the taps stay as they are. Rule E and the rule of VirtualDJ start again:
    /// the beats and the beat lengths of before count no more. While PERFORM is on, the
    /// selection counts from the end of PERFORM.
    pub fn select(self, selected: TempoSource) -> Self {
        let clock = Self { selected, ..self };
        if self.performs {
            clock
        } else {
            clock.restarted()
        }
    }

    /// PERFORM turns on or off (SONG-PERFORM). While it is on, VirtualDJ gives the tempo.
    pub fn perform(self, performs: bool) -> Self {
        let clock = Self { performs, ..self };
        if clock.chosen() == self.chosen() {
            clock
        } else {
            clock.restarted()
        }
    }

    /// The source of the tempo now.
    fn chosen(&self) -> TempoSource {
        if self.performs {
            TempoSource::VirtualDJ
        } else {
            self.selected
        }
    }

    /// The clock at the start of a source.
    fn restarted(self) -> Self {
        Self {
            heard: Heard::NONE,
            dj: Dj::NONE,
            beat_came: None,
            ..self
        }
    }

    /// The operator sets the Beat offset. While Audio is selected, the grid moves at once
    /// by the change, later for a positive one, also with no beat of Audio. The tempo and
    /// the elapsed count stay, and so do the taps and the beats that rule E keeps. With
    /// another source the grid stays, and the offset counts from the next beat of Audio.
    pub fn offset(self, offset: BeatOffset) -> Self {
        let later = i128::from(offset.nanos()) - i128::from(self.offset.nanos());
        let clock = Self { offset, ..self };
        if later == 0 || self.chosen() != TempoSource::Audio {
            return clock;
        }
        let at = i64::try_from(self.at.as_nanos()).unwrap_or(i64::MAX);
        let (nearest, off) = clock.origin.nearest(at);
        let before = off + later * signed_rate(clock.origin.tempo);
        clock.through(nearest, before, at, clock.origin.tempo)
    }

    /// The operator sets the switch Start on audio beats. It changes no grid, no tempo and
    /// no play that waits: it decides only for the launches that come after it ([`Clock::next`]).
    pub fn start_on_audio(self, on: bool) -> Self {
        Self {
            start_on_audio: on,
            ..self
        }
    }

    /// The operator selects the BPM range of Audio. The grid and the tempo stay until the
    /// next beat of Audio, which has its tempo in the new range. Rule E starts again: the
    /// beat lengths of before count no more.
    pub fn bpm_range(self, bpm_range: BpmRange) -> Self {
        Self {
            bpm_range,
            heard: Heard::NONE,
            ..self
        }
    }

    /// How long a beat lasts now, to the nanosecond below.
    pub fn period(&self) -> Duration {
        Duration::from_nanos(self.origin.tempo.span / self.origin.tempo.beats.max(1))
    }

    /// The time the clock was settled to.
    pub const fn at(&self) -> Duration {
        self.at
    }

    /// The clock at `t`, if that is later, for an event sent at `t`.
    pub fn settle(self, t: Duration) -> Self {
        let at = self.at.max(t);
        Self {
            at,
            sent: t,
            ..self.lapse_between(self.at, at).unwrap_or(self)
        }
    }

    /// Follow the driver at the lapse, even when the frame skips over it. Keep the
    /// tap's send time so a second tap sent within the interval still counts.
    fn lapse_between(self, since: Duration, by: Duration) -> Option<Self> {
        let lapse = self.source.lapse(by)?;
        if lapse <= since {
            return None;
        }
        // A tap delivered after its own lapse first marks the grid at delivery.
        let clock = Self {
            at: lapse.max(self.origin.from),
            ..self
        };
        let released = clock.follow();
        Some(Self {
            dating: released.dating.after(DatingEvent::Lapse {
                before: self.origin,
                moved: released.origin.from > self.origin.from,
            }),
            ..released
        })
    }

    /// The elapsed position at `t`, including the fraction of a Q32 count.
    pub fn beat_at(&self, t: Duration) -> BeatTime {
        if t < self.origin.from
            && let Dating::Lapsed { tapped } = self.dating
        {
            let since = t.saturating_sub(tapped.from);
            return tapped.elapsed_after(tapped.tempo.travel(since));
        }
        let clock = self.lapse_between(self.at, t).unwrap_or(*self);
        clock.origin.elapsed_after(clock.advance(t))
    }

    /// The elapsed count at `t`, which is not before the last change, in [`ONE`]s.
    pub fn elapsed_at(&self, t: Duration) -> u64 {
        self.beat_at(t).count.whole
    }

    /// The elapsed count now, in [`ONE`]s.
    pub fn elapsed_now(&self) -> u64 {
        self.elapsed_at(self.at)
    }

    /// Where the grid is now, in [`ONE`]s.
    pub fn grid(&self) -> u64 {
        self.position_at(self.at).whole
    }

    /// Where the grid is now: whole [`ONE`]s, and the part of one in `tempo.span`ths. On
    /// a beat's crossing, exactly on that beat: the grid is there all that nanosecond.
    fn position_at(&self, t: Duration) -> Count {
        let grid = self.origin.grid_at(t);
        let below = grid.whole / ONE;
        let beat = Count::beat(below);
        if self.origin.grid <= beat && self.grid_crossing(below) == t {
            beat
        } else {
            grid
        }
    }

    /// The beat from which a launch waits: the first one on or after the time the launch
    /// was sent (the last settle), `None` for at once. [`Clock::due`] gives the beat it
    /// waits for. While Audio is selected and Start on audio beats is off, a launch with
    /// Beat or Bar starts at once.
    pub fn next(&self, when: When) -> Option<u64> {
        match when {
            When::Now => None,
            When::Beat | When::Bar
                if self.chosen() == TempoSource::Audio && !self.start_on_audio =>
            {
                None
            }
            When::Beat | When::Bar => Some(self.first_beat(self.sent)),
        }
    }

    /// The beat that a launch for `when` waits for from the beat `from` on: `from` for Beat,
    /// and the first beat of a bar from `from` on for Bar. The bar is the one of the grid
    /// now, so a beat of VirtualDJ that moves the bar moves a waiting launch for a bar too.
    pub fn due(&self, from: u64, when: When) -> u64 {
        match when {
            When::Now | When::Beat => from,
            When::Bar => from
                .saturating_add(self.bar)
                .div_ceil(BEATS_PER_BAR)
                .saturating_mul(BEATS_PER_BAR)
                .saturating_sub(self.bar),
        }
    }

    /// The first beat whose crossing is at `t` or later: the one the grid is on, else the
    /// next. Decided by [`Clock::crossing`], as a launch is.
    fn first_beat(&self, t: Duration) -> u64 {
        match self.position_at(t) {
            Count { whole, part: 0 } if whole.is_multiple_of(ONE) => whole / ONE,
            count => (count.whole / ONE).saturating_add(1),
        }
    }

    /// How long the grid needs from `t` to its next beat: nothing when it is on one.
    pub fn until_beat(&self, t: Duration) -> Duration {
        self.crossing(self.first_beat(t)).saturating_sub(t)
    }

    /// When the grid reaches beat `beat`. An automatic release preserves earlier crossings.
    pub fn crossing(&self, beat: u64) -> Duration {
        let crossing = self.grid_crossing(beat);
        // The released grid dates every beat already reached to its own origin.
        if crossing == self.origin.from
            && let Dating::Lapsed { tapped } = self.dating
        {
            return tapped.crossing(beat).min(crossing);
        }
        self.lapse_between(self.at, crossing)
            .map_or(crossing, |released| released.grid_crossing(beat))
    }

    /// The crossing on this grid, before any pending release.
    fn grid_crossing(&self, beat: u64) -> Duration {
        self.origin.crossing(beat)
    }

    /// Whether the grid reached beat `beat` by now.
    pub fn reached(&self, beat: u64) -> bool {
        self.crossing(beat) <= self.at
    }

    /// A tap, sent when the last settle asked for: its interval counts from the time it
    /// was sent, the beat it marks is now. Another source than Number drops it.
    pub fn tap(self) -> Self {
        if self.chosen() != TempoSource::Number {
            return self;
        }
        let sent = self.sent;
        let interval = match self.source {
            Source::Feed => None,
            Source::OneTap { at } | Source::Tapped { at } => Some(sent.saturating_sub(at)),
        };
        let (source, taps, tempo) = match interval {
            Some(interval) if interval < BOUNCE => return self,
            Some(interval) if interval <= LAPSE => {
                let taps = self.taps.next(interval);
                (Source::Tapped { at: sent }, taps, taps.tempo())
            }
            Some(_) | None => {
                let source = match self.source {
                    Source::Tapped { .. } => Source::Tapped { at: sent },
                    Source::Feed | Source::OneTap { .. } => Source::OneTap { at: sent },
                };
                let taps = Taps::first(self.first_beat(self.at));
                (source, taps, self.origin.tempo)
            }
        };
        // a tapped tempo is the internal one, as a typed one
        let feed = match source {
            Source::Tapped { .. } => Bpm::nearest(tempo),
            Source::Feed | Source::OneTap { .. } => self.feed,
        };
        let mut clock = Self {
            feed,
            source,
            taps,
            ..self.rebase(tempo)
        };
        clock.origin.grid = Count::beat(taps.beat);
        clock.lapse_between(sent, self.at).unwrap_or(clock)
    }

    /// A beat of a source, at the time the clock was settled to (M29). The clock drops it
    /// while another source is selected. A beat of Audio follows rule E (AUDIO-LOCK), and
    /// a beat of VirtualDJ the rule of [`Clock::dj`] (VDJ-BEATS). The beat ends the taps and
    /// marks no change, so the next beat applies as this one.
    pub fn beat(self, beat: SourceBeat) -> Self {
        if beat.source != self.chosen() {
            return self;
        }
        let beat_came = match beat.mark {
            Mark::Beat { .. } => Some(self.at),
            Mark::Song => self.beat_came,
        };
        let clock = Self { beat_came, ..self };
        match beat.source {
            TempoSource::Audio => clock.heard(beat),
            TempoSource::Number | TempoSource::VirtualDJ => clock.dj(beat),
        }
    }

    /// How far `beat` is from the nearest beat of the grid, before the clock follows it, in ns:
    /// above 0 when it comes late. `None` for a source that is not selected, for a tempo with no
    /// beat, and for a beat more than 1/4 beat off: the sound can have one between 2 beats, and
    /// the clock does not follow it.
    pub fn off(&self, beat: &SourceBeat) -> Option<i32> {
        if beat.source != self.chosen() || !matches!(beat.mark, Mark::Beat { .. }) {
            return None;
        }
        let Tempo { beats, .. } = self.origin.tempo;
        let (_, before) = self.origin.nearest(self.time_of(beat));
        let near = 4 * before.abs() <= self.origin.tempo.beat();
        near.then(|| i32::try_from(-before / (i128::from(ONE) * i128::from(beats))).ok())?
    }

    /// The time at which `beat` counts for the grid: the grid of Audio is `offset` later than
    /// rule E gives it.
    fn time_of(&self, beat: &SourceBeat) -> i64 {
        match beat.source {
            TempoSource::Audio => beat.time.saturating_add(self.offset.nanos()),
            TempoSource::Number | TempoSource::VirtualDJ => beat.time,
        }
    }

    /// Whether the selected source is not Number and sends no beat (BEAT-MARKS): none since
    /// the operator selected it, or none in the last 2 s.
    fn no_beat(&self) -> bool {
        self.chosen() != TempoSource::Number
            && self
                .beat_came
                .is_none_or(|came| self.at.saturating_sub(came) > LAPSE)
    }

    /// A beat of VirtualDJ (VDJ-BEATS). The beat of the grid nearest to the time of the beat
    /// goes to that time at once, also for a beat with `change`, and the tempo of
    /// [`Dj::beat`] counts from that time on. A `pos` that is a multiple of 4 is the first
    /// beat of a bar. The tempo of the song sets the tempo from its time on until 2 beats
    /// came, and moves no beat of the grid.
    fn dj(self, beat: SourceBeat) -> Self {
        let Mark::Beat { pos, change } = beat.mark else {
            return match beat.tempo {
                Some(tempo) if self.dj.starts() && !self.origin.tempo.same(tempo) => {
                    let (nearest, off) = self.origin.nearest(beat.time);
                    self.through(nearest, off, beat.time, tempo)
                }
                Some(_) | None => self,
            };
        };
        let (dj, tempo) = self.dj.beat(beat.time, beat.tempo, change);
        let (nearest, _) = self.origin.nearest(beat.time);
        let clock =
            Self { dj, ..self }.through(nearest, 0, beat.time, tempo.unwrap_or(self.origin.tempo));
        let bar = pos.map_or(clock.bar, |pos| {
            let (on, _) = clock.origin.nearest(beat.time);
            u64::try_from((i128::from(pos) - on).rem_euclid(i128::from(BEATS_PER_BAR))).unwrap_or(0)
        });
        Self { bar, ..clock }
    }

    /// A beat of Audio by rule E (AUDIO-LOCK). The grid up to the time of the beat keeps
    /// the tempo in use. There it moves by the part of the distance to its nearest beat
    /// that [`Heard::moved`] gives, and from there on it runs at the tempo of
    /// [`Heard::gap`]. The tempo of the beat counts in the BPM range. The beat ends the taps
    /// and marks no change.
    fn heard(self, beat: SourceBeat) -> Self {
        let unit = beat.tempo.map(|tempo| self.bpm_range.of(tempo));
        let (heard, tempo) = self.heard.gap(beat.time, unit);
        let time = self.time_of(&beat);
        let (nearest, off) = self.origin.nearest(time);
        let (heard, moved) = heard.moved(off, self.origin.tempo.beat());
        let tempo = tempo.unwrap_or(self.origin.tempo);
        let clock = Self {
            heard,
            source: Source::Feed,
            ..self
        };
        if moved == 0 && self.origin.tempo.same(tempo) {
            clock
        } else {
            clock.through(nearest, off - moved, time, tempo)
        }
    }

    /// The clock with a grid that is `before` parts of the tempo in use before the beat
    /// `beat` at `time`, and runs at `tempo` from `time` on. The elapsed count keeps its
    /// start and goes on at the old tempo up to now. It ends the taps and marks no change.
    fn through(self, beat: i128, before: i128, time: i64, tempo: Tempo) -> Self {
        let clock = if self.origin.tempo.same(tempo) {
            self
        } else {
            self.retake(tempo)
        };
        let before =
            before * i128::from(clock.origin.tempo.span) / i128::from(self.origin.tempo.span);
        Self {
            origin: Origin {
                grid_from: clock.at,
                grid: grid_through(beat, before, time, clock.at, clock.origin.tempo),
                ..clock.origin
            },
            dating: clock.dating.after(DatingEvent::Rebase),
            source: Source::Feed,
            ..clock
        }
    }

    /// Release the taps and follow the list at the current grid phase.
    fn release(self) -> Self {
        let released = Self {
            source: Source::Feed,
            ..self
        };
        if self.source() == Source::Feed {
            released
        } else {
            released.follow()
        }
    }

    /// The internal tempo follows this setting even while another feed drives. It ends the taps,
    /// also when it is the tempo from before them.
    pub fn set_feed(self, bpm: Bpm) -> Self {
        let clock = Self { feed: bpm, ..self };
        clock.release().at_tempo(bpm.tempo())
    }

    /// Apply a release (4a): the internal tempo drives again.
    fn follow(self) -> Self {
        let clock = Self {
            changed: self.at,
            ..self
        };
        if clock.source() != Source::Feed {
            return clock;
        }
        clock.at_tempo(clock.feed.tempo())
    }

    /// The same clock at `tempo` from now on. The same rate changes nothing: a count
    /// taken again rounds, and would move a crossing.
    fn at_tempo(self, tempo: Tempo) -> Self {
        if self.origin.tempo.same(tempo) {
            return self;
        }
        self.rebase(tempo)
    }

    /// Take both counts at the change instant, carrying their fractional parts, and mark
    /// the change. A beat of a source marks none ([`Clock::beat`]).
    fn rebase(self, tempo: Tempo) -> Self {
        Self {
            changed: self.at,
            ..self.retake(tempo)
        }
    }

    /// Both counts taken again now, at `tempo` from now on.
    fn retake(self, tempo: Tempo) -> Self {
        Self {
            origin: Origin {
                from: self.at,
                elapsed: self
                    .origin
                    .elapsed_after(self.advance(self.at))
                    .count
                    .at_tempo(self.origin.tempo, tempo),
                grid_from: self.at,
                grid: self.position_at(self.at).at_tempo(self.origin.tempo, tempo),
                tempo,
            },
            dating: self.dating.after(DatingEvent::Rebase),
            ..self
        }
    }

    /// The distance travelled by the elapsed count.
    fn advance(&self, t: Duration) -> u128 {
        let since = t.saturating_sub(self.origin.from);
        self.origin.tempo.travel(since)
    }

    /// The clock as a picture shows it.
    pub fn reading(&self) -> Reading {
        Reading {
            bpm: 60e9 * self.origin.tempo.beats as f64 / self.origin.tempo.span.max(1) as f64,
            feed: self.feed,
            source: self.source(),
            selected: self.chosen(),
            beat_offset: self.offset.ms(),
            no_beat: self.no_beat(),
            start_on_audio: self.start_on_audio,
            bpm_range: self.bpm_range,
            beat: beats(self.grid().saturating_add(self.bar.saturating_mul(ONE))),
            elapsed: self.beat_at(self.at).beats(),
        }
    }
}

impl Serialize for Clock {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.reading().serialize(serializer)
    }
}

/// A count in [`ONE`]s as beats.
pub fn beats(count: u64) -> f64 {
    count as f64 / ONE as f64
}
