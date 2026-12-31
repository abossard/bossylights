//! The channel model (`docs/design/channel-model.md`): a mode at a channel becomes the
//! config of each channel, the pairs of coarse and fine bytes, and the compounds the
//! screens hold typed values for. A calculation off the tick: the tick sees bytes and
//! pairs, never a fixture.
//!
//! ```text
//! mode + first channel + channels of the engine --lower--> Lowered | PastTheEnd
//! ```
//!
//! The channels of a mode are `first`, `first + 1`, … in one flat space: no universe and
//! no stride. Defaults come from the declared colour, else the preset, else the group.
//! A group-only Intensity channel may name an ordinary brightness control. Its ranges
//! and fixture context distinguish dimmers from pumps, selectors and combined modes.
//!
//! | Function | Follows | Dark | Change |
//! |---|---|---|---|
//! | any that [drives a laser](Channel::drives_a_laser) | master and blackout | its dark value, which is its rest too | jump |
//! | dimmer | master and blackout | the end of its band at 0% | fade in [the values that dim](Channel::dims_over), else jump: a strobe stays as set until its level is 0 |
//! | shutter in a mode with no dimmer and no emitter | master and blackout | the first range that is closed or says dark | jump |
//! | red, green, blue, white, amber, UV, lime, indigo | master and blackout, none when a dimmer carries it | 0 | fade |
//! | cyan, magenta, yellow | master and blackout, none when a dimmer carries it | 255 | fade |
//! | shutter | blackout, none without a range marked closed | the first byte of that range | jump |
//! | hue to colour temperature, plain pan or tilt, zoom, focus, iris, frost | none | 0 | fade |
//! | mixed pan or tilt | none | 0 | jump between modes; XY uses the positional band |
//! | strobe, wheels, gobo, prism, speed, effect, control, nothing, other | none | 0 | jump by default |
//!
//! A single full-byte variable band fades. With no ranges, a directional movement
//! speed, strobe rate or prism rotation preset fades, as does a fog pump with a dimmer preset.
//!
//! - [Roles](Channel::role) resolve fixture declarations and evidenced channel names. An old channel with no declarations starts independent.
//! - A declared colour is an emitter. On Smoke and Hazer fixtures an uncoloured dimmer
//!   preset controls light when it is plain and shares a head or beam section with an
//!   emitter, or is plain in a mode with neither and an emitter. Otherwise it controls fog.
//! - A coarse dimmer carries the emitters in every head that lists it. A dimmer listed in
//!   no head carries the other emitters, including emitters listed in no head.
//! - The dark word of a dimmer is the 0% end of its band, also with a Closed range: one value
//!   for rest, 0%, Grand Master 0% and Blackout. Rising: a low byte of 0, falling: 255.
//! - `travel`: a mixed pan or tilt is positional only over one proved interval. For
//!   other controls the first running range gives the bounds, else the whole byte.
//! - `rest`: dark for a dimmer, a laser and each channel that is the brightness of its light,
//!   the bypass for a colour wheel over a colour mix, the middle for a pan or a tilt that goes to
//!   a position and has no default, the largest opening for an iris with no default
//!   ([`ControlLines::open_iris`]), else [`Channel::at_rest`]. Ties: latest wins.
//! - Fines claim coarses in three passes: `ActsOn`, matching preset, then adjacency.
//!   Each pass uses channel order. Both bytes must share heads, colour and fog status.
//!   A coarse can be claimed once. A wheel selector alone cannot pair with an index alone.
//!
//! | Evidence for a fine | Coarse to join |
//! |---|---|
//! | `ActsOn` | Try the other channels with the same target, or the target itself if there are none. The target takes the place of the group. Join the only fit, or the fit right before the fine. Otherwise stay single |
//! | One matching free coarse before the fine, or one right after it that is the only free coarse of its preset family in the mode | That coarse, unless another free coarse of the fine's group, heads and colour is right before the fine |
//! | Several matching free coarses before the fine | The matching coarse right before the fine, unless another fine follows |
//! | No matching preset, or no preset on the fine | The coarse of its group right before the fine, unless coarses and fines come in blocks. A fine with a preset can use this rule only when the coarse has none |
//! | Any other case | The fine stays a single byte. A declared emitter follows its own head's dimmer rules |
//!
//! Matching presets pair regardless of steps. They match by control, ignoring travel
//! direction, `Master` and the X/Pan and Y/Tilt aliases. For `ActsOn` and adjacency,
//! a fine with steps needs the same range kinds in order. A plain fine fits any range
//! shape: it has no ranges, one unnamed range or one full-byte range.
//! A block has a free lookalike right before the coarse (same group, preset and range shape)
//! and another fine of the same group right after the fine.
//!
//! A joined fine keeps its rest, takes the low byte of the pair's dark, and inherits
//! the coarse byte's follows, change and travel.
//!
//! | Compound | One per |
//! |---|---|
//! | `Byte` | every channel, including both halves of a pair |
//! | `Word` | pair, immediately after its coarse channel's `Byte` |
//! | `Xy` | head with a pan and a tilt: the first of each |
//! | `Rgb`, `Rgbw`, `Rgba`, `Cmy` | head whose coarse colour channels are exactly these, one each |
//! | `Components` | head with 2 to 8 other coarse colour channels, and separately with 2 to 8 of hue, saturation, lightness and value. Every coarse byte, in channel order: two of one role (warm and cold white) are two entries |
//! | `Slot` | named ranges on a jump channel or a channel with a variable band. Selection uses [`slot_byte`]. A sweep retains its inclusive limits and direction |

