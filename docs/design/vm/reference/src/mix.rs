//! Who wins for one channel, and the one pass after the winner.
//!
//! Sources of each rule: `docs/design/who-wins.md` (the rules 1 to 5, "After the winner"),
//! `docs/design/theory.md` idea 2 (the formula of a modifier),
//! `docs/design/channel-model.md` ("Who wins per channel, one table": the control
//! channels, a pair as one value, Identify), `docs/agents/owner-rules.md` (a shared
//! address is allowed).

use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};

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

/// What the patch says about one channel.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Config {
    /// The byte when nobody offers.
    pub rest: u8,
    /// Where a modifier at 0 takes the channel.
    pub dark: u8,
}

/// The channels of a field: one channel, or a coarse and fine pair as one 16-bit word.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Field {
    Byte(Channel),
    Word { coarse: Channel, fine: Channel },
}

impl Field {
    fn channels(self) -> Vec<Channel> {
        match self {
            Field::Byte(at) => vec![at],
            Field::Word { coarse, fine } => vec![coarse, fine],
        }
    }
}

/// A field with its policy. A pair has one policy for both halves.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Target {
    pub field: Field,
    /// Fades between values. If not, the field jumps.
    pub fades: bool,
    /// Among equals the greater distance from dark wins. If not, the later start.
    pub highest: bool,
    /// The modifier slots that this field follows.
    pub follows: [bool; SLOTS],
    /// Identify can write this field: brightness and colour only (`channel-model.md`).
    pub identify: bool,
}

/// A source that sounds in this frame. `entry` is its place in the source table.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Source {
    pub entry: u32,
    pub rank: Rank,
    pub order: u64,
    /// (the number of a field, the word), in the order of the offers.
    pub offers: Vec<(usize, u16)>,
}

/// Who set the byte of a channel in this frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tag {
    Rest,
    Raw,
    Source(u32),
    Identify,
}

