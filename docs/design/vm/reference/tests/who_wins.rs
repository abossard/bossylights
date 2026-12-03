//! The rows of `docs/design/who-wins.md` as examples with their bytes. Each expected
//! byte is worked by hand from that page, not from code.

use std::collections::BTreeMap;
mod common;
use common::{BLACKOUT, Config, Field, MASTER, Patch, Rank, SLOTS, Source, Tag, frame};

const FULL: [u8; SLOTS] = [255; SLOTS];

fn follows(slots: &[usize]) -> [bool; SLOTS] {
    let mut out = [false; SLOTS];
    for &slot in slots {
        out[slot] = true;
    }
    out
}

/// A small rig. 0: dimmer (rest 0, dark 0, fades, follows Master and Blackout).
/// 1: shutter (rest 255 open, dark 0 closed, jumps, follows Blackout).
/// 2 and 3: pan coarse and fine, one pair (rest 128, 0; fades; follows nothing).
/// 4: a reverse dimmer (dark 255, rest 255, fades, follows Master and Blackout).
/// 5: a colour wheel (jumps, follows Master: a jump follower).
fn rig() -> Patch {
    let mut patch = Patch::default();
    let dimmer = Config {
        rest: 0,
        dark: 0,
        fades: true,
        highest: false,
        follows: follows(&[MASTER, BLACKOUT]),
    };
    patch.channels.insert(0, dimmer);
    patch.channels.insert(
        1,
        Config {
            rest: 255,
            dark: 0,
            fades: false,
            highest: false,
            follows: follows(&[BLACKOUT]),
        },
    );
    patch.channels.insert(
        2,
        Config {
            rest: 128,
            dark: 0,
            fades: true,
            highest: false,
            follows: follows(&[]),
        },
    );
    patch.channels.insert(
        3,
        Config {
            rest: 0,
            dark: 0,
            fades: true,
            highest: false,
            follows: follows(&[]),
        },
    );
    patch.channels.insert(
        4,
        Config {
            rest: 255,
            dark: 255,
            ..dimmer
        },
    );
    patch.channels.insert(
        5,
        Config {
            rest: 0,
            dark: 0,
            fades: false,
            highest: false,
            follows: follows(&[MASTER]),
        },
    );
    patch.pairs.insert(2, 3);
    patch
}

fn source(entry: u16, rank: Rank, order: u64, offers: &[(Field, u16)]) -> Source {
    Source {
        entry,
        rank,
        order,
        offers: offers.iter().copied().collect(),
    }
}

/// A byte as an offered word: the byte field takes the high byte.
fn byte(value: u8) -> u16 {
    u16::from(value) << 8
}

const PAN: Field = Field::Word { coarse: 2, fine: 3 };

struct Row {
    name: &'static str,
    patch: Patch,
    sources: Vec<Source>,
    raw: Vec<(u32, u8)>,
    levels: [u8; SLOTS],
    /// channel, byte, who
    expected: Vec<(u32, u8, Tag)>,
}

fn highest_on(mut patch: Patch, at: u32) -> Patch {
    patch.channels.get_mut(&at).unwrap().highest = true;
    patch
}

fn levels(master: u8, blackout: u8) -> [u8; SLOTS] {
    let mut out = FULL;
    out[MASTER] = master;
    out[BLACKOUT] = blackout;
    out
}

