//! Where a level goes: universes, addresses and the buffers that hold their levels.
//!
//! A client counts universes and addresses from 1. [`ChannelNumbers::check`] is the
//! only way to a [`Channel`], so inside the engine every channel exists.

use crate::mix::{Ends, InFade, part_way, taken};
use crate::pages::{INTENSITIES, LIGHTS_OF_PAGE, Pages, Rows};
use crate::{DimmerCurve, FadeStart, GrabEntry, Refusal};
use alloc::boxed::Box;
use alloc::{vec, vec::Vec};
use core::num::NonZeroU16;
use core::time::Duration;
use serde::{Deserialize, Serialize, Serializer};

/// Addresses in one universe.
pub const ADDRESSES: usize = 512;
/// The highest number of a universe: that of sACN. Art-Net has fewer.
pub const MAX_UNIVERSES: u16 = 63_999;

/// The universes that a number can name, from 1 up to this one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Universes(u16);

impl Universes {
    pub const ONE: Self = Self(1);
    /// The universes that the desk shows before the show uses more.
    pub const DEFAULT: Self = Self(8);
    /// Each universe that a protocol can address.
    pub const ALL: Self = Self(MAX_UNIVERSES);

    /// `None` outside 1 to [`MAX_UNIVERSES`].
    pub const fn new(count: u16) -> Option<Self> {
        if count >= 1 && count <= MAX_UNIVERSES {
            Some(Self(count))
        } else {
            None
        }
    }

    pub const fn count(self) -> u16 {
        self.0
    }
}

/// One channel of this engine: a universe and an address in it, both in range.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Channel {
    /// Counted from 0.
    universe: u16,
    /// Counted from 0.
    address: u16,
}

impl Channel {
    /// The set with only this channel, for its universe.
    fn alone(self) -> ChannelSet {
        let mut set = ChannelSet::NONE;
        set.put(usize::from(self.address), true);
        set
    }

    /// Where this channel is in the one channel space, counted from 0.
    pub const fn index(self) -> usize {
        self.universe as usize * ADDRESSES + self.address as usize
    }
}

/// The Master slot. The modifier slots say how much shows, one level each: Master, Blackout, then each
/// group master.
pub const MASTER: usize = 0;
/// The Blackout slot: 0 while Blackout is on, 255 while off.
pub const BLACKOUT: usize = 1;
/// The slot of the first group master (A 37).
pub const GROUP_MASTER: usize = 2;

/// Who set a channel's value this frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SourceTag(u32);

impl SourceTag {
    /// Nobody: the channel shows its rest, or a default the writers give it.
    pub const REST: Self = Self(0);
    /// A raw hold from the DMX screen.
    pub const RAW: Self = Self(1);

    /// Entry `entry` of the source table (`crate::mix`). `None` past it.
    pub const fn of(entry: usize) -> Option<Self> {
        if entry < crate::mix::ENTRIES {
            Some(Self(entry as u32 + 2))
        } else {
            None
        }
    }

    /// The entry of the source table this tag names; `None` for rest and a raw hold.
    pub const fn entry(self) -> Option<usize> {
        match self.0.checked_sub(2) {
            Some(entry) => Some(entry as usize),
            None => None,
        }
    }

    /// The tag of the grab at `entry`.
    pub const fn of_grab(entry: GrabEntry) -> Option<Self> {
        Self::of(crate::mix::GRAB_ENTRIES + entry.index())
    }

    /// Whether it names the programmer: one of its values, or a raw hold.
    pub fn is_programmer(self) -> bool {
        self == Self::RAW || self.is_grab()
    }

    /// Whether it names a grab: a value of the programmer.
    fn is_grab(self) -> bool {
        self.entry()
            .is_some_and(|entry| (crate::mix::GRAB_ENTRIES..crate::SOURCES).contains(&entry))
    }
}

/// A coarse byte and its fine byte: one 16-bit value, counted from 0 over the space.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pair {
    pub coarse: u32,
    pub fine: u32,
}

impl Pair {
    /// The pair that holds the intensity of light `light` (an index) in the Mixer, after
    /// the channels ([`INTENSITIES`]).
    pub const fn intensity(light: u32) -> Self {
        let coarse = INTENSITIES as u32 + 2 * light;
        Self {
            coarse,
            fine: coarse + 1,
        }
    }
}

/// Whether `at` is the index of an intensity, and not of a channel.
fn is_intensity(at: usize) -> bool {
    at >= INTENSITIES
}

/// Where an offer goes: one channel, or a coarse and fine pair as one 16-bit word.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Field {
    Byte(u32),
    Word(Pair),
}

impl Field {
    /// Its channel, the coarse channel of a pair, and the fine channel of a pair, counted
    /// from 0 over the space.
    pub fn channels(self) -> (Option<usize>, Option<usize>) {
        match self {
            Field::Byte(at) => (usize::try_from(at).ok(), None),
            Field::Word(pair) => (
                usize::try_from(pair.coarse).ok(),
                usize::try_from(pair.fine).ok(),
            ),
        }
    }

    /// Whether it holds the intensity of a light that no dimmer carries ([`Pair::intensity`]):
    /// a field is all in the channels or all in the intensities.
    pub fn is_intensity(self) -> bool {
        self.channels().0.is_some_and(is_intensity)
    }

    /// Takes its channels, both channels of a pair, from `sets`.
    pub fn take_from(self, sets: &mut Pages<ChannelSet>) {
        self.put(sets, false);
    }

    /// Puts its channels, both channels of a pair, into `sets`.
    pub fn put_in(self, sets: &mut Pages<ChannelSet>) {
        self.put(sets, true);
    }

    fn put(self, sets: &mut Pages<ChannelSet>, on: bool) {
        let (coarse, fine) = self.channels();
        for at in [coarse, fine].into_iter().flatten() {
            if let Some((set, at)) = sets.get_mut(at) {
                set.put(at, on);
            }
        }
    }

    /// The word of `part`, which is this field or one channel of its pair, when this field has
    /// `word`. A byte takes the high byte of its word.
    pub fn part(self, part: Field, word: u16) -> u16 {
        match (self, part) {
            (Field::Word(pair), Field::Byte(at)) => {
                let [high, low] = word.to_be_bytes();
                u16::from_be_bytes([if at == pair.fine { low } else { high }; 2])
            }
            _ => word,
        }
    }
}

/// The output at a press on Go or Back of a play (A 55): the channels that the play had
/// control of in the last frame, and the value of each
/// channel in that frame after the offers of the plays, before the intensity of a light
/// scales its colour ([`Dimmed`]), limits, raw holds and modifiers. It also has the intensities of the
/// lights that no dimmer carries. The next cue of the
/// play fades from there. It has only the pages that its play can change, in order, so the memory of many
/// small plays does not grow with the patch.
///
/// In a play with cue stacks beside each other it also has the part of each FX that showed on a channel
/// ([`Self::part`]).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct AtPress {
    rows: Vec<PressRow>,
    parts: Parts,
    /// Not each FX showed completely.
    has_parts: bool,
}

/// The part of each FX that showed on a channel. The FX of a channel are a list, so a channel can have any number of
/// them.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct Parts {
    /// The first one of each channel in `all`, plus 1, on the same pages as the values. Empty for a play in which
    /// each FX shows completely.
    first: Vec<[u32; ADDRESSES]>,
    /// It has the memory for each FX of the plan on each of its channels ([`AtPress::new`]).
    all: Vec<PartAt>,
}

/// The FX at a place ([`crate::FxNow::place`]), and how much of it showed on a channel, of `u16::MAX` for the part that
/// the FX had.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct PartAt {
    /// The channel, the coarse one of a pair.
    at: u32,
    place: u32,
    /// The next one of the channel in [`Parts::all`], plus 1.
    next: u32,
    part: u32,
}

impl Parts {
    /// The places in `all` of the channel `at`, which is on the page `page`.
    fn of(&self, page: Option<usize>, at: usize) -> impl Iterator<Item = usize> + '_ {
        let first = page.and_then(|page| self.first.get(page)?.get(at % ADDRESSES));
        let place = |next: u32| (next as usize).checked_sub(1);
        core::iter::successors(first.and_then(|first| place(*first)), move |own| {
            place(self.all.get(*own)?.next)
        })
    }

    /// Keeps those for which `stays` holds, and makes the lists again. `page` gives the page of a channel.
    fn keep(&mut self, stays: impl Fn(&PartAt) -> bool, page: impl Fn(usize) -> Option<usize>) {
        let Self { first, all } = self;
        all.retain(stays);
        first.fill([0; ADDRESSES]);
        for (own, number) in all.iter_mut().zip(1..) {
            let at = own.at as usize;
            let first = page(at).and_then(|page| first.get_mut(page)?.get_mut(at % ADDRESSES));
            own.next = first.map_or(0, |first| core::mem::replace(first, number));
        }
    }
}

/// A page of [`AtPress`], by its number ([`press_page`]). `direct` is as in [`Channels::hold_direct`].
#[derive(Clone, Debug, PartialEq, Eq)]
struct PressRow {
    page: usize,
    controlled: ChannelSet,
    direct: ChannelSet,
    /// The channels whose value only opens a light for an FX.
    opened: ChannelSet,
    values: Levels,
}

impl PressRow {
    const fn none(page: usize) -> Self {
        Self {
            page,
            controlled: ChannelSet::NONE,
            direct: ChannelSet::NONE,
            opened: ChannelSet::NONE,
            values: Levels::ZERO,
        }
    }
}

/// The number of the page of [`AtPress`] that has the channel or the intensity `at`.
pub const fn press_page(at: usize) -> usize {
    at / ADDRESSES
}

impl AtPress {
    /// Nothing pressed, with room for `pages`, which are in order ([`press_page`]), and for `parts` parts of FX: 1 for
    /// each FX on each of its channels.
    pub fn new(pages: &[usize], parts: usize) -> Self {
        let with_parts = if parts > 0 { pages.len() } else { 0 };
        Self {
            rows: pages.iter().copied().map(PressRow::none).collect(),
            parts: Parts {
                first: vec![[0; ADDRESSES]; with_parts],
                all: Vec::with_capacity(parts),
            },
            has_parts: false,
        }
    }

