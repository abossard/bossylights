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

/// The operator selects the tempo source Audio.
const AUDIO: EngineCommand = EngineCommand::Select {
    source: TempoSource::Audio,
};

/// The clock as the picture of the engine shows it.
fn clock(state: &State) -> serde_json::Value {
    serde_json::to_value(state).unwrap()["clock"].clone()
}

/// A beat of Audio at the engine time `time` in nanoseconds, with the tempo `milli` in 1/1000
/// BPM.
fn beat_of_audio(time: i64, milli: u32) -> [EngineCommand; 2] {
    let at = std::time::Duration::from_nanos(u64::try_from(time).unwrap());
    let beat = SourceBeat::new(TempoSource::Audio, time, Some(milli)).unwrap();
    [EngineCommand::Settle { at }, EngineCommand::Beat(beat)]
}

/// The BPM range gives the tempo of each beat of Audio, as the picture of the engine shows
/// it. 72 to 144 takes the tempo as it comes. 100 to 200 doubles a tempo below 100 BPM and
/// halves a tempo of 200 BPM or more. The operator selects the range while Audio plays: the
/// next beat has its tempo in the range at once, because the beat lengths of before count no
/// more.
#[test]
fn the_bpm_range_gives_the_tempo_of_each_beat_of_audio() {
    use BpmRange::{From72To144, From100To200};
    let mut universes = RawHolds::new(&rows(2), &Rows::default());
    let mut grabs = no_grabs();
    let mut send = |state: &mut State, command| {
        *state = update(state.clone(), &mut universes, &mut grabs, command);
    };
    let clock = |state: &State| serde_json::to_value(state).unwrap()["clock"].clone();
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
        // 5 beats with 72 to 144: rule E takes the tempo from their lengths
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

/// The tempo of the clock stays the tempo that the analysis gives while kicks come between the
/// beats, in each rhythm (AUDIO-TEMPO-DRIFT). A song that changes its tempo is different: each
/// gap between its kicks is the new one, and the clock follows before the analysis gives the
/// new tempo.
#[test]
fn kicks_between_the_beats_do_not_change_the_tempo_of_audio() {
    /// The analysis finds a kick at the end of a block of 1/60 s.
    const BLOCK: f64 = 1e9 / 60.0;
    const KICKS: usize = 48;
    /// The clock has the new tempo of a song after this many kicks.
    const FOLLOWED: usize = 16;
    let mut universes = RawHolds::new(&rows(2), &Rows::default());
    let mut grabs = no_grabs();
    let mut send = |state, command| update(state, &mut universes, &mut grabs, command);
    // (tempo of the analysis in BPM, the gaps between the kicks in beats of it, again and
    // again, the kicks before the first check, tempo of the clock in BPM)
    let cases: [(u32, &[f64], usize, f64); 7] = [
        (87, &[0.75, 1.25], 0, 87.0),
        (100, &[0.75, 0.75, 0.5], 0, 100.0),
        (120, &[0.75, 0.75, 0.5], 0, 120.0),
        (120, &[1.0, 1.0, 0.75, 0.75, 0.5], 0, 120.0),
        (100, &[0.75, 0.75, 0.75, 0.75, 0.5, 0.5], 0, 100.0),
        (120, &[0.75, 0.75, 0.75, 0.75, 0.5, 0.5], 0, 120.0),
        // the song goes from 100 to 126 BPM, and the analysis still gives 100
        (100, &[100.0 / 126.0], FOLLOWED, 126.0),
    ];
    for (analysis, gaps, from, bpm) in cases {
        let beat = 60e9 / f64::from(analysis);
        // 8 beats of the analysis, then the gaps; the song starts in the middle of a block
        let kicks = [1.0; 8].iter().chain(gaps.iter().cycle());
        let mut song = BLOCK / 2.0;
        let mut state = send(calm(), AUDIO);
        for (kick, gap) in kicks.take(8 + KICKS).enumerate() {
            song += gap * beat;
            let time = ((song / BLOCK).ceil() * BLOCK).round() as i64;
            state = beat_of_audio(time, analysis * 1000)
                .into_iter()
                .fold(state, &mut send);
            let shown = clock(&state)["bpm"].as_f64().unwrap();
            assert!(
                kick < 8 + from || (shown - bpm).abs() <= bpm / 50.0,
                "{analysis} BPM with the gaps {gaps:?}: the clock has {shown} BPM after kick {kick}, and not {bpm} BPM"
            );
        }
    }
}
