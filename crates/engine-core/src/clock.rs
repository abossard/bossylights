//! Playing looks follow a continuous count of elapsed beats. Waiting looks start on a
//! grid of beats and bars. A tap or a heard beat can move the grid while elapsed beats
//! keep counting from the same position.
//!
//! Who sets the tempo
//!
//! ```text
//! Feed   --tap: aligns the grid-------------------------------------> OneTap
//! OneTap --a second tap, 200 ms to 2 s on: its interval------------> Tapped
//! OneTap --first nanosecond past 2 s, release, or set the list------> Feed
//! Tapped --tap: a valid interval sets the tempo, every tap aligns---> Tapped
//! Tapped --ReleaseTempo, a new list: the list's driver--------------> Feed
//! ```
//!
//! A tap has an effect only while the selected [`TempoSource`] is Number. With another
//! source the clock drops the tap: it leaves the grid, the tempo and the state above as
//! they are. Selecting a source changes none of them either.
//!
//! The internal tempo drives when no taps hold. When one tap lapses, the clock releases
//! it at that instant and follows the internal tempo. A waiting look keeps the time of a
//! beat crossed before the lapse, even on a later wake (`Dating`: Lapsed until the grid
//! moves again). The feed list of `docs/design/tempo-feeds.md` was removed on
//! 2026-12-09 (#673): no product path used it. It returns with #675.
//!
//! A tap under 200 ms after the last is a bounce: ignored. A tap more than 2 s after the
//! last starts a fresh interval at the current tempo. Intervals and the lapse count from
//! the time each tap was sent, even when it missed a frame. A tap marks a beat: at an
//! exact beat the grid keeps its number, otherwise it moves on to the next one. A heard
//! beat marks the nearest beat. The elapsed count never jumps. Only its rate changes. A
//! tempo is kept exactly (124 BPM is 124 beats a minute), and every decision on the grid
//! is made by [`Clock::crossing`].

use core::time::Duration;
use serde::{Deserialize, Serialize, Serializer};

/// Beats in a bar of the grid.
pub const BEATS_PER_BAR: u64 = 4;

/// One beat, in the fixed point the clock counts in.
const ONE: u64 = 1 << 32;

/// Taps closer than this are one tap bouncing.
const BOUNCE: Duration = Duration::from_millis(200);

