//! `plan(seed)`: the generator of scripts (`research/simulation-testing.md`). Its own small
//! PRNG makes each script from the seed alone.

use crate::{Action, Fault, Script, Step};
use alloc::format;
use alloc::vec::Vec;
use serde_json::{Value, json};

/// The saved looks of a planned script: one more than the plays, so that a press can find no free
/// play.
pub const LOOKS: u16 = 33;

/// A look that is not saved.
pub const UNSAVED: u16 = 99;

/// The time between two ticks: 1/44 s, the `RATE` of `ui/src/browser-port.ts`.
pub const TICK_US: u64 = 1_000_000 / 44;

/// The most steps of one planned script. A long script presses 33 looks, so a press can find no
/// free play.
const STEPS: u64 = 120;

/// The Master levels at the edges of the rounding. Half of the Master steps use one of them.
const EDGES: [u8; 6] = [0, 1, 127, 128, 254, 255];

/// The address in universe 1 of the marker channel of `hand`: from 512 down. No light uses it.
pub const fn marker(hand: u8) -> u16 {
    512 - hand as u16
}

/// The script of `seed` for `hands` hands: 33 looks with random pixels, then up to 120 slice
/// commands. A gap between two steps is 0 µs (one wake), less than a tick, a few ticks, or up to
/// one second.
pub fn plan(seed: u64, hands: u8) -> Script {
    script(seed, hands, false)
}

/// The script of `seed` for `hands` hands with faults: one step in ten is a late tick, a dropped
/// connection or a lost output frame. Runner 1 plays no faults.
pub fn plan_with_faults(seed: u64, hands: u8) -> Script {
    script(seed, hands, true)
}

fn script(seed: u64, hands: u8, faults: bool) -> Script {
    let mut random = Random(seed);
    let looks = (1..=LOOKS)
        .map(|look| (look, [0; 3].map(|_: u8| random.byte())))
        .collect();
    let mut at_us = 0;
    let mut fresh = 1;
    let count = random.below(STEPS + 1);
    let steps: Vec<Step> = (0..count)
        .map(|_| {
            at_us += random.gap();
            let hand = random.below(u64::from(hands)) as u8;
            let action = if faults && random.below(10) == 0 {
                Action::Fault(random.fault())
            } else {
                Action::Command(random.command(hand, &mut fresh))
            };
            Step {
                at_us,
                hand,
                action,
            }
        })
        .collect();
    Script {
        case: format!("seed {seed:#x}"),
        looks,
        steps,
    }
}

/// SplitMix64: one 64-bit state, no OS entropy.
struct Random(u64);

impl Random {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// A number below `n`.
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }

    fn byte(&mut self) -> u8 {
        self.below(256) as u8
    }

    fn gap(&mut self) -> u64 {
        match self.below(20) {
            0..=4 => 0,
            5..=11 => self.below(TICK_US),
            12..=16 => self.below(5 * TICK_US),
            _ => self.below(1_000_000),
        }
    }

    /// A late tick, less than one tick period late, a dropped connection or a lost frame.
    fn fault(&mut self) -> Fault {
        match self.below(3) {
            0 => Fault::LateTick {
                late_us: self.below(TICK_US),
            },
            1 => Fault::Drop,
            _ => Fault::LoseFrame,
        }
    }

    /// One slice command of `hand`. Three of four pad presses take the next look that no press
    /// took, so that the plays can fill.
    fn command(&mut self, hand: u8, fresh: &mut u16) -> Value {
        match self.below(16) {
            0..=6 => {
                let look = if self.below(4) != 0 && *fresh <= LOOKS {
                    *fresh += 1;
                    *fresh - 1
                } else if self.below(8) == 0 {
                    UNSAVED
                } else {
                    1 + self.below(u64::from(LOOKS)) as u16
                };
                json!({"StartLook": {"look": look}})
            }
            7..=9 => {
                let level = if self.below(2) == 0 {
                    EDGES[self.below(6) as usize]
                } else {
                    self.byte()
                };
                json!({"SetMaster": {"level": level}})
            }
            10..=12 => json!({"Blackout": {"on": self.below(2) == 0}}),
            13..=14 => json!({"SetBlackoutLatch": {"on": self.below(2) == 0}}),
            _ => {
                json!({"SetChannel": {"channel": {"universe": 1, "address": marker(hand)}, "value": crate::model::MARK}})
            }
        }
    }
}
