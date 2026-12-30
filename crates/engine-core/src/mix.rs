//! Who wins: the one place that decides between two values for one channel
//! (`docs/design/who-wins.md`, `docs/design/channel-model.md`). Nothing else compares or
//! overrides a level. Each channel is won on its own.
//!
//! | Step | Rule |
//! |---|---|
//! | 1 Offers | a live source offers a byte, or a 16-bit pair as one word. A source may offer nothing at a moment (a gap): a lower source shows through. A channel nobody offers keeps its rest. During the Fade in and the Fade out of a play, it offers on each fade channel a word between the value below and its own word. In its Fade out it offers no wheel, shutter or macro channel (M9, M20). In the Fade of a grab, it offers on each fade channel a word between the output at the start of the grab and its own word (M22, A 64). A grab that let go of a field with a Fade offers on each fade channel a word between the output at the release and the value below (M22, A 65). A play offers each intensity channel moved toward `dark` by its level, the fader of its cue stack (A 45). The level of a show is the one of its side of the crossfader (DECK-SHOWS) |
//! | 2 Priority level | the programmer (a direct grab) over High over Normal over Low (M14, M15) over the shows of the songs, and in a show its levels ([`SongLevel`]). What a take plays has a rank in place of a level ([`Offers::rank`]) |
//! | 3 Among equals | the latest start, and in the show of a song the later place ([`SongPart`]). Each side of the crossfader can have a show, and each show mixes as a whole: the show that offers first is below the other one ([`Offers::join_shows`]). A channel with `highest`: the greater brightness (the distance from `dark`, 16 bits on a pair), the latest on a tie |
//! | 4 Raw hold | replaces the byte, also with 0 (`Channels`). In the Fade in which the programmer lets it go, a fade channel gets a word between the held byte and the value below ([`Leaves`], PROGRAMMER-CHANNELS) |
//! | 6 Modifiers | each follower moves toward `dark` by the levels it follows: Blackout (`Channels`) |
//!
//! A light that no dimmer carries has its intensity in a pair after the channels
//! ([`Pair::intensity`]): a play offers it there, at the level of the play times the level
//! of the item. A play offers the colour of the light whole, and the Mixer keeps the levels
//! of the play that holds each colour channel. Steps 2 and 3 mix this intensity as a
//! dimmer (HTP) and the colour as LTP. After the offers of the plays, the intensity scales
//! each colour channel of the light through the dimmer curve and the maximum intensity of
//! its fixture. A light with no intensity takes the levels of the play that holds the
//! colour (A 19, A 45) ([`Offers::dim`]). The programmer offers the intensity of such a
//! light before that step, so it dims the colour of a play as a dimmer does, and its other
//! values after it. When it lets go of that intensity with a Fade, the colour channels that
//! it dimmed fade from the output to the value below ([`Leaves`]).
//!
//! A channel value of a cue is a value at the output: the intensity of a cue does not scale it
//! (PROGRAMMER-CHANNELS). So a fade of a colour of such a light from or to a channel value goes
//! in a straight line at the output ([`Offers::line`]). It reads the intensity of the light, so
//! all sources offer the intensities first in a frame with channel values.
//!
//! [`Offers`] is steps 1 to 3. The source table has the plays by slot, then the grabs by
//! [`GrabEntry`], [`SOURCES`] in all, then the parts of the shows of the songs by
//! [`SongPart`]. A channel's source tag names its entry. The value below a play is what the
//! sources below it offered: so the parts of the shows offer first, then the plays from the
//! lowest ([`Plays::sounding`]), then the grabs.
//!
//! | A source ends | [`MixRules`] | What is left |
//! |---|---|---|
//! | a play, `StopPlay` or a once cue stack reaches its end | [`OtherEnd::Reveal`] | nothing: what is underneath shows. After `StopPlay`, a play with a Fade out fades to it first (M20) |
//! | a play, `StopPlay` or a once cue stack reaches its end | [`OtherEnd::Stay`] | kept; a channel in a gap keeps none |
//! | a play, `ReleaseHold` | any | nothing |
//! | a grab, `ReleaseProperty`, `ReleaseAll` | any | nothing; `ReleaseProperty` leaves the plays. With a Fade, `ReleaseProperty` leaves each fade channel on its way to what is underneath (A 65) |
//! | a kept play, rules change to `Reveal` | | nothing. A grab stays |

use crate::channel::{
    ADDRESSES, Aside, CHANNELS, Channels, Dimmed, Field, Flags, Levels, Pair, SPACE, Scale,
    SourceTag, intensity_scale, level_scale, put_word, scale, scale_step,
};
use crate::playback::{PLAYS, Play, PlayState, Plays, PriorityLevel};
use crate::{MixRules, OtherEnd};
use core::time::Duration;

/// What a stop leaves of a play.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum End {
    /// The play is kept: its values stay.
    Keep,
    /// The play ends: what is underneath shows.
    Remove,
}

/// What `StopPlay` leaves of a play under `rules`.
pub const fn stops(rules: MixRules) -> End {
    match rules.other_end {
        OtherEnd::Stay => End::Keep,
        OtherEnd::Reveal => End::Remove,
    }
}

/// Whether a play in `state` is kept and `rules` no longer keep it: switching to `Reveal`
/// clears the stopped holds.
pub const fn unkept<W: Copy, F: Copy>(state: PlayState<W, F>, rules: MixRules) -> bool {
    state.holds_sample() && matches!(stops(rules), End::Remove)
}

/// Whether a source started at `order` wins over one started at `over`: the latest start.
pub const fn wins(order: u64, over: u64) -> bool {
    order > over
}

/// Entries of the source table for plays and grabs (later Identify). Entry `i` sets the
/// source tag `2 + i` of each channel it wins. The plays come first, by slot. The parts of the
/// shows of the songs come after these entries ([`SongPart::entry`]).
pub const SOURCES: usize = 1024;

/// Entries of the source table for each level of the show of a song.
const PLACES: usize = 3500;

/// Entries of the source table for the show of each side.
const OF_SIDE: usize = SongLevel::ALL.len() * PLACES;

/// All entries of the source table.
pub(crate) const ENTRIES: usize = SOURCES + Side::ALL.len() * OF_SIDE;
const _: () = assert!(
    ENTRIES + 2 <= u16::MAX as usize,
    "a source tag names each entry"
);

/// Direct grabs at once: the entries of the source table after the plays.
pub const GRABS: usize = SOURCES - PLAYS;

/// The levels of the show of a song, from the lowest (SONG-SHOW): the show
/// file, then This song for the full song, for each phase with a label and for one phase, then the
/// hit of a phase, then the cues of the song, then those of them that hold their own values, then
/// the take that the song plays, and then what this take holds in the programmer (RECORD-LIVE).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, serde::Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum SongLevel {
    ShowFile,
    WholeSong,
    EachPhase,
    OnePhase,
    Hit,
    Cues,
    Values,
    Take,
    TakeValues,
}

impl SongLevel {
    /// Each level, from the lowest.
    pub const ALL: [Self; 9] = [
        Self::ShowFile,
        Self::WholeSong,
        Self::EachPhase,
        Self::OnePhase,
        Self::Hit,
        Self::Cues,
        Self::Values,
        Self::Take,
        Self::TakeValues,
    ];
}

/// A side of the crossfader (DECK-SHOWS). Each side has the show of 1 song at most.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Side {
    Left,
    Right,
}

impl Side {
    /// Each side, in the order of [`Side::of`].
    pub const ALL: [Self; 2] = [Self::Left, Self::Right];

    /// What this side has of `both`.
    pub fn of<T>(self, both: &[T; 2]) -> &T {
        let [left, right] = both;
        match self {
            Self::Left => left,
            Self::Right => right,
        }
    }
}

/// A place in the show of a song: a level, and the place in this level, where a later place wins as a
/// later start does.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct SongPlace {
    pub level: SongLevel,
    pub place: u16,
}

