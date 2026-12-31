//! From the unit tests of `mix`, through the public API: commands go through `update`,
//! and `frame` writes the bytes that go out.

use engine_core::*;
use std::time::Duration;

/// The rows of the first `universes` universes, and of some lights.
fn rows(universes: u16) -> Rows {
    Rows::new(0..universes, 16)
}

/// The memory of a frame beside the channels.
fn scratch() -> Scratch {
    Scratch {
        aside: Aside::new(512 * usize::from(UNIVERSES)),
        ranks: Ranks::new(4),
    }
}

/// The slots of plays that a test has room for.
const PLAYS: usize = 8;
/// More universes than an engine once had.
const UNIVERSES: u16 = 100;
/// Channel 7 of universe 1, counted from 0 over the space.
const AT: u32 = 6;
/// Channel 8 of universe 1, beside it.
const BESIDE: u32 = 7;
/// A Fade in of 0 s and no stop: each play offers the value of its cue.
const NO_FADE: Fade = Fade {
    from: FadeStart::Below,
    to_below: false,
    fade_in: Progress {
        elapsed: Duration::ZERO,
        time: Duration::ZERO,
    },
    fade_out: None,
};
/// The middle of the Fade in, from the value below.
const HALF: Fade = Fade {
    fade_in: Progress {
        elapsed: Duration::from_secs(1),
        time: Duration::from_secs(2),
    },
    ..NO_FADE
};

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

/// A play of `stack` 7 in `slot` at Normal, launched as `when` says.
fn start(slot: usize, when: When) -> EngineCommand {
    EngineCommand::Start {
        play: play(slot),
        stack: 7,
        priority: PriorityLevel::Normal,
        when,
        at_once: false,
        level: u8::MAX,
    }
}

