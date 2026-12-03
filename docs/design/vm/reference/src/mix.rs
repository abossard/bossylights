//! Who wins for one channel, and the one pass after the winner.
//!
//! Sources of each rule: `docs/design/who-wins.md` (the rules 1 to 5, "After the winner"),
//! `docs/design/theory.md` idea 2 (the formula of a modifier),
//! `docs/design/channel-model.md` ("Who wins per channel, one table").

use std::collections::BTreeMap;

/// A place in the one channel space, counted from 0.
pub type Channel = u32;

/// Who a source plays for. The order of the variants is the order of the ranks.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Rank {
    Autopilot,
    Show,
    Manual,
}

/// The number of modifier slots: 0 Master, 1 Blackout, 2 to 7 virtual dimmers.
pub const SLOTS: usize = 8;
pub const MASTER: usize = 0;
pub const BLACKOUT: usize = 1;

/// What the fixture file says about one patched channel.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Config {
    /// The byte when nobody offers.
    pub rest: u8,
    /// Where a modifier at 0 takes the channel.
    pub dark: u8,
    /// Fades between values. If not, the channel jumps.
    pub fades: bool,
    /// Among equals the greater distance from `dark` wins. If not, the later start.
    pub highest: bool,
    /// The modifier slots that this channel follows.
    pub follows: [bool; SLOTS],
}

/// Where an offer goes: one channel, or a coarse and fine pair as one 16-bit word.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Field {
    Byte(Channel),
    Word { coarse: Channel, fine: Channel },
}

impl Field {
    fn coarse(self) -> Channel {
        match self {
            Field::Byte(at) | Field::Word { coarse: at, .. } => at,
        }
    }
}

/// A source that sounds in this frame: a play or a grab. `entry` is its place in the
/// source table, and no two sources have one start order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Source {
    pub entry: u16,
    pub rank: Rank,
    pub order: u64,
    /// At most one word for each field. A field that is not here is a gap.
    pub offers: BTreeMap<Field, u16>,
}

/// Who set the byte of a channel in this frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tag {
    Rest,
    Raw,
    Source(u16),
}

/// The patch as the Mixer sees it: each patched channel, and the fields that are pairs.
#[derive(Clone, Debug, Default)]
pub struct Patch {
    pub channels: BTreeMap<Channel, Config>,
    /// coarse channel -> fine channel
    pub pairs: BTreeMap<Channel, Channel>,
}

impl Patch {
    fn config(&self, at: Channel) -> Config {
        // A channel that nobody patched: rest 0, dark 0, jumps, follows nothing.
        self.channels.get(&at).copied().unwrap_or(Config {
            rest: 0,
            dark: 0,
            fades: false,
            highest: false,
            follows: [false; SLOTS],
        })
    }

    /// The fields that follow a modifier: a pair is one field.
    fn followers(&self) -> Vec<Field> {
        let fines: Vec<Channel> = self.pairs.values().copied().collect();
        self.channels
            .iter()
            .filter(|(at, config)| config.follows.contains(&true) && !fines.contains(at))
            .map(|(&at, _)| match self.pairs.get(&at) {
                Some(&fine) => Field::Word { coarse: at, fine },
                None => Field::Byte(at),
            })
            .collect()
    }
}

/// The value of a field as one number: a byte, or the word of a pair.
fn read(bytes: &BTreeMap<Channel, u8>, field: Field) -> i64 {
    let byte = |at: Channel| i64::from(bytes.get(&at).copied().unwrap_or(0));
    match field {
        Field::Byte(at) => byte(at),
        Field::Word { coarse, fine } => byte(coarse) * 256 + byte(fine),
    }
}

/// An offered word as the field takes it: a byte field takes the high byte.
fn taken(field: Field, word: u16) -> i64 {
    match field {
        Field::Byte(_) => i64::from(word >> 8),
        Field::Word { .. } => i64::from(word),
    }
}