    /// Goes on in the memory of `room`, which has each page of this one too, and leaves its own there.
    /// Allocates nothing and frees nothing.
    pub fn take_room(&mut self, room: &mut Self) {
        room.has_parts = self.has_parts;
        for (at, own) in self.rows.iter().enumerate() {
            let Some(to) = room.place(own.page) else {
                continue;
            };
            if let Some(row) = room.rows.get_mut(to) {
                row.clone_from(own);
            }
            if let (Some(to), Some(own)) = (room.parts.first.get_mut(to), self.parts.first.get(at))
            {
                *to = *own;
            }
        }
        let most = room.parts.all.capacity();
        room.parts.all.clear();
        (room.parts.all).extend(self.parts.all.iter().take(most));
        core::mem::swap(self, room);
    }

    fn place(&self, page: usize) -> Option<usize> {
        self.rows.binary_search_by_key(&page, |row| row.page).ok()
    }

    fn row(&self, page: usize) -> Option<&PressRow> {
        self.rows.get(self.place(page)?)
    }

    fn row_mut(&mut self, page: usize) -> Option<&mut PressRow> {
        let at = self.place(page)?;
        self.rows.get_mut(at)
    }

    /// The places in [`Parts::all`] of the FX on the channel `at`.
    fn parts_at(&self, at: usize) -> impl Iterator<Item = usize> + '_ {
        self.parts.of(self.place(press_page(at)), at)
    }

    /// The part of the FX at `place` ([`crate::FxNow::place`]) that showed on `field`: 1 is the part that the FX had.
    pub fn part(&self, field: Field, place: usize) -> f64 {
        if !self.has_parts {
            return 1.0;
        }
        let parts = field.channels().0.into_iter();
        let mut parts = parts.flat_map(|at| self.parts_at(at));
        let own = parts.find_map(|own| {
            let own = self.parts.all.get(own)?;
            (own.place as usize == place).then_some(own.part)
        });
        f64::from(own.unwrap_or(0)) / f64::from(u16::MAX)
    }

    /// Whether not each FX showed completely.
    pub const fn has_parts(&self) -> bool {
        self.has_parts
    }

    /// The press takes the parts of the FX next ([`Self::set_part`]), or with no `has_parts` each FX shows
    /// completely. Of the press before, only the parts of the FX stay that still `goes_on` from it, by its place.
    pub fn start_parts(&mut self, has_parts: bool, goes_on: impl Fn(usize) -> bool) {
        let had = core::mem::replace(
            &mut self.has_parts,
            has_parts && !self.parts.first.is_empty(),
        );
        if has_parts {
            self.keep_parts(|own| had && goes_on(own.place as usize));
        }
    }

    fn keep_parts(&mut self, stays: impl Fn(&PartAt) -> bool) {
        let Self { rows, parts, .. } = self;
        let page = |at| rows.binary_search_by_key(&press_page(at), |row| row.page);
        parts.keep(stays, |at| page(at).ok());
    }

    /// The FX at `place` shows with `part` on `field` ([`Self::part`]): more than 1 on a colour that shows more of its
    /// Fade in than the FX has ([`Channels::shown`]). Allocates nothing.
    pub fn set_part(&mut self, field: Field, place: usize, part: f64) {
        let (Some(at), Ok(place)) = (field.channels().0, u32::try_from(place)) else {
            return;
        };
        // a cast cuts the decimals
        let whole = f64::from(u16::MAX);
        let part = (part.clamp(0.0, whole) * whole + 0.5) as u32;
        let is_own = |own: &usize| (self.parts.all.get(*own)).is_some_and(|own| own.place == place);
        let own = self.parts_at(at).find(is_own);
        if let Some(own) = own.and_then(|own| self.parts.all.get_mut(own)) {
            own.part = part;
            return;
        }
        let page = self.place(press_page(at));
        let Parts { first, all } = &mut self.parts;
        let first = page.and_then(|page| first.get_mut(page)?.get_mut(at % ADDRESSES));
        if let (Some(first), Ok(at), Ok(number)) =
            (first, u32::try_from(at), u32::try_from(all.len() + 1))
            && part != 0
            && all.len() < all.capacity()
        {
            let next = core::mem::replace(first, number);
            all.push(PartAt {
                at,
                place,
                next,
                part,
            });
        }
    }

    /// The output now for entry `entry` of the source table: the channels that it won in
    /// the last frame of `channels`, and `mixed`, the values of that frame after the offers
    /// of the plays. What only opens a light for an FX stays until [`Self::set_opened`] says something else.
    pub fn take(&mut self, entry: usize, channels: &Channels, mixed: &Pages<Levels>) {
        let tag = SourceTag::of(entry);
        for row in &mut self.rows {
            let first = row.page * ADDRESSES;
            *row = PressRow {
                opened: row.opened,
                ..PressRow::none(row.page)
            };
            if let Some((page, _)) = channels.pages.get(first) {
                for (address, source) in page.source.iter().enumerate() {
                    if Some(*source) == tag {
                        row.controlled.put(address, true);
                    }
                }
                row.direct = page.direct;
            }
            if let Some((mixed, _)) = mixed.get(first) {
                row.values = *mixed;
            }
        }
    }

    /// Whether the value of `field` at the press only `opens` a light for an FX.
    pub fn set_opened(&mut self, field: Field, opens: bool) {
        let (coarse, fine) = field.channels();
        for at in [coarse, fine].into_iter().flatten() {
            if let Some(row) = self.row_mut(press_page(at)) {
                row.opened.put(at % ADDRESSES, opens);
            }
        }
    }

    /// [`Self::set_opened`].
    pub fn is_opened(&self, field: Field) -> bool {
        let (coarse, _) = field.channels();
        coarse.is_some_and(|at| self.at(at).0[2])
    }

    /// A Move took each field of `moves` from its old field to its new field: the control
    /// and the value of each old channel go to the new channel, and the old channel has
    /// none, so the next cue of the play fades on from the value at the old channels. The new
    /// channels keep nothing of a light that stood there before. `room` has the pages of this one and those
    /// of the new channels: this goes on there, and leaves its own memory in it.
    pub fn follow(&mut self, moves: impl Iterator<Item = (Field, Field)> + Clone, room: &mut Self) {
        self.take_room(room);
        let before = room;
        for (from, to) in channel_pairs(moves.clone()) {
            self.put(from, ([false; 3], 0));
            for at in [from, to] {
                for own in before.parts_at(at) {
                    if let Some(own) = self.parts.all.get_mut(own) {
                        own.part = 0;
                    }
                }
            }
        }
        for (from, to) in channel_pairs(moves) {
            self.put(to, before.at(from));
            for at in before.parts_at(from) {
                if let (Some(own), Some(was), Ok(to)) = (
                    self.parts.all.get_mut(at),
                    before.parts.all.get(at),
                    u32::try_from(to),
                ) {
                    *own = PartAt { at: to, ..*was };
                }
            }
        }
        if !self.parts.first.is_empty() {
            self.keep_parts(|own| own.part != 0);
        }
    }

    /// Whether the play had control of channel `at` (counted from 0 over the space), whether it
    /// had a value at the output ([`Channels::is_direct`]), whether this value only opens a light for an FX, and
    /// its value at the press.
    fn at(&self, at: usize) -> ([bool; 3], u8) {
        self.row(press_page(at)).map_or(([false; 3], 0), |row| {
            let at = at % ADDRESSES;
            let value = row.values.0.get(at).copied().unwrap_or(0);
            let sets = [&row.controlled, &row.direct, &row.opened];
            (sets.map(|set| set.has(at)), value)
        })
    }

    fn put(&mut self, at: usize, ([controlled, direct, opened], value): ([bool; 3], u8)) {
        if let Some(row) = self.row_mut(press_page(at)) {
            let at = at % ADDRESSES;
            row.controlled.put(at, controlled);
            row.direct.put(at, direct);
            row.opened.put(at, opened);
            if let Some(slot) = row.values.0.get_mut(at) {
                *slot = value;
            }
        }
    }

    /// Puts the channels that the play had control of into `sets`.
    pub fn controlled(&self, sets: &mut Pages<ChannelSet>) {
        for (_, set) in sets.iter_mut() {
            *set = ChannelSet::NONE;
        }
        for row in &self.rows {
            if let Some((set, _)) = sets.get_mut(row.page * ADDRESSES) {
                *set = row.controlled;
            }
        }
    }

    /// The value of `field` at the press as the channel has it, a byte or the word of a
    /// pair, when the play had control of its channel.
    pub fn word(&self, field: Field) -> Option<u16> {
        self.held(field).map(|(word, _)| word)
    }

    /// [`Self::word`], and whether it was a value at the output.
    fn held(&self, field: Field) -> Option<(u16, bool)> {
        let (coarse, fine) = field.channels();
        let ([controlled, direct, _], high) = self.at(coarse?);
        if !controlled {
            return None;
        }
        let word = match field {
            Field::Byte(_) => u16::from(high),
            Field::Word(_) => u16::from_be_bytes([high, self.at(fine?).1]),
        };
        Some((word, direct))
    }

    /// Where the Fade in of the next cue of the play starts on `field`: the value at the press
    /// when the play had control of its channel, else the value below.
    pub fn start(&self, field: Field) -> FadeStart {
        match self.held(field) {
            Some((word, true)) => FadeStart::OutputDirect(word),
            Some((word, false)) => FadeStart::Output(word),
            None => FadeStart::Below,
        }
    }
}

/// The channels of each moved field, from its old channel to its new channel: the coarse
/// channels, then the fine channels of a pair.
fn channel_pairs(
    moves: impl Iterator<Item = (Field, Field)>,
) -> impl Iterator<Item = (usize, usize)> {
    moves.flat_map(|(from, to)| {
        let ((from_coarse, from_fine), (to_coarse, to_fine)) = (from.channels(), to.channels());
        [(from_coarse, to_coarse), (from_fine, to_fine)]
            .into_iter()
            .filter_map(|(from, to)| Some((from?, to?)))
    })
}

/// The output at the start of the grabs with a Fade (A 64): for each channel, the grab
/// that started on it last with a Fade, and the value of the channel in the frame before
/// that start, after the offers, before limits, raw holds and modifiers. The fade channels
/// of the grab fade from there.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct GrabStarts(Pages<[Option<(GrabEntry, u8)>; ADDRESSES]>);

impl GrabStarts {
    /// No grab started, with room for `rows` but not for those in `had`.
    pub fn new(rows: &Rows, had: &Rows) -> Self {
        Self(Pages::new(rows, had, || [None; ADDRESSES]))
    }

    /// [`Pages::take_room`].
    pub fn take_room(&mut self, room: &mut Self) {
        self.0.take_room(&mut room.0);
    }