/// Taps further apart than this make no interval; one tap lapses after it.
const LAPSE: Duration = Duration::from_secs(2);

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
    /// The internal feed's tempo until a client sets one.
    pub const FEED: Self = Self(124);

    /// `None` outside 30 to 300.
    pub const fn new(bpm: u16) -> Option<Self> {
        if 30 <= bpm && bpm <= 300 {
            Some(Self(bpm))
        } else {
            None
        }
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
    /// One beat in `gap`, a tap's interval: 200 ms to 2 s.
    fn every(gap: Duration) -> Self {
        Self {
            span: u64::try_from(gap.as_nanos()).unwrap_or(u64::MAX),
            beats: 1,
        }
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
}

impl TryFrom<u16> for Bpm {
    type Error = &'static str;

    fn try_from(bpm: u16) -> Result<Self, Self::Error> {
        Self::new(bpm).ok_or("a tempo is 30 to 300 beats a minute")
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

    pub(crate) fn parts(self) -> (u64, u64, u64) {
        (self.count.whole, self.count.part, self.span)
    }
}

/// Both counts at a change of grid or tempo. Their origin preserves fractional crossings.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Origin {
    from: Duration,
    elapsed: Count,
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
        self.from.saturating_add(Duration::from_nanos(
            u64::try_from(nanos).unwrap_or(u64::MAX),
        ))
    }

    /// Distance from the stored grid to a whole beat, in tempo.span parts.
    fn distance_to(&self, beat: u64) -> u128 {
        Count::beat(beat)
            .parts(self.tempo)
            .saturating_sub(self.grid.parts(self.tempo))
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
    /// The last change of the grid, the tempo, the list or the taps: a beat heard
    /// before it moves nothing (spec 5b, step 4). Kept apart from the origin, which a beat on
    /// its own crossing leaves alone so that no crossing moves.
    changed: Duration,
    feed: Bpm,
    /// A one tap that lapsed stays here: [`Clock::source`] tells it as the feed.
    source: Source,
    /// The source of the tempo that the operator selected: only Number takes taps.
    selected: TempoSource,
}

impl Clock {
    /// A new engine's clock: the internal feed at [`Bpm::FEED`], on beat zero.
    pub const START: Self = Self {
        at: Duration::ZERO,
        sent: Duration::ZERO,
        origin: Origin {
            from: Duration::ZERO,
            elapsed: Count::whole(0),
            grid: Count::whole(0),
            tempo: Bpm::FEED.tempo(),
        },
        dating: Dating::Current,
        changed: Duration::ZERO,
        feed: Bpm::FEED,
        source: Source::Feed,
        selected: TempoSource::Number,
    };

    /// Who sets the tempo now: one tap lapses 2 s after it was sent.
    pub fn source(&self) -> Source {
        if self.source.lapse(self.at).is_some() {
            Source::Feed
        } else {
            self.source
        }
    }

    /// The operator selects `selected` as the source of the tempo. The grid, the tempo and
    /// the taps stay as they are.
    pub fn select(self, selected: TempoSource) -> Self {
        Self { selected, ..self }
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
        let grid = self.origin.grid.advance(self.advance(t), self.origin.tempo);
        let below = grid.whole / ONE;
        let beat = Count::beat(below);
        if self.origin.grid <= beat && self.grid_crossing(below) == t {
            beat
        } else {
            grid
        }
    }

    /// The beat a launch waits for: the first matching one on or after the time the
    /// launch was sent (the last settle), `None` for at once.
    pub fn next(&self, when: When) -> Option<u64> {
        let beat = self.first_beat(self.sent);
        match when {
            When::Now => None,
            When::Beat => Some(beat),
            When::Bar => Some(beat.div_ceil(BEATS_PER_BAR).saturating_mul(BEATS_PER_BAR)),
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
        if self.selected != TempoSource::Number {
            return self;
        }
        let sent = self.sent;
        let (source, tempo) = match self.source {
            Source::Feed => (Source::OneTap { at: sent }, self.origin.tempo),
            Source::OneTap { at: last } | Source::Tapped { at: last } => {
                let gap = sent.saturating_sub(last);
                if gap < BOUNCE {
                    return self;
                }
                match self.source {
                    _ if gap <= LAPSE => (Source::Tapped { at: sent }, Tempo::every(gap)),
                    Source::Tapped { .. } => (Source::Tapped { at: sent }, self.origin.tempo),
                    Source::Feed | Source::OneTap { .. } => {
                        (Source::OneTap { at: sent }, self.origin.tempo)
                    }
                }
            }
        };
        let beat = self.first_beat(self.at);
        let mut clock = Self {
            source,
            ..self.rebase(tempo)
        };
        clock.origin.grid = Count::beat(beat);
        clock.lapse_between(sent, self.at).unwrap_or(clock)
    }

    /// Release the taps and follow the list at the current grid phase.
    pub fn release(self) -> Self {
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

    /// The internal tempo follows this setting even while another feed drives.
    pub fn set_feed(self, bpm: Bpm) -> Self {
        let clock = Self { feed: bpm, ..self };
        if !matches!(self.source(), Source::Tapped { .. }) {
            clock.at_tempo(bpm.tempo())
        } else {
            clock
        }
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

    /// Take both counts at the change instant, carrying their fractional parts.
    fn rebase(self, tempo: Tempo) -> Self {
        Self {
            origin: Origin {
                from: self.at,
                elapsed: self
                    .origin
                    .elapsed_after(self.advance(self.at))
                    .count
                    .at_tempo(self.origin.tempo, tempo),
                grid: self.position_at(self.at).at_tempo(self.origin.tempo, tempo),
                tempo,
            },
            dating: self.dating.after(DatingEvent::Rebase),
            changed: self.at,
            ..self
        }
    }

    /// The distance travelled by both counts.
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
            selected: self.selected,
            beat: beats(self.grid()),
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
