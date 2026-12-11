use engine_core::*;

/// No grab: a fresh table for a command that changes none.
fn no_grabs() -> Grabs {
    Grabs::NONE
}

/// An engine at frame 7, nothing held.
fn calm() -> State {
    let mut state = State::new(Priority::RealTime);
    state.frame = 7;
    state
}

const fn hold(latched: bool, holders: u32) -> BlackoutHold {
    BlackoutHold { latched, holders }
}

fn channel(universe: u16, address: u16) -> Channel {
    ChannelNumbers { universe, address }
        .check(Universes::new(2).unwrap())
        .unwrap()
}

/// Both universes patched, at rest 0, fading and following Master and Blackout, but
/// channel 1/2 at 200: a shutter held open, which jumps and follows Blackout only.
fn two() -> Vec<Configured> {
    (0..2 * 512)
        .map(|at| Configured {
            at,
            rest: if at == 1 { 200 } else { 0 },
            dark: 0,
            flags: if at == 1 { Flags::NONE } else { Flags::FADE },
            follows: if at == 1 {
                Follows::BLACKOUT
            } else {
                Follows::MASTER.with(Follows::BLACKOUT)
            },
        })
        .collect()
}

#[test]
fn frame_says_who_set_each_channel_and_a_release_gives_it_back() {
    // a grab offers 255 on the dimmer at 1/1; 1/2 rests at 200
    let entry = GrabEntry::new(0).unwrap();
    let grabbed = EngineCommand::Grab {
        entry,
        change: GrabChange::Start {
            fade: std::time::Duration::ZERO,
        },
    };
    let lit = SourceTag::of(PLAYS).unwrap();
    let set = |universe, address, value| EngineCommand::SetChannel {
        channel: channel(universe, address),
        value,
    };
    let release = |universe, address| EngineCommand::ReleaseChannel {
        channel: channel(universe, address),
    };
    let blackout = |on| EngineCommand::Blackout {
        hold: hold(false, u32::from(on)),
    };
    let master = |level| EngineCommand::Master { level };
    use SourceTag as S;
    // (row, commands, channels 1/1, 1/2 and 2/512: byte and source)
    type Seen = [(u8, SourceTag); 3];
    let cases: [(&str, Vec<EngineCommand>, Seen); 10] = [
        (
            // the shutter jumps and follows Blackout only: Master at 0 leaves it
            "master at 0: what follows it goes dark, the shutter stays",
            vec![set(2, 512, 91), master(0)],
            [(0, lit), (200, S::REST), (0, S::RAW)],
        ),
        (
            // 255 x 128 / 255 = 128; 91 x 128 / 255 = 45.7
            "master half: the light and the raw scale, the shutter stays",
            vec![set(2, 512, 91), master(128)],
            [(128, lit), (200, S::REST), (46, S::RAW)],
        ),
        (
            "master full again",
            vec![set(2, 512, 91), master(128), master(255)],
            [(255, lit), (200, S::REST), (91, S::RAW)],
        ),
        (
            "nothing held",
            vec![],
            [(255, lit), (200, S::REST), (0, S::REST)],
        ),
        (
            "raw 91 over the light",
            vec![set(1, 1, 91)],
            [(91, S::RAW), (200, S::REST), (0, S::REST)],
        ),
        (
            "raw 91 released",
            vec![set(1, 1, 91), release(1, 1)],
            [(255, lit), (200, S::REST), (0, S::REST)],
        ),
        (
            "raw on the last channel",
            vec![set(2, 512, 91)],
            [(255, lit), (200, S::REST), (91, S::RAW)],
        ),
        (
            "blackout over raw and light",
            vec![set(2, 512, 91), blackout(true)],
            [(0, lit), (0, S::REST), (0, S::RAW)],
        ),
        (
            "blackout off, the hold comes back",
            vec![set(2, 512, 91), blackout(true), blackout(false)],
            [(255, lit), (200, S::REST), (91, S::RAW)],
        ),
        (
            "every raw channel released",
            vec![
                set(1, 1, 91),
                set(2, 512, 91),
                EngineCommand::ReleaseChannels,
            ],
            [(255, lit), (200, S::REST), (0, S::REST)],
        ),
    ];
    for (row, commands, expected) in cases {
        let (mut universes, mut holds) = ([Levels::ZERO; 2], [ChannelSet::NONE; 2]);
        let mut grabs = Grabs::NONE;
        let mut state = calm();
        for command in core::iter::once(grabbed).chain(commands) {
            state = update(state, &mut universes, &mut holds, &mut grabs, command);
        }
        let mut channels = Box::new(Channels::NEW);
        let patched = two();
        let followers: Vec<Field> = patched.iter().map(|c| Field::Byte(c.at)).collect();
        channels.configure(&[], &patched);
        frame(
            &state,
            &grabs,
            (&universes, &holds),
            (&patched, &followers, &[]),
            &mut channels,
            |offers| offers.grab(entry, Field::Byte(0), 0xff00, None),
        );
        let seen = [(1, 1), (1, 2), (2, 512)].map(|(universe, address)| {
            let at = channel(universe, address);
            let byte = channels.values()[usize::from(universe - 1)].0[usize::from(address - 1)];
            (byte, channels.source(at))
        });
        assert_eq!(seen, expected, "{row}");
    }
}

#[test]
fn a_channel_on_a_shorter_buffer_changes_nothing() {
    let (mut one, mut holds) = ([Levels::ZERO], [ChannelSet::NONE]);
    let command = EngineCommand::SetChannel {
        channel: channel(2, 1),
        value: 9,
    };
    assert_eq!(
        update(calm(), &mut one, &mut holds, &mut no_grabs(), command),
        calm()
    );
    assert_eq!((one, holds), ([Levels::ZERO], [ChannelSet::NONE]));
}
