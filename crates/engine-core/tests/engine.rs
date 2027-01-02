use engine_core::*;

/// The rows of the first `universes` universes, and of some lights.
fn rows(universes: u16) -> Rows {
    Rows::new(0..universes, 16)
}

/// The memory of a frame beside the channels.
fn scratch() -> Scratch {
    Scratch {
        aside: Aside::new(512 * 16),
        ranks: Ranks::new(4),
    }
}

/// No grab: a fresh table for a command that changes none.
fn no_grabs() -> Grabs {
    Grabs::new(1)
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
    let lit = SourceTag::of_grab(entry).unwrap();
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
        let mut universes = RawHolds::new(&rows(2), &Rows::default());
        let mut grabs = Grabs::new(1);
        let mut state = calm();
        for command in core::iter::once(grabbed).chain(commands) {
            state = update(state, &mut universes, &mut grabs, command);
        }
        let mut channels = Channels::new(&rows(2), &Rows::default());
        let patched = two();
        let followers = [Followers {
            masters: Vec::new(),
            fields: patched.iter().map(|c| Field::Byte(c.at)).collect(),
        }];
        channels.configure(&[], &patched);
        frame(
            &state,
            &grabs,
            &universes,
            (&patched, &followers, &[]),
            (&mut channels, &mut scratch()),
            |offers| offers.grab(entry, Field::Byte(0), 0xff00, None),
        );
        let seen = [(1, 1), (1, 2), (2, 512)].map(|(universe, address)| {
            let at = channel(universe, address);
            let byte =
                channels.values(usize::from(universe - 1)).unwrap().0[usize::from(address - 1)];
            (byte, channels.source(at))
        });
        assert_eq!(seen, expected, "{row}");
    }
}

#[test]
fn a_channel_on_a_shorter_buffer_changes_nothing() {
    let mut one = RawHolds::new(&rows(1), &Rows::default());
    let command = EngineCommand::SetChannel {
        channel: channel(2, 1),
        value: 9,
    };
    let after = update(calm(), &mut one, &mut no_grabs(), command);
    assert_eq!(format!("{after:?}"), format!("{:?}", calm()));
    assert_eq!(one, RawHolds::new(&rows(1), &Rows::default()));
}

/// The operator selects an Audio input.
const AUDIO: EngineCommand = EngineCommand::Hears { on: true };

/// The clock as the picture of the engine shows it.
fn clock(state: &State) -> serde_json::Value {
    serde_json::to_value(state).unwrap()["clock"].clone()
}

/// A beat of Audio at the engine time `time` in nanoseconds, with the tempo `milli` in 1/1000
/// BPM.
fn beat_of_audio(time: i64, milli: u32) -> [EngineCommand; 2] {
    // The analysis finds it some ms after it was in the sound.
    let at = std::time::Duration::from_nanos(u64::try_from(time + 20_000_000).unwrap());
    let beat = SourceBeat::new(TempoSource::Audio, time, Some(milli)).unwrap();
    [EngineCommand::Settle { at }, EngineCommand::Beat(beat)]
}

/// The clock says when the newest measurement of the sound has another BPM, and when no beat comes. The BPM and the
/// beats go on. The 4th tap in a regular tempo and VirtualDJ end it. Before, the taps only count.
#[test]
fn the_clock_says_when_the_bpm_is_not_confirmed() {
    use BpmState::{Confirmed, NoBeat, NotConfirmed};
    let ms = std::time::Duration::from_millis;
    // beat `n` of 120 BPM
    let heard = |clock: Clock, n: u32, sure: bool| {
        let time = i64::from(n) * 500_000_000;
        let beat = SourceBeat::new(TempoSource::Audio, time, Some(120_000)).unwrap();
        (clock.settle(ms(u64::from(n) * 500 + 20))).beat(beat.sure(sure))
    };
    let before = (1..=4).fold(Clock::START.hears(true), |clock, n| heard(clock, n, true));
    let other = heard(before, 5, false);
    // taps at these ms after the last beat
    let tapped = |times: &[u64]| {
        (times.iter()).fold(other, |clock, time| clock.settle(ms(2_520 + time)).tap())
    };
    let (sure, one) = ((true, 0), (true, 1));
    let cases = [
        ("a sure beat", heard(before, 5, true), Confirmed, sure),
        ("another measurement", other, NotConfirmed, sure),
        (
            "and a sure beat after it",
            heard(other, 6, true),
            Confirmed,
            sure,
        ),
        ("and no beat for 3 s", other.settle(ms(5_520)), NoBeat, sure),
        ("and a tap", other.tap(), NotConfirmed, one),
        (
            "and 3 taps",
            tapped(&[0, 500, 1_000]),
            NotConfirmed,
            (true, 3),
        ),
        (
            "and 4 taps",
            tapped(&[0, 500, 1_000, 1_500]),
            Confirmed,
            (false, 0),
        ),
        (
            "and a 4th tap that is late",
            tapped(&[0, 500, 1_000, 1_800]),
            NotConfirmed,
            (true, 2),
        ),
        (
            "and a tap after a pause",
            tapped(&[0, 500, 2_600]),
            NoBeat,
            one,
        ),
        ("and VirtualDJ connects", other.linked(true), NoBeat, sure),
    ];
    for (what, clock, state, taps) in cases {
        let now = clock.reading();
        assert_eq!(now.bpm_state, state, "{what}");
        assert_eq!((now.automatic, now.taps), taps, "{what}");
        assert!((now.bpm - 120.0).abs() < 1e-6, "{what}: {} BPM", now.bpm);
        let moved = clock.settle(clock.at() + ms(500)).reading().beat - now.beat;
        assert!((moved - 1.0).abs() < 1e-6, "{what}: {moved} beats");
    }
}