/// The frame: for each channel that is patched, offered or held, its byte and who set it.
///
/// | Step | Rule |
/// |---|---|
/// | 1 | each patched channel starts at its rest |
/// | 2 | each field goes to its greatest offer: rank, then (with `highest`) the distance from dark, then the start order |
/// | 3 | a raw hold replaces its byte, also with 0, also one byte of a pair |
/// | 4 | each follower moves toward dark by Master and the virtual dimmers, with one rounding. A jump channel moves only when a level is 0 |
/// | 5 | Blackout takes each of its followers to dark |
pub fn frame(
    patch: &Patch,
    sources: &[Source],
    raw: &BTreeMap<Channel, u8>,
    levels: [u8; SLOTS],
) -> BTreeMap<Channel, (u8, Tag)> {
    let mut value: BTreeMap<Channel, u8> = BTreeMap::new();
    let mut tag: BTreeMap<Channel, Tag> = BTreeMap::new();
    let dark: BTreeMap<Channel, u8> = patch.channels.iter().map(|(&at, c)| (at, c.dark)).collect();

    // 1
    for (&at, config) in &patch.channels {
        value.insert(at, config.rest);
        tag.insert(at, Tag::Rest);
    }

    // 2: the greatest offer of each field. The key is a total order, so the order in
    // which the offers come does not matter.
    let mut fields: BTreeMap<Field, (Rank, i64, u64, u16, u16)> = BTreeMap::new();
    for source in sources {
        for (&field, &word) in &source.offers {
            let highest = patch.config(field.coarse()).highest;
            let bright = if highest {
                (taken(field, word) - read(&dark, field)).abs()
            } else {
                0
            };
            let key = (source.rank, bright, source.order, word, source.entry);
            let best = fields.entry(field).or_insert(key);
            // Equal in all three: the lower place in the source table wins.
            if (key.0, key.1, key.2, std::cmp::Reverse(key.4))
                > (best.0, best.1, best.2, std::cmp::Reverse(best.4))
            {
                *best = key;
            }
        }
    }
    for (field, (_, _, _, word, entry)) in fields {
        let [high, low] = word.to_be_bytes();
        match field {
            Field::Byte(at) => {
                value.insert(at, high);
                tag.insert(at, Tag::Source(entry));
            }
            Field::Word { coarse, fine } => {
                value.insert(coarse, high);
                value.insert(fine, low);
                tag.insert(coarse, Tag::Source(entry));
                tag.insert(fine, Tag::Source(entry));
            }
        }
    }

    // 3
    for (&at, &byte) in raw {
        value.insert(at, byte);
        tag.insert(at, Tag::Raw);
    }

    // 4 and 5
    for field in patch.followers() {
        let config = patch.config(field.coarse());
        let dark = read(&dark, field);
        let now = read(&value, field);
        let blackout = levels[BLACKOUT] == 0 && config.follows[BLACKOUT];
        let out = if blackout {
            dark
        } else {
            let mut product: i128 = 1;
            let mut whole: i128 = 1;
            for slot in (0..SLOTS).filter(|&slot| slot != BLACKOUT && config.follows[slot]) {
                product *= i128::from(levels[slot]);
                whole *= 255;
            }
            if product == 0 {
                dark
            } else if product == whole || !config.fades {
                now
            } else {
                // dark + (now - dark) x product / whole, rounded once, half away from dark
                let distance = i128::from(now - dark) * product;
                let moved = (2 * distance.abs() + whole) / (2 * whole);
                dark + (distance.signum() * moved) as i64
            }
        };
        match field {
            Field::Byte(at) => {
                value.insert(at, out as u8);
            }
            Field::Word { coarse, fine } => {
                value.insert(coarse, (out / 256) as u8);
                value.insert(fine, (out % 256) as u8);
            }
        }
    }

    value
        .into_iter()
        .map(|(at, byte)| (at, (byte, tag.get(&at).copied().unwrap_or(Tag::Rest))))
        .collect()
}
