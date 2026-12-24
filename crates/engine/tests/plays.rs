//! From the unit tests of the front: what the front books for each play, through the
//! engine. Expected values from docs/engine.md ("Released", `StopLook`, `SetOtherEnd`,
//! `use.repeat`) and #416.

#![deny(warnings)]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::*;
use engine_core::{
    Bpm, ChannelNumbers, Color, Command, Member, MemberList, Members, OtherEnd, Palette, Pattern,
    PhaseCell, PhaseLabel, PlayId, Press, Property, Rate, Refusal, Repeat, Rgb, RunNumbers,
    SongScope, StackTiming, Swatches, Target, Text, Universes, Use, WaveTarget, When,
};
use engine_core::{PLAYS, Period, Pixels, Real};
use looks::PhaseMap;
use std::time::Duration;

/// A strip of `pixels` RGB pixels at address 1 of universe 1.
fn strip(name: &str, pixels: u16) -> Command {
    Command::PatchStrip {
        name: Text::new(name).unwrap(),
        pixels: Pixels::try_from(pixels).unwrap(),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 1,
            address: 1,
        },
    }
}

/// Records a cue on `target`: `red`, or no colour. A cue with no colour holds a full
/// brightness alone, which offers nothing on a strip with no dimmer. Returns the play:
/// Record starts the cue.
fn red_cue(sender: &mut Sender, target: Target, red: Option<u16>) -> PlayId {
    let value = match red {
        Some(red) => Command::SetColour {
            target,
            red,
            green: 0,
            blue: 0,
        },
        None => Command::SetIntensity {
            target,
            intensity: u16::MAX,
        },
    };
    sender.send(value).unwrap();
    begun(sender, Command::Record)
}

fn rules(other_end: OtherEnd) -> Command {
    Command::SetOtherEnd { other_end }
}

fn start(look: u16, repeat: Repeat) -> Command {
    Command::StartLook {
        look,
        when: When::Now,
        usage: Use {
            repeat,
            ..Default::default()
        },
        at_once: false,
        level: u8::MAX,
    }
}

fn begun(sender: &mut Sender, command: Command) -> PlayId {
    let Ok(Begun::Started { play }) = sender.begin(command, &[]) else {
        panic!("{command:?} starts no play");
    };
    play
}

/// If the command queue is full, drain it in one step and try once more.
/// Then the return queue decides.
fn once_drained(
    desk: &mut mock::SingleOutput,
    sender: &mut Sender,
    command: Command,
) -> Result<Begun, Refusal> {
    let first = sender.begin(command, &[]);
    if !matches!(first, Err(Refusal::QueueFull)) {
        return first;
    }
    desk.step(sender);
    sender.begin(command, &[])
}

/// A gesture that lets go of what is held, sent with every play slot taken and no
/// return free.
#[derive(Clone, Debug)]
enum Gesture {
    ReleaseHold,
    StopLook,
    ReleaseProperty(Box<Target>),
    EndGrab,
    ReleaseAll,
    /// The grab ends and is kept, then its property is released.
    ReleaseKept,
}