/// The play that offers in most tests: slot 0, at once.
fn playing() -> EngineCommand {
    start(0, When::Now)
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

/// The follower index of `fields`, which no group master scales.
fn followers(fields: impl IntoIterator<Item = Field>) -> [Followers; 1] {
    [Followers {
        masters: Vec::new(),
        fields: fields.into_iter().collect(),
    }]
}

/// What the state and the grabs are after `commands`, with the raw channels of one
/// universe.
fn after(commands: &[EngineCommand]) -> (State, RawHolds, Grabs) {
    let mut raw = RawHolds::new(&rows(1), &Rows::default());
    let mut grabs = Grabs::new(8);
    let state = commands.iter().fold(
        State::new(Priority::RealTime).with_room(PLAYS, 0, 0, 0),
        |state, command| update(state, &mut raw, &mut grabs, *command),
    );
    (state, raw, grabs)
}

/// One frame into `all`: the state `commands` leave, then each play `slot` offers
/// `word` on its field.
fn frame_after(
    all: &mut Channels,
    commands: &[EngineCommand],
    patch: PatchedChannels<'_>,
    offers: &[(usize, Field, u16)],
) {
    let (state, raw, grabs) = after(commands);
    frame(
        &state,
        &grabs,
        &raw,
        patch,
        (all, &mut scratch()),
        |offer| {
            for (slot, at, word) in offers {
                offer.play(*slot, *at, *word, NO_FADE);
            }
        },
    );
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
    let followers = followers([AT, BESIDE].map(Field::Byte));
    for (row, offered, hold, dark, out, source) in cases {
        let mut all = Channels::new(&rows(1), &Rows::default());
        all.configure(&[], &patch);
        // the frame before: the play set channel 8
        let before = [(0, Field::Byte(BESIDE), byte_word(3))];
        frame_after(&mut all, &[playing()], (&patch, &followers, &[]), &before);
        let commands: Vec<_> = [Some(playing()), hold.map(|level| set(AT, level))]
            .into_iter()
            .flatten()
            .chain(dark.then(blackout))
            .collect();
        let offers: Vec<_> = offered
            .map(|level| (0, Field::Byte(AT), byte_word(level)))
            .into_iter()
            .collect();
        frame_after(&mut all, &commands, (&patch, &followers, &[]), &offers);
        assert_eq!(
            (all.values(0).unwrap().0[6], all.source(channel(AT))),
            (out, source),
            "{row}"
        );
        assert_eq!(
            (all.values(0).unwrap().0[7], all.source(channel(BESIDE))),
            (0, SourceTag::REST),
            "{row}: channel 8"
        );
    }
}

#[test]
fn a_released_hold_gives_the_channel_back_to_rest_in_the_next_frame() {
    let patch = [patched(AT, 40, 0, Flags::NONE, Follows::NONE)];
    let mut all = Channels::new(&rows(1), &Rows::default());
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
        frame_after(&mut all, &commands, (&patch, &[], &[]), &[]);
        assert_eq!(
            (all.values(0).unwrap().0[6], all.source(channel(AT))),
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
    let mut all = Channels::new(&rows(1), &Rows::default());
    all.configure(&[], &patch);
    let commands = [master(128), set(AT, 200)];
    frame_after(
        &mut all,
        &commands,
        (&patch, &followers([Field::Byte(AT)]), &[]),
        &[],
    );
    assert_eq!(
        (all.values(0).unwrap().0[6], all.source(channel(AT))),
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
        let mut all = Channels::new(&rows(1), &Rows::default());
        all.configure(&[], &patch);
        let commands: Vec<_> = [playing()].into_iter().chain(levels).collect();
        frame_after(
            &mut all,
            &commands,
            (&patch, &followers([pair]), &[]),
            &[(0, pair, word)],
        );
        assert_eq!(all.values(0).unwrap().0[..2], out, "{case}");
    }
}

#[test]
fn the_levels_of_all_group_masters_scale_a_follower_with_1_rounding() {
    let fade = Flags::FADE.with(Flags::PAIR);
    let patch = [0, 1].map(|at| patched(at, 0, 0, fade, Follows::NONE));
    // (levels below full, what 0xFFFF becomes: the exact product, rounded 1 time)
    let cases: [(Vec<u8>, u16); 6] = [
        (vec![], 0xFFFF),
        (vec![128, 200, 77], 7_791),
        (vec![250; 12], 51_674),
        (vec![250; 13], 50_661),
        ((230..250).collect(), 18_589),
        (vec![254; 40], 56_003),
    ];
    for (levels, out) in cases {
        let masters = levels.len();
        let mut state = State::new(Priority::RealTime).with_room(1, 0, masters, 0);
        state.set_group_masters(&levels);
        let follows = [Followers {
            masters: (GROUP_MASTER..).take(masters).collect(),
            fields: vec![Field::Word(Pair { coarse: 0, fine: 1 })],
        }];
        let mut raw = RawHolds::new(&rows(1), &Rows::default());
        let mut grabs = Grabs::new(0);
        for at in [0, 1] {
            state = update(state, &mut raw, &mut grabs, set(at, 0xFF));
        }
        let mut all = Channels::new(&rows(1), &Rows::default());
        all.configure(&[], &patch);
        let out_of = (&mut all, &mut scratch());
        frame(
            &state,
            &grabs,
            &raw,
            (&patch, &follows, &[]),
            out_of,
            |_| {},
        );
        assert_eq!(
            all.values(0).unwrap().0[..2],
            out.to_be_bytes(),
            "{levels:?}"
        );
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
    let followers = followers([1, 2, 3].map(Field::Byte));
    // (case, levels, bytes of channels 1 to 5): 200 x 128 / 255 = 100.4
    let cases = [
        ("all full", vec![], [200, 200, 200, 200, 200]),
        ("master half", vec![master(128)], [200, 100, 200, 100, 200]),
        ("blackout", vec![blackout()], [200, 200, 0, 0, 0]),
    ];
    for (case, levels, out) in cases {
        let mut all = Channels::new(&rows(1), &Rows::default());
        all.configure(&[], &patch);
        let commands: Vec<_> = [set(4, 200)].into_iter().chain(levels).collect();
        frame_after(&mut all, &commands, (&patch, &followers, &[]), &[]);
        assert_eq!(all.values(0).unwrap().0[..5], out, "{case}");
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
        let mut all = Channels::new(&rows(1), &Rows::default());
        all.configure(&[], &patch);
        frame_after(
            &mut all,
            &levels,
            (&patch, &followers([Field::Byte(AT)]), &[]),
            &[],
        );
        assert_eq!(all.values(0).unwrap().0[6], out, "{case}");
    }
}

#[test]
fn a_launch_on_the_beats_of_audio_waits_only_while_start_on_audio_beats_is_on() {
    let audio = EngineCommand::Select {
        source: TempoSource::Audio,
    };
    // (case, the commands before the launch, the play sounds at once)
    let cases = [
        ("the switch off", vec![audio], true),
        (
            "the switch on",
            vec![audio, EngineCommand::StartOnAudio { on: true }],
            false,
        ),
    ];
    for (case, before, at_once) in cases {
        for when in [When::Beat, When::Bar] {
            let mut commands = before.clone();
            commands.extend([
                EngineCommand::Settle {
                    at: Duration::from_millis(1),
                },
                start(4, when),
            ]);
            let (state, _, _) = after(&commands);
            assert_eq!(
                state.sounding_plays().count() == 1,
                at_once,
                "{case}, {when:?}"
            );
        }
    }
}

#[test]
fn a_source_that_does_not_sound_offers_nothing() {
    // channel 0 a dimmer, 1 and 2 a pair, at rest 7; the last channel of the show
    let patch = [0, 1, 2].map(|at| patched(at, 7, 0, Flags::FADE, Follows::NONE));
    let dimmer = Field::Byte(0);
    let pair = Field::Word(Pair { coarse: 1, fine: 2 });
    let last = 512 - 1;
    let past = Field::Word(Pair {
        coarse: last,
        fine: last + 1,
    });
    let seen = [0, 1, 2, last].map(channel);
    // (case, commands, offers by play slot: the frame is as if only `grab 0` set the pair)
    let cases = [
        (
            "a waiting play",
            vec![
                EngineCommand::Settle {
                    at: Duration::from_millis(1),
                },
                start(4, When::Beat),
            ],
            vec![(4, dimmer)],
        ),
        (
            "past the space",
            vec![start(1, When::Now)],
            vec![(1, Field::Byte(u32::MAX))],
        ),
        (
            "a pair whose fine byte is past the space",
            vec![start(1, When::Now)],
            vec![(1, past)],
        ),
        ("a slot past the play table", vec![], vec![(PLAYS, dimmer)]),
    ];
    let frame_of = |commands: &[EngineCommand], offers: &[(usize, Field)]| {
        let mut all = Channels::new(&rows(1), &Rows::default());
        all.configure(&[], &patch);
        let mut commands = commands.to_vec();
        commands.push(grab(
            0,
            GrabChange::Start {
                fade: Duration::ZERO,
            },
        ));
        let (state, raw, grabs) = after(&commands);
        frame(
            &state,
            &grabs,
            &raw,
            (&patch, &[], &[]),
            (&mut all, &mut scratch()),
            |offer| {
                offer.grab(GrabEntry::new(0).unwrap(), pair, 0x5000, None);
                for (slot, at) in offers {
                    offer.picture(*slot, *at, 0x4000);
                    offer.play(*slot, *at, 0x5000, NO_FADE);
                    offer.shift(*slot, *at, (0, u16::MAX), 0.25);
                }
            },
        );
        let sources = seen.map(|at| all.source(at));
        (all, sources)
    };
    let (only, only_sources) = frame_of(&[], &[]);
    for (case, commands, offers) in cases {
        let (all, sources) = frame_of(&commands, &offers);
        assert!(all.values(0) == only.values(0), "{case}: bytes");
        assert_eq!(sources, only_sources, "{case}: sources");
    }
}

/// A shift by the play in slot `shifts` over the word of the play in slot `below`.
#[derive(Clone, Copy)]
struct Shift {
    at: Field,
    below: Option<(usize, u16)>,
    shifts: usize,
    /// The words at the 2 ends of the travel of the channel.
    travel: (u16, u16),
    /// The part of the travel to add.
    by: f64,
    /// The fader of the play that shifts.
    level: u8,
}

/// FX-MOVE: a movement FX adds a part of the travel of its channel to the value below it.
#[test]
fn a_shift_moves_the_value_below_it() {
    /// The value at rest of both channels.
    const REST: u8 = 10;
    // the plays, in the order of their starts: the second one is at High, the others at Normal
    let priorities = [
        PriorityLevel::Normal,
        PriorityLevel::High,
        PriorityLevel::Normal,
    ];
    let [first, high, latest] = [0, 1, 2];
    // 30 of 540 degrees on a pair: 3 640.83 of 65 535
    let word = Shift {
        at: Field::Word(Pair {
            coarse: AT,
            fine: BESIDE,
        }),
        below: Some((first, 0x8000)),
        shifts: first,
        travel: (0, u16::MAX),
        by: 30.0 / 540.0,
        level: u8::MAX,
    };
    let byte = Shift {
        at: Field::Byte(AT),
        ..word
    };
    // the high bytes from 192 have other functions
    let part = Shift {
        below: Some((first, 0x6000)),
        travel: (0, 0xBFFF),
        ..word
    };
    let over = |slot| Shift {
        below: Some((slot, 0x8000)),
        ..word
    };
    // (case, the shift, the bytes out, the play that has the channel)
    let cases = [
        ("a word", word, [142, 57], first),
        // 128 + 0.1 x 65 535 / 256 = 153.6
        ("a byte", Shift { by: 0.1, ..byte }, [154, REST], first),
        (
            "a byte to its end",
            Shift { by: 0.9, ..byte },
            [255, REST],
            first,
        ),
        // 32 768 + 3 640.83 x 128 / 255 = 34 595.6
        (
            "half the fader",
            Shift { level: 128, ..word },
            [135, 36],
            first,
        ),
        // 32 768 - 3 640.83 = 29 127.2
        (
            "a channel that runs the other way",
            Shift {
                travel: (u16::MAX, 0),
                ..word
            },
            [113, 199],
            first,
        ),
        // 24 576 + 49 151 / 18 = 27 306.6
        ("over a part of the bytes", part, [106, 171], first),
        (
            "to the end of this part",
            Shift { by: 1.0, ..part },
            [191, 255],
            first,
        ),
        ("to its start", Shift { by: -1.0, ..part }, [0, 0], first),
        (
            "a value outside this part stays",
            Shift {
                travel: (0, 0x5FFF),
                ..part
            },
            [96, 0],
            first,
        ),
        (
            "a higher priority level holds the channel",
            over(high),
            [128, 0],
            high,
        ),
        (
            "over a lower priority level",
            Shift {
                shifts: high,
                ..word
            },
            [142, 57],
            first,
        ),
        (
            "a later start on the same level",
            over(latest),
            [142, 57],
            latest,
        ),
        // 10 x 256 + 10 + 3 640.83 = 6 210.8
        (
            "around the value at rest",
            Shift {
                below: None,
                ..word
            },
            [24, 67],
            first,
        ),
    ];
    let flags = Flags::FADE.with(Flags::PAIR);
    let patch = [AT, BESIDE].map(|at| patched(at, REST, 0, flags, Follows::NONE));
    for (case, shift, out, source) in cases {
        let commands: Vec<_> = (0..)
            .zip(priorities)
            .map(|(slot, priority)| EngineCommand::Start {
                play: play(slot),
                stack: 7,
                priority,
                when: When::Now,
                at_once: false,
                level: if slot == shift.shifts {
                    shift.level
                } else {
                    u8::MAX
                },
            })
            .collect();
        let (state, raw, grabs) = after(&commands);
        let mut all = Channels::new(&rows(1), &Rows::default());
        all.configure(&[], &patch);
        let patch = (&patch[..], &[][..], &[][..]);
        frame(
            &state,
            &grabs,
            &raw,
            patch,
            (&mut all, &mut scratch()),
            |offer| {
                if let Some((slot, word)) = shift.below {
                    offer.play(slot, shift.at, word, NO_FADE);
                }
                offer.shift(shift.shifts, shift.at, shift.travel, shift.by);
            },
        );
        assert_eq!(
            (&all.values(0).unwrap().0[6..8], all.source(channel(AT))),
            (&out[..], SourceTag::of(source).unwrap()),
            "{case}"
        );
    }
}

/// The word of a play on a channel, the pictures of its scripts there, and its fade.
type Pictured = (usize, Option<u8>, &'static [i32], Fade);

/// SCRIPT-FX: the picture of a script moves the word of its own play, before the Mixer compares this
/// play with the others (FX-LAYERS). The bytes of the pictures and of the words are in full steps of
/// 257, so a byte and a pair show the same.
#[test]
fn a_picture_moves_the_word_of_its_own_play() {
    /// The value at rest of the channels.
    const REST: u8 = 10;
    // the plays, in the order of their starts: the second one is at High, the others at Normal
    let priorities = [
        PriorityLevel::Normal,
        PriorityLevel::High,
        PriorityLevel::Normal,
    ];
    let [first, high, latest] = [0, 1, 2];
    let colour = Flags::FADE;
    let intensity = Flags::FADE.with(Flags::HIGHEST).with(Flags::INTENSITY);
    let full = u8::MAX;
    let on = |slot, word, by| -> Pictured { (slot, Some(word), by, NO_FADE) };
    /// The case, the channel, the fader of the first play, the plays, the byte out, and the play that
    /// has it.
    type Case = (&'static str, Flags, u8, Vec<Pictured>, u8, Option<usize>);
    let cases: [Case; 20] = [
        (
            "over black",
            colour,
            full,
            vec![on(first, 0, &[200])],
            200,
            Some(first),
        ),
        (
            "over a value",
            colour,
            full,
            vec![on(first, 50, &[200])],
            250,
            Some(first),
        ),
        (
            "2 pictures of one play",
            colour,
            full,
            vec![on(first, 0, &[120, 80])],
            200,
            Some(first),
        ),
        (
            "to the end",
            colour,
            full,
            vec![on(first, 128, &[200])],
            255,
            Some(first),
        ),
        (
            "down",
            colour,
            full,
            vec![on(first, 255, &[-200])],
            55,
            Some(first),
        ),
        (
            "down to 0",
            colour,
            full,
            vec![on(first, 50, &[-200])],
            0,
            Some(first),
        ),
        (
            "in a Fade in: the picture already has its part",
            colour,
            full,
            vec![(first, Some(110), &[40], HALF)],
            100,
            Some(first),
        ),
        (
            "a colour has no fader: its intensity has it",
            colour,
            51,
            vec![on(first, 0, &[200])],
            200,
            Some(first),
        ),
        (
            "a later start covers it",
            colour,
            full,
            vec![on(first, 0, &[200]), on(latest, 50, &[])],
            50,
            Some(latest),
        ),
        (
            "a later start with a picture of its own",
            colour,
            full,
            vec![on(first, 0, &[200]), on(latest, 50, &[30])],
            80,
            Some(latest),
        ),
        (
            "a higher priority level covers it",
            colour,
            full,
            vec![on(high, 50, &[]), on(first, 0, &[200])],
            50,
            Some(high),
        ),
        (
            "a picture with no word of its play",
            colour,
            full,
            vec![(first, None, &[200], NO_FADE)],
            REST,
            None,
        ),
        (
            "only another play has a word",
            colour,
            full,
            vec![(first, None, &[200], NO_FADE), on(latest, 50, &[])],
            50,
            Some(latest),
        ),
        (
            "a brightness below another intensity",
            intensity,
            full,
            vec![on(first, 0, &[51]), on(latest, 153, &[])],
            153,
            Some(latest),
        ),
        (
            "a brightness above another intensity",
            intensity,
            full,
            vec![on(first, 0, &[204]), on(latest, 153, &[])],
            204,
            Some(first),
        ),
        (
            "a brightness above an earlier intensity",
            intensity,
            full,
            vec![on(first, 153, &[]), on(latest, 0, &[204])],
            204,
            Some(latest),
        ),
        (
            "a mask that brings its play below another intensity",
            intensity,
            full,
            vec![on(first, 255, &[-204]), on(latest, 153, &[])],
            153,
            Some(latest),
        ),
        (
            "a mask that keeps its play above another intensity",
            intensity,
            full,
            vec![on(first, 255, &[-51]), on(latest, 153, &[])],
            204,
            Some(first),
        ),
        (
            "a brightness with its fader",
            intensity,
            51,
            vec![on(first, 50, &[100])],
            30,
            Some(first),
        ),
        (
            "a mask with its fader",
            intensity,
            51,
            vec![on(first, 250, &[-200])],
            10,
            Some(first),
        ),
    ];
    let byte = Field::Byte(AT);
    let pair = Field::Word(Pair {
        coarse: AT,
        fine: BESIDE,
    });
    for (case, flags, fader, plays, out, source) in cases {
        let commands: Vec<_> = (0..)
            .zip(priorities)
            .map(|(slot, priority)| EngineCommand::Start {
                play: play(slot),
                stack: 7,
                priority,
                when: When::Now,
                at_once: false,
                level: if slot == first { fader } else { full },
            })
            .collect();
        let (state, raw, grabs) = after(&commands);
        for (field, flags, beside) in [(byte, flags, REST), (pair, flags.with(Flags::PAIR), out)] {
            // an intensity is dark at 0
            let patch = [AT, BESIDE].map(|at| patched(at, REST, 0, flags, Follows::NONE));
            let mut all = Channels::new(&rows(1), &Rows::default());
            all.configure(&[], &patch);
            let patch = (&patch[..], &[][..], &[][..]);
            frame(
                &state,
                &grabs,
                &raw,
                patch,
                (&mut all, &mut scratch()),
                |offer| {
                    for (slot, word, by, fade) in &plays {
                        for by in *by {
                            offer.picture(*slot, field, by * 257);
                        }
                        if let Some(word) = word {
                            offer.play(*slot, field, u16::from(*word) * 257, *fade);
                        }
                    }
                },
            );
            assert_eq!(
                (&all.values(0).unwrap().0[6..8], all.source(channel(AT))),
                (
                    &[out, beside][..],
                    source.map_or(SourceTag::REST, |slot| SourceTag::of(slot).unwrap())
                ),
                "{case} on {field:?}"
            );
        }
    }
}

/// The channels of `patch`, as a new engine has them.
fn configured(patch: &[Configured]) -> Channels {
    let last = patch.last().map_or(0, |last| last.at / 512);
    let universes = u16::try_from(last + 1).unwrap();
    let mut all = Channels::new(&rows(universes), &Rows::default());
    all.configure(&[], patch);
    all
}

/// DECK-SHOWS: each side of the crossfader has a show, and the shows mix as wholes. In one show a
/// higher level covers a lower one, also with less light. Between the 2 shows the higher light
/// wins, and the later show has the colour. Each show offers all its parts, one show after the
/// other, and then the cue stacks offer.
#[test]
fn the_shows_of_the_2_sides_mix_highest_light_and_latest_colour() {
    /// Who offers in a case: a part of the first or of the second show, or a cue stack at Low.
    #[derive(Clone, Copy)]
    enum By {
        First(SongLevel),
        Second(SongLevel),
        Stack,
    }
    use By::{First, Second, Stack};
    use SongLevel::{Hit, WholeSong};
    /// The case, the channel, the offers in their order, the byte out, and the offer that has it.
    type Case = (&'static str, Flags, Vec<(By, u8, Fade)>, u8, usize);

    let light = Flags::FADE.with(Flags::HIGHEST).with(Flags::INTENSITY);
    // a dimmer that strobes above 127: a strobe stays as set, and it jumps (RIG-VARIETY)
    let strobes = light.within([[0, 127]]);
    let colour = Flags::FADE;
    let on = |by, value| (by, value, NO_FADE);
    let [first, second] = [First(WholeSong), Second(WholeSong)];
    let cases: [Case; 15] = [
        (
            "the higher light of the first show",
            light,
            vec![on(first, 200), on(second, 100)],
            200,
            0,
        ),
        (
            "the higher light of the second show",
            light,
            vec![on(first, 100), on(second, 200)],
            200,
            1,
        ),
        (
            "2 equal lights",
            light,
            vec![on(first, 100), on(second, 100)],
            100,
            1,
        ),
        (
            "the hit of the second show takes its light below the first show",
            light,
            vec![on(first, 100), on(second, 200), on(Second(Hit), 50)],
            100,
            0,
        ),
        (
            "the hit of the second show is above the first show",
            light,
            vec![on(first, 30), on(second, 200), on(Second(Hit), 50)],
            50,
            2,
        ),
        (
            "the hit of the first show takes only its own light down",
            light,
            vec![on(first, 200), on(First(Hit), 50), on(second, 100)],
            100,
            2,
        ),
        (
            "the hit of the first show is above the second show",
            light,
            vec![on(first, 200), on(First(Hit), 50), on(second, 40)],
            50,
            1,
        ),
        (
            "a Fade in of the second show starts at rest and not at the first show",
            light,
            vec![on(first, 50), (second, 200, HALF)],
            100,
            1,
        ),
        (
            "a strobe of the first show under the dimmer of the second show",
            strobes,
            vec![on(first, 200), on(second, 100)],
            200,
            0,
        ),
        (
            "a strobe in a Fade in of the second show jumps",
            strobes,
            vec![on(first, 50), (second, 200, HALF)],
            200,
            1,
        ),
        (
            "a cue stack covers the light of both shows, also at Low",
            light,
            vec![on(first, 200), on(second, 100), on(Stack, 30)],
            30,
            2,
        ),
        (
            "the colour of the later show",
            colour,
            vec![on(first, 200), on(second, 50)],
            50,
            1,
        ),
        (
            "a colour that only the first show has",
            colour,
            vec![on(first, 200)],
            200,
            0,
        ),
        (
            "a colour in a Fade in goes from the first show to the second",
            colour,
            vec![on(first, 200), (second, 100, HALF)],
            150,
            1,
        ),
        (
            "a cue stack covers the colour of both shows, also at Low",
            colour,
            vec![on(first, 200), on(second, 100), on(Stack, 30)],
            30,
            2,
        ),
    ];
    let show = |slot: usize, song| {
        let follow = EngineCommand::FollowPlayhead {
            play: play(slot),
            song: [song; 32],
        };
        [start(slot, When::Now), follow]
    };
    let stack = EngineCommand::Start {
        play: play(0),
        stack: 7,
        priority: PriorityLevel::Low,
        when: When::Now,
        at_once: false,
        level: u8::MAX,
    };
    let plays = [&[stack][..], &show(1, 1), &show(2, 2)].concat();
    let (state, raw, grabs) = after(&plays);
    let byte = Field::Byte(AT);
    let pair = Field::Word(Pair {
        coarse: AT,
        fine: BESIDE,
    });
    for (case, flags, offers, out, has) in cases {
        for sides in [[Side::Left, Side::Right], [Side::Right, Side::Left]] {
            let entry = |by| {
                let part = |side, level| SongPart {
                    side,
                    level,
                    place: 0,
                };
                match by {
                    First(level) => part(sides[0], level).entry(),
                    Second(level) => part(sides[1], level).entry(),
                    Stack => 0,
                }
            };
            for (field, flags, beside) in [(byte, flags, 0), (pair, flags.with(Flags::PAIR), out)] {
                let patch = [AT, BESIDE].map(|at| patched(at, 0, 0, flags, Follows::NONE));
                let mut all = configured(&patch);
                let patch = (&patch[..], &[][..], &[][..]);
                frame(
                    &state,
                    &grabs,
                    &raw,
                    patch,
                    (&mut all, &mut scratch()),
                    |offer| {
                        for &(by, value, fade) in &offers {
                            offer.play(entry(by), field, u16::from(value) * 257, fade);
                        }
                    },
                );
                assert_eq!(
                    (&all.values(0).unwrap().0[6..8], all.source(channel(AT))),
                    (
                        &[out, beside][..],
                        SourceTag::of(entry(offers[has].0)).unwrap()
                    ),
                    "{case} on {field:?}, first show on {:?}",
                    sides[0]
                );
            }
        }
    }

    // each channel of many universes is a light of both shows
    let every = u32::from(UNIVERSES) * u32::try_from(ADDRESSES).unwrap();
    let patch: Vec<Configured> = (0..every)
        .map(|at| patched(at, 0, 0, light, Follows::NONE))
        .collect();
    let mut all = configured(&patch);
    let patch = (&patch[..], &[][..], &[][..]);
    frame(
        &state,
        &grabs,
        &raw,
        patch,
        (&mut all, &mut scratch()),
        |offer| {
            for (side, level, value) in [
                (Side::Left, WholeSong, 100),
                (Side::Right, WholeSong, 200),
                (Side::Right, Hit, 50),
            ] {
                let place = 0;
                let part = SongPart { side, level, place };
                for at in 0..every {
                    offer.play(part.entry(), Field::Byte(at), value * 257, NO_FADE);
                }
            }
        },
    );
    let wrong = |at: &usize| all.values(*at).unwrap().0.iter().any(|level| *level != 100);
    assert_eq!(
        (0..usize::from(UNIVERSES)).find(wrong),
        None,
        "the first universe with a light that has not the higher light of the 2 shows"
    );
}