pub(super) mod axis;
pub(super) mod ranges;

use crate::capabilities::Wheels;
use crate::controls::ControlLines;
use crate::heads;
use crate::taken::Taken;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::string::String;
use alloc::vec;
use alloc::vec::Vec;
use core::mem::{Discriminant, discriminant};
use fixture_library::{Byte, Channel, Degrees, Direction, Does, Function, Mode};

pub use crate::capabilities::slot_byte;

/// A mode at a channel, lowered.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Lowered {
    /// One per channel of the mode, in its order.
    pub channels: Vec<Config>,
    /// Each coarse byte with its fine byte, by coarse byte.
    pub pairs: Vec<Pair>,
    /// Bytes and words first, in channel order, then per head (the fixture's own first):
    /// position, colour, hue/saturation components, slots.
    pub compounds: Vec<Compound>,
}

impl Lowered {
    /// Set the reply's ties label on both bytes of each compiled dimmer field.
    #[must_use]
    pub fn with_dimmer_ties(mut self, dimmers: impl Iterator<Item = Field>, ties: Ties) -> Self {
        let dimmers: BTreeSet<_> = dimmers
            .flat_map(|field| match field {
                Field::Byte(at) => [Some(at), None],
                Field::Word(pair) => [Some(pair.coarse), Some(pair.fine)],
            })
            .flatten()
            .collect();
        for config in &mut self.channels {
            if dimmers.contains(&config.at) {
                config.ties = ties;
            }
        }
        self
    }
}

/// The config of one channel.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Config {
    pub at: u32,
    /// Absolute address of the channel this control acts on, as its QXF mode declares.
    pub acts_on: Option<u32>,
    /// What shows when nothing plays.
    pub rest: u8,
    /// Where it goes when what it follows is at 0, and the zero of its brightness.
    pub dark: u8,
    pub change: Change,
    /// The lowest and the highest value that fade and follow a level, as
    /// [`Channel::dims_over`] says. Each other value jumps and stays as set.
    pub fades: [u8; 2],
    pub ties: Ties,
    pub follows: Follows,
    /// Where a normalised value lands, for [`to_native`].
    pub travel: Travel,
}

/// How a channel goes from one value to the next.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Change {
    Fade,
    /// Wheels, shutters, modes: never through the values between.
    Jump,
}

/// Who wins among equals.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ties {
    Latest,
    /// The greater brightness, the distance from `dark`.
    Highest,
}

// The modifiers a channel follows, one bit per slot: the tick's own type.
use engine_core::Follows;

/// Master and Blackout.
const BOTH: Follows = Follows::MASTER.with(Follows::BLACKOUT);

/// The bytes a channel's values run over, and which way.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Travel {
    pub low: u8,
    pub high: u8,
    pub sense: Sense,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sense {
    /// More of what it does as the value rises.
    Rising,
    Falling,
}

// One value of a compound: a channel, or a coarse and fine pair as one 16-bit value.
use engine_core::{Field, Pair};

/// A byte or a word, for [`to_native`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Width {
    Byte,
    Word,
}

/// Channels a typed value is set on.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Compound {
    /// The head, counted from 0. `None` for the fixture's own channels.
    pub head: Option<u16>,
    pub shape: Shape,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Shape {
    Byte(u32),
    Word(Pair),
    Xy {
        pan: Field,
        tilt: Field,
        degrees: Option<Degrees>,
    },
    Rgb([Field; 3]),
    Rgbw([Field; 4]),
    Rgba([Field; 4]),
    Cmy([Field; 3]),
    Slot {
        at: u32,
        slots: Vec<Slot>,
    },
    /// Named by what each does, in channel order.
    Components(Vec<(Function, Field)>),
}

/// A named value of a channel.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Slot {
    pub label: String,
    pub byte: u8,
    /// Inclusive native limits and direction when the selected band adjusts a rate or amount.
    pub sweep: Option<Travel>,
}

/// The mode's `channels` run past the last channel of the engine.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PastTheEnd {
    pub channels: usize,
}

/// The channels of `mode` from `first`, checked against the `space` channels of the engine.
pub fn lower(mode: &Mode, first: u32, space: u32) -> Result<Lowered, PastTheEnd> {
    let channels = mode.channels.len();
    let taken = Taken::run(first, channels);
    match taken.end() <= space {
        true => Ok(lower_on(&ControlLines::shipped(), mode, &taken)),
        false => Err(PastTheEnd { channels }),
    }
}