impl SongPlace {
    /// The part at this place of the show on `side`.
    pub const fn on(self, side: Side) -> SongPart {
        let Self { level, place } = self;
        SongPart { side, level, place }
    }

    /// The entry of the FX at this place of the show that the play in the slot `slot` plays, for
    /// [`crate::FxPlaces`]. It keeps it when the show changes its side. It is past the plays and the
    /// grabs, and no entry of the source table.
    pub fn fx_entry(self, slot: usize) -> usize {
        self.entry_in(slot)
    }

    /// The slot of the play that has `entry` for its FX: the entry of a play is its slot.
    pub fn slot_of_fx(entry: usize) -> usize {
        entry
            .checked_sub(SOURCES)
            .map_or(entry, |place| place / OF_SIDE)
    }

    /// The entry at this place of the show `show`, counted from 0. The places past the last one of a
    /// level have the entry of this one.
    fn entry_in(self, show: usize) -> usize {
        let place = usize::from(self.place).min(PLACES - 1);
        SOURCES + show * OF_SIDE + self.level as usize * PLACES + place
    }
}

/// One part of the show of a song as a source of the Mixer: the side of the show and its
/// [`SongPlace`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct SongPart {
    pub side: Side,
    pub level: SongLevel,
    pub place: u16,
}

impl SongPart {
    /// Its entry of the source table. The parts past the last place of a level have the entry of
    /// this place.
    pub fn entry(self) -> usize {
        let Self { side, level, place } = self;
        SongPlace { level, place }.entry_in(side as usize)
    }

    /// The number of its level in the 2 levels of a take, else `None`.
    const fn of_take(self) -> Option<usize> {
        match self.level {
            SongLevel::Take => Some(0),
            SongLevel::TakeValues => Some(1),
            SongLevel::ShowFile
            | SongLevel::WholeSong
            | SongLevel::EachPhase
            | SongLevel::OnePhase
            | SongLevel::Hit
            | SongLevel::Cues
            | SongLevel::Values => None,
        }
    }

    /// The part with the entry `entry`: `None` for a play and for a grab.
    pub fn at(entry: usize) -> Option<Self> {
        let entry = entry.checked_sub(SOURCES)?;
        Some(Self {
            side: *Side::ALL.get(entry / OF_SIDE)?,
            level: *SongLevel::ALL.get(entry % OF_SIDE / PLACES)?,
            place: u16::try_from(entry % PLACES).ok()?,
        })
    }
}

/// Who offers a value: the show of a song at one of its levels, a cue stack at its
/// priority level, or the programmer above High (M14). A field that the programmer let go of is above
/// a grab in its Fade: that grab only gives the value to which it goes. A raw hold that goes in its
/// Fade is above each other value, as the raw hold was.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum OfferLevel {
    Song(SongLevel),
    CueStack(PriorityLevel),
    Programmer,
    Leaving,
    Raw,
}

/// The rank of each part of a take that offers in a frame, for each side ([`Offers::rank`]).
pub(crate) struct Ranks([[[u16; PLACES]; 2]; 2]);

impl Ranks {
    pub(crate) const NONE: Self = Self([[[0; PLACES]; 2]; 2]);

    /// The place of the rank of `part`: `None` for a part that no take gives.
    fn of(&mut self, part: SongPart) -> Option<&mut u16> {
        let level = part.of_take()?;
        let [left, right] = &mut self.0;
        let side = match part.side {
            Side::Left => left,
            Side::Right => right,
        };
        side.get_mut(level)?.get_mut(usize::from(part.place))
    }

    fn get(&self, part: SongPart) -> u16 {
        let levels = part.side.of(&self.0);
        let ranks = part.of_take().and_then(|level| levels.get(level));
        let rank = ranks.and_then(|ranks| ranks.get(usize::from(part.place)));
        rank.map_or(0, |rank| *rank)
    }

    /// Whether the intensity of a light from the source `intensity` scales a value at the output from the
    /// source `by`, as an intensity of the programmer does: a take holds it in the programmer, and
    /// `by` is a part of the same show that is not above it.
    fn dims(&self, intensity: SourceTag, by: usize) -> bool {
        let held = (intensity.entry().and_then(SongPart::at))
            .filter(|held| held.level == SongLevel::TakeValues);
        held.zip(SongPart::at(by)).is_some_and(|(held, by)| {
            held.side == by.side && (by.of_take().is_none() || self.get(by) <= self.get(held))
        })
    }
}

/// What the Mixer compares between two offers for one channel: level, then rank, then start, or the
/// place of a part of the show of a song.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MixSource {
    level: OfferLevel,
    /// The rank of a part of a take, else 0.
    rank: u16,
    order: u64,
    /// The side of the show of a part.
    side: Option<Side>,
    /// Whether this show is the upper one of 2.
    upper: bool,
}

/// What decides which of 2 sources has a channel.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DecidedBy {
    /// The level of the offers: the programmer, a priority level, or a level of the show of a song.
    Level,
    /// The rank in a take.
    Rank,
    /// The higher value, and at equal values what comes next.
    Highest,
    /// The upper one of 2 shows.
    Show,
    /// The later start.
    Latest,
}

impl MixSource {
    /// The source of `play`, a play of a cue stack, while it sounds.
    pub fn of_play(play: &Play) -> Option<Self> {
        play.state.sounds().then_some(Self {
            level: OfferLevel::CueStack(play.priority),
            rank: 0,
            order: play.order,
            side: None,
            upper: false,
        })
    }

    /// The source of `part` of the show of a song, with its rank in a take, and whether its show is
    /// the upper one of 2.
    pub fn of_part(part: SongPart, rank: u16, upper: bool) -> Self {
        Self {
            // the rank decides between the 2 levels of a take
            level: OfferLevel::Song(match part.of_take() {
                Some(_) => SongLevel::Take,
                None => part.level,
            }),
            rank,
            order: u64::from(part.place),
            side: Some(part.side),
            upper,
        }
    }

    /// Whether it is a part of the show of a song.
    pub fn of_song(self) -> bool {
        self.side.is_some()
    }

    /// Whether it is a part of a take.
    pub fn of_take(self) -> bool {
        self.level == OfferLevel::Song(SongLevel::Take)
    }

    /// The place of the source in a list, the highest last: a cue stack is above each show. The
    /// brightness, which only the Mixer knows, is not in it.
    pub fn place(self) -> impl Ord {
        (
            !self.of_song(),
            self.upper,
            self.level,
            self.rank,
            self.order,
        )
    }

    /// What decides between this source and `other` on a channel, where the `highest` value wins or
    /// not.
    pub fn decided_by(self, other: Self, highest: bool) -> DecidedBy {
        let other_show = self.of_other_show(other);
        if !other_show && self.level != other.level {
            DecidedBy::Level
        } else if !other_show && self.rank != other.rank {
            DecidedBy::Rank
        } else if highest {
            DecidedBy::Highest
        } else if other_show {
            DecidedBy::Show
        } else {
            DecidedBy::Latest
        }
    }

    /// What decides before the start of the source and before its brightness.
    const fn above(self) -> (OfferLevel, u16) {
        (self.level, self.rank)
    }

    /// Whether the value of this source stays as it is while a movement of `new` is on its channel,
    /// where the `highest` value wins or not: a movement moves what is not above it, and on the light of
    /// the other show no movement goes on.
    pub fn stays_under(self, new: Self, highest: bool) -> bool {
        if self.of_other_show(new) {
            self.upper || highest
        } else {
            self.above() > new.above()
        }
    }

    /// Whether the 2 sources are parts of 2 shows.
    fn of_other_show(self, other: Self) -> bool {
        (self.side.zip(other.side)).is_some_and(|(one, other)| one != other)
    }
}

/// A grab's place in the source table, below [`GRABS`]. The front picks it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct GrabEntry(u16);

impl GrabEntry {
    /// `None` at or past [`GRABS`].
    pub const fn new(index: usize) -> Option<Self> {
        if index < GRABS {
            Some(Self(index as u16))
        } else {
            None
        }
    }