    /// The grab at `entry` starts on `field`: the channels of `field` keep their values in
    /// `mixed`, the values of the last frame after the offers.
    pub fn take(&mut self, entry: GrabEntry, field: Field, mixed: &Pages<Levels>) {
        let (coarse, fine) = field.channels();
        for at in [coarse, fine].into_iter().flatten() {
            if let Some((row, place)) = self.0.get_mut(at)
                && let Some(start) = row.get_mut(place)
            {
                *start = Some((entry, mixed.byte(at)));
            }
        }
    }

    /// The value of `field` at the start of the grab at `entry` as the channel has it, a
    /// byte or the word of a pair, when that grab started on it last.
    pub fn word(&self, entry: GrabEntry, field: Field) -> Option<u16> {
        let at = |at: usize| {
            let (row, at) = self.0.get(at)?;
            let (by, value) = (*row.get(at)?)?;
            (by == entry).then_some(value)
        };
        let (coarse, fine) = field.channels();
        let coarse = at(coarse?)?;
        match field {
            Field::Byte(_) => Some(u16::from(coarse)),
            Field::Word(_) => Some(u16::from_be_bytes([coarse, at(fine?)?])),
        }
    }
}

/// A field that goes out from `low` to `high`, both included: a pan or tilt in the limits
/// of its fixture (Q11). One channel takes their high bytes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limited {
    pub field: Field,
    pub low: u16,
    pub high: u16,
}

/// Whether a channel follows Master and Blackout, one bit each. [`Followers`] has its group masters.
/// From the fixture's file (the Rig's rules). A channel that nobody patched follows Blackout only (#5.R4).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Follows(pub(crate) u8);

impl Follows {
    pub const NONE: Self = Self(0);
    pub const MASTER: Self = Self::slot(MASTER);
    pub const BLACKOUT: Self = Self::slot(BLACKOUT);

    /// The bit of `slot`.
    const fn slot(slot: usize) -> Self {
        Self(1 << slot)
    }

    /// These slots and `other`'s.
    #[must_use]
    pub const fn with(self, other: Self) -> Self {
        Self(self.0 | other.0)
    }

    /// These slots without `other`'s.
    #[must_use]
    pub const fn without(self, other: Self) -> Self {
        Self(self.0 & !other.0)
    }

    /// Whether every slot of `other` is followed.
    #[must_use]
    pub const fn has(self, other: Self) -> bool {
        self.0 & other.0 == other.0
    }

    /// The byte of the channel: one bit per slot.
    #[must_use]
    pub const fn bits(self) -> u8 {
        self.0
    }
}

/// How a channel moves: bit 0 fades (else jumps), bit 1 highest wins (else latest),
/// bit 2 is one byte of a 16-bit pair, bit 3 carries the intensity of its light: the
/// fader of a cue stack scales it (A 45). Bits 4 to 7 are zero. After the bits, the lowest and
/// the highest value of each band that fades: a value outside them, such as a strobe on the channel
/// of a dimmer, jumps and stays as set until its level is 0. From one band to another it jumps too,
/// as from a strobe to a pulse.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Flags(u8, Bands);

/// The lowest and the highest value of each band. The ones after the last band are [`NO_BAND`].
type Bands = [[u8; 2]; Flags::BANDS];

/// A band with no value.
const NO_BAND: [u8; 2] = [u8::MAX, 0];

impl Flags {
    /// The most bands of a channel: a strobe, a pulse and 2 ramps, each also at random.
    pub const BANDS: usize = 8;
    /// Jumps, latest wins, no pair.
    pub const NONE: Self = Self::bit(0);
    pub const FADE: Self = Self::bit(1);
    pub const HIGHEST: Self = Self::bit(1 << 1);
    pub const PAIR: Self = Self::bit(1 << 2);
    pub const INTENSITY: Self = Self::bit(1 << 3);

    const fn bit(bit: u8) -> Self {
        let mut bands = [NO_BAND; Self::BANDS];
        bands[0] = [0, u8::MAX];
        Self(bit, bands)
    }

    /// These flags and `other`'s, with the bands of these.
    #[must_use]
    pub const fn with(self, other: Self) -> Self {
        Self(self.0 | other.0, self.1)
    }

    /// These flags where only the values in the first [`Self::BANDS`] of `bands` fade.
    #[must_use]
    pub fn within(self, bands: impl IntoIterator<Item = [u8; 2]>) -> Self {
        let mut all = [NO_BAND; Self::BANDS];
        for (place, band) in all.iter_mut().zip(bands) {
            *place = band;
        }
        Self(self.0, all)
    }

    /// Whether it fades between values, else jumps.
    pub const fn fades(self) -> bool {
        self.0 & Self::FADE.0 != 0
    }

    /// Whether the value `word` fades and follows a level, else it jumps: a byte, or with `wide`
    /// the word of a pair, whose coarse byte says it.
    pub fn fades_at(self, word: u16, wide: bool) -> bool {
        self.fades_between([word; 2], wide)
    }

    /// Whether it fades from the first of `words` to the second one: 1 band has both.
    pub fn fades_between(self, words: [u16; 2], wide: bool) -> bool {
        let bytes = words.map(|word| {
            let [high, low] = word.to_be_bytes();
            if wide { high } else { low }
        });
        let has = |[low, high]: &[u8; 2]| bytes.iter().all(|byte| (low..=high).contains(&byte));
        self.fades() && self.1.iter().any(has)
    }

    pub(crate) const fn highest(self) -> bool {
        self.0 & Self::HIGHEST.0 != 0
    }

    pub(crate) const fn intensity(self) -> bool {
        self.0 & Self::INTENSITY.0 != 0
    }
}

/// One patched channel as its fixture's file says (the Rig's lowering): what shows when
/// nothing plays, where a modifier at 0 takes it, how it moves, which modifiers it
/// follows. Every channel that nobody patched rests at 0, has dark 0, jumps, and follows
/// Blackout only.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Configured {
    /// The channel, counted from 0 over the whole space.
    pub at: u32,
    pub rest: u8,
    pub dark: u8,
    pub flags: Flags,
    pub follows: Follows,
}

impl Configured {
    /// What the channel sends when nothing plays and Blackout is on.
    pub const fn rest_in_blackout(self) -> u8 {
        if self.follows.has(Follows::BLACKOUT) {
            self.dark
        } else {
            self.rest
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Scale {
    Full,
    Dark,
    Part { product: i128, whole: i128 },
}

/// The followers of the same group masters, a pair as one word.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Followers {
    /// The modifier slots of the group masters.
    pub masters: Vec<usize>,
    /// In channel order.
    pub fields: Vec<Field>,
}

/// How far `levels` together move a value to its dark: exact for up to 12 levels below full. With more, the
/// error is much smaller than 1 step of a word, and [`scale()`] has room for the word.
fn scale_of(levels: impl Iterator<Item = u8>) -> Scale {
    const HALF: i128 = 255_i128.pow(6);
    let (mut product, mut whole) = (1_i128, 1_i128);
    for level in levels.filter(|level| *level < u8::MAX) {
        if whole == HALF * HALF {
            whole = HALF;
            // a value that jumps goes to its dark only at a level of 0
            product = (product / HALF).max(i128::from(product > 0));
        }
        product *= i128::from(level);
        whole *= 255;
    }
    match product {
        0 => Scale::Dark,
        _ if product == whole => Scale::Full,
        _ => Scale::Part { product, whole },
    }
}

/// The scale of the level of a play times the level of its item, each from 0 to 255, 255
/// full.
pub(crate) fn level_scale(play: u8, item: u8) -> Scale {
    match (play, item) {
        (0, _) | (_, 0) => Scale::Dark,
        (u8::MAX, u8::MAX) => Scale::Full,
        _ => Scale::Part {
            product: i128::from(play) * i128::from(item),
            whole: 255 * 255,
        },
    }
}

/// The scale of a 16-bit intensity, `u16::MAX` full.
pub(crate) fn intensity_scale(intensity: u16) -> Scale {
    match intensity {
        0 => Scale::Dark,
        u16::MAX => Scale::Full,
        _ => Scale::Part {
            product: i128::from(intensity),
            whole: i128::from(u16::MAX),
        },
    }
}

/// `intensity` through the dimmer curve `curve`, times the maximum intensity `maximum` in
/// percent, rounded to the nearest: Square law gives the square, so 50% gives 25% (A 12).
pub fn dimmed(intensity: u16, curve: DimmerCurve, maximum: u8) -> u16 {
    let curved = match curve {
        DimmerCurve::Linear => intensity,
        DimmerCurve::SquareLaw => scale(intensity, 0, true, intensity_scale(intensity)),
    };
    let most = Scale::Part {
        product: i128::from(maximum),
        whole: 100,
    };
    scale(curved, 0, true, most)
}

/// A byte, or a pair's word, moved toward `dark` by `scale`, with one rounding at the end
/// (half away from `dark`). A jump channel moves all or nothing.
pub(crate) fn scale(value: u16, dark: u16, fades: bool, scale: Scale) -> u16 {
    match scale {
        Scale::Full => value,
        Scale::Dark => dark,
        Scale::Part { .. } if !fades => value,
        Scale::Part { product, whole } => {
            let distance = i64::from(value) - i64::from(dark);
            // a division in 64 bits takes much less time, and the scale of 1 cue stack is always small
            if let (Ok(product), Ok(whole)) = (i32::try_from(product), i32::try_from(whole)) {
                let (distance, whole) = (distance * i64::from(product), i64::from(whole));
                let moved = (2 * distance.abs() + whole) / (2 * whole);
                return u16::try_from(i64::from(dark) + distance.signum() * moved).unwrap_or(dark);
            }
            let distance = i128::from(distance) * product;
            let moved = (2 * distance.abs() + whole) / (2 * whole);
            u16::try_from(i128::from(dark) + distance.signum() * moved).unwrap_or(dark)
        }
    }
}

/// Every channel of the universes that the show uses and each intensity ([`INTENSITIES`]), on
/// pages. The frame writes the values and who set them, and the patch the others (owner decision q1,
/// `docs/design/channel-model.md`).
///
/// A frame visits only the patched channels and the raw holds, so its work follows the
/// rig, not the size of the space: a channel nobody patched or holds stays at its rest, 0,
/// which is also its dark.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Channels {
    pages: Pages<Page>,
    /// What only the intensities have.
    lights: Pages<LightPage>,
    /// Whether there was a raw hold in the last frame: most frames have none.
    raw: bool,
}

/// What a field has at a moment of the frame ([`Channels::now`]).
#[derive(Clone, Copy, Debug)]
pub(crate) struct NowAt {
    pub value: u16,
    pub dark: u16,
    pub source: SourceTag,
    pub flags: Flags,
    /// How far it is on its way to nothing ([`Page::leaving`]).
    pub leaving: u16,
}

impl NowAt {
    /// How much of it has nothing below, in 65535.
    pub(crate) const fn empty(&self) -> u16 {
        match self.source {
            SourceTag::REST => u16::MAX,
            _ => self.leaving,
        }
    }
}

/// The values of a channel in its fade, in this frame ([`Channels::whiten`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Way {
    /// At the start of the Fade in.
    pub from: u16,
    /// At the end of the Fade in.
    pub to: u16,
    /// Where it stays while only the intensity fades to dark: at `from`, and in a Fade out at the value that
    /// its Fade in reached.
    pub held: u16,
    /// Where the fade ends: `to`, and in a Fade out the value below.
    pub end: u16,
    /// Whether this is a Fade out.
    pub out: bool,
    /// Whether this is a Fade in from the value below, which a colour with nothing below fades from white.
    pub arrives: bool,
    /// `held` and `to` without the pictures of the scripts.
    pub plain: [u16; 2],
    /// How far the Fade in is, in 65535.
    pub done: u16,
    /// The end of the Fade in that the colour of a light shows while its intensity comes from dark or goes to dark:
    /// `held`, or `to`. `None` where it shows its part of the way.
    pub shows: Option<FadeEnd>,
    /// For a channel on its way to or from nothing: its value and the value with no picture, each in 16 bits, also
    /// for a byte. Its light adds a white to them, and only the sum is cut to a byte.
    pub wide: Option<[u16; 2]>,
}