/// docs/engine.md, "Released": a release needs only a place in the queue, also while
/// no box on its way back is freed.
#[test]
fn with_reclamation_stalled_every_release_needs_only_a_place_in_the_queue() {
    // a strip of three pixels: every play red on the middle one, a grab green on the
    // grabbed lights
    let one = Target::Light { light: 1 };
    let ends = Target::Group {
        group: Text::new("ends").unwrap(),
    };
    let (red, green, dark) = ([255, 0, 0], [0, 255, 0], [0, 0, 0]);
    let frame = |pixels: [[u8; 3]; 3]| -> [u8; 9] { pixels.concat().try_into().unwrap() };
    // (grabbed, gesture, DMX after, plays after, lights the book holds a colour on after).
    // Under Reveal a stopped play leaves nothing, an ended grab stays until released (#416).
    let cases: [(_, _, _, _, &[u16]); 8] = [
        (
            one,
            Gesture::ReleaseHold,
            frame([green, dark, dark]),
            0,
            &[1],
        ),
        (one, Gesture::StopLook, frame([green, dark, dark]), 0, &[1]),
        (
            one,
            Gesture::ReleaseProperty(Box::new(one)),
            frame([dark, red, dark]),
            PLAYS,
            &[],
        ),
        (
            ends,
            Gesture::ReleaseProperty(Box::new(ends)),
            frame([dark, red, dark]),
            PLAYS,
            &[],
        ),
        (
            one,
            Gesture::EndGrab,
            frame([green, red, dark]),
            PLAYS,
            &[1],
        ),
        (
            ends,
            Gesture::EndGrab,
            frame([green, red, green]),
            PLAYS,
            &[1, 3],
        ),
        (ends, Gesture::ReleaseAll, frame([dark, dark, dark]), 0, &[]),
        (
            one,
            Gesture::ReleaseKept,
            frame([dark, red, dark]),
            PLAYS,
            &[],
        ),
    ];
    for (grabbed, gesture, expected, plays_after, coloured) in cases {
        let case = format!("{grabbed:?} {gesture:?}");
        let (mut desk, mut sender) = mock::single_output(Universes::ONE);
        assert!(sender.begin(strip("strip", 3), &[]).is_ok(), "{case}");
        let group = Command::SetGroup {
            name: Text::new("ends").unwrap(),
            members: MemberList::Fits(
                Members::new(&[Member::Light { light: 1 }, Member::Light { light: 3 }]).unwrap(),
            ),
        };
        sender.send(group).unwrap();
        let middle = Target::Light { light: 2 };
        let mut plays: Vec<PlayId> = (0..PLAYS)
            .map(|_| red_cue(&mut sender, middle, Some(u16::MAX)))
            .collect();
        // Record takes each value of the programmer into its cue: the full intensity comes
        // after the cues.
        let full = Command::SetIntensity {
            target: Target::Fixture { fixture: 1 },
            intensity: u16::MAX,
        };
        sender.send(full).unwrap();
        let grab = Command::SetColour {
            target: grabbed,
            red: 0,
            green: u16::MAX,
            blue: 0,
        };
        let Ok(Begun::Grabbed { grab }) = sender.begin(grab, &[]) else {
            panic!("{case}: grabbed");
        };
        let held = if matches!(grabbed, Target::Group { .. }) {
            frame([green, red, green])
        } else {
            frame([green, red, dark])
        };
        assert_eq!(desk.step(&sender).dmx.first(), held, "{case}: before");
        desk.engine.stall_reclamation(true);
        // restarts send old plans back that are never freed, until no more may go
        let restart = start(1, Repeat::Loop);
        let refused = loop {
            assert!(sender.sent() < 10_000, "{case}: the returns never filled"); // guard
            match once_drained(&mut desk, &mut sender, restart) {
                Ok(Begun::Started { play }) => plays[0] = play,
                Ok(_) => panic!("{case}: the restart starts no play"),
                Err(refusal) => break refusal,
            }
        };
        assert_eq!(refused, Refusal::QueueFull, "{case}: the returns are full");
        let commands: Vec<Command> = match gesture {
            Gesture::ReleaseHold => plays
                .iter()
                .map(|&play| Command::ReleaseHold { play })
                .collect(),
            Gesture::StopLook => plays
                .iter()
                .map(|&play| Command::StopLook { play })
                .collect(),
            Gesture::ReleaseProperty(target) => vec![Command::ReleaseProperty {
                target: *target,
                property: Property::Colour,
                fade: Real::default(),
            }],
            Gesture::EndGrab => vec![Command::EndGrab { grab }],
            Gesture::ReleaseAll => vec![Command::ReleaseAll],
            Gesture::ReleaseKept => vec![
                Command::EndGrab { grab },
                Command::ReleaseProperty {
                    target: grabbed,
                    property: Property::Colour,
                    fade: Real::default(),
                },
            ],
        };
        for command in commands {
            assert!(
                once_drained(&mut desk, &mut sender, command).is_ok(),
                "{case}: {command:?}"
            );
        }
        let frame = desk.step(&sender);
        assert_eq!(frame.dmx.first(), expected, "{case}: after");
        let picture = frame.picture;
        let left = (0..PLAYS).filter(|&slot| picture.has_play(slot)).count();
        assert_eq!(left, plays_after, "{case}: plays");
        let held: Vec<u16> = sender
            .held_lights()
            .iter()
            .filter(|held| held.colour.is_some())
            .map(|held| held.light)
            .collect();
        assert_eq!(held, coloured, "{case}: the book");
        desk.engine.stall_reclamation(false);
    }
}

/// The pixels of the panel of `wall`: it fills exactly 24 universes. A Wave over all of
/// them needs the whole work limit.
const PANEL: u16 = 4096;