/// The beat nearest to the press of the operator is beat 1, also when he presses a little early or late. The
/// bars go on from there, and the tempo stays.
#[test]
fn the_press_of_the_operator_sets_beat_1() {
    // 1 beat of 120 BPM in ns
    let gap = 500_000_000;
    // (beat of the press, how much later than the beat he presses in ms)
    for (beat, late) in [(5, 0), (6, 80), (7, -80), (8, 80)] {
        let mut universes = RawHolds::new(&rows(2), &Rows::default());
        let mut grabs = no_grabs();
        let mut state = calm();
        let mut send = |command| {
            state = update(state.clone(), &mut universes, &mut grabs, command);
            clock(&state)
        };
        send(AUDIO);
        for command in (1..=beat).flat_map(|n| beat_of_audio(n * gap, 120_000)) {
            send(command);
        }
        let at = |time: i64| EngineCommand::Settle {
            at: std::time::Duration::from_nanos(u64::try_from(time).unwrap()),
        };
        send(at(beat * gap + late * 1_000_000 + 20_000_000));
        send(EngineCommand::SetDownbeat);
        // 5 and 1/2 beats after beat 1
        let now = send(at(beat * gap + 11 * gap / 2));
        let place = now["beat"].as_f64().unwrap() % 4.0;
        let bpm = now["bpm"].as_f64().unwrap();
        assert!(
            (1.4..1.6).contains(&place) && (bpm - 120.0).abs() < 1e-6,
            "beat {beat}, {late} ms: {place} at {bpm} BPM"
        );
    }
}

/// The BPM range gives the tempo of each beat of Audio, as the picture of the engine shows
/// it. 72 to 144 takes the tempo as it comes. 100 to 200 doubles a tempo below 100 BPM and
/// halves a tempo of 200 BPM or more. The operator selects the range while Audio plays: the
/// next beat has its tempo in the range at once.
#[test]
fn the_bpm_range_gives_the_tempo_of_each_beat_of_audio() {
    use BpmRange::{From72To144, From100To200};
    let mut universes = RawHolds::new(&rows(2), &Rows::default());
    let mut grabs = no_grabs();
    let mut send = |state: &mut State, command| {
        *state = update(state.clone(), &mut universes, &mut grabs, command);
    };
    // (BPM range, tempo of the beats of Audio in 1/1000 BPM, tempo of the clock in BPM)
    let cases = [
        (From72To144, 87_000, 87.0),
        (From72To144, 174_000, 174.0),
        (From100To200, 50_000, 100.0),
        (From100To200, 87_000, 174.0),
        (From100To200, 100_000, 100.0),
        (From100To200, 174_000, 174.0),
        (From100To200, 200_000, 100.0),
        (From100To200, 300_000, 150.0),
    ];
    for (range, milli, bpm) in cases {
        // one beat of the tempo apart, in ns
        let gap = 60_000_000_000_000 / i64::from(milli);
        let beat = |n: i64| beat_of_audio(n * gap, milli);
        let mut state = calm();
        send(&mut state, AUDIO);
        for command in (1..=5).flat_map(beat) {
            send(&mut state, command);
        }
        send(&mut state, EngineCommand::BpmRange { range });
        assert_eq!(
            clock(&state)["bpm_range"],
            serde_json::to_value(range).unwrap(),
            "{range:?} at {milli}"
        );
        for command in beat(6) {
            send(&mut state, command);
        }
        let shown = clock(&state)["bpm"].as_f64().unwrap();
        assert!(
            (shown - bpm).abs() < 1e-6,
            "{range:?} at {milli}: {shown} BPM"
        );
    }
}