/// An end of a Fade in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FadeEnd {
    Start,
    Done,
}

/// The channels of a universe, or the intensities of some lights.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Page {
    /// The byte that goes out.
    value: Levels,
    /// `value` without the pictures of the scripts (FX-LAYERS).
    plain: Levels,
    source: [SourceTag; ADDRESSES],
    /// What shows when nothing plays: 0 for an intensity.
    rest: Levels,
    /// Where a follower goes when its modifiers are at 0: 0 for an intensity.
    dark: Levels,
    flags: [Flags; ADDRESSES],
    follows: [Follows; ADDRESSES],
    /// What the pictures of the scripts of a play add to its word on a field, in 16 bits, at the
    /// coarse channel of the field, and the play.
    pictures: [(SourceTag, InFade<i32>); ADDRESSES],
    /// The light (an index) of a colour channel that its intensity scales ([`Dimmed`]),
    /// else [`NO_LIGHT`].
    light: [u32; ADDRESSES],
    /// The level of the play that holds such a colour channel in this frame, and the level
    /// of its item: they scale the colour of a light with no intensity.
    levels: [[u8; 2]; ADDRESSES],
    /// The channels that a play holds in this frame with a channel value of its cue, or in a
    /// fade of a colour from or to one (PROGRAMMER-CHANNELS). Such a channel has its value at
    /// the output: the intensity of a cue does not scale it.
    direct: ChannelSet,
    /// The channels a raw hold set in the last frame: the next frame starts them at rest.
    raw: ChannelSet,
    /// How far a channel is in this frame in a fade to nothing, in 65535: its source lets go of it and no
    /// other one is below ([`Channels::whiten`]). 0 for every other channel. Then the same at the start of the fade.
    leaving: [[u16; 2]; ADDRESSES],
    /// The fade of a channel in this frame, `None` for one that does not fade.
    ways: [Option<Way>; ADDRESSES],
}

impl Page {
    /// Every channel has rest 0, dark 0, jumping, no owner, and follows Blackout only.
    /// Under Blackout, a raw hold on a channel that no light uses goes dark.
    const NEW: Self = Self {
        value: Levels::ZERO,
        plain: Levels::ZERO,
        source: [SourceTag::REST; ADDRESSES],
        rest: Levels::ZERO,
        dark: Levels::ZERO,
        flags: [Flags::NONE; ADDRESSES],
        follows: [Follows::BLACKOUT; ADDRESSES],
        pictures: [(SourceTag::REST, InFade { now: 0, to: 0 }); ADDRESSES],
        light: [NO_LIGHT; ADDRESSES],
        levels: [[u8::MAX; 2]; ADDRESSES],
        direct: ChannelSet::NONE,
        raw: ChannelSet::NONE,
        leaving: [[0; 2]; ADDRESSES],
        ways: [None; ADDRESSES],
    };

    /// The bytes that go out.
    pub const fn values(&self) -> &Levels {
        &self.value
    }

    /// Who set each channel in this frame.
    pub const fn sources(&self) -> &[SourceTag; ADDRESSES] {
        &self.source
    }

    /// The channels that a play holds with a channel value of its cue in this frame, or in a
    /// fade of a colour from or to one.
    pub const fn direct(&self) -> &ChannelSet {
        &self.direct
    }
}

/// What the Mixer has for the lights of a page of intensities.
#[derive(Clone, Debug, PartialEq, Eq)]
struct LightPage {
    /// The dimmer curve and the maximum intensity, in percent, of the fixture of each light with
    /// a colour channel that its intensity scales.
    dimming: [(DimmerCurve, u8); LIGHTS_OF_PAGE],
    /// The fade of the intensity of each light that no dimmer carries, of the play that holds
    /// this intensity in this frame.
    fades: [LightEnds; LIGHTS_OF_PAGE],
}

impl LightPage {
    const NEW: Self = Self {
        dimming: [(DimmerCurve::Linear, 100); LIGHTS_OF_PAGE],
        fades: [NO_ENDS; LIGHTS_OF_PAGE],
    };
}

/// What the lower of the 2 shows of the decks has on the fields with the highest offer that the upper
/// show offers on too (DECK-SHOWS). The upper show mixes alone on them, from their rest, and
/// [`Channels::join_shows`] then keeps the higher light. Its memory has a place for each field with the
/// highest offer.
#[derive(Debug, Default)]
pub struct Aside(Vec<AsideField>);

impl Aside {
    /// Room for `fields` fields.
    pub fn new(fields: usize) -> Self {
        Self(Vec::with_capacity(fields))
    }
}

/// One field of [`Aside`].
#[derive(Clone, Copy, Debug)]
struct AsideField {
    coarse: usize,
    fine: Option<usize>,
    value: u16,
    plain: u16,
    source: SourceTag,
    /// It has a value at the output ([`Channels::is_direct`]).
    direct: bool,
    /// Its fade, when it is the intensity of a light.
    fade: LightEnds,
}

/// The ends of the fade of an intensity, in 6 bytes. The intensity 0 is 1 of 65535 here ([`end`]): both
/// give the same byte.
type LightEnds = Ends<Option<NonZeroU16>>;

/// `word` as an end in [`LightEnds`].
fn end(word: Option<u16>) -> Option<NonZeroU16> {
    word.map(|word| NonZeroU16::new(word).unwrap_or(NonZeroU16::MIN))
}

/// No fade of an intensity.
const NO_ENDS: LightEnds = Ends {
    below: None,
    from: None,
    to: None,
};

/// A channel that the intensity of no light scales.
const NO_LIGHT: u32 = u32::MAX;

/// A colour channel, or a pair, of a light that no dimmer carries: after the offers of the
/// plays, the intensity that the Mixer mixed for the light ([`Pair::intensity`]) scales it
/// toward its dark, through the dimmer curve and the maximum intensity of its fixture
/// (A 12). A light with no intensity keeps its colour as it is (A 19).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Dimmed {
    /// The light, an index.
    pub light: u32,
    pub colour: Field,
    pub curve: DimmerCurve,
    pub maximum: u8,
}

/// A light that is black with no colour, with 1 intensity that it shows. With this intensity, and no source on any of
/// `colours`, each of them has its word: the light is white.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct White {
    /// A dimmer, or the pair of the intensity of a light that no dimmer carries.
    pub intensity: Field,
    /// The channels of a colour, each with its word for white, or with none when it only counts as a colour.
    pub colours: Box<[(Field, Option<u16>)]>,
}

/// The step `by` of an intensity that follows `scale`, as [`scale()`] moves it.
pub(crate) fn scale_step(by: i32, scale: Scale) -> i32 {
    match scale {
        Scale::Full => by,
        Scale::Dark => 0,
        Scale::Part { product, whole } => {
            let distance = i128::from(by) * product;
            let moved = (2 * distance.abs() + whole) / (2 * whole);
            i32::try_from(distance.signum() * moved).unwrap_or(by)
        }
    }
}

impl Channels {
    /// Every channel at rest, with room for `rows` but not for those in `had`.
    pub fn new(rows: &Rows, had: &Rows) -> Self {
        let lights = |rows: &Rows| rows.only_lights();
        Self {
            pages: Pages::new(rows, had, || Page::NEW),
            lights: Pages::new(&lights(rows), &lights(had), || LightPage::NEW),
            raw: false,
        }
    }

    /// [`Pages::take_room`].
    pub fn take_room(&mut self, room: &mut Self) {
        self.pages.take_room(&mut room.pages);
        self.lights.take_room(&mut room.lights);
    }

    /// Each universe that the show uses, counted from 0, with its channels.
    pub fn universes(&self) -> impl Iterator<Item = (usize, &Page)> {
        self.pages.universes()
    }

    /// The page of the universe `universe`, counted from 0. `None` when the show does not use it.
    pub fn universe(&self, universe: usize) -> Option<&Page> {
        self.pages.universe(universe)
    }

    /// The bytes of the universe `universe`, counted from 0. `None` when the show does not use it.
    pub fn values(&self, universe: usize) -> Option<&Levels> {
        self.pages.universe(universe).map(Page::values)
    }

    /// The bytes of each page, into `to`.
    pub fn copy_values(&self, to: &mut Pages<Levels>) {
        to.each_with(&self.pages, |to, page| *to = page.value);
    }

    /// The channels that a play holds with a channel value of its cue ([`Self::hold_direct`]).
    pub fn direct(&self) -> impl Iterator<Item = (usize, &ChannelSet)> {
        let pages = self.pages.universes();
        pages.map(|(universe, page)| (universe, &page.direct))
    }

    /// The bytes of each page without the pictures of the scripts, into `to`.
    pub(crate) fn copy_plain(&self, to: &mut Pages<Levels>) {
        to.each_with(&self.pages, |to, page| *to = page.plain);
    }

    /// Who set each channel and each intensity in this frame, into `to`.
    pub fn copy_sources(&self, to: &mut Pages<[SourceTag; ADDRESSES]>) {
        to.each_with(&self.pages, |to, page| *to = page.source);
    }

