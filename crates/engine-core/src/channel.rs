//! Where a level goes: universes, addresses and the buffers that hold their levels.
//!
//! A client counts universes and addresses from 1. [`ChannelNumbers::check`] is the
//! only way to a [`Channel`], so inside the engine every channel exists.

use crate::mix::{Ends, InFade, Side};
use crate::{DimmerCurve, FadeStart, GrabEntry, MAX_LIGHTS, Refusal};
use core::num::NonZeroU16;
use core::time::Duration;
use serde::{Deserialize, Serialize, Serializer};

/// Addresses in one universe.
pub const ADDRESSES: usize = 512;
/// The most universes an engine can have: 64 × 170 RGB pixels fit.
pub const MAX_UNIVERSES: u16 = 64;

/// How many universes this engine has, 1 to [`MAX_UNIVERSES`]. A setting, fixed while
/// the engine runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Universes(u16);

impl Universes {
    pub const ONE: Self = Self(1);
    /// What an engine has when no one asks for another count: the largest rig of Q7.
    pub const DEFAULT: Self = Self(8);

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

/// The channels of the one space: every universe the engine can have.
pub const CHANNELS: usize = MAX_UNIVERSES as usize * ADDRESSES;

/// Room for the intensity of each light that no dimmer carries: one 16-bit pair for each
/// light, after the channels ([`Pair::intensity`]). The Mixer mixes it as it mixes a
/// dimmer, then scales the colour channels of the light with it ([`Dimmed`]). No output
/// sends it.
pub const INTENSITIES: usize = 2 * crate::MAX_LIGHTS as usize;

/// What the Mixer holds: the channels, then the intensities.
pub(crate) const SPACE: usize = CHANNELS + INTENSITIES;

/// The rows of [`ADDRESSES`] that the Mixer holds: one for each universe, then the rows
/// of the intensities.
pub const ROWS: usize = SPACE / ADDRESSES;

/// Modifier slots: how much shows, one level each. 0 Master (full until `SetMaster`
/// comes), 1 Blackout, 2 to 7 the group masters.
pub const MODIFIERS: usize = 8;
/// The Master slot.
pub const MASTER: usize = 0;
/// The Blackout slot: 0 while Blackout is on, 255 while off.
pub const BLACKOUT: usize = 1;
/// The slot of the first group master (A 37).
pub const GROUP_MASTER: usize = 2;
/// How many group masters the modifier slots hold.
pub const GROUP_MASTERS: usize = MODIFIERS - GROUP_MASTER;

/// Who set a channel's value this frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SourceTag(u16);

impl SourceTag {
    /// Nobody: the channel shows its rest, or a default the writers give it.
    pub const REST: Self = Self(0);
    /// A raw hold from the DMX screen.
    pub const RAW: Self = Self(1);