/// A Wave in red over `target`, saved as `look`.
fn wall_wave(look: u16, target: WaveTarget) -> Command {
    const RED: Rgb = Rgb {
        red: u16::MAX,
        green: 0,
        blue: 0,
    };
    Command::PutPattern {
        look,
        name: Text::new("wall").unwrap(),
        pattern: Pattern::Wave {
            target,
            period: Period::new(1).unwrap(),
            palette: Palette::Inline(Swatches::new(&[RED]).unwrap()),
        },
    }
}

/// The same rig of 4097 lights for each `pixels`: the panel is a strip of `pixels` pixels
/// at 1/1 and a strip of the other pixels after it. The extra pixel begins universe 25.
/// The group "wall" holds each strip. Wave 1 is on the first strip, and Wave 2 on the
/// extra pixel.
fn wall(pixels: u16) -> (Engine, Sender, Wakes) {
    let universes = Universes::new(25).unwrap();
    let (engine, mut sender, wakes) =
        Engine::start_stepped(universes, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let run = RunNumbers {
        first: 1,
        count: 25,
    };
    mock::attach(&mut sender, universes, 1, run, Rate::Sixty);
    let name = Text::new("wall").unwrap();
    let after = 3 * pixels;
    let strips = [
        (pixels, 1, 1),
        (1, 25, 1),
        (PANEL - pixels, after / 512 + 1, after % 512 + 1),
    ];
    let mut members = Vec::new();
    for (pixels, universe, address) in strips.into_iter().filter(|strip| strip.0 > 0) {
        sender
            .send(Command::PatchStrip {
                name,
                pixels: Pixels::try_from(pixels).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers { universe, address },
            })
            .unwrap();
        members.push(Member::Fixture {
            fixture: u16::try_from(members.len() + 1).unwrap(),
        });
    }
    sender
        .send(Command::SetGroup {
            name,
            members: MemberList::Fits(Members::new(&members).unwrap()),
        })
        .unwrap();
    sender
        .send(wall_wave(1, WaveTarget::Matrix { fixture: 1 }))
        .unwrap();
    sender
        .send(wall_wave(2, WaveTarget::Matrix { fixture: 2 }))
        .unwrap();
    (engine, sender, wakes)
}

/// The most pixels of the first strip of `wall` whose Wave starts alone: the room of the
/// cue stacks that play. The test measures it until the engine refuses (WORK-RESERVE).
fn room_of_one_wave() -> u16 {
    let starts = |pixels| {
        let (_engine, mut sender, wakes) = wall(pixels);
        wakes.wake().unwrap();
        let started = match sender.send(start(1, Repeat::Loop)) {
            Ok(()) => true,
            Err(refused) => {
                assert_eq!(refused, Unsent::Refused(Refusal::WorkLimit), "{pixels}");
                false
            }
        };
        wakes.run();
        started
    };
    assert!(starts(1), "a Wave of 1 pixel starts");
    let (mut most, mut refused) = (1, PANEL + 1);
    while refused - most > 1 {
        let middle = (most + refused) / 2;
        if starts(middle) {
            most = middle;
        } else {
            refused = middle;
        }
    }
    most
}

/// A saved Wave plays alone at the room of the cue stacks (`WorkLimit`, docs/engine.md);
/// a stop under `Stay` samples it at the stop. The reserve of the programmer, a palette
/// store and Record comes out of the work limit (WORK-RESERVE), so a Wave over the full
/// panel does not start.
#[test]
fn a_saved_wave_can_start_alone_at_the_room_of_the_cue_stacks() {
    let edge = room_of_one_wave();
    assert!(edge < PANEL, "a Wave of {edge} pixels starts");
    let (mut engine, mut sender, wakes) = wall(edge);
    let name = Text::new("wall").unwrap();
    let wave = wall_wave;
    assert!(
        edits(&wave(1, WaveTarget::Matrix { fixture: 1 })),
        "Wave compilation belongs in off-lock edit preparation"
    );
    let start = |look| start(look, Repeat::Loop);
    let clock = wakes.wake().unwrap();
    let play = begun(&mut sender, start(1));
    // The red of the last pixel of Wave 1.
    let last = 3 * (edge - 1);
    let applying_frame = |engine: &mut Engine| {
        engine.latest();
        wakes.wake_at(clock).unwrap();
        let snapshot = engine.latest();
        (
            snapshot
                .active_plays()
                .map(|row| row.play)
                .collect::<Vec<_>>(),
            snapshot.sent(last / 512 + 1, last % 512 + 1),
        )
    };
    let before = applying_frame(&mut engine);
    assert_eq!(before, (vec![play], 255));
    let saved = sender.looks().all();
    let tail = sender.sent();
    for command in [start(2), wave(3, WaveTarget::Group { group: name })] {
        assert_eq!(
            sender.send(command),
            Err(Unsent::Refused(Refusal::WorkLimit)),
            "{command:?}"
        );
        assert_eq!(sender.sent(), tail, "{command:?}");
        assert_eq!(sender.looks().all(), saved, "{command:?}");
        assert_eq!(applying_frame(&mut engine), before, "{command:?}");
    }
    sender.send(Command::ReleaseHold { play }).unwrap();
    // release frees the loop's frame reservation
    let next = begun(&mut sender, start(2));
    assert_eq!(applying_frame(&mut engine), (vec![next], 0));

    // A stop that keeps the Wave (a play under Stay) must still sample it at the stop.
    // Releasing it in that prefix only frees the following frame sample.
    sender.send(Command::ReleaseHold { play: next }).unwrap();
    sender.send(rules(OtherEnd::Stay)).unwrap();
    let play = begun(&mut sender, start(1));
    let intensity = Command::SetIntensity {
        target: Target::Light { light: 1 },
        intensity: u16::MAX,
    };
    sender.send(intensity).unwrap();
    assert_eq!(applying_frame(&mut engine).0, [play]);
    sender.send(Command::StopLook { play }).unwrap();
    // Moving a sample from the live Wave into the stop event preserves
    // the headroom to write the same light property again.
    assert_eq!(sender.send(intensity), Ok(()));
    sender.send(Command::ReleaseHold { play }).unwrap();
    assert_eq!(
        sender.send(start(1)),
        Err(Unsent::Refused(Refusal::WorkLimit))
    );
    assert_eq!(applying_frame(&mut engine), (vec![], 0));
    sender.send(start(1)).unwrap();
    assert_eq!(applying_frame(&mut engine).0.len(), 1);
    wakes.run();
}

/// A removal of a cue stack that the engine refuses changes nothing (SONG-SHOW): a cue
/// stack that runs keeps its light. A song that the engine refuses to open changes nothing
/// too. The cue stack is also the hit of This song. Without it the hit of the show file
/// comes back in the show of the open song, and this hit is over the room of the cue
/// stacks.
#[test]
fn a_refused_removal_of_a_cue_stack_keeps_its_light() {
    let (mut engine, mut sender, wakes) = wall(1);
    let clock = wakes.wake().unwrap();
    let frame = |engine: &mut Engine| {
        engine.latest();
        wakes.wake_at(clock).unwrap();
        let snapshot = engine.latest();
        let plays: Vec<_> = snapshot.active_plays().map(|row| row.play).collect();
        (plays, snapshot.sent(25, 1))
    };
    let phase = |label, start, end| {
        (
            label,
            Duration::from_millis(start)..Duration::from_millis(end),
        )
    };
    let open = PhaseMap {
        phases: vec![
            phase(PhaseLabel::Intro, 0, 500),
            phase(PhaseLabel::Drop, 500, 1000),
        ],
        bars: [0, 500, 1000].map(Duration::from_millis).into(),
        beat: Duration::from_millis(500),
    };
    sender.open_song([7; 32], Some(open)).unwrap();
    let label = PhaseLabel::Drop;
    let hit = |cell, look| Command::PutPhaseStack {
        cell,
        look,
        alone: false,
    };
    let of = SongScope::Each { label };
    let small = 3;
    let play = red_cue(&mut sender, Target::Fixture { fixture: 2 }, Some(u16::MAX));
    let own = hit(PhaseCell::Song { of, hit: true }, small);
    sender.send(own).unwrap();
    // Each cue stack of the hit of the show file is on each light of the wall.
    let name = Text::new("wall").unwrap();
    for look in small + 1..small + 9 {
        let wide = red_cue(&mut sender, Target::Group { group: name }, Some(u16::MAX));
        sender.send(Command::ReleaseHold { play: wide }).unwrap();
        let show = hit(PhaseCell::Show { label, hit: true }, look);
        sender.send(show).unwrap();
        frame(&mut engine);
    }
    sender.play_song().unwrap();
    let before = frame(&mut engine);
    assert_eq!((before.0.len(), before.1), (2, 255), "the song and the cue");
    assert!(before.0.contains(&play));

    let (saved, tail) = (sender.looks().all(), sender.sent());
    assert_eq!(
        sender.send(Command::RemoveLook { look: small }),
        Err(Unsent::Refused(Refusal::WorkLimit))
    );
    assert_eq!(frame(&mut engine), before);
    assert_eq!(sender.looks().all(), saved);
    assert_eq!(sender.sent(), tail);

    // While PERFORM is on, a song that opens starts its show (SONG-FOLLOW). This song has no hit
    // of its own, so its show is over the room too: the first song stays open and keeps its light.
    sender.perform_song(true).unwrap();
    let (phases, tail) = (sender.phases().cloned(), sender.sent());
    let next = PhaseMap {
        beat: Duration::from_millis(400),
        ..phases.clone().unwrap()
    };
    assert_eq!(
        sender.open_song([8; 32], Some(next.clone())),
        Err(Refusal::WorkLimit)
    );
    assert_eq!(frame(&mut engine), before);
    assert_eq!((sender.phases().cloned(), sender.sent()), (phases, tail));
    // With fewer cue stacks its show fits, and only just. Another song with the same show then
    // opens in its place: the show that ends gives its room.
    let fits = (small + 1..small + 9).any(|look| {
        sender.send(Command::RemoveLook { look }).unwrap();
        frame(&mut engine);
        sender.open_song([8; 32], Some(next.clone())).is_ok()
    });
    assert!(fits, "the show of the song fits with fewer cue stacks");
    frame(&mut engine);
    sender.open_song([9; 32], Some(next)).unwrap();
    wakes.run();
}

/// A kept play holds the place in its plan where it stopped: when the tempo doubles after
/// the stop, its bytes stay, while a playing Wave moves with time.
#[test]
fn a_kept_wave_keeps_its_bytes_when_the_tempo_doubles() {
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let name = Text::new("kept wave").unwrap();
    sender.send(strip("kept wave", 8)).unwrap();
    let tempo = |bpm| Command::SetInternalTempo {
        bpm: Bpm::new(bpm).unwrap(),
    };
    sender.send(tempo(60)).unwrap();
    sender.send(rules(OtherEnd::Stay)).unwrap();
    let red = Rgb {
        red: u16::MAX,
        green: 0,
        blue: 0,
    };
    sender
        .send(Command::PutPattern {
            look: 1,
            name,
            pattern: Pattern::Wave {
                target: WaveTarget::Matrix { fixture: 1 },
                period: Period::new(4).unwrap(),
                palette: Palette::Inline(Swatches::new(&[red, Rgb::BLACK]).unwrap()),
            },
        })
        .unwrap();
    let at = wakes.wake().unwrap();
    wakes.set_time(at);
    let play = begun(&mut sender, start(1, Repeat::Loop));
    // The red bytes of the 8 pixels in the frame at `at`.
    let mut reds = |at| {
        engine.latest();
        wakes.wake_at(at).unwrap();
        let snapshot = engine.latest();
        (1..=8)
            .map(|pixel| snapshot.sent(1, 3 * pixel - 2))
            .collect::<Vec<_>>()
    };
    let second = |tenths: u64| at + Duration::from_millis(100 * tenths);
    let playing = reds(second(10));
    let stopped = reds(second(15));
    assert_ne!(playing, stopped, "a playing Wave moves");
    wakes.set_time(second(15));
    sender.send(Command::StopLook { play }).unwrap();
    assert_eq!(reds(second(15)), stopped, "kept where it stopped");
    sender.send(tempo(120)).unwrap();
    assert_eq!(
        reds(second(25)),
        stopped,
        "the tempo doubled, the kept bytes stay"
    );
    wakes.run();
}

/// BUTTON-HAND-RELEASE: each button that a hand holds keeps a place in the queue for its
/// let-go. With the queue full, the release of each button or the drop of the hand still
/// goes in. Flash and a long press on Hybrid stop with the rules of a release, At once, and
/// a Toggle press stays on.
#[test]
fn each_held_button_keeps_a_place_in_the_queue_for_its_let_go() {
    // (case, press, how long the hand holds, the hand releases each button (else the hand
    // drops), red of each light after the let-go)
    let cases = [
        ("Flash, release", Press::Flash, 0, true, 0),
        ("Flash, drop", Press::Flash, 0, false, 0),
        ("Hybrid long press, drop", Press::Hybrid, 400, false, 0),
        ("Toggle, drop", Press::Toggle, 0, false, 255),
    ];
    for (case, press, hold, release, red) in cases {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        sender.send(strip("buttons", 2)).unwrap();
        // Cue stack 1 is red on light 1, and Cue stack 2 is red on light 2.
        let looks = [1, 2];
        for look in looks {
            red_cue(&mut sender, Target::Light { light: look }, Some(u16::MAX));
            sender.send(Command::ReleaseAll).unwrap();
            sender
                .send(Command::SetButtonPress { look, press })
                .unwrap();
        }
        let mut reds = |at: Duration| {
            engine.latest();
            wakes.wake_at(at).unwrap();
            let snapshot = engine.latest();
            [snapshot.sent(1, 1), snapshot.sent(1, 4)]
        };
        let at = wakes.wake().unwrap();
        assert_eq!(reds(at), [0, 0], "{case}: at rest");
        let hand = sender.hand();
        for look in looks {
            sender
                .begin_as(hand, Command::PressButton { look }, &[])
                .unwrap();
        }
        let held = at + Duration::from_millis(hold);
        assert_eq!(reds(held), [255, 255], "{case}: held");
        let filler = Command::SetMaster { level: 255 };
        loop {
            match sender.send(filler) {
                Ok(()) => {}
                Err(Unsent::Refused(Refusal::QueueFull)) => break,
                Err(other) => panic!("{case}: {other:?}"),
            }
        }
        if release {
            for look in looks {
                let released = sender.begin_as(hand, Command::ReleaseButton { look }, &[]);
                assert_eq!(
                    released.err(),
                    None,
                    "{case}: the release of Cue stack {look}"
                );
            }
        } else {
            assert_eq!(sender.drop_hand(hand), Ok(()), "{case}: the drop");
        }
        assert_eq!(reds(held), [red, red], "{case}: after the let-go");
        wakes.run();
    }
}

/// ACTION-DECISION: a Back of a play that is not there, is kept or has chase timing is a
/// harmless no-op (docs of `Command::Back`): the front queues nothing and the output stays.
/// Only a play of a cue stack with cue timing that plays goes to the cue before. Cue 1 is red
/// on light 1, and Cue 2 is red on light 2.
#[test]
fn back_queues_a_step_only_for_a_play_with_cue_timing_that_plays() {
    #[derive(Clone, Copy, Debug)]
    enum Then {
        Plays,
        Kept,
        Ended,
    }
    // (case, timing, what became of the play, reds of light 1 and light 2 before Back,
    // Back queued, the same after Back)
    let cases = [
        (
            "Cue timing, plays",
            StackTiming::Cue,
            Then::Plays,
            [0, 255],
            true,
            [255, 0],
        ),
        (
            "Chase timing, plays",
            StackTiming::Chase,
            Then::Plays,
            [255, 0],
            false,
            [255, 0],
        ),
        (
            "Cue timing, kept",
            StackTiming::Cue,
            Then::Kept,
            [0, 255],
            false,
            [0, 255],
        ),
        (
            "Cue timing, ended",
            StackTiming::Cue,
            Then::Ended,
            [0, 0],
            false,
            [0, 0],
        ),
    ];
    for (case, timing, then, before, queued, after) in cases {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        sender.send(strip("steps", 2)).unwrap();
        sender.send(rules(OtherEnd::Stay)).unwrap();
        let play = red_cue(&mut sender, Target::Light { light: 1 }, Some(u16::MAX));
        sender
            .send(Command::SetColour {
                target: Target::Light { light: 2 },
                red: u16::MAX,
                green: 0,
                blue: 0,
            })
            .unwrap();
        sender.send(Command::RecordCue { look: 1 }).unwrap();
        sender.send(Command::SetTiming { look: 1, timing }).unwrap();
        sender.send(Command::Go { look: 1 }).unwrap();
        match then {
            Then::Plays => {}
            Then::Kept => sender.send(Command::StopLook { play }).unwrap(),
            Then::Ended => sender.send(Command::ReleaseHold { play }).unwrap(),
        }
        let mut reds = || {
            engine.latest();
            wakes.wake().unwrap();
            let snapshot = engine.latest();
            [snapshot.sent(1, 1), snapshot.sent(1, 4)]
        };
        assert_eq!(reds(), before, "{case}: before Back");
        let sent = sender.sent();
        assert_eq!(sender.send(Command::Back { play }), Ok(()), "{case}: Back");
        assert_eq!(sender.sent() - sent, u64::from(queued), "{case}: queued");
        assert_eq!(reds(), after, "{case}: after Back");
        wakes.run();
    }
}
