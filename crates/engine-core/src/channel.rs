//! Where a level goes: universes, addresses and the buffers that hold their levels.
//!
//! A client counts universes and addresses from 1. [`ChannelNumbers::check`] is the
//! only way to a [`Channel`], so inside the engine every channel exists.

use crate::{DimmerCurve, GrabEntry, Refusal};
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
    /// The level this channel holds in `universes`.
    pub(crate) fn level(self, universes: &mut [Levels]) -> Option<&mut u8> {
        universes
            .get_mut(usize::from(self.universe))?
            .0
            .get_mut(usize::from(self.address))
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
pub(crate) const GROUP_MASTER: usize = 2;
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
        if entry < crate::mix::SOURCES {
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

    /// Whether its channel, the coarse channel of a pair, is in `sets`, one set for each
    /// universe. After this it is not in them.
    pub fn take_from(self, sets: &mut [ChannelSet]) -> bool {
        let Some(at) = self.channels().0 else {
            return false;
        };
        let Some(set) = sets.get_mut(at / ADDRESSES) else {
            return false;
        };
        let had = set.has(at % ADDRESSES);
        set.put(at % ADDRESSES, false);
        had
    }
}

/// The output at a press on Go or Back of a play (A 55): the channels that the play had
/// control of in the last frame, one set for each row ([`ROWS`]), and the value of each
/// channel in that frame after the offers of the plays, before the intensity of a light
/// scales its colour ([`Dimmed`]), limits, raw holds and modifiers. The rows after the
/// universes hold the intensities of the lights that no dimmer carries. The next cue of the
/// play fades from there.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AtPress {
    controlled: [ChannelSet; ROWS],
    values: [Levels; ROWS],
}