    /// Who set `at` this frame, counted from 0 over the space: also an intensity
    /// ([`Pair::intensity`]).
    pub(crate) fn source_of(&self, at: usize) -> Option<SourceTag> {
        let (page, at) = self.pages.get(at)?;
        page.source.get(at).copied()
    }

    /// `word` on the channels of a field that nobody set yet in this frame. The next offer takes its place.
    pub(crate) fn put_rest(&mut self, coarse: usize, fine: Option<usize>, word: u16) {
        if self.source_of(coarse) != Some(SourceTag::REST) {
            return;
        }
        self.put(coarse, fine, word);
        for at in [Some(coarse), fine].into_iter().flatten() {
            if let Some((page, at)) = self.pages.get_mut(at)
                && let (Some(plain), Some(value)) = (page.plain.0.get_mut(at), page.value.0.get(at))
            {
                *plain = *value;
            }
        }
    }

    /// Who set `at` this frame.
    pub fn source(&self, at: Channel) -> SourceTag {
        self.source_of(at.index()).unwrap_or(SourceTag::REST)
    }

    /// The patch's channels: those of `old` go back to rest 0, dark 0, jumping, following
    /// Blackout only, and show 0. Then each of `new` takes its rest, dark, flags and
    /// follows. The engine calls this when the patch changes, not each frame.
    pub fn configure(&mut self, old: &[Configured], new: &[Configured]) {
        const NOBODYS: Configured = Configured {
            at: 0,
            rest: 0,
            dark: 0,
            flags: Flags::NONE,
            follows: Follows::BLACKOUT,
        };
        for at in old.iter().map(|c| c.at as usize) {
            self.set(at, NOBODYS);
            self.show(at, None, (0, 0), (SourceTag::REST, Some(false)));
        }
        for c in new {
            self.set(c.at as usize, *c);
        }
    }

    fn set(&mut self, at: usize, c: Configured) {
        let Some((page, at)) = self.pages.get_mut(at) else {
            return;
        };
        if let (Some(rest), Some(dark), Some(flags), Some(follows)) = (
            page.rest.0.get_mut(at),
            page.dark.0.get_mut(at),
            page.flags.get_mut(at),
            page.follows.get_mut(at),
        ) {
            (*rest, *dark, *flags, *follows) = (c.rest, c.dark, c.flags, c.follows);
        }
    }

    /// How `at` moves, counted from 0 over the space.
    pub(crate) fn flags(&self, at: usize) -> Option<Flags> {
        let (page, at) = self.pages.get(at)?;
        page.flags.get(at).copied()
    }

    /// Whether a value of a play on `field` hides the plays below it: the latest one wins there, or the value is
    /// `word`, the most light that a play can give. `None` for a value that its level or an FX changes.
    pub fn is_covered_by(&self, field: Field, word: Option<u16>) -> bool {
        let (Some(coarse), fine) = field.channels() else {
            return false;
        };
        let Some(NowAt { flags, dark, .. }) = self.now(coarse, fine) else {
            return false;
        };
        let most = |word| taken(word, fine) == taken(u16::MAX, fine);
        !flags.highest() || (dark == 0 && word.is_some_and(most))
    }

    /// The byte that `at` goes to at a level of 0.
    fn dark_of(&self, at: usize) -> u8 {
        let page = self.pages.get(at);
        page.and_then(|(page, at)| page.dark.0.get(at).copied())
            .unwrap_or(0)
    }

    /// The dark of `coarse`, or with `fine` the word of the pair.
    pub(crate) fn dark(&self, coarse: usize, fine: Option<usize>) -> u16 {
        word_of(|at| self.dark_of(at), coarse, fine)
    }

    fn rest(&self, coarse: usize, fine: Option<usize>) -> u16 {
        let rest = |at| {
            let page = self.pages.get(at);
            page.and_then(|(page, at)| page.rest.0.get(at).copied())
                .unwrap_or(0)
        };
        word_of(rest, coarse, fine)
    }

    /// The colour channels of `old` no longer follow the intensity of a light; each of
    /// `new` follows the intensity of its light. The engine calls this when the patch
    /// changes, not each frame.
    pub fn scaled(&mut self, old: &[Dimmed], new: &[Dimmed]) {
        let pages = &mut self.pages;
        let mut put = |colour: Field, light: u32| {
            if let (Some(at), _) = colour.channels()
                && let Some((page, at)) = pages.get_mut(at)
                && let Some(slot) = page.light.get_mut(at)
            {
                *slot = light;
            }
        };
        for dimmed in old {
            put(dimmed.colour, NO_LIGHT);
        }
        for dimmed in new {
            put(dimmed.colour, dimmed.light);
            if let Some((page, at)) = self.lights.get_mut(place_of(dimmed.light))
                && let Some(dimming) = page.dimming.get_mut(at / 2)
            {
                *dimming = (dimmed.curve, dimmed.maximum);
            }
        }
    }

    /// The light whose intensity scales the colour channel of `at`, if any ([`Dimmed`]).
    pub(crate) fn light_of(&self, at: Field) -> Option<u32> {
        let (page, at) = self.pages.get(at.channels().0?)?;
        page.light
            .get(at)
            .copied()
            .filter(|light| *light != NO_LIGHT)
    }

    /// The play with the tag `tag` offered the colour channel of `at`: when it holds the
    /// channel, the channel keeps `levels`, the level of the play and of its item.
    pub(crate) fn hold_levels(&mut self, at: Field, tag: SourceTag, levels: [u8; 2]) {
        if let (Some(at), _) = at.channels()
            && let Some((page, at)) = self.pages.get_mut(at)
            && page.source.get(at) == Some(&tag)
            && let Some(held) = page.levels.get_mut(at)
        {
            *held = levels;
        }
    }

    /// Whether a play holds the channel `at` with a channel value of its cue in this frame, or in a
    /// fade of a colour from or to one ([`Page::direct`]).
    pub(crate) fn is_direct(&self, at: usize) -> bool {
        (self.pages.get(at)).is_some_and(|(page, at)| page.direct.has(at))
    }

    /// The channel `at` is [`Self::is_direct`], or not.
    pub(crate) fn hold_direct(&mut self, at: usize, direct: bool) {
        if let Some((page, at)) = self.pages.get_mut(at) {
            page.direct.put(at, direct);
        }
    }

    /// Whether the intensity of light `light`, a light that no dimmer carries, is a value of the
    /// programmer in this frame.
    pub(crate) fn grabbed(&self, light: u32) -> bool {
        self.intensity_source(light).is_some_and(SourceTag::is_grab)
    }

    /// Who set the intensity of light `light`, a light that no dimmer carries, in this frame.
    pub(crate) fn intensity_source(&self, light: u32) -> Option<SourceTag> {
        self.source_of(place_of(light))
    }

    fn fade_mut(&mut self, at: usize) -> Option<&mut LightEnds> {
        let (page, at) = self.lights.get_mut(at)?;
        page.fades.get_mut(at / 2)
    }

    /// The play that holds the intensity `at` of a light that no dimmer carries fades it
    /// between `ends`.
    pub(crate) fn hold_fade(&mut self, at: usize, ends: Ends<Option<u16>>) {
        if let Some(fade) = self.fade_mut(at) {
            *fade = Ends {
                below: end(ends.below),
                from: end(ends.from),
                to: end(ends.to),
            };
        }
    }

    /// An intensity `word` at `at` is less than the intensity of the play that holds it: it
    /// shows when that play goes.
    pub(crate) fn under_fade(&mut self, at: usize, word: u16) {
        if let Some(fade) = self.fade_mut(at) {
            fade.below = fade.below.max(end(Some(word)));
        }
    }

    /// The intensity of light `light`, a light that no dimmer carries, at each end of a fade of
    /// the play with the tag `by`: the ends of the fade of this intensity when that play holds
    /// it, else the intensity in this frame. `None` where no source offers one (A 19).
    pub(crate) fn intensity_ends(&self, light: u32, by: SourceTag) -> Ends<Option<u16>> {
        let page = self.lights.get(place_of(light));
        match page.and_then(|(page, at)| page.fades.get(at / 2)) {
            Some(ends) if self.intensity_source(light) == Some(by) => Ends {
                below: ends.below.map(NonZeroU16::get),
                from: ends.from.map(NonZeroU16::get),
                to: ends.to.map(NonZeroU16::get),
            },
            Some(_) | None => {
                let now = self.intensity(light);
                Ends {
                    below: now,
                    from: now,
                    to: now,
                }
            }
        }
    }

    /// The intensity of light `light` (an index), a light that no dimmer carries
    /// ([`Pair::intensity`]), in this frame: `None` when no source offered one (A 19).
    pub fn intensity(&self, light: u32) -> Option<u16> {
        let coarse = place_of(light);
        let offered = self.source_of(coarse)? != SourceTag::REST;
        offered.then(|| self.value_word(coarse, Some(coarse + 1)))
    }

    /// The levels of the play that holds the colour channel `at`: full when no play holds it.
    pub(crate) fn levels_of(&self, at: usize) -> [u8; 2] {
        let page = self.pages.get(at);
        match page.and_then(|(page, at)| page.source.get(at).zip(page.levels.get(at))) {
            Some((source, levels)) if *source != SourceTag::REST => *levels,
            Some(_) | None => [u8::MAX; 2],
        }
    }

    /// `value` of the colour channel `at`, or with `fine` the word of a pair, of the light
    /// `light`, scaled toward its dark by `intensity`, through the dimmer curve and the maximum
    /// intensity of its fixture. A byte scales as the 16-bit word of the byte and takes the high
    /// byte of the result: a value that the intensity scaled before the mix gives the same byte.
    /// With no intensity, `levels`, of the play that holds the channel and of its item, scale
    /// it, as the level of a play scales an intensity (A 19, A 45).
    pub(crate) fn lit(
        &self,
        light: u32,
        (at, fine): (usize, Option<usize>),
        value: u16,
        (intensity, [play, item]): (Option<u16>, [u8; 2]),
    ) -> u16 {
        match intensity {
            Some(intensity) => {
                let lit = self.lit_wide(light, (at, fine), wide(value, fine), intensity);
                taken(lit, fine)
            }
            None => {
                let fades = self.flags(at).is_some_and(Flags::fades);
                scale(value, self.dark(at, fine), fades, level_scale(play, item))
            }
        }
    }