    pub const fn index(self) -> usize {
        self.0 as usize
    }
}

/// A direct grab as the tick keeps it: the programmer and its start. Its offers are
/// the tick's, by the grab's entry.
///
/// ```text
/// (free) --Start--> held --Offers--> held, same start
/// held --Free, ReleaseAll--> (free)
/// ```
/// From the frame `begun` of its start, each fade channel
/// goes in a straight line from its value at the output to the offer in `fade`, the Fade of
/// the programmer (M22, A 64). Wheels, shutter and macro channels jump (M20).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Grab {
    pub order: u64,
    pub begun: Duration,
    pub fade: Duration,
}

impl Grab {
    /// How far it is into its Fade `since` its start, while the Fade goes on.
    pub fn fading(self, since: Duration) -> Option<Progress> {
        (since < self.fade).then_some(Progress {
            elapsed: since,
            time: self.fade,
        })
    }
}

/// What a command does to one grab entry.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GrabChange {
    /// A new grab takes the entry, as the latest start, with the Fade `fade`. Its
    /// offers come with it.
    Start { fade: Duration },
    /// Its offers are replaced (a new option of a fixture, an intensity that scales them, or lights
    /// a newer grab took); its start stays, and so does each fade of a release. Nothing on a free
    /// entry.
    Offers,
    /// The lights of its words let go with a Fade: each fade channel that the grab had at the
    /// output goes in a straight line to the value below in `time`, and the other channels jump
    /// (M22, A 65). The entry stays as it is: a change after this one frees it, or gives it
    /// the words of the lights that stay.
    Leave { time: Duration },
    /// A release with no Fade: the fade of each field of its words ends, also of a field that
    /// no grab holds. The entry stays as it is, and it can be any.
    Cut,
    /// The entry is free: its offers go.
    Free,
}

/// The direct grabs, by entry. A buffer the caller owns beside the state: a command
/// changes it in place.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Grabs([Option<Grab>; GRABS]);

impl Grabs {
    pub const NONE: Self = Self([None; GRABS]);

    /// The grab at `entry`, if any.
    pub fn get(&self, entry: GrabEntry) -> Option<Grab> {
        self.0.get(entry.index()).copied().flatten()
    }

    /// Whether `change` takes the start order `order`: it does exactly when it starts a grab,
    /// at the frame `now`.
    pub(crate) fn change(
        &mut self,
        entry: GrabEntry,
        change: GrabChange,
        (order, now): (u64, Duration),
    ) -> bool {
        let Some(slot) = self.0.get_mut(entry.index()) else {
            return false;
        };
        match change {
            GrabChange::Start { fade } => {
                *slot = Some(Grab {
                    order,
                    begun: now,
                    fade,
                });
                return true;
            }
            GrabChange::Free => *slot = None,
            GrabChange::Offers | GrabChange::Leave { .. } | GrabChange::Cut => {}
        }
        false
    }

    /// Every grab let go.
    pub(crate) fn release_all(&mut self) {
        self.0.fill(None);
    }
}

/// No release: a channel that no release has a field on.
const NO_RELEASE: u16 = u16::MAX;

/// Releases with a Fade that go on at once. A release that finds no room jumps.
pub const RELEASES: usize = 1024;

/// What a channel is in a field that lets go: a byte, or the coarse or the fine channel of a
/// pair.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Part {
    Byte,
    Coarse,
    Fine,
}

/// A channel of a field that lets go: the release it belongs to, its value at the output when
/// the field let go, the other channel of its pair, and whether an intensity dimmed the field.
/// One intensity can hold the dimmer of a light and dim the colour of another one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Cell {
    release: u16,
    partner: u16,
    start: u8,
    part: Part,
    dimmed: bool,
}

impl Cell {
    const NONE: Self = Self {
        release: NO_RELEASE,
        partner: 0,
        start: 0,
        part: Part::Byte,
        dimmed: false,
    };
}

/// A grab or raw holds that let go of fields with a Fade: the tag of the grab or of the raw
/// holds, the frame of the release and the Fade, which its fields share, and how many of them still
/// fade.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Release {
    by: SourceTag,
    begun: Duration,
    time: Duration,
    fields: u32,
}

/// The fields that the programmer lets go of with a Fade (M22, A 65). The channel number
/// indexes each channel, as in [`crate::GrabStarts`], so a release and a stop of a fade take
/// the same short time for each field. Each fade channel goes in a straight line from its value at the
/// output to the value below, in the Fade of the release. Wheels, shutter and macro channels
/// jump at the frame of the release (M20). A new grab of a field, and `ReleaseAll`, stop its
/// fade at once.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Leaves {
    cells: [Cell; CHANNELS],
    releases: [Option<Release>; RELEASES],
    /// Where the search for a free place in `releases` starts.
    next: usize,
    /// The fields that fade now.
    fields: usize,
}

impl Leaves {
    pub const NONE: Self = Self {
        cells: [Cell::NONE; CHANNELS],
        releases: [None; RELEASES],
        next: 0,
        fields: 0,
    };

    /// The source `by`, a grab or the raw holds, lets go of the fields that `each` gives, at the
    /// frame `begun`, with the Fade `time`. `each` gives a field and the field that the source
    /// held for it: the same field, or for a colour that the intensity of its light dimmed, that
    /// intensity ([`Pair::intensity`]). A field starts at the value of its channel in `held`,
    /// when that source had the channel of the field that it held in the last frame of
    /// `channels`: the last frame after the offers for a grab, the levels for the raw holds.
    pub fn release(
        &mut self,
        by: SourceTag,
        (begun, time): (Duration, Duration),
        last: (&Channels, &[Levels]),
        each: impl FnOnce(&mut dyn FnMut(Field, Field)),
    ) {
        let Some(place) = (0..RELEASES)
            .map(|step| (self.next + step) % RELEASES)
            .find(|place| self.releases.get(*place).is_some_and(Option::is_none))
        else {
            return;
        };
        if let Some(slot) = self.releases.get_mut(place) {
            *slot = Some(Release {
                by,
                begun,
                time,
                fields: 0,
            });
        }
        self.next = place + 1;
        each(&mut |field, held| self.take(place, (field, held), last));
        if let Some(slot) = self.releases.get_mut(place)
            && slot.is_some_and(|release| release.fields == 0)
        {
            *slot = None;
        }
    }

    /// The release at `place` takes `field`, when its source had the channel of `held` in the
    /// last frame.
    fn take(
        &mut self,
        place: usize,
        (field, held): (Field, Field),
        (channels, mixed): (&Channels, &[Levels]),
    ) {
        let (Some(coarse), fine) = field.channels() else {
            return;
        };
        let (Some(by), Ok(release)) = (
            self.release_at(place).map(|release| release.by),
            u16::try_from(place),
        ) else {
            return;
        };
        let had = held.channels().0.and_then(|at| channels.source_of(at));
        if had != Some(by) {
            return;
        }
        let cell = |start, part, partner| Cell {
            release,
            partner,
            start,
            part,
            dimmed: field != held,
        };
        let cells = match (field, fine) {
            (Field::Byte(_), _) => [
                byte(mixed, coarse).map(|start| (coarse, cell(start, Part::Byte, NO_RELEASE))),
                None,
            ],
            (Field::Word(_), Some(fine)) => match (
                byte(mixed, coarse).zip(byte(mixed, fine)),
                u16::try_from(coarse).ok().zip(u16::try_from(fine).ok()),
            ) {
                (Some((high, low)), Some((coarse_at, fine_at))) => [
                    Some((coarse, cell(high, Part::Coarse, fine_at))),
                    Some((fine, cell(low, Part::Fine, coarse_at))),
                ],
                _ => [None, None],
            },
            (Field::Word(_), None) => [None, None],
        };
        if cells.iter().all(Option::is_none) {
            return;
        }
        self.cancel(field, field);
        // the cancel stopped the last field of this release: it is free
        if self.release_at(place).is_none() {
            return;
        }
        for (at, new) in cells.into_iter().flatten() {
            if let Some(cell) = self.cells.get_mut(at) {
                *cell = new;
            }
        }
        self.fields += 1;
        if let Some(Some(release)) = self.releases.get_mut(place) {
            release.fields += 1;
        }
    }