/// The channels of `mode` on the channels `taken`. `lines`: the controls of the configuration.
pub(crate) fn lower_on(lines: &ControlLines, mode: &Mode, taken: &Taken) -> Lowered {
    let at = |index: usize| taken.at(index).unwrap_or(u32::MAX);
    let carried = carries(&mode.channels, mode.heads());
    let heads = heads(mode);
    let mut groups: BTreeMap<Option<usize>, Vec<(usize, &Channel)>> = BTreeMap::new();
    for ((index, channel), head) in mode.channels.iter().enumerate().zip(&heads) {
        groups.entry(*head).or_default().push((index, channel));
    }
    let fine_of = pair_bytes(mode);
    let joined: BTreeMap<usize, usize> = fine_of.iter().map(|(&c, &f)| (f, c)).collect();
    let field = |index: usize| match fine_of.get(&index) {
        Some(&fine) => Field::Word(Pair {
            coarse: at(index),
            fine: at(fine),
        }),
        None => Field::Byte(at(index)),
    };

    // every channel but a joined fine byte, with the dark of its pair
    let mut own: BTreeMap<usize, (Config, u16)> = BTreeMap::new();
    let mut compounds = Vec::new();
    let mut by_head = Vec::new();
    let every: Vec<(usize, &Channel)> = mode.channels.iter().enumerate().collect();
    for (head, group) in &groups {
        // the macro of a fixture stays off when its heads mix the colour
        let beside = if head.is_none() { &every } else { group };
        let head = head.and_then(|head| u16::try_from(head).ok());
        let mut choices = Vec::new();
        for (&(index, channel), rest) in group.iter().zip(rests(lines, group, beside)) {
            if joined.contains_key(&index) {
                continue;
            }
            let role = channel.role();
            let axis =
                matches!(role, Function::Pan | Function::Tilt).then(|| axis::classify(channel));
            let (mut change, slots) = ranges::controls(channel, &role, axis, change(&role));
            let carry = carried.get(index).copied().unwrap_or(Carry::Lit);
            let is_shutter =
                carry == Carry::Intensity && !is_colour(&role) && role != Function::Value;
            if channel.drives_a_laser() || is_shutter {
                change = Change::Jump;
            }
            if !slots.is_empty() {
                choices.push(Compound {
                    head,
                    shape: Shape::Slot {
                        at: at(index),
                        slots,
                    },
                });
            }
            let travel = match axis {
                Some(axis) => axis
                    .travel()
                    .unwrap_or_else(|| Travel::full(channel.direction)),
                None => travel(channel),
            };
            let (follows, dark) = rule(channel, &mode.channels, &role, carry, travel);
            let [dark_coarse, _] = dark.to_be_bytes();
            let config = Config {
                at: at(index),
                acts_on: channel
                    .declared
                    .acts_on
                    .map(|target| at(usize::from(target))),
                rest: if carry == Carry::RestsOpen {
                    travel.high
                } else if rests_dark(channel, &role, follows) {
                    dark_coarse
                } else {
                    rest
                },
                dark: dark_coarse,
                change,
                fades: channel.dims_over(),
                ties: Ties::Latest,
                follows,
                travel,
            };
            own.insert(index, (config, dark));
        }
        let first_of = |function: &Function| {
            group
                .iter()
                .find(|(_, c)| c.role() == *function && has_position(c))
                .map(|&(index, _)| field(index))
        };
        if let (Some(pan), Some(tilt)) = (first_of(&Function::Pan), first_of(&Function::Tilt)) {
            by_head.push(Compound {
                head,
                shape: Shape::Xy {
                    pan,
                    tilt,
                    degrees: mode.degrees,
                },
            });
        }
        if let Some(shape) = colour(components(group, field, is_colour)) {
            by_head.push(Compound { head, shape });
        }
        let hsv = components(group, field, |role| {
            matches!(
                role,
                Function::Hue | Function::Saturation | Function::Lightness | Function::Value
            )
        });
        if (2..=8).contains(&hsv.len()) {
            by_head.push(Compound {
                head,
                shape: Shape::Components(hsv),
            });
        }
        by_head.extend(choices);
    }

    let mut channels = Vec::with_capacity(mode.channels.len());
    for (index, channel) in mode.channels.iter().enumerate() {
        let laser = channel.drives_a_laser();
        let config = match joined
            .get(&index)
            .and_then(|&coarse| Some((coarse, own.get(&coarse)?)))
        {
            Some((of, &(coarse, dark))) => {
                let [_, dark_fine] = dark.to_be_bytes();
                // a shared dimmer that rests open rests at the end of its word
                let open = carried.get(of) == Some(&Carry::RestsOpen);
                let dark = mode
                    .channels
                    .get(of)
                    .is_some_and(|c| rests_dark(c, &c.role(), coarse.follows))
                    .then_some(dark_fine);
                Config {
                    at: at(index),
                    rest: if laser {
                        channel.dark_of_a_laser(&mode.channels)
                    } else if open {
                        u8::MAX
                    } else {
                        dark.or(channel.default).unwrap_or(0)
                    },
                    dark: if laser {
                        channel.dark_of_a_laser(&mode.channels)
                    } else {
                        dark_fine
                    },
                    acts_on: channel
                        .declared
                        .acts_on
                        .map(|target| at(usize::from(target))),
                    ..coarse
                }
            }
            None => match own.get(&index) {
                Some(&(config, _)) => config,
                None => continue,
            },
        };
        channels.push(config);
        let head = heads
            .get(index)
            .copied()
            .flatten()
            .and_then(|head| u16::try_from(head).ok());
        compounds.push(Compound {
            head,
            shape: Shape::Byte(config.at),
        });
        if let Field::Word(pair) = field(index) {
            compounds.push(Compound {
                head,
                shape: Shape::Word(pair),
            });
        }
    }
    compounds.extend(by_head);
    Lowered {
        channels,
        pairs: fine_of
            .iter()
            .map(|(&coarse, &fine)| Pair {
                coarse: at(coarse),
                fine: at(fine),
            })
            .collect(),
        compounds,
    }
}

