//! Who wins: the one place that decides between two values for one channel
//! (`docs/design/who-wins.md`, `docs/design/channel-model.md`). Nothing else compares or
//! overrides a level. Each channel is won on its own.
//!
//! | Step | Rule |
//! |---|---|
//! | 1 Offers | a live source offers a byte, or a 16-bit pair as one word. A source may offer nothing at a moment (a gap): a lower source shows through. A channel nobody offers keeps its rest. During the Fade in and the Fade out of a play, it offers on each fade channel a word between the value below and its own word. In its Fade out it offers no wheel, shutter or macro channel (M9, M20). In the Fade of a grab, it offers on each fade channel a word between the output at the start of the grab and its own word (M22, A 64). A grab that let go of a field with a Fade offers on each fade channel a word between the output at the release and the value below (M22, A 65). A play offers each intensity channel moved toward `dark` by its level, the fader of its cue stack (A 45). The level of a show is the one of its side of the crossfader (DECK-SHOWS), and its take has the full level |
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
//! [`GrabEntry`], then the parts of the shows of the songs by
//! [`SongPart`]. A channel's source tag names its entry. The value below a play is what the
//! sources below it offered: so the parts of the shows offer first, then the plays from the
//! lowest ([`Plays::sounding`]), then the grabs.
//!
//! | A source ends | [`MixRules`] | What is left |
//! |---|---|---|
//! | a play, `StopStack` or a once cue stack reaches its end | [`OtherEnd::Reveal`] | nothing: what is underneath shows. After `StopPlay`, a play with a Fade out fades to it first (M20) |
//! | a play, `StopStack` or a once cue stack reaches its end | [`OtherEnd::Stay`] | kept; a channel in a gap keeps none |
//! | a play, `ReleaseHold` | any | nothing |
//! | a grab, `ReleaseProperty`, `ReleaseAll` | any | nothing; `ReleaseProperty` leaves the plays. With a Fade, `ReleaseProperty` leaves each fade channel on its way to what is underneath (A 65) |
//! | a kept play, rules change to `Reveal` | | nothing. A grab stays |

use crate::channel::{
    ADDRESSES, Aside, Channels, Dimmed, Field, Flags, Levels, NowAt, Pair, Scale, SourceTag, Way,
    White, intensity_scale, level_scale, scale, scale_step, wide,
};
use crate::pages::{Pages, Rows};
use crate::playback::{Play, PlayState, Plays, PriorityLevel};
use crate::{MixRules, OtherEnd};
use alloc::vec::Vec;
use core::time::Duration;

/// What a stop leaves of a play.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum End {
    /// The play is kept: its values stay.
    Keep,
    /// The play ends: what is underneath shows.
    Remove,
}

/// What `StopStack` leaves of a play under `rules`.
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

/// The first entry of the grabs in the source table: the plays have the entries before it, by slot. Entry
/// `i` sets the source tag `2 + i` of each channel it wins. The table is only a number for each source,
/// so an entry costs no memory.
pub const GRAB_ENTRIES: usize = 1 << 16;

/// The entries of the plays and the grabs. The parts of the
/// shows of the songs come after these entries ([`SongPart::entry`]).
pub const SOURCES: usize = 1 << 28;

/// The entry of the FX of the programmer, the last one of the grabs. All of them share it, and it wins over the
/// values of the programmer.
pub const PROGRAMMER_FX: usize = SOURCES - 1;

/// Entries of the source table for each level of the show of a song: 1 for each number of a place.
const PLACES: usize = 1 << 16;

/// Entries of the source table for the show of each side.
const OF_SIDE: usize = SongLevel::ALL.len() * PLACES;

/// All entries of the source table.
pub(crate) const ENTRIES: usize = SOURCES + Side::ALL.len() * OF_SIDE;
const _: () = assert!(
    ENTRIES + 2 <= u32::MAX as usize,
    "a source tag names each entry"
);

/// The levels of the show of a song, from the lowest (SONG-SHOW): the show
/// file or the rules of Auto-DJ in place of it, then This song for the full song, for each phase with a label and for one phase, then the
/// hit of a phase, then the cues of the song, then
/// the take that the song plays, and then what this take holds in the programmer (RECORD-LIVE).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, serde::Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum SongLevel {
    ShowFile,
    /// The rules of Auto-DJ.
    Rules,
    WholeSong,
    EachPhase,
    OnePhase,
    Hit,
    Cues,
    Take,
    TakeValues,
    /// The cues of the song that he added or moved after the recording: they play over the take.
    LaterCues,
}