    /// Whether no field fades.
    pub const fn is_idle(&self) -> bool {
        self.fields == 0
    }

    fn release_at(&self, place: usize) -> Option<Release> {
        self.releases.get(place).copied().flatten()
    }

    /// A new value on `held`: the fade of `field` stops, and the new value or the value below shows.
    /// The 2 are as in [`Self::release`]: a new intensity stops only a fade that an intensity began.
    pub fn cancel(&mut self, field: Field, held: Field) {
        if self.fields == 0 {
            return;
        }
        let (coarse, fine) = field.channels();
        for at in [coarse, fine].into_iter().flatten() {
            let Some(cell) = self.cells.get(at).copied() else {
                continue;
            };
            if cell.release == NO_RELEASE || field != held && !cell.dimmed {
                continue;
            }
            // the coarse channel of a pair names the field
            self.stop(match cell.part {
                Part::Fine => usize::from(cell.partner),
                Part::Byte | Part::Coarse => at,
            });
        }
    }

    /// The field with the channel `coarse` fades no more: its cells are free, and so is its
    /// release when it has no other field.
    fn stop(&mut self, coarse: usize) {
        let Some(cell) = self.cells.get(coarse).copied() else {
            return;
        };
        let both = [
            Some(coarse),
            (cell.part == Part::Coarse).then_some(usize::from(cell.partner)),
        ];
        for at in both.into_iter().flatten() {
            if let Some(slot) = self.cells.get_mut(at) {
                *slot = Cell::NONE;
            }
        }
        self.fields = self.fields.saturating_sub(1);
        if let Some(slot) = self.releases.get_mut(usize::from(cell.release))
            && let Some(release) = slot
        {
            release.fields = release.fields.saturating_sub(1);
            if release.fields == 0 {
                *slot = None;
            }
        }
    }

    /// Every fade stops (`ReleaseAll`).
    pub fn clear(&mut self) {
        if self.fields == 0 {
            return;
        }
        self.cells.fill(Cell::NONE);
        self.releases.fill(None);
        self.fields = 0;
    }

    /// The frame `now` over the first `rows` universes: each field in its Fade offers its word
    /// on the way to the value below, from the source that let go of it. A Fade that is over
    /// goes.
    pub fn offer(&mut self, offers: &mut Offers<'_>, now: Duration, rows: usize) {
        if self.fields == 0 {
            return;
        }
        for at in 0..rows.saturating_mul(ADDRESSES).min(CHANNELS) {
            let Some(cell) = self.cells.get(at).copied() else {
                break;
            };
            if cell.release == NO_RELEASE || cell.part == Part::Fine {
                continue;
            }
            let Some(release) = self.release_at(usize::from(cell.release)) else {
                self.stop(at);
                continue;
            };
            let since = now.saturating_sub(release.begun);
            if since >= release.time {
                self.stop(at);
                continue;
            }
            let Ok(coarse) = u32::try_from(at) else {
                break;
            };
            let (field, word) = match cell.part {
                Part::Coarse => {
                    let low = self
                        .cells
                        .get(usize::from(cell.partner))
                        .map_or(0, |fine| fine.start);
                    (
                        Field::Word(Pair {
                            coarse,
                            fine: u32::from(cell.partner),
                        }),
                        u16::from_be_bytes([cell.start, low]),
                    )
                }
                // a byte offers its high byte
                Part::Byte | Part::Fine => (Field::Byte(coarse), u16::from(cell.start) << 8),
            };
            let fade = Fade {
                from: FadeStart::Below,
                to_below: false,
                fade_in: Progress {
                    elapsed: release.time,
                    time: release.time,
                },
                fade_out: Some(Progress {
                    elapsed: since,
                    time: release.time,
                }),
            };
            offers.leave(release.by, field, word, fade);
        }
    }
}

/// `elapsed` of a fade that takes `time`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Progress {
    pub elapsed: Duration,
    pub time: Duration,
}

impl Progress {
    /// The part done, as a numerator and a denominator: all of it at the end of `time`, and
    /// after it.
    fn done(self) -> (u128, u128) {
        let time = self.time.as_nanos();
        if time == 0 {
            return (1, 1);
        }
        (self.elapsed.as_nanos().min(time), time)
    }

    /// The part done, from 0 to 1.
    pub fn part(self) -> f64 {
        let (done, of) = self.done();
        done as f64 / of as f64
    }
}

/// What a cue gives a channel: a word, of which a byte takes the high byte.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CueWord {
    /// The word of an attribute. `intensity` is what the same cue gives the intensity of the
    /// light of the channel, when no dimmer carries this light.
    Attribute { word: u16, intensity: Option<u16> },
    /// A channel value: a value at the output (PROGRAMMER-CHANNELS).
    Channel { word: u16 },
}

impl CueWord {
    pub fn word(self) -> u16 {
        match self {
            Self::Attribute { word, .. } | Self::Channel { word } => word,
        }
    }

    /// The same value with the word `word`.
    #[must_use]
    pub fn with_word(self, word: u16) -> Self {
        match self {
            Self::Attribute { intensity, .. } => Self::Attribute { word, intensity },
            Self::Channel { .. } => Self::Channel { word },
        }
    }

    /// The same word as a value at the output.
    fn at_output(self) -> Self {
        Self::Channel { word: self.word() }
    }

    fn is_channel(self) -> bool {
        matches!(self, Self::Channel { .. })
    }
}

/// Where a fade channel starts its Fade in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FadeStart {
    /// The value below.
    Below,
    /// The value of the cue before in a cue stack with chase timing (A 50): the channel
    /// takes it as it takes the value of the cue.
    Cue(CueWord),
    /// The light of the cues before a press of a take (RECORD-LIVE).
    Mix(CueMix),
    /// The value of the channel at the output at a press on Go or Back, as the channel has
    /// it: a byte, or the word of a pair (A 55).
    Output(u16),
    /// The same, of a channel that had its value at the output ([`Channels::direct`]).
    OutputDirect(u16),
}

impl FadeStart {
    /// The word of it, `None` for the value below.
    pub fn word(self) -> Option<u16> {
        match self {
            Self::Below => None,
            Self::Cue(value) => Some(value.word()),
            Self::Mix(mix) => Some(mix.value.word()),
            Self::Output(word) | Self::OutputDirect(word) => Some(word),
        }
    }
}

/// What a cue stack of a take showed at a press on Go or Back: the mean of the values of its cues,
/// each with its share (RECORD-LIVE). A press can come in a Fade in, so it is a part of the way from
/// the value below. In each number `u16::MAX` is all of it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CueMix {
    /// The mean on a channel that does not follow the fader.
    value: CueWord,
    /// The mean of each value times the level that the fader had, and the mean of these levels.
    lit: u16,
    level: u16,
    part: u16,
}

impl CueMix {
    /// All of `value`, with the fader at `level`.
    pub fn new(value: CueWord, level: u8) -> Self {
        let level = u16::from_be_bytes([level; 2]);
        Self {
            value,
            lit: part_way(0, value.word(), level),
            level,
            part: u16::MAX,
        }
    }

    /// The part `part` of the way from `from` to `to`, from 0 to 1. `None` is the value below.
    #[must_use]
    pub fn between(from: Option<Self>, to: Option<Self>, part: f64) -> Option<Self> {
        let whole = f64::from(u16::MAX);
        let share = |end: Option<Self>, of: f64| end.map_or(0.0, |end| f64::from(end.part) * of);
        let (stays, comes) = (share(from, 1.0 - part), share(to, part));
        let over = stays + comes;
        // a cast cuts the decimals
        let rounded = |number: f64| (number.clamp(0.0, whole) + 0.5) as u16;
        let all = rounded(over);
        if all == 0 {
            return None;
        }
        let (Some(from), Some(to)) = (from, to) else {
            let one = to.or(from)?;
            return Some(Self { part: all, ..one });
        };
        let mean = |of: fn(&Self) -> u16| {
            rounded((f64::from(of(&from)) * stays + f64::from(of(&to)) * comes) / over)
        };
        Some(Self {
            value: to.value.with_word(mean(|end| end.value.word())),
            lit: mean(|end| end.lit),
            level: mean(|end| end.level),
            part: all,
        })
    }

