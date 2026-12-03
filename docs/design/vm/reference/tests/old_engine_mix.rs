//! The oracle of #519: the Mixer of the reference against the calculations of the engine
//! of today (`engine_core::update`, `engine_core::frame`), on generated cases. Equal bytes
//! and equal source tags for each channel, or the test names the seed of the case.

use engine_core as old;
use std::collections::BTreeMap;
mod common;
use common::{BLACKOUT, Config, Field, MASTER, Patch, Rank, SLOTS, Source, Tag, frame};

/// SplitMix64: a small generator with a seed, so each case can be made again.
struct Gen(u64);
impl Gen {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn coin(&mut self) -> bool {
        self.below(2) == 0
    }
    /// A byte, with the edge values more often.
    fn byte(&mut self) -> u8 {
        match self.below(8) {
            0 => 0,
            1 => 255,
            2 => 1,
            3 => 254,
            4 => 127,
            5 => 128,
            _ => self.below(256) as u8,
        }
    }
}

const SPACE: u32 = 12; // channels 0 to 11
const PAIRS: [(u32, u32); 2] = [(2, 3), (8, 9)];

struct Case {
    patch: Patch,
    /// in the order of their starts
    sources: Vec<(bool, Source)>, // true: a play, false: a grab
    raw: BTreeMap<u32, u8>,
    master: u8,
    blackout: bool,
}

fn case(seed: u64) -> Case {
    let mut g = Gen(seed);
    let mut patch = Patch::default();
    let mut fields = Vec::new();
    let mut at = 0;
    while at < SPACE {
        let pair = PAIRS.iter().find(|(coarse, _)| *coarse == at).copied();
        let patched = g.below(5) != 0;
        let mut follows = [false; SLOTS];
        follows[MASTER] = g.coin();
        follows[BLACKOUT] = g.coin();
        let (fades, highest) = (g.coin(), g.coin());
        let width = if pair.is_some() { 2 } else { 1 };
        if patched {
            for member in at..at + width {
                patch.channels.insert(
                    member,
                    Config {
                        rest: g.byte(),
                        dark: g.byte(),
                        fades,
                        highest,
                        follows,
                    },
                );
            }
            match pair {
                Some((coarse, fine)) => {
                    patch.pairs.insert(coarse, fine);
                    fields.push(Field::Word { coarse, fine });
                }
                None => fields.push(Field::Byte(at)),
            }
        }
        at += width;
    }
    let mut sources = Vec::new();
    let (mut slots, mut entries) = (Vec::new(), Vec::new());
    for order in 1..=g.below(7) {
        let play = g.coin();
        let (entry, rank) = if play {
            let slot = g.below(32) as u16;
            if slots.contains(&slot) {
                continue;
            }
            slots.push(slot);
            (
                slot,
                [Rank::Autopilot, Rank::Show, Rank::Manual][g.below(3) as usize],
            )
        } else {
            let entry = g.below(992) as u16;
            if entries.contains(&entry) {
                continue;
            }
            entries.push(entry);
            (32 + entry, Rank::Manual)
        };
        let mut offers = BTreeMap::new();
        for &field in &fields {
            if g.below(3) != 0 {
                let word = if g.coin() {
                    u16::from(g.byte()) << 8 | u16::from(g.byte())
                } else {
                    g.next() as u16
                };
                offers.insert(field, word);
            }
        }
        sources.push((
            play,
            Source {
                entry,
                rank,
                order,
                offers,
            },
        ));
    }
    let mut raw = BTreeMap::new();
    for _ in 0..g.below(4) {
        raw.insert(g.below(u64::from(SPACE)) as u32, g.byte());
    }
    Case {
        patch,
        sources,
        raw,
        master: g.byte(),
        blackout: g.below(4) == 0,
    }
}

fn old_field(field: Field) -> old::Field {
    match field {
        Field::Byte(at) => old::Field::Byte(at),
        Field::Word { coarse, fine } => old::Field::Word(old::Pair { coarse, fine }),
    }
}