#[test]
fn the_rows_of_who_wins() {
    use Rank::{Autopilot, Manual, Show};
    let d = Field::Byte(0);
    let rows = vec![
        Row {
            name: "nobody offers: rest, an open shutter",
            patch: rig(),
            sources: vec![],
            raw: vec![],
            levels: FULL,
            expected: vec![
                (0, 0, Tag::Rest),
                (1, 255, Tag::Rest),
                (2, 128, Tag::Rest),
                (3, 0, Tag::Rest),
            ],
        },
        Row {
            name: "rule 1: each channel on its own",
            patch: rig(),
            sources: vec![
                source(0, Show, 1, &[(d, byte(10))]),
                source(
                    1,
                    Autopilot,
                    2,
                    &[(d, byte(20)), (Field::Byte(1), byte(30))],
                ),
            ],
            raw: vec![],
            levels: FULL,
            expected: vec![(0, 10, Tag::Source(0)), (1, 30, Tag::Source(1))],
        },
        Row {
            name: "rule 2: manual beats show, also when the show started later",
            patch: rig(),
            sources: vec![
                source(0, Manual, 1, &[(d, byte(10))]),
                source(1, Show, 2, &[(d, byte(200))]),
            ],
            raw: vec![],
            levels: FULL,
            expected: vec![(0, 10, Tag::Source(0))],
        },
        Row {
            name: "rule 2: show beats autopilot",
            patch: rig(),
            sources: vec![
                source(0, Autopilot, 5, &[(d, byte(99))]),
                source(1, Show, 1, &[(d, byte(7))]),
            ],
            raw: vec![],
            levels: FULL,
            expected: vec![(0, 7, Tag::Source(1))],
        },
        Row {
            name: "rule 3: among equals the one that started last wins",
            patch: rig(),
            sources: vec![
                source(0, Show, 1, &[(d, byte(200))]),
                source(1, Show, 2, &[(d, byte(10))]),
            ],
            raw: vec![],
            levels: FULL,
            expected: vec![(0, 10, Tag::Source(1))],
        },
        Row {
            name: "rule 3, highest: the greater distance from dark wins among equals",
            patch: highest_on(rig(), 0),
            sources: vec![
                source(0, Show, 1, &[(d, byte(200))]),
                source(1, Show, 2, &[(d, byte(10))]),
            ],
            raw: vec![],
            levels: FULL,
            expected: vec![(0, 200, Tag::Source(0))],
        },
        Row {
            name: "rule 3, highest: a reverse dimmer at 0 beats 255",
            patch: highest_on(rig(), 4),
            sources: vec![
                source(0, Show, 2, &[(Field::Byte(4), byte(255))]),
                source(1, Show, 1, &[(Field::Byte(4), byte(0))]),
            ],
            raw: vec![],
            levels: FULL,
            expected: vec![(4, 0, Tag::Source(1))],
        },
        Row {
            name: "rule 3, highest: rank still goes first",
            patch: highest_on(rig(), 0),
            sources: vec![
                source(0, Show, 1, &[(d, byte(200))]),
                source(1, Manual, 2, &[(d, byte(10))]),
            ],
            raw: vec![],
            levels: FULL,
            expected: vec![(0, 10, Tag::Source(1))],
        },
        Row {
            name: "rule 1: a pair is one word, split last",
            patch: rig(),
            sources: vec![
                source(0, Show, 1, &[(PAN, 0x1234)]),
                source(1, Show, 2, &[(PAN, 0xABCD)]),
            ],
            raw: vec![],
            levels: FULL,
            expected: vec![(2, 0xAB, Tag::Source(1)), (3, 0xCD, Tag::Source(1))],
        },
        Row {
            name: "a gap: the next source down shows through",
            patch: rig(),
            sources: vec![
                source(0, Manual, 2, &[(Field::Byte(1), byte(1))]),
                source(1, Autopilot, 1, &[(d, byte(77))]),
            ],
            raw: vec![],
            levels: FULL,
            expected: vec![(0, 77, Tag::Source(1)), (1, 1, Tag::Source(0))],
        },
        Row {
            name: "a raw hold replaces the byte, also with 0",
            patch: rig(),
            sources: vec![source(0, Manual, 1, &[(Field::Byte(1), byte(200))])],
            raw: vec![(1, 0)],
            levels: FULL,
            expected: vec![(1, 0, Tag::Raw)],
        },
        Row {
            name: "a held fine under a winning word: the winner's coarse, the held fine",
            patch: rig(),
            sources: vec![source(0, Show, 1, &[(PAN, 0x1234)])],
            raw: vec![(3, 0x99)],
            levels: FULL,
            expected: vec![(2, 0x12, Tag::Source(0)), (3, 0x99, Tag::Raw)],
        },
        Row {
            // 70% of 255 is 178.5: the look offers 179. 179 x 128 / 255 = 89.85: 90.
            name: "Master scales: a dimmer at 179 under Master 128 sends 90",
            patch: rig(),
            sources: vec![source(0, Show, 1, &[(d, byte(179))])],
            raw: vec![],
            levels: levels(128, 255),
            expected: vec![(0, 90, Tag::Source(0)), (1, 255, Tag::Rest)],
        },
        Row {
            // dark 255, value 55: 255 - 200 x 128 / 255 = 255 - 100.39 = 155
            name: "Master moves a reverse dimmer toward its dark, 255",
            patch: rig(),
            sources: vec![source(0, Show, 1, &[(Field::Byte(4), byte(55))])],
            raw: vec![],
            levels: levels(128, 255),
            expected: vec![(4, 155, Tag::Source(0))],
        },
        Row {
            name: "a jump follower: the byte while no level is 0",
            patch: rig(),
            sources: vec![source(0, Show, 1, &[(Field::Byte(5), byte(40))])],
            raw: vec![],
            levels: levels(1, 255),
            expected: vec![(5, 40, Tag::Source(0))],
        },
        Row {
            name: "a jump follower: dark when a level is 0",
            patch: rig(),
            sources: vec![source(0, Show, 1, &[(Field::Byte(5), byte(40))])],
            raw: vec![],
            levels: levels(0, 255),
            expected: vec![(5, 0, Tag::Source(0))],
        },
        Row {
            name: "Blackout: each follower to its dark, a shutter closes, pan stays, the tag stays",
            patch: rig(),
            sources: vec![source(
                0,
                Show,
                1,
                &[(d, byte(179)), (PAN, 0x1234), (Field::Byte(4), byte(55))],
            )],
            raw: vec![],
            levels: levels(255, 0),
            expected: vec![
                (0, 0, Tag::Source(0)),
                (1, 0, Tag::Rest),
                (2, 0x12, Tag::Source(0)),
                (3, 0x34, Tag::Source(0)),
                (4, 255, Tag::Source(0)),
            ],
        },
        Row {
            name: "Blackout also takes a raw hold on a follower to dark",
            patch: rig(),
            sources: vec![],
            raw: vec![(0, 200)],
            levels: levels(255, 0),
            expected: vec![(0, 0, Tag::Raw)],
        },
    ];
    for row in rows {
        let raw: BTreeMap<u32, u8> = row.raw.iter().copied().collect();
        let out = frame(&row.patch, &row.sources, &raw, row.levels);
        // The order of the sources must not matter.
        let mut turned = row.sources.clone();
        turned.reverse();
        assert_eq!(
            out,
            frame(&row.patch, &turned, &raw, row.levels),
            "{}: order of sources",
            row.name
        );
        for (at, byte, who) in row.expected {
            assert_eq!(
                out.get(&at),
                Some(&(byte, who)),
                "{}: channel {at}",
                row.name
            );
        }
    }
}