/// The middle of a pan or a tilt that goes to a position. A head with no position looks there.
fn middle(channel: &Channel) -> Option<u8> {
    let axis = matches!(channel.role(), Function::Pan | Function::Tilt);
    let travel = axis.then(|| axis::classify(channel).travel())??;
    Some((travel.low / 2) + (travel.high / 2) + 1)
}

/// The rest byte of each channel of a head that is not the brightness of its light. `beside`
/// are the channels that mix the colour of the head ([`Wheels::of`]).
fn rests(
    lines: &ControlLines,
    group: &[(usize, &Channel)],
    beside: &[(usize, &Channel)],
) -> Vec<u8> {
    let wheels = Wheels::of(group, beside);
    group
        .iter()
        .map(|&(_, c)| match c.byte {
            Byte::Coarse => (wheels.rest(c))
                .or_else(|| {
                    let free = c.default.is_none();
                    free.then(|| middle(c).or_else(|| lines.open_iris(c)))
                        .flatten()
                })
                .unwrap_or_else(|| c.at_rest()),
            Byte::Fine => c.default.unwrap_or(0),
        })
        .collect()
}

/// Declared facts used to find a fine byte's partner. A channel can belong to several heads.
struct PairChannel<'a> {
    byte: Byte,
    colour: Option<Function>,
    fog: bool,
    acts_on: Option<u16>,
    preset: Option<&'a str>,
    family: Option<String>,
    group: Option<&'a str>,
    ranges: Vec<Option<Discriminant<Does>>>,
    wheel: Wheel,
    heads: Vec<usize>,
}

#[derive(Clone, Copy)]
enum Wheel {
    Neither,
    Index,
    Slots,
    IndexAndSlots,
}

impl Wheel {
    fn of(channel: &Channel) -> Self {
        let index = channel.declared.is_index_preset()
            || channel
                .ranges
                .iter()
                .any(|r| matches!(r.does, Some(Does::Rotation(_))));
        let slots = channel.ranges.iter().any(|r| {
            matches!(
                r.does,
                Some(
                    Does::Gobo { .. }
                        | Does::Color(_)
                        | Does::Colors(_, _)
                        | Does::Prism { .. }
                        | Does::PrismOff
                )
            )
        });
        match (index, slots) {
            (false, false) => Self::Neither,
            (true, false) => Self::Index,
            (false, true) => Self::Slots,
            (true, true) => Self::IndexAndSlots,
        }
    }

    fn can_pair(self, other: Self) -> bool {
        !matches!(
            (self, other),
            (Self::Slots, Self::Index) | (Self::Index, Self::Slots)
        )
    }
}

impl<'a> PairChannel<'a> {
    fn new(channel: &'a Channel) -> Self {
        let declared = &channel.declared;
        let ranges = if channel.is_plain() {
            Vec::new()
        } else {
            channel
                .ranges
                .iter()
                .map(|r| r.does.as_ref().map(discriminant))
                .collect()
        };
        Self {
            byte: channel.byte,
            colour: declared.emitter_colour(),
            fog: channel.is_fog_dimmer(),
            acts_on: declared.acts_on,
            preset: declared.preset_stem(),
            family: declared.pairing_family(),
            group: declared.pairing_group(),
            ranges,
            wheel: Wheel::of(channel),
            heads: Vec::new(),
        }
    }

    fn of_mode(mode: &'a Mode) -> Vec<Self> {
        let mut channels: Vec<_> = mode.channels.iter().map(Self::new).collect();
        for (head, numbers) in mode.heads().iter().enumerate() {
            for &number in numbers {
                if let Some(channel) = channels.get_mut(usize::from(number)) {
                    channel.heads.push(head);
                }
            }
        }
        channels
    }

    fn open(&self, i: usize, coarse: &Self, taken: &BTreeMap<usize, usize>) -> bool {
        coarse.byte == Byte::Coarse
            && coarse.heads == self.heads
            && coarse.colour == self.colour
            && coarse.fog == self.fog
            && !taken.contains_key(&i)
    }

    fn free(&self, i: usize, coarse: &Self, taken: &BTreeMap<usize, usize>) -> bool {
        self.open(i, coarse, taken) && coarse.wheel.can_pair(self.wheel)
    }

    fn fits(&self, i: usize, coarse: &Self, taken: &BTreeMap<usize, usize>) -> bool {
        self.free(i, coarse, taken) && (self.ranges.is_empty() || self.ranges == coarse.ranges)
    }

    fn same_group(&self, other: &Self) -> bool {
        self.group.is_some() && self.group == other.group
    }

    fn acts_on_partner(
        &self,
        fine: usize,
        channels: &[Self],
        taken: &BTreeMap<usize, usize>,
    ) -> Option<usize> {
        let named = self.acts_on?;
        // Even a fine sibling means the parent itself is not the target.
        let mut siblings = channels
            .iter()
            .enumerate()
            .filter(|&(i, c)| i != fine && c.acts_on == Some(named))
            .peekable();
        if siblings.peek().is_none() {
            let i = usize::from(named);
            return self.fits(i, channels.get(i)?, taken).then_some(i);
        }
        let mut fitting = siblings.filter(|&(i, c)| self.fits(i, c, taken));
        let (first, _) = fitting.next()?;
        if fitting.next().is_none() {
            return Some(first);
        }
        let (i, c) = before(channels, fine)?;
        (c.acts_on == Some(named) && self.fits(i, c, taken)).then_some(i)
    }