    /// Its value on a channel, or on a pair with the fine channel `fine`. One that follows the fader
    /// goes to its `dark` with the level.
    fn word(self, fine: Option<usize>, dark: Option<u16>) -> u16 {
        let word = dark.map_or(self.value.word(), |dark| {
            let dark = if fine.is_some() { dark } else { dark * 0x101 };
            self.lit.saturating_add(part_way(dark, 0, self.level))
        });
        taken(word, fine)
    }

    /// The same mix in a show at `level`: the fader had this part of its level.
    fn at_show(self, level: u8) -> Self {
        let part = |of| part_way(0, of, u16::from_be_bytes([level; 2]));
        Self {
            lit: part(self.lit),
            level: part(self.level),
            ..self
        }
    }

    /// Whether a part of the value below shows.
    fn shows_below(self) -> bool {
        self.part < u16::MAX
    }
}

/// The word that is `part` in 65535 of the way from `below` to `word`, rounded to the nearest.
fn part_way(below: u16, word: u16, part: u16) -> u16 {
    let [below, word, part, whole] = [below, word, part, u16::MAX].map(u64::from);
    let mixed = below * (whole - part) + word * part;
    u16::try_from((mixed + whole / 2) / whole).unwrap_or(u16::MAX)
}

/// The value below, the start and the end of a [`Fade`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Ends<T> {
    pub below: T,
    pub from: T,
    pub to: T,
}

/// How far a play is into the Fade in of its cue, and after its stop into its Fade out (M9,
/// M20). A fade channel goes in a straight line from `from` to the value of the cue in the
/// Fade in, then stays there. With `to_below` it goes from `from` to the value below in the
/// Fade in, and a wheel, shutter or macro channel offers nothing: a channel that a cue
/// stack with cue timing had control of at a press, and that its new cue does not hold
/// (A 55). In the Fade out it goes in a straight line back to the value below, from where
/// its Fade in was at the stop. Wheels, shutter and macro channels jump (M20).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Fade {
    pub from: FadeStart,
    pub to_below: bool,
    pub fade_in: Progress,
    pub fade_out: Option<Progress>,
}

/// A value of a picture in this frame, and at the end of the Fade in of its play.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct InFade<T> {
    pub now: T,
    pub to: T,
}

impl<T: Copy> From<T> for InFade<T> {
    /// A value that does not fade.
    fn from(value: T) -> Self {
        Self {
            now: value,
            to: value,
        }
    }
}

impl Fade {
    /// What the pictures of a play, which add `by`, add at the start and at the end of this fade: the
    /// part of each one goes in a straight line, and the Fade out takes the same part of all.
    fn picture_ends(self, by: InFade<i32>) -> (i32, i32) {
        let done = self.fade_in.part();
        let stays = 1.0 - self.fade_out.map_or(0.0, Progress::part);
        if done >= 1.0 || stays <= 0.0 {
            return (0, by.to);
        }
        let from = (f64::from(by.now) / stays - done * f64::from(by.to)) / (1.0 - done);
        // a cast cuts the decimals
        ((from + 0.5_f64.copysign(from)) as i32, by.to)
    }

    /// The same fade from a value at the output.
    fn at_output(self) -> Self {
        let from = match self.from {
            FadeStart::Cue(value) => FadeStart::Cue(value.at_output()),
            FadeStart::Mix(mix) => FadeStart::Mix(CueMix {
                value: mix.value.at_output(),
                ..mix
            }),
            from @ (FadeStart::Below | FadeStart::Output(_) | FadeStart::OutputDirect(_)) => from,
        };
        Self { from, ..self }
    }

    /// The same fade in a play at `level`, which scales what its cues showed at the press.
    fn at_show(self, level: u8) -> Self {
        let FadeStart::Mix(mix) = self.from else {
            return self;
        };
        Self {
            from: FadeStart::Mix(mix.at_show(level)),
            ..self
        }
    }

    /// The word on the way from `from` to `to` that the Fade in reached, then on the way
    /// back to `below` the part of the Fade out, rounded to the nearest.
    fn word(self, Ends { below, from, to }: Ends<u16>) -> u16 {
        let (done, of) = self.fade_in.done();
        let (out, out_of) = self.fade_out.map_or((0, 1), Progress::done);
        let signed = |part: u128| i128::try_from(part).unwrap_or(i128::MAX);
        let (below_at, from_at, to_at) = (i128::from(below), i128::from(from), i128::from(to));
        let reached = (from_at - below_at) * signed(of) + (to_at - from_at) * signed(done);
        let away = reached * signed(out_of - out);
        let whole = of * out_of;
        let step = (away.unsigned_abs() + whole / 2) / whole;
        let step = u16::try_from(step).unwrap_or(u16::MAX);
        if away > 0 {
            below.saturating_add(step)
        } else {
            below.saturating_sub(step)
        }
    }
}

/// One frame's steps 1 to 3: each source offers its words, and each offer takes its
/// channel, or its pair, from what holds it when it wins. The order of the offers matters
/// only for a play in its Fade in or Fade out: it blends with the value that the channel
/// has when it offers. An offer past the space, or of a source that is not sounding, does
/// nothing. A `slot` is the slot of a play, or the entry of a part of the show of a song
/// ([`SongPart::entry`]).
pub struct Offers<'a> {
    pub(crate) channels: &'a mut Channels,
    pub(crate) plays: &'a Plays,
    pub(crate) grabs: &'a Grabs,
    /// The level of the show of each side.
    pub(crate) levels: [u8; 2],
    /// The show that offered first in this frame: it is below the other one.
    pub(crate) lower: Option<Side>,
    /// The show whose parts offer now.
    pub(crate) turn: Option<Side>,
    /// The lower show where the upper one mixes now, in a frame with 2 shows.
    pub(crate) aside: Option<&'a mut Aside>,
    pub(crate) ranks: Ranks,
}