    /// As [`Self::lit`] with an intensity, in 16 bits also for a byte.
    fn lit_wide(
        &self,
        light: u32,
        (at, fine): (usize, Option<usize>),
        word: u16,
        intensity: u16,
    ) -> u16 {
        let page = self.lights.get(place_of(light));
        let (curve, maximum) = page
            .and_then(|(page, at)| page.dimming.get(at / 2).copied())
            .unwrap_or((DimmerCurve::Linear, 100));
        let by = intensity_scale(dimmed(intensity, curve, maximum));
        scale(word, wide(self.dark(at, fine), fine), true, by)
    }

    /// `word` on `at` scaled by the intensity of its light, when a play gave the light one.
    pub(crate) fn lit_by_plays(&self, at: Field, word: u16) -> u16 {
        let scaled = || {
            let light = self.light_of(at).filter(|light| !self.grabbed(*light))?;
            let (coarse, fine) = at.channels();
            let by = (Some(self.intensity(light)?), [u8::MAX; 2]);
            let own = if fine.is_some() { word } else { word >> 8 };
            let lit = self.lit(light, (coarse?, fine), own, by);
            Some(if fine.is_some() { lit } else { lit << 8 | lit })
        };
        scaled().unwrap_or(word)
    }

    /// Each light of `whites` that has its intensity and no source on a channel of a colour is white. A light that no
    /// dimmer carries has the white at this intensity. A colour that fades to nothing goes to white in the same part of
    /// its way, and not to black first. A colour that fades in from nothing fades from white in the same way.
    ///
    /// A fade with a dark end is a fade of the intensity only: in a Fade in from dark the colour has its new value from
    /// the start, and in a fade to dark it stays.
    ///
    /// `played` has the values of the plays with no intensity and no picture. It gets each colour that shows here in
    /// place of them, so that the next cue after a press fades from the colour that shows ([`AtPress::take`]).
    pub(crate) fn whiten(&mut self, whites: &[White], played: &mut Pages<Levels>) {
        for White { intensity, colours } in whites {
            let Some((at, fine)) = self.places(*intensity) else {
                continue;
            };
            let offered = self.source_of(at) != Some(SourceTag::REST);
            let way = self.way(at);
            let dark = if intensity.is_intensity() {
                0
            } else {
                self.dark(at, fine)
            };
            // the pictures of an FX leave a rest of rounding: less than 1 step of 8 bits is dark
            let is_dark = |word: u16| word.abs_diff(dark) <= taken(u16::from(u8::MAX), fine);
            let comes = way.filter(|way| !way.out && is_dark(way.from) && !is_dark(way.to));
            let goes = way.filter(|way| is_dark(way.end) && !is_dark(way.held));
            if offered && (comes.is_some() || goes.is_some()) {
                // the colour that the light has with its full intensity
                let end = comes.is_some() || goes.is_some_and(|way| way.out && is_dark(way.from));
                for &(colour, _) in colours {
                    if let Some((at, fine)) = self.places(colour)
                        && let Some(way) = self.way(at)
                    {
                        let (word, shows) = if end {
                            (way.to, FadeEnd::Done)
                        } else {
                            (way.held, FadeEnd::Start)
                        };
                        let levels = self.levels_of(at);
                        self.put_colour(colour, (at, fine), word, levels);
                        let [held, to] = way.plain;
                        if self.shows(played, (at, fine), if end { to } else { held }) {
                            let way = Way {
                                shows: Some(shows),
                                ..way
                            };
                            self.fading(at, fine, way);
                        }
                    }
                }
            }
            let (mut given, mut left, mut at_start, mut by) = (false, 0, 0, None);
            for (at, _) in colours
                .iter()
                .filter_map(|(colour, _)| self.places(*colour))
            {
                let [leaving, start] = self.leaving(at);
                // a colour that arrives in a light that comes from dark is there from the start
                let there = comes.is_some() && self.way(at).is_some_and(|way| way.arrives);
                given |= self.source_of(at) != Some(SourceTag::REST) && (leaving == 0 || there);
                at_start = at_start.max(start);
                if leaving > left {
                    (left, by) = (leaving, self.source_of(at));
                }
            }
            // the colour of a light that goes to dark stays, and so does its white
            let all_goes = goes.is_some() && left > 0;
            if all_goes {
                let goes_from_dark = goes.is_some_and(|way| way.out && is_dark(way.from));
                left = if goes_from_dark { 0 } else { at_start };
            }
            // a light that comes from dark is white from the start
            if comes.is_some() {
                left = 0;
            }
            let has_white = !all_goes || left > 0;
            if !offered || given || !has_white || self.value_word(at, fine) == dark {
                continue;
            }
            for &(colour, word) in colours {
                let (Some(word), Some((at, fine))) = (word, self.places(colour)) else {
                    continue;
                };
                if left == 0 {
                    let white = taken(word, fine);
                    self.put_colour(colour, (at, fine), white, [u8::MAX; 2]);
                    self.shows(played, (at, fine), white);
                    continue;
                }
                // the colour that leaves still has its part of the way
                let white = part_way(0, word, left);
                // the next cue after a press goes from this white too
                if self.source_of(at) == Some(SourceTag::REST)
                    && let Some(by) = by.filter(|by| !by.is_programmer())
                {
                    self.give(at, fine, by);
                }
                let scaled = self.light_of(colour);
                let scaled = scaled.and_then(|light| Some((light, self.intensity(light)?)));
                let lit = scaled.map_or(white, |(light, intensity)| {
                    self.lit_wide(light, (at, fine), white, intensity)
                });
                let wides = self.way(at).filter(|_| !all_goes).and_then(|way| way.wide);
                let [value, plain] = wides.unwrap_or_else(|| {
                    let plain = word_in(played, at, fine);
                    [self.value_word(at, fine), plain].map(|word| wide(word, fine))
                });
                self.put(at, fine, taken(value.saturating_add(lit), fine));
                let own = if self.is_direct(at) { lit } else { white };
                let shows = taken(plain.saturating_add(own), fine);
                self.shows(played, (at, fine), shows);
            }
        }
    }

    /// Puts `word`, the colour that shows, into `played` ([`Self::whiten`]). Whether it did: a value of the programmer
    /// is of no play.
    fn shows(
        &self,
        played: &mut Pages<Levels>,
        (at, fine): (usize, Option<usize>),
        word: u16,
    ) -> bool {
        if self.source_of(at).is_some_and(SourceTag::is_programmer) {
            return false;
        }
        put_word(at, fine, word, |at, byte| {
            let value = played.get_mut(at);
            if let Some(value) = value.and_then(|(page, at)| page.0.get_mut(at)) {
                *value = byte;
            }
        });
        true
    }

    /// Puts `word` on the channel `at` of the field `colour`, at the intensity of its light and at `levels` when no
    /// dimmer carries this light.
    fn put_colour(
        &mut self,
        colour: Field,
        (at, fine): (usize, Option<usize>),
        word: u16,
        levels: [u8; 2],
    ) {
        let light = self.light_of(colour);
        let scaled = light.and_then(|light| Some((light, self.intensity(light)?)));
        let word = match scaled {
            Some((light, part)) => self.lit(light, (at, fine), word, (Some(part), levels)),
            None => word,
        };
        self.put(at, fine, word);
    }

    /// Each of `colours` scaled by the intensity of its light ([`Self::lit`]). A channel with
    /// its value at the output ([`Self::is_direct`]) stays, unless the intensity is a value of the
    /// programmer (PROGRAMMER-CHANNELS), or `dims` says that the source of the intensity scales the one
    /// of the channel.
    pub(crate) fn dim_colours(
        &mut self,
        colours: &[Dimmed],
        dims: impl Fn(SourceTag, SourceTag) -> bool,
    ) {
        for &Dimmed { light, colour, .. } in colours {
            let (Some(at), fine) = colour.channels() else {
                continue;
            };
            let held = || {
                (self.intensity_source(light).zip(self.source_of(at)))
                    .is_some_and(|(intensity, by)| dims(intensity, by))
            };
            if self.is_direct(at) && !self.grabbed(light) && !held() {
                continue;
            }
            let by = (self.intensity(light), self.levels_of(at));
            let out = self.lit(light, (at, fine), self.value_word(at, fine), by);
            self.put(at, fine, out);
            if let (Some(intensity), Some(way)) = (by.0, self.way(at))
                && let Some([value, plain]) = way.wide
            {
                let value = self.lit_wide(light, (at, fine), value, intensity);
                let wide = Some([value, plain]);
                self.fading(at, fine, Way { wide, ..way });
            }
        }
    }

    /// The highest offer wins on each of `dimmers` among equals. Called when the patch
    /// changes.
    pub fn highest(&mut self, dimmers: impl IntoIterator<Item = u32>) {
        for at in dimmers {
            if let Some((page, at)) = self.pages.get_mut(at as usize)
                && let Some(flags) = page.flags.get_mut(at)
            {
                *flags = flags.with(Flags::HIGHEST);
            }
        }
    }

    /// Every patched channel, and every channel a raw hold set last frame, back to its
    /// rest and nobody's. Every other channel is at rest already.
    pub(crate) fn reset(&mut self, patched: &[Configured]) {
        fn rest(page: &mut Page, at: usize) {
            if let (Some(rest), Some(value), Some(plain), Some(source), Some((pictured, _))) = (
                page.rest.0.get(at),
                page.value.0.get_mut(at),
                page.plain.0.get_mut(at),
                page.source.get_mut(at),
                page.pictures.get_mut(at),
            ) {
                (*value, *plain) = (*rest, *rest);
                (*source, *pictured) = (SourceTag::REST, SourceTag::REST);
            }
            page.direct.put(at, false);
            if let Some(leaving) = page.leaving.get_mut(at) {
                *leaving = [0; 2];
            }
            if let Some(way) = page.ways.get_mut(at) {
                *way = None;
            }
        }
        if core::mem::take(&mut self.raw) {
            for (_, page) in self.pages.iter_mut() {
                let held = core::mem::replace(&mut page.raw, ChannelSet::NONE);
                for at in held.addresses() {
                    rest(page, at);
                }
            }
        }
        for at in patched.iter().map(|c| c.at as usize) {
            if let Some((page, at)) = self.pages.get_mut(at) {
                rest(page, at);
            }
        }
    }

    /// Each of `limited` (a pair as one word) kept in its limits: a value outside them
    /// goes out as the limit.
    pub(crate) fn limit(&mut self, limited: &[Limited]) {
        for &Limited { field, low, high } in limited {
            let (Some(coarse), fine) = field.channels() else {
                continue;
            };
            let (low, high) = match fine {
                Some(_) => (low, high),
                None => (low >> 8, high >> 8),
            };
            let value = self.value_word(coarse, fine);
            self.put(coarse, fine, value.max(low).min(high));
        }
    }