    /// Entry `entry` of the source table (`crate::mix`). `None` past it.
    pub const fn of(entry: usize) -> Option<Self> {
        if entry < crate::mix::ENTRIES {
            Some(Self(entry as u16 + 2))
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
        Self::of(crate::PLAYS + entry.index())
    }

    /// Whether it names the programmer: one of its values, or a raw hold.
    pub fn is_programmer(self) -> bool {
        self == Self::RAW || self.is_grab()
    }

    /// Whether it names a grab: a value of the programmer.
    fn is_grab(self) -> bool {
        self.entry()
            .is_some_and(|entry| (crate::PLAYS..crate::SOURCES).contains(&entry))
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
    pub const fn intensity(light: u16) -> Self {
        let coarse = (CHANNELS + 2 * light as usize) as u32;
        Self {
            coarse,
            fine: coarse + 1,
        }
    }
}

/// The light, an index, whose intensity the Mixer holds at the coarse channel `at`
/// ([`Pair::intensity`]).
fn light_at(at: usize) -> Option<usize> {
    at.checked_sub(CHANNELS).map(|at| at / 2)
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
    pub(crate) fn channels(self) -> (Option<usize>, Option<usize>) {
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
        self.channels().0.is_some_and(|at| at >= CHANNELS)
    }

    /// Takes its channels, both channels of a pair, from `sets`, one set for each universe.
    pub fn take_from(self, sets: &mut [ChannelSet]) {
        self.put(sets, false);
    }

    /// Puts its channels, both channels of a pair, into `sets`, one set for each universe.
    pub fn put_in(self, sets: &mut [ChannelSet]) {
        self.put(sets, true);
    }

    fn put(self, sets: &mut [ChannelSet], on: bool) {
        let (coarse, fine) = self.channels();
        for at in [coarse, fine].into_iter().flatten() {
            if let Some(set) = sets.get_mut(at / ADDRESSES) {
                set.put(at % ADDRESSES, on);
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
/// control of in the last frame, one set for each row ([`ROWS`]), and the value of each
/// channel in that frame after the offers of the plays, before the intensity of a light
/// scales its colour ([`Dimmed`]), limits, raw holds and modifiers. The rows after the
/// universes hold the intensities of the lights that no dimmer carries. The next cue of the
/// play fades from there. `direct` is as in [`Channels::direct`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AtPress {
    controlled: [ChannelSet; ROWS],
    direct: [ChannelSet; MAX_UNIVERSES as usize],
    values: [Levels; ROWS],
}

impl AtPress {
    pub const NONE: Self = Self {
        controlled: [ChannelSet::NONE; ROWS],
        direct: [ChannelSet::NONE; MAX_UNIVERSES as usize],
        values: [Levels::ZERO; ROWS],
    };

    /// The output now for entry `entry` of the source table: the channels that it won in
    /// the last frame of `channels`, and `mixed`, the values of that frame after the offers
    /// of the plays, one row for each of [`ROWS`].
    pub fn take(&mut self, entry: usize, channels: &Channels, mixed: &[Levels]) {
        let tag = SourceTag::of(entry);
        let sources = channels.source.as_chunks::<ADDRESSES>().0;
        for (set, sources) in self.controlled.iter_mut().zip(sources) {
            *set = ChannelSet::NONE;
            for (address, source) in sources.iter().enumerate() {
                if Some(*source) == tag {
                    set.put(address, true);
                }
            }
        }
        for (row, mixed) in self.values.iter_mut().zip(mixed) {
            *row = *mixed;
        }
        self.direct = channels.direct;
    }

    /// The channels that the play had control of, one set for each universe.
    pub fn controlled(&self) -> &[ChannelSet] {
        &self.controlled
    }

    /// A Move took each field of `moves` from its old field to its new field: the control
    /// and the value of each old channel go to the new channel, and the old channel has
    /// none, so the next cue of the play fades on from the value at the old channels. The new
    /// channels keep nothing of a light that stood there before.
    pub fn follow(&mut self, moves: impl Iterator<Item = (Field, Field)> + Clone) {
        if moves.clone().next().is_none() {
            return;
        }
        let before = self.clone();
        for (from, _) in channel_pairs(moves.clone()) {
            self.put(from, (false, false, 0));
        }
        for (from, to) in channel_pairs(moves) {
            self.put(to, before.get(from));
        }
    }

    /// Whether the play had control of channel `at` (counted from 0 over the space), whether it
    /// had a value at the output ([`Channels::direct`]), and its value at the press.
    fn get(&self, at: usize) -> (bool, bool, u8) {
        let (controlled, direct) = (has(&self.controlled, at), has(&self.direct, at));
        let value = self
            .values
            .get(at / ADDRESSES)
            .and_then(|row| row.0.get(at % ADDRESSES))
            .copied()
            .unwrap_or(0);
        (controlled, direct, value)
    }

    fn put(&mut self, at: usize, (controlled, direct, value): (bool, bool, u8)) {
        if let Some(set) = self.controlled.get_mut(at / ADDRESSES) {
            set.put(at % ADDRESSES, controlled);
        }
        if let Some(set) = self.direct.get_mut(at / ADDRESSES) {
            set.put(at % ADDRESSES, direct);
        }
        if let Some(slot) = self
            .values
            .get_mut(at / ADDRESSES)
            .and_then(|row| row.0.get_mut(at % ADDRESSES))
        {
            *slot = value;
        }
    }

    /// The value of `field` at the press as the channel has it, a byte or the word of a
    /// pair, when the play had control of its channel.
    pub fn word(&self, field: Field) -> Option<u16> {
        let (coarse, fine) = field.channels();
        let coarse = coarse?;
        if !has(&self.controlled, coarse) {
            return None;
        }
        let at = |at: usize| {
            self.values
                .get(at / ADDRESSES)
                .and_then(|row| row.0.get(at % ADDRESSES))
                .copied()
        };
        match field {
            Field::Byte(_) => at(coarse).map(u16::from),
            Field::Word(_) => Some(u16::from_be_bytes([at(coarse)?, at(fine?)?])),
        }
    }

    /// Where the Fade in of the next cue of the play starts on `field`: the value at the press
    /// when the play had control of its channel, else the value below.
    pub fn start(&self, field: Field) -> FadeStart {
        let direct = field.channels().0.is_some_and(|at| has(&self.direct, at));
        match self.word(field) {
            Some(word) if direct => FadeStart::OutputDirect(word),
            Some(word) => FadeStart::Output(word),
            None => FadeStart::Below,
        }
    }
}

/// Whether the channel `at`, counted from 0 over the space, is in `sets`, one set for each row.
fn has(sets: &[ChannelSet], at: usize) -> bool {
    (sets.get(at / ADDRESSES)).is_some_and(|set| set.has(at % ADDRESSES))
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
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GrabStarts([Option<(GrabEntry, u8)>; CHANNELS]);

impl GrabStarts {
    pub const NONE: Self = Self([None; CHANNELS]);

    /// The grab at `entry` starts on `field`: the channels of `field` keep their values in
    /// `mixed`, the values of the last frame after the offers.
    pub fn take(&mut self, entry: GrabEntry, field: Field, mixed: &[Levels]) {
        let (coarse, fine) = field.channels();
        for at in [coarse, fine].into_iter().flatten() {
            let value = mixed
                .get(at / ADDRESSES)
                .and_then(|row| row.0.get(at % ADDRESSES));
            if let (Some(start), Some(value)) = (self.0.get_mut(at), value) {
                *start = Some((entry, *value));
            }
        }
    }

    /// The value of `field` at the start of the grab at `entry` as the channel has it, a
    /// byte or the word of a pair, when that grab started on it last.
    pub fn word(&self, entry: GrabEntry, field: Field) -> Option<u16> {
        let at = |at: usize| match self.0.get(at).copied().flatten() {
            Some((by, value)) if by == entry => Some(value),
            Some(_) | None => None,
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

/// Which modifier slots a channel follows, one bit per slot. From the fixture's file
/// (the Rig's rules). A channel that nobody patched follows Blackout only (#5.R4).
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

    /// The slot of group master `at`, counted from 0. `None` from [`GROUP_MASTERS`] on.
    #[must_use]
    pub const fn group_master(at: usize) -> Option<Self> {
        if at < GROUP_MASTERS {
            Some(Self::slot(GROUP_MASTER + at))
        } else {
            None
        }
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

pub(crate) fn scales(levels: [u8; MODIFIERS]) -> [Scale; 1 << MODIFIERS] {
    let mut scales = [Scale::Full; 1 << MODIFIERS];
    for (follows, scale) in (0..=u8::MAX).zip(scales.iter_mut()) {
        *scale = scale_of(Follows(follows), levels);
    }
    scales
}

pub(crate) fn scale_of(follows: Follows, levels: [u8; MODIFIERS]) -> Scale {
    let (mut product, mut whole) = (1_i128, 1_i128);
    for (slot, level) in levels.iter().enumerate() {
        if follows.0 & (1 << slot) != 0 {
            product *= i128::from(*level);
            whole *= 255;
        }
    }
    match product {
        0 => Scale::Dark,
        _ if product == whole => Scale::Full,
        _ => Scale::Part { product, whole },
    }
}

/// Whether Blackout is on, and `levels` without it: the levels that scale a value. Blackout is a
/// step of its own.
fn blackout_apart(mut levels: [u8; MODIFIERS]) -> (bool, [u8; MODIFIERS]) {
    let blackout = levels.get(BLACKOUT) == Some(&0);
    if let Some(level) = levels.get_mut(BLACKOUT) {
        *level = u8::MAX;
    }
    (blackout, levels)
}

/// What a channel or a pair that has `value` and follows `follows` sends while the modifier slots
/// have `levels`: the answer of 1 frame for 1 field. `wide` says that it is a pair.
pub fn mastered(
    (value, dark): (u16, u16),
    (flags, wide): (Flags, bool),
    (follows, levels): (Follows, [u8; MODIFIERS]),
) -> u16 {
    let (blackout, scaled) = blackout_apart(levels);
    let by = (
        blackout && follows.has(Follows::BLACKOUT),
        scale_of(follows, scaled),
    );
    mastered_by((value, dark), (flags, wide), by)
}

/// `value`, moved to `dark` by Blackout when it is `blacked`, else as far as `by` says.
fn mastered_by(
    (value, dark): (u16, u16),
    (flags, wide): (Flags, bool),
    (blacked, by): (bool, Scale),
) -> u16 {
    if blacked {
        dark
    } else {
        scale(value, dark, flags.fades_at(value, wide), by)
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
            let distance = (i128::from(value) - i128::from(dark)) * product;
            let moved = (2 * distance.abs() + whole) / (2 * whole);
            u16::try_from(i128::from(dark) + distance.signum() * moved).unwrap_or(dark)
        }
    }
}

/// Every channel of the space and each intensity after it ([`INTENSITIES`]), 12 bytes
/// each and 22 more for each channel, as a struct of arrays: a pass touches only the arrays
/// it needs. Made once, before the tick starts; the frame writes `value` and `source`, the
/// patch the others (owner decision q1, `docs/design/channel-model.md`).
///
/// A frame visits only the patched channels and the raw holds, so its work follows the
/// rig, not the size of the space: a channel nobody patched or holds stays at its rest, 0,
/// which is also its dark.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Channels {
    /// The byte that goes out. Kept as rows of a universe while outputs take rows. The
    /// rows after the universes hold the intensities.
    pub(crate) value: [Levels; ROWS],
    /// What shows when nothing plays: 0 for an intensity.
    rest: [u8; CHANNELS],
    /// Where a follower goes when its modifiers are at 0: 0 for an intensity.
    pub(crate) dark: [u8; CHANNELS],
    /// The bits of [`Flags`], and the bands of each channel: an intensity fades over all values.
    flags: [u8; SPACE],
    bands: [Bands; CHANNELS],
    pub(crate) follows: [Follows; SPACE],
    pub(crate) source: [SourceTag; SPACE],
    /// `value` without the pictures of the scripts (FX-LAYERS).
    pub(crate) plain: [Levels; ROWS],
    /// What the pictures of the scripts of a play add to its word on a field, in 16 bits, at the
    /// coarse channel of the field, and the play.
    picture: [PictureStep; SPACE],
    pictured: [SourceTag; SPACE],
    /// The light (an index) of a colour channel that its intensity scales ([`Dimmed`]),
    /// else [`NO_LIGHT`].
    pub(crate) light: [u16; CHANNELS],
    /// The dimmer curve and the maximum intensity, in percent, of the fixture of each light with
    /// such a colour channel.
    dimming: [(DimmerCurve, u8); MAX_LIGHTS as usize],
    /// The level of the play that holds such a colour channel in this frame, and the level
    /// of its item: they scale the colour of a light with no intensity.
    levels: [[u8; 2]; CHANNELS],
    /// The fade of the intensity of each light that no dimmer carries, of the play that holds
    /// this intensity in this frame.
    fades: [LightEnds; MAX_LIGHTS as usize],
    /// The highest part of a take that offered the intensity of a light, for each side, also when another
    /// source has it.
    held: [[SourceTag; MAX_LIGHTS as usize]; 2],
    /// The channels that a play holds in this frame with a channel value of its cue, or in a
    /// fade of a colour from or to one (PROGRAMMER-CHANNELS). Such a channel has its value at
    /// the output: the intensity of a cue does not scale it.
    direct: [ChannelSet; MAX_UNIVERSES as usize],
    /// The channels a raw hold set in the last frame: the next frame starts them at rest.
    raw: Raw,
}

/// What the lower of the 2 shows of the decks has on the fields with the highest offer that the upper
/// show offers on too (DECK-SHOWS). The upper show mixes alone on them, from their rest, and
/// [`Channels::join_shows`] then keeps the higher light. There is a place for each field with the highest
/// offer: a dimmer has a channel of its own, and so has a light that no dimmer carries. Only a frame with
/// 2 shows makes it ([`crate::frame`]), because [`Channels`] with it does not fit on a stack.
pub(crate) struct Aside {
    fields: [AsideField; CHANNELS],
    count: usize,
    /// The fields of these with a value at the output, as [`Channels::direct`].
    direct: [ChannelSet; MAX_UNIVERSES as usize],
    /// The fades of these that are the intensity of a light, by light, as [`Channels::fades`].
    fades: [LightEnds; MAX_LIGHTS as usize],
}

impl Aside {
    pub(crate) const NONE: Self = Self {
        fields: [AsideField::NONE; CHANNELS],
        count: 0,
        direct: [ChannelSet::NONE; MAX_UNIVERSES as usize],
        fades: [NO_ENDS; MAX_LIGHTS as usize],
    };
}

/// One field of [`Aside`], in 10 bytes.
#[derive(Clone, Copy)]
struct AsideField {
    coarse: u16,
    /// The fine channel of a pair, else `coarse` again.
    fine: u16,
    value: u16,
    plain: u16,
    source: SourceTag,
}

impl AsideField {
    const NONE: Self = Self {
        coarse: 0,
        fine: 0,
        value: 0,
        plain: 0,
        source: SourceTag::REST,
    };

    fn places(self) -> (usize, Option<usize>) {
        let fine = (self.fine != self.coarse).then_some(usize::from(self.fine));
        (usize::from(self.coarse), fine)
    }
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

/// What pictures add to a word, from -65535 to 65535, in 4 bytes, because [`Channels`] has one for each
/// field and must fit on a stack: 17 bits for this frame, then 15 bits for the end of the
/// Fade in, in steps of 4.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct PictureStep(i32);

impl PictureStep {
    const LOW: i32 = 15;
    const HIGH: i32 = 32 - Self::LOW;
    const END: i32 = 4;

    fn new(InFade { now, to }: InFade<i32>) -> Self {
        let most = i32::from(u16::MAX);
        let [now, to] = [now, to].map(|step| step.clamp(-most, most));
        Self((now << Self::LOW) | ((to / Self::END) & ((1 << Self::LOW) - 1)))
    }

    fn steps(self) -> InFade<i32> {
        InFade {
            now: self.0 >> Self::LOW,
            to: ((self.0 << Self::HIGH) >> Self::HIGH) * Self::END,
        }
    }
}

/// A channel that the intensity of no light scales.
const NO_LIGHT: u16 = u16::MAX;

/// Nobody set a channel: what [`Channels::sources`] gives when it has no channels.
static NOBODY: [SourceTag; CHANNELS] = [SourceTag::REST; CHANNELS];

/// A colour channel, or a pair, of a light that no dimmer carries: after the offers of the
/// plays, the intensity that the Mixer mixed for the light ([`Pair::intensity`]) scales it
/// toward its dark, through the dimmer curve and the maximum intensity of its fixture
/// (A 12). A light with no intensity keeps its colour as it is (A 19).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Dimmed {
    /// The light, an index.
    pub light: u16,
    pub colour: Field,
    pub curve: DimmerCurve,
    pub maximum: u8,
}

/// The raw holds of the last frame, and whether there was one at all: most frames have
/// none, and then the reset and the modifiers walk no universe for them. Applying the
/// holds still looks at each universe's set once.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Raw {
    sets: [ChannelSet; MAX_UNIVERSES as usize],
    any: bool,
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
    /// Every channel has rest 0, dark 0, jumping, no owner, and follows Blackout only.
    /// Under Blackout, a raw hold on a channel that no light uses goes dark.
    pub const NEW: Self = Self {
        value: [Levels::ZERO; ROWS],
        rest: [0; CHANNELS],
        dark: [0; CHANNELS],
        flags: [Flags::NONE.0; SPACE],
        bands: [Flags::NONE.1; CHANNELS],
        follows: [Follows::BLACKOUT; SPACE],
        source: [SourceTag::REST; SPACE],
        plain: [Levels::ZERO; ROWS],
        picture: [PictureStep(0); SPACE],
        pictured: [SourceTag::REST; SPACE],
        light: [NO_LIGHT; CHANNELS],
        dimming: [(DimmerCurve::Linear, 100); MAX_LIGHTS as usize],
        levels: [[u8::MAX; 2]; CHANNELS],
        fades: [NO_ENDS; MAX_LIGHTS as usize],
        held: [[SourceTag::REST; MAX_LIGHTS as usize]; 2],
        direct: [ChannelSet::NONE; MAX_UNIVERSES as usize],
        raw: Raw {
            sets: [ChannelSet::NONE; MAX_UNIVERSES as usize],
            any: false,
        },
    };

    /// The bytes that go out, universe by universe.
    pub fn values(&self) -> &[Levels] {
        self.value
            .get(..usize::from(MAX_UNIVERSES))
            .unwrap_or_default()
    }

    /// Who set each channel of the space this frame, by [`Channel::index`].
    pub fn sources(&self) -> &[SourceTag; CHANNELS] {
        self.source.first_chunk().unwrap_or(&NOBODY)
    }

    /// Who set `at` this frame, counted from 0 over the space: also an intensity after the
    /// channels ([`Pair::intensity`]).
    pub(crate) fn source_of(&self, at: usize) -> Option<SourceTag> {
        self.source.get(at).copied()
    }

    /// Who set `at` this frame.
    pub fn source(&self, at: Channel) -> SourceTag {
        self.source
            .get(at.index())
            .copied()
            .unwrap_or(SourceTag::REST)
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
        for at in old.iter().filter_map(|c| usize::try_from(c.at).ok()) {
            self.set(at, NOBODYS);
            for rows in [&mut self.value, &mut self.plain] {
                if let Some(value) = byte(rows, at) {
                    *value = 0;
                }
            }
            if let Some(source) = self.source.get_mut(at) {
                *source = SourceTag::REST;
            }
        }
        for c in new {
            if let Ok(at) = usize::try_from(c.at) {
                self.set(at, *c);
            }
        }
    }

    fn set(&mut self, at: usize, c: Configured) {
        if let (Some(f), Some(w)) = (self.flags.get_mut(at), self.follows.get_mut(at)) {
            (*f, *w) = (c.flags.0, c.follows);
        }
        if let (Some(r), Some(d), Some(b)) = (
            self.rest.get_mut(at),
            self.dark.get_mut(at),
            self.bands.get_mut(at),
        ) {
            (*r, *d, *b) = (c.rest, c.dark, c.flags.1);
        }
    }

    /// How `at` moves, counted from 0 over the space.
    pub(crate) fn flags(&self, at: usize) -> Option<Flags> {
        let bits = *self.flags.get(at)?;
        let band = self.bands.get(at).copied().unwrap_or(Flags::NONE.1);
        Some(Flags(bits, band))
    }

    /// The colour channels of `old` no longer follow the intensity of a light; each of
    /// `new` follows the intensity of its light. The engine calls this when the patch
    /// changes, not each frame.
    pub fn scaled(&mut self, old: &[Dimmed], new: &[Dimmed]) {
        let mut put = |colour: Field, light: u16| {
            if let (Some(at), _) = colour.channels()
                && let Some(slot) = self.light.get_mut(at)
            {
                *slot = light;
            }
        };
        for dimmed in old {
            put(dimmed.colour, NO_LIGHT);
        }
        for dimmed in new {
            put(dimmed.colour, dimmed.light);
            if let Some(dimming) = self.dimming.get_mut(usize::from(dimmed.light)) {
                *dimming = (dimmed.curve, dimmed.maximum);
            }
        }
    }

    /// The light whose intensity scales the colour channel of `at`, if any ([`Dimmed`]).
    pub(crate) fn light_of(&self, at: Field) -> Option<u16> {
        let (at, _) = at.channels();
        self.light
            .get(at?)
            .copied()
            .filter(|light| *light != NO_LIGHT)
    }

    /// The play with the tag `tag` offered the colour channel of `at`: when it holds the
    /// channel, the channel keeps `levels`, the level of the play and of its item.
    pub(crate) fn hold_levels(&mut self, at: Field, tag: SourceTag, levels: [u8; 2]) {
        let (Some(at), _) = at.channels() else {
            return;
        };
        if self.source.get(at) == Some(&tag)
            && let Some(held) = self.levels.get_mut(at)
        {
            *held = levels;
        }
    }

    /// The channels that a play holds with a channel value of its cue in this frame, or in a
    /// fade of a colour from or to one, one set for each universe.
    pub fn direct(&self) -> &[ChannelSet] {
        &self.direct
    }

    /// Whether the channel `at` is in [`Self::direct`].
    pub(crate) fn is_direct(&self, at: usize) -> bool {
        has(&self.direct, at)
    }

    /// The channel `at` is in [`Self::direct`], or not.
    pub(crate) fn hold_direct(&mut self, at: usize, direct: bool) {
        if let Some(set) = self.direct.get_mut(at / ADDRESSES) {
            set.put(at % ADDRESSES, direct);
        }
    }

    /// Whether the intensity of light `light`, a light that no dimmer carries, is a value of the
    /// programmer in this frame.
    pub(crate) fn grabbed(&self, light: u16) -> bool {
        self.intensity_source(light).is_some_and(SourceTag::is_grab)
    }

    /// Who set the intensity of light `light`, a light that no dimmer carries, in this frame.
    pub(crate) fn intensity_source(&self, light: u16) -> Option<SourceTag> {
        let (coarse, _) = Field::Word(Pair::intensity(light)).channels();
        self.source_of(coarse?)
    }

    /// The part `by` of a take on `side` offers `at`: the last one offers it as the highest.
    pub(crate) fn hold_intensity(&mut self, at: Field, side: Side, by: SourceTag) {
        let [left, right] = &mut self.held;
        let held = match side {
            Side::Left => left,
            Side::Right => right,
        };
        if let Some(held) =
            (at.channels().0.and_then(light_at)).and_then(|light| held.get_mut(light))
        {
            *held = by;
        }
    }

    /// The highest part of the take on `side` that offered the intensity of light `light`, a light that no
    /// dimmer carries, in this frame.
    pub(crate) fn take_intensity(&self, light: u16, side: Side) -> Option<SourceTag> {
        side.of(&self.held).get(usize::from(light)).copied()
    }

    /// The play that holds the intensity `at` of a light that no dimmer carries fades it
    /// between `ends`.
    pub(crate) fn hold_fade(&mut self, at: usize, ends: Ends<Option<u16>>) {
        if let Some(fade) = light_at(at).and_then(|light| self.fades.get_mut(light)) {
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
        if let Some(fade) = light_at(at).and_then(|light| self.fades.get_mut(light)) {
            fade.below = fade.below.max(end(Some(word)));
        }
    }

    /// The intensity of light `light`, a light that no dimmer carries, at each end of a fade of
    /// the play with the tag `by`: the ends of the fade of this intensity when that play holds
    /// it, else the intensity in this frame. `None` where no source offers one (A 19).
    pub(crate) fn intensity_ends(&self, light: u16, by: SourceTag) -> Ends<Option<u16>> {
        match self.fades.get(usize::from(light)) {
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
    pub fn intensity(&self, light: u16) -> Option<u16> {
        let Pair { coarse, fine } = Pair::intensity(light);
        let (coarse, fine) = (usize::try_from(coarse).ok()?, usize::try_from(fine).ok()?);
        let offered = *self.source.get(coarse)? != SourceTag::REST;
        let at = |at: usize| {
            self.value
                .get(at / ADDRESSES)
                .and_then(|row| row.0.get(at % ADDRESSES))
                .copied()
                .unwrap_or(0)
        };
        offered.then(|| u16::from_be_bytes([at(coarse), at(fine)]))
    }

    /// The levels of the play that holds the colour channel `at`: full when no play holds it.
    pub(crate) fn levels_of(&self, at: usize) -> [u8; 2] {
        match self.source.get(at).zip(self.levels.get(at)) {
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
        light: u16,
        (at, fine): (usize, Option<usize>),
        value: u16,
        (intensity, [play, item]): (Option<u16>, [u8; 2]),
    ) -> u16 {
        let wide = |byte: u16| (byte << 8) | byte;
        let dark = word_of(&self.dark, at, fine);
        let (curve, maximum) =
            (self.dimming.get(usize::from(light)).copied()).unwrap_or((DimmerCurve::Linear, 100));
        match intensity {
            Some(intensity) => {
                let by = intensity_scale(dimmed(intensity, curve, maximum));
                match fine {
                    Some(_) => scale(value, dark, true, by),
                    None => scale(wide(value), wide(dark), true, by) >> 8,
                }
            }
            None => {
                let fades = self.flags(at).is_some_and(Flags::fades);
                scale(value, dark, fades, level_scale(play, item))
            }
        }
    }

    /// Each of `colours` scaled by the intensity of its light ([`Self::lit`]). A channel with
    /// its value at the output ([`Self::direct`]) stays, unless the intensity is a value of the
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
        }
    }

    /// The highest offer wins on each of `dimmers` among equals. Called when the patch
    /// changes.
    pub fn highest(&mut self, dimmers: impl IntoIterator<Item = u32>) {
        for at in dimmers
            .into_iter()
            .filter_map(|at| usize::try_from(at).ok())
        {
            if let Some(flags) = self.flags.get_mut(at) {
                *flags |= Flags::HIGHEST.0;
            }
        }
    }

    /// Every patched channel, and every channel a raw hold set last frame, back to its
    /// rest and nobody's. Every other channel is at rest already.
    pub(crate) fn reset(&mut self, patched: &[Configured]) {
        self.direct.fill(ChannelSet::NONE);
        let held = held(&self.raw);
        let ats = patched.iter().filter_map(|c| usize::try_from(c.at).ok());
        for at in ats.chain(held) {
            let rest = self.rest.get(at).copied().unwrap_or(0);
            if let (Some(value), Some(plain), Some(source), Some(pictured)) = (
                byte(&mut self.value, at),
                byte(&mut self.plain, at),
                self.source.get_mut(at),
                self.pictured.get_mut(at),
            ) {
                (*value, *plain) = (rest, rest);
                (*source, *pictured) = (SourceTag::REST, SourceTag::REST);
            }
            if let Some(light) = light_at(at) {
                for held in &mut self.held {
                    if let Some(by) = held.get_mut(light) {
                        *by = SourceTag::REST;
                    }
                }
            }
        }
    }

    /// Each of `limited` (a pair as one word) kept in its limits: a value outside them
    /// goes out as the limit.
    pub(crate) fn limit(&mut self, limited: &[Limited]) {
        for &Limited { field, low, high } in limited {
            let (coarse, fine) = match field {
                Field::Byte(at) => (at, None),
                Field::Word(pair) => (pair.coarse, Some(pair.fine)),
            };
            let (Ok(coarse), Ok(fine)) = (
                usize::try_from(coarse),
                fine.map(usize::try_from).transpose(),
            ) else {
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
        followers: &[Field],
        raw: &[Levels],
        holds: &[ChannelSet],
        levels: [u8; MODIFIERS],
    ) {
        // the raw holds, a universe that has one at a time; `reset` gave last frame's back
        if self.raw.any {
            self.raw.sets.fill(ChannelSet::NONE);
            self.raw.any = false;
        }
        let (blackout, scaled) = blackout_apart(levels);
        let rows = self
            .value
            .iter_mut()
            .zip(self.source.as_chunks_mut::<ADDRESSES>().0);
        let held_rows = raw.iter().zip(holds).zip(self.raw.sets.iter_mut());
        let rules = self
            .follows
            .as_chunks::<ADDRESSES>()
            .0
            .iter()
            .zip(self.dark.as_chunks::<ADDRESSES>().0);
        for (((value, source), ((raw, holds), last)), (follows, dark)) in
            rows.zip(held_rows).zip(rules)
        {
            if *holds == ChannelSet::NONE {
                continue;
            }
            for address in holds.addresses() {
                if let (Some(value), Some(source), Some(raw), Some(follows), Some(dark)) = (
                    value.0.get_mut(address),
                    source.get_mut(address),
                    raw.0.get(address),
                    follows.get(address),
                    dark.get(address),
                ) {
                    *value = if blackout && follows.has(Follows::BLACKOUT) {
                        *dark
                    } else {
                        *raw
                    };
                    *source = SourceTag::RAW;
                }
            }
            *last = *holds;
            self.raw.any = true;
        }
        if levels == [u8::MAX; MODIFIERS] {
            return;
        }
        let by = scales(scaled);
        for field in followers {
            let (coarse, fine) = match *field {
                Field::Byte(at) => (at, None),
                Field::Word(pair) => (pair.coarse, Some(pair.fine)),
            };
            let (Ok(coarse), Ok(fine)) = (
                usize::try_from(coarse),
                fine.map(usize::try_from).transpose(),
            ) else {
                continue;
            };
            let (Some(&follows), Some(flags)) = (self.follows.get(coarse), self.flags(coarse))
            else {
                continue;
            };
            let Some(by) = by.get(usize::from(follows.0)) else {
                continue;
            };
            let dark = word_of(&self.dark, coarse, fine);
            let blacked = blackout && follows.has(Follows::BLACKOUT);
            let value = self.value_word(coarse, fine);
            let out = mastered_by((value, dark), (flags, fine.is_some()), (blacked, *by));
            self.put(coarse, fine, out);
        }
    }

    /// The pictures of the source `tag` add `by` more to its word at `coarse`.
    pub(crate) fn add_picture(&mut self, coarse: usize, tag: SourceTag, by: InFade<i32>) {
        let before = self.picture_of(coarse, tag);
        if let (Some(picture), Some(of)) =
            (self.picture.get_mut(coarse), self.pictured.get_mut(coarse))
        {
            let all = InFade {
                now: before.now.saturating_add(by.now),
                to: before.to.saturating_add(by.to),
            };
            (*picture, *of) = (PictureStep::new(all), tag);
        }
    }

    /// What the pictures of the source `tag` add to its word at `coarse`.
    pub(crate) fn picture_of(&self, coarse: usize, tag: SourceTag) -> InFade<i32> {
        let of = self.pictured.get(coarse).filter(|of| **of == tag);
        (of.and(self.picture.get(coarse))).map_or_else(InFade::default, |step| step.steps())
    }

    /// The upper show of the decks offers on the field `coarse`, which the lower show has: what the
    /// lower show has goes to `aside`, and the field is at rest and nobody's. `false` with no place for it.
    pub(crate) fn set_aside(
        &mut self,
        aside: &mut Aside,
        coarse: usize,
        fine: Option<usize>,
    ) -> bool {
        let (Some(source), Ok(first), Ok(second)) = (
            self.source_of(coarse),
            u16::try_from(coarse),
            u16::try_from(fine.unwrap_or(coarse)),
        ) else {
            return false;
        };
        let field = AsideField {
            coarse: first,
            fine: second,
            value: self.value_word(coarse, fine),
            plain: word_in(&self.plain, coarse, fine),
            source,
        };
        let Some(place) = aside.fields.get_mut(aside.count) else {
            return false;
        };
        *place = field;
        aside.count += 1;
        let direct = self.is_direct(coarse);
        if let Some(set) = aside.direct.get_mut(coarse / ADDRESSES) {
            set.put(coarse % ADDRESSES, direct);
        }
        if let Some(light) = light_at(coarse)
            && let (Some(fade), Some(apart)) = (self.fades.get(light), aside.fades.get_mut(light))
        {
            *apart = *fade;
        }
        let rest = word_of(&self.rest, coarse, fine);
        self.show(coarse, fine, (rest, rest), (SourceTag::REST, false));
        true
    }

    /// The upper show of the decks offered all its parts: each field that the lower show has too
    /// keeps the higher light of the 2 shows, and the upper show on a tie (DECK-SHOWS).
    pub(crate) fn join_shows(&mut self, aside: &mut Aside) {
        for at in 0..core::mem::take(&mut aside.count) {
            if let Some(lower) = aside.fields.get(at) {
                self.join_show(aside, *lower);
            }
        }
    }

    fn join_show(&mut self, aside: &Aside, lower: AsideField) {
        let (coarse, fine) = lower.places();
        let dark = word_of(&self.dark, coarse, fine);
        let upper = self.value_word(coarse, fine);
        let offers = self
            .source_of(coarse)
            .is_some_and(|by| by != SourceTag::REST);
        let stays = offers && upper.abs_diff(dark) >= lower.value.abs_diff(dark);
        // at each end of a fade of the light that stays, the other light still shows when it is higher
        if let Some(light) = light_at(coarse)
            && let (Some(fade), Some(apart)) = (self.fades.get_mut(light), aside.fades.get(light))
        {
            let less = end(offers.then_some(if stays { lower.value } else { upper }));
            let kept = if stays { *fade } else { *apart };
            *fade = Ends {
                below: kept.below.max(less),
                from: kept.from.max(less),
                to: kept.to.max(less),
            };
        }
        if !stays {
            let by = (lower.source, has(&aside.direct, coarse));
            self.show(coarse, fine, (lower.value, lower.plain), by);
        }
    }

    /// The field `coarse` has the word `value`, with `plain` as the word with no picture, from
    /// `source`, and it is a value at the output or not (`direct`).
    fn show(
        &mut self,
        coarse: usize,
        fine: Option<usize>,
        (value, plain): (u16, u16),
        (source, direct): (SourceTag, bool),
    ) {
        self.put(coarse, fine, value);
        put_word(&mut self.plain, coarse, fine, plain);
        self.give(coarse, fine, source);
        for at in core::iter::once(coarse).chain(fine) {
            self.hold_direct(at, direct);
        }
    }

    /// The value at `coarse`, or with `fine` the pair's word.
    pub(crate) fn value_word(&self, coarse: usize, fine: Option<usize>) -> u16 {
        word_in(&self.value, coarse, fine)
    }

    /// `by` gives the value at `coarse`, and at `fine` for a pair.
    pub(crate) fn give(&mut self, coarse: usize, fine: Option<usize>, by: SourceTag) {
        for at in core::iter::once(coarse).chain(fine) {
            if let Some(source) = self.source.get_mut(at) {
                *source = by;
            }
        }
    }

    /// Writes `out` at `coarse`, or with `fine` as a pair's word split last.
    pub(crate) fn put(&mut self, coarse: usize, fine: Option<usize>, out: u16) {
        put_word(&mut self.value, coarse, fine, out);
    }
}

/// Writes `out` in `rows` at `coarse`, or with `fine` as a pair's word.
pub(crate) fn put_word(rows: &mut [Levels], coarse: usize, fine: Option<usize>, out: u16) {
    let [high, low] = out.to_be_bytes();
    let first = if fine.is_some() { high } else { low };
    if let Some(value) = byte(rows, coarse) {
        *value = first;
    }
    if let Some(value) = fine.and_then(|fine| byte(rows, fine)) {
        *value = low;
    }
}

/// The byte at `coarse` of `rows`, or with `fine` the pair's word.
fn word_in(rows: &[Levels], coarse: usize, fine: Option<usize>) -> u16 {
    let at = |at: usize| {
        (rows.get(at / ADDRESSES))
            .and_then(|row| row.0.get(at % ADDRESSES))
            .map_or(0, |byte| *byte)
    };
    fine.map_or_else(
        || u16::from(at(coarse)),
        |fine| u16::from_be_bytes([at(coarse), at(fine)]),
    )
}

/// The byte at `coarse` of `bytes`, or with `fine` the pair's word.
fn word_of(bytes: &[u8], coarse: usize, fine: Option<usize>) -> u16 {
    let at = |at: usize| bytes.get(at).copied().unwrap_or(0);
    fine.map_or_else(
        || u16::from(at(coarse)),
        |fine| u16::from_be_bytes([at(coarse), at(fine)]),
    )
}

/// The byte of channel `at` (counted from 0 over the space) in rows of a universe.
fn byte(rows: &mut [Levels], at: usize) -> Option<&mut u8> {
    rows.get_mut(at / ADDRESSES)?.0.get_mut(at % ADDRESSES)
}

/// The channels raw holds set in the last frame, counted from 0 over the space. None at
/// all when there was none: no universe is walked.
fn held(raw: &Raw) -> impl Iterator<Item = usize> + '_ {
    let sets: &[ChannelSet] = if raw.any { &raw.sets } else { &[] };
    (0..)
        .zip(sets)
        .filter(|(_, set)| **set != ChannelSet::NONE)
        .flat_map(|(universe, set)| {
            set.addresses()
                .map(move |address| universe * ADDRESSES + address)
        })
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

/// The raw holds after `change`: `levels` are the levels of the raw channels, `holds` which of
/// them are held, one of each for each universe. A channel that is not held is at 0. The tick
/// and the front each have them, and this is the only place that changes them.
pub fn hold_raw(levels: &mut [Levels], holds: &mut [ChannelSet], change: RawChange) {
    let mut each = |universe: u16, set: ChannelSet, value: Option<u8>| {
        for at in set.channels(universe) {
            put_raw(levels, holds, at, value);
        }
    };
    match change {
        RawChange::Hold {
            universe,
            set,
            value,
        } => each(universe, set, Some(value)),
        RawChange::Leave { universe, set, .. } => each(universe, set, None),
        RawChange::Clear => {
            levels.fill(Levels::ZERO);
            holds.fill(ChannelSet::NONE);
        }
    }
}

/// The raw channel `at`, counted from 0 over the space, is held at `value`, or not held.
fn put_raw(levels: &mut [Levels], holds: &mut [ChannelSet], at: usize, value: Option<u8>) {
    if let (Some(level), Some(set)) = (byte(levels, at), holds.get_mut(at / ADDRESSES)) {
        *level = value.unwrap_or(0);
        set.put(at % ADDRESSES, value.is_some());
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

/// Every channel whose level differs between `before` and `after`.
pub fn changes<'a>(
    before: &'a [Levels],
    after: &'a [Levels],
) -> impl Iterator<Item = ChannelLevel> + 'a {
    (1..)
        .zip(before.iter().zip(after))
        .flat_map(|(universe, (old, new))| {
            (1..)
                .zip(old.0.iter().zip(new.0.iter()))
                .filter(|(_, (old, new))| old != new)
                .map(move |(address, (_, value))| ChannelLevel {
                    universe,
                    address,
                    value: *value,
                })
        })
}