    fn preset_partner(
        &self,
        fine: usize,
        channels: &[Self],
        taken: &BTreeMap<usize, usize>,
    ) -> Option<PresetMatch> {
        if self.acts_on.is_some() {
            return None;
        }
        let Some(family) = &self.family else {
            return Some(PresetMatch::TryAdjacent);
        };
        let matches = |i, c: &Self| c.family.as_ref() == Some(family) && self.free(i, c, taken);
        let mut matching = channels
            .iter()
            .enumerate()
            .filter_map(|(i, c)| matches(i, c).then_some(i));
        let Some(first) = matching.next() else {
            return Some(PresetMatch::TryAdjacent);
        };
        let second = matching.next();
        let adjacent = before(channels, fine);
        if second.is_some_and(|i| i < fine) {
            let fine_after = channels.get(fine + 1).is_some_and(|c| c.byte == Byte::Fine);
            return Some(match adjacent {
                Some((i, c)) if !fine_after && matches(i, c) => PresetMatch::Join(i),
                _ => PresetMatch::Ambiguous,
            });
        }
        if first < fine || (first == fine + 1 && second.is_none()) {
            // Even a selector beside an index fine casts doubt on a distant preset.
            return Some(match adjacent {
                Some((i, c)) if i != first && self.open(i, c, taken) && self.same_group(c) => {
                    PresetMatch::Ambiguous
                }
                _ => PresetMatch::Join(first),
            });
        }
        Some(PresetMatch::TryAdjacent)
    }

    fn adjacent_partner(
        &self,
        fine: usize,
        channels: &[Self],
        taken: &BTreeMap<usize, usize>,
    ) -> Option<usize> {
        let (i, c) = before(channels, fine)?;
        if !self.fits(i, c, taken)
            || !self.same_group(c)
            || (self.preset.is_some() && c.preset.is_some())
        {
            return None;
        }
        let in_blocks = channels
            .get(fine + 1)
            .is_some_and(|next| next.byte == Byte::Fine && self.same_group(next))
            && before(channels, i).is_some_and(|(j, prev)| {
                self.free(j, prev, taken)
                    && prev.group == c.group
                    && prev.preset == c.preset
                    && prev.ranges == c.ranges
            });
        (!in_blocks).then_some(i)
    }
}

enum PresetMatch {
    Join(usize),
    Ambiguous,
    TryAdjacent,
}

fn before<T>(channels: &[T], i: usize) -> Option<(usize, &T)> {
    let i = i.checked_sub(1)?;
    Some((i, channels.get(i)?))
}

/// Coarse index to fine index. Only a fine that claims a coarse removes it from later choices.
fn pair_bytes(mode: &Mode) -> BTreeMap<usize, usize> {
    let mut fine_of = BTreeMap::new();
    let channels = PairChannel::of_mode(mode);
    let fines = channels
        .iter()
        .enumerate()
        .filter(|(_, c)| c.byte == Byte::Fine);
    for (fine, channel) in fines.clone() {
        if let Some(coarse) = channel.acts_on_partner(fine, &channels, &fine_of) {
            fine_of.insert(coarse, fine);
        }
    }
    let mut adjacent = Vec::new();
    for (fine, channel) in fines {
        match channel.preset_partner(fine, &channels, &fine_of) {
            Some(PresetMatch::Join(coarse)) => {
                fine_of.insert(coarse, fine);
            }
            Some(PresetMatch::Ambiguous) | None => {}
            Some(PresetMatch::TryAdjacent) => adjacent.push((fine, channel)),
        }
    }
    for (fine, channel) in adjacent {
        if let Some(coarse) = channel.adjacent_partner(fine, &channels, &fine_of) {
            fine_of.insert(coarse, fine);
        }
    }
    fine_of
}

/// What carries a channel's light, for its rule and for its writer's scale.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Carry {
    /// Nothing: an emitter follows Master and Blackout itself.
    Lit,
    /// A dimmer in its head, or the shared dimmer when no head has one.
    Carried,
    /// The shared dimmer beside head dimmers: Master follows the head dimmers only, it
    /// keeps its value and follows Blackout (owner, 2026-11-21, #251).
    SharedBesideHeads,
    /// The shared dimmer beside head dimmers when nothing in no head shines on its own
    /// ([`rests_open`]): it rests open, takes no intensity and follows Blackout (#395). Also a
    /// white, an amber or a UV beside a dimmer when nothing in the mode mixes a colour: no
    /// colour sets it, so it rests at full and the dimmer makes the light dark.
    RestsOpen,
    /// The channel is the intensity: a white, an amber or a UV with no dimmer when nothing in
    /// the mode mixes a colour, the value of hue, saturation and value with no dimmer and no red,
    /// green and blue, or a shutter in a mode with no dimmer and no emitter.
    Intensity,
}