impl SongLevel {
    /// Each level, from the lowest.
    pub const ALL: [Self; 10] = [
        Self::ShowFile,
        Self::Rules,
        Self::WholeSong,
        Self::EachPhase,
        Self::OnePhase,
        Self::Hit,
        Self::Cues,
        Self::Take,
        Self::TakeValues,
        Self::LaterCues,
    ];

    /// The number of the level in the 2 levels of a take, else `None`.
    pub const fn of_take(self) -> Option<usize> {
        match self {
            Self::Take => Some(0),
            Self::TakeValues => Some(1),
            Self::ShowFile
            | Self::Rules
            | Self::WholeSong
            | Self::EachPhase
            | Self::OnePhase
            | Self::Hit
            | Self::Cues
            | Self::LaterCues => None,
        }
    }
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

    /// The entry at this place of the show `show`, counted from 0.
    fn entry_in(self, show: usize) -> usize {
        SOURCES + show * OF_SIDE + self.level as usize * PLACES + usize::from(self.place)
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
    /// Its entry of the source table.
    pub fn entry(self) -> usize {
        let Self { side, level, place } = self;
        SongPlace { level, place }.entry_in(side as usize)
    }

    /// The number of its level in the 2 levels of a take, else `None`.
    pub const fn of_take(self) -> Option<usize> {
        self.level.of_take()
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

/// The rank of each part of a take that offers in a frame, for each side ([`Offers::rank`]). A rank of an
/// older frame does no harm, because a part says its rank before it offers.
#[derive(Debug, Default)]
pub struct Ranks([[Vec<u16>; 2]; 2]);

impl Ranks {
    /// Room for takes with `places` parts in each level.
    pub fn new(places: usize) -> Self {
        let level = || alloc::vec![0; places];
        Self([[level(), level()], [level(), level()]])
    }

    /// The place of the rank of `part`: `None` for a part that no take gives.
    fn of(&mut self, part: SongPart) -> Option<&mut u16> {
        let level = part.of_take()?;
        let levels = self.0.get_mut(part.side as usize)?.get_mut(level)?;
        levels.get_mut(usize::from(part.place))
    }

    fn get(&self, part: SongPart) -> u16 {
        let levels = part.side.of(&self.0);
        let ranks = part.of_take().and_then(|level| levels.get(level));
        let rank = ranks.and_then(|ranks| ranks.get(usize::from(part.place)));
        rank.map_or(0, |rank| *rank)
    }

    /// Whether the intensity of a light from the source `intensity` scales a value at the output from the
    /// source `by`, as an intensity of the programmer does: a take holds it in the programmer, and
    /// `by` is a part of the same show that is not above it. A later cue is above it.
    fn dims(&self, intensity: SourceTag, by: usize) -> bool {
        let held = (intensity.entry().and_then(SongPart::at))
            .filter(|held| held.level == SongLevel::TakeValues);
        held.zip(SongPart::at(by)).is_some_and(|(held, by)| {
            let below = match by.of_take() {
                Some(_) => self.get(by) <= self.get(held),
                None => by.level < SongLevel::Take,
            };
            held.side == by.side && below
        })
    }
}

/// What the Mixer compares between two offers for one channel: level, then rank, then start, or the
/// place of a part of the show of a song.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MixSource {
    level: OfferLevel,
    /// The rank of a part of a take, 1 for the FX of the programmer, else 0.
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

/// Which play covers each channel: the highest one with a whole value there. A play below it is not seen on this
/// channel, so a frame does not calculate it. It says the same as [`takes`]: on a channel with `highest`, only the
/// most light covers the others ([`Channels::is_covered_by`]).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Covers(Pages<[u32; ADDRESSES]>);

impl Covers {
    /// No play covers another one, with room for `rows` but not for those in `had`.
    pub fn new(rows: &Rows, had: &Rows) -> Self {
        Self(Pages::new(rows, had, || [0; ADDRESSES]))
    }

    /// [`Pages::take_room`].
    pub fn take_room(&mut self, room: &mut Self) {
        self.0.take_room(&mut room.0);
    }

    pub fn clear(&mut self) {
        for (_, page) in self.0.iter_mut() {
            page.fill(0);
        }
    }

    /// The play at `place` has a whole value on `field`. The places count from 1, from the lowest play.
    pub fn cover(&mut self, place: u32, field: Field) {
        let (coarse, fine) = field.channels();
        for at in [coarse, fine].into_iter().flatten() {
            if let Some((page, at)) = self.0.get_mut(at)
                && let Some(by) = page.get_mut(at)
            {
                *by = place.max(*by);
            }
        }
    }

    /// Whether a play above the one at `place` covers all of `field`.
    pub fn hides(&self, place: u32, field: Field) -> bool {
        let covered = |at| {
            let page = self.0.get(at);
            page.and_then(|(page, at)| page.get(at))
                .is_some_and(|by| *by > place)
        };
        let (coarse, fine) = field.channels();
        coarse.is_some_and(covered) && fine.is_none_or(covered)
    }
}

/// A grab's place in the source table, after the plays. The front picks it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct GrabEntry(u32);

impl GrabEntry {
    /// `None` when the source table has no such place: it has 1 for more grabs than the memory can hold.
    pub const fn new(index: usize) -> Option<Self> {
        if index < PROGRAMMER_FX - GRAB_ENTRIES {
            Some(Self(index as u32))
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
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Grabs(Vec<Option<Grab>>);

impl Grabs {
    /// Room for `count` grabs.
    pub fn new(count: usize) -> Self {
        Self(alloc::vec![None; count])
    }

    /// Goes on in the memory of `room`, which has no grab and is larger, and leaves its own there.
    pub fn take_room(&mut self, room: &mut Self) {
        for (own, new) in self.0.iter().zip(&mut room.0) {
            *new = *own;
        }
        core::mem::swap(self, room);
    }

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

/// What a channel is in a field that lets go: a byte, or the coarse or the fine channel of a
/// pair.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Part {
    Byte,
    Coarse,
    Fine,
}

/// A channel of a field that lets go with a Fade: the tag of the grab or of the raw
/// holds, the frame of the release and the Fade, its value at the output when
/// the field let go, the other channel of its pair, and whether an intensity dimmed the field.
/// One intensity can hold the dimmer of a light and dim the colour of another one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Cell {
    by: SourceTag,
    begun: Duration,
    time: Duration,
    partner: u32,
    start: u8,
    part: Part,
    dimmed: bool,
}

/// The fields that the programmer lets go of with a Fade (M22, A 65), by channel, as in
/// [`crate::GrabStarts`], so a release and a stop of a fade take
/// the same short time for each field. Each fade channel goes in a straight line from its value at the
/// output to the value below, in the Fade of the release. Wheels, shutter and macro channels
/// jump at the frame of the release (M20). A new grab of a field, and `ReleaseAll`, stop its
/// fade at once.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Leaves {
    cells: Pages<LeavingRow>,
    /// The fields that fade now.
    fields: usize,
}

/// The channels of a universe that fade, and how many they are: a frame skips a universe with none.
#[derive(Clone, Debug, PartialEq, Eq)]
struct LeavingRow {
    cells: [Option<Cell>; ADDRESSES],
    count: usize,
}

impl Leaves {
    /// No field fades, with room for `rows` but not for those in `had`.
    pub fn new(rows: &Rows, had: &Rows) -> Self {
        let none = || LeavingRow {
            cells: [None; ADDRESSES],
            count: 0,
        };
        Self {
            cells: Pages::new(&rows.only_universes(), had, none),
            fields: 0,
        }
    }

    /// [`Pages::take_room`].
    pub fn take_room(&mut self, room: &mut Self) {
        self.cells.take_room(&mut room.cells);
    }

    /// The source `by`, a grab or the raw holds, lets go of the fields that `each` gives, at the
    /// frame `begun`, with the Fade `time`. `each` gives a field and the field that the source
    /// held for it: the same field, or for a colour that the intensity of its light dimmed, that
    /// intensity ([`Pair::intensity`]). A field starts at the value of its channel in `values`,
    /// when that source had the channel of the field that it held in the last frame of
    /// `channels`: the last frame after the offers for a grab, the levels for the raw holds.
    pub fn release(
        &mut self,
        by: SourceTag,
        (begun, time): (Duration, Duration),
        (channels, values): (&Channels, impl Fn(usize) -> Option<u8>),
        each: impl FnOnce(&mut dyn FnMut(Field, Field)),
    ) {
        each(&mut |field, held| {
            let (Some(coarse), fine) = field.channels() else {
                return;
            };
            let had = held.channels().0.and_then(|at| channels.source_of(at));
            if had != Some(by) {
                return;
            }
            let cell = |start, part, partner: usize| Cell {
                by,
                begun,
                time,
                partner: partner as u32,
                start,
                part,
                dimmed: field != held,
            };
            let cells = match fine {
                None => [
                    values(coarse).map(|start| (coarse, cell(start, Part::Byte, coarse))),
                    None,
                ],
                Some(fine) => match values(coarse).zip(values(fine)) {
                    Some((high, low)) => [
                        Some((coarse, cell(high, Part::Coarse, fine))),
                        Some((fine, cell(low, Part::Fine, coarse))),
                    ],
                    None => [None, None],
                },
            };
            let has_room = |at| self.cells.get(at).is_some();
            if cells.iter().all(Option::is_none) || !(has_room(coarse) && fine.is_none_or(has_room))
            {
                return;
            }
            self.cancel(field, field);
            for (at, new) in cells.into_iter().flatten() {
                self.put(at, Some(new));
            }
            self.fields += 1;
        });
    }

    fn cell(&self, at: usize) -> Option<Cell> {
        let (row, at) = self.cells.get(at)?;
        *row.cells.get(at)?
    }

    fn put(&mut self, at: usize, cell: Option<Cell>) {
        if let Some((row, at)) = self.cells.get_mut(at)
            && let Some(slot) = row.cells.get_mut(at)
        {
            row.count = row.count + usize::from(cell.is_some()) - usize::from(slot.is_some());
            *slot = cell;
        }
    }

    /// Whether no field fades.
    pub const fn is_idle(&self) -> bool {
        self.fields == 0
    }

    /// A new value on `held`: the fade of `field` stops, and the new value or the value below shows.
    /// The 2 are as in [`Self::release`]: a new intensity stops only a fade that an intensity began.
    pub fn cancel(&mut self, field: Field, held: Field) {
        if self.fields == 0 {
            return;
        }
        let (coarse, fine) = field.channels();
        for at in [coarse, fine].into_iter().flatten() {
            let Some(cell) = self.cell(at) else {
                continue;
            };
            if field != held && !cell.dimmed {
                continue;
            }
            // the coarse channel of a pair names the field
            self.stop(match cell.part {
                Part::Fine => cell.partner as usize,
                Part::Byte | Part::Coarse => at,
            });
        }
    }

    /// The field with the channel `coarse` fades no more: its cells are free.
    fn stop(&mut self, coarse: usize) {
        let Some(cell) = self.cell(coarse) else {
            return;
        };
        self.put(coarse, None);
        if cell.part == Part::Coarse {
            self.put(cell.partner as usize, None);
        }
        self.fields = self.fields.saturating_sub(1);
    }

    /// Every fade stops (`ReleaseAll`).
    pub fn clear(&mut self) {
        if self.fields == 0 {
            return;
        }
        for (_, row) in self.cells.iter_mut().filter(|(_, row)| row.count > 0) {
            row.cells.fill(None);
            row.count = 0;
        }
        self.fields = 0;
    }

    /// The frame `now`: each field in its Fade offers its word
    /// on the way to the value below, from the source that let go of it. A Fade that is over
    /// goes.
    pub fn offer(&mut self, offers: &mut Offers<'_>, now: Duration) {
        if self.fields == 0 {
            return;
        }
        let is_over = |cell: &Cell| now.saturating_sub(cell.begun) >= cell.time;
        let mut over = 0;
        for (first, row) in self.cells.iter_mut().filter(|(_, row)| row.count > 0) {
            // the fine channel of a pair can be on the next page, so a Fade that is over ends there too
            let ends = (row.cells.iter_mut()).filter(|cell| cell.is_some_and(|c| is_over(&c)));
            for cell in ends {
                over += cell
                    .take()
                    .map_or(0, |cell| usize::from(cell.part != Part::Fine));
                row.count -= 1;
            }
            for (at, cell) in (first..).zip(&row.cells) {
                let Some(cell) = cell.filter(|cell| cell.part == Part::Byte) else {
                    continue;
                };
                // a byte offers its high byte
                offer_leaving(
                    offers,
                    now,
                    cell,
                    Field::Byte(at as u32),
                    u16::from(cell.start) << 8,
                );
            }
        }
        self.fields = self.fields.saturating_sub(over);
        for (first, row) in self.cells.universes().filter(|(_, row)| row.count > 0) {
            for (at, cell) in (first * ADDRESSES..).zip(&row.cells) {
                let Some(cell) = cell.filter(|cell| cell.part == Part::Coarse) else {
                    continue;
                };
                let low = self
                    .cell(cell.partner as usize)
                    .map_or(0, |fine| fine.start);
                let field = Field::Word(Pair {
                    coarse: at as u32,
                    fine: cell.partner,
                });
                offer_leaving(
                    offers,
                    now,
                    cell,
                    field,
                    u16::from_be_bytes([cell.start, low]),
                );
            }
        }
    }
}

/// `cell`, the first channel of `field`, offers `word` on its way to the value below in the frame `now`.
fn offer_leaving(offers: &mut Offers<'_>, now: Duration, cell: Cell, field: Field, word: u16) {
    let fade = Fade {
        from: FadeStart::Below,
        to_below: false,
        fade_in: Progress {
            elapsed: cell.time,
            time: cell.time,
        },
        fade_out: Some(Progress {
            elapsed: now.saturating_sub(cell.begun),
            time: cell.time,
        }),
    };
    offers.leave(cell.by, field, word, fade);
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

    fn is_done(self) -> bool {
        self.elapsed >= self.time
    }

    /// The part done, from 0 to 1.
    pub fn part(self) -> f64 {
        if self.is_done() {
            return 1.0;
        }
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

    /// Whether an intensity with this mix gives no light, where `dark` is the word for no light: it has less than
    /// 1 step of 8 bits, and there `is_lit_below` says whether the value below gives light.
    pub fn is_dark(self, dark: u16, is_lit_below: bool) -> bool {
        let word = self.lit.saturating_add(part_way(dark, 0, self.level));
        word.abs_diff(dark) <= u16::from(u8::MAX) && !(self.shows_below() && is_lit_below)
    }

    /// Whether a part of the value below shows.
    fn shows_below(self) -> bool {
        self.part < u16::MAX
    }
}

/// The word that is `part` in 65535 of the way from `below` to `word`, rounded to the nearest.
pub(crate) fn part_way(below: u16, word: u16, part: u16) -> u16 {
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
    /// Whether it is complete: the value of the cue stays.
    fn is_over(self) -> bool {
        self.fade_in.is_done() && !self.to_below && self.fade_out.is_none()
    }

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

    /// How far a value with nothing below it is on its way to nothing, in 65535: in a Fade in to the value below,
    /// and in a Fade out. `None` for a value that stays.
    fn to_nothing(self) -> Option<u16> {
        if !self.to_below && self.fade_out.is_none() {
            return None;
        }
        let comes = if self.to_below {
            1.0 - (1.0 - self.fade_in.part()) * (1.0 - self.lacked())
        } else {
            0.0
        };
        let stays = (1.0 - comes) * (1.0 - self.fade_out.map_or(0.0, Progress::part));
        // a cast cuts the decimals, and 0 says that the value stays
        Some((((1.0 - stays) * f64::from(u16::MAX) + 0.5) as u16).max(1))
    }

    /// How much of the value below shows at the start, from 0 to 1.
    fn lacked(self) -> f64 {
        match self.from {
            FadeStart::Below => 1.0,
            FadeStart::Mix(mix) => 1.0 - f64::from(mix.part) / f64::from(u16::MAX),
            FadeStart::Cue(_) | FadeStart::Output(_) | FadeStart::OutputDirect(_) => 0.0,
        }
    }

    /// What a colour with nothing below it lacks of its Fade in from the value below, in 65535: that much of the
    /// white of its light is still there. `None` for a fade from a value, and for one that is complete.
    fn lacks_of_white(self) -> Option<u16> {
        let lacks = (1.0 - self.fade_in.part()) * self.lacked();
        let fades = !self.to_below && self.fade_out.is_none();
        // a cast cuts the decimals
        (fades && lacks > 0.0).then_some((lacks * f64::from(u16::MAX) + 0.5) as u16)
    }

    /// How much of the white of its light a colour in this fade leaves, in 65535, when `empty_below` of it has nothing
    /// below: now, and at the start of the Fade in, or at the start of a Fade out. `None` for a colour that leaves no
    /// white.
    fn of_white(self, empty_below: u16) -> Option<[u16; 2]> {
        // a Fade in over one that still has some white keeps that much less of it
        let lacks = |part: u16| {
            let whole = u32::from(u16::MAX);
            let part = (u32::from(part) * u32::from(empty_below) + whole / 2) / whole;
            u16::try_from(part).unwrap_or(u16::MAX)
        };
        let part = |fade: Self| {
            let from_nothing = || fade.lacks_of_white().map(lacks);
            (fade.to_nothing().or_else(from_nothing)).filter(|_| empty_below > 0)
        };
        let elapsed = (self.fade_out).map_or(Duration::ZERO, |_| self.fade_in.elapsed);
        let start = Self {
            fade_in: Progress {
                elapsed,
                ..self.fade_in
            },
            fade_out: None,
            ..self
        };
        part(self).map(|now| [now, part(start).unwrap_or(0)])
    }

    /// The value of a colour in this fade to `word`, over the value `below`, in 16 bits also for a byte. `done` is the
    /// part of the Fade in.
    fn wide(self, (below, word): (u16, u16), fine: Option<usize>, done: u16) -> u16 {
        let from = match self.from {
            FadeStart::Below => below,
            FadeStart::Cue(value) => value.word(),
            FadeStart::Mix(mix) => part_way(below, mix.value.word(), mix.part),
            FadeStart::Output(word) | FadeStart::OutputDirect(word) => wide(word, fine),
        };
        let reached = part_way(from, if self.to_below { below } else { word }, done);
        let out = self.fade_out.map_or(0.0, Progress::part);
        // a cast cuts the decimals
        part_way(reached, below, (out * f64::from(u16::MAX) + 0.5) as u16)
    }

    /// The word on the way from `from` to `to` that the Fade in reached, then on the way
    /// back to `below` the part of the Fade out, rounded to the nearest.
    fn word(self, Ends { below, from, to }: Ends<u16>) -> u16 {
        if self.fade_in.is_done() && self.fade_out.is_none() {
            return to;
        }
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
    pub(crate) ranks: &'a mut Ranks,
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
        // the first word of a play stays, also under a higher one: a play has 2 when a cue contains cue stacks
        let places = self.channels.places(at);
        if places.is_some_and(|(coarse, _)| self.channels.source_of(coarse) == Some(tag)) {
            return;
        }
        let levels = [fader, level];
        let fade = fade.at_show(fader);
        let picture = self.picture_at(at, tag);
        let line = match self.channels.light_of(at) {
            Some(light) => {
                let line = (self.crosses(at, value, fade))
                    .then(|| self.line((slot, tag), (at, light), value, fade, levels))
                    .flatten();
                let before = places.and_then(|(coarse, fine)| self.channels.now(coarse, fine));
                let (word, rest, by) = line
                    .map_or((value.word(), Some(fade), picture), |(word, by)| {
                        (word, None, by.into())
                    });
                self.offer(slot, at, (word, by), (rest, None));
                self.channels.hold_levels(at, tag, levels);
                // a light that comes from dark has the channel value from the start, and no white
                let from = self.channels.intensity_ends(light, tag).from;
                let is_lit = from.is_some_and(|from| from > 0) || fade.to_below;
                if line.is_some()
                    && is_lit
                    && let (Some((coarse, fine)), Some(before)) = (places, before)
                    && self.channels.source_of(coarse) == Some(tag)
                    && let Some(parts) = fade.of_white(before.empty())
                {
                    self.channels.leaves(coarse, fine, parts);
                }
                line
            }
            None => {
                let by = level_scale(fader, level);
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

    /// Whether the take of the source in `slot` holds the intensity of `light` over it ([`Ranks::dims`]).
    fn held_over(&self, light: u32, slot: usize) -> bool {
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
        (at, light): (Field, u32),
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
        let dark = channels.dark(at, fine);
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
    fn with_intensity(&self, slot: usize, light: u32, word: u16) -> Option<u16> {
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
        let ranks = &*self.ranks;
        let dims =
            |intensity, by: SourceTag| by.entry().is_some_and(|by| ranks.dims(intensity, by));
        self.channels.dim_colours(colours, dims);
    }

    /// After all offers: each light of `whites` with an intensity and with no colour from a source is white. `played`,
    /// from [`Self::copy_values_below_pictures`], gets the colours that show.
    pub fn whiten(&mut self, whites: &[White], played: &mut Pages<Levels>) {
        self.join_shows();
        self.channels.whiten(whites, played);
    }

    /// The value of each channel and each intensity after the offers so far, into `to`.
    pub fn copy_values(&self, to: &mut Pages<Levels>) {
        self.channels.copy_values(to);
    }

    /// [`Self::copy_values`] without the pictures ([`Self::picture`]): where a source has a channel with its
    /// picture, the word of this source below it.
    pub fn copy_values_below_pictures(&mut self, to: &mut Pages<Levels>) {
        self.join_shows();
        self.channels.copy_plain(to);
    }

    /// Who has each channel and each intensity after the offers so far, into `to`.
    pub fn copy_sources(&self, to: &mut Pages<[SourceTag; ADDRESSES]>) {
        self.channels.copy_sources(to);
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
        let (Some(fader), Some((coarse, fine))) = (self.fader(slot), self.channels.places(at))
        else {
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
        if let (Some((coarse, _)), Some(tag)) = (self.channels.places(at), SourceTag::of(slot)) {
            self.channels.add_picture(coarse, tag, by.into());
        }
    }

    /// The FX of the play in `slot` turns the colour wheel `at` to `word`, when the wheel still has
    /// the word of this play. Gives whether it has. `None` leaves the wheel as it is.
    pub fn turn(&mut self, slot: usize, at: Field, word: Option<u16>) -> bool {
        let (Some((coarse, fine)), Some(tag)) = (self.channels.places(at), SourceTag::of(slot))
        else {
            return false;
        };
        let own = self.channels.source_of(coarse) == Some(tag);
        if let Some(word) = word.filter(|_| own) {
            self.channels.put(coarse, fine, taken(word, fine));
        }
        own
    }

    /// Scales what the dimmer `at` has towards `dark`, its word for the intensity 0, by `by`, from 0
    /// to 1: the brightness of the colour of an FX on a light with a colour wheel.
    pub fn shade(&mut self, at: Field, dark: u16, by: f64) {
        let Some((coarse, fine)) = self.channels.places(at) else {
            return;
        };
        let now = self.channels.value_word(coarse, fine);
        let dark = taken(dark, fine);
        let word = f64::from(dark) + (f64::from(now) - f64::from(dark)) * by.clamp(0.0, 1.0);
        // a cast cuts the decimals, and the word is not below 0
        self.channels.put(coarse, fine, (word + 0.5) as u16);
    }

    /// `word` on `at` while no play and no value of the programmer has set it: the white of a light whose FX
    /// moves only its intensity.
    pub fn rest(&mut self, at: Field, word: u16) {
        if let Some((coarse, fine)) = self.channels.places(at) {
            self.channels.put_rest(coarse, fine, word);
        }
    }

    /// Whether the intensity `at` gives light after the offers so far.
    pub fn is_lit(&self, at: Field) -> bool {
        self.channels.places(at).is_some_and(|(at, fine)| {
            let word = self.channels.value_word(at, fine);
            word.abs_diff(self.channels.dark(at, fine)) > taken(u16::from(u8::MAX), fine)
        })
    }

    /// What the pictures of the play with the tag `tag` add to its word on `at`.
    fn picture_at(&self, at: Field, tag: SourceTag) -> InFade<i32> {
        let coarse = at.channels().0;
        coarse.map_or_else(InFade::default, |coarse| {
            self.channels.picture_of(coarse, tag)
        })
    }

    /// `word` on `at` from the grab at `entry`, as far as `fade` is while it fades in. A colour of a light that
    /// no dimmer carries follows the intensity that the plays gave the light. An intensity of the programmer
    /// is in `word` already.
    pub fn grab(&mut self, entry: GrabEntry, at: Field, word: u16, fade: Option<Fade>) {
        self.take_turn(None);
        let word = self.channels.lit_by_plays(at, word);
        self.offer(
            GRAB_ENTRIES + entry.index(),
            at,
            (word, InFade::default()),
            (fade, None),
        );
    }

    /// `word` on `at` from the FX of the programmer, with their pictures ([`Self::picture`]).
    pub fn programmer_fx(&mut self, at: Field, word: u16) {
        self.take_turn(None);
        let picture = SourceTag::of(PROGRAMMER_FX).map(|tag| self.picture_at(at, tag));
        let word = (word, picture.unwrap_or_default());
        self.offer(PROGRAMMER_FX, at, word, (None, None));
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

    /// The level of the fader of the play in `slot`, or of the show of a part: the crossfader and the
    /// volume of the deck do not change a take. The own level of a part comes with each of its offers.
    fn fader(&self, slot: usize) -> Option<u8> {
        match SongPart::at(slot) {
            Some(part) if part.of_take().is_some() => Some(u8::MAX),
            Some(part) => Some(*part.side.of(&self.levels)),
            None if slot == PROGRAMMER_FX => Some(u8::MAX),
            None => self.plays.at(slot).map(|play| play.level),
        }
    }

    /// Entry `by` of the source table, while it sounds.
    fn source(&self, by: usize) -> Option<MixSource> {
        if let Some(part) = SongPart::at(by) {
            let upper = self.lower.is_some_and(|lower| lower != part.side);
            return Some(MixSource::of_part(part, self.ranks.get(part), upper));
        }
        if by == PROGRAMMER_FX {
            return Some(MixSource {
                level: OfferLevel::Programmer,
                rank: 1,
                order: 0,
                side: None,
                upper: false,
            });
        }
        match by.checked_sub(GRAB_ENTRIES) {
            None => self.plays.at(by).and_then(MixSource::of_play),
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
        let entry = self.channels.source_of(at)?.entry()?;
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
        let Some((coarse, fine)) = self.channels.places(at) else {
            return;
        };
        let Some(mut before) = self.channels.now(coarse, fine) else {
            return;
        };
        let mut held = before.source.entry().and_then(|entry| self.source(entry));
        let channels = &mut *self.channels;
        let NowAt { flags, dark, .. } = before;
        // the upper show mixes alone where the higher light of the 2 shows wins
        if flags.highest()
            && held.is_some_and(|held| held.of_other_show(new))
            && let Some(aside) = &mut self.aside
            && channels.set_aside(aside, coarse, fine)
        {
            held = None;
            before = channels.now(coarse, fine).unwrap_or(before);
        }
        let now = before.value;
        let (over, fade) = match fade {
            Some(fade) if fade.is_over() => (Some(fade), None),
            fade => (None, fade),
        };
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
            if flags.intensity() && flags.fades() && !fades(plain) {
                return plain;
            }
            let by = step_at(word, by, fine);
            let by = match level {
                Some(level) if flags.intensity() && flags.fades() => scale_step(by, level),
                Some(_) | None => by,
            };
            moved(plain, by, self::taken(u16::MAX, fine))
        };
        // where `fade` starts on its way to `to`
        let start = |fade: Fade, to: u16| {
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
            if fades_between(from, to) { from } else { to }
        };
        // the ends of the fade of an intensity of a light that no dimmer carries. The colour of the light
        // reads them also when the fade is over
        let below = held.map(|_| now);
        let mut lights = (over.filter(|_| at.is_intensity() && fades(full))).map(|fade| Ends {
            below,
            from: if fade.from == FadeStart::Below {
                below
            } else {
                Some(start(fade, full))
            },
            to: Some(pictured(full, picture.to)),
        });
        // the values of this channel in its fade
        let mut way = None;
        let offered = match fade {
            Some(fade)
                if fades(if fade.to_below { now } else { full })
                    && (fade.fade_out.is_none()
                        || fades_between(now, if fade.to_below { now } else { full })) =>
            {
                let to = if fade.to_below { now } else { full };
                let from = start(fade, to);
                let (from_by, to_by) = fade.picture_ends(picture);
                let out = fade.fade_out.is_some();
                let reached = Fade {
                    fade_out: None,
                    ..fade
                };
                let (held, held_by) = if out {
                    let ends = Ends {
                        below: now,
                        from,
                        to,
                    };
                    (reached.word(ends), to_by)
                } else {
                    (from, from_by)
                };
                let to_at = pictured(to, to_by);
                // a Fade in that is complete has no dark end
                way = (out || fade.fade_in.part() < 1.0).then_some(Way {
                    from: pictured(from, from_by),
                    to: to_at,
                    held: pictured(held, held_by),
                    end: if out { now } else { to_at },
                    out,
                    arrives: fade.lacks_of_white().is_some(),
                    plain: [held, to],
                    // a cast cuts the decimals
                    done: (fade.fade_in.part() * f64::from(u16::MAX) + 0.5) as u16,
                    shows: None,
                    wide: None,
                });
                if at.is_intensity() {
                    let end = |is_below, word, by| {
                        let word = if is_below { below } else { Some(word) };
                        word.map(|word| pictured(word, by))
                    };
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
        // the values for Record are the values below a raw channel in its Fade: it leaves them
        let direct = (new.level != OfferLevel::Raw).then_some(false);
        let below_wide = (channels.way(coarse)).and_then(|way| Some(way.wide?[0]));
        channels.show(coarse, fine, (offered, plain), (tag, direct));
        if let Some(parts) = fade.and_then(|fade| fade.of_white(before.empty())) {
            channels.leaves(coarse, fine, parts);
            if let (Some(way), Some(fade)) = (&mut way, fade) {
                let below = below_wide.unwrap_or_else(|| wide(now, fine));
                let plain = fade.wide((below, word), fine, way.done);
                way.wide = Some([moved(plain, picture.now, u16::MAX), plain]);
            }
        }
        if let Some(way) = way {
            channels.fading(coarse, fine, way);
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

impl Channels {
    /// The channel of `at`, or the coarse and the fine channel of a pair, when the show has room for it.
    pub(crate) fn places(&self, at: Field) -> Option<(usize, Option<usize>)> {
        let (coarse, fine) = at.channels();
        coarse
            .filter(|coarse| self.has(*coarse, fine))
            .map(|coarse| (coarse, fine))
    }
}

/// `word` as a channel takes it: a byte takes its high byte, and a pair with the channel `fine`
/// the word.
pub(crate) fn taken(word: u16, fine: Option<usize>) -> u16 {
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
