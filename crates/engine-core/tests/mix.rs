//! From the unit tests of `mix`, through the public API: commands go through `update`,
//! and `frame` writes the bytes that go out.

use engine_core::*;
use std::time::Duration;

/// Channel 7 of universe 1, counted from 0 over the space.
const AT: u32 = 6;
/// Channel 8 of universe 1, beside it.
const BESIDE: u32 = 7;

/// Channel `at` of universe 1, counted from 0.
fn channel(at: u32) -> Channel {
    let address = u16::try_from(at + 1).unwrap();
    ChannelNumbers {
        universe: 1,
        address,
    }
    .check(Universes::ONE)
    .unwrap()
}

const fn patched(at: u32, rest: u8, dark: u8, flags: Flags, follows: Follows) -> Configured {
    Configured {
        at,
        rest,
        dark,
        flags,
        follows,
    }
}

fn play(slot: usize) -> PlayId {
    PlayId::new(slot, 1).unwrap()
}

/// A play of `look` 7 in `slot` at `rank`, launched as `when` says.
fn start(slot: usize, rank: Rank, when: When) -> EngineCommand {
    EngineCommand::Start {
        play: play(slot),
        look: 7,
        rank,
        when,
    }
}

/// The play that offers in most tests: slot 0, at once.
fn playing() -> EngineCommand {
    start(0, Rank::Show, When::Now)
}

fn set(at: u32, value: u8) -> EngineCommand {
    EngineCommand::SetChannel {
        channel: channel(at),
        value,
    }
}

fn master(level: u8) -> EngineCommand {
    EngineCommand::Master { level }
}

fn blackout() -> EngineCommand {
    EngineCommand::Blackout {
        hold: BlackoutHold {
            latched: true,
            holders: 0,
        },
    }
}

fn grab(entry: usize, change: GrabChange) -> EngineCommand {
    EngineCommand::Grab {
        entry: GrabEntry::new(entry).unwrap(),
        change,
    }
}

/// What the state and the grabs are after `commands`, with the raw channels of one
/// universe.
fn after(commands: &[EngineCommand]) -> (State, ([Levels; 1], [ChannelSet; 1]), Box<Grabs>) {
    let (mut raw, mut holds, mut grabs) =
        ([Levels::ZERO], [ChannelSet::NONE], Box::new(Grabs::NONE));
    let state = commands
        .iter()
        .fold(State::new(Priority::RealTime), |state, command| {
            update(state, &mut raw, &mut holds, &mut grabs, *command)
        });
    (state, (raw, holds), grabs)
}

/// One frame into `all`: the state `commands` leave, then each play `slot` offers
/// `word` on its field.
fn frame_after(
    all: &mut Channels,
    commands: &[EngineCommand],
    patch: PatchedChannels<'_>,
    offers: &[(usize, Field, u16)],
) {
    let (state, (raw, holds), grabs) = after(commands);
    frame(&state, &grabs, (&raw, &holds), patch, all, |offer| {
        for (slot, at, word) in offers {
            offer.play(*slot, *at, *word);
        }
    });
}

/// A word that sets one byte to `byte`.
fn byte_word(byte: u8) -> u16 {
    u16::from(byte) << 8
}

#[test]
fn rows_1_and_2_decide_each_channel() {
    let play = SourceTag::of(0).unwrap();
    // (row, what the play offers, raw hold, blackout, byte out, source)
    let cases = [
        ("nothing", None, None, false, 0, SourceTag::REST),
        ("a light", Some(255), None, false, 255, play),
        (
            "2 raw over a light",
            Some(255),
            Some(9),
            false,
            9,
            SourceTag::RAW,
        ),
        (
            "2 raw at 0 over a light",
            Some(255),
            Some(0),
            false,
            0,
            SourceTag::RAW,
        ),
        (
            "2 raw over nothing",
            None,
            Some(9),
            false,
            9,
            SourceTag::RAW,
        ),
        (
            "1 blackout over a raw hold",
            None,
            Some(9),
            true,
            0,
            SourceTag::RAW,
        ),
        ("1 blackout over a light", Some(255), None, true, 0, play),
        (
            "1 blackout over nothing",
            None,
            None,
            true,
            0,
            SourceTag::REST,
        ),
    ];
    // channels 7 and 8 of universe 1 are patched, at rest 0, following Blackout
    let patch = [AT, BESIDE].map(|at| patched(at, 0, 0, Flags::NONE, Follows::BLACKOUT));
    let followers = [AT, BESIDE].map(Field::Byte);
    for (row, offered, hold, dark, out, source) in cases {
        let mut all = Box::new(Channels::NEW);
        all.configure(&[], &patch);
        // the frame before: the play set channel 8
        let before = [(0, Field::Byte(BESIDE), byte_word(3))];
        frame_after(&mut all, &[playing()], (&patch, &followers), &before);
        let commands: Vec<_> = [Some(playing()), hold.map(|level| set(AT, level))]
            .into_iter()
            .flatten()
            .chain(dark.then(blackout))
            .collect();
        let offers: Vec<_> = offered
            .map(|level| (0, Field::Byte(AT), byte_word(level)))
            .into_iter()
            .collect();
        frame_after(&mut all, &commands, (&patch, &followers), &offers);
        assert_eq!(
            (all.values()[0].0[6], all.source(channel(AT))),
            (out, source),
            "{row}"
        );
        assert_eq!(
            (all.values()[0].0[7], all.source(channel(BESIDE))),
            (0, SourceTag::REST),
            "{row}: channel 8"
        );
    }
}