/// Per channel, what carries it. A coarse dimmer in a head carries that head. A dimmer in
/// no head is shared: it carries every channel when no head has a dimmer. Beside head
/// dimmers (Cameo HydraBeam 4000: a master dimmer and one RGBW for four dimmed heads)
/// Master moves the head dimmers only, so a channel in no head stays carried and an
/// emitter in a head without a dimmer of its own follows itself. There the shared dimmer
/// rests open when [`rests_open`] says so.
pub(crate) fn carries(channels: &[Channel], pixels: &[Vec<u16>]) -> Vec<Carry> {
    let mut carried = dimmed_by(channels, pixels);
    let lamps = || channels.iter().filter(|c| !c.drives_a_laser());
    let has = |of: fn(&Function) -> bool| lamps().any(|c| of(&c.role()));
    let (mixes, emits) = (has(sets_a_colour), has(is_colour));
    let dims = has(|role| *role == Function::Dimmer);
    for (channel, carry) in channels.iter().zip(&mut carried) {
        // a colour with steps is a channel of programs
        let emitter = is_colour(&channel.role()) && channel.is_plain();
        if channel.drives_a_laser() {
            continue;
        } else if emitter && !mixes {
            *carry = if *carry == Carry::Lit {
                Carry::Intensity
            } else {
                Carry::RestsOpen
            };
        } else if !dims
            && (channel.role() == Function::Value && !has(is_of_the_mix)
                || !emits && closes(channel).is_some())
        {
            *carry = Carry::Intensity;
        }
    }
    carried
}

/// Whether the mode is that of an LED pixel fixture: each channel sets red, green, blue or white. An
/// output for LED pixels sends the channels as pixels, so it shows each other channel as a colour.
#[must_use]
pub fn is_led(mode: &Mode) -> bool {
    mode.channels.iter().all(|channel| {
        channel.byte == Byte::Coarse
            && channel.is_plain()
            && matches!(
                channel.role(),
                Function::Red | Function::Green | Function::Blue | Function::White
            )
    })
}

/// The dark and the open value of a shutter that can do both.
pub(crate) fn closes(channel: &Channel) -> Option<(u8, u8)> {
    if channel.byte == Byte::Fine || channel.runs_fog() {
        return None;
    }
    channel
        .dark()
        .zip(channel.open())
        .filter(|(dark, open)| dark != open)
}

/// Whether a channel that does this is a part of red, green and blue.
fn is_of_the_mix(function: &Function) -> bool {
    matches!(
        function,
        Function::Red
            | Function::Green
            | Function::Blue
            | Function::Cyan
            | Function::Magenta
            | Function::Yellow
    )
}

/// Whether a colour sets a channel that does this.
fn sets_a_colour(function: &Function) -> bool {
    matches!(
        function,
        Function::Hue | Function::Saturation | Function::Lightness | Function::Value
    ) || is_of_the_mix(function)
}

/// Per channel, the dimmer that carries it, if any.
fn dimmed_by(channels: &[Channel], pixels: &[Vec<u16>]) -> Vec<Carry> {
    let dimmer =
        |c: &Channel| c.byte == Byte::Coarse && c.role() == Function::Dimmer && !c.drives_a_laser();
    let mut carried = vec![Carry::Lit; channels.len()];
    for head in pixels {
        if head
            .iter()
            .any(|&index| channels.get(usize::from(index)).is_some_and(dimmer))
        {
            for &index in head {
                if let Some(in_head) = carried.get_mut(usize::from(index)) {
                    *in_head = Carry::Carried;
                }
            }
        }
    }
    // A dimmer in any head marked its own channel above. An unmarked dimmer is shared.
    let head_dimmers = channels
        .iter()
        .zip(&carried)
        .any(|(c, carry)| dimmer(c) && *carry == Carry::Carried);
    let shared: Vec<usize> = channels
        .iter()
        .zip(&carried)
        .enumerate()
        .filter(|(_, (c, carry))| dimmer(c) && **carry == Carry::Lit)
        .map(|(index, _)| index)
        .collect();
    if shared.is_empty() {
        return carried;
    }
    if !head_dimmers {
        carried.fill(Carry::Carried);
        return carried;
    }
    let beside = if rests_open(channels, pixels, &shared) {
        Carry::RestsOpen
    } else {
        Carry::SharedBesideHeads
    };
    for (index, carry) in carried.iter_mut().enumerate() {
        let in_a_head = pixels
            .iter()
            .any(|head| head.iter().any(|&at| usize::from(at) == index));
        if *carry == Carry::Lit && shared.contains(&index) {
            *carry = beside;
        } else if *carry == Carry::Lit && !in_a_head {
            *carry = Carry::Carried;
        }
    }
    carried
}

