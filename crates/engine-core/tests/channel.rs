//! From the unit tests of `channel`, through the public API: raw holds go through
//! `update`, and `frame` writes the bytes that go out.

use engine_core::*;

/// The raw channels of `N` universes after `commands`.
fn raw<const N: usize>(commands: &[EngineCommand]) -> ([Levels; N], [ChannelSet; N]) {
    let (mut raw, mut holds, mut grabs) = ([Levels::ZERO; N], [ChannelSet::NONE; N], Grabs::NONE);
    commands
        .iter()
        .fold(State::new(Priority::RealTime), |state, command| {
            update(state, &mut raw, &mut holds, &mut grabs, *command)
        });
    (raw, holds)
}

fn channel(universes: u16, universe: u16, address: u16) -> Channel {
    ChannelNumbers { universe, address }
        .check(Universes::new(universes).unwrap())
        .unwrap()
}

fn set(channel: Channel, value: u8) -> EngineCommand {
    EngineCommand::SetChannel { channel, value }
}

fn release(channel: Channel) -> EngineCommand {
    EngineCommand::ReleaseChannel { channel }
}

#[test]
fn a_channel_set_holds_each_address_on_its_own() {
    let channel = |(universe, address)| channel(2, universe, address);
    // (held, then released, the addresses held after, counted from 1)
    type Addresses<'a> = &'a [(u16, u16)];
    let cases: [(Addresses, Addresses, Addresses); 5] = [
        (&[], &[], &[]),
        (
            &[(1, 1), (1, 64), (1, 65), (2, 512)],
            &[],
            &[(1, 1), (1, 64), (1, 65), (2, 512)],
        ),
        (&[(1, 64), (1, 65)], &[(1, 65)], &[(1, 64)]),
        (&[(2, 1)], &[(2, 1), (2, 1)], &[]),
        (&[(1, 3)], &[(2, 3)], &[(1, 3)]), // another universe stays
    ];
    for (on, off, after) in cases {
        let commands: Vec<_> = (on.iter().map(|at| set(channel(*at), 1)))
            .chain(off.iter().map(|at| release(channel(*at))))
            .collect();
        let (_, holds) = raw::<2>(&commands);
        for universe in 1..=2 {
            for address in 1..=512 {
                let has = after.contains(&(universe, address));
                assert_eq!(
                    holds[usize::from(universe - 1)].has(usize::from(address - 1)),
                    has,
                    "{on:?} {off:?}: {universe} {address}"
                );
            }
        }
    }
    // past the universe, or on a shorter buffer: nothing
    let every: Vec<_> = (1..=512)
        .map(|address| set(channel((1, address)), 1))
        .collect();
    assert!(!raw::<1>(&every).1[0].has(512));
    assert_eq!(raw::<1>(&[set(channel((2, 1)), 1)]).1, [ChannelSet::NONE]);
}

#[test]
fn a_channel_has_one_place_in_the_space() {
    assert_eq!(CHANNELS, 32_768);
    // (universe, address): its row of levels and its place in it, counted from 0
    let cases = [(1, 1), (1, 512), (2, 1), (64, 512)];
    for (universe, address) in cases {
        let at = channel(MAX_UNIVERSES, universe, address);
        let (levels, holds) = raw::<64>(&[set(at, 9)]);
        let (row, place) = (usize::from(universe - 1), usize::from(address - 1));
        let held: Vec<_> = (0..64)
            .flat_map(|row| (0..ADDRESSES).map(move |place| (row, place)))
            .filter(|(row, place)| holds[*row].has(*place))
            .collect();
        assert_eq!(held, [(row, place)], "{universe}/{address}");
        assert_eq!(levels[row].0[place], 9, "{universe}/{address}");
    }
}

#[test]
fn a_source_tag_names_an_entry_of_the_table() {
    // docs/engine.md, "Source table": 1,024 entries; rest and a raw hold name none
    // (case, tag, the entry it names)
    let cases = [
        ("rest", Some(SourceTag::REST), None),
        ("a raw hold", Some(SourceTag::RAW), None),
        ("the first entry", SourceTag::of(0), Some(0)),
        ("the last entry", SourceTag::of(1023), Some(1023)),
        ("past the table", SourceTag::of(1024), None),
    ];
    for (case, tag, entry) in cases {
        assert_eq!(tag.and_then(SourceTag::entry), entry, "{case}");
    }
}