    /// The raw holds over the winners, then every follower moves by its modifiers: Master
    /// and the group masters with one rounding, then Blackout to `dark` as a step of
    /// its own. A pair moves as one 16-bit word. Under Blackout, a raw hold on a channel
    /// that follows Blackout shows the dark value. This includes a channel that no light uses.
    pub(crate) fn apply_winners(
        &mut self,
        followers: &[Followers],
        raw: &RawHolds,
        level: impl Fn(usize) -> u8,
    ) {
        let blackout = level(BLACKOUT) == 0;
        let any = &mut self.raw;
        self.pages.each_with(&raw.0, |page, raw| {
            if raw.held == ChannelSet::NONE {
                return;
            }
            for at in raw.held.addresses() {
                if let (Some(value), Some(source), Some(raw), Some(follows), Some(dark)) = (
                    page.value.0.get_mut(at),
                    page.source.get_mut(at),
                    raw.levels.0.get(at),
                    page.follows.get(at),
                    page.dark.0.get(at),
                ) {
                    *value = if blackout && follows.has(Follows::BLACKOUT) {
                        *dark
                    } else {
                        *raw
                    };
                    *source = SourceTag::RAW;
                }
            }
            page.raw = raw.held;
            *any = true;
        });
        for Followers { masters, fields } in followers {
            let groups = || masters.iter().map(|slot| level(*slot));
            let without = scale_of(groups());
            let with = scale_of(groups().chain([level(MASTER)]));
            if !blackout && with == Scale::Full {
                continue;
            }
            for field in fields {
                let (Some(coarse), fine) = field.channels() else {
                    continue;
                };
                let Some((page, at)) = self.pages.get(coarse) else {
                    continue;
                };
                let (Some(&follows), Some(&flags)) = (page.follows.get(at), page.flags.get(at))
                else {
                    continue;
                };
                let by = if follows.has(Follows::MASTER) {
                    with
                } else {
                    without
                };
                let dark = self.dark(coarse, fine);
                let value = self.value_word(coarse, fine);
                let out = if blackout && follows.has(Follows::BLACKOUT) {
                    dark
                } else {
                    scale(value, dark, flags.fades_at(value, fine.is_some()), by)
                };
                self.put(coarse, fine, out);
            }
        }
    }

    /// The pictures of the source `tag` add `by` more to its word at `coarse`.
    pub(crate) fn add_picture(&mut self, coarse: usize, tag: SourceTag, by: InFade<i32>) {
        let most = i32::from(u16::MAX);
        let sum = |before: i32, by| before.saturating_add(by).clamp(-most, most);
        if let Some((page, at)) = self.pages.get_mut(coarse)
            && let Some((of, picture)) = page.pictures.get_mut(at)
        {
            let before = if *of == tag {
                *picture
            } else {
                InFade::default()
            };
            *of = tag;
            *picture = InFade {
                now: sum(before.now, by.now),
                to: sum(before.to, by.to),
            };
        }
    }

    /// What the pictures of the source `tag` add to its word at `coarse`.
    pub(crate) fn picture_of(&self, coarse: usize, tag: SourceTag) -> InFade<i32> {
        let page = self.pages.get(coarse);
        page.and_then(|(page, at)| page.pictures.get(at))
            .filter(|(of, _)| *of == tag)
            .map_or_else(InFade::default, |(_, picture)| *picture)
    }

    /// The upper show of the decks offers on the field `coarse`, which the lower show has: what the
    /// lower show has goes to `aside`, and the field is at rest and nobody's. `false` with no place for it.
    pub(crate) fn set_aside(
        &mut self,
        aside: &mut Aside,
        coarse: usize,
        fine: Option<usize>,
    ) -> bool {
        let Some(source) = self
            .source_of(coarse)
            .filter(|_| aside.0.len() < aside.0.capacity())
        else {
            return false;
        };
        aside.0.push(AsideField {
            coarse,
            fine,
            value: self.value_word(coarse, fine),
            plain: self.plain_word(coarse, fine),
            source,
            direct: self.is_direct(coarse),
            fade: self.fade_mut(coarse).map_or(NO_ENDS, |fade| *fade),
        });
        let rest = self.rest(coarse, fine);
        self.show(coarse, fine, (rest, rest), (SourceTag::REST, Some(false)));
        true
    }

    /// The upper show of the decks offered all its parts: each field that the lower show has too
    /// keeps the higher light of the 2 shows, and the upper show on a tie (DECK-SHOWS).
    pub(crate) fn join_shows(&mut self, aside: &mut Aside) {
        for lower in aside.0.drain(..) {
            self.join_show(lower);
        }
    }

    fn join_show(&mut self, lower: AsideField) {
        let AsideField { coarse, fine, .. } = lower;
        let dark = self.dark(coarse, fine);
        let upper = self.value_word(coarse, fine);
        let offers = self
            .source_of(coarse)
            .is_some_and(|by| by != SourceTag::REST);
        let stays = offers && upper.abs_diff(dark) >= lower.value.abs_diff(dark);
        // at each end of a fade of the light that stays, the other light still shows when it is higher
        if let Some(fade) = self.fade_mut(coarse) {
            let less = end(offers.then_some(if stays { lower.value } else { upper }));
            let kept = if stays { *fade } else { lower.fade };
            *fade = Ends {
                below: kept.below.max(less),
                from: kept.from.max(less),
                to: kept.to.max(less),
            };
        }
        if !stays {
            let by = (lower.source, Some(lower.direct));
            self.show(coarse, fine, (lower.value, lower.plain), by);
        }
    }

    /// What the field `coarse`, a pair with `fine`, has at this moment of the frame.
    pub(crate) fn now(&self, coarse: usize, fine: Option<usize>) -> Option<NowAt> {
        let (page, at) = self.pages.get(coarse)?;
        let low = match fine {
            Some(fine) => Some(self.pages.get(fine)?),
            None => None,
        };
        let word = |of: fn(&Page) -> &Levels| {
            let byte = *of(page).0.get(at)?;
            Some(match low {
                Some((page, at)) => u16::from_be_bytes([byte, *of(page).0.get(at)?]),
                None => u16::from(byte),
            })
        };
        Some(NowAt {
            value: word(|page| &page.value)?,
            dark: word(|page| &page.dark)?,
            source: *page.source.get(at)?,
            flags: *page.flags.get(at)?,
            leaving: page.leaving.get(at)?[0],
        })
    }

    /// The field `coarse` has the word `value`, with `plain` as the word with no picture, from
    /// `source`, with no fade. With `direct` it is a value at the output or not, and with `None` this stays.
    pub(crate) fn show(
        &mut self,
        coarse: usize,
        fine: Option<usize>,
        (value, plain): (u16, u16),
        (source, direct): (SourceTag, Option<bool>),
    ) {
        let [value, plain] = [value, plain].map(u16::to_be_bytes);
        let bytes = |byte: usize| (value.get(byte).copied(), plain.get(byte).copied());
        // a byte is the low byte of its word
        let first = usize::from(fine.is_none());
        for (at, byte) in [(Some(coarse), first), (fine, 1)] {
            if let Some((page, at)) = at.and_then(|at| self.pages.get_mut(at))
                && let (Some(value), Some(plain)) = bytes(byte)
                && let Some(value_at) = page.value.0.get_mut(at)
                && let Some(plain_at) = page.plain.0.get_mut(at)
                && let Some(source_at) = page.source.get_mut(at)
                && let Some(leaving) = page.leaving.get_mut(at)
                && let Some(way) = page.ways.get_mut(at)
            {
                (*value_at, *plain_at, *source_at) = (value, plain, source);
                (*leaving, *way) = ([0; 2], None);
                if let Some(direct) = direct {
                    page.direct.put(at, direct);
                }
            }
        }
    }

    /// Whether the field `coarse`, a pair with `fine`, is on the pages.
    pub(crate) fn has(&self, coarse: usize, fine: Option<usize>) -> bool {
        self.pages.get(coarse).is_some() && fine.is_none_or(|fine| self.pages.get(fine).is_some())
    }

    /// The value at `coarse`, or with `fine` the pair's word.
    pub(crate) fn value_word(&self, coarse: usize, fine: Option<usize>) -> u16 {
        self.word(|page| &page.value, coarse, fine)
    }

    fn plain_word(&self, coarse: usize, fine: Option<usize>) -> u16 {
        self.word(|page| &page.plain, coarse, fine)
    }

    fn word(&self, row: impl Fn(&Page) -> &Levels, coarse: usize, fine: Option<usize>) -> u16 {
        let byte = |at| {
            let page = self.pages.get(at);
            page.and_then(|(page, at)| row(page).0.get(at).copied())
                .unwrap_or(0)
        };
        word_of(byte, coarse, fine)
    }

    /// Whether the colour `field` shows an end of its Fade in, because its light comes from dark or goes to dark.
    pub fn shows_end(&self, field: Field) -> bool {
        let way = field.channels().0.and_then(|at| self.way(at));
        way.is_some_and(|way| way.shows.is_some())
    }

    /// The part of an FX that shows on `field`, when it has the part `part` there in the Fade in of the field.
    pub fn shown(&self, field: Field, part: InFade<f64>) -> f64 {
        let way = field.channels().0.and_then(|at| self.way(at));
        let InFade { now, to } = part;
        match way.and_then(|way| Some((way.shows?, way.done))) {
            None => now,
            Some((FadeEnd::Done, _)) => to,
            Some((FadeEnd::Start, done)) => {
                let done = f64::from(done) / f64::from(u16::MAX);
                if done < 1.0 {
                    (now - done * to) / (1.0 - done)
                } else {
                    now
                }
            }
        }
    }

    /// `by` gives the value at `coarse`, and at `fine` for a pair.
    pub(crate) fn give(&mut self, coarse: usize, fine: Option<usize>, by: SourceTag) {
        for at in core::iter::once(coarse).chain(fine) {
            if let Some((page, at)) = self.pages.get_mut(at)
                && let Some((source, leaving)) =
                    page.source.get_mut(at).zip(page.leaving.get_mut(at))
                && let Some(way) = page.ways.get_mut(at)
            {
                (*source, *leaving, *way) = (by, [0; 2], None);
            }
        }
    }

    /// The field at `coarse`, a pair with `fine`, is `parts` in 65535 on its way to nothing: now, and at the start.
    pub(crate) fn leaves(&mut self, coarse: usize, fine: Option<usize>, parts: [u16; 2]) {
        for at in core::iter::once(coarse).chain(fine) {
            if let Some((page, at)) = self.pages.get_mut(at)
                && let Some(leaving) = page.leaving.get_mut(at)
            {
                *leaving = parts;
            }
        }
    }