/// The patch as the Mixer sees it. The channels `space + 2` to `space + 7` are the
/// control channels of the virtual dimmers 2 to 7: mixed as each channel, never sent.
#[derive(Clone, Debug, Default)]
pub struct Patch {
    pub space: Channel,
    pub channels: BTreeMap<Channel, Config>,
    /// The fields in the order of their numbers. The Mixer names a field by its place here.
    pub fields: Vec<Target>,
    /// The number of each field of `fields`, in rising order. A number is the same field in
    /// each patch of a machine (`semantics.md`, S6).
    pub numbers: Vec<u64>,
    /// More than each field number of this patch and of each patch before it.
    pub next: u64,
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

/// The byte of an offered word that one channel of the field gets.
fn byte_for(field: Field, at: Channel, word: u16) -> u8 {
    let [high, low] = word.to_be_bytes();
    match field {
        Field::Word { fine, .. } if fine == at => low,
        _ => high,
    }
}

/// The frame: for each channel that is patched, offered or held, its byte and who set it.
///
/// | Step | Rule |
/// |---|---|
/// | 1 | each patched channel starts at its rest |
/// | 2 | each channel goes to the greatest offer for a field that has this channel: the rank; then, in one field, the distance of the offer from dark (a `highest` field), the start order, the lower place of the source, the lower place of the offer; then, between two fields, the same with the distance of the byte of this channel |
/// | 3 | a raw hold replaces its byte, also with 0, also one byte of a pair |
/// | 4 | the level of the virtual dimmer k is the byte of the control channel `space + k`, or 255 when that channel is not patched |
/// | 5 | each field that follows moves toward dark by Master and the virtual dimmers, with one rounding, from the bytes after step 4. A jump field moves only when a level is 0. A channel takes the result of the first field that has it, in the order of the field numbers |
/// | 6 | not under Blackout: Identify writes its words to the fields that the patch marks with `identify`: the lower place stays. A channel that a field without the mark has is not written |
/// | 7 | Blackout takes each field that follows it to dark |
pub fn frame(
    patch: &Patch,
    sources: &[Source],
    raw: &BTreeMap<Channel, u8>,
    master: u8,
    blackout: bool,
    identify: &[(usize, u16)],
) -> BTreeMap<Channel, (u8, Tag)> {
    let mut value: BTreeMap<Channel, u8> = BTreeMap::new();
    let mut tag: BTreeMap<Channel, Tag> = BTreeMap::new();
    let dark: BTreeMap<Channel, u8> = patch.channels.iter().map(|(&at, c)| (at, c.dark)).collect();

    // 1
    for (&at, config) in &patch.channels {
        value.insert(at, config.rest);
        tag.insert(at, Tag::Rest);
    }

    // The first field of each channel, in the order of the numbers. A channel is `mixed`
    // when two fields that have it follow different slots: no modifier writes it (B01).
    let mut first: BTreeMap<Channel, usize> = BTreeMap::new();
    let mut mixed: BTreeSet<Channel> = BTreeSet::new();
    for (k, target) in patch.fields.iter().enumerate() {
        for at in target.field.channels() {
            let k0 = *first.entry(at).or_insert(k);
            if patch.fields[k0].follows != target.follows {
                mixed.insert(at);
            }
        }
    }

    // 2: each stage takes the greatest of a set by a total order, so the order in which the
    // offers come does not matter.
    struct Offer {
        rank: Rank,
        number: usize,
        /// The distance from dark of the whole field, and of the byte of this channel.
        field: i64,
        byte_far: i64,
        order: u64,
        entry: u32,
        place: usize,
        byte: u8,
    }
    let mut offered: BTreeMap<Channel, Vec<Offer>> = BTreeMap::new();
    for source in sources {
        for (place, &(number, word)) in source.offers.iter().enumerate() {
            let Some(target) = patch.fields.get(number) else {
                continue;
            };
            let far = (taken(target.field, word) - read(&dark, target.field)).abs();
            for at in target.field.channels() {
                let byte = byte_for(target.field, at, word);
                let here = (i64::from(byte) - i64::from(dark.get(&at).copied().unwrap_or(0))).abs();
                offered.entry(at).or_default().push(Offer {
                    rank: source.rank,
                    number,
                    field: if target.highest { far } else { 0 },
                    byte_far: here,
                    order: source.order,
                    entry: source.entry,
                    place,
                    byte,
                });
            }
        }
    }
    for (at, offers) in offered {
        // (a) the rank. (b) in one field: the distance of the field, the start order, the place.
        let top = offers
            .iter()
            .map(|o| o.rank)
            .max()
            .unwrap_or(Rank::Autopilot);
        let mut of_field: BTreeMap<usize, &Offer> = BTreeMap::new();
        for offer in offers.iter().filter(|o| o.rank == top) {
            let key = |o: &Offer| (o.field, o.order, Reverse(o.entry), Reverse(o.place));
            if of_field
                .get(&offer.number)
                .is_none_or(|held| key(offer) > key(held))
            {
                of_field.insert(offer.number, offer);
            }
        }
        // (c) between two fields of a shared address: the distance of this byte.
        // One policy for the byte: that of the first field that has this channel (B23).
        let highest = first.get(&at).is_some_and(|&k| patch.fields[k].highest);
        let far = |o: &Offer| if highest { o.byte_far } else { 0 };
        let key = |o: &&Offer| (far(o), o.order, Reverse(o.entry), Reverse(o.place));
        if let Some(best) = of_field.into_values().max_by_key(key) {
            value.insert(at, best.byte);
            tag.insert(at, Tag::Source(best.entry));
        }
    }

    // 3
    for (&at, &byte) in raw {
        value.insert(at, byte);
        tag.insert(at, Tag::Raw);
    }

    // 4
    let mut levels = [255u8; SLOTS];
    levels[MASTER] = master;
    for (slot, level) in levels.iter_mut().enumerate().skip(2) {
        if let Some(&byte) = value.get(&(patch.space + slot as Channel)) {
            *level = byte;
        }
    }

    // 5: each field is computed from the bytes as they are now. A channel takes the result
    // of the first field that has it, also when that field follows nothing.
    let before = value.clone();
    let mut moved: BTreeSet<Channel> = BTreeSet::new();
    for target in &patch.fields {
        let free: Vec<Channel> = target
            .field
            .channels()
            .into_iter()
            .filter(|at| moved.insert(*at) && !mixed.contains(at))
            .collect();
        let slots: Vec<usize> = (0..SLOTS)
            .filter(|&slot| slot != BLACKOUT && target.follows[slot])
            .collect();
        if slots.is_empty() || free.is_empty() {
            continue;
        }
        let (dark, now) = (read(&dark, target.field), read(&before, target.field));
        let (mut product, mut whole): (i128, i128) = (1, 1);
        for slot in slots {
            product *= i128::from(levels[slot]);
            whole *= 255;
        }
        let out = if product == 0 {
            dark
        } else if product == whole || !target.fades {
            now
        } else {
            // dark + (now - dark) x product / whole, rounded once, half away from dark
            let distance = i128::from(now - dark) * product;
            let step = (2 * distance.abs() + whole) / (2 * whole);
            dark + (distance.signum() * step) as i64
        };
        write(&mut value, target.field, out as u16, &free);
    }

    // 6: not under Blackout. A channel that a field without the mark has is never written.
    let unmarked: BTreeSet<Channel> = patch
        .fields
        .iter()
        .filter(|target| !target.identify)
        .flat_map(|target| target.field.channels())
        .collect();
    let mut identified: BTreeSet<Channel> = BTreeSet::new();
    for &(number, word) in identify.iter().filter(|_| !blackout) {
        let Some(target) = patch.fields.get(number).filter(|target| target.identify) else {
            continue;
        };
        // A word is whole: when one of its channels cannot be written, none is (round 3,
        // B02). A channel that an earlier Identify offer wrote cannot be written again
        // (round 4, B15).
        if target
            .field
            .channels()
            .iter()
            .any(|at| unmarked.contains(at) || identified.contains(at))
        {
            continue;
        }
        let free: Vec<Channel> = target.field.channels();
        identified.extend(free.iter().copied());
        let word = match target.field {
            Field::Byte(_) => word >> 8,
            Field::Word { .. } => word,
        };
        write(&mut value, target.field, word, &free);
        for &at in &free {
            tag.insert(at, Tag::Identify);
        }
    }

    // 7
    if blackout {
        for target in patch.fields.iter().filter(|t| t.follows[BLACKOUT]) {
            let mut all = target.field.channels();
            all.retain(|at| !mixed.contains(at));
            write(
                &mut value,
                target.field,
                read(&dark, target.field) as u16,
                &all,
            );
        }
    }

    value
        .into_iter()
        .map(|(at, byte)| (at, (byte, tag.get(&at).copied().unwrap_or(Tag::Rest))))
        .collect()
}

/// Writes the value of a field to those of its channels that are in `only`.
fn write(value: &mut BTreeMap<Channel, u8>, field: Field, out: u16, only: &[Channel]) {
    let parts = match field {
        Field::Byte(at) => vec![(at, out as u8)],
        Field::Word { coarse, fine } => vec![(coarse, (out >> 8) as u8), (fine, out as u8)],
    };
    for (at, byte) in parts {
        if only.contains(&at) {
            value.insert(at, byte);
        }
    }
}