impl Offers<'_> {
    /// The part of a take with the entry `entry` has the rank `rank` in this frame. It comes before the
    /// offers of the part. In a take the higher rank wins, as a higher priority level does, and in one
    /// rank the parts compare as cue stacks of one priority level. An entry of another source has none.
    pub fn rank(&mut self, entry: usize, rank: u16) {
        if let Some(of) = SongPart::at(entry).and_then(|part| self.ranks.of(part)) {
            *of = rank;
        }
    }

    /// `word` on `at` from the play in `slot`, as far as `fade` is and at its level: an
    /// item at full level ([`Self::item`]).
    pub fn play(&mut self, slot: usize, at: Field, word: u16, fade: Fade) {
        self.item(slot, at, word, fade, u8::MAX);
    }

    /// `word` on `at` from an item of the play in `slot`, as far as `fade` is: a byte takes
    /// its high byte. An intensity follows the level of the play times `level`, the level
    /// of the item (A 45), before HTP compares it. The colour of a light that no dimmer
    /// carries stays whole, also on its way to the value below: when the play holds the
    /// channel, the channel keeps the two levels for [`Self::dim`].
    pub fn item(&mut self, slot: usize, at: Field, word: u16, fade: Fade, level: u8) {
        let word = CueWord::Attribute {
            word,
            intensity: None,
        };
        self.cue(slot, at, word, fade, level);
    }

    /// `value` on the channel `at` from a channel value of the cue of the play in `slot`, as far
    /// as `fade` is (PROGRAMMER-CHANNELS). It follows the level of the play times `level` on an
    /// intensity and on a colour of a light that no dimmer carries.
    pub fn channel(&mut self, slot: usize, at: u32, value: u8, fade: Fade, level: u8) {
        let word = CueWord::Channel {
            word: u16::from_be_bytes([value; 2]),
        };
        self.cue(slot, Field::Byte(at), word, fade, level);
    }

    fn cue(&mut self, slot: usize, at: Field, value: CueWord, fade: Fade, level: u8) {
        self.take_turn(SongPart::at(slot).map(|part| part.side));
        let (Some(fader), Some(tag)) = (self.fader(slot), SourceTag::of(slot)) else {
            return;
        };
        let levels = [fader, level];
        let fade = fade.at_show(fader);
        let (value, fade) = if self.holds_output(slot, at) {
            (value.at_output(), fade.at_output())
        } else {
            (value, fade)
        };
        let picture = self.picture_at(at, tag);
        let line = match self.channels.light_of(at) {
            Some(light) => {
                let line = (self.crosses(at, value, fade))
                    .then(|| self.line((slot, tag), (at, light), value, fade, levels))
                    .flatten();
                let (word, fade, by) = line
                    .map_or((value.word(), Some(fade), picture), |(word, by)| {
                        (word, None, by.into())
                    });
                self.offer(slot, at, (word, by), (fade, None));
                self.channels.hold_levels(at, tag, levels);
                line
            }
            None => {
                let by = level_scale(fader, level);
                if let Some(part) =
                    SongPart::at(slot).filter(|part| part.level == SongLevel::TakeValues)
                {
                    self.channels.hold_intensity(at, part.side, tag);
                }
                self.offer(slot, at, (value.word(), picture), (Some(fade), Some(by)));
                None
            }
        };
        if line.is_some() || value.is_channel() {
            let (coarse, fine) = at.channels();
            for at in [coarse, fine].into_iter().flatten() {
                if self.channels.source_of(at) == Some(tag) {
                    self.channels.hold_direct(at, true);
                }
            }
        }
    }

    /// Whether the word on `at` from the source in `slot` is a value at the output: a colour that a
    /// take holds in the programmer, while the take holds no intensity of its light, or one below this
    /// colour. As for a colour of the programmer, the intensity of a cue stack does not scale it
    /// (RECORD-LIVE).
    fn holds_output(&self, slot: usize, at: Field) -> bool {
        let held = SongPart::at(slot).filter(|part| part.level == SongLevel::TakeValues);
        held.zip(self.channels.light_of(at))
            .is_some_and(|(part, light)| {
                let by = self.channels.take_intensity(light, part.side);
                !by.is_some_and(|by| self.ranks.dims(by, slot))
            })
    }

    /// Whether the take of the source in `slot` holds the intensity of `light` over it ([`Ranks::dims`]).
    fn held_over(&self, light: u16, slot: usize) -> bool {
        (self.channels.intensity_source(light)).is_some_and(|by| self.ranks.dims(by, slot))
    }

    /// Whether `fade` uses a value at the output ([`Channels::direct`]) at one of its ends on
    /// `at`: the value below, its start, or `value`.
    fn crosses(&self, at: Field, value: CueWord, fade: Fade) -> bool {
        let below = (at.channels().0).is_some_and(|at| self.channels.is_direct(at));
        let from = match fade.from {
            FadeStart::Below => below,
            FadeStart::Cue(value) => value.is_channel(),
            FadeStart::Mix(mix) => (mix.shows_below() && below) || mix.value.is_channel(),
            FadeStart::Output(_) => false,
            FadeStart::OutputDirect(_) => true,
        };
        let to = if fade.to_below {
            below
        } else {
            value.is_channel()
        };
        let fades_in = fade.fade_in.elapsed < fade.fade_in.time;
        to || (fades_in && from) || (fade.fade_out.is_some() && below)
    }

    /// The word at the output of a colour of light `light`, which no dimmer carries, in a fade of
    /// the play in `slot` from or to a channel value. Each end of the fade is a value at the
    /// output: a colour with the intensity of the light at the same end of the fade of this
    /// intensity. Between them the fade goes in a straight line. `None` on a channel that jumps.
    ///
    /// While the programmer holds the intensity, or the take holds it over this play, it scales the word
    /// after the mix
    /// ([`Self::dim`]).
    ///
    /// The second value is what the pictures of the play add to this word: each end has its own part of
    /// them, on the colour and on the intensity (FX-LAYERS).
    fn line(
        &self,
        (slot, tag): (usize, SourceTag),
        (at, light): (Field, u16),
        value: CueWord,
        fade: Fade,
        levels: [u8; 2],
    ) -> Option<(u16, i32)> {
        let channels = &*self.channels;
        let pictures = fade.picture_ends(self.picture_at(at, tag));
        let (at, fine) = at.channels();
        let at = at.filter(|at| channels.flags(*at).is_some_and(Flags::fades))?;
        let grabbed = channels.grabbed(light) || self.held_over(light, slot);
        let [play, item] = levels;
        let level = if grabbed {
            Scale::Full
        } else {
            level_scale(play, item)
        };
        let lit = |word, intensity, levels| {
            if grabbed {
                word
            } else {
                channels.lit(light, (at, fine), word, (intensity, levels))
            }
        };
        let dark = word_at(at, fine, |at| channels.dark.get(at).copied());
        let cued = |value, intensity| match value {
            CueWord::Attribute { word, .. } => lit(taken(word, fine), intensity, levels),
            CueWord::Channel { word } => scale(taken(word, fine), dark, true, level),
        };
        let below = |intensity| match channels.value_word(at, fine) {
            word if channels.is_direct(at) => word,
            word => lit(word, intensity, channels.levels_of(at)),
        };
        let mut lights = channels.intensity_ends(light, tag);
        let cue = match fade.from {
            FadeStart::Cue(value) => Some((value, level)),
            FadeStart::Mix(mix) if !mix.shows_below() => {
                Some((mix.value, intensity_scale(mix.level)))
            }
            FadeStart::Below
            | FadeStart::Mix(_)
            | FadeStart::Output(_)
            | FadeStart::OutputDirect(_) => None,
        };
        if let Some((
            CueWord::Attribute {
                intensity: Some(intensity),
                ..
            },
            level,
        )) = cue
            && channels.intensity_source(light) != Some(tag)
        {
            let at = Field::Word(Pair::intensity(light));
            let (by, _) = fade.picture_ends(self.picture_at(at, tag));
            let intensity = scale(moved(intensity, by, u16::MAX), 0, true, level);
            lights.from = self.with_intensity(slot, light, intensity);
        }
        let ends = Ends {
            below: below(lights.below),
            from: match fade.from {
                FadeStart::Below => below(lights.from),
                FadeStart::Cue(value) => cued(value, lights.from),
                FadeStart::Mix(mix) => {
                    let word = match mix.value {
                        CueWord::Attribute { .. } => cued(mix.value, lights.from),
                        CueWord::Channel { .. } if grabbed => mix.word(fine, None),
                        CueWord::Channel { .. } => mix.word(fine, Some(dark)),
                    };
                    part_way(below(lights.from), word, mix.part)
                }
                FadeStart::Output(word) => lit(word, lights.from, levels),
                FadeStart::OutputDirect(word) => word,
            },
            to: if fade.to_below {
                below(lights.to)
            } else {
                cued(value, lights.to)
            },
        };
        // the pictures at an end, scaled by the intensity there, as `lit` scales a word
        let most = taken(u16::MAX, fine);
        let with_picture = |word, by: i32, intensity| {
            let by = if fine.is_some() { by } else { by / 256 };
            let size = u16::try_from(by.unsigned_abs()).map_or(most, |size| size.min(most));
            let at = |word| i32::from(lit(word, intensity, levels));
            moved(word, (at(size) - at(0)) * by.signum(), most)
        };
        let shown = fade.word(Ends {
            below: ends.below,
            from: with_picture(ends.from, pictures.0, lights.from),
            to: with_picture(ends.to, pictures.1, lights.to),
        });
        let wide = |word: u16| if fine.is_some() { word } else { word << 8 };
        let word = wide(fade.word(ends));
        Some((word, i32::from(wide(shown)) - i32::from(word)))
    }

    /// The intensity of light `light`, a light that no dimmer carries, if the play in `slot`
    /// also offered `word`.
    fn with_intensity(&self, slot: usize, light: u16, word: u16) -> Option<u16> {
        let now = self.channels.intensity(light);
        let held = (self.channels.intensity_source(light))
            .and_then(SourceTag::entry)
            .and_then(|entry| self.source(entry));
        let wins = takes(self.source(slot)?, held, true, (word, now.unwrap_or(0)));
        if wins { Some(word) } else { now }
    }

    /// The parts of the show of `side` offer now, or with `None` another source. When the last
    /// show offered all its parts, it joins the one below it.
    fn take_turn(&mut self, side: Option<Side>) {
        if side != self.turn {
            self.join_shows();
            self.turn = side;
        }
        self.lower = self.lower.or(side);
    }

    /// The shows of the 2 sides are one mix from here on (DECK-SHOWS). In one show a higher level
    /// covers a lower one also with less light, and between the shows the higher light wins. So on
    /// a channel with `highest` the upper show mixes alone, and here the higher light of the 2 shows
    /// stays, the one of the upper show on a tie. On each other channel the upper show wins. The
    /// first offer of a cue stack does it too, and so does the end of the frame.
    pub(crate) fn join_shows(&mut self) {
        if let Some(aside) = &mut self.aside {
            self.channels.join_shows(aside);
        }
    }

    /// After the offers of the plays: the intensity of each light that no dimmer carries
    /// scales each of `colours`, through the dimmer curve and the maximum intensity of its
    /// fixture. A light where no play offered an intensity keeps its colour, scaled by the
    /// levels of the play that holds the colour channel (A 19, A 45).
    pub fn dim(&mut self, colours: &[Dimmed]) {
        self.join_shows();
        let ranks = &self.ranks;
        let dims =
            |intensity, by: SourceTag| by.entry().is_some_and(|by| ranks.dims(intensity, by));
        self.channels.dim_colours(colours, dims);
    }

    /// The value of each channel after the offers so far, one row for each universe, then
    /// the rows of the intensities ([`crate::ROWS`]).
    pub fn values(&self) -> &[Levels] {
        &self.channels.value
    }

    /// [`Self::values`] without the pictures ([`Self::picture`]): where a source has a channel with its
    /// picture, the word of this source below it.
    pub fn values_below_pictures(&mut self) -> &[Levels] {
        self.join_shows();
        &self.channels.plain
    }

    /// Who has each channel after the offers so far.
    pub fn sources(&self) -> &[SourceTag; CHANNELS] {
        self.channels.sources()
    }

    /// Who has the intensity of the light `light`, an index, that no dimmer carries, after the
    /// offers so far.
    pub fn intensity_source(&self, light: u16) -> SourceTag {
        (self.channels.intensity_source(light)).unwrap_or(SourceTag::REST)
    }

    /// Adds the part `by` of the travel of `at` to the value that the channel has, from an item of
    /// the play in `slot` and at the level of the play (M11, FX-MOVE). `from` and `to` are the
    /// words at the 2 ends of the travel, and the value stays between them. A value outside the
    /// travel does another thing than a position, so it stays, and so does a value of a higher
    /// level. On a channel that no source has, the play then has the value at rest.
    pub fn shift(&mut self, slot: usize, at: Field, (from, to): (u16, u16), by: f64) {
        self.take_turn(SongPart::at(slot).map(|part| part.side));
        let (Some(new), Some(tag)) = (self.source(slot), SourceTag::of(slot)) else {
            return;
        };
        let (Some(fader), Some((coarse, fine))) = (self.fader(slot), places(at)) else {
            return;
        };
        let held = self.held(coarse);
        let highest = self.channels.flags(coarse).is_some_and(Flags::highest);
        let now = self.channels.value_word(coarse, fine);
        let (low, high) = (taken(from.min(to), fine), taken(from.max(to), fine));
        if held.is_some_and(|held| held.stays_under(new, highest)) || !(low..=high).contains(&now) {
            return;
        }
        let step = if fine.is_some() { 1.0 } else { 256.0 };
        let travel = (f64::from(to) - f64::from(from)) / step;
        let word = f64::from(now) + by * travel * f64::from(fader) / f64::from(u8::MAX);
        // a cast cuts the decimals, and the word is not below 0
        let word = (word.clamp(f64::from(low), f64::from(high)) + 0.5) as u16;
        self.channels.put(coarse, fine, word);
        if held.is_none() {
            self.channels.give(coarse, fine, tag);
        }
    }

    /// The picture of a script of the play in `slot` adds `by` to the word of this play on `at`, in 16
    /// bits and at the part that the picture has (SCRIPT-FX). It comes before the word of the
    /// play, because the Mixer compares the play with its pictures (FX-LAYERS). A field keeps the
    /// pictures of one play only, so the words of a play come before the pictures of the next play.
    /// It does nothing where the play has no word. An intensity follows the level of the play, and a colour does not:
    /// the intensity of its light has this level.
    pub fn picture(&mut self, slot: usize, at: Field, by: impl Into<InFade<i32>>) {
        if let (Some((coarse, _)), Some(tag)) = (places(at), SourceTag::of(slot)) {
            self.channels.add_picture(coarse, tag, by.into());
        }
    }

    /// What the pictures of the play with the tag `tag` add to its word on `at`.
    fn picture_at(&self, at: Field, tag: SourceTag) -> InFade<i32> {
        places(at).map_or_else(InFade::default, |(coarse, _)| {
            self.channels.picture_of(coarse, tag)
        })
    }

    /// `word` on `at` from the grab at `entry`, as far as `fade` is while it fades in.
    pub fn grab(&mut self, entry: GrabEntry, at: Field, word: u16, fade: Option<Fade>) {
        self.take_turn(None);
        self.offer(
            PLAYS + entry.index(),
            at,
            (word, InFade::default()),
            (fade, None),
        );
    }

    /// `word` on `at` from the source `by`, a grab or the raw holds, which let go of it, as far
    /// as `fade` is. It goes to the value below, also when that value is from a grab: a colour gives
    /// the rest of a part that let go. A raw hold wins over each other value.
    pub fn leave(&mut self, by: SourceTag, at: Field, word: u16, fade: Fade) {
        let level = if by == SourceTag::RAW {
            OfferLevel::Raw
        } else {
            OfferLevel::Leaving
        };
        self.take_turn(None);
        let source = MixSource {
            level,
            rank: 0,
            order: 0,
            side: None,
            upper: false,
        };
        self.place(
            (source, by),
            at,
            (word, InFade::default()),
            (Some(fade), None),
        );
    }

    /// The level of the fader of the play in `slot`, or of the show of a part. The own level of a
    /// part comes with each of its offers.
    fn fader(&self, slot: usize) -> Option<u8> {
        match SongPart::at(slot) {
            Some(part) => Some(*part.side.of(&self.levels)),
            None => self.plays.at(slot).map(|play| play.level),
        }
    }

    /// Entry `by` of the source table, while it sounds.
    fn source(&self, by: usize) -> Option<MixSource> {
        if let Some(part) = SongPart::at(by) {
            let upper = self.lower.is_some_and(|lower| lower != part.side);
            return Some(MixSource::of_part(part, self.ranks.get(part), upper));
        }
        match by.checked_sub(PLAYS) {
            None => self.plays.at(by).and_then(|play| MixSource::of_play(&play)),
            Some(entry) => self
                .grabs
                .0
                .get(entry)
                .copied()
                .flatten()
                .map(|grab| MixSource {
                    level: OfferLevel::Programmer,
                    rank: 0,
                    order: grab.order,
                    side: None,
                    upper: false,
                }),
        }
    }

    /// The source that has the channel `at`.
    fn held(&self, at: usize) -> Option<MixSource> {
        let entry = self.channels.source.get(at)?.entry()?;
        self.source(entry)
    }

    /// `word` on `at` from entry `by`, with its pictures, as far as `fade` is, and at `level` for a play.
    fn offer(
        &mut self,
        by: usize,
        at: Field,
        word: (u16, InFade<i32>),
        with: (Option<Fade>, Option<Scale>),
    ) {
        let (Some(new), Some(tag)) = (self.source(by), SourceTag::of(by)) else {
            return;
        };
        self.place((new, tag), at, word, with);
    }

    /// `word` on `at` from the source `new` with the tag `tag`, as far as `fade` is, and at
    /// `level` for a play. The pictures of the play add `picture`.
    fn place(
        &mut self,
        (new, tag): (MixSource, SourceTag),
        at: Field,
        (word, picture): (u16, InFade<i32>),
        (fade, level): (Option<Fade>, Option<Scale>),
    ) {
        let Some((coarse, fine)) = places(at) else {
            return;
        };
        let mut held = self.held(coarse);
        let channels = &mut *self.channels;
        let Some(flags) = channels.flags(coarse) else {
            return;
        };
        // the upper show mixes alone where the higher light of the 2 shows wins
        if flags.highest()
            && held.is_some_and(|held| held.of_other_show(new))
            && let Some(aside) = &mut self.aside
            && channels.set_aside(aside, coarse, fine)
        {
            held = None;
        }
        let dark = word_at(coarse, fine, |at| channels.dark.get(at).copied());
        let now = word_at(coarse, fine, |at| byte(&channels.value, at));
        let fades = |word: u16| flags.fades_at(word, fine.is_some());
        let fades_between = |from, to| flags.fades_between([from, to], fine.is_some());
        // an intensity follows the level of a play
        let taken = |word: u16| match (taken(word, fine), level) {
            (word, Some(level)) if flags.intensity() => scale(word, dark, fades(word), level),
            (word, _) => word,
        };
        let full = taken(word);
        // `plain` with a picture that adds `by`: a value beside the band of a dimmer stays as set
        let pictured = |plain: u16, by: i32| {
            if flags.fades() && !fades(plain) {
                return plain;
            }
            let by = step_at(word, by, fine);
            let by = match level {
                Some(level) if flags.intensity() && flags.fades() => scale_step(by, level),
                Some(_) | None => by,
            };
            moved(plain, by, self::taken(u16::MAX, fine))
        };
        // the ends of the fade of an intensity of a light that no dimmer carries
        let mut lights = None;
        let offered = match fade {
            Some(fade)
                if fades(if fade.to_below { now } else { full })
                    && (fade.fade_out.is_none()
                        || fades_between(now, if fade.to_below { now } else { full })) =>
            {
                let to = if fade.to_below { now } else { full };
                let from = match fade.from {
                    FadeStart::Below => now,
                    FadeStart::Cue(value) => taken(value.word()),
                    FadeStart::Mix(mix) => {
                        let own = self::taken(mix.value.word(), fine);
                        let follows = level.is_some() && flags.intensity();
                        if !fades(own) {
                            own
                        } else if mix.shows_below() && !fades_between(now, own) {
                            now
                        } else {
                            part_way(now, mix.word(fine, follows.then_some(dark)), mix.part)
                        }
                    }
                    FadeStart::Output(word) | FadeStart::OutputDirect(word) => word,
                };
                // from a value that does not fade, or that is in another band, it jumps
                let from = if fades_between(from, to) { from } else { to };
                if coarse >= CHANNELS {
                    let below = held.map(|_| now);
                    let end = |is_below, word, by| {
                        let word = if is_below { below } else { Some(word) };
                        word.map(|word| pictured(word, by))
                    };
                    let (from_by, to_by) = fade.picture_ends(picture);
                    lights = Some(Ends {
                        below,
                        from: end(fade.from == FadeStart::Below, from, from_by),
                        to: end(fade.to_below, to, to_by),
                    });
                }
                fade.word(Ends {
                    below: now,
                    from,
                    to,
                })
            }
            // a value that jumps in the Fade out, or one that goes to the value below: the value
            // below shows
            Some(
                Fade {
                    fade_out: Some(_), ..
                }
                | Fade { to_below: true, .. },
            ) => return,
            Some(_) | None => full,
        };
        let plain = offered;
        let offered = pictured(plain, picture.now);
        if !takes(
            new,
            held,
            flags.highest(),
            (offered.abs_diff(dark), now.abs_diff(dark)),
        ) {
            channels.under_fade(coarse, offered);
            return;
        }
        if let Some(ends) = lights {
            channels.hold_fade(coarse, ends);
        }
        channels.put(coarse, fine, offered);
        channels.give(coarse, fine, tag);
        put_word(&mut channels.plain, coarse, fine, plain);
        // the values for Record are the values below a raw channel in its Fade: it leaves them
        if new.level != OfferLevel::Raw {
            for at in core::iter::once(coarse).chain(fine) {
                channels.hold_direct(at, false);
            }
        }
    }
}