#[test]
fn follows_holds_one_bit_per_slot() {
    let both = Follows::MASTER.with(Follows::BLACKOUT);
    // (case, follows, its byte, has Master, has Blackout)
    let cases = [
        ("none", Follows::NONE, 0b00, false, false),
        ("master", Follows::MASTER, 0b01, true, false),
        ("blackout", Follows::BLACKOUT, 0b10, false, true),
        ("both", both, 0b11, true, true),
        (
            "master with master",
            Follows::MASTER.with(Follows::MASTER),
            0b01,
            true,
            false,
        ),
        (
            "both with blackout",
            both.with(Follows::BLACKOUT),
            0b11,
            true,
            true,
        ),
    ];
    for (case, follows, bits, master, blackout) in cases {
        let seen = (
            follows.bits(),
            follows.has(Follows::MASTER),
            follows.has(Follows::BLACKOUT),
        );
        assert_eq!(seen, (bits, master, blackout), "{case}");
    }
    assert!(
        both.has(both) && !Follows::MASTER.has(both),
        "has every slot of both"
    );
}

#[test]
fn a_patch_configures_its_channels_and_gives_the_old_ones_back() {
    let one = |at, rest, dark, flags, follows| Configured {
        at,
        rest,
        dark,
        flags,
        follows,
    };
    let both = Follows::MASTER.with(Follows::BLACKOUT);
    let old = [
        one(0, 200, 3, Flags::NONE, Follows::BLACKOUT),
        one(1, 7, 0, Flags::FADE, both),
    ];
    let new = [
        one(1, 9, 255, Flags::FADE, Follows::MASTER),
        one(2, 4, 0, Flags::HIGHEST, Follows::NONE),
    ];
    let followers = [1, 2].map(Field::Byte);
    let frame_of = |all: &mut Channels, patch: PatchedChannels<'_>, commands: &[EngineCommand]| {
        let held = channel(1, 1, 1);
        let commands: Vec<_> = [set(held, 100)]
            .into_iter()
            .chain(commands.iter().copied())
            .collect();
        let mut grabs = Grabs::NONE;
        let (mut raw, mut holds) = ([Levels::ZERO], [ChannelSet::NONE]);
        let state = commands
            .iter()
            .fold(State::new(Priority::RealTime), |state, command| {
                update(state, &mut raw, &mut holds, &mut grabs, *command)
            });
        frame(&state, &grabs, (&raw, &holds), patch, all, |_| {});
        all.values()[0].0[..4].to_vec()
    };
    let master_0 = EngineCommand::Master { level: 0 };
    let blackout = EngineCommand::Blackout {
        hold: BlackoutHold {
            latched: true,
            holders: 0,
        },
    };
    let mut all = Box::new(Channels::NEW);
    all.configure(&[], &old);
    // channel 1 is held raw at 100 in every frame
    assert_eq!(
        frame_of(&mut all, (&old, &[]), &[]),
        [100, 7, 0, 0],
        "the old patch at rest"
    );
    all.configure(&old, &new);
    assert_eq!(all.values()[0].0[..4], [0; 4], "before the next frame");
    // (case, commands, channels 1 to 4). A channel that no light uses follows Blackout
    // only, toward a dark of 0: channel 1 is no longer dark at 3. Channel 2 goes to its
    // dark of 255 with Master and keeps its rest in a blackout.
    let cases = [
        ("at rest", vec![], [100, 9, 4, 0]),
        ("master 0", vec![master_0], [100, 255, 4, 0]),
        ("blackout", vec![blackout], [0, 9, 4, 0]),
    ];
    for (case, commands, out) in cases {
        assert_eq!(
            frame_of(&mut all, (&new, &followers), &commands),
            out,
            "{case}"
        );
    }
}

#[test]
fn universes_are_1_to_64() {
    // (count, valid)
    let cases = [
        (0, false),
        (1, true),
        (64, true),
        (65, false),
        (u16::MAX, false),
    ];
    for (count, valid) in cases {
        assert_eq!(Universes::new(count).is_some(), valid, "{count}");
    }
}