/// Whether the shared dimmer beside head dimmers rests open (#395 part 3,
/// `docs/design/channel-model.md`). The file does not say what a channel in no head lights,
/// so the dimmer rests open only when it is the one dimmer in no head, it rises, and each
/// other coarse channel in no head has a role in the table below. Any other mode keeps the
/// shared dimmer's take: a beam the file does not name is never lit at rest.
fn rests_open(channels: &[Channel], pixels: &[Vec<u16>], shared: &[usize]) -> bool {
    let in_a_head = |index: usize| {
        pixels
            .iter()
            .any(|head| head.iter().any(|&at| usize::from(at) == index))
    };
    let coarse_in = |head: bool| {
        channels
            .iter()
            .enumerate()
            .filter(move |&(index, c)| c.byte == Byte::Coarse && in_a_head(index) == head)
    };
    // an emitter in no head shines through the head dimmers only when no head has its own
    let heads_emit = coarse_in(true).any(|(_, c)| is_colour(&c.role()));
    let &[dimmer] = shared else {
        return false;
    };
    channels
        .get(dimmer)
        .is_some_and(|c| travel(c).sense == Sense::Rising)
        && coarse_in(false)
            .filter(|&(index, _)| index != dimmer)
            .all(|(_, c)| {
                let role = c.role();
                let emitter = matches!(
                    role,
                    Function::Red | Function::Green | Function::Blue | Function::White
                );
                matches!(
                    role,
                    Function::Shutter
                        | Function::Speed
                        | Function::Effect
                        | Function::Control
                        | Function::NoFunction
                        | Function::Pan
                        | Function::Tilt
                        | Function::Zoom
                ) || (emitter && !heads_emit)
            })
}

/// What a channel follows and its dark word. A joined fine inherits its coarse rule.
/// Of the unpaired fines only a declared emitter carries light on its own.
/// `channels` are those of its mode.
fn rule(
    channel: &Channel,
    channels: &[Channel],
    role: &Function,
    carry: Carry,
    travel: Travel,
) -> (Follows, u16) {
    if channel.drives_a_laser() {
        return (
            BOTH,
            u16::from_be_bytes([channel.dark_of_a_laser(channels), 0]),
        );
    }
    if channel.byte == Byte::Fine && !is_colour(role) {
        return (Follows::NONE, 0);
    }
    if carry == Carry::Intensity
        && let Some((dark, _)) = closes(channel)
    {
        return (BOTH, u16::from_be_bytes([dark, 0]));
    }
    let unless_carried = match carry {
        Carry::Lit | Carry::Intensity => BOTH,
        Carry::Carried | Carry::SharedBesideHeads | Carry::RestsOpen => Follows::NONE,
    };
    let dimmer = match carry {
        Carry::SharedBesideHeads | Carry::RestsOpen => Follows::BLACKOUT,
        Carry::Lit | Carry::Carried | Carry::Intensity => BOTH,
    };
    match role {
        Function::Dimmer => (
            dimmer,
            match travel.sense {
                Sense::Rising => u16::from_be_bytes([travel.low, 0]),
                Sense::Falling => u16::from_be_bytes([travel.high, u8::MAX]),
            },
        ),
        Function::Red
        | Function::Green
        | Function::Blue
        | Function::White
        | Function::Amber
        | Function::Uv
        | Function::Lime
        | Function::Indigo
        | Function::Value => (unless_carried, 0),
        Function::Cyan | Function::Magenta | Function::Yellow => {
            (unless_carried, if channel.filters() { u16::MAX } else { 0 })
        }
        Function::Shutter | Function::Strobe | Function::Other(_) => {
            channel.dark().map_or((Follows::NONE, 0), |dark| {
                (Follows::BLACKOUT, u16::from_be_bytes([dark, 0]))
            })
        }
        Function::Hue
        | Function::Saturation
        | Function::Lightness
        | Function::ColorTemperature
        | Function::Pan
        | Function::Tilt
        | Function::Zoom
        | Function::Focus
        | Function::Iris
        | Function::Frost
        | Function::Gobo
        | Function::ColorWheel
        | Function::Prism
        | Function::Speed
        | Function::Effect
        | Function::Control
        | Function::NoFunction => (Follows::NONE, 0),
    }
}

/// Whether nothing comes out of the channel at rest: a laser, a dimmer, and each channel that is
/// the brightness of its light. A filter rests as its file says.
fn rests_dark(channel: &Channel, role: &Function, follows: Follows) -> bool {
    channel.drives_a_laser()
        || (*role == Function::Dimmer && channel.byte == Byte::Coarse)
        || (follows.has(Follows::MASTER) && !channel.filters())
}

/// Whether a channel that does this fades or jumps.
fn change(function: &Function) -> Change {
    match function {
        Function::Dimmer
        | Function::Red
        | Function::Green
        | Function::Blue
        | Function::White
        | Function::Amber
        | Function::Uv
        | Function::Indigo
        | Function::Lime
        | Function::Cyan
        | Function::Magenta
        | Function::Yellow
        | Function::Hue
        | Function::Saturation
        | Function::Lightness
        | Function::Value
        | Function::ColorTemperature
        | Function::Pan
        | Function::Tilt
        | Function::Zoom
        | Function::Focus
        | Function::Iris
        | Function::Frost => Change::Fade,
        Function::Gobo
        | Function::ColorWheel
        | Function::Strobe
        | Function::Shutter
        | Function::Prism
        | Function::Speed
        | Function::Effect
        | Function::Control
        | Function::NoFunction
        | Function::Other(_) => Change::Jump,
    }
}

/// The band that dims for a dimmer, else the first range that says which way it runs, else every
/// byte the way the channel runs. The zoom has it from the line of its control
/// ([`crate::ControlLines`]).
pub(super) fn travel(channel: &Channel) -> Travel {
    if let Some(band) = channel.band() {
        return Travel {
            low: band.low,
            high: band.high,
            sense: sense(Some(band.direction)),
        };
    }
    if channel.role() == Function::Zoom {
        return Travel::full(None);
    }
    channel
        .ranges
        .iter()
        .find_map(|range| match &range.does {
            Some(Does::Runs(direction)) => Some(Travel {
                low: range.min,
                high: range.max,
                sense: sense(Some(*direction)),
            }),
            _ => None,
        })
        .unwrap_or_else(|| Travel::full(channel.direction))
}