/// Whether `new` takes a channel `held` has (if anyone): steps 2 and 3. `bright` is the
/// offer's distance from the channel's dark value and the held one's.
fn takes(
    new: MixSource,
    held: Option<MixSource>,
    highest: bool,
    (bright, over): (u16, u16),
) -> bool {
    let Some(held) = held else {
        return true;
    };
    match new.decided_by(held, highest) {
        DecidedBy::Level | DecidedBy::Rank => new.above() > held.above(),
        DecidedBy::Highest if bright != over => bright > over,
        DecidedBy::Highest | DecidedBy::Show | DecidedBy::Latest if new.of_other_show(held) => {
            new.upper
        }
        DecidedBy::Highest | DecidedBy::Show | DecidedBy::Latest => wins(new.order, held.order),
    }
}

/// The channel of `at`, or the coarse and the fine channel of a pair, inside the space. A field is
/// all in the channels or all in the intensities.
fn places(at: Field) -> Option<(usize, Option<usize>)> {
    let (coarse, fine) = match at {
        Field::Byte(at) => (at, None),
        Field::Word(Pair { coarse, fine }) => (coarse, Some(fine)),
    };
    let coarse = usize::try_from(coarse).ok().filter(|at| *at < SPACE)?;
    let room = if coarse >= CHANNELS {
        CHANNELS..SPACE
    } else {
        0..CHANNELS
    };
    let inside = |at: u32| usize::try_from(at).ok().filter(|at| room.contains(at));
    match fine {
        None => Some((coarse, None)),
        Some(fine) => inside(fine).map(|fine| (coarse, Some(fine))),
    }
}