impl AtPress {
    pub const NONE: Self = Self {
        controlled: [ChannelSet::NONE; ROWS],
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
            self.put(from, (false, 0));
        }
        for (from, to) in channel_pairs(moves) {
            self.put(to, before.get(from));
        }
    }

    /// Whether the play had control of channel `at` (counted from 0 over the space), and its
    /// value at the press.
    fn get(&self, at: usize) -> (bool, u8) {
        let controlled = self
            .controlled
            .get(at / ADDRESSES)
            .is_some_and(|set| set.has(at % ADDRESSES));
        let value = self
            .values
            .get(at / ADDRESSES)
            .and_then(|row| row.0.get(at % ADDRESSES))
            .copied()
            .unwrap_or(0);
        (controlled, value)
    }

    fn put(&mut self, at: usize, (controlled, value): (bool, u8)) {
        if let Some(set) = self.controlled.get_mut(at / ADDRESSES) {
            set.put(at % ADDRESSES, controlled);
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
        if !self
            .controlled
            .get(coarse / ADDRESSES)?
            .has(coarse % ADDRESSES)
        {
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
/// fader of a cue stack scales it (A 45). Bits 4 to 7 are zero.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Flags(pub(crate) u8);

impl Flags {
    /// Jumps, latest wins, no pair.
    pub const NONE: Self = Self(0);
    pub const FADE: Self = Self(1);
    pub const HIGHEST: Self = Self(1 << 1);
    pub const PAIR: Self = Self(1 << 2);
    pub const INTENSITY: Self = Self(1 << 3);

    /// These flags and `other`'s.
    #[must_use]
    pub const fn with(self, other: Self) -> Self {
        Self(self.0 | other.0)
    }

    /// Whether it fades between values, else jumps.
    pub const fn fades(self) -> bool {
        self.0 & Self::FADE.0 != 0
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
fn intensity_scale(intensity: u16) -> Scale {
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

/// Every channel of the space and each intensity after it ([`INTENSITIES`]), 7 bytes
/// each and 4 more for each channel, as a struct of arrays: a pass touches only the arrays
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
    /// What shows when nothing plays.
    pub(crate) rest: [u8; SPACE],
    /// Where a follower goes when its modifiers are at 0.
    pub(crate) dark: [u8; SPACE],
    pub(crate) flags: [Flags; SPACE],
    pub(crate) follows: [Follows; SPACE],
    pub(crate) source: [SourceTag; SPACE],
    /// The light (an index) of a colour channel that its intensity scales ([`Dimmed`]),
    /// else [`NO_LIGHT`].
    pub(crate) light: [u16; CHANNELS],
    /// The level of the play that holds such a colour channel in this frame, and the level
    /// of its item: they scale the colour of a light with no intensity.
    levels: [[u8; 2]; CHANNELS],
    /// The channels a raw hold set in the last frame: the next frame starts them at rest.
    raw: Raw,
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

impl Channels {
    /// Every channel has rest 0, dark 0, jumping, no owner, and follows Blackout only.
    /// Under Blackout, a raw hold on a channel that no light uses goes dark.
    pub const NEW: Self = Self {
        value: [Levels::ZERO; ROWS],
        rest: [0; SPACE],
        dark: [0; SPACE],
        flags: [Flags::NONE; SPACE],
        follows: [Follows::BLACKOUT; SPACE],
        source: [SourceTag::REST; SPACE],
        light: [NO_LIGHT; CHANNELS],
        levels: [[u8::MAX; 2]; CHANNELS],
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
            if let Some(value) = byte(&mut self.value, at) {
                *value = 0;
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
        if let (Some(r), Some(d), Some(f), Some(w)) = (
            self.rest.get_mut(at),
            self.dark.get_mut(at),
            self.flags.get_mut(at),
            self.follows.get_mut(at),
        ) {
            (*r, *d, *f, *w) = (c.rest, c.dark, c.flags, c.follows);
        }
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

    /// Each of `colours` scaled toward its dark by the intensity of its light, through the
    /// dimmer curve and the maximum intensity of its fixture. A byte scales as the 16-bit
    /// word of the byte and takes the high byte of the result: a value that the intensity
    /// scaled before the mix gives the same byte. A light with no intensity in this frame
    /// keeps its colour, scaled by the levels of the play that holds each colour channel,
    /// as the level of a play scales an intensity (A 19, A 45).
    pub(crate) fn dim_colours(&mut self, colours: &[Dimmed]) {
        let wide = |byte: u16| (byte << 8) | byte;
        for colour in colours {
            let (Some(at), fine) = colour.colour.channels() else {
                continue;
            };
            let (value, dark) = (self.value_word(at, fine), word_of(&self.dark, at, fine));
            let out = match self.intensity(colour.light) {
                Some(intensity) => {
                    let by = intensity_scale(dimmed(intensity, colour.curve, colour.maximum));
                    match fine {
                        Some(_) => scale(value, dark, true, by),
                        None => scale(wide(value), wide(dark), true, by) >> 8,
                    }
                }
                None => match (
                    self.source.get(at).copied(),
                    self.levels.get(at).copied(),
                    self.flags.get(at).copied(),
                ) {
                    (Some(tag), Some([play, item]), Some(flags)) if tag != SourceTag::REST => {
                        scale(value, dark, flags.fades(), level_scale(play, item))
                    }
                    _ => continue,
                },
            };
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
                *flags = flags.with(Flags::HIGHEST);
            }
        }
    }

    /// Every patched channel, and every channel a raw hold set last frame, back to its
    /// rest and nobody's. Every other channel is at rest already.
    pub(crate) fn reset(&mut self, patched: &[Configured]) {
        let held = held(&self.raw);
        let ats = patched.iter().filter_map(|c| usize::try_from(c.at).ok());
        for at in ats.chain(held) {
            if let (Some(value), Some(rest), Some(source)) = (
                byte(&mut self.value, at),
                self.rest.get(at),
                self.source.get_mut(at),
            ) {
                (*value, *source) = (*rest, SourceTag::REST);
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
        // Blackout is on or off: 0 or 255
        let blackout = levels.get(BLACKOUT) == Some(&0);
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
        let mut scaled = levels;
        if let Some(level) = scaled.get_mut(BLACKOUT) {
            *level = u8::MAX;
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
            let (Some(&follows), Some(&flags)) = (self.follows.get(coarse), self.flags.get(coarse))
            else {
                continue;
            };
            let Some(by) = by.get(usize::from(follows.0)) else {
                continue;
            };
            let dark = word_of(&self.dark, coarse, fine);
            let out = if blackout && follows.has(Follows::BLACKOUT) {
                dark
            } else {
                let value = self.value_word(coarse, fine);
                scale(value, dark, flags.fades(), *by)
            };
            self.put(coarse, fine, out);
        }
    }

    /// The value at `coarse`, or with `fine` the pair's word.
    fn value_word(&mut self, coarse: usize, fine: Option<usize>) -> u16 {
        let mut at = |at: usize| byte(&mut self.value, at).map_or(0, |b| *b);
        match fine {
            Some(fine) => u16::from_be_bytes([at(coarse), at(fine)]),
            None => u16::from(at(coarse)),
        }
    }

    /// Writes `out` at `coarse`, or with `fine` as a pair's word split last.
    fn put(&mut self, coarse: usize, fine: Option<usize>, out: u16) {
        let [high, low] = out.to_be_bytes();
        match fine {
            Some(fine) => {
                if let Some(value) = byte(&mut self.value, coarse) {
                    *value = high;
                }
                if let Some(value) = byte(&mut self.value, fine) {
                    *value = low;
                }
            }
            None => {
                if let Some(value) = byte(&mut self.value, coarse) {
                    *value = low;
                }
            }
        }
    }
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

    fn put(&mut self, address: usize, on: bool) {
        if let Some(word) = self.0.get_mut(address / 64) {
            let bit = 1 << (address % 64);
            *word = if on { *word | bit } else { *word & !bit };
        }
    }
}

impl Channel {
    /// Puts this channel in `sets`, or takes it out.
    pub(crate) fn mark(self, sets: &mut [ChannelSet], on: bool) {
        if let Some(set) = sets.get_mut(usize::from(self.universe)) {
            set.put(usize::from(self.address), on);
        }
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