#[test]
fn a_released_hold_gives_the_channel_back_to_rest_in_the_next_frame() {
    let patch = [patched(AT, 40, 0, Flags::NONE, Follows::NONE)];
    let mut all = Box::new(Channels::NEW);
    all.configure(&[], &patch);
    let release = EngineCommand::ReleaseChannel {
        channel: channel(AT),
    };
    // (frame, commands, byte out, source)
    let frames = [
        ("held", vec![set(AT, 9)], 9, SourceTag::RAW),
        ("released", vec![set(AT, 9), release], 40, SourceTag::REST),
    ];
    for (name, commands, out, source) in frames {
        frame_after(&mut all, &commands, (&patch, &[]), &[]);
        assert_eq!(
            (all.values()[0].0[6], all.source(channel(AT))),
            (out, source),
            "{name}"
        );
    }
}

#[test]
fn a_patched_channel_a_raw_hold_sets_moves_by_its_levels_once() {
    // channel 7 of universe 1, patched, fades, follows Master at half: the held 200
    // shows 200 x 128 / 255 = 100.4, so 100; moved twice it would be 50
    let patch = [patched(AT, 0, 0, Flags::FADE, Follows::MASTER)];
    let mut all = Box::new(Channels::NEW);
    all.configure(&[], &patch);
    let commands = [master(128), set(AT, 200)];
    frame_after(&mut all, &commands, (&patch, &[Field::Byte(AT)]), &[]);
    assert_eq!(
        (all.values()[0].0[6], all.source(channel(AT))),
        (100, SourceTag::RAW)
    );
}

#[test]
fn a_pair_follower_moves_as_one_word() {
    // Master at 128 (half). Worked by hand (docs/design/channel-model.md, Rules):
    // 0xB333 = 45,875; x 128 / 255 = 23,027.45, so 0x59F3: 89, 243. Byte by byte it
    // would be 90, 26. A reverse dimmer, dark 0xFFFF, at 0x4C00 = 19,456:
    // 65,535 - round(46,079 x 128 / 255) = 42,405 = 0xA5A5.
    let both = Follows::MASTER.with(Follows::BLACKOUT);
    let (fade, jump) = (Flags::FADE.with(Flags::PAIR), Flags::PAIR);
    let pair = Field::Word(Pair { coarse: 0, fine: 1 });
    // (case, flags, dark bytes, word offered, commands, bytes out)
    let cases = [
        (
            "master half",
            fade,
            [0, 0],
            0xB333,
            vec![master(128)],
            [89, 243],
        ),
        ("blackout", fade, [0, 0], 0xB333, vec![blackout()], [0, 0]),
        (
            "master and blackout full",
            fade,
            [0, 0],
            0xB333,
            vec![],
            [0xB3, 0x33],
        ),
        (
            "reverse, master half",
            fade,
            [255, 255],
            0x4C00,
            vec![master(128)],
            [165, 165],
        ),
        (
            "reverse, blackout",
            fade,
            [255, 255],
            0x4C00,
            vec![blackout()],
            [255, 255],
        ),
        (
            "jump, master half",
            jump,
            [0, 0],
            0xB333,
            vec![master(128)],
            [0xB3, 0x33],
        ),
        (
            "jump, master 0",
            jump,
            [3, 0],
            0xB333,
            vec![master(0)],
            [3, 0],
        ),
    ];
    for (case, flags, dark, word, levels, out) in cases {
        let patch = [0, 1].map(|at| patched(at, 0, dark[at as usize], flags, both));
        let mut all = Box::new(Channels::NEW);
        all.configure(&[], &patch);
        let commands: Vec<_> = [playing()].into_iter().chain(levels).collect();
        frame_after(&mut all, &commands, (&patch, &[pair]), &[(0, pair, word)]);
        assert_eq!(all.values()[0].0[..2], out, "{case}");
    }
}