fn sense(direction: Option<Direction>) -> Sense {
    match direction {
        Some(Direction::Down) => Sense::Falling,
        Some(Direction::Up) | None => Sense::Rising,
    }
}

impl Travel {
    fn full(direction: Option<Direction>) -> Self {
        Self {
            low: 0,
            high: u8::MAX,
            sense: sense(direction),
        }
    }
}

/// Every coarse channel of a selected role in a head, in channel order: two of one role
/// (warm and cold white) stay apart by their field.
fn components(
    group: &[(usize, &Channel)],
    field: impl Fn(usize) -> Field,
    includes: impl Fn(&Function) -> bool,
) -> Vec<(Function, Field)> {
    group
        .iter()
        .filter(|(_, channel)| channel.byte == Byte::Coarse)
        .map(|&(index, channel)| (channel.role(), field(index)))
        .filter(|(role, _)| includes(role))
        .collect()
}

/// The colour compound for these emitters or filters.
fn colour(found: Vec<(Function, Field)>) -> Option<Shape> {
    let of = |function: Function| {
        found
            .iter()
            .find(|(f, _)| *f == function)
            .map(|&(_, field)| field)
    };
    let shape = match found.len() {
        3 => match (
            of(Function::Red),
            of(Function::Green),
            of(Function::Blue),
            of(Function::Cyan),
            of(Function::Magenta),
            of(Function::Yellow),
        ) {
            (Some(r), Some(g), Some(b), ..) => Some(Shape::Rgb([r, g, b])),
            (.., Some(c), Some(m), Some(y)) => Some(Shape::Cmy([c, m, y])),
            _ => None,
        },
        4 => match (
            of(Function::Red),
            of(Function::Green),
            of(Function::Blue),
            of(Function::White),
            of(Function::Amber),
        ) {
            (Some(r), Some(g), Some(b), Some(w), _) => Some(Shape::Rgbw([r, g, b, w])),
            (Some(r), Some(g), Some(b), _, Some(a)) => Some(Shape::Rgba([r, g, b, a])),
            _ => None,
        },
        _ => None,
    };
    shape.or_else(|| {
        (2..=8)
            .contains(&found.len())
            .then_some(Shape::Components(found))
    })
}

/// Whether a channel that does this makes or filters colour.
fn is_colour(function: &Function) -> bool {
    matches!(
        function,
        Function::Red
            | Function::Green
            | Function::Blue
            | Function::White
            | Function::Amber
            | Function::Uv
            | Function::Lime
            | Function::Indigo
            | Function::Cyan
            | Function::Magenta
            | Function::Yellow
    )
}

/// A 16-bit value as its coarse and fine bytes.
#[must_use]
pub const fn word_split(word: u16) -> (u8, u8) {
    let [coarse, fine] = word.to_be_bytes();
    (coarse, fine)
}

/// A coarse and a fine byte as one 16-bit value.
#[must_use]
pub const fn word_join(coarse: u8, fine: u8) -> u16 {
    u16::from_be_bytes([coarse, fine])
}

/// A normalised `value` (0 to 65535) as the native byte or word of a channel that runs over
/// `travel`, rounded half up. A word runs from the low coarse byte to the high one's top.
#[must_use]
pub fn to_native(value: u16, travel: Travel, width: Width) -> u16 {
    let (low, high) = (travel.low.min(travel.high), travel.low.max(travel.high));
    let (low, high) = match width {
        Width::Byte => (u32::from(low), u32::from(high)),
        Width::Word => (
            u32::from(word_join(low, 0)),
            u32::from(word_join(high, u8::MAX)),
        ),
    };
    let full = u32::from(u16::MAX);
    let step = (u32::from(value) * (high - low) + full / 2) / full;
    let native = match travel.sense {
        Sense::Rising => low + step,
        Sense::Falling => high - step,
    };
    u16::try_from(native).unwrap_or(u16::MAX)
}

/// Red, green, blue and white as red, green and blue, white added to each, at most full.
#[must_use]
pub const fn rgbw_to_rgb([red, green, blue, white]: [u16; 4]) -> [u16; 3] {
    [
        red.saturating_add(white),
        green.saturating_add(white),
        blue.saturating_add(white),
    ]
}

/// Whether `channel` is a pan or a tilt that goes to a position: no fine channel, and not one that
/// only turns without an end.
pub fn has_position(channel: &Channel) -> bool {
    matches!(channel.role(), Function::Pan | Function::Tilt)
        && channel.byte == Byte::Coarse
        && axis::classify(channel).travel().is_some()
}

/// `at` degrees of a pan or tilt that runs `of` degrees as a word, rounded half up. `None`
/// past the end, or when it runs 0 degrees.
#[must_use]
pub fn degrees(at: u16, of: u16) -> Option<u16> {
    if of == 0 || at > of {
        return None;
    }
    let (at, of) = (u32::from(at), u32::from(of));
    u16::try_from((at * u32::from(u16::MAX) + of / 2) / of).ok()
}