    /// The field at `coarse`, a pair with `fine`, is in the fade `way`.
    pub(crate) fn fading(&mut self, coarse: usize, fine: Option<usize>, way: Way) {
        for at in core::iter::once(coarse).chain(fine) {
            if let Some((page, at)) = self.pages.get_mut(at)
                && let Some(of) = page.ways.get_mut(at)
            {
                *of = Some(way);
            }
        }
    }

    pub(crate) fn way(&self, at: usize) -> Option<Way> {
        let page = self.pages.get(at);
        page.and_then(|(page, at)| page.ways.get(at).copied().flatten())
    }

    /// As [`Self::leaves`] takes it.
    fn leaving(&self, at: usize) -> [u16; 2] {
        let page = self.pages.get(at);
        page.and_then(|(page, at)| page.leaving.get(at).copied())
            .unwrap_or_default()
    }

    /// Writes `out` at `coarse`, or with `fine` as a pair's word split last.
    pub(crate) fn put(&mut self, coarse: usize, fine: Option<usize>, out: u16) {
        put_word(coarse, fine, out, |at, byte| {
            if let Some((page, at)) = self.pages.get_mut(at)
                && let Some(value) = page.value.0.get_mut(at)
            {
                *value = byte;
            }
        });
    }
}

/// The value at `coarse` in `levels`, or with `fine` the word of the pair.
fn word_in(levels: &Pages<Levels>, coarse: usize, fine: Option<usize>) -> u16 {
    let byte = |at| {
        let page = levels.get(at);
        page.and_then(|(page, at)| page.0.get(at).copied())
            .unwrap_or(0)
    };
    word_of(byte, coarse, fine)
}

/// `put` takes the byte of `word` at `coarse`, or with `fine` the 2 bytes of a pair.
fn put_word(coarse: usize, fine: Option<usize>, word: u16, mut put: impl FnMut(usize, u8)) {
    let [high, low] = word.to_be_bytes();
    put(coarse, if fine.is_some() { high } else { low });
    if let Some(fine) = fine {
        put(fine, low);
    }
}

/// The 16 bits of a word as a channel has it ([`taken`]).
pub(crate) fn wide(word: u16, fine: Option<usize>) -> u16 {
    match fine {
        Some(_) => word,
        None => word * 0x101,
    }
}

/// Where the intensity of `light` is ([`Pair::intensity`]).
const fn place_of(light: u32) -> usize {
    INTENSITIES + 2 * light as usize
}

/// The byte that `at` gives at `coarse`, or with `fine` the pair's word.
fn word_of(at: impl Fn(usize) -> u8, coarse: usize, fine: Option<usize>) -> u16 {
    fine.map_or_else(
        || u16::from(at(coarse)),
        |fine| u16::from_be_bytes([at(coarse), at(fine)]),
    )
}

/// A channel as a client sends it, counted from 1. Not checked yet. `Controls` answers
/// with it too.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChannelNumbers {
    pub universe: u16,
    pub address: u16,
}

impl ChannelNumbers {
    /// The channel, if this engine has it.
    pub fn check(self, universes: Universes) -> Result<Channel, Refusal> {
        if self.universe < 1 || self.universe > universes.0 {
            return Err(Refusal::NoSuchUniverse {
                universes: universes.0,
            });
        }
        if self.address < 1 || usize::from(self.address) > ADDRESSES {
            return Err(Refusal::NoSuchAddress);
        }
        Ok(Channel {
            universe: self.universe - 1,
            address: self.address - 1,
        })
    }
}

/// The levels of one universe. Buffers of these belong to the caller.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Levels(#[cfg_attr(feature = "ts", ts(type = "number[]"))] pub [u8; ADDRESSES]);

impl Levels {
    pub const ZERO: Self = Self([0; ADDRESSES]);
}

/// A set of the addresses of one universe: which raw channels are held, which a light
/// wrote this frame. Buffers of these belong to the caller.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ChannelSet([u64; ADDRESSES / 64]);

impl ChannelSet {
    pub const NONE: Self = Self([0; ADDRESSES / 64]);

    /// Whether `address` (counted from 0) is in the set. Past the universe it is not.
    pub fn has(&self, address: usize) -> bool {
        self.0
            .get(address / 64)
            .is_some_and(|word| word & (1 << (address % 64)) != 0)
    }

    /// The set as bits, 64 addresses in each word, lowest first.
    pub fn words(&self) -> &[u64] {
        &self.0
    }

    /// The addresses in the set, in order.
    pub fn addresses(&self) -> impl Iterator<Item = usize> + '_ {
        (0..).zip(&self.0).flat_map(|(word, bits)| {
            let mut bits = *bits;
            core::iter::from_fn(move || {
                let bit = bits.trailing_zeros() as usize;
                bits &= bits.wrapping_sub(1);
                (bit < 64).then_some(word * 64 + bit)
            })
        })
    }

    /// The channels of the set in the universe `universe`, counted from 0 over the whole space,
    /// in order.
    pub fn channels(self, universe: u16) -> impl Iterator<Item = usize> {
        let start = usize::from(universe) * ADDRESSES;
        (0..ADDRESSES)
            .filter(move |address| self.has(*address))
            .map(move |address| start + address)
    }

    /// Puts `address` (counted from 0) in the set, or takes it out.
    pub fn put(&mut self, address: usize, on: bool) {
        if let Some(word) = self.0.get_mut(address / 64) {
            let bit = 1 << (address % 64);
            *word = if on { *word | bit } else { *word & !bit };
        }
    }
}

/// A change of the raw holds: the channels that a client holds over each other value.
/// Universes, addresses and channels are counted from 0.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RawChange {
    /// Each channel of `set` is held at `value`. A value of the attribute Channels of the
    /// programmer makes one of these for each universe, all in one chunk, so all its channels
    /// change in one frame (PROGRAMMER-CHANNELS).
    Hold {
        universe: u16,
        set: ChannelSet,
        value: u8,
    },
    /// Each channel of `set` is held no more. A fade channel goes from its held value to the
    /// value below in `fade`, and the others jump (M20).
    Leave {
        universe: u16,
        set: ChannelSet,
        fade: Duration,
    },
    /// No channel is held.
    Clear,
}

impl RawChange {
    /// The hold of `channel` at `value`.
    pub(crate) fn hold(channel: Channel, value: u8) -> Self {
        Self::Hold {
            universe: channel.universe,
            set: channel.alone(),
            value,
        }
    }

    /// The end of the hold of `channel`, at once.
    pub(crate) fn leave(channel: Channel) -> Self {
        Self::Leave {
            universe: channel.universe,
            set: channel.alone(),
            fade: Duration::ZERO,
        }
    }
}

/// The channels that a client holds over each other value: the raw holds of the programmer, or the light
/// of Doctor. The tick and the front each have them, and this is the only place that changes them.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct RawHolds(Pages<RawRow>);

/// A page of [`RawHolds`]. A channel that is not held is at 0.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RawRow {
    pub levels: Levels,
    /// The channels that are held.
    pub held: ChannelSet,
}

impl RawRow {
    const NONE: Self = Self {
        levels: Levels::ZERO,
        held: ChannelSet::NONE,
    };
}

impl RawHolds {
    /// No channel held, with room for the universes of `rows` but not for those in `had`.
    pub fn new(rows: &Rows, had: &Rows) -> Self {
        Self(Pages::new(&rows.only_universes(), had, || RawRow::NONE))
    }

    /// [`Pages::take_room`].
    pub fn take_room(&mut self, room: &mut Self) {
        self.0.take_room(&mut room.0);
    }

    /// Each universe that has room, counted from 0, with its holds.
    pub fn universes(&self) -> impl Iterator<Item = (usize, &RawRow)> {
        self.0.universes()
    }

    /// The value at which the channel `at`, counted from 0 over the space, is held.
    pub fn held(&self, at: usize) -> Option<u8> {
        let (row, at) = self.0.get(at)?;
        row.held.has(at).then(|| row.levels.0.get(at).copied())?
    }

    /// The holds of the universe `universe`, counted from 0, when it has room.
    pub fn universe(&self, universe: usize) -> Option<&RawRow> {
        self.0.universe(universe)
    }

    /// The holds of `from`, in this memory.
    pub fn copy(&mut self, from: &Self) {
        self.0.each_with(&from.0, RawRow::clone_from);
    }

    /// Changes the holds with `change`.
    pub fn change(&mut self, change: RawChange) {
        let (universe, set, value) = match change {
            RawChange::Hold {
                universe,
                set,
                value,
            } => (universe, set, Some(value)),
            RawChange::Leave { universe, set, .. } => (universe, set, None),
            RawChange::Clear => {
                for (_, row) in self.0.iter_mut() {
                    *row = RawRow::NONE;
                }
                return;
            }
        };
        if let Some((row, _)) = self.0.get_mut(usize::from(universe) * ADDRESSES) {
            for at in set.addresses() {
                if let Some(level) = row.levels.0.get_mut(at) {
                    *level = value.unwrap_or(0);
                }
                row.held.put(at, value.is_some());
            }
        }
    }

    /// These holds are those of `below` with those of `over` on top.
    pub fn lay(&mut self, below: &Self, over: &Self) {
        self.0
            .each_with(&below.0, |row, below| *row = below.clone());
        self.0.each_with(&over.0, |row, over| {
            for at in over.held.addresses() {
                if let (Some(to), Some(from)) = (row.levels.0.get_mut(at), over.levels.0.get(at)) {
                    *to = *from;
                }
                row.held.put(at, true);
            }
        });
    }
}

impl Serialize for Levels {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_seq(self.0.iter())
    }
}

/// A channel's new level, counted from 1, as the state stream sends it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChannelLevel {
    pub universe: u16,
    pub address: u16,
    pub value: u8,
}

/// Each channel of the universe `universe`, counted from 0, whose level differs between `before` and `after`.
pub fn changes<'a>(
    universe: usize,
    before: &'a Levels,
    after: &'a Levels,
) -> impl Iterator<Item = ChannelLevel> + 'a {
    let universe = u16::try_from(universe + 1).unwrap_or(u16::MAX);
    let channels = (1..).zip(before.0.iter().zip(after.0.iter()));
    channels
        .filter(|(_, (old, new))| old != new)
        .map(move |(address, (_, value))| ChannelLevel {
            universe,
            address,
            value: *value,
        })
}