#[test]
fn a_channel_follows_only_the_slots_it_names() {
    // channels 1 to 4 patched at 200, fading, following nothing, Master, Blackout,
    // both. Channel 5 is unpatched and has a raw hold of 200. It follows Blackout only.
    let follows = [
        Follows::NONE,
        Follows::MASTER,
        Follows::BLACKOUT,
        Follows::MASTER.with(Follows::BLACKOUT),
    ];
    let patch: Vec<Configured> = (0..4)
        .map(|at| patched(at, 200, 0, Flags::FADE, follows[at as usize]))
        .collect();
    let followers = [1, 2, 3].map(Field::Byte);
    // (case, levels, bytes of channels 1 to 5): 200 x 128 / 255 = 100.4
    let cases = [
        ("all full", vec![], [200, 200, 200, 200, 200]),
        ("master half", vec![master(128)], [200, 100, 200, 100, 200]),
        ("blackout", vec![blackout()], [200, 200, 0, 0, 0]),
    ];
    for (case, levels, out) in cases {
        let mut all = Box::new(Channels::NEW);
        all.configure(&[], &patch);
        let commands: Vec<_> = [set(4, 200)].into_iter().chain(levels).collect();
        frame_after(&mut all, &commands, (&patch, &followers), &[]);
        assert_eq!(all.values()[0].0[..5], out, "{case}");
    }
}

/// The virtual dimmer slots (2 to 7) have no command yet: in a frame they are full.
/// So only Master and Blackout move a follower here.
#[test]
fn a_follower_moves_toward_dark_by_its_levels() {
    let (fade, jump) = (Flags::FADE, Flags::NONE);
    let (master_bit, blackout_bit) = (Follows::MASTER, Follows::BLACKOUT);
    let both = master_bit.with(blackout_bit);
    // (case, value, dark, flags, follows, levels, out)
    let cases = [
        (
            "jump, blackout on",
            200,
            0,
            jump,
            blackout_bit,
            vec![blackout()],
            0,
        ),
        (
            "jump, blackout off",
            200,
            0,
            jump,
            blackout_bit,
            vec![],
            200,
        ),
        (
            "fade, blackout on",
            200,
            0,
            fade,
            blackout_bit,
            vec![blackout()],
            0,
        ),
        (
            "fade, blackout off",
            200,
            0,
            fade,
            blackout_bit,
            vec![],
            200,
        ),
        (
            "reverse dimmer dark",
            10,
            255,
            fade,
            blackout_bit,
            vec![blackout()],
            255,
        ),
        (
            "master at half",
            200,
            0,
            fade,
            master_bit,
            vec![master(128)],
            100,
        ),
        // 255 x 128 / 255 = 128
        (
            "full at master 128",
            255,
            0,
            fade,
            master_bit,
            vec![master(128)],
            128,
        ),
        // 200 x 64 / 255 = 50.20
        (
            "master at a quarter",
            200,
            0,
            fade,
            master_bit,
            vec![master(64)],
            50,
        ),
        // a level at 0: dark, wherever dark is
        (
            "jump at master 0",
            200,
            10,
            jump,
            master_bit,
            vec![master(0)],
            10,
        ),
        // a slot it does not follow moves nothing
        (
            "blackout on, follows master",
            200,
            0,
            fade,
            master_bit,
            vec![blackout()],
            200,
        ),
        (
            "half rounds away from dark",
            1,
            0,
            fade,
            master_bit,
            vec![master(128)],
            1,
        ),
        (
            "under half rounds to dark",
            1,
            0,
            fade,
            master_bit,
            vec![master(127)],
            0,
        ),
        (
            "toward a dark of 255",
            0,
            255,
            fade,
            master_bit,
            vec![master(128)],
            127,
        ),
        (
            "jump at 1 stays",
            200,
            0,
            jump,
            master_bit,
            vec![master(1)],
            200,
        ),
        (
            "follows nothing",
            200,
            0,
            fade,
            Follows::NONE,
            vec![master(0), blackout()],
            200,
        ),
        (
            "blackout after master",
            200,
            9,
            fade,
            both,
            vec![master(128), blackout()],
            9,
        ),
    ];
    for (case, value, dark, flags, follows, levels, out) in cases {
        // one channel at rest at `value`, through the frame's own pass
        let patch = [patched(AT, value, dark, flags, follows)];
        let mut all = Box::new(Channels::NEW);
        all.configure(&[], &patch);
        frame_after(&mut all, &levels, (&patch, &[Field::Byte(AT)]), &[]);
        assert_eq!(all.values()[0].0[6], out, "{case}");
    }
}