#[test]
fn two_virtual_dimmers_and_master_round_once() {
    // 200 x 128 x 128 / 255^2 = 50.39...: 50. Two roundings would give 100.39 -> 100, 50.196 -> 50.
    // 255 x 127 x 129 / 255^2 = 64.247: 64. Two roundings: 127 x 129 / 255 = 64.247 too. A case
    // where one and two roundings differ: 3 x 128 x 128 / 65025 = 0.756: 1. Two roundings:
    // 3 x 128 / 255 = 1.506 -> 2, then 2 x 128 / 255 = 1.004 -> 1. And 1 x 128 x 128 / 65025 =
    // 0.252: 0. Two roundings: 0.502 -> 1, then 0.502 -> 1. So the byte 1 tells them apart.
    let mut patch = Patch::default();
    let mut f = follows(&[MASTER, BLACKOUT]);
    f[2] = true;
    patch.channels.insert(
        0,
        Config {
            rest: 0,
            dark: 0,
            fades: true,
            highest: false,
            follows: f,
        },
    );
    let mut lv = FULL;
    lv[MASTER] = 128;
    lv[2] = 128;
    for (byte_in, expected) in [(200u8, 50u8), (3, 1), (1, 0), (255, 64)] {
        let sources = vec![source(0, Rank::Show, 1, &[(Field::Byte(0), byte(byte_in))])];
        let out = frame(&patch, &sources, &BTreeMap::new(), lv);
        assert_eq!(out[&0].0, expected, "byte {byte_in}");
    }
}