/// The frame of the engine of today for the case: byte and tag of each channel of the space.
fn old_frame(case: &Case) -> Vec<(u8, Tag)> {
    let universes_count = old::Universes::new(old::MAX_UNIVERSES).unwrap();
    let mut state = old::State::new(old::Priority::RealTime);
    let mut universes = vec![old::Levels([0; old::ADDRESSES]); usize::from(old::MAX_UNIVERSES)];
    let mut holds = vec![old::ChannelSet::NONE; usize::from(old::MAX_UNIVERSES)];
    let mut grabs = Box::new(old::Grabs::NONE);
    let mut channels = Box::new(old::Channels::NEW);

    let fines: Vec<u32> = case.patch.pairs.values().copied().collect();
    let configured: Vec<old::Configured> = case
        .patch
        .channels
        .iter()
        .map(|(&at, c)| {
            let mut flags = old::Flags::NONE;
            if c.fades {
                flags = flags.with(old::Flags::FADE);
            }
            if c.highest {
                flags = flags.with(old::Flags::HIGHEST);
            }
            if fines.contains(&at) || case.patch.pairs.contains_key(&at) {
                flags = flags.with(old::Flags::PAIR);
            }
            let mut follows = old::Follows::NONE;
            if c.follows[MASTER] {
                follows = follows.with(old::Follows::MASTER);
            }
            if c.follows[BLACKOUT] {
                follows = follows.with(old::Follows::BLACKOUT);
            }
            old::Configured {
                at,
                rest: c.rest,
                dark: c.dark,
                flags,
                follows,
            }
        })
        .collect();
    channels.configure(&[], &configured);
    let followers: Vec<old::Field> = case
        .patch
        .channels
        .iter()
        .filter(|(at, c)| c.follows.contains(&true) && !fines.contains(at))
        .map(|(&at, _)| match case.patch.pairs.get(&at) {
            Some(&fine) => old::Field::Word(old::Pair { coarse: at, fine }),
            None => old::Field::Byte(at),
        })
        .collect();

    let mut apply = |state: old::State, command: old::EngineCommand| {
        old::update(state, &mut universes, &mut holds, &mut grabs, command)
    };
    for (play, source) in &case.sources {
        let command = if *play {
            let rank = match source.rank {
                Rank::Autopilot => old::Rank::Autopilot,
                Rank::Show => old::Rank::Show,
                Rank::Manual => old::Rank::Manual,
            };
            let play = old::PlayId::new(usize::from(source.entry), 1).unwrap();
            old::EngineCommand::Start {
                play,
                look: 0,
                rank,
                when: old::When::Now,
            }
        } else {
            let entry = old::GrabEntry::new(usize::from(source.entry - 32)).unwrap();
            old::EngineCommand::Grab {
                entry,
                change: old::GrabChange::Start,
            }
        };
        state = apply(state, command);
    }
    let channel = |at: u32| {
        old::ChannelNumbers {
            universe: 1,
            address: at as u16 + 1,
        }
        .check(universes_count)
        .unwrap()
    };
    for (&at, &value) in &case.raw {
        state = apply(
            state,
            old::EngineCommand::SetChannel {
                channel: channel(at),
                value,
            },
        );
    }
    state = apply(state, old::EngineCommand::Master { level: case.master });
    let hold = old::BlackoutHold {
        latched: case.blackout,
        holders: 0,
    };
    state = apply(state, old::EngineCommand::Blackout { hold });

    old::frame(
        &state,
        &grabs,
        (&universes, &holds),
        (&configured, &followers),
        &mut channels,
        |offers| {
            for (play, source) in &case.sources {
                for (&field, &word) in &source.offers {
                    if *play {
                        offers.play(usize::from(source.entry), old_field(field), word);
                    } else {
                        let entry = old::GrabEntry::new(usize::from(source.entry - 32)).unwrap();
                        offers.grab(entry, old_field(field), word);
                    }
                }
            }
        },
    );
    (0..SPACE)
        .map(|at| {
            let byte = channels.values()[0].0[at as usize];
            let tag = channels.source(channel(at));
            let tag = if tag == old::SourceTag::REST {
                Tag::Rest
            } else if tag == old::SourceTag::RAW {
                Tag::Raw
            } else {
                Tag::Source(tag.entry().unwrap() as u32)
            };
            (byte, tag)
        })
        .collect()
}

#[test]
fn the_mixer_gives_the_bytes_of_the_engine_of_today() {
    let mut differences = Vec::new();
    for seed in 0..20_000u64 {
        let case = case(seed);
        let mut levels = [255u8; SLOTS];
        levels[MASTER] = case.master;
        levels[BLACKOUT] = if case.blackout { 0 } else { 255 };
        let sources: Vec<Source> = case.sources.iter().map(|(_, s)| s.clone()).collect();
        let new = frame(&case.patch, &sources, &case.raw, levels);
        let old = old_frame(&case);
        for at in 0..SPACE {
            let got = new.get(&at).copied().unwrap_or((0, Tag::Rest));
            if got != old[at as usize] {
                differences.push((seed, at, got, old[at as usize]));
            }
        }
    }
    assert!(
        differences.is_empty(),
        "{} differences (seed, channel, reference, engine); the first: {:?}",
        differences.len(),
        &differences[..differences.len().min(8)]
    );
}