#[test]
fn a_source_that_does_not_sound_offers_nothing() {
    // channel 0 a dimmer, 1 and 2 a pair, at rest 7; the last channel of the space
    let patch = [0, 1, 2].map(|at| patched(at, 7, 0, Flags::FADE, Follows::NONE));
    let dimmer = Field::Byte(0);
    let pair = Field::Word(Pair { coarse: 1, fine: 2 });
    let last = CHANNELS as u32 - 1;
    let past = Field::Word(Pair {
        coarse: last,
        fine: last + 1,
    });
    let space = Universes::new(MAX_UNIVERSES).unwrap();
    let seen = [(1, 1), (1, 2), (1, 3), (MAX_UNIVERSES, 512)]
        .map(|(universe, address)| ChannelNumbers { universe, address }.check(space).unwrap());
    // (case, commands, offers by play slot: the frame is as if only `grab 0` set the pair)
    let cases = [
        (
            "a waiting play",
            vec![
                EngineCommand::Settle {
                    at: Duration::from_millis(1),
                },
                start(4, Rank::Show, When::Beat),
            ],
            vec![(4, dimmer)],
        ),
        (
            "past the space",
            vec![start(1, Rank::Show, When::Now)],
            vec![(1, Field::Byte(u32::MAX))],
        ),
        (
            "a pair whose fine byte is past the space",
            vec![start(1, Rank::Show, When::Now)],
            vec![(1, past)],
        ),
        ("a slot past the play table", vec![], vec![(PLAYS, dimmer)]),
    ];
    let frame_of = |commands: &[EngineCommand], offers: &[(usize, Field)]| {
        let mut all = Box::new(Channels::NEW);
        all.configure(&[], &patch);
        let mut commands = commands.to_vec();
        commands.push(grab(0, GrabChange::Start));
        let (state, (raw, holds), grabs) = after(&commands);
        frame(
            &state,
            &grabs,
            (&raw, &holds),
            (&patch, &[]),
            &mut all,
            |offer| {
                offer.grab(GrabEntry::new(0).unwrap(), pair, 0x5000);
                for (slot, at) in offers {
                    offer.play(*slot, *at, 0x5000);
                }
            },
        );
        let sources = seen.map(|at| all.source(at));
        (all, sources)
    };
    let (only, only_sources) = frame_of(&[], &[]);
    for (case, commands, offers) in cases {
        let (all, sources) = frame_of(&commands, &offers);
        assert!(all.values() == only.values(), "{case}: bytes");
        assert_eq!(sources, only_sources, "{case}: sources");
    }
}

#[test]
fn a_grab_entry_follows_its_changes() {
    use GrabChange::{Free, Keep, Offers, Start};
    // (case, changes before, change, holding after, takes a new order)
    let cases = [
        ("start on free", vec![], Start, Some(Holding::Live), true),
        (
            "start on a kept one",
            vec![Start, Keep],
            Start,
            Some(Holding::Live),
            true,
        ),
        (
            "offers keep the start",
            vec![Start],
            Offers,
            Some(Holding::Live),
            false,
        ),
        ("offers on free", vec![], Offers, None, false),
        ("keep", vec![Start], Keep, Some(Holding::Kept), false),
        ("keep on free", vec![], Keep, None, false),
        ("free", vec![Start, Keep], Free, None, false),
    ];
    let entry = GrabEntry::new(3).unwrap();
    for (case, before, change, holding, takes) in cases {
        let commands: Vec<_> = before.into_iter().map(|change| grab(3, change)).collect();
        let order_before = after(&commands).2.get(entry).map(|grab| grab.order);
        let commands: Vec<_> = commands.into_iter().chain([grab(3, change)]).collect();
        let now = after(&commands).2.get(entry);
        assert_eq!(now.map(|grab| grab.holding), holding, "{case}");
        let order = now.map(|grab| grab.order);
        assert_eq!(
            order.is_some() && order != order_before,
            takes,
            "{case}: order"
        );
    }
    assert_eq!(GrabEntry::new(GRABS), None);
    assert_eq!(GRABS + PLAYS, SOURCES);
}
