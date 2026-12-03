//! The patch of the tests of the Mixer: one policy for each channel, as the engine of
//! today has it. `frame` makes the patch of `mix.rs` from it: each channel is a field of
//! its own, or one half of a pair.
#![allow(dead_code)]

use std::collections::BTreeMap;
use vm_reference::mix::{self, Target};
pub use vm_reference::mix::{BLACKOUT, Channel, Field, MASTER, Rank, SLOTS, Tag};

/// More than each channel of a test. The control channels come after it.
pub const SPACE: Channel = 600_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Config {
    pub rest: u8,
    pub dark: u8,
    pub fades: bool,
    pub highest: bool,
    pub follows: [bool; SLOTS],
}

#[derive(Clone, Debug, Default)]
pub struct Patch {
    pub channels: BTreeMap<Channel, Config>,
    /// coarse channel -> fine channel
    pub pairs: BTreeMap<Channel, Channel>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Source {
    pub entry: u16,
    pub rank: Rank,
    pub order: u64,
    pub offers: BTreeMap<Field, u16>,
}

pub fn frame(
    patch: &Patch,
    sources: &[Source],
    raw: &BTreeMap<Channel, u8>,
    levels: [u8; SLOTS],
) -> BTreeMap<Channel, (u8, Tag)> {
    let fines: Vec<Channel> = patch.pairs.values().copied().collect();
    let mut new = mix::Patch {
        space: SPACE,
        ..mix::Patch::default()
    };
    let mut numbers: BTreeMap<Field, usize> = BTreeMap::new();
    for (&at, config) in &patch.channels {
        new.channels.insert(
            at,
            mix::Config {
                rest: config.rest,
                dark: config.dark,
            },
        );
        if fines.contains(&at) {
            continue;
        }
        let field = match patch.pairs.get(&at) {
            Some(&fine) => Field::Word { coarse: at, fine },
            None => Field::Byte(at),
        };
        numbers.insert(field, new.fields.len());
        new.fields.push(Target {
            field,
            fades: config.fades,
            highest: config.highest,
            follows: config.follows,
            identify: false,
        });
    }
    // An offer for a field that the patch does not have: a field that follows nothing.
    for source in sources {
        for &field in source.offers.keys() {
            if let std::collections::btree_map::Entry::Vacant(free) = numbers.entry(field) {
                free.insert(new.fields.len());
                new.fields.push(Target {
                    field,
                    fades: false,
                    highest: false,
                    follows: [false; SLOTS],
                    identify: false,
                });
            }
        }
    }
    // The level of a virtual dimmer is the rest of its control channel.
    for (slot, &level) in levels.iter().enumerate().skip(2) {
        if level != 255 {
            new.channels.insert(
                SPACE + slot as Channel,
                mix::Config {
                    rest: level,
                    dark: 0,
                },
            );
        }
    }
    let sources: Vec<mix::Source> = sources
        .iter()
        .map(|s| mix::Source {
            entry: u32::from(s.entry),
            rank: s.rank,
            order: s.order,
            offers: s.offers.iter().map(|(f, &w)| (numbers[f], w)).collect(),
        })
        .collect();
    let mut out = mix::frame(
        &new,
        &sources,
        raw,
        levels[MASTER],
        levels[BLACKOUT] == 0,
        &[],
    );
    out.retain(|&at, _| at < SPACE);
    out
}