/// `word` as a channel takes it: a byte takes its high byte, and a pair with the channel `fine`
/// the word.
fn taken(word: u16, fine: Option<usize>) -> u16 {
    match fine {
        Some(_) => word,
        None => word >> 8,
    }
}

/// `word` moved by `by`, from 0 to `most`.
fn moved(word: u16, by: i32, most: u16) -> u16 {
    let to = i32::from(word).saturating_add(by).clamp(0, i32::from(most));
    u16::try_from(to).unwrap_or(word)
}

/// The step of a channel when its word goes from `word` by `by`: a byte takes the high byte of each
/// ([`taken`]).
fn step_at(word: u16, by: i32, fine: Option<usize>) -> i32 {
    let word = i32::from(word);
    match fine {
        Some(_) => by,
        None => (word.saturating_add(by) >> 8) - (word >> 8),
    }
}

/// A channel's byte, or its pair's word, as `bytes` reads them.
fn word_at(at: usize, fine: Option<usize>, bytes: impl Fn(usize) -> Option<u8>) -> u16 {
    let byte = |at: usize| bytes(at).map_or(0, u16::from);
    match fine {
        Some(fine) => (byte(at) << 8) | byte(fine),
        None => byte(at),
    }
}

/// The byte of channel `at` (counted from 0 over the space) in rows of a universe.
fn byte(rows: &[Levels], at: usize) -> Option<u8> {
    rows.get(at / ADDRESSES)?.0.get(at % ADDRESSES).copied()
}
